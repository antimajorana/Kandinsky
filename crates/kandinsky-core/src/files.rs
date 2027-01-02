//! Tree listing and text/raw file IO for the editor panes.
use crate::api::{EntryKind, FileText, FileWrite, FileWritten, Mtime, TreeEntry};
use crate::{Error, Result, Workspace};
use crate::vault_write;

/// A save writes beside the file as `.<name>.kandinsky-tmp-<pid>-<nanos>` and renames it into place.
pub(crate) const WRITE_TMP: &str = ".kandinsky-tmp-";
/// Is this path such a temporary file? (They live for a moment; lists of the user's files skip them.)
/// Helpers built before the rename still write `.<name>.atlas-tmp-…` ([`crate::legacy::WRITE_TMP`]).
pub fn is_write_tmp(rel: &str) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    name.starts_with('.') && (name.contains(WRITE_TMP) || name.contains(crate::legacy::WRITE_TMP))
}

pub const MAX_TEXT_BYTES: u64 = 5 * 1024 * 1024;
/// A drawing keeps its pictures inside (Excalidraw's `files`, as data URLs): a page of pasted photos or scanned
/// pages passes 20 MB (seen: 60 pictures, 22.9 MB), and its pane loads it whole anyway.
pub const MAX_DRAWING_BYTES: u64 = 128 * 1024 * 1024;

/// How large a text file may be read or written through `/api/file`: a note is opened in the editor (5 MB),
/// a drawing in its own pane.
pub fn text_limit(rel: &str) -> u64 {
    if rel.ends_with(".excalidraw") || rel.ends_with(".excalidraw.md") || rel.ends_with(".excalidraw.json") {
        MAX_DRAWING_BYTES
    } else {
        MAX_TEXT_BYTES
    }
}

/// Whether the note at `path` says `shown: false` in its frontmatter (its first 4 KB: a companion's properties are few).
fn unshown(path: &std::path::Path) -> bool {
    use std::io::Read;
    let mut head = [0u8; 4096];
    let n = std::fs::File::open(path).and_then(|mut f| f.read(&mut head)).unwrap_or(0);
    let text = String::from_utf8_lossy(&head[..n]);
    let Some(fm) = kandinsky_text::frontmatter::yaml_head(&text) else { return false };
    fm.lines().any(|l| l.trim_end() == "shown: false")
}

/// [`unshown`]'s answers by the note's (time, size): a mail folder of thousands is listed again after every change in
/// it, and its notes do not change. A note changed in the last two seconds is not remembered (a second same-size save
/// within one tick of the file system's clock would keep its stamp); past [`UNSHOWN_MAX`] entries all are forgotten.
static UNSHOWN: std::sync::LazyLock<std::sync::Mutex<Unshown>> = std::sync::LazyLock::new(Default::default);
/// A note → (time, size) when read, and whether it was unshown.
type Unshown = std::collections::HashMap<std::path::PathBuf, (std::time::SystemTime, u64, bool)>;
const UNSHOWN_MAX: usize = 100_000;

fn unshown_cached(path: &std::path::Path, meta: &std::fs::Metadata) -> bool {
    let lock = || UNSHOWN.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(at) = meta.modified() else { return unshown(path) };
    if let Some(&(t, len, v)) = lock().get(path) {
        if t == at && len == meta.len() {
            return v;
        }
    }
    let v = unshown(path);
    if std::time::SystemTime::now().duration_since(at).is_ok_and(|age| age >= std::time::Duration::from_secs(2)) {
        let mut cache = lock();
        if cache.len() >= UNSHOWN_MAX {
            cache.clear();
        }
        cache.insert(path.to_path_buf(), (at, meta.len(), v));
    }
    v
}

/// Refuses a path that names the state folder of an earlier build left beside the one in use (`state_dir::stale_twin`):
/// it resolves to the folder in use, so trashing or moving "the old one" would take the live settings and plugins.
fn left_twin(ws: &Workspace, rel: &str) -> Result<()> {
    if crate::state_dir::names_stale_twin(ws.root(), rel) {
        return Err(Error::BadRequest(format!("{rel}: the state folder of an earlier build, left beside {}; it is not changed from here", crate::state_dir::STATE_DIR)));
    }
    Ok(())
}

/// One directory level, dirs first then by name. Ignored and hidden entries per `[files]` config; `all_hidden`: the
/// dotfiles too (the explorers' "Show hidden files", which then hide them by the same rule in the UI).
pub fn tree(ws: &Workspace, rel: &str, all_hidden: bool) -> Result<Vec<TreeEntry>> {
    let cfg = ws.config()?;
    let dir = ws.resolve(rel)?;
    if !dir.is_dir() {
        return Err(Error::NotFound(rel.into()));
    }
    let mut out = Vec::new();
    // at the top, the state folder of an earlier build left beside the one in use is not listed: its path means the other
    let twin = if dir == ws.root() { crate::state_dir::stale_twin(ws.root()) } else { None };
    for entry in std::fs::read_dir(&dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if twin.is_some_and(|t| name.eq_ignore_ascii_case(t)) {
            continue;
        }
        let hidden = name.starts_with('.') && !crate::state_dir::is_name(&name);
        if name == ".git" || is_write_tmp(&name) || (hidden && !cfg.files.show_hidden && !all_hidden) {
            continue;
        }
        let abs = entry.path();
        let path = ws.rel(&abs);
        let ignored = cfg.is_ignored(&path);
        if ignored && !cfg.files.show_ignored {
            continue;
        }
        // metadata() follows symlinks, so a link to a dir lists as a dir.
        let Ok(meta) = abs.metadata() else { continue }; // dangling symlink
        let kind = if meta.is_dir() { EntryKind::Dir } else { EntryKind::File };
        let size = (kind == EntryKind::File).then_some(meta.len());
        let modified = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64);
        let note = (kind == EntryKind::Dir)
            .then(|| format!("{path}/{}", crate::companion::file_name(&name)))
            .filter(|n| ws.resolve(n).is_ok_and(|p| p.is_file()));
        let unshown = kind == EntryKind::File && name.ends_with(".md") && unshown_cached(&abs, &meta);
        out.push(TreeEntry { name, path, kind, ignored, size, modified, note, unshown });
    }
    out.sort_by_cached_key(|e| (e.kind != EntryKind::Dir, e.name.to_lowercase()));
    Ok(out)
}

