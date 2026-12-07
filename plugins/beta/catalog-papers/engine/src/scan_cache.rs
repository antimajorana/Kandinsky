//! Disposable persistent cache (`.kandinsky/cache/plugins/catalog-papers/scan-cache-v1.json`) for
//! `scan_external_roots` and `check_external_roots`. Vault Markdown files remain the sole source of truth;
//! deleting or corrupting this file safely triggers a fresh rebuild.
use crate::entry;
use crate::firstpage::FirstPage;
use crate::net::{Miss, Net};
use crate::pdf_meta::PdfDocMeta;
use crate::refs::{sha_hex, ItemClass, ParsedFilename, PdfIds};
use kandinsky_text::paths::safe_join;
use serde::{Deserialize, Serialize};
use serde_yaml::Mapping;
use std::cell::Cell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const CACHE_FILE: &str = "scan-cache-v1.json";
pub const CACHE_VERSION: u32 = 1;
/// Files modified within 2 s may share a coarse mtime tick with a subsequent write; re-verify until settled.
pub const RACY_WINDOW: Duration = Duration::from_secs(2);
pub const REMOTE_TTL_SECS: u64 = 7 * 86_400;
pub const MAX_REMOTE_LOOKUPS: usize = 4_096;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct FileStamp {
    pub size: u64,
    pub mtime_secs: i64,
    pub mtime_nanos: u32,
}

impl FileStamp {
    pub fn from_meta(md: &std::fs::Metadata, now: SystemTime) -> (Self, bool) {
        let modified = md.modified().ok();
        let (mtime_secs, mtime_nanos) = system_time_parts(modified);
        let racy = is_time_racy(modified, now);
        (Self { size: md.len(), mtime_secs, mtime_nanos }, racy)
    }
}

pub fn system_time_parts(t: Option<SystemTime>) -> (i64, u32) {
    match t.map(|t| t.duration_since(UNIX_EPOCH)) {
        Some(Ok(d)) => (d.as_secs() as i64, d.subsec_nanos()),
        Some(Err(e)) => {
            let d = e.duration();
            (
                -(d.as_secs() as i64) - i64::from(d.subsec_nanos() > 0),
                (1_000_000_000 - d.subsec_nanos()) % 1_000_000_000,
            )
        }
        None => (0, 0),
    }
}

pub fn is_time_racy(modified: Option<SystemTime>, now: SystemTime) -> bool {
    modified.is_none_or(|m| !now.duration_since(m).is_ok_and(|age| age >= RACY_WINDOW))
}

