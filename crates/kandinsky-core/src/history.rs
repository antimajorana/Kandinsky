//! Per-page local snapshot history (`.kandinsky/history/`) combined with in-process Git history (`gix`).
use crate::api::{
    FileWrite, HistorySource, Mtime, PageHistoryDetail, PageHistoryEntry, PageHistoryList, PageHistoryRestored, PageHistorySelection,
};
use crate::{files, key_lock::KeyLocks, state_dir, vault_write, Error, Result, Workspace};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const HISTORY_DIR: &str = ".kandinsky/history";
const MAX_SNAPSHOTS: usize = 40;
const COALESCE_MS: u64 = 30_000;
const MAX_GIT_WALK: usize = 250;
const MAX_GIT_COMMITS: usize = 30;
const MAX_PARTS: usize = 512;

static BUCKET_LOCKS: KeyLocks = KeyLocks::new();

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct SnapshotIndex {
    #[serde(default)]
    path: String,
    #[serde(default)]
    entries: Vec<SnapshotMeta>, // oldest first, newest last
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SnapshotMeta {
    id: String,
    time_ms: u64,
    label: String,
    sha256: String,
    bytes: u64,
    lines: u32,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

fn count_lines(text: &str) -> u32 {
    if text.is_empty() { 0 } else { text.lines().count() as u32 }
}

fn next_snap_id(time_ms: u64) -> String {
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    format!("s-{time_ms}-{}", SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
}

fn is_safe_snap_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn normalize_rel(ws: &Workspace, rel: &str) -> Result<String> {
    if rel.trim().is_empty() {
        return Err(Error::BadPath("empty path".into()));
    }
    let abs = ws.resolve(rel)?;
    if abs == ws.root() {
        return Err(Error::BadRequest("cannot inspect history of workspace root".into()));
    }
    let norm = ws.rel(&abs);
    if norm.is_empty() || state_dir::is_state_rel(&norm) || files::is_write_tmp(&norm) {
        return Err(Error::BadRequest(format!("history is not tracked for {rel}")));
    }
    Ok(norm)
}

fn history_root(ws: &Workspace) -> PathBuf {
    state_dir::join(ws.root(), HISTORY_DIR)
}

fn bucket_dir(ws: &Workspace, rel: &str) -> PathBuf {
    let file_name = rel.rsplit('/').next().unwrap_or(rel);
    let raw_stem = file_name.rsplit_once('.').map(|(s, _)| s).filter(|s| !s.is_empty()).unwrap_or(file_name);
    let mut stem = String::new();
    for c in raw_stem.chars() {
        if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
            stem.push(c);
        } else if !stem.ends_with('-') && !stem.is_empty() {
            stem.push('-');
        }
        if stem.len() >= 40 {
            break;
        }
    }
    let clean_stem = match stem.trim_matches('-') {
        "" => "page",
        s => s,
    };
    let hex16: String = Sha256::digest(rel.as_bytes()).iter().take(8).map(|b| format!("{b:02x}")).collect();
    history_root(ws).join(format!("{clean_stem}-{hex16}"))
}

fn load_index(bucket: &Path, rel: &str) -> Result<SnapshotIndex> {
    let mut missing = 0;
    for name in ["index.json", "index.backup.json"] {
        let bytes = match std::fs::read(bucket.join(name)) {
            Ok(bytes) => bytes,
            Err(e) => {
                if e.kind() == std::io::ErrorKind::NotFound { missing += 1; }
                continue;
            }
        };
        if let Ok(index) = serde_json::from_slice::<SnapshotIndex>(&bytes) {
            if index.path == rel && !index.entries.is_empty() && index.entries.iter().all(|m| is_safe_snap_id(&m.id)) {
                return Ok(index);
            }
        }
    }
    if missing == 2 { return Ok(SnapshotIndex::default()); }
    Err(Error::BadRequest("The history index could not be read. The saved versions have been left in place.".into()))
}

fn verified_bytes(bucket: &Path, meta: &SnapshotMeta) -> Result<Vec<u8>> {
    let path = bucket.join(format!("{}.snap", meta.id));
    let file = std::fs::symlink_metadata(&path)?;
    if file.is_file() && file.len() == meta.bytes {
        let bytes = std::fs::read(path)?;
        if sha256_hex(&bytes) == meta.sha256 {
            return Ok(bytes);
        }
    }
    Err(Error::BadRequest("This snapshot failed its integrity check. Try another version.".into()))
}

fn append_entry(bucket: &Path, index: &mut SnapshotIndex, rel: &str, text: &str, label: &str, desired_ms: u64) -> Result<SnapshotMeta> {
    let min_next = index.entries.last().map_or(0, |e| e.time_ms.saturating_add(1));
    let time_ms = desired_ms.max(min_next);
    let id = loop {
        let id = next_snap_id(time_ms);
        if vault_write::create(&bucket.join(format!("{id}.snap")), text.as_bytes())? == vault_write::Created::New {
            break id;
        }
    };
    let meta = SnapshotMeta {
        id,
        time_ms,
        label: label.to_string(),
        sha256: sha256_hex(text.as_bytes()),
        bytes: text.len() as u64,
        lines: count_lines(text),
    };
    index.path = rel.to_string();
    index.entries.push(meta.clone());
    Ok(meta)
}

fn prune_and_save(bucket: &Path, index: &mut SnapshotIndex, replaced: Option<SnapshotMeta>) -> Result<()> {
    let excess = index.entries.len().saturating_sub(MAX_SNAPSHOTS);
    let retired: Vec<_> = index.entries.drain(..excess).chain(replaced).collect();
    let json = serde_json::to_vec_pretty(index).map_err(|e| Error::Other(e.into()))?;
    // Both indexes refer to immutable snapshots. A failed write must never
    // invalidate the last published set, even when replacing an autosave.
    vault_write::write(&bucket.join("index.json"), &json)?;
    if let Err(e) = vault_write::write(&bucket.join("index.backup.json"), &json) {
        eprintln!("kandinsky: could not refresh the secondary history index: {e}");
        return Ok(());
    }
    for old in retired {
        if !index.entries.iter().any(|e| e.id == old.id) {
            let _ = vault_write::remove_file(&bucket.join(format!("{}.snap", old.id)));
        }
    }
    Ok(())
}

fn save_unthrottled(ws: &Workspace, rel: &str, text: &str, label: &str) -> Result<SnapshotMeta> {
    vault_write::ignored_folder(&history_root(ws), "local page history snapshots")?;
    let bucket = bucket_dir(ws, rel);
    let lock = BUCKET_LOCKS.get(&bucket);
    let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
    let mut index = load_index(&bucket, rel)?;
    let meta = append_entry(&bucket, &mut index, rel, text, label, now_ms())?;
    verified_bytes(&bucket, &meta)?;
    prune_and_save(&bucket, &mut index, None)?;
    Ok(meta)
}

fn to_api_entry(m: &SnapshotMeta) -> PageHistoryEntry {
    PageHistoryEntry {
        id: m.id.clone(),
        source: HistorySource::Snapshot,
        time: Mtime(m.time_ms),
        label: m.label.clone(),
        author: None,
        bytes: m.bytes,
        lines: m.lines,
    }
}

pub fn record_edit(ws: &Workspace, rel: &str, before_text: Option<&str>, after_text: &str) -> Result<()> {
    if rel.trim().is_empty() || state_dir::is_state_rel(rel) || files::is_write_tmp(rel) {
        return Ok(());
    }
    let abs = ws.resolve(rel)?;
    if abs == ws.root() {
        return Ok(());
    }
    let rel = ws.rel(&abs);
    if rel.is_empty() || state_dir::is_state_rel(&rel) || files::is_write_tmp(&rel) {
        return Ok(());
    }

    vault_write::ignored_folder(&history_root(ws), "local page history snapshots")?;
    let bucket = bucket_dir(ws, &rel);
    let lock = BUCKET_LOCKS.get(&bucket);
    let _held = lock.lock().unwrap_or_else(|e| e.into_inner());

    let mut index = load_index(&bucket, &rel)?;
    index.path = rel.clone();
    let now = now_ms();
    let mut dirty = false;

    if let Some(b) = before_text.filter(|b| !b.is_empty() && *b != after_text) {
        let b_hash = sha256_hex(b.as_bytes());
        // An intervening edit by another tool can arrive within the coalescing
        // window. Preserve it before starting a new run of local autosaves.
        if index.entries.last().is_none_or(|last| last.sha256 != b_hash) {
            append_entry(&bucket, &mut index, &rel, b, "Before edit", now.saturating_sub(1))?;
            dirty = true;
        }
    }

    let after_hash = sha256_hex(after_text.as_bytes());
    if index.entries.last().is_some_and(|l| l.sha256 == after_hash) {
        return if dirty { prune_and_save(&bucket, &mut index, None) } else { Ok(()) };
    }

    let coalesce = index.entries.len() >= 2
        && index.entries.last().is_some_and(|l| l.label == "Auto-saved" && now.saturating_sub(l.time_ms) < COALESCE_MS);
    let replaced = if coalesce { index.entries.pop() } else { None };
    let time = replaced.as_ref().map_or(now, |last| now.max(last.time_ms));
    append_entry(&bucket, &mut index, &rel, after_text, "Auto-saved", time)?;
    prune_and_save(&bucket, &mut index, replaced)
}

pub fn create_snapshot(ws: &Workspace, rel: &str, label: Option<&str>) -> Result<PageHistoryEntry> {
    let rel = normalize_rel(ws, rel)?;
    let doc = files::read_text(ws, &rel)?;
    let lbl = label.map(str::trim).filter(|s| !s.is_empty()).unwrap_or("Manual snapshot");
    Ok(to_api_entry(&save_unthrottled(ws, &doc.path, &doc.text, lbl)?))
}

fn repo_rel_path(repo: &gix::Repository, ws: &Workspace, rel: &str) -> String {
    if let Some(wd) = repo.workdir() {
        let wd_real = crate::paths::real(wd).unwrap_or_else(|_| wd.to_path_buf());
        if let Some(prefix) = crate::paths::rel_path(&wd_real, ws.root()).filter(|p| !p.is_empty()) {
            return format!("{prefix}/{rel}");
        }
    }
    rel.to_string()
}

fn git_entries(ws: &Workspace, rel: &str) -> (bool, Vec<PageHistoryEntry>) {
    let Ok(repo) = gix::discover(ws.root()) else { return (false, Vec::new()) };
    if repo.workdir().is_none() {
        return (false, Vec::new());
    }
    let Ok(head) = repo.head_id() else { return (true, Vec::new()) };
    let repo_path = repo_rel_path(&repo, ws, rel);
    let Ok(walk) = repo.rev_walk([head]).sorting(gix::revision::walk::Sorting::ByCommitTime(Default::default())).all() else {
        return (true, Vec::new());
    };
    let mut out = Vec::new();
    for info in walk.take(MAX_GIT_WALK) {
        if out.len() >= MAX_GIT_COMMITS {
            break;
        }
        let Some(c) = info.ok().and_then(|i| i.object().ok()) else { continue };
        let Ok(tree) = c.tree() else { continue };
        let Some(blob_id) = tree.lookup_entry_by_path(&repo_path).ok().flatten().map(|e| e.object_id()) else { continue };
        let parent_blob = c
            .parent_ids()
            .next()
            .and_then(|p| p.object().ok()?.try_into_commit().ok()?.tree().ok())
            .and_then(|pt| pt.lookup_entry_by_path(&repo_path).ok().flatten().map(|e| e.object_id()));
        if Some(blob_id) == parent_blob {
            continue;
        }
        let Ok(obj) = repo.find_object(blob_id) else { continue };
        let text = String::from_utf8_lossy(&obj.data);
        let msg = c.message_raw().map(|m| m.to_string()).unwrap_or_default();
        let subject = msg.lines().next().unwrap_or("").trim();
        let label = if subject.is_empty() { "Commit".to_string() } else { subject.to_string() };
        let author = c.author().ok().map(|a| a.name.to_string()).filter(|a| !a.is_empty());
        let secs = c.time().map(|t| t.seconds).unwrap_or(0);
        out.push(PageHistoryEntry {
            id: c.id.to_string(),
            source: HistorySource::Git,
            time: Mtime((secs.max(0) as u64) * 1000),
            label,
            author,
            bytes: obj.data.len() as u64,
            lines: count_lines(&text),
        });
    }
    (true, out)
}

pub fn list(ws: &Workspace, rel: &str) -> Result<PageHistoryList> {
    let rel = normalize_rel(ws, rel)?;
    let bucket = bucket_dir(ws, &rel);
    let local = {
        let lock = BUCKET_LOCKS.get(&bucket);
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        load_index(&bucket, &rel)
    };
    // Damaged local metadata must not hide independent Git versions. Restore
    // still requires a successful pre-restore snapshot.
    let local_unavailable = local.is_err();
    let snaps = local.iter().flat_map(|idx| idx.entries.iter().rev().map(to_api_entry));
    let (git_repo, git) = git_entries(ws, &rel);
    let mut entries: Vec<PageHistoryEntry> = snaps.chain(git).collect();
    entries.sort_by_key(|a| std::cmp::Reverse(a.time));
    Ok(PageHistoryList { path: rel, git_repo, entries, local_unavailable })
}

fn read_historical_text(ws: &Workspace, rel: &str, source: HistorySource, id: &str) -> Result<String> {
    match source {
        HistorySource::Snapshot => {
            if !is_safe_snap_id(id) {
                return Err(Error::BadPath(format!("invalid snapshot id: {id}")));
            }
            let bucket = bucket_dir(ws, rel);
            let lock = BUCKET_LOCKS.get(&bucket);
            let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
            let index = load_index(&bucket, rel)?;
            let meta = index.entries.iter().find(|m| m.id == id).ok_or_else(|| Error::NotFound(format!("snapshot {id}")))?;
            let bytes = verified_bytes(&bucket, meta)?;
            String::from_utf8(bytes).map_err(|_| Error::NotText(rel.into()))
        }
        HistorySource::Git => {
            let fail = |e: &dyn std::fmt::Display| Error::BadRequest(format!("git history: {e}"));
            let repo = gix::discover(ws.root()).map_err(|e| fail(&e))?;
            let commit = repo
                .rev_parse_single(id)
                .map_err(|e| Error::NotFound(format!("commit {id}: {e}")))?
                .object()
                .map_err(|e| fail(&e))?
                .try_into_commit()
                .map_err(|e| fail(&e))?;
            let repo_path = repo_rel_path(&repo, ws, rel);
            let entry = commit
                .tree()
                .map_err(|e| fail(&e))?
                .lookup_entry_by_path(&repo_path)
                .map_err(|e| fail(&e))?
                .ok_or_else(|| Error::NotFound(format!("{rel} in commit {id}")))?;
            let obj = repo.find_object(entry.object_id()).map_err(|e| fail(&e))?;
            std::str::from_utf8(&obj.data).map(str::to_owned).map_err(|_| Error::NotText(rel.into()))
        }
    }
}

// Check both sides of a comparison, including the distinction between absent and empty.
fn preview_tag(old_text: &str, current: Option<&str>) -> String {
    let old = sha256_hex(old_text.as_bytes());
    let latest = current.map_or_else(|| "missing".to_owned(), |text| sha256_hex(text.as_bytes()));
    format!("\"{old}-{latest}\"")
}

pub fn entry_detail(ws: &Workspace, rel: &str, source: HistorySource, id: &str) -> Result<PageHistoryDetail> {
    Ok(preview(ws, rel, source, id)?.0)
}

// Keep the full text available for preview or recovery even if computing a
// line-by-line comparison would be disproportionate for a large file.
fn comparison<'a>(saved: &'a str, current: &'a str) -> Option<similar::TextDiff<'a, 'a, 'a, str>> {
    if saved == current || saved.len() + current.len() > 2 * 1024 * 1024
        || saved.bytes().chain(current.bytes()).filter(|b| matches!(b, b'\r' | b'\n')).count() > 80_000 {
        return None;
    }
    Some(similar::TextDiff::configure().timeout(std::time::Duration::from_millis(500)).diff_lines(saved, current))
}

fn changed_parts(diff: &similar::TextDiff<'_, '_, '_, str>) -> Vec<[u32; 4]> {
    let mut parts = Vec::new();
    for op in diff.ops().iter().filter(|op| op.tag() != similar::DiffTag::Equal) {
        if parts.len() == MAX_PARTS {
            return Vec::new();
        }
        let a = op.old_range();
        let b = op.new_range();
        parts.push([a.start as u32, a.end as u32, b.start as u32, b.end as u32]);
    }
    parts
}

// Accept an ordered subset of the actual changes only. Never apply arbitrary
// offsets supplied by the UI or reconstruct text from a display patch.
fn merge_parts(saved: &str, current: &str, selection: &[[u32; 4]]) -> Result<String> {
    if selection.is_empty() || selection.len() > MAX_PARTS {
        return Err(Error::BadRequest("Choose at least one valid change.".into()));
    }
    let diff = comparison(saved, current).ok_or_else(|| Error::BadRequest("No selectable changes.".into()))?;
    let parts = changed_parts(&diff);
    let mut available = parts.iter();
    let mut merged = String::new();
    let mut pos = 0;
    for part in selection {
        if !available.any(|valid| valid == part) {
            return Err(Error::BadRequest("Invalid selection. Refresh the comparison.".into()));
        }
        let [a, b, c, d] = part.map(|i| i as usize);
        merged.extend(diff.new_slices()[pos..c].iter().copied());
        merged.extend(diff.old_slices()[a..b].iter().copied());
        pos = d;
    }
    merged.extend(diff.new_slices()[pos..].iter().copied());
    Ok(merged)
}

pub(crate) fn preview(ws: &Workspace, rel: &str, source: HistorySource, id: &str) -> Result<(PageHistoryDetail, String)> {
    let rel = normalize_rel(ws, rel)?;
    let old_text = read_historical_text(ws, &rel, source, id)?;
    let current = match files::read_text(ws, &rel) {
        Ok(doc) => Some(doc.text),
        Err(Error::NotFound(_)) => None,
        Err(e) => return Err(e),
    };
    let tag = preview_tag(&old_text, current.as_deref());
    let current_text = current.unwrap_or_default();
    let (added, removed, unified_diff, parts) = if let Some(diff) = comparison(&old_text, &current_text) {
        let added = diff.iter_all_changes().filter(|c| c.tag() == similar::ChangeTag::Insert).count() as u32;
        let removed = diff.iter_all_changes().filter(|c| c.tag() == similar::ChangeTag::Delete).count() as u32;
        let body = diff.unified_diff().context_radius(3).header(&format!("a/{rel}"), &format!("b/{rel}")).to_string();
        (added, removed, format!("diff --git a/{rel} b/{rel}\n{body}"), changed_parts(&diff))
    } else {
        (0, 0, String::new(), Vec::new())
    };
    Ok((PageHistoryDetail { path: rel, id: id.to_string(), source, old_text, current_text, unified_diff, added, removed, parts }, tag))
}

pub fn restore(ws: &Workspace, rel: &str, source: HistorySource, id: &str) -> Result<PageHistoryRestored> {
    restore_checked(ws, rel, source, id, None)
}

pub(crate) fn restore_checked(ws: &Workspace, rel: &str, source: HistorySource, id: &str, tag: Option<&str>) -> Result<PageHistoryRestored> {
    restore_version(ws, rel, source, id, tag, None)
}

pub(crate) fn restore_parts(ws: &Workspace, req: &PageHistorySelection, tag: &str) -> Result<PageHistoryRestored> {
    let version = &req.version;
    restore_version(ws, &version.path, version.source, &version.id, Some(tag), Some(&req.parts))
}

fn restore_version(ws: &Workspace, rel: &str, source: HistorySource, id: &str, tag: Option<&str>, parts: Option<&[[u32; 4]]>) -> Result<PageHistoryRestored> {
    let rel = normalize_rel(ws, rel)?;
    let old_text = read_historical_text(ws, &rel, source, id)?;
    let current = match files::read_text(ws, &rel) {
        Ok(doc) => Some(doc),
        Err(Error::NotFound(_)) => None,
        Err(e) => return Err(e),
    };
    let base_mtime = current.as_ref().map(|doc| doc.mtime);
    if tag.is_some_and(|expected| expected != preview_tag(&old_text, current.as_ref().map(|doc| doc.text.as_str()))) {
        return Err(Error::Conflict { current: base_mtime });
    }
    let text = match parts {
        Some(selection) => merge_parts(&old_text, current.as_ref().map_or("", |doc| doc.text.as_str()), selection)?,
        None => old_text,
    };
    if let Some(cur) = &current {
        if cur.text != text {
            save_unthrottled(ws, &rel, &cur.text, "Before restore")?;
        }
    }
    // Guard the write as well: another writer might have saved during the backup.
    let req = FileWrite { path: rel.clone(), text, base_mtime, only_new: base_mtime.is_none(), apply_here: false };
    let written = files::write_text_checked(ws, &req, current.as_ref().map(|doc| doc.text.as_str()))?;
    if !written.written {
        return Err(Error::Conflict { current: Some(written.mtime) });
    }
    let label = if parts.is_some() { "Restored selected changes" } else { "Restored" };
    // The file is already committed. Return its new contents so open editors
    // refresh even when the extra history entry could not be recorded.
    if let Err(e) = save_unthrottled(ws, &rel, &req.text, label) {
        eprintln!("kandinsky: snapshot of {rel} after restore was not saved: {e}");
    }
    Ok(PageHistoryRestored { path: rel, text: req.text, mtime: written.mtime })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_failure_blocks_replacement_but_never_masks_a_committed_restore() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = "plan.md";
        let file = d.path().join(path);
        std::fs::write(&file, "saved\n").unwrap();
        let snap = create_snapshot(&ws, path, None).unwrap();
        // A directory at index.json blocks history writes even with elevated permissions.
        let index = bucket_dir(&ws, path).join("index.json");
        std::fs::rename(&index, index.with_extension("bak")).unwrap();
        std::fs::create_dir(&index).unwrap();
        std::fs::write(&file, "new work\n").unwrap();
        assert!(restore(&ws, path, snap.source, &snap.id).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new work\n");

        // Recreating a missing file requires no pre-restore snapshot.
        std::fs::rename(&file, file.with_extension("bak")).unwrap();
        let (detail, tag) = preview(&ws, path, snap.source, &snap.id).unwrap();
        let version = crate::api::PageHistoryRestore { path: path.into(), source: snap.source, id: snap.id };
        let req = PageHistorySelection { version, parts: detail.parts };
        let restored = restore_parts(&ws, &req, &tag).unwrap();
        let disk = files::read_text(&ws, path).unwrap();
        assert_eq!(restored.text, "saved\n");
        assert_eq!(disk.text, restored.text);
        assert_eq!(disk.mtime, restored.mtime);
    }

    #[test]
    fn selected_changes_use_saved_lines_and_leave_other_bytes_alone() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = "plan.md";
        let file = d.path().join(path);
        let saved = "Café ☕\r\nKeep this.\r\nOld middle\r\nSame\nLast";
        let current = "Title\r\nKeep this.\r\nNew middle\nSame\nLast\n";
        std::fs::write(&file, saved).unwrap();
        let snap = create_snapshot(&ws, path, None).unwrap();
        std::fs::write(&file, current).unwrap();
        let (detail, tag) = preview(&ws, path, snap.source, &snap.id).unwrap();
        assert_eq!(detail.parts, [[0, 1, 0, 1], [2, 3, 2, 3], [4, 5, 4, 5]]);
        assert_eq!(merge_parts(saved, current, &detail.parts).unwrap(), saved);
        let version = crate::api::PageHistoryRestore { path: path.into(), source: snap.source, id: snap.id };
        let req = PageHistorySelection { version, parts: vec![detail.parts[0], detail.parts[2]] };
        let result = restore_parts(&ws, &req, &tag).unwrap();
        assert_eq!(result.text, "Café ☕\r\nKeep this.\r\nNew middle\nSame\nLast");
        assert!(matches!(restore_parts(&ws, &req, &tag), Err(Error::Conflict { .. })));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), result.text);
        let entries = list(&ws, path).unwrap().entries;
        assert_eq!(entries[0].label, "Restored selected changes");
        assert_eq!(entries[1].label, "Before restore");
        assert_eq!(read_historical_text(&ws, path, entries[1].source, &entries[1].id).unwrap(), current);
    }

    #[test]
    fn selected_changes_support_insertions_and_deletions_only_at_real_boundaries() {
        let old = "lost\r\nunchanged\n";
        let now = "unchanged\nnew";
        let a = [0, 1, 0, 0];
        let b = [2, 2, 1, 2];
        assert_eq!(merge_parts(old, now, &[a]).unwrap(), "lost\r\nunchanged\nnew");
        assert_eq!(merge_parts(old, now, &[b]).unwrap(), "unchanged\n");
        assert_eq!(merge_parts("", "x", &[[0, 0, 0, 1]]).unwrap(), "");
        assert_eq!(merge_parts("x", "", &[[0, 1, 0, 0]]).unwrap(), "x");
        for invalid in [vec![], vec![a, a], vec![b, a], vec![[0, 2, 0, 2]], vec![[u32::MAX; 4]]] {
            assert!(matches!(merge_parts(old, now, &invalid), Err(Error::BadRequest(_))));
        }
        assert!(comparison("", &"\n".repeat(80_001)).is_none());
    }

    #[test]
    fn a_broken_primary_index_uses_the_mirror_and_two_bad_copies_are_not_overwritten() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = "notes.md";
        std::fs::write(d.path().join(path), "saved").unwrap();
        let snap = create_snapshot(&ws, path, None).unwrap();
        let dir = bucket_dir(&ws, path);
        std::fs::write(dir.join("index.json"), "{").unwrap();
        assert_eq!(entry_detail(&ws, path, snap.source, &snap.id).unwrap().old_text, "saved");
        create_snapshot(&ws, path, None).unwrap();
        assert_eq!(load_index(&dir, path).unwrap().entries.len(), 2);
        std::fs::write(dir.join("index.json"), "[]").unwrap();
        std::fs::write(dir.join("index.backup.json"), "{}").unwrap();
        assert!(list(&ws, path).unwrap().local_unavailable);
        assert!(create_snapshot(&ws, path, None).is_err());
        assert_eq!(std::fs::read_to_string(dir.join("index.json")).unwrap(), "[]");
        assert!(dir.join(format!("{}.snap", snap.id)).exists());
    }

    #[test]
    fn rapid_autosaves_preserve_the_intervening_version_of_another_editor() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        let path = "notes.md";
        record_edit(&ws, path, Some("start"), "first").unwrap();
        record_edit(&ws, path, Some("external"), "resumed").unwrap();
        record_edit(&ws, path, Some("resumed"), "latest").unwrap();
        let bucket = bucket_dir(&ws, path);
        let index = load_index(&bucket, path).unwrap();
        let texts: Vec<_> = index.entries.iter()
            .map(|entry| String::from_utf8(verified_bytes(&bucket, entry).unwrap()).unwrap()).collect();
        assert_eq!(texts, ["start", "first", "external", "latest"]);
    }

    #[test]
    fn a_failed_coalesced_save_leaves_the_previous_version_intact() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = "notes.md";
        record_edit(&ws, path, Some("start"), "next").unwrap();
        let dir = bucket_dir(&ws, path);
        let old = load_index(&dir, path).unwrap().entries.pop().unwrap();
        std::fs::remove_file(dir.join("index.json")).unwrap();
        std::fs::create_dir(dir.join("index.json")).unwrap();
        assert!(record_edit(&ws, path, Some("next"), "latest").is_err());
        assert_eq!(verified_bytes(&dir, &old).unwrap(), b"next");
        assert_eq!(load_index(&dir, path).unwrap().entries.last().unwrap().id, old.id);
    }

    #[test]
    fn restore_checks_both_sides_of_the_preview() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = "plan.md";
        let file = d.path().join(path);
        std::fs::write(&file, "old").unwrap();
        let snap = create_snapshot(&ws, path, None).unwrap();
        let tag = || preview(&ws, path, HistorySource::Snapshot, &snap.id).unwrap().1;
        let apply = |expected: &str| restore_checked(&ws, path, HistorySource::Snapshot, &snap.id, Some(expected));
        let original = tag();
        std::fs::write(&file, "new").unwrap();
        assert!(matches!(apply(&original), Err(Error::Conflict { .. })));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        let previewed = tag();
        let snapshot = bucket_dir(&ws, path).join(format!("{}.snap", snap.id));
        std::fs::write(&snapshot, "bad").unwrap();
        assert!(apply(&previewed).unwrap_err().to_string().contains("integrity check"));
        assert!(preview(&ws, path, HistorySource::Snapshot, &snap.id).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
        std::fs::write(&snapshot, "old").unwrap();
        std::fs::remove_file(&file).unwrap();
        let missing = tag();
        std::fs::write(&file, "").unwrap();
        assert!(matches!(apply(&missing), Err(Error::Conflict { .. })));
        assert_eq!(apply(&tag()).unwrap().text, "old");
    }

    #[test]
    fn snapshot_baseline_coalescing_git_diff_restore_and_pruning() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        std::fs::create_dir_all(d.path().join("notes")).unwrap();
        std::fs::write(d.path().join("notes/plan.md"), "# Plan\nInitial line\n").unwrap();

        if std::process::Command::new("git").arg("--version").output().is_ok() {
            let git = |args: &[&str]| {
                std::process::Command::new("git")
                    .arg("-C")
                    .arg(d.path())
                    .args(["-c", "user.name=Tester", "-c", "user.email=t@example.org"])
                    .args(args)
                    .output()
                    .unwrap()
            };
            git(&["init", "-q", "-b", "main"]);
            git(&["add", "notes/plan.md"]);
            git(&["commit", "-q", "-m", "Add initial plan"]);
        }

        record_edit(&ws, "notes/plan.md", Some("# Plan\nInitial line\n"), "# Plan\nEdit 1\n").unwrap();
        std::fs::write(d.path().join("notes/plan.md"), "# Plan\nEdit 1\n").unwrap();
        let h1 = list(&ws, "notes/plan.md").unwrap();
        let snaps1: Vec<_> = h1.entries.iter().filter(|e| e.source == HistorySource::Snapshot).collect();
        assert_eq!(snaps1.len(), 2);
        assert_eq!((snaps1[0].label.as_str(), snaps1[1].label.as_str()), ("Auto-saved", "Before edit"));
        assert!(d.path().join(".kandinsky/history/.gitignore").exists());

        record_edit(&ws, "notes/plan.md", Some("# Plan\nEdit 1\n"), "# Plan\nEdit 2\nExtra\n").unwrap();
        std::fs::write(d.path().join("notes/plan.md"), "# Plan\nEdit 2\nExtra\n").unwrap();
        let h2 = list(&ws, "notes/plan.md").unwrap();
        let snaps2: Vec<_> = h2.entries.iter().filter(|e| e.source == HistorySource::Snapshot).collect();
        assert_eq!(snaps2.len(), 2, "rapid auto-saves coalesce");
        if h2.git_repo {
            assert!(h2.entries.iter().any(|e| e.source == HistorySource::Git && e.label == "Add initial plan"));
        }

        let manual = create_snapshot(&ws, "notes/plan.md", Some("Milestone 1")).unwrap();
        assert_eq!(manual.label, "Milestone 1");

        let baseline_id = snaps2[1].id.clone();
        let detail = entry_detail(&ws, "notes/plan.md", HistorySource::Snapshot, &baseline_id).unwrap();
        assert!(detail.unified_diff.starts_with("diff --git a/notes/plan.md b/notes/plan.md\n"));
        assert_eq!((detail.added, detail.removed), (2, 1));

        let restored = restore(&ws, "notes/plan.md", HistorySource::Snapshot, &baseline_id).unwrap();
        assert_eq!(restored.text, "# Plan\nInitial line\n");
        assert_eq!(files::read_text(&ws, "notes/plan.md").unwrap().text, "# Plan\nInitial line\n");

        assert!(entry_detail(&ws, "notes/plan.md", HistorySource::Snapshot, "../evil").is_err());
        record_edit(&ws, ".kandinsky/config.toml", None, "x = 1\n").unwrap();

        for i in 0..45 {
            std::fs::write(d.path().join("notes/plan.md"), format!("v{i}\n")).unwrap();
            create_snapshot(&ws, "notes/plan.md", Some(&format!("Snap {i}"))).unwrap();
        }
        let final_snaps = list(&ws, "notes/plan.md").unwrap().entries.into_iter().filter(|e| e.source == HistorySource::Snapshot).count();
        assert_eq!(final_snaps, MAX_SNAPSHOTS);
    }
}