pub fn read_text(ws: &Workspace, rel: &str) -> Result<FileText> {
    let path = ws.resolve(rel)?;
    let file = std::fs::File::open(&path).map_err(|err| match path.metadata() {
        // Windows can refuse to open a directory before its type can be checked on the handle.
        Ok(meta) if meta.is_dir() => Error::BadRequest(format!("{rel} is a directory")),
        Ok(_) => err.into(),
        Err(_) => Error::NotFound(rel.into()),
    })?;
    let (text, mtime) = read_open_text(file, rel)?;
    Ok(FileText { path: ws.rel(&path), text, mtime })
}

/// The modification time and bytes come from the same file even if the path is replaced during the read.
fn read_open_text(file: std::fs::File, rel: &str) -> Result<(String, Mtime)> {
    use std::io::Read;

    let meta = file.metadata().map_err(|_| Error::NotFound(rel.into()))?;
    if meta.is_dir() {
        return Err(Error::BadRequest(format!("{rel} is a directory")));
    }
    let limit = text_limit(rel);
    if meta.len() > limit {
        return Err(Error::TooLarge(format!("{rel} is {} bytes (limit {limit})", meta.len())));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize + 1);
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(Error::TooLarge(format!("{rel} is larger than {limit} bytes")));
    }
    let text = String::from_utf8(bytes).map_err(|_| Error::NotText(rel.into()))?;
    Ok((text, Mtime::of(&meta)?))
}

/// Atomic (tmp + rename) write. With `base_mtime`, refuses to clobber a file changed since it was
/// read — including one deleted meanwhile.
pub fn write_text(ws: &Workspace, req: &FileWrite) -> Result<FileWritten> {
    write_text_checked(ws, req, None)
}

/// A restore depends on the exact bytes that were compared and backed up.
/// A second edit may have the same millisecond timestamp.
pub(crate) fn write_text_checked(ws: &Workspace, req: &FileWrite, expected: Option<&str>) -> Result<FileWritten> {
    let guard = match (req.base_mtime, req.only_new) {
        (Some(_), true) => return Err(Error::BadRequest("base_mtime and only_new together".into())),
        (Some(m), false) => Guard::Mtime(m),
        (None, true) => Guard::OnlyNew,
        (None, false) => Guard::None,
    };
    let limit = text_limit(&req.path);
    if req.text.len() as u64 > limit {
        return Err(Error::TooLarge(format!("{} would be {} bytes (limit {limit})", req.path, req.text.len())));
    }
    write_bytes(ws, &req.path, req.text.as_bytes(), guard, None, expected)
}

/// What a write checks before it replaces the file.
#[derive(Debug, Clone, Copy)]
pub enum Guard {
    /// Write whatever is there.
    None,
    /// Only if the file is still at the mtime the client read (else 409).
    Mtime(Mtime),
    /// Only if there is no such file; an existing one is kept (`written: false`). Atomic: the new file is linked into
    /// place, which fails when the name is taken, so two writers never both "create" it.
    OnlyNew,
}

/// Where the untouched original of a binary file is kept before its first overwrite.
pub const ORIGINALS_DIR: &str = ".kandinsky/originals";

/// Binary write (annotated PDFs). Before the first overwrite of a file, its original is kept under
/// `.kandinsky/originals/<rel>` — a hard link when possible, so it costs no space.
pub fn write_raw(ws: &Workspace, rel: &str, bytes: &[u8], base_mtime: Option<Mtime>) -> Result<FileWritten> {
    let keep = crate::state_dir::join(ws.root(), ORIGINALS_DIR).join(rel);
    write_bytes(ws, rel, bytes, base_mtime.map_or(Guard::None, Guard::Mtime), Some(&keep), None)
}

fn is_vault_config(ws: &Workspace, path: &std::path::Path) -> bool {
    if !path.file_name().is_some_and(|s| s.eq_ignore_ascii_case("config.toml")) { return false; }
    let config = crate::state_dir::join(ws.root(), crate::config::CONFIG_FILE);
    path == config || (cfg!(windows) && path.as_os_str().eq_ignore_ascii_case(config.as_os_str()))
}

fn write_bytes(ws: &Workspace, rel: &str, bytes: &[u8], guard: Guard, keep: Option<&std::path::Path>, expected: Option<&str>) -> Result<FileWritten> {
    let path = ws.resolve(rel)?;
    if path == ws.root() || path.is_dir() {
        return Err(Error::BadRequest(format!("{rel} is a directory")));
    }
    // the check and the write under the file's lock: a `modify` (a mark, a tick, a property) never lands between them
    let config = is_vault_config(ws, &path);
    vault_write::locked(&path, || checked_write(&path, bytes, guard, keep, expected, config))
}

fn checked_write(path: &std::path::Path, bytes: &[u8], guard: Guard, keep: Option<&std::path::Path>, expected: Option<&str>, config: bool) -> Result<FileWritten> {
    let existing = match std::fs::metadata(path) {
        Ok(meta) => Some(meta),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.into()),
    };
    match guard {
        Guard::None => {}
        Guard::Mtime(base) => {
            let current = existing.as_ref().map(Mtime::of).transpose()?;
            if current != Some(base) {
                return Err(Error::Conflict { current });
            }
        }
        Guard::OnlyNew => {
            if let Some(meta) = &existing {
                return Ok(FileWritten { mtime: Mtime::of(meta)?, written: false, template: None });
            }
        }
    }
    if expected.is_some() && existing.is_none() {
        return Err(Error::Conflict { current: None });
    }
    if config { crate::config::validate_edit(bytes)?; }
    if let Some(keep) = keep {
        if existing.as_ref().is_some_and(std::fs::Metadata::is_file) {
            if !keep.try_exists()? {
                vault_write::link_or_copy(path, keep)?;
            }
            if !keep.symlink_metadata()?.is_file() {
                return Err(Error::BadRequest("The original copy must be a regular file.".into()));
            }
        }
    }
    let written = match guard {
        Guard::OnlyNew => vault_write::create(path, bytes)? == vault_write::Created::New,
        Guard::None if keep.is_some() && existing.is_none() => {
            if vault_write::create(path, bytes)? == vault_write::Created::Taken {
                return Err(Error::Conflict { current: Some(Mtime::of(&path.metadata()?)?) });
            }
            true
        }
        Guard::None if expected.is_none() && keep.is_none() => {
            vault_write::write(path, bytes)?;
            true
        }
        Guard::None | Guard::Mtime(_) => {
            // The guard can wait for a lease and a large file can take time to flush.
            // Compare against the version we opened immediately before replacement.
            vault_write::write_checked(path, bytes, existing.as_ref(), expected)?;
            true
        }
    };
    Ok(FileWritten { mtime: Mtime::of(&std::fs::metadata(path)?)?, written, template: None })
}