pub fn now_unix_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CachedNote {
    pub note_file: String,
    pub note_stamp: FileStamp,
    pub dir_mtime_secs: i64,
    pub dir_mtime_nanos: u32,
    #[serde(default)]
    pub racy: bool,
    pub mapping: Option<Mapping>,
    #[serde(default)]
    pub dir_pdfs: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CachedPdfInspect {
    pub stamp: FileStamp,
    #[serde(default)]
    pub racy: bool,
    pub inspected: bool,
    pub derived_collection: String,
    pub sha256: Option<String>,
    pub pages: usize,
    pub first: Option<FirstPage>,
    #[serde(default)]
    pub meta: PdfDocMeta,
    #[serde(default)]
    pub ids: PdfIds,
    #[serde(default)]
    pub class: ItemClass,
    pub read_error: Option<String>,
    #[serde(default)]
    pub lookup_deferred: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum RemoteOutcome {
    Hit {
        mapping: Mapping,
        source: String,
        cached_at_secs: u64,
    },
    Miss {
        cached_at_secs: u64,
    },
}

pub type CachedRemoteLookup = RemoteOutcome;

impl RemoteOutcome {
    pub fn cached_at_secs(&self) -> u64 {
        match self {
            RemoteOutcome::Hit { cached_at_secs, .. } | RemoteOutcome::Miss { cached_at_secs } => *cached_at_secs,
        }
    }

    pub fn is_fresh(&self, now_secs: u64) -> bool {
        now_secs.saturating_sub(self.cached_at_secs()) <= REMOTE_TTL_SECS
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScanCache {
    pub version: u32,
    #[serde(default)]
    pub notes: HashMap<String, CachedNote>,
    #[serde(default)]
    pub pdfs: HashMap<String, CachedPdfInspect>,
    #[serde(default)]
    pub remote_lookups: HashMap<String, CachedRemoteLookup>,
    #[serde(skip)]
    pub dirty: bool,
}

impl Default for ScanCache {
    fn default() -> Self {
        Self::new()
    }
}

impl ScanCache {
    pub fn new() -> Self {
        Self {
            version: CACHE_VERSION,
            notes: HashMap::new(),
            pdfs: HashMap::new(),
            remote_lookups: HashMap::new(),
            dirty: false,
        }
    }

    pub fn cache_path(vault_root: &Path) -> Option<PathBuf> {
        if let Some(dir) = std::env::var_os("KANDINSKY_PLUGIN_CACHE").filter(|s| !s.is_empty()) {
            return Some(PathBuf::from(dir).join(CACHE_FILE));
        }
        let rel = kandinsky_plugin::live_rel(vault_root, ".kandinsky/cache/plugins/catalog-papers");
        safe_join(vault_root, &rel).ok().map(|d| d.join(CACHE_FILE))
    }

    pub fn load(vault_root: &Path) -> Self {
        let Some(path) = Self::cache_path(vault_root) else { return Self::new() };
        let Ok(bytes) = std::fs::read(&path) else { return Self::new() };
        match serde_json::from_slice::<Self>(&bytes) {
            Ok(mut c) if c.version == CACHE_VERSION => {
                c.dirty = false;
                c
            }
            _ => Self::new(),
        }
    }

    pub fn save(&mut self, vault_root: &Path) {
        self.prune_remote_lookups(now_unix_secs());
        let Some(path) = Self::cache_path(vault_root) else { return };
        if let Ok(bytes) = serde_json::to_vec(self) {
            if kandinsky_plugin::write_file(&path, &bytes).is_ok() {
                self.dirty = false;
            }
        }
    }

    pub fn save_if_dirty(&mut self, vault_root: &Path) {
        if self.dirty {
            self.save(vault_root);
        }
    }

    fn prune_remote_lookups(&mut self, now_secs: u64) {
        self.remote_lookups.retain(|_, v| v.is_fresh(now_secs));
        if self.remote_lookups.len() > MAX_REMOTE_LOOKUPS {
            let mut order: Vec<(u64, String)> = self
                .remote_lookups
                .iter()
                .map(|(k, v)| (v.cached_at_secs(), k.clone()))
                .collect();
            order.sort();
            let drop_count = order.len() - MAX_REMOTE_LOOKUPS;
            for (_, k) in order.into_iter().take(drop_count) {
                self.remote_lookups.remove(&k);
            }
        }
    }

    /// Reads `<refs.dir>/<key>/` via `entry::read` (checking `info.yaml` before `<key>.md`), skipping YAML parsing
    /// and `read_dir` when both the note file stamp and folder mtime match settled cached stamps.
    pub fn read_or_cache_note(&mut self, dir: &Path, key: &str, now: SystemTime) -> Option<(Mapping, Vec<String>)> {
        let dir_md = std::fs::metadata(dir).ok()?;
        let dir_mod = dir_md.modified().ok();
        let (dir_mtime_secs, dir_mtime_nanos) = system_time_parts(dir_mod);
        let dir_racy = is_time_racy(dir_mod, now);

        let legacy_path = dir.join(entry::LEGACY);
        let (note_name, note_md) = if let Ok(md) = std::fs::metadata(&legacy_path).and_then(|m| {
            if m.is_file() {
                Ok(m)
            } else {
                Err(std::io::Error::from(std::io::ErrorKind::NotFound))
            }
        }) {
            (entry::LEGACY.to_string(), md)
        } else {
            let nf = entry::note_file(key);
            match std::fs::metadata(dir.join(&nf)) {
                Ok(md) if md.is_file() => (nf, md),
                _ => {
                    if self.notes.remove(key).is_some() {
                        self.dirty = true;
                    }
                    return None;
                }
            }
        };

        let (note_stamp, note_racy) = FileStamp::from_meta(&note_md, now);
        if let Some(cached) = self.notes.get(key) {
            if !dir_racy
                && !note_racy
                && !cached.racy
                && cached.note_file == note_name
                && cached.note_stamp == note_stamp
                && cached.dir_mtime_secs == dir_mtime_secs
                && cached.dir_mtime_nanos == dir_mtime_nanos
            {
                return cached.mapping.as_ref().map(|m| (m.clone(), cached.dir_pdfs.clone()));
            }
        }

        let mapping = entry::read(dir);
        let mut dir_pdfs = Vec::new();
        if mapping.is_some() {
            if let Ok(rd) = std::fs::read_dir(dir) {
                for p in rd.flatten().map(|e| e.path()) {
                    if p.is_file() && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("pdf")) {
                        if let Some(fname) = p.file_name().map(|n| n.to_string_lossy().into_owned()) {
                            dir_pdfs.push(fname);
                        }
                    }
                }
            }
            dir_pdfs.sort();
        }
        if mapping.as_ref().is_none_or(|m| serde_json::to_value(m).is_ok()) {
            self.notes.insert(
                key.to_string(),
                CachedNote {
                    note_file: note_name,
                    note_stamp,
                    dir_mtime_secs,
                    dir_mtime_nanos,
                    racy: dir_racy || note_racy,
                    mapping: mapping.clone(),
                    dir_pdfs: dir_pdfs.clone(),
                },
            );
            self.dirty = true;
        }
        mapping.map(|m| (m, dir_pdfs))
    }

    pub fn invalidate_note(&mut self, key: &str) {
        if self.notes.remove(key).is_some() {
            self.dirty = true;
        }
    }

    pub fn get_remote_lookup(&mut self, fp: &str, now_secs: u64, recheck_existing: bool) -> Option<RemoteOutcome> {
        let fresh = self.remote_lookups.get(fp).is_some_and(|v| v.is_fresh(now_secs));
        if !fresh {
            if self.remote_lookups.remove(fp).is_some() {
                self.dirty = true;
            }
            return None;
        }
        match self.remote_lookups.get(fp)? {
            RemoteOutcome::Hit { .. } => self.remote_lookups.get(fp).cloned(),
            RemoteOutcome::Miss { .. } if recheck_existing => None,
            RemoteOutcome::Miss { .. } => self.remote_lookups.get(fp).cloned(),
        }
    }

    pub fn put_remote_hit(&mut self, fp: String, mapping: Mapping, source: &str, now_secs: u64) {
        if serde_json::to_value(&mapping).is_ok() {
            self.remote_lookups.insert(
                fp,
                RemoteOutcome::Hit {
                    mapping,
                    source: source.to_string(),
                    cached_at_secs: now_secs,
                },
            );
            self.dirty = true;
        }
    }

    pub fn put_remote_miss(&mut self, fp: String, now_secs: u64) {
        self.remote_lookups.insert(fp, RemoteOutcome::Miss { cached_at_secs: now_secs });
        self.dirty = true;
    }
}

/// Deterministic SHA-256 hex key over all local signals consumed by `lookup_pdf_remote_with_meta`.
#[allow(clippy::too_many_arguments)]
pub fn remote_lookup_fingerprint(
    class: ItemClass,
    ids: &PdfIds,
    parsed: &ParsedFilename,
    first: Option<&FirstPage>,
    meta: &PdfDocMeta,
    email: &str,
) -> String {
    let has_email = !email.trim().is_empty();
    let payload = (
        class.as_kind(),
        ids,
        &parsed.title,
        parsed.structured,
        &parsed.authors,
        &parsed.year,
        first,
        &meta.title,
        &meta.authors,
        &meta.year,
        has_email,
    );
    let bytes = serde_json::to_vec(&payload).unwrap_or_default();
    sha_hex(&bytes)
}

/// Thin [`Net`] wrapper recording how many `json` / `text` / `json_with_secret` calls answered `Ok(...)`,
/// so negative `Miss` entries are cached only when at least one remote index actually answered HTTP 200.
pub struct CountingNet<'a> {
    inner: &'a dyn Net,
    ok_count: Cell<usize>,
}

impl<'a> CountingNet<'a> {
    pub fn new(inner: &'a dyn Net) -> Self {
        Self { inner, ok_count: Cell::new(0) }
    }

    pub fn ok_count(&self) -> usize {
        self.ok_count.get()
    }
}

impl Net for CountingNet<'_> {
    fn json(&self, url: &str) -> Result<serde_json::Value, String> {
        let r = self.inner.json(url);
        if r.is_ok() {
            self.ok_count.set(self.ok_count.get() + 1);
        }
        r
    }

    fn text(&self, url: &str) -> Result<String, String> {
        let r = self.inner.text(url);
        if r.is_ok() {
            self.ok_count.set(self.ok_count.get() + 1);
        }
        r
    }

    fn pdf(&self, url: &str) -> Result<Vec<u8>, Miss> {
        self.inner.pdf(url)
    }

    fn offer_signin(&self, url: &str) {
        self.inner.offer_signin(url);
    }

    fn json_with_secret(&self, url: &str, secret: &str, prefix: &str) -> Result<serde_json::Value, String> {
        let r = self.inner.json_with_secret(url, secret, prefix);
        if r.is_ok() {
            self.ok_count.set(self.ok_count.get() + 1);
        }
        r
    }

    fn raw_bytes(&self, url: &str) -> Result<Vec<u8>, String> {
        self.inner.raw_bytes(url)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entry::tests::Plain;
    use crate::net::fake::{Answer, Table};

    #[test]
    fn note_cache_preserves_legacy_info_yaml_precedence_and_recovers_from_corrupt_json() {
        let tmp = tempfile::tempdir().unwrap();
        let root = kandinsky_text::paths::real(tmp.path()).unwrap();
        let entry_dir = root.join("refs/papers/hubbard1963");
        std::fs::create_dir_all(&entry_dir).unwrap();
        std::fs::write(
            entry_dir.join("hubbard1963.md"),
            "---\ntype: literature\ncitekey: hubbard1963\nitemType: journalArticle\ntitle: Note Title\n---\n",
        )
        .unwrap();
        std::fs::write(
            entry_dir.join(entry::LEGACY),
            "citekey: hubbard1963\ntype: journalArticle\ntitle: Legacy YAML Title\n",
        )
        .unwrap();
        std::fs::write(entry_dir.join("hubbard1963.pdf"), b"%PDF-1.4\n").unwrap();

        let future = SystemTime::now() + Duration::from_secs(10);
        let mut cache = ScanCache::new();
        let (m, pdfs) = cache.read_or_cache_note(&entry_dir, "hubbard1963", future).unwrap();
        assert_eq!(m.get("title").and_then(|v| v.as_str()), Some("Legacy YAML Title"));
        assert_eq!(pdfs, vec!["hubbard1963.pdf"]);

        // Fold removes info.yaml; next read switches to hubbard1963.md.
        entry::fold(&Plain, &entry_dir).unwrap();
        let (m2, _) = cache.read_or_cache_note(&entry_dir, "hubbard1963", SystemTime::now() + Duration::from_secs(10)).unwrap();
        assert_eq!(m2.get("title").and_then(|v| v.as_str()), Some("Legacy YAML Title"));
        assert_eq!(cache.notes["hubbard1963"].note_file, "hubbard1963.md");

        cache.save(&root);
        let loaded = ScanCache::load(&root);
        assert_eq!(loaded.notes.len(), 1);

        // Corrupt JSON or wrong version silently starts fresh.
        let path = ScanCache::cache_path(&root).unwrap();
        std::fs::write(&path, b"{broken").unwrap();
        assert!(ScanCache::load(&root).notes.is_empty());
        std::fs::write(&path, br#"{"version":999}"#).unwrap();
        assert!(ScanCache::load(&root).notes.is_empty());
    }

    #[test]
    fn remote_lookup_cache_respects_ttl_recheck_existing_and_counting_net() {
        let tbl = Table::default().on("https://api.crossref.org/works/10.1000/ok", Answer::Json(serde_json::json!({})));
        let cn = CountingNet::new(&tbl);
        assert!(cn.json("https://api.crossref.org/works/10.1000/missing").is_err());
        assert_eq!(cn.ok_count(), 0);
        assert!(cn.json("https://api.crossref.org/works/10.1000/ok").is_ok());
        assert_eq!(cn.ok_count(), 1);

        let mut cache = ScanCache::new();
        let mut hit_m = Mapping::new();
        hit_m.insert("title".into(), "Quantum Models".into());
        cache.put_remote_hit("fp-hit".into(), hit_m, "crossref", 1_000);
        cache.put_remote_miss("fp-miss".into(), 1_000);

        // Within 7-day TTL: recheck_existing=false returns both Hit and Miss; recheck_existing=true keeps Hit and bypasses Miss.
        assert!(matches!(cache.get_remote_lookup("fp-hit", 2_000, false), Some(RemoteOutcome::Hit { .. })));
        assert!(matches!(cache.get_remote_lookup("fp-hit", 2_000, true), Some(RemoteOutcome::Hit { .. })));
        assert!(matches!(cache.get_remote_lookup("fp-miss", 2_000, false), Some(RemoteOutcome::Miss { .. })));
        assert!(cache.get_remote_lookup("fp-miss", 2_000, true).is_none());

        // Expired past 7-day TTL.
        assert!(cache.get_remote_lookup("fp-hit", 1_000 + REMOTE_TTL_SECS + 1, false).is_none());
    }
}
