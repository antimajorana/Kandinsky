//! Recursive external PDF folder sync (`scan_external_roots`, `check_external_roots`): leaves PDFs untouched in place,
//! derives hierarchical collections (`<RootName>/<Topic>`), classifies Books alongside Papers, caches inspections
//! and remote lookups in `.kandinsky/cache/`, and reconciles moves, duplicates, and metadata enrichment.
use crate::entry;
use crate::external::{self, clean_ref_token, root_name_for, ExternalRoot};
use crate::firstpage::{self, FirstPage};
use crate::inbox_dedupe;
use crate::pdf_meta::{extract_pdf_doc_owned, PdfDocMeta};
use crate::refs::{
    arxiv_of, bibtex_type_of, build_local_entry_mapping_with_meta, citekey, classify_pdf,
    extract_pdf_identifiers_with_meta, isbn_core, list, lookup_pdf_remote_with_meta,
    merge_local_fallbacks_with_meta, norm_doi, normalized_kind, now_stamp, parse_filename, s,
    sha_hex, should_upgrade_authors, split_trailing_paren_author, year_of, ClassifyInput,
    ItemClass, Lib, ParsedFilename, PdfIds, Res,
};
use crate::scan_cache::{
    now_unix_secs, remote_lookup_fingerprint, CachedPdfInspect, CountingNet, FileStamp,
    RemoteOutcome, ScanCache,
};
use kandinsky_text::paths::{real, rel_path, safe_join};
use serde::{Deserialize, Deserializer, Serialize};
use serde_yaml::{Mapping, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

static SCAN_LOCK: Mutex<()> = Mutex::new(());

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
struct ScanRootsRaw {
    #[serde(default)]
    dry_run: Option<bool>,
    #[serde(default)]
    apply: Option<bool>,
    #[serde(default)]
    root: Option<String>,
    #[serde(default)]
    rate_limit_ms: Option<u64>,
    #[serde(default)]
    max_lookups: Option<usize>,
    #[serde(default)]
    recheck_existing: Option<bool>,
}

/// Request options for [`scan_external_roots`]; previews non-destructively (`dry_run: true`) when omitted.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScanRootsOpts {
    pub dry_run: bool,
    pub root: Option<String>,
    pub rate_limit_ms: Option<u64>,
    pub max_lookups: Option<usize>,
    pub recheck_existing: bool,
}

impl Default for ScanRootsOpts {
    fn default() -> Self {
        Self {
            dry_run: true,
            root: None,
            rate_limit_ms: None,
            max_lookups: None,
            recheck_existing: false,
        }
    }
}

impl<'de> Deserialize<'de> for ScanRootsOpts {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let opt = Option::<ScanRootsRaw>::deserialize(deserializer)?;
        let Some(raw) = opt else { return Ok(Self::default()) };
        let dry_run = raw.dry_run.unwrap_or_else(|| raw.apply.map(|a| !a).unwrap_or(default_true()));
        let root = raw.root.map(|r| r.trim().to_string()).filter(|r| !r.is_empty());
        let recheck_existing = raw.recheck_existing.unwrap_or(false);
        Ok(Self {
            dry_run,
            root,
            rate_limit_ms: raw.rate_limit_ms,
            max_lookups: raw.max_lookups,
            recheck_existing,
        })
    }
}

/// Fast metadata-only status returned by [`check_external_roots`] without reading PDF bytes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct ExternalRootsStatus {
    pub configured: bool,
    pub roots: Vec<String>,
    pub total_pdfs: usize,
    pub known_pdfs: usize,
    pub new_or_moved_pdfs: usize,
    pub missing_entries: usize,
    pub sample_new_refs: Vec<String>,
}

/// One PDF's reconciliation outcome in [`ScanRootsReport`].
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ScanRootItem {
    pub action: String,
    pub citekey: String,
    pub title: String,
    pub kind: String,
    pub bibtex_type: String,
    pub pdf_path: String,
    pub pdf_ref: String,
    pub collections: Vec<String>,
    pub source: String,
    pub error: Option<String>,
}

/// Summary and per-file report returned by [`scan_external_roots`].
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ScanRootsReport {
    pub dry_run: bool,
    pub roots_scanned: Vec<String>,
    pub total_pdfs: usize,
    pub inspected_pdfs: usize,
    pub created: usize,
    pub updated: usize,
    pub moved: usize,
    pub unchanged: usize,
    pub enriched: usize,
    pub skipped: usize,
    pub errors: Vec<String>,
    pub items: Vec<ScanRootItem>,
}

struct WalkedPdf {
    name: String,
    pdf_ref: String,
    pdf_path: String,
    real_path: PathBuf,
    derived_collection: String,
    stamp: FileStamp,
    is_racy: bool,
    stat_error: Option<String>,
}

struct DiscoveredPdf {
    pdf_ref: String,
    pdf_path: String,
    real_path: PathBuf,
    file_name_lower: String,
    derived_collection: String,
    in_place_modified: bool,
    was_lookup_deferred: bool,
    size: u64,
    sha256: String,
    pages: usize,
    parsed: ParsedFilename,
    first: Option<FirstPage>,
    meta: PdfDocMeta,
    ids: PdfIds,
    class: ItemClass,
    read_error: Option<String>,
}

impl DiscoveredPdf {
    fn can_query_remote(&self) -> bool {
        self.ids.doi.is_some()
            || self.ids.arxiv.is_some()
            || self.ids.isbn.is_some()
            || self.first.is_some()
            || self.meta.title.is_some()
            || (self.parsed.structured && !self.parsed.title.is_empty())
            || split_trailing_paren_author(&self.parsed.title).is_some()
    }
}

struct EntryRecord {
    key: String,
    dir: PathBuf,
    mapping: Mapping,
    live_paths: Vec<PathBuf>,
    stale_refs: Vec<String>,
    stale_derived_cols: Vec<String>,
    missing_pdf_names: Vec<String>,
    stored_sha256: Option<String>,
    doi: Option<String>,
    arxiv: Option<String>,
    isbn_core: Option<String>,
    claimed: bool,
}

impl EntryRecord {
    fn has_live_pdf(&self) -> bool {
        !self.live_paths.is_empty()
    }
}

enum ScanMatch {
    Unmatched,
    Canonical(usize),
    Move { entry_idx: usize },
    Attach { entry_idx: usize },
    Duplicate { citekey: String },
}

fn is_pdf_name(name: &str) -> bool {
    name.len() > 4 && name.as_bytes()[name.len() - 4..].eq_ignore_ascii_case(b".pdf")
}

fn derived_collection(ext: &ExternalRoot, rel_dir: Option<&str>) -> String {
    let root_name = root_name_for(ext);
    match rel_dir.map(str::trim).filter(|d| !d.is_empty()) {
        Some(sub) => format!("{root_name}/{sub}"),
        None => root_name,
    }
}

fn derived_collection_for_ref(roots: &[ExternalRoot], norm_ref: &str) -> Option<String> {
    for ext in roots {
        if let Some(sub) = norm_ref.strip_prefix(ext.prefix.as_str()).and_then(|r| r.strip_prefix('/')) {
            let rel_dir = sub.rsplit_once('/').map(|(d, _)| d).filter(|d| !d.is_empty());
            return Some(derived_collection(ext, rel_dir));
        }
    }
    None
}