/// The most one range answer carries: a `<video>` asks for `bytes=0-`, which must not read a 2 GB file into memory.
/// HTTP lets the answer be shorter than asked (its `Content-Range` says so); the reader asks again from there.
pub const MAX_RANGE_BYTES: u64 = 8 * 1024 * 1024;

/// Bytes `start..=end` of a raw file (an HTTP `Range`), the file's length and its type: a PDF viewer reads
/// a 70 MB book by pieces instead of waiting for all of it. `end` is clamped to the file and to `MAX_RANGE_BYTES`.
pub fn read_raw_range(ws: &Workspace, rel: &str, start: u64, end: u64) -> Result<(Vec<u8>, u64, String)> {
    use std::io::{Read, Seek, SeekFrom};
    let path = ws.resolve_readable(rel)?;
    if !path.is_file() {
        return Err(Error::NotFound(rel.into()));
    }
    let mime = mime_guess::from_path(&path).first_or_octet_stream().essence_str().to_string();
    let mut f = std::fs::File::open(&path)?;
    let len = f.metadata()?.len();
    let end = end.min(len.saturating_sub(1)).min(start.saturating_add(MAX_RANGE_BYTES - 1));
    if start > end || len == 0 {
        return Err(Error::BadRequest(format!("range {start}-{end} outside a file of {len} bytes")));
    }
    f.seek(SeekFrom::Start(start))?;
    let mut buf = vec![0; (end - start + 1) as usize];
    f.read_exact(&mut buf)?;
    Ok((buf, len, mime))
}

/// Saves a pasted/dropped file for `note` under `<note dir>/<attachment_folder>/`, never
/// overwriting: an existing name gets ` 1`, ` 2`… like Obsidian. Names are reduced to a safe
/// single path component that a wikilink can name (`[ ] | # ^` would end or cut the `![[…]]`).
pub fn attach(ws: &Workspace, note: &str, name: &str, bytes: &[u8]) -> Result<crate::api::Attached> {
    let folder = ws.config()?.editor.attachment_folder;
    let note_dir = note.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    let rel_dir =
        [note_dir, folder.trim_matches('/')].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join("/");
    let clean: String = name.chars().map(|c| if matches!(c, '/' | '\\' | '[' | ']' | '|' | '#' | '^') || c.is_control() { '_' } else { c }).collect();
    let clean = clean.trim().trim_start_matches('.').to_string();
    if clean.is_empty() {
        return Err(Error::BadRequest("empty file name".into()));
    }
    let (stem, ext) = match clean.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (clean.clone(), String::new()),
    };
    let dir = ws.resolve(if rel_dir.is_empty() { "." } else { &rel_dir })?;
    // each name is taken atomically: two files dropped at once with one name never overwrite each other
    let mut file = clean.clone();
    let mut n = 1;
    while vault_write::create(&dir.join(&file), bytes)? == vault_write::Created::Taken {
        file = format!("{stem} {n}{ext}");
        n += 1;
    }
    let path = if rel_dir.is_empty() { file.clone() } else { format!("{rel_dir}/{file}") };
    Ok(crate::api::Attached { embed: format!("![[{file}]]"), path })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bad_settings_edit_keeps_the_current_file_and_a_repair_can_still_save() {
        let (_dir, ws) = ws();
        let rel = crate::config::CONFIG_FILE;
        let path = ws.resolve(rel).unwrap();
        let original = "# manually configured\nvim = true\n";
        std::fs::write(&path, original).unwrap();
        for bad in [b"vim = ".as_slice(), b"vim = 42", &[255]] {
            assert!(matches!(write_bytes(&ws, rel, bad, Guard::None, None, None), Err(Error::BadRequest(_))));
            assert!(matches!(put_bytes(&ws, rel, bad, true), Err(Error::BadRequest(_))));
            assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        }
        std::fs::write(&path, "vim = ").unwrap();
        write_bytes(&ws, rel, original.as_bytes(), Guard::None, None, Some("vim = ")).unwrap();
        assert!(ws.config().unwrap().vim);
        assert_eq!(std::fs::read_to_string(path).unwrap(), original);
        write_bytes(&ws, "notes/config.toml", b"unfinished = ", Guard::None, None, None).unwrap();
    }

    #[test]
    fn a_save_in_flight_is_recognised_and_a_users_dotfile_is_not() {
        assert!(is_write_tmp(".kandinsky/.bookmarks.yaml.kandinsky-tmp-3410544-1791934156284501517"));
        assert!(is_write_tmp(".note.md.kandinsky-tmp-1-2"));
        assert!(!is_write_tmp("notes/kandinsky-tmp-ideas.md"));
        assert!(!is_write_tmp(".gitignore"));
    }

    fn ws() -> (tempfile::TempDir, Workspace) {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::create_dir_all(root.join(".kandinsky")).unwrap();
        std::fs::create_dir_all(root.join(".git")).unwrap();
        std::fs::create_dir_all(root.join("runs/big")).unwrap();
        std::fs::write(root.join("b.md"), "b").unwrap();
        std::fs::write(root.join("A.md"), "a").unwrap();
        std::fs::write(root.join(".hidden"), "h").unwrap();
        let w = Workspace::open(root).unwrap();
        (d, w)
    }

    #[test]
    fn a_drawing_with_its_pictures_may_be_larger_than_a_note() {
        let (d, w) = ws();
        let big = format!("{{\"files\":\"{}\"}}", "x".repeat(MAX_TEXT_BYTES as usize + 10));
        std::fs::write(d.path().join("notes/page.excalidraw"), &big).unwrap();
        std::fs::write(d.path().join("notes/huge.md"), &big).unwrap();
        assert_eq!(read_text(&w, "notes/page.excalidraw").unwrap().text.len(), big.len(), "the 22.9 MB drawing of 2026-10-18");
        assert!(matches!(read_text(&w, "notes/huge.md"), Err(Error::TooLarge(_))), "a note keeps the editor's limit");
        let save = |path: &str| write_text(&w, &FileWrite { path: path.into(), text: big.clone(), base_mtime: None, only_new: false, apply_here: false });
        assert!(save("notes/page2.excalidraw").is_ok());
        assert!(matches!(save("notes/huge2.md"), Err(Error::TooLarge(_))));
    }

    #[test]
    fn a_range_of_a_raw_file_is_read_by_itself_and_clamped_to_the_file() {
        let (d, w) = ws();
        std::fs::write(d.path().join("book.pdf"), b"0123456789").unwrap();
        let (b, len, mime) = read_raw_range(&w, "book.pdf", 2, 5).unwrap();
        assert_eq!((b.as_slice(), len, mime.as_str()), (&b"2345"[..], 10, "application/pdf"));
        assert_eq!(read_raw_range(&w, "book.pdf", 7, u64::MAX).unwrap().0, b"789"); // `bytes=7-`
        assert!(read_raw_range(&w, "book.pdf", 12, 20).is_err());
        assert!(read_raw_range(&w, "missing.pdf", 0, 1).is_err());
        std::fs::write(d.path().join("film.mp4"), vec![7u8; MAX_RANGE_BYTES as usize + 5]).unwrap();
        let (b, len, _) = read_raw_range(&w, "film.mp4", 0, u64::MAX).unwrap();
        assert_eq!((b.len() as u64, len), (MAX_RANGE_BYTES, MAX_RANGE_BYTES + 5), "`bytes=0-` answers one piece");
    }

    #[test]
    fn attach_saves_beside_the_note_without_overwriting() {
        let (_d, w) = ws();
        let a = attach(&w, "notes/x.md", "Pasted image.png", b"1").unwrap();
        assert_eq!(
            (a.path.as_str(), a.embed.as_str()),
            ("notes/attachments/Pasted image.png", "![[Pasted image.png]]")
        );
        let b = attach(&w, "notes/x.md", "Pasted image.png", b"2").unwrap();
        assert_eq!(b.path, "notes/attachments/Pasted image 1.png");
        let c = attach(&w, "top.md", "../../evil.sh", b"3").unwrap();
        // traversal is flattened into one harmless name inside the attachments folder
        assert!(c.path.starts_with("attachments/") && c.path.matches('/').count() == 1, "{}", c.path);
        assert!(attach(&w, "a.md", "  ", b"").is_err());
        let d = attach(&w, "a.md", "Shot [1] #2|^x.png", b"4").unwrap();
        assert_eq!(d.embed, "![[Shot _1_ _2__x.png]]", "a name the embed can hold");
    }

    #[test]
    fn tree_is_dirs_first_and_filtered() {
        let (_d, w) = ws();
        let entries = tree(&w, "", false).unwrap();
        let names: Vec<_> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, [".kandinsky", "notes", "runs", "A.md", "b.md"]);
        assert!(entries.iter().all(|e| e.ignored == (e.name == "runs")));
        let all: Vec<_> = tree(&w, "", true).unwrap().into_iter().map(|e| e.name).collect();
        assert!(all.contains(&".hidden".to_string()) && !all.contains(&".git".to_string()), "asked: dotfiles too, never .git");
        std::fs::write(w.root().join(".kandinsky/config.toml"), "[files]\nshow_ignored = false\nshow_hidden = true\n")
            .unwrap();
        let names: Vec<_> = tree(&w, "", false).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, [".kandinsky", "notes", ".hidden", "A.md", "b.md"], ".git stays hidden always");
    }

    #[test]
    fn tree_names_a_folders_own_note_and_unshown_companions() {
        let (_d, w) = ws();
        std::fs::create_dir_all(w.root().join("refs/k")).unwrap();
        std::fs::write(w.root().join("refs/k/k.md"), "---\ncitekey: k\n---\n").unwrap();
        std::fs::write(w.root().join("refs/k/data.md"), "---\ntitle: d\nshown: false\n---\n# d\n").unwrap();
        std::fs::write(w.root().join("refs/k/mine.md"), "# shown: false is only text here\n").unwrap();
        let top = tree(&w, "refs", false).unwrap();
        assert_eq!(top[0].note.as_deref(), Some("refs/k/k.md"));
        let inner = tree(&w, "refs/k", false).unwrap();
        let unshown: Vec<_> = inner.iter().filter(|e| e.unshown).map(|e| e.name.as_str()).collect();
        assert_eq!(unshown, ["data.md"]);
        assert!(tree(&w, "", false).unwrap().iter().all(|e| e.note.is_none()), "notes/ has no notes/notes.md");
    }

    #[test]
    fn an_unshown_answer_is_remembered_until_the_note_changes() {
        let (_d, w) = ws();
        let f = w.root().join("m.md");
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(60);
        let put = |text: &str, at: std::time::SystemTime| {
            std::fs::write(&f, text).unwrap();
            std::fs::File::options().write(true).open(&f).unwrap().set_modified(at).unwrap();
        };
        let unshown = || tree(&w, "", false).unwrap().iter().any(|e| e.name == "m.md" && e.unshown);
        put("---\nshown: false\n---\n", old);
        assert!(unshown());
        assert!(unshown(), "the second listing from the cache");
        put("---\nshown: true\n---\n", old + std::time::Duration::from_secs(1));
        assert!(!unshown(), "a new time: read again");
    }

    #[test]
    fn write_then_conflict_on_stale_mtime() {
        let (_d, w) = ws();
        let first =
            write_text(&w, &FileWrite { path: "notes/n.md".into(), text: "one".into(), base_mtime: None, only_new: false, apply_here: false }).unwrap();
        assert_eq!(read_text(&w, "notes/n.md").unwrap().text, "one");
        let stale = Mtime(first.mtime.0 - 1000);
        let err = write_text(&w, &FileWrite { path: "notes/n.md".into(), text: "two".into(), base_mtime: Some(stale), only_new: false, apply_here: false });
        assert!(matches!(err, Err(Error::Conflict { current: Some(m) }) if m == first.mtime));
        write_text(&w, &FileWrite { path: "notes/n.md".into(), text: "two".into(), base_mtime: Some(first.mtime), only_new: false, apply_here: false })
            .unwrap();
        assert_eq!(read_text(&w, "notes/n.md").unwrap().text, "two");
        // No temp files left behind.
        assert_eq!(std::fs::read_dir(w.root().join("notes")).unwrap().count(), 1);
    }

    #[test]
    fn restore_checks_content_even_with_matching_mtime() {
        let (_d, w) = ws();
        let path = "restore.md";
        let prefix = "x".repeat(16 * 1024);
        let before = format!("{prefix}old");
        let after = format!("{prefix}new");
        std::fs::write(w.root().join(path), &after).unwrap();
        let current = read_text(&w, path).unwrap().mtime;
        let req = FileWrite { path: path.into(), text: "restored".into(), base_mtime: Some(current), only_new: false, apply_here: false };
        for stale in [&before, &prefix, &format!("{after}more")] {
            assert!(matches!(write_text_checked(&w, &req, Some(stale)), Err(Error::Conflict { current: Some(m) }) if m == current));
        }
        assert_eq!(read_text(&w, path).unwrap().text, after);
        assert!(write_text_checked(&w, &req, Some(&after)).unwrap().written);
        assert_eq!(read_text(&w, path).unwrap().text, req.text);
    }

    #[test]
    fn an_edit_while_waiting_for_a_lease_aborts_the_save_even_with_the_same_time_and_size() {
        struct Interloper(std::path::PathBuf);
        impl vault_write::WriteGuard for Interloper {
            fn before(&self, _: &str, _: &vault_write::WriteKind, _: Option<vault_write::ContentHash>) -> Result<()> {
                let at = self.0.metadata()?.modified()?;
                std::fs::write(&self.0, "new")?;
                std::fs::File::options().write(true).open(&self.0)?.set_modified(at)?;
                Ok(())
            }
            fn after(&self, _: &str, _: &vault_write::WriteKind, _: Option<vault_write::ContentHash>) {
                panic!("a stale save cannot commit");
            }
        }

        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        let file = ws.root().join("note.md");
        std::fs::write(&file, "old").unwrap();
        let base_mtime = Some(read_text(&ws, "note.md").unwrap().mtime);
        let req = FileWrite { path: "note.md".into(), text: "ours".into(), base_mtime, only_new: false, apply_here: false };
        ws.set_write_guard(std::sync::Arc::new(Interloper(file.clone())));
        let result = write_text_checked(&ws, &req, Some("old"));
        ws.clear_write_guard();
        assert!(matches!(result, Err(Error::Conflict { current }) if current == base_mtime));
        assert_eq!(std::fs::read(&file).unwrap(), b"new");
        assert!(!std::fs::read_dir(ws.root()).unwrap().any(|e| is_write_tmp(&e.unwrap().file_name().to_string_lossy())));
    }

    #[test]
    fn a_text_read_keeps_the_mtime_of_its_open_file_after_replacement() {
        let (_d, w) = ws();
        let path = w.root().join("b.md");
        let old = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
        std::fs::File::options().write(true).open(&path).unwrap().set_modified(old).unwrap();
        let file = std::fs::File::open(&path).unwrap();

        std::fs::rename(&path, w.root().join("old.md")).unwrap();
        std::fs::write(&path, "replacement").unwrap();
        assert_eq!(read_open_text(file, "b.md").unwrap(), ("b".to_string(), Mtime(1_700_000_000_000)));
        let replacement = read_text(&w, "b.md").unwrap();
        assert_eq!(replacement.text, "replacement");
        assert_ne!(replacement.mtime, Mtime(1_700_000_000_000));
    }

    #[test]
    fn only_new_creates_once_and_never_replaces() {
        let (_d, w) = ws();
        let new = |text: &str| FileWrite { path: "notes/d.excalidraw".into(), text: text.into(), base_mtime: None, only_new: true, apply_here: false };
        assert!(write_text(&w, &new("first")).unwrap().written);
        let again = write_text(&w, &new("second")).unwrap();
        assert!(!again.written, "an existing file is kept, and the answer says so");
        assert_eq!(read_text(&w, "notes/d.excalidraw").unwrap().text, "first");
        assert_eq!(std::fs::read_dir(w.root().join("notes")).unwrap().count(), 1, "no temp file left");
        let both = FileWrite { base_mtime: Some(again.mtime), ..new("x") };
        assert!(matches!(write_text(&w, &both), Err(Error::BadRequest(_))));
    }

    #[test]
    fn text_reads_reject_missing_files_directories_and_non_utf8() {
        let (_d, w) = ws();
        assert!(matches!(read_text(&w, "missing.md"), Err(Error::NotFound(_))));
        assert!(matches!(read_text(&w, "notes"), Err(Error::BadRequest(_))));
        std::fs::write(w.root().join("bin.dat"), [0xff, 0xfe, 0x00]).unwrap();
        assert!(matches!(read_text(&w, "bin.dat"), Err(Error::NotText(_))));
    }
}