fn safe_sub_in_root(ext_root: &Path, sub: &str) -> Option<(String, PathBuf)> {
    if sub.contains('\0') {
        return None;
    }
    let mut parts = Vec::new();
    for comp in Path::new(sub).components() {
        match comp {
            Component::Normal(c) => {
                let s = c.to_string_lossy();
                if s.is_empty() || s.ends_with(['.', ' ']) {
                    return None;
                }
                parts.push(s.into_owned());
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    let normalized = (!parts.is_empty()).then(|| parts.join("/"))?;
    let joined = if ext_root.exists() {
        safe_join(ext_root, &normalized).ok()?
    } else {
        parts.iter().fold(ext_root.to_path_buf(), |mut p, seg| {
            p.push(seg);
            p
        })
    };
    Some((normalized, joined))
}

fn resolve_pdf_ref_with_roots(all_roots: &[ExternalRoot], raw_ref: &str) -> Option<(String, PathBuf)> {
    let cleaned = clean_ref_token(raw_ref);
    if cleaned.is_empty() || cleaned.contains('\0') {
        return None;
    }
    let norm = cleaned.replace('\\', "/");
    for (idx, ext) in all_roots.iter().enumerate() {
        let ext_alias = format!("@ext/{idx}");
        if norm == ext.prefix || norm == ext_alias {
            return Some((ext.prefix.clone(), ext.root.clone()));
        }
        let sub = norm
            .strip_prefix(ext.prefix.as_str())
            .and_then(|r| r.strip_prefix('/'))
            .or_else(|| norm.strip_prefix(ext_alias.as_str()).and_then(|r| r.strip_prefix('/')));
        if let Some(sub) = sub {
            let (norm_sub, abs) = safe_sub_in_root(&ext.root, sub)?;
            return Some((format!("{}/{norm_sub}", ext.prefix), abs));
        }
    }
    if Path::new(cleaned).is_absolute() || Path::new(&norm).is_absolute() {
        let resolved = external::canonical_or_ancestor(Path::new(cleaned))?;
        for ext in all_roots {
            if let Some(rel) = rel_path(&ext.root, &resolved) {
                if rel.is_empty() {
                    return Some((ext.prefix.clone(), resolved));
                }
                let (norm_sub, checked) = safe_sub_in_root(&ext.root, &rel)?;
                return Some((format!("{}/{norm_sub}", ext.prefix), checked));
            }
        }
    }
    None
}

fn select_roots_from(all: &[ExternalRoot], lib: &Lib, filter: Option<&str>) -> Res<Vec<ExternalRoot>> {
    let Some(raw) = filter.map(str::trim).filter(|s| !s.is_empty()) else {
        if all.is_empty() {
            return Err("No external PDF folders configured in external_pdf_roots".into());
        }
        return Ok(all.to_vec());
    };
    let norm = raw.replace('\\', "/").trim_end_matches('/').to_string();
    if let Some(found) = all.iter().find(|e| e.prefix == norm) {
        return Ok(vec![found.clone()]);
    }
    if let Some(resolved) = external::resolve_dir_from(lib.root, &norm) {
        if let Some(found) = all.iter().find(|e| e.root == resolved) {
            return Ok(vec![found.clone()]);
        }
        if resolved.is_dir() {
            return Ok(vec![ExternalRoot { prefix: norm, root: resolved }]);
        }
    }
    let named: Vec<ExternalRoot> =
        all.iter().filter(|e| root_name_for(e).eq_ignore_ascii_case(&norm)).cloned().collect();
    if named.len() == 1 {
        return Ok(named);
    }
    Err(format!("external PDF root not found: {raw}"))
}

fn merge_all_roots(all: &[ExternalRoot], selected: &[ExternalRoot]) -> Vec<ExternalRoot> {
    let mut out = all.to_vec();
    for r in selected {
        if !out.iter().any(|e| e.root == r.root) {
            out.push(r.clone());
        }
    }
    out
}

fn walk_pdfs(lib: &Lib, roots: &[ExternalRoot], now: SystemTime, errors: &mut Vec<String>) -> Vec<WalkedPdf> {
    let inbox_real = inbox_dedupe::resolve_inbox_dir(lib.root, lib.cfg)
        .ok()
        .map(|p| real(&p).unwrap_or(p));
    let mut out = Vec::new();
    for ext in roots {
        if !ext.root.is_dir() {
            errors.push(format!("{}: directory does not exist", ext.prefix));
            continue;
        }
        let ext_real = real(&ext.root).unwrap_or_else(|_| ext.root.clone());
        let mut visited = HashSet::new();
        walk_dir(ext, &ext_real, &ext_real, None, inbox_real.as_deref(), now, &mut visited, &mut out, errors);
    }
    out
}

#[allow(clippy::too_many_arguments)]
fn walk_dir(
    ext: &ExternalRoot,
    ext_real: &Path,
    dir: &Path,
    rel_dir: Option<&str>,
    inbox_real: Option<&Path>,
    now: SystemTime,
    visited: &mut HashSet<PathBuf>,
    out: &mut Vec<WalkedPdf>,
    errors: &mut Vec<String>,
) {
    let Ok(dir_real) = real(dir) else { return };
    if !dir_real.starts_with(ext_real) || inbox_real.is_some_and(|ib| dir_real == ib || dir_real.starts_with(ib)) {
        return;
    }
    if !visited.insert(dir_real) {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else {
        errors.push(format!("{}: cannot read directory", dir.display()));
        return;
    };
    let mut children: Vec<(String, PathBuf)> = rd
        .flatten()
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .collect();
    children.sort_by(|a, b| a.0.to_ascii_lowercase().cmp(&b.0.to_ascii_lowercase()).then_with(|| a.0.cmp(&b.0)));

    for (name, path) in children {
        if name.starts_with('.') {
            continue;
        }
        let Ok(resolved) = real(&path) else {
            if is_pdf_name(&name) {
                let rel_file = match rel_dir {
                    Some(d) => format!("{d}/{name}"),
                    None => name.clone(),
                };
                errors.push(format!("{}/{rel_file}: unreadable file or broken symlink", ext.prefix));
            }
            continue;
        };
        if !resolved.starts_with(ext_real) {
            continue;
        }
        let md = match std::fs::metadata(&resolved) {
            Ok(md) => md,
            Err(e) => {
                if is_pdf_name(&name) {
                    let derived = derived_collection(ext, rel_dir);
                    let rel_file = match rel_dir {
                        Some(d) => format!("{d}/{name}"),
                        None => name.clone(),
                    };
                    let pdf_ref = format!("{}/{}", ext.prefix, rel_file);
                    let pdf_path = resolved.to_string_lossy().into_owned();
                    out.push(WalkedPdf {
                        name,
                        pdf_ref,
                        pdf_path,
                        real_path: resolved,
                        derived_collection: derived,
                        stamp: FileStamp::default(),
                        is_racy: true,
                        stat_error: Some(e.to_string()),
                    });
                }
                continue;
            }
        };
        if md.is_dir() {
            if name.eq_ignore_ascii_case("output") {
                continue;
            }
            let next_rel = match rel_dir {
                Some(d) => format!("{d}/{name}"),
                None => name,
            };
            walk_dir(ext, ext_real, &resolved, Some(&next_rel), inbox_real, now, visited, out, errors);
        } else if md.is_file() && is_pdf_name(&name) {
            let derived = derived_collection(ext, rel_dir);
            let rel_file = match rel_dir {
                Some(d) => format!("{d}/{name}"),
                None => name.clone(),
            };
            let pdf_ref = format!("{}/{}", ext.prefix, rel_file);
            let pdf_path = resolved.to_string_lossy().into_owned();
            let (stamp, is_racy) = FileStamp::from_meta(&md, now);
            out.push(WalkedPdf {
                name,
                pdf_ref,
                pdf_path,
                real_path: resolved,
                derived_collection: derived,
                stamp,
                is_racy,
                stat_error: None,
            });
        }
    }
}

fn inspect_walked_pdf(
    w: &WalkedPdf,
    in_place_modified: bool,
    was_lookup_deferred: bool,
) -> (DiscoveredPdf, Option<CachedPdfInspect>) {
    let file_name_lower = w.name.to_ascii_lowercase();
    let parsed = parse_filename(&w.name);
    let bytes = match std::fs::read(&w.real_path) {
        Ok(b) => b,
        Err(e) => {
            return (
                DiscoveredPdf {
                    pdf_ref: w.pdf_ref.clone(),
                    pdf_path: w.pdf_path.clone(),
                    real_path: w.real_path.clone(),
                    file_name_lower,
                    derived_collection: w.derived_collection.clone(),
                    in_place_modified,
                    was_lookup_deferred,
                    size: 0,
                    sha256: String::new(),
                    pages: 0,
                    parsed,
                    first: None,
                    meta: PdfDocMeta::default(),
                    ids: PdfIds::default(),
                    class: ItemClass::Paper,
                    read_error: Some(e.to_string()),
                },
                None,
            );
        }
    };
    let size = bytes.len() as u64;
    let sha256 = sha_hex(&bytes);
    let is_pdf = bytes.starts_with(b"%PDF");
    let extract = if is_pdf { extract_pdf_doc_owned(bytes) } else { Default::default() };
    let (text, pages, meta) = (extract.text, extract.pages, extract.meta);
    let first = firstpage::read_pages(&text, &w.name);
    let ids = extract_pdf_identifiers_with_meta(&text, pages, &w.name, Some(&meta));
    let class = classify_pdf(&ClassifyInput {
        text: &text,
        pages,
        filename: &w.name,
        rel_dir: Some(&w.derived_collection),
        parsed: &parsed,
        isbn: ids.isbn.as_deref(),
        doi: ids.doi.as_deref(),
        arxiv: ids.arxiv.as_deref(),
        remote_type: None,
        explicit_kind: None,
    });
    let read_error: Option<String> = (!is_pdf).then(|| "not a valid PDF header".into());
    let cached = CachedPdfInspect {
        stamp: w.stamp,
        racy: w.is_racy,
        inspected: true,
        derived_collection: w.derived_collection.clone(),
        sha256: Some(sha256.clone()),
        pages,
        first: first.clone(),
        meta: meta.clone(),
        ids: ids.clone(),
        class,
        read_error: read_error.clone(),
        lookup_deferred: was_lookup_deferred,
    };
    let disc = DiscoveredPdf {
        pdf_ref: w.pdf_ref.clone(),
        pdf_path: w.pdf_path.clone(),
        real_path: w.real_path.clone(),
        file_name_lower,
        derived_collection: w.derived_collection.clone(),
        in_place_modified,
        was_lookup_deferred,
        size,
        sha256,
        pages,
        parsed,
        first,
        meta,
        ids,
        class,
        read_error,
    };
    (disc, Some(cached))
}

fn discovered_from_cached(
    w: &WalkedPdf,
    p: &CachedPdfInspect,
    in_place_modified: bool,
    was_lookup_deferred: bool,
) -> DiscoveredPdf {
    DiscoveredPdf {
        pdf_ref: w.pdf_ref.clone(),
        pdf_path: w.pdf_path.clone(),
        real_path: w.real_path.clone(),
        file_name_lower: w.name.to_ascii_lowercase(),
        derived_collection: w.derived_collection.clone(),
        in_place_modified,
        was_lookup_deferred,
        size: w.stamp.size,
        sha256: p.sha256.clone().unwrap_or_default(),
        pages: p.pages,
        parsed: parse_filename(&w.name),
        first: p.first.clone(),
        meta: p.meta.clone(),
        ids: p.ids.clone(),
        class: p.class,
        read_error: p.read_error.clone(),
    }
}

fn infer_entry_class(
    m: &Mapping,
    name: &str,
    derived_col: &str,
    parsed: &ParsedFilename,
    prev: Option<&CachedPdfInspect>,
) -> ItemClass {
    if let Some(t) = s(m, "type") {
        if t != "document" {
            return match normalized_kind(&t) {
                "book" => ItemClass::Book,
                "thesis" => ItemClass::Thesis,
                "notes" => ItemClass::Notes,
                _ => ItemClass::Paper,
            };
        }
    }
    if let Some(p) = prev.filter(|p| p.inspected) {
        return p.class;
    }
    classify_pdf(&ClassifyInput {
        text: "",
        pages: 0,
        filename: name,
        rel_dir: Some(derived_col),
        parsed,
        isbn: parsed.isbn.as_deref(),
        doi: None,
        arxiv: parsed.arxiv.as_deref(),
        remote_type: None,
        explicit_kind: None,
    })
}

fn load_entries(
    lib: &Lib,
    all_roots: &[ExternalRoot],
    cache: &mut ScanCache,
    now: SystemTime,
) -> Res<(Vec<EntryRecord>, HashSet<String>)> {
    let base = lib.base()?;
    let mut records = Vec::new();
    let mut used_keys = HashSet::new();
    let Ok(rd) = std::fs::read_dir(&base) else {
        if !cache.notes.is_empty() {
            cache.notes.clear();
            cache.dirty = true;
        }
        return Ok((records, used_keys));
    };
    let mut dirs: Vec<PathBuf> = rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    dirs.sort();
    let mut seen_keys = HashSet::with_capacity(dirs.len());
    for dir in dirs {
        let key = entry::key_of(&dir);
        if key.is_empty() {
            continue;
        }
        seen_keys.insert(key.clone());
        used_keys.insert(key.to_ascii_lowercase());
        let Some((m, dir_pdfs)) = cache.read_or_cache_note(&dir, &key, now) else { continue };
        records.push(build_entry_record(lib, all_roots, key, dir, m, &dir_pdfs));
    }
    let before_notes = cache.notes.len();
    cache.notes.retain(|k, _| seen_keys.contains(k));
    if cache.notes.len() != before_notes {
        cache.dirty = true;
    }
    Ok((records, used_keys))
}

fn build_entry_record(
    lib: &Lib,
    all_roots: &[ExternalRoot],
    key: String,
    dir: PathBuf,
    m: Mapping,
    dir_pdfs: &[String],
) -> EntryRecord {
    let mut live_paths = Vec::new();
    let mut stale_refs = Vec::new();
    let mut stale_derived_cols = Vec::new();
    let mut missing_pdf_names = Vec::new();

    for raw in list(&m, "pdf").into_iter().chain(list(&m, "external_pdf")).chain(list(&m, "files")) {
        let clean = clean_ref_token(&raw);
        if clean.is_empty() {
            continue;
        }
        let norm_clean = clean.replace('\\', "/");
        if let Some((portable, abs)) = resolve_pdf_ref_with_roots(all_roots, clean) {
            if abs.is_file() {
                live_paths.push(real(&abs).unwrap_or(abs));
            } else {
                stale_refs.push(norm_clean);
                if let Some(col) = derived_collection_for_ref(all_roots, &portable) {
                    stale_derived_cols.push(col);
                }
                if is_pdf_name(clean) {
                    if let Some(name) = clean.rsplit(['/', '\\']).next().filter(|n| !n.is_empty()) {
                        missing_pdf_names.push(name.to_ascii_lowercase());
                    }
                }
            }
        } else if is_pdf_name(clean) {
            let found = safe_join(&dir, clean)
                .ok()
                .filter(|p| p.is_file())
                .or_else(|| safe_join(lib.root, clean).ok().filter(|p| p.is_file()));
            if let Some(abs) = found {
                live_paths.push(real(&abs).unwrap_or(abs));
            } else {
                stale_refs.push(norm_clean);
                if let Some(name) = clean.rsplit(['/', '\\']).next().filter(|n| !n.is_empty()) {
                    missing_pdf_names.push(name.to_ascii_lowercase());
                }
            }
        }
    }
    for fname in dir_pdfs {
        let p = dir.join(fname);
        if p.is_file() {
            let r = real(&p).unwrap_or(p);
            if !live_paths.contains(&r) {
                live_paths.push(r);
            }
        }
    }

    let doi = s(&m, "DOI").map(|d| norm_doi(&d)).filter(|d| !d.is_empty());
    let arxiv = arxiv_of(&m).map(|a| a.to_ascii_lowercase());
    let isbn_c = s(&m, "ISBN").or_else(|| s(&m, "isbn")).and_then(|x| isbn_core(&x));
    let stored_sha256 = s(&m, "pdfSha256").map(|h| h.to_ascii_lowercase());

    EntryRecord {
        key,
        dir,
        mapping: m,
        live_paths,
        stale_refs,
        stale_derived_cols,
        missing_pdf_names,
        stored_sha256,
        doi,
        arxiv,
        isbn_core: isbn_c,
        claimed: false,
    }
}

fn build_by_live_path(entries: &[EntryRecord]) -> HashMap<PathBuf, usize> {
    let mut by_live_path = HashMap::with_capacity(entries.len());
    for (ei, e) in entries.iter().enumerate() {
        for lp in &e.live_paths {
            by_live_path.entry(lp.clone()).or_insert(ei);
        }
    }
    by_live_path
}

fn live_sha_cache_hit(
    entry: &EntryRecord,
    size: u64,
    target_sha: &str,
    size_cache: &mut HashMap<PathBuf, Option<u64>>,
    hash_cache: &mut HashMap<PathBuf, (u64, String)>,
) -> bool {
    if entry.stored_sha256.as_deref() == Some(target_sha) {
        return true;
    }
    for p in &entry.live_paths {
        if let Some((len, h)) = hash_cache.get(p) {
            if *len == size && h == target_sha {
                return true;
            }
            continue;
        }
        let file_len = match size_cache.get(p) {
            Some(&cached_len) => cached_len,
            None => {
                let len = std::fs::metadata(p).ok().map(|m| m.len());
                size_cache.insert(p.clone(), len);
                len
            }
        };
        if file_len != Some(size) {
            continue;
        }
        if let Ok(bytes) = std::fs::read(p) {
            let h = sha_hex(&bytes);
            let hit = h == target_sha;
            hash_cache.insert(p.clone(), (size, h));
            if hit {
                return true;
            }
        }
    }
    false
}

fn ids_match(entry: &EntryRecord, ids: &PdfIds) -> bool {
    if let (Some(ed), Some(pd)) = (&entry.doi, &ids.doi) {
        if ed == &norm_doi(pd) {
            return true;
        }
    }
    if let (Some(ea), Some(pa)) = (&entry.arxiv, &ids.arxiv) {
        if ea == &pa.to_ascii_lowercase() {
            return true;
        }
    }
    if let (Some(ei), Some(pi)) = (&entry.isbn_core, &ids.isbn) {
        if isbn_core(pi).is_some_and(|pc| &pc == ei) {
            return true;
        }
    }
    false
}

fn reconcile_pdfs(
    discovered: &[DiscoveredPdf],
    entries: &mut [EntryRecord],
    by_live_path: &HashMap<PathBuf, usize>,
) -> Vec<ScanMatch> {
    let mut matches: Vec<ScanMatch> = discovered.iter().map(|_| ScanMatch::Unmatched).collect();
    let mut size_cache = HashMap::new();
    let mut hash_cache = HashMap::new();

    // Pass 1, Signal 1: canonical resolved PDF path.
    for (di, disc) in discovered.iter().enumerate() {
        if disc.read_error.is_some() {
            continue;
        }
        if let Some(&ei) = by_live_path.get(&disc.real_path) {
            entries[ei].claimed = true;
            matches[di] = ScanMatch::Canonical(ei);
        }
    }

    // Pass 1, Signal 2: PDF SHA-256 (stored pdfSha256 or matching live bytes).
    for (di, disc) in discovered.iter().enumerate() {
        if disc.read_error.is_some() || !matches!(matches[di], ScanMatch::Unmatched) {
            continue;
        }
        if let Some(ei) = entries.iter().position(|e| {
            !e.claimed && !e.has_live_pdf() && e.stored_sha256.as_deref() == Some(disc.sha256.as_str())
        }) {
            entries[ei].claimed = true;
            matches[di] = if entries[ei].stale_refs.is_empty() && entries[ei].missing_pdf_names.is_empty() {
                ScanMatch::Attach { entry_idx: ei }
            } else {
                ScanMatch::Move { entry_idx: ei }
            };
        } else if let Some(ei) = entries
            .iter()
            .position(|e| live_sha_cache_hit(e, disc.size, &disc.sha256, &mut size_cache, &mut hash_cache))
        {
            matches[di] = ScanMatch::Duplicate { citekey: entries[ei].key.clone() };
        }
    }

    // Pass 1, Signal 3: normalized DOI / arXiv ID / ISBN.
    for (di, disc) in discovered.iter().enumerate() {
        if disc.read_error.is_some() || !matches!(matches[di], ScanMatch::Unmatched) || disc.ids.is_empty() {
            continue;
        }
        if let Some(ei) = entries.iter().position(|e| !e.claimed && !e.has_live_pdf() && ids_match(e, &disc.ids)) {
            entries[ei].claimed = true;
            matches[di] = if entries[ei].stale_refs.is_empty() && entries[ei].missing_pdf_names.is_empty() {
                ScanMatch::Attach { entry_idx: ei }
            } else {
                ScanMatch::Move { entry_idx: ei }
            };
        } else if let Some(ei) = entries.iter().position(|e| ids_match(e, &disc.ids)) {
            matches[di] = ScanMatch::Duplicate { citekey: entries[ei].key.clone() };
        }
    }

    // Pass 2, Signal 4: unique missing-on-disk attachment filename match.
    let mut entry_by_name: HashMap<String, Vec<usize>> = HashMap::new();
    for (ei, e) in entries.iter().enumerate() {
        if e.claimed || e.has_live_pdf() || e.missing_pdf_names.is_empty() {
            continue;
        }
        let unique: HashSet<&str> = e.missing_pdf_names.iter().map(String::as_str).collect();
        for name in unique {
            entry_by_name.entry(name.to_string()).or_default().push(ei);
        }
    }
    let mut disc_by_name: HashMap<String, Vec<usize>> = HashMap::new();
    for (di, disc) in discovered.iter().enumerate() {
        if disc.read_error.is_none() && matches!(matches[di], ScanMatch::Unmatched) {
            disc_by_name.entry(disc.file_name_lower.clone()).or_default().push(di);
        }
    }
    for (name, d_idxs) in disc_by_name {
        if d_idxs.len() != 1 {
            continue;
        }
        if let Some(e_idxs) = entry_by_name.get(&name).filter(|v| v.len() == 1) {
            let (di, ei) = (d_idxs[0], e_idxs[0]);
            if !entries[ei].claimed {
                entries[ei].claimed = true;
                matches[di] = ScanMatch::Move { entry_idx: ei };
            }
        }
    }
    matches
}

fn replace_stale_ref_field(m: &mut Mapping, key: &str, stale: &HashSet<String>, new_ref: &str) -> bool {
    let Some(cur) = m.get(key).cloned() else { return false };
    let matches_stale = |v: &str| stale.contains(&clean_ref_token(v).replace('\\', "/"));
    let updated = match cur {
        Value::String(ref sv) => {
            if !matches_stale(sv) {
                return false;
            }
            m.insert(key.into(), new_ref.into());
            true
        }
        Value::Sequence(seq) => {
            let mut changed = false;
            let mut next = Vec::with_capacity(seq.len().max(1));
            for item in seq {
                if item.as_str().is_some_and(matches_stale) {
                    changed = true;
                    if !next.iter().any(|x: &Value| x.as_str() == Some(new_ref)) {
                        next.push(Value::from(new_ref));
                    }
                } else if let Some(s) = item.as_str() {
                    if !next.iter().any(|x: &Value| x.as_str() == Some(s)) {
                        next.push(item);
                    }
                } else {
                    next.push(item);
                }
            }
            if changed {
                m.insert(key.into(), Value::Sequence(next));
            }
            changed
        }
        _ => false,
    };
    updated
}

fn update_collections_for_scan(m: &mut Mapping, stale_cols: &HashSet<String>, new_col: &str) -> bool {
    let existing = list(m, "collections");
    let mut next: Vec<String> = Vec::with_capacity(existing.len() + 1);
    let mut changed = false;
    for col in existing {
        if stale_cols.contains(&col) && col != new_col {
            changed = true;
            continue;
        }
        if !next.contains(&col) {
            next.push(col);
        }
    }
    if !next.iter().any(|c| c == new_col) {
        next.push(new_col.to_string());
        changed = true;
    }
    if changed {
        m.insert("collections".into(), Value::Sequence(next.into_iter().map(Value::from).collect()));
    }
    changed
}

fn entry_has_missing_fields(m: &Mapping) -> bool {
    let missing_title = s(m, "title").is_none();
    let missing_author = list(m, "author").is_empty()
        && list(m, "authors").is_empty()
        && list(m, "editor").is_empty()
        && list(m, "editors").is_empty();
    let missing_year = s(m, "date").and_then(|d| year_of(&d)).is_none()
        && s(m, "published").and_then(|d| year_of(&d)).is_none()
        && s(m, "year").and_then(|d| year_of(&d)).is_none();
    let missing_id_or_venue = s(m, "DOI").is_none()
        && arxiv_of(m).is_none()
        && s(m, "ISBN").is_none()
        && s(m, "isbn").is_none()
        && s(m, "publicationTitle").is_none()
        && s(m, "publisher").is_none();
    missing_title || missing_author || missing_year || missing_id_or_venue
}

fn needs_enrichment(m: &Mapping, disc: &DiscoveredPdf) -> bool {
    entry_has_missing_fields(m) && disc.can_query_remote()
}

fn merge_missing_fields(dst: &mut Mapping, src: &Mapping) -> bool {
    let mut changed = false;
    for k in [
        "title", "date", "publisher", "publicationTitle", "DOI", "ISBN", "url", "abstractNote",
        "archiveID", "arxivVersion", "volume", "issue", "pages", "edition", "series", "numPages",
    ] {
        if s(dst, k).is_none() {
            if let Some(v) = s(src, k) {
                dst.insert(k.into(), v.into());
                changed = true;
            }
        }
    }
    let cur_authors = {
        let a = list(dst, "author");
        if a.is_empty() { list(dst, "authors") } else { a }
    };
    let src_authors = list(src, "author");
    if should_upgrade_authors(&cur_authors, &src_authors) {
        let seq: Vec<Value> = src_authors.into_iter().map(Value::from).collect();
        dst.insert("author".into(), Value::Sequence(seq.clone()));
        if dst.contains_key("authors") {
            dst.insert("authors".into(), Value::Sequence(seq));
        }
        changed = true;
    }
    if list(dst, "editor").is_empty() && list(dst, "editors").is_empty() {
        let v = list(src, "editor");
        if !v.is_empty() {
            dst.insert("editor".into(), Value::Sequence(v.into_iter().map(Value::from).collect()));
            changed = true;
        }
    }
    if s(dst, "type").is_none_or(|t| t == "document") {
        if let Some(t) = s(src, "type") {
            if dst.get("type").and_then(Value::as_str) != Some(t.as_str()) {
                dst.insert("type".into(), t.into());
                changed = true;
            }
        }
    }
    changed
}

fn id_keys_of(m: &Mapping, ids: Option<&PdfIds>) -> Vec<String> {
    let mut keys = Vec::new();
    if let Some(d) = s(m, "DOI").or_else(|| ids.and_then(|i| i.doi.clone())) {
        let nd = norm_doi(&d);
        if !nd.is_empty() {
            keys.push(format!("doi:{nd}"));
        }
    }
    if let Some(a) = arxiv_of(m).or_else(|| ids.and_then(|i| i.arxiv.clone())) {
        keys.push(format!("ax:{}", a.to_ascii_lowercase()));
    }
    if let Some(ic) = s(m, "ISBN").or_else(|| ids.and_then(|i| i.isbn.clone())).and_then(|x| isbn_core(&x)) {
        keys.push(format!("isbn:{ic}"));
    }
    keys
}

fn mapping_kind_and_bib(m: &Mapping, class: ItemClass) -> (String, String) {
    let raw_type = s(m, "type").unwrap_or_else(|| class.default_item_type(false).into());
    (normalized_kind(&raw_type).to_string(), bibtex_type_of(m).to_string())
}

#[allow(clippy::too_many_arguments)]
fn push_error_item(
    report: &mut ScanRootsReport,
    citekey: String,
    title: String,
    kind: String,
    bibtex_type: String,
    disc: &DiscoveredPdf,
    collections: Vec<String>,
    err: String,
) {
    report.errors.push(format!("{}: {err}", disc.pdf_ref));
    report.items.push(ScanRootItem {
        action: "error".into(),
        citekey,
        title,
        kind,
        bibtex_type,
        pdf_path: disc.pdf_path.clone(),
        pdf_ref: disc.pdf_ref.clone(),
        collections,
        source: "error".into(),
        error: Some(err),
    });
}

fn push_duplicate_item(report: &mut ScanRootsReport, dup_key: String, disc: &DiscoveredPdf, entries: &[EntryRecord]) {
    report.skipped += 1;
    let (title, kind, bibtex_type, collections) = entries
        .iter()
        .find(|e| e.key == dup_key)
        .map(|e| {
            let (k, b) = mapping_kind_and_bib(&e.mapping, disc.class);
            (s(&e.mapping, "title").unwrap_or_else(|| dup_key.clone()), k, b, list(&e.mapping, "collections"))
        })
        .unwrap_or_else(|| {
            (
                disc.parsed.title.clone(),
                disc.class.as_kind().into(),
                "misc".into(),
                vec![disc.derived_collection.clone()],
            )
        });
    report.items.push(ScanRootItem {
        action: "skip".into(),
        citekey: dup_key,
        title,
        kind,
        bibtex_type,
        pdf_path: disc.pdf_path.clone(),
        pdf_ref: disc.pdf_ref.clone(),
        collections,
        source: "duplicate".into(),
        error: None,
    });
}

struct LookupState<'a> {
    cache: &'a mut ScanCache,
    now_secs: u64,
    lookups_used: usize,
    net_lookups_used: usize,
}

fn maybe_remote_lookup(
    lib: &Lib,
    opts: &ScanRootsOpts,
    state: &mut LookupState<'_>,
    disc: &DiscoveredPdf,
    blocked_by_cap: &mut bool,
) -> Option<(Mapping, String)> {
    if !disc.can_query_remote() {
        return None;
    }
    if opts.max_lookups.is_some_and(|cap| state.lookups_used >= cap) {
        *blocked_by_cap = true;
        return None;
    }
    let fp = remote_lookup_fingerprint(
        disc.class,
        &disc.ids,
        &disc.parsed,
        disc.first.as_ref(),
        &disc.meta,
        &lib.cfg.email,
    );
    if let Some(cached) = state.cache.get_remote_lookup(&fp, state.now_secs, opts.recheck_existing) {
        state.lookups_used += 1;
        return match cached {
            RemoteOutcome::Hit { mapping, source, .. } => Some((mapping, source)),
            RemoteOutcome::Miss { .. } => None,
        };
    }
    if state.net_lookups_used > 0 {
        if let Some(ms) = opts.rate_limit_ms.filter(|ms| *ms > 0) {
            std::thread::sleep(Duration::from_millis(ms));
        }
    }
    state.lookups_used += 1;
    state.net_lookups_used += 1;
    let counting = CountingNet::new(lib.net);
    match lookup_pdf_remote_with_meta(
        &counting,
        &lib.cfg.email,
        disc.class,
        &disc.ids,
        &disc.parsed,
        disc.first.as_ref(),
        Some(&disc.meta),
    ) {
        Some((m, src)) => {
            state.cache.put_remote_hit(fp, m.clone(), src, state.now_secs);
            Some((m, src.to_string()))
        }
        None => {
            if counting.ok_count() > 0 {
                state.cache.put_remote_miss(fp, state.now_secs);
            }
            None
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn resolve_unmatched(
    lib: &Lib,
    opts: &ScanRootsOpts,
    disc: &DiscoveredPdf,
    entries: &mut [EntryRecord],
    created_by_sha: &HashMap<String, String>,
    created_by_id: &HashMap<String, String>,
    state: &mut LookupState<'_>,
    blocked_by_cap: &mut bool,
) -> (ScanMatch, Option<(Mapping, String)>) {
    let empty_map = Mapping::new();
    if let Some(dup_key) = created_by_sha
        .get(&disc.sha256)
        .cloned()
        .or_else(|| id_keys_of(&empty_map, Some(&disc.ids)).into_iter().find_map(|k| created_by_id.get(&k).cloned()))
    {
        return (ScanMatch::Duplicate { citekey: dup_key }, None);
    }
    let pre_fetched = maybe_remote_lookup(lib, opts, state, disc, blocked_by_cap);
    if let Some((ref rm, _)) = pre_fetched {
        let r_ids = PdfIds { doi: s(rm, "DOI"), arxiv: arxiv_of(rm), arxiv_version: None, isbn: s(rm, "ISBN") };
        if let Some(ei) = entries.iter().position(|e| ids_match(e, &r_ids)) {
            if !entries[ei].claimed && !entries[ei].has_live_pdf() {
                entries[ei].claimed = true;
                let m = if entries[ei].stale_refs.is_empty() && entries[ei].missing_pdf_names.is_empty() {
                    ScanMatch::Attach { entry_idx: ei }
                } else {
                    ScanMatch::Move { entry_idx: ei }
                };
                return (m, pre_fetched);
            }
            return (ScanMatch::Duplicate { citekey: entries[ei].key.clone() }, None);
        }
        if let Some(dup_key) = id_keys_of(rm, Some(&disc.ids)).into_iter().find_map(|k| created_by_id.get(&k).cloned()) {
            return (ScanMatch::Duplicate { citekey: dup_key }, None);
        }
    }
    (ScanMatch::Unmatched, pre_fetched)
}

#[allow(clippy::too_many_arguments)]
fn process_matched_entry(
    lib: &Lib,
    opts: &ScanRootsOpts,
    disc: &DiscoveredPdf,
    entry: &mut EntryRecord,
    is_move: bool,
    is_attach: bool,
    pre_fetched: Option<(Mapping, String)>,
    state: &mut LookupState<'_>,
    blocked_by_cap: &mut bool,
    report: &mut ScanRootsReport,
) -> bool {
    let is_canonical = !is_move && !is_attach;
    let mut m = entry.mapping.clone();
    let mut dirty = false;
    let mut source = String::from(if is_move { "moved" } else { "existing" });

    if is_move {
        let stale_refs: HashSet<String> = entry.stale_refs.iter().cloned().collect();
        let stale_cols: HashSet<String> = entry.stale_derived_cols.iter().cloned().collect();
        let mut ref_replaced = replace_stale_ref_field(&mut m, "pdf", &stale_refs, &disc.pdf_ref);
        ref_replaced |= replace_stale_ref_field(&mut m, "external_pdf", &stale_refs, &disc.pdf_ref);
        ref_replaced |= replace_stale_ref_field(&mut m, "files", &stale_refs, &disc.pdf_ref);
        if !ref_replaced {
            let mut files = list(&m, "files");
            if !files.iter().any(|f| f == &disc.pdf_ref) {
                files.insert(0, disc.pdf_ref.clone());
                m.insert("files".into(), Value::Sequence(files.into_iter().map(Value::from).collect()));
            }
        }
        update_collections_for_scan(&mut m, &stale_cols, &disc.derived_collection);
        dirty = true;
    } else if is_attach {
        let has_pdf_ref = list(&m, "pdf")
            .into_iter()
            .chain(list(&m, "external_pdf"))
            .chain(list(&m, "files"))
            .any(|f| clean_ref_token(&f).replace('\\', "/") == disc.pdf_ref);
        if !has_pdf_ref {
            let mut files = list(&m, "files");
            files.insert(0, disc.pdf_ref.clone());
            m.insert("files".into(), Value::Sequence(files.into_iter().map(Value::from).collect()));
            dirty = true;
        }
        dirty |= update_collections_for_scan(&mut m, &HashSet::new(), &disc.derived_collection);
    } else {
        dirty |= update_collections_for_scan(&mut m, &HashSet::new(), &disc.derived_collection);
    }

    let mut enriched_here = false;
    let allow_enrich = !is_canonical || opts.recheck_existing || disc.was_lookup_deferred;
    if allow_enrich && needs_enrichment(&m, disc) {
        if let Some((ref rm, rsrc)) =
            pre_fetched.or_else(|| maybe_remote_lookup(lib, opts, state, disc, blocked_by_cap))
        {
            if merge_missing_fields(&mut m, rm) {
                dirty = true;
                enriched_here = true;
                source = rsrc;
            }
        }
    }

    let sha_changed =
        !disc.sha256.is_empty() && s(&m, "pdfSha256").is_some_and(|cur| !cur.eq_ignore_ascii_case(&disc.sha256));
    if (disc.in_place_modified && !disc.sha256.is_empty() && s(&m, "pdfSha256").as_deref() != Some(disc.sha256.as_str()))
        || sha_changed
    {
        dirty = true;
    }

    if dirty || is_attach || is_move {
        if !disc.sha256.is_empty() {
            if s(&m, "pdfSha256").as_deref() != Some(disc.sha256.as_str()) {
                m.insert("pdfSha256".into(), disc.sha256.clone().into());
            }
        } else if s(&m, "pdfSha256").is_none() {
            if let Ok(bytes) = std::fs::read(&disc.real_path) {
                let h = sha_hex(&bytes);
                if let Some(p) = state.cache.pdfs.get_mut(&disc.pdf_path) {
                    p.sha256 = Some(h.clone());
                    state.cache.dirty = true;
                }
                m.insert("pdfSha256".into(), h.into());
            }
        }
    }

    let (action, write_ok) = if is_move {
        ("move", true)
    } else if dirty || is_attach {
        ("update", true)
    } else {
        ("unchanged", false)
    };
    let (kind, bibtex_type) = mapping_kind_and_bib(&m, disc.class);
    let item_cols = list(&m, "collections");
    let item_title = s(&m, "title").unwrap_or_else(|| entry.key.clone());
    if write_ok && !opts.dry_run {
        if let Err(e) = entry::write(lib.made, &entry.dir, &m) {
            push_error_item(report, entry.key.clone(), item_title, kind, bibtex_type, disc, item_cols, e);
            return *blocked_by_cap;
        }
        state.cache.invalidate_note(&entry.key);
    }
    match action {
        "move" => report.moved += 1,
        "update" => report.updated += 1,
        _ => report.unchanged += 1,
    }
    if enriched_here {
        report.enriched += 1;
    }
    let still_deferred = *blocked_by_cap && entry_has_missing_fields(&m);
    entry.mapping = m;
    report.items.push(ScanRootItem {
        action: action.into(),
        citekey: entry.key.clone(),
        title: item_title,
        kind,
        bibtex_type,
        pdf_path: disc.pdf_path.clone(),
        pdf_ref: disc.pdf_ref.clone(),
        collections: item_cols,
        source,
        error: None,
    });
    still_deferred
}

#[allow(clippy::too_many_arguments)]
fn process_new_entry(
    lib: &Lib,
    opts: &ScanRootsOpts,
    base: &Path,
    disc: &DiscoveredPdf,
    pre_fetched: Option<(Mapping, String)>,
    blocked_by_cap: bool,
    cache: &mut ScanCache,
    used_keys: &mut HashSet<String>,
    created_by_sha: &mut HashMap<String, String>,
    created_by_id: &mut HashMap<String, String>,
    report: &mut ScanRootsReport,
) -> bool {
    let (mut m, source, did_enrich) = match pre_fetched {
        Some((mut rm, rsrc)) => {
            merge_local_fallbacks_with_meta(
                &mut rm,
                &disc.parsed,
                disc.first.as_ref(),
                Some(&disc.meta),
                &disc.ids,
                disc.pages,
                disc.class,
            );
            (rm, rsrc, true)
        }
        None => {
            let (lm, lsrc) = build_local_entry_mapping_with_meta(
                &disc.parsed,
                disc.first.as_ref(),
                Some(&disc.meta),
                &disc.ids,
                disc.pages,
                disc.class,
            );
            (lm, lsrc.to_string(), false)
        }
    };
    let title = s(&m, "title").unwrap_or_else(|| disc.parsed.title.clone());
    let authors = list(&m, "author");
    let year = s(&m, "date").and_then(|d| year_of(&d));
    let key = citekey(&authors, year.as_deref(), &title, &|k| {
        used_keys.contains(&k.to_ascii_lowercase()) || base.join(k).exists()
    });
    used_keys.insert(key.to_ascii_lowercase());
    m.insert("citekey".into(), key.clone().into());
    m.insert("dateAdded".into(), now_stamp().into());
    m.insert("files".into(), Value::Sequence(vec![Value::from(disc.pdf_ref.clone())]));
    m.insert("pdfSha256".into(), disc.sha256.clone().into());
    m.insert("collections".into(), Value::Sequence(vec![Value::from(disc.derived_collection.clone())]));

    let still_deferred = blocked_by_cap && entry_has_missing_fields(&m);
    let (kind, bibtex_type) = mapping_kind_and_bib(&m, disc.class);
    if !opts.dry_run {
        let dir = base.join(&key);
        if let Err(e) = std::fs::create_dir_all(&dir)
            .map_err(|e| format!("{}: {e}", dir.display()))
            .and_then(|()| entry::write(lib.made, &dir, &m))
        {
            push_error_item(report, key, title, kind, bibtex_type, disc, vec![disc.derived_collection.clone()], e);
            return still_deferred;
        }
        cache.invalidate_note(&key);
    }
    created_by_sha.insert(disc.sha256.clone(), key.clone());
    for id_k in id_keys_of(&m, Some(&disc.ids)) {
        created_by_id.entry(id_k).or_insert_with(|| key.clone());
    }
    report.created += 1;
    if did_enrich {
        report.enriched += 1;
    }
    report.items.push(ScanRootItem {
        action: "create".into(),
        citekey: key,
        title,
        kind,
        bibtex_type,
        pdf_path: disc.pdf_path.clone(),
        pdf_ref: disc.pdf_ref.clone(),
        collections: vec![disc.derived_collection.clone()],
        source,
        error: None,
    });
    still_deferred
}

/// Fast metadata-only status check across `external_pdf_roots` (0 PDF reads, 0 network requests).
pub fn check_external_roots(lib: &Lib, root_filter: Option<&str>) -> Res<ExternalRootsStatus> {
    let _guard = SCAN_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let raw_filter = root_filter.map(str::trim).filter(|s| !s.is_empty());
    let all_roots = external::external_roots(lib.root, lib.cfg);
    if raw_filter.is_none() && all_roots.is_empty() {
        return Ok(ExternalRootsStatus { configured: false, ..Default::default() });
    }
    let roots = select_roots_from(&all_roots, lib, raw_filter)?;
    let effective_roots = merge_all_roots(&all_roots, &roots);
    let now = SystemTime::now();
    let mut cache = ScanCache::load(lib.root);
    let (entries, _) = load_entries(lib, &effective_roots, &mut cache, now)?;
    cache.save_if_dirty(lib.root);

    let by_live_path = build_by_live_path(&entries);
    let mut walk_errors = Vec::new();
    let walked = walk_pdfs(lib, &roots, now, &mut walk_errors);
    let total_pdfs = walked.len();
    let mut known_pdfs = 0usize;
    let mut sample_new_refs = Vec::new();
    for w in &walked {
        if by_live_path.contains_key(&w.real_path) {
            known_pdfs += 1;
        } else if sample_new_refs.len() < 5 {
            sample_new_refs.push(w.pdf_ref.clone());
        }
    }
    let missing_entries = entries
        .iter()
        .filter(|e| !e.has_live_pdf() && (!e.stale_refs.is_empty() || !e.missing_pdf_names.is_empty()))
        .count();
    Ok(ExternalRootsStatus {
        configured: true,
        roots: roots.iter().map(|r| r.prefix.clone()).collect(),
        total_pdfs,
        known_pdfs,
        new_or_moved_pdfs: total_pdfs.saturating_sub(known_pdfs),
        missing_entries,
        sample_new_refs,
    })
}

/// Recursively scans `external_pdf_roots`, leaves all PDFs in place, derives hierarchical collections,
/// skips already-linked canonical PDFs unless `recheck_existing` is set, caches PDF inspections and remote lookups,
/// and supports `dry_run` preview, `rate_limit_ms`, and `max_lookups`.
pub fn scan_external_roots(lib: &Lib, opts: &ScanRootsOpts) -> Res<ScanRootsReport> {
    let _guard = SCAN_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let all_roots = external::external_roots(lib.root, lib.cfg);
    let roots = select_roots_from(&all_roots, lib, opts.root.as_deref())?;
    let effective_roots = merge_all_roots(&all_roots, &roots);
    let roots_scanned: Vec<String> = roots.iter().map(|r| r.prefix.clone()).collect();
    let base = lib.base()?;

    let now = SystemTime::now();
    let mut cache = ScanCache::load(lib.root);
    let (mut entries, mut used_keys) = load_entries(lib, &effective_roots, &mut cache, now)?;
    let by_live_path = build_by_live_path(&entries);

    let mut errors = Vec::new();
    let walked = walk_pdfs(lib, &roots, now, &mut errors);
    let total_pdfs = walked.len();

    kandinsky_plugin::event(
        "papers:scan-progress",
        serde_json::json!({
            "current": 0,
            "total": total_pdfs,
            "pdf_ref": "",
            "dry_run": opts.dry_run,
            "phase": "discovering",
        }),
    );

    let mut slots: Vec<Option<DiscoveredPdf>> = (0..total_pdfs).map(|_| None).collect();
    let mut queued: Vec<(usize, bool, bool)> = Vec::new();

    for (wi, w) in walked.iter().enumerate() {
        if let Some(ref err) = w.stat_error {
            slots[wi] = Some(DiscoveredPdf {
                pdf_ref: w.pdf_ref.clone(),
                pdf_path: w.pdf_path.clone(),
                real_path: w.real_path.clone(),
                file_name_lower: w.name.to_ascii_lowercase(),
                derived_collection: w.derived_collection.clone(),
                in_place_modified: false,
                was_lookup_deferred: false,
                size: 0,
                sha256: String::new(),
                pages: 0,
                parsed: parse_filename(&w.name),
                first: None,
                meta: PdfDocMeta::default(),
                ids: PdfIds::default(),
                class: ItemClass::Paper,
                read_error: Some(err.clone()),
            });
            continue;
        }

        if let Some(&ei) = by_live_path.get(&w.real_path) {
            let prev = cache.pdfs.get(&w.pdf_path);
            let in_place_modified = prev.is_some_and(|p| p.stamp != w.stamp);
            let was_lookup_deferred = prev.is_some_and(|p| p.lookup_deferred);
            let need_full_inspect =
                (opts.recheck_existing || was_lookup_deferred) && entry_has_missing_fields(&entries[ei].mapping);

            if !need_full_inspect {
                let parsed = parse_filename(&w.name);
                let class = infer_entry_class(&entries[ei].mapping, &w.name, &w.derived_collection, &parsed, prev);
                let (sha256, read_error) = if in_place_modified {
                    match std::fs::read(&w.real_path) {
                        Ok(bytes) => {
                            let h = sha_hex(&bytes);
                            cache.pdfs.insert(
                                w.pdf_path.clone(),
                                CachedPdfInspect {
                                    stamp: w.stamp,
                                    racy: w.is_racy,
                                    inspected: false,
                                    derived_collection: w.derived_collection.clone(),
                                    sha256: Some(h.clone()),
                                    pages: 0,
                                    first: None,
                                    meta: PdfDocMeta::default(),
                                    ids: PdfIds::default(),
                                    class,
                                    read_error: None,
                                    lookup_deferred: false,
                                },
                            );
                            cache.dirty = true;
                            (h, None)
                        }
                        Err(e) => (String::new(), Some(e.to_string())),
                    }
                } else {
                    let fallback_sha = prev
                        .and_then(|p| p.sha256.clone())
                        .or_else(|| entries[ei].stored_sha256.clone())
                        .unwrap_or_default();
                    match prev {
                        Some(p) if p.racy && !w.is_racy => {
                            let settled_sha = if p.inspected {
                                std::fs::read(&w.real_path)
                                    .ok()
                                    .map(|b| sha_hex(&b))
                                    .or_else(|| p.sha256.clone())
                            } else {
                                p.sha256.clone().or_else(|| entries[ei].stored_sha256.clone())
                            };
                            if let Some(entry_p) = cache.pdfs.get_mut(&w.pdf_path) {
                                entry_p.racy = false;
                                if settled_sha.is_some() {
                                    entry_p.sha256 = settled_sha.clone();
                                }
                                cache.dirty = true;
                            }
                            (settled_sha.unwrap_or(fallback_sha), None)
                        }
                        None => {
                            cache.pdfs.insert(
                                w.pdf_path.clone(),
                                CachedPdfInspect {
                                    stamp: w.stamp,
                                    racy: w.is_racy,
                                    inspected: false,
                                    derived_collection: w.derived_collection.clone(),
                                    sha256: entries[ei].stored_sha256.clone(),
                                    pages: 0,
                                    first: None,
                                    meta: PdfDocMeta::default(),
                                    ids: PdfIds::default(),
                                    class,
                                    read_error: None,
                                    lookup_deferred: false,
                                },
                            );
                            cache.dirty = true;
                            (fallback_sha, None)
                        }
                        _ => (fallback_sha, None),
                    }
                };
                slots[wi] = Some(DiscoveredPdf {
                    pdf_ref: w.pdf_ref.clone(),
                    pdf_path: w.pdf_path.clone(),
                    real_path: w.real_path.clone(),
                    file_name_lower: w.name.to_ascii_lowercase(),
                    derived_collection: w.derived_collection.clone(),
                    in_place_modified,
                    was_lookup_deferred,
                    size: w.stamp.size,
                    sha256,
                    pages: 0,
                    parsed,
                    first: None,
                    meta: PdfDocMeta::default(),
                    ids: PdfIds::default(),
                    class,
                    read_error,
                });
                continue;
            }

            if let Some(p) = prev.filter(|p| {
                p.inspected
                    && !p.racy
                    && !w.is_racy
                    && p.stamp == w.stamp
                    && p.derived_collection == w.derived_collection
            }) {
                slots[wi] = Some(discovered_from_cached(w, p, false, was_lookup_deferred));
                continue;
            }
            queued.push((wi, in_place_modified, was_lookup_deferred));
        } else {
            let prev = cache.pdfs.get(&w.pdf_path);
            let was_lookup_deferred = prev.is_some_and(|p| p.lookup_deferred);
            if let Some(p) = prev.filter(|p| {
                p.inspected
                    && !p.racy
                    && !w.is_racy
                    && p.stamp == w.stamp
                    && p.derived_collection == w.derived_collection
            }) {
                slots[wi] = Some(discovered_from_cached(w, p, false, was_lookup_deferred));
                continue;
            }
            queued.push((wi, false, was_lookup_deferred));
        }
    }

    let inspected_pdfs = queued.len();
    if !queued.is_empty() {
        let workers = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4)
            .clamp(1, 8)
            .min(queued.len());
        let next_q = AtomicUsize::new(0);
        let done_q = AtomicUsize::new(0);
        let last_prog = Mutex::new(Instant::now() - Duration::from_secs(1));
        let inspected_out: Mutex<Vec<(usize, DiscoveredPdf, Option<CachedPdfInspect>)>> =
            Mutex::new(Vec::with_capacity(queued.len()));

        std::thread::scope(|scope| {
            for _ in 0..workers {
                let (queued_ref, walked_ref) = (&queued, &walked);
                let (next_ref, done_ref, prog_ref, out_ref) = (&next_q, &done_q, &last_prog, &inspected_out);
                let dry_run = opts.dry_run;
                scope.spawn(move || loop {
                    let pos = next_ref.fetch_add(1, Ordering::Relaxed);
                    let Some(&(wi, in_place_mod, was_def)) = queued_ref.get(pos) else { break };
                    let w = &walked_ref[wi];
                    let (disc, cached_opt) = inspect_walked_pdf(w, in_place_mod, was_def);
                    out_ref.lock().unwrap_or_else(|e| e.into_inner()).push((wi, disc, cached_opt));
                    let completed = done_ref.fetch_add(1, Ordering::Relaxed) + 1;
                    if completed == inspected_pdfs {
                        let mut last = prog_ref.lock().unwrap_or_else(|e| e.into_inner());
                        *last = Instant::now();
                        kandinsky_plugin::event(
                            "papers:scan-progress",
                            serde_json::json!({
                                "current": completed,
                                "total": inspected_pdfs,
                                "pdf_ref": w.pdf_ref,
                                "dry_run": dry_run,
                                "phase": "inspecting",
                            }),
                        );
                    } else if let Ok(mut last) = prog_ref.try_lock() {
                        if last.elapsed() >= Duration::from_millis(40) {
                            *last = Instant::now();
                            kandinsky_plugin::event(
                                "papers:scan-progress",
                                serde_json::json!({
                                    "current": completed,
                                    "total": inspected_pdfs,
                                    "pdf_ref": w.pdf_ref,
                                    "dry_run": dry_run,
                                    "phase": "inspecting",
                                }),
                            );
                        }
                    }
                });
            }
        });

        for (wi, disc, cached_opt) in inspected_out.into_inner().unwrap_or_else(|e| e.into_inner()) {
            if let Some(cached) = cached_opt {
                cache.pdfs.insert(walked[wi].pdf_path.clone(), cached);
                cache.dirty = true;
            }
            slots[wi] = Some(disc);
        }
    }

    let discovered: Vec<DiscoveredPdf> = slots.into_iter().map(|s| s.expect("every walked PDF resolved")).collect();
    let matches = reconcile_pdfs(&discovered, &mut entries, &by_live_path);

    let mut report = ScanRootsReport {
        dry_run: opts.dry_run,
        roots_scanned,
        total_pdfs,
        inspected_pdfs,
        created: 0,
        updated: 0,
        moved: 0,
        unchanged: 0,
        enriched: 0,
        skipped: 0,
        errors,
        items: Vec::with_capacity(total_pdfs),
    };

    let mut lookup_state = LookupState {
        cache: &mut cache,
        now_secs: now_unix_secs(),
        lookups_used: 0,
        net_lookups_used: 0,
    };
    let mut created_by_sha: HashMap<String, String> = HashMap::new();
    let mut created_by_id: HashMap<String, String> = HashMap::new();
    let mut last_loop_progress = Instant::now() - Duration::from_secs(1);

    for (idx, (disc, scan_match)) in discovered.iter().zip(matches).enumerate() {
        let current = idx + 1;
        let might_lookup = disc.read_error.is_none()
            && match &scan_match {
                ScanMatch::Unmatched => disc.can_query_remote(),
                ScanMatch::Move { entry_idx: ei } | ScanMatch::Attach { entry_idx: ei } => {
                    needs_enrichment(&entries[*ei].mapping, disc)
                }
                ScanMatch::Canonical(ei) => {
                    (opts.recheck_existing || disc.was_lookup_deferred)
                        && needs_enrichment(&entries[*ei].mapping, disc)
                }
                ScanMatch::Duplicate { .. } => false,
            };
        if idx == 0 || current == total_pdfs || might_lookup || last_loop_progress.elapsed() >= Duration::from_millis(40) {
            kandinsky_plugin::event(
                "papers:scan-progress",
                serde_json::json!({
                    "current": current,
                    "total": total_pdfs,
                    "pdf_ref": disc.pdf_ref,
                    "dry_run": opts.dry_run,
                    "phase": "reconciling",
                }),
            );
            last_loop_progress = Instant::now();
        }

        if let Some(err) = &disc.read_error {
            let lm = build_local_entry_mapping_with_meta(&disc.parsed, None, Some(&disc.meta), &disc.ids, disc.pages, disc.class).0;
            push_error_item(
                &mut report,
                String::new(),
                disc.parsed.title.clone(),
                disc.class.as_kind().into(),
                bibtex_type_of(&lm).into(),
                disc,
                vec![disc.derived_collection.clone()],
                err.clone(),
            );
            continue;
        }

        let mut blocked_by_cap = false;
        let (target_match, pre_fetched) = if matches!(scan_match, ScanMatch::Unmatched) {
            resolve_unmatched(
                lib,
                opts,
                disc,
                &mut entries,
                &created_by_sha,
                &created_by_id,
                &mut lookup_state,
                &mut blocked_by_cap,
            )
        } else {
            (scan_match, None)
        };

        let next_deferred = match target_match {
            ScanMatch::Duplicate { citekey: dup_key } => {
                push_duplicate_item(&mut report, dup_key, disc, &entries);
                false
            }
            ScanMatch::Canonical(ei) => process_matched_entry(
                lib,
                opts,
                disc,
                &mut entries[ei],
                false,
                false,
                pre_fetched,
                &mut lookup_state,
                &mut blocked_by_cap,
                &mut report,
            ),
            ScanMatch::Move { entry_idx: ei } => process_matched_entry(
                lib,
                opts,
                disc,
                &mut entries[ei],
                true,
                false,
                pre_fetched,
                &mut lookup_state,
                &mut blocked_by_cap,
                &mut report,
            ),
            ScanMatch::Attach { entry_idx: ei } => process_matched_entry(
                lib,
                opts,
                disc,
                &mut entries[ei],
                false,
                true,
                pre_fetched,
                &mut lookup_state,
                &mut blocked_by_cap,
                &mut report,
            ),
            ScanMatch::Unmatched => process_new_entry(
                lib,
                opts,
                &base,
                disc,
                pre_fetched,
                blocked_by_cap,
                lookup_state.cache,
                &mut used_keys,
                &mut created_by_sha,
                &mut created_by_id,
                &mut report,
            ),
        };

        if !opts.dry_run {
            if let Some(p) = lookup_state.cache.pdfs.get_mut(&disc.pdf_path) {
                if p.lookup_deferred != next_deferred {
                    p.lookup_deferred = next_deferred;
                    lookup_state.cache.dirty = true;
                }
            }
        }
    }

    if opts.root.is_none() {
        let seen_paths: HashSet<&str> = walked.iter().map(|w| w.pdf_path.as_str()).collect();
        let before_pdfs = cache.pdfs.len();
        cache.pdfs.retain(|k, _| seen_paths.contains(k.as_str()));
        if cache.pdfs.len() != before_pdfs {
            cache.dirty = true;
        }
    }

    if !opts.dry_run && (report.created > 0 || report.updated > 0 || report.moved > 0) {
        lib.write_bib()?;
    }

    let cache_exists = ScanCache::cache_path(lib.root).is_some_and(|p| p.is_file());
    if cache.dirty || !cache_exists {
        cache.save(lib.root);
    }

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entry::tests::Plain;
    use crate::net::fake::{Answer, Table};
    use crate::refs::tests::{tiny_pdf, TempTrash, Vault};

    fn ext_vault() -> (tempfile::TempDir, Vault, PathBuf, PathBuf) {
        let ws = tempfile::tempdir().unwrap();
        let ws_real = real(ws.path()).unwrap();
        let vault_dir = ws_real.join("vault");
        let papers_dir = ws_real.join("Library/Papers");
        let books_dir = ws_real.join("Library/Books");
        std::fs::create_dir_all(&vault_dir).unwrap();
        std::fs::create_dir_all(&papers_dir).unwrap();
        std::fs::create_dir_all(&books_dir).unwrap();
        let mut v = Vault::new();
        v.root = vault_dir.clone();
        v.trash = TempTrash(vault_dir);
        v.cfg.external_pdf_roots = vec!["../Library/Papers".into(), "../Library/Books".into()];
        (ws, v, papers_dir, books_dir)
    }

    #[test]
    fn dry_run_then_apply_leaves_pdfs_in_place_ignores_non_pdfs_and_derives_collections() {
        let (_ws, mut v, papers_dir, books_dir) = ext_vault();
        v.cfg.watch_inbox = "../Library/Papers/Sort".into();
        let q_dir = papers_dir.join("Quantum/Many-Body");
        let inbox_dir = papers_dir.join("Sort");
        let dot_dir = papers_dir.join(".hidden");
        std::fs::create_dir_all(&q_dir).unwrap();
        std::fs::create_dir_all(&inbox_dir).unwrap();
        std::fs::create_dir_all(&dot_dir).unwrap();

        let ax_pdf = tiny_pdf(&["Quantum Spin Models\narXiv:2401.12345v1 [cond-mat.str-el]\nAda Example"]);
        let book_pdf = tiny_pdf(&["Header", "Preface", "ISBN 978-3-540-32897-1\nExample Press"]);
        std::fs::write(q_dir.join("2401.12345v1.pdf"), &ax_pdf).unwrap();
        std::fs::write(q_dir.join("notes.ipynb"), b"{}").unwrap();
        std::fs::write(q_dir.join("README.md"), b"# Notes").unwrap();
        std::fs::write(q_dir.join(".DS_Store"), b"ignored").unwrap();
        std::fs::write(dot_dir.join("secret.pdf"), tiny_pdf(&["Hidden"])).unwrap();
        std::fs::write(inbox_dir.join("queued.pdf"), tiny_pdf(&["Inbox"])).unwrap();
        std::fs::write(books_dir.join("Dresselhaus - Group Theory (2008).pdf"), &book_pdf).unwrap();

        let atom = "<feed><entry><title>Quantum Spin Models</title><published>2024-01-22T00:00:00Z</published><author><name>Ada Example</name></author></entry></feed>";
        let ol = serde_json::json!({
            "ISBN:9783540328971": {
                "title": "Group Theory",
                "authors": [{ "name": "Mildred Dresselhaus" }],
                "publish_date": "2008",
                "publishers": [{ "name": "Springer" }]
            }
        });
        v.net = Table::default()
            .on("https://export.arxiv.org/api/query?id_list=2401.12345v1", Answer::Text(atom.into()))
            .on("https://openlibrary.org/api/books?bibkeys=ISBN:9783540328971", Answer::Json(ol));

        // Default deserialization sets dry_run = true.
        let opts: ScanRootsOpts = serde_json::from_str("{}").unwrap();
        assert!(opts.dry_run);
        let preview = scan_external_roots(&v.lib(), &opts).unwrap();
        assert!(preview.dry_run);
        assert_eq!(preview.roots_scanned, vec!["../Library/Papers", "../Library/Books"]);
        assert_eq!((preview.total_pdfs, preview.created, preview.enriched), (2, 2, 2));
        assert!(v.lib().list().unwrap().is_empty(), "dry_run must not write vault entries");

        let applied = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((applied.created, applied.enriched), (2, 2));
        assert!(q_dir.join("2401.12345v1.pdf").is_file(), "PDF never renamed or moved");
        assert!(books_dir.join("Dresselhaus - Group Theory (2008).pdf").is_file());

        let paper_item = applied.items.iter().find(|i| i.pdf_ref.ends_with("2401.12345v1.pdf")).unwrap();
        assert_eq!(paper_item.kind, "paper");
        assert_eq!(paper_item.collections, vec!["Papers/Quantum/Many-Body"]);
        let book_item = applied.items.iter().find(|i| i.kind == "book").unwrap();
        assert_eq!(book_item.bibtex_type, "book");
        assert_eq!(book_item.collections, vec!["Books"]);

        // Second scan is cleanly idempotent.
        let again = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((again.created, again.updated, again.moved, again.unchanged), (0, 0, 0, 2));
    }

    #[test]
    fn moved_pdf_replaces_stale_ref_and_derived_collection_while_preserving_notes_and_marks() {
        let (_ws, v, papers_dir, _) = ext_vault();
        let old_dir = papers_dir.join("OldTopic");
        let new_dir = papers_dir.join("NewTopic/Sub");
        std::fs::create_dir_all(&old_dir).unwrap();
        std::fs::create_dir_all(&new_dir).unwrap();
        let pdf = tiny_pdf(&["Topological Insulators\nAuthor: Ada Example"]);
        std::fs::write(old_dir.join("Example - Topological Insulators - 2021.pdf"), &pdf).unwrap();

        let _ = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        let key = v.lib().list().unwrap()[0].key.clone();
        let note_path = v.root.join("refs/papers").join(&key).join(format!("{key}.md"));

        // Add manual frontmatter, manual collection, note prose, and pdf-marks.
        let cur = std::fs::read_to_string(&note_path).unwrap();
        let mut edited = kandinsky_text::frontmatter::set_property(&cur, "status", &Value::from("reading-now"));
        edited = kandinsky_text::frontmatter::set_property(
            &edited,
            "collections",
            &Value::Sequence(vec!["Favorites".into(), "Papers/OldTopic".into()]),
        );
        let with_marks = crate::entry::merge_pdf_marks(
            &format!("{edited}\nKey proof on page 3.\n"),
            &["m-11111111 highlight p3 {\"version\":1,\"color\":\"#ffd400\",\"quads\":[[0,0,1,1]],\"quote\":{\"exact\":\"gap\"}}".into()],
        );
        std::fs::write(&note_path, with_marks).unwrap();

        // User moves the PDF on disk to NewTopic/Sub and leaves a duplicate copy in ZCopies/.
        std::fs::rename(
            old_dir.join("Example - Topological Insulators - 2021.pdf"),
            new_dir.join("Topological_Moved.pdf"),
        )
        .unwrap();
        let dup_dir = papers_dir.join("ZCopies");
        std::fs::create_dir_all(&dup_dir).unwrap();
        std::fs::write(dup_dir.join("DuplicateCopy.pdf"), &pdf).unwrap();

        let res = scan_external_roots(
            &v.lib(),
            &ScanRootsOpts { dry_run: false, root: Some("../Library/Papers".into()), ..Default::default() },
        )
        .unwrap();
        assert_eq!((res.moved, res.skipped), (1, 1), "{res:?}");

        let note_after = std::fs::read_to_string(&note_path).unwrap();
        assert!(note_after.contains("status: reading-now"), "manual frontmatter kept: {note_after}");
        assert!(note_after.contains("Favorites"), "manual collection kept: {note_after}");
        assert!(note_after.contains("Papers/NewTopic/Sub"), "new collection added: {note_after}");
        assert!(!note_after.contains("Papers/OldTopic"), "stale derived collection replaced: {note_after}");
        assert!(note_after.contains("../Library/Papers/NewTopic/Sub/Topological_Moved.pdf"), "new ref updated: {note_after}");
        assert!(!note_after.contains("OldTopic/Example"), "stale PDF ref removed: {note_after}");
        assert!(note_after.contains("Key proof on page 3."), "note body kept");
        assert!(note_after.contains("m-11111111 highlight p3"), "pdf-marks kept");
    }

    #[test]
    fn max_lookups_falls_back_to_filename_and_unique_missing_filename_reconciles() {
        let (_ws, mut v, papers_dir, _) = ext_vault();
        let p1 = papers_dir.join("Condensed");
        std::fs::create_dir_all(&p1).unwrap();
        std::fs::write(p1.join("Altland2023 - Field Theory - 2023.pdf"), tiny_pdf(&["doi:10.1000/a1"])).unwrap();
        std::fs::write(p1.join("Sakurai - Quantum Mechanics (2020).pdf"), tiny_pdf(&["doi:10.1000/b2"])).unwrap();

        v.net = Table::default().on(
            "https://api.crossref.org/works/10.1000/a1",
            Answer::Json(serde_json::json!({ "message": { "title": ["Remote Field Theory"], "type": "journal-article", "author": [{ "family": "Altland", "given": "Alexander" }], "issued": { "date-parts": [[2023]] } } })),
        );

        let res = scan_external_roots(
            &v.lib(),
            &ScanRootsOpts { dry_run: false, max_lookups: Some(1), rate_limit_ms: Some(1), ..Default::default() },
        )
        .unwrap();
        assert_eq!((res.created, res.enriched), (2, 1));
        assert_eq!(res.items[0].source, "crossref");
        assert_eq!(res.items[1].source, "filename");
        assert_eq!(res.items[1].title, "Quantum Mechanics");

        // Create Zotero-style missing-PDF entry without pdfSha256 and match uniquely by missing filename.
        let orphan_dir = v.root.join("refs/papers/zoteroitem");
        std::fs::create_dir_all(&orphan_dir).unwrap();
        let mut zm = Mapping::new();
        zm.insert("citekey".into(), "zoteroitem".into());
        zm.insert("type".into(), "journalArticle".into());
        zm.insert("title".into(), "Zotero Moved Entry".into());
        zm.insert("files".into(), Value::Sequence(vec!["../Library/Papers/OldSub/UniqueFile.pdf".into()]));
        crate::entry::write(&Plain, &orphan_dir, &zm).unwrap();

        let target_dir = papers_dir.join("NewSub");
        std::fs::create_dir_all(&target_dir).unwrap();
        std::fs::write(target_dir.join("UniqueFile.pdf"), tiny_pdf(&["No IDs"])).unwrap();

        let move_res = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!(move_res.moved, 1);
        let mv = move_res.items.iter().find(|i| i.citekey == "zoteroitem").unwrap();
        assert_eq!(mv.action, "move");
        assert_eq!(mv.pdf_ref, "../Library/Papers/NewSub/UniqueFile.pdf");
    }

    #[test]
    fn reconciles_existing_entry_using_external_pdf_property() {
        let (_ws, v, papers_dir, _) = ext_vault();
        let topic = papers_dir.join("Topic");
        std::fs::create_dir_all(&topic).unwrap();
        std::fs::write(topic.join("ExistingPaper.pdf"), tiny_pdf(&["No embedded IDs"])).unwrap();

        let note_dir = v.root.join("refs/papers/customkey2025");
        std::fs::create_dir_all(&note_dir).unwrap();
        let mut fm = Mapping::new();
        fm.insert("citekey".into(), "customkey2025".into());
        fm.insert("type".into(), "journalArticle".into());
        fm.insert("title".into(), "Completely Different Title".into());
        fm.insert("external_pdf".into(), "../Library/Papers/Topic/ExistingPaper.pdf".into());
        crate::entry::write(&Plain, &note_dir, &fm).unwrap();

        let res = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: true, max_lookups: Some(0), ..Default::default() }).unwrap();
        assert_eq!((res.created, res.updated, res.skipped), (0, 1, 0), "{res:?}");
        assert_eq!(res.items[0].citekey, "customkey2025");
        assert_eq!(res.items[0].action, "update");
    }

    #[test]
    fn ignores_latex_output_subfolders_and_enriches_missing_id_or_venue_idempotently() {
        let (_ws, mut v, papers_dir, _) = ext_vault();
        let latex_out = papers_dir.join("Notes/output");
        let topic = papers_dir.join("Notes");
        std::fs::create_dir_all(&latex_out).unwrap();
        std::fs::write(latex_out.join("main.pdf"), tiny_pdf(&["Compiled draft"])).unwrap();
        std::fs::write(topic.join("Smith - Topological Paper.pdf"), tiny_pdf(&["doi:10.1000/enrich.1"])).unwrap();

        let dry = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, max_lookups: Some(0), ..Default::default() }).unwrap();
        assert_eq!((dry.total_pdfs, dry.created), (1, 1), "output/main.pdf must be ignored");

        // Now provide Crossref for the entry lacking DOI/venue -> second scan enriches it, third scan is unchanged!
        v.net = Table::default().on(
            "https://api.crossref.org/works/10.1000/enrich.1",
            Answer::Json(serde_json::json!({ "message": { "title": ["Topological Paper"], "type": "journal-article", "container-title": ["Annals of Physics"], "issued": { "date-parts": [[2022]] } } })),
        );
        let second = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((second.updated, second.enriched), (1, 1));
        let third = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((third.created, third.updated, third.moved, third.unchanged), (0, 0, 0, 1));
    }

    fn settle_mtime(path: &Path, secs_ago: u64) {
        let t = SystemTime::now() - Duration::from_secs(secs_ago);
        let f = std::fs::File::options().write(true).open(path).unwrap();
        f.set_modified(t).unwrap();
    }

    #[test]
    fn known_canonical_pdfs_skip_file_reads_and_remote_lookups_even_on_cold_cache() {
        let (_ws, mut v, papers_dir, books_dir) = ext_vault();
        let uncfg = Vault::new();
        assert_eq!(check_external_roots(&uncfg.lib(), None).unwrap(), ExternalRootsStatus::default());

        let found_dir = papers_dir.join("Foundations");
        let notes_dir = papers_dir.join("Notes");
        let quant_dir = papers_dir.join("Quantum");
        std::fs::create_dir_all(&found_dir).unwrap();
        std::fs::create_dir_all(&notes_dir).unwrap();
        std::fs::create_dir_all(&quant_dir).unwrap();

        let p_complete = found_dir.join("Anderson1972.pdf");
        let p_incomplete = notes_dir.join("095.pdf");
        let p_edited_book = books_dir.join("Handbook.pdf");
        std::fs::write(&p_complete, tiny_pdf(&["More Is Different\ndoi:10.1126/science.177.4047.393"])).unwrap();
        std::fs::write(&p_incomplete, tiny_pdf(&["Lectures on Quantum Matter\ndoi:10.1000/never.queried"])).unwrap();
        std::fs::write(&p_edited_book, tiny_pdf(&["Handbook of Correlated Electrons\nISBN 978-3-540-32897-1"])).unwrap();

        // 1. Complete paper entry
        let d1 = v.root.join("refs/papers/anderson1972more");
        std::fs::create_dir_all(&d1).unwrap();
        let m1: Mapping = serde_yaml::from_str(
            "citekey: anderson1972more\ntype: journalArticle\ntitle: More Is Different\nauthor:\n  - Anderson, P. W.\ndate: 1972\nDOI: 10.1126/science.177.4047.393\npublicationTitle: Science\ncollections:\n  - Papers/Foundations\nfiles:\n  - ../Library/Papers/Foundations/Anderson1972.pdf\n",
        )
        .unwrap();
        crate::entry::write(&Plain, &d1, &m1).unwrap();

        // 2. Incomplete lecture note without DOI/year/author (like 095.pdf)
        let d2 = v.root.join("refs/papers/note095");
        std::fs::create_dir_all(&d2).unwrap();
        let m2: Mapping = serde_yaml::from_str(
            "citekey: note095\ntype: manuscript\ntitle: '095'\ncollections:\n  - Papers/Notes\nfiles:\n  - ../Library/Papers/Notes/095.pdf\n",
        )
        .unwrap();
        assert!(entry_has_missing_fields(&m2));
        crate::entry::write(&Plain, &d2, &m2).unwrap();

        // 3. Edited book with `editor` and no `author` (must NOT count as missing creator)
        let d3 = v.root.join("refs/papers/example2020handbook");
        std::fs::create_dir_all(&d3).unwrap();
        let m3: Mapping = serde_yaml::from_str(
            "citekey: example2020handbook\ntype: book\ntitle: Handbook of Correlated Electrons\neditor:\n  - Example, Ada\ndate: 2020\nISBN: 978-3-540-32897-1\npublisher: Example Press\ncollections:\n  - Books\nfiles:\n  - ../Library/Books/Handbook.pdf\n",
        )
        .unwrap();
        assert!(!entry_has_missing_fields(&m3), "editor satisfies creator presence");
        crate::entry::write(&Plain, &d3, &m3).unwrap();

        // Delete cache completely and add 1 brand-new PDF.
        let _ = std::fs::remove_dir_all(v.root.join(".kandinsky/cache"));
        let p_new = quant_dir.join("New2401.12345v1.pdf");
        std::fs::write(&p_new, tiny_pdf(&["Quantum Spin Models\narXiv:2401.12345v1\nAda Example"])).unwrap();

        let atom = "<feed><entry><title>Quantum Spin Models</title><published>2024-01-22T00:00:00Z</published><author><name>Ada Example</name></author></entry></feed>";
        v.net = Table::default().on("https://export.arxiv.org/api/query?id_list=2401.12345v1", Answer::Text(atom.into()));

        let before = check_external_roots(&v.lib(), None).unwrap();
        assert!(before.configured);
        assert_eq!((before.total_pdfs, before.known_pdfs, before.new_or_moved_pdfs, before.missing_entries), (4, 3, 1, 0));
        assert_eq!(before.sample_new_refs, vec!["../Library/Papers/Quantum/New2401.12345v1.pdf"]);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            for p in [&p_complete, &p_incomplete, &p_edited_book] {
                std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o000)).unwrap();
            }
        }

        let res = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() });

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            for p in [&p_complete, &p_incomplete, &p_edited_book] {
                std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o644)).unwrap();
            }
        }

        let report = res.unwrap();
        assert_eq!(report.inspected_pdfs, 1, "only the 1 new PDF may be inspected: {report:?}");
        assert_eq!((report.created, report.unchanged, report.errors.len()), (1, 3, 0), "{report:?}");
        let asked = v.net.asked.borrow().clone();
        assert_eq!(asked, vec!["https://export.arxiv.org/api/query?id_list=2401.12345v1"], "0 HTTP queries for 095.pdf");

        let after = check_external_roots(&v.lib(), None).unwrap();
        assert_eq!((after.total_pdfs, after.known_pdfs, after.new_or_moved_pdfs), (4, 4, 0));
    }

    #[test]
    fn preview_then_apply_reuses_persistent_cache_without_rereading_or_requerying() {
        let (_ws, mut v, papers_dir, _) = ext_vault();
        let q_dir = papers_dir.join("Quantum");
        std::fs::create_dir_all(&q_dir).unwrap();
        let pdf_path = q_dir.join("2401.98765v1.pdf");
        std::fs::write(&pdf_path, tiny_pdf(&["Cached Quantum Field Models\narXiv:2401.98765v1\nAda Example"])).unwrap();
        settle_mtime(&pdf_path, 10);

        let atom = "<feed><entry><title>Cached Quantum Field Models</title><published>2024-03-10T00:00:00Z</published><author><name>Ada Example</name></author></entry></feed>";
        v.net = Table::default().on("https://export.arxiv.org/api/query?id_list=2401.98765v1", Answer::Text(atom.into()));

        let preview = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: true, ..Default::default() }).unwrap();
        assert_eq!((preview.inspected_pdfs, preview.created, preview.enriched), (1, 1, 1));
        assert_eq!(v.net.asked.borrow().len(), 1);
        assert!(ScanCache::cache_path(&v.root).unwrap().is_file());

        let apply = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!(apply.inspected_pdfs, 0, "apply must reuse cached PDF inspection");
        assert_eq!(v.net.asked.borrow().len(), 1, "apply must make 0 additional HTTP requests");
        assert_eq!((apply.created, apply.enriched), (1, 1));
        assert_eq!(apply.items[0].citekey, preview.items[0].citekey);
        assert_eq!(apply.items[0].title, "Cached Quantum Field Models");

        let key = &apply.items[0].citekey;
        let note = std::fs::read_to_string(v.root.join("refs/papers").join(key).join(format!("{key}.md"))).unwrap();
        assert!(note.contains("Cached Quantum Field Models") && note.contains("Example, Ada"), "{note}");
        let bib = std::fs::read_to_string(v.root.join("refs/refs.bib")).unwrap();
        assert!(bib.contains(&format!("@misc{{{key},")), "{bib}");
    }

    #[test]
    fn in_place_pdf_modification_updates_sha256_and_recheck_existing_retries_incomplete_entries() {
        let (_ws, mut v, papers_dir, _) = ext_vault();
        let notes_dir = papers_dir.join("Notes");
        std::fs::create_dir_all(&notes_dir).unwrap();
        let pdf_path = notes_dir.join("095.pdf");

        let pdf_v1 = tiny_pdf(&["doi:10.1000/recheck.95"]);
        let sha_v1 = sha_hex(&pdf_v1);
        std::fs::write(&pdf_path, &pdf_v1).unwrap();
        settle_mtime(&pdf_path, 10);

        // Initial sync offline (empty Table -> ok_count == 0, not negatively cached, not deferred by max_lookups).
        let init = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((init.created, init.enriched), (1, 0));
        let key = init.items[0].citekey.clone();
        let entry_dir = v.root.join("refs/papers").join(&key);
        assert_eq!(s(&crate::entry::read(&entry_dir).unwrap(), "pdfSha256").as_deref(), Some(sha_v1.as_str()));

        // Modify the PDF in place (same path, new bytes & settled stamp).
        let pdf_v2 = tiny_pdf(&["doi:10.1000/recheck.95\nRevised appendix"]);
        let sha_v2 = sha_hex(&pdf_v2);
        assert_ne!(sha_v1, sha_v2);
        std::fs::write(&pdf_path, &pdf_v2).unwrap();
        settle_mtime(&pdf_path, 5);

        v.net.asked.borrow_mut().clear();
        let mod_scan = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((mod_scan.updated, mod_scan.inspected_pdfs), (1, 0), "{mod_scan:?}");
        assert!(v.net.asked.borrow().is_empty(), "default scan skips remote lookups on existing canonical entry");
        assert_eq!(s(&crate::entry::read(&entry_dir).unwrap(), "pdfSha256").as_deref(), Some(sha_v2.as_str()));

        // Now remote index comes online: default scan stays 0-read / 0-query, while recheck_existing enriches it.
        v.net = Table::default().on(
            "https://api.crossref.org/works/10.1000/recheck.95",
            Answer::Json(serde_json::json!({
                "message": {
                    "title": ["Quantum Transport Lecture Notes"],
                    "type": "journal-article",
                    "author": [{ "family": "Example", "given": "Ada" }],
                    "container-title": ["Lecture Series in Physics"],
                    "issued": { "date-parts": [[2024]] }
                }
            })),
        );
        let fast = scan_external_roots(&v.lib(), &ScanRootsOpts { dry_run: false, ..Default::default() }).unwrap();
        assert_eq!((fast.unchanged, fast.inspected_pdfs), (1, 0));
        assert!(v.net.asked.borrow().is_empty());

        let rechecked = scan_external_roots(
            &v.lib(),
            &ScanRootsOpts { dry_run: false, recheck_existing: true, ..Default::default() },
        )
        .unwrap();
        assert_eq!((rechecked.updated, rechecked.enriched), (1, 1), "{rechecked:?}");
        let enriched_m = crate::entry::read(&entry_dir).unwrap();
        assert_eq!(list(&enriched_m, "author"), vec!["Example, Ada"]);
        assert_eq!(s(&enriched_m, "date").as_deref(), Some("2024"));
        assert_eq!(s(&enriched_m, "publicationTitle").as_deref(), Some("Lecture Series in Physics"));
    }
}