// --- managing files from the tree ----------------------------------------------------------------

/// A new, empty folder (parents created).
pub fn mkdir(ws: &Workspace, rel: &str) -> Result<()> {
    let p = ws.resolve(rel)?;
    if p.exists() {
        return Err(Error::Conflict { current: None });
    }
    vault_write::mkdir(&p)
}

/// A file's bytes as given (an upload from the explorer, the local copy of a remote file); parents created.
/// An existing file is a 409 unless `replace`; a folder is never replaced.
pub fn put_bytes(ws: &Workspace, rel: &str, bytes: &[u8], replace: bool) -> Result<()> {
    let p = ws.resolve(rel)?;
    if p.is_dir() || (p.exists() && !replace) {
        return Err(Error::Conflict { current: None });
    }
    if is_vault_config(ws, &p) { crate::config::validate_edit(bytes)?; }
    if replace {
        return vault_write::write(&p, bytes);
    }
    match vault_write::create(&p, bytes)? {
        vault_write::Created::New => Ok(()),
        vault_write::Created::Taken => Err(Error::Conflict { current: None }),
    }
}

/// Move / rename inside the workspace; never overwrites (409).
pub fn move_path(ws: &Workspace, from: &str, to: &str) -> Result<()> {
    let (a, b) = move_paths(ws, from, to)?;
    if case_only(&a, &b) {
        vault_write::rename(&a, &b)?;
    } else {
        vault_write::rename_new(&a, &b)?;
    }
    // a drawing's companion note follows it; a failure there never undoes the move
    if let Err(e) = crate::drawing_note::moved(ws, from, to) {
        eprintln!("kandinsky: the note of {from} did not follow it to {to}: {e}");
    }
    let _ = comments_follow(ws, b.is_dir(), from, to);
    Ok(())
}

/// A checked source and destination for a move. Preview uses the same path rules as the actual rename.
pub(crate) fn move_paths(ws: &Workspace, from: &str, to: &str) -> Result<(std::path::PathBuf, std::path::PathBuf)> {
    left_twin(ws, from)?;
    left_twin(ws, to)?;
    let (a, b) = (ws.resolve(from)?, ws.resolve(to)?);
    if !a.exists() || a == ws.root() {
        return Err(Error::NotFound(from.into()));
    }
    if b.symlink_metadata().is_ok() && !case_only(&a, &b) {
        return Err(Error::Conflict { current: None });
    }
    if a.is_dir() && b.starts_with(&a) {
        return Err(Error::BadRequest("a folder cannot be moved into itself".into()));
    }
    if b.ancestors().skip(1).find(|p| p.exists()).is_some_and(|p| !p.is_dir()) {
        return Err(Error::BadRequest("the move destination has a file in its folder path".into()));
    }
    Ok((a, b))
}

/// A note's margin comments go where the note went; a folder's notes each keep theirs.
fn comments_follow(ws: &Workspace, dir: bool, from: &str, to: &str) -> Result<()> {
    if dir {
        crate::comments::moved_tree(ws.root(), from, to)
    } else {
        crate::comments::moved(ws.root(), from, to)
    }
}

/// A note or folder sent to the system Trash: its comments go, since a restore from there happens outside the app and
/// cannot bring them back; kept, they would turn up on the next note made at that path.
fn comments_dropped(ws: &Workspace, dir: bool, rel: &str) {
    let _ = if dir { crate::comments::removed_tree(ws.root(), rel) } else { crate::comments::removed(ws.root(), rel) };
}

/// `Note.md` → `note.md` on a case-insensitive file system (Windows, macOS): `to` "exists" because it is `from` itself.
fn case_only(a: &std::path::Path, b: &std::path::Path) -> bool {
    if a == b || a.to_string_lossy().to_lowercase() != b.to_string_lossy().to_lowercase() { return false; }
    // Windows' file_id is the creation timestamp. In a case-sensitive directory
    // two different files can have the same timestamp. Require the same actual
    // on-disk spelling before allowing a non-exclusive case change there.
    #[cfg(windows)]
    if !matches!((crate::paths::real(a), crate::paths::real(b)), (Ok(x), Ok(y)) if x == y) { return false; }
    let id = |p: &std::path::Path| std::fs::symlink_metadata(p).ok().map(|m| crate::platform::proc::file_id(&m)).filter(|n| *n != 0);
    matches!((id(a), id(b)), (Some(left), Some(right)) if left == right)
}

/// Delete = to the desktop Trash (platform/trash.rs: gio, Finder, the Recycle Bin; recoverable from the file manager);
/// without one, into `.kandinsky/trash/<timestamp>/` (still recoverable). Never a hard delete.
pub fn trash(ws: &Workspace, rel: &str) -> Result<String> {
    trash_with_undo(ws, rel, false)
}

/// In-app Undo needs the actual recovery path, which the operating system
/// does not return. Guest folders and the app's own files keep their normal policy.
pub(crate) fn trash_with_undo(ws: &Workspace, rel: &str, vault: bool) -> Result<String> {
    left_twin(ws, rel)?;
    let p = ws.resolve(rel)?;
    // the resolved path, not the text: `.` or `./` is the vault itself
    if !p.exists() || p == ws.root() {
        return Err(Error::NotFound(rel.into()));
    }
    let dir = p.is_dir();
    // tests never touch the user's desktop Trash (KANDINSKY_VAULT_TRASH: the e2e server, whose vault may sit on the home disk)
    let recoverable = vault && !crate::guest::is_guest(ws.root()) && !crate::state_dir::is_state_rel(rel);
    if !recoverable && !cfg!(test) && crate::env::var_os("VAULT_TRASH").is_none() {
        let kind = if dir { vault_write::WriteKind::RemoveDir } else { vault_write::WriteKind::Remove };
        // no system Trash, or one that refused, is an error, not a success: the guard then hands the mirror's lease back
        // with the file as it is, instead of telling the server it is gone (the vault's trash below would then be
        // refused, and the path stay unwritable)
        let failed = std::cell::Cell::new(false);
        let system = || {
            crate::platform::trash::to_system(&p).map_err(|e| {
                failed.set(true);
                Error::Other(anyhow::anyhow!(e))
            })
        };
        match vault_write::guarded(&p, kind, system) {
            Ok(()) => {
                comments_dropped(ws, dir, rel.trim_matches('/'));
                return Ok("the Trash".into());
            }
            Err(_) if failed.get() => {}
            Err(e) => return Err(e),
        }
    }
    let to = to_vault_trash(ws.root(), rel.trim_matches('/'))?;
    // the comments go into the trash with the note: the Trash's restore is a move back, which brings them along
    let _ = comments_follow(ws, dir, rel.trim_matches('/'), &to);
    Ok(to.rsplit_once(&format!("/{}", rel.trim_matches('/'))).map_or(to.clone(), |(stamp, _)| stamp.to_string()))
}

/// Moves `rel` (a file or folder of the vault) to `.kandinsky/trash/<stamp>/<rel>` and says where, vault-relative: the one
/// way anything goes to the vault's trash. A path this second already put there gets a stamp of its own (`-1`…): a
/// rename would replace it.
pub(crate) fn to_vault_trash(root: &std::path::Path, rel: &str) -> Result<String> {
    let to = trash_slot(root, rel)?;
    // Two windows can pick the same slot. Never replace a recovery copy
    // that appeared after the lookup, or follow a redirected Trash outside the vault.
    vault_write::rename_new(&crate::state_dir::join(root, rel), &crate::paths::safe_join(root, &to)?)?;
    Ok(to)
}

/// Lines taken out of `rel` (a deleted capture), kept as `.kandinsky/trash/<stamp>/<rel>`: recoverable as a file is.
pub(crate) fn lines_to_vault_trash(root: &std::path::Path, rel: &str, lines: &str) -> Result<String> {
    let to = trash_slot(root, rel)?;
    let abs = crate::state_dir::join(root, &to);
    if let Some(dir) = abs.parent() {
        vault_write::mkdir(dir)?;
    }
    // the slot was free a moment ago; taken since, the lines must not vanish with the triage
    if vault_write::create(&abs, lines.as_bytes())? == vault_write::Created::Taken {
        return Err(Error::Conflict { current: None });
    }
    Ok(to)
}

/// A free `.kandinsky/trash/<stamp>/<rel>`, vault-relative.
fn trash_slot(root: &std::path::Path, rel: &str) -> Result<String> {
    let now = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    (0..1000)
        .map(|n| if n == 0 { format!(".kandinsky/trash/{now}/{rel}") } else { format!(".kandinsky/trash/{now}-{n}/{rel}") })
        .find(|to| !crate::state_dir::join(root, to).exists()) // the folder that is there (`.atlas` until migrated)
        .ok_or_else(|| Error::BadRequest("the trash is full for this second".into()))
}

#[cfg(test)]
mod manage_tests {
    use super::*;

    #[test]
    fn mkdir_move_trash_never_overwrite_or_hard_delete() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        mkdir(&ws, "notes/new").unwrap();
        assert!(mkdir(&ws, "notes/new").is_err(), "exists");
        std::fs::write(d.path().join("a.md"), "A").unwrap();
        std::fs::write(d.path().join("b.md"), "B").unwrap();
        assert!(move_path(&ws, "a.md", "b.md").is_err(), "no overwrite");
        if !d.path().join("A.md").exists() {
            // a case-sensitive file system: `B.md` is another file than `b.md`, never replaced
            std::fs::write(d.path().join("B.md"), "B2").unwrap();
            assert!(move_path(&ws, "B.md", "b.md").is_err(), "no overwrite by a name differing in case");
            std::fs::remove_file(d.path().join("B.md")).unwrap();
        }
        move_path(&ws, "a.md", "notes/new/a.md").unwrap();
        assert_eq!(std::fs::read_to_string(d.path().join("notes/new/a.md")).unwrap(), "A");
        assert!(move_path(&ws, "a.md", "c.md").is_err(), "gone");
        let to = trash(&ws, "b.md").unwrap();
        assert!(!d.path().join("b.md").exists());
        assert!(to == "the Trash" || d.path().join(&to).join("b.md").exists(), "recoverable: {to}");
        assert!(trash(&ws, "").is_err() && move_path(&ws, "../x", "y").is_err());
        assert!(trash(&ws, ".").is_err() && trash(&ws, "./").is_err(), "never the vault itself");
        assert!(move_path(&ws, ".", "elsewhere").is_err());
        // the same path trashed twice in a second: both kept
        let twice: Vec<String> = ["one", "two"].iter().map(|t| { std::fs::write(d.path().join("c.md"), t).unwrap(); to_vault_trash(d.path(), "c.md").unwrap() }).collect();
        assert_ne!(twice[0], twice[1]);
        assert_eq!([0, 1].map(|i| std::fs::read_to_string(d.path().join(&twice[i])).unwrap()), ["one", "two"]);
    }

    #[test]
    fn vault_trash_keeps_hidden_contents_and_refuses_a_replacement() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        mkdir(&ws, "notes").unwrap();
        let path = d.path().join("notes/.private.md");
        std::fs::write(&path, "original").unwrap();
        let stamp = trash_with_undo(&ws, "notes", true).unwrap();
        assert!(stamp.starts_with(".kandinsky/trash/"));
        let from = format!("{stamp}/notes");
        mkdir(&ws, "notes").unwrap();
        std::fs::write(&path, "replacement").unwrap();
        assert!(matches!(move_path(&ws, &from, "notes"), Err(Error::Conflict { .. })));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "replacement");
        assert_eq!(std::fs::read_to_string(d.path().join(from).join(".private.md")).unwrap(), "original");
    }

    #[test]
    fn case_change_never_replaces_a_distinct_sibling() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        std::fs::write(d.path().join("note.md"), "first").unwrap();
        if d.path().join("NOTE.md").exists() {
            move_path(&ws, "note.md", "NOTE.md").unwrap();
            assert_eq!(std::fs::read_to_string(d.path().join("NOTE.md")).unwrap(), "first");
        } else {
            std::fs::write(d.path().join("NOTE.md"), "second").unwrap();
            assert!(matches!(move_path(&ws, "note.md", "NOTE.md"), Err(Error::Conflict { .. })));
            assert_eq!(std::fs::read_to_string(d.path().join("note.md")).unwrap(), "first");
            assert_eq!(std::fs::read_to_string(d.path().join("NOTE.md")).unwrap(), "second");
        }
    }

    #[test]
    fn move_rejects_destination_created_after_preflight() {
        use std::sync::{
            atomic::{AtomicBool, Ordering},
            Arc,
        };
        struct Interloper {
            destination: std::path::PathBuf,
            aborted: Arc<AtomicBool>,
        }
        impl crate::vault_write::WriteGuard for Interloper {
            fn before(
                &self,
                _: &str,
                _: &crate::vault_write::WriteKind,
                _: Option<crate::vault_write::ContentHash>,
            ) -> Result<()> {
                std::fs::write(&self.destination, "intervening")?;
                Ok(())
            }
            fn after(&self, _: &str, _: &crate::vault_write::WriteKind, _: Option<crate::vault_write::ContentHash>) {
                panic!("a failed move cannot commit the guard");
            }
            fn abort(&self, _: &str, _: &crate::vault_write::WriteKind) {
                self.aborted.store(true, Ordering::SeqCst);
            }
        }
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        std::fs::write(d.path().join("source.md"), "source").unwrap();
        let aborted = Arc::new(AtomicBool::new(false));
        ws.set_write_guard(Arc::new(Interloper { destination: d.path().join("target.md"), aborted: aborted.clone() }));
        let result = move_path(&ws, "source.md", "target.md");
        ws.clear_write_guard();
        assert!(matches!(result, Err(Error::Conflict { .. })));
        assert!(aborted.load(Ordering::SeqCst));
        assert_eq!(std::fs::read_to_string(d.path().join("source.md")).unwrap(), "source");
        assert_eq!(std::fs::read_to_string(d.path().join("target.md")).unwrap(), "intervening");
    }

    #[test]
    fn move_folder_to_new_nested_parents_does_not_replace_a_folder() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        std::fs::create_dir(d.path().join("source")).unwrap();
        std::fs::write(d.path().join("source/note.md"), "note").unwrap();
        move_path(&ws, "source", "new/deep/destination").unwrap();
        assert_eq!(std::fs::read_to_string(d.path().join("new/deep/destination/note.md")).unwrap(), "note");
        std::fs::create_dir(d.path().join("other")).unwrap();
        std::fs::write(d.path().join("other/other.md"), "other").unwrap();
        assert!(matches!(move_path(&ws, "other", "new/deep/destination"), Err(Error::Conflict { .. })));
        assert_eq!(std::fs::read_to_string(d.path().join("other/other.md")).unwrap(), "other");
        assert_eq!(std::fs::read_to_string(d.path().join("new/deep/destination/note.md")).unwrap(), "note");
    }

    #[test]
    fn comments_follow_folder_moves_and_come_back_from_the_trash() {
        use crate::comments::{list, mutate, CommentAction, CommentMutation};
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        std::fs::create_dir_all(d.path().join("notes/Proj")).unwrap();
        for p in ["notes/Proj/A.md", "notes/B.md"] {
            std::fs::write(d.path().join(p), "text").unwrap();
            let action = CommentAction::Add { from: 0, to: 4, quote: "text".into(), anchor_line: 1, text: "why".into(), author: "".into() };
            mutate(d.path(), &CommentMutation { path: p.into(), action }).unwrap();
        }
        let count = |p: &str| list(d.path(), p).unwrap().len();
        move_path(&ws, "notes/Proj", "notes/Project").unwrap();
        assert_eq!((count("notes/Proj/A.md"), count("notes/Project/A.md")), (0, 1), "a folder rename");

        // a file trashed and restored from the vault's trash
        let stamp = trash(&ws, "notes/B.md").unwrap();
        assert_eq!(count("notes/B.md"), 0);
        move_path(&ws, &format!("{stamp}/notes/B.md"), "notes/B.md").unwrap();
        assert_eq!(count("notes/B.md"), 1, "restored with its comments");

        // a folder trashed, then one note restored out of it
        let stamp = trash(&ws, "notes/Project").unwrap();
        move_path(&ws, &format!("{stamp}/notes/Project/A.md"), "notes/A.md").unwrap();
        assert_eq!(count("notes/A.md"), 1, "restored out of a trashed folder");

        // a whole folder trashed and restored
        std::fs::create_dir_all(d.path().join("notes/Proj")).unwrap();
        move_path(&ws, "notes/A.md", "notes/Proj/A.md").unwrap();
        let stamp = trash(&ws, "notes/Proj").unwrap();
        assert_eq!(count("notes/Proj/A.md"), 0);
        move_path(&ws, &format!("{stamp}/notes/Proj"), "notes/Proj").unwrap();
        assert_eq!(count("notes/Proj/A.md"), 1, "a folder restored with its notes' comments");
    }

    #[test]
    fn a_note_sent_to_the_system_trash_leaves_no_comments_for_the_next_one_at_its_path() {
        use crate::comments::{list, mutate, CommentAction, CommentMutation};
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        for p in ["notes/Meeting.md", "notes/Proj/A.md", "notes/Project.md"] {
            let action = CommentAction::Add { from: 0, to: 4, quote: "text".into(), anchor_line: 1, text: "why".into(), author: "".into() };
            mutate(d.path(), &CommentMutation { path: p.into(), action }).unwrap();
        }
        let count = |p: &str| list(d.path(), p).unwrap().len();
        // what the system-Trash branch of `trash` does after the move (tests never reach the user's Trash)
        comments_dropped(&ws, false, "notes/Meeting.md");
        comments_dropped(&ws, true, "notes/Proj");
        assert_eq!((count("notes/Meeting.md"), count("notes/Proj/A.md")), (0, 0));
        assert_eq!(count("notes/Project.md"), 1, "a sibling folder's note keeps its comments");
    }

    #[test]
    fn uploaded_bytes_land_as_given_and_replace_only_when_asked() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        std::fs::create_dir_all(d.path().join("notes")).unwrap();
        put_bytes(&ws, "in/new/p.bin", &[0, 1, 2], false).unwrap();
        assert_eq!(std::fs::read(d.path().join("in/new/p.bin")).unwrap(), [0, 1, 2]);
        assert!(matches!(put_bytes(&ws, "in/new/p.bin", b"x", false), Err(Error::Conflict { .. })));
        put_bytes(&ws, "in/new/p.bin", b"x", true).unwrap();
        assert_eq!(std::fs::read(d.path().join("in/new/p.bin")).unwrap(), b"x");
        assert!(put_bytes(&ws, "notes", b"x", true).is_err(), "a folder is never replaced");
        assert!(put_bytes(&ws, "../out.bin", b"x", true).is_err());
        let e = tree(&ws, "in/new", false).unwrap();
        assert_eq!((e[0].size, e[0].modified.is_some()), (Some(1), true));
    }

    #[test]
    fn an_upload_without_replace_leaves_a_file_created_during_the_upload() {
        struct Arrival(std::path::PathBuf);
        impl vault_write::WriteGuard for Arrival {
            fn before(&self, _: &str, _: &vault_write::WriteKind, current: Option<vault_write::ContentHash>) -> Result<()> {
                assert!(current.is_none());
                std::fs::write(&self.0, b"another upload")?;
                Ok(())
            }
            fn after(&self, _: &str, _: &vault_write::WriteKind, _: Option<vault_write::ContentHash>) {}
        }

        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = ws.root().join("upload.bin");
        ws.set_write_guard(std::sync::Arc::new(Arrival(path.clone())));
        let written = put_bytes(&ws, "upload.bin", b"later upload", false);
        ws.clear_write_guard();
        assert!(matches!(written, Err(Error::Conflict { .. })));
        assert_eq!(std::fs::read(path).unwrap(), b"another upload");
    }

    #[test]
    fn a_folder_in_the_original_slot_cannot_authorize_overwriting_a_pdf() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        write_raw(&ws, "paper.pdf", b"first", None).unwrap();
        let slot = ws.root().join(ORIGINALS_DIR).join("paper.pdf");
        std::fs::create_dir_all(&slot).unwrap();
        assert!(write_raw(&ws, "paper.pdf", b"annotated", None).is_err());
        assert_eq!(std::fs::read(ws.root().join("paper.pdf")).unwrap(), b"first");
        assert!(slot.is_dir());
    }

    #[test]
    fn a_stale_binary_save_does_not_claim_the_original() {
        let d = tempfile::tempdir().unwrap();
        let ws = Workspace::open(d.path()).unwrap();
        let path = ws.root().join("book.pdf");
        let original = ws.root().join(ORIGINALS_DIR).join("book.pdf");
        std::fs::write(&path, b"first version").unwrap();
        assert!(matches!(write_raw(&ws, "book.pdf", b"stale edit", Some(Mtime(0))), Err(Error::Conflict { .. })));
        assert!(!original.exists());
        assert_eq!(std::fs::read(&path).unwrap(), b"first version");

        std::fs::write(&path, b"new original").unwrap();
        let current = Mtime::of(&std::fs::metadata(&path).unwrap()).unwrap();
        write_raw(&ws, "book.pdf", b"first edit", Some(current)).unwrap();
        write_raw(&ws, "book.pdf", b"second edit", None).unwrap();
        assert_eq!(std::fs::read(path).unwrap(), b"second edit");
        assert_eq!(std::fs::read(original).unwrap(), b"new original");
    }
}
