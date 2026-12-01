//! Cross-platform external PDF roots (`external_pdf_roots`): shared folders (such as `../Papers`) read and linked in
//! place with zero copying and zero OS symlinks or hard-links, safe against `..` and symlink escapes, plus collision-free
//! ZotMoov-style filename formatting when filing new PDFs.
use crate::refs::year_of;
use crate::settings::Settings;
use kandinsky_text::paths::{plain, real, rel_path, safe_join};
use serde_yaml::{Mapping, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExternalRoot {
    /// Configured prefix normalized with forward slashes and no trailing `/` (e.g. `"../Papers"`).
    pub prefix: String,
    /// Canonical filesystem path without Windows `\\?\` verbatim prefix.
    pub root: PathBuf,
}

/// Strips optional `[[target#frag|alias]]` wikilink chrome from a stored `pdf` or `files` value.
pub fn clean_ref_token(raw: &str) -> &str {
    let t = raw.trim();
    let inner = t.strip_prefix("[[").and_then(|s| s.strip_suffix("]]")).unwrap_or(t);
    inner.split('|').next().unwrap_or(inner).split('#').next().unwrap_or(inner).trim()
}

/// Resolves `raw` (relative to `base` when relative) by folding `.`/`..` and canonicalizing the deepest existing
/// ancestor via [`real`] (no `\\?\`), rejecting NUL bytes, broken symlinks, and trailing dots/spaces.
pub fn resolve_dir_from(base: &Path, raw: &str) -> Option<PathBuf> {
    if raw.is_empty() || raw.contains('\0') {
        return None;
    }
    let clean = raw.replace('\\', "/");
    let raw_path = Path::new(&clean);
    let mut lexical = if raw_path.is_absolute() { PathBuf::new() } else { real(base).unwrap_or_else(|_| plain(base)) };
    for comp in raw_path.components() {
        match comp {
            Component::Prefix(p) => lexical.push(p.as_os_str()),
            Component::RootDir => lexical.push(comp.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                if !lexical.pop() {
                    return None;
                }
            }
            Component::Normal(c) => {
                let s = c.to_string_lossy();
                if s.is_empty() || s.ends_with(['.', ' ']) {
                    return None;
                }
                lexical.push(c);
            }
        }
    }
    canonical_or_ancestor(&lexical)
}

pub fn canonical_or_ancestor(p: &Path) -> Option<PathBuf> {
    let s = p.to_string_lossy();
    if s.is_empty() || s.contains('\0') {
        return None;
    }
    let (mut tail, mut probe) = (Vec::new(), p);
    loop {
        match real(probe) {
            Ok(mut resolved) => {
                tail.into_iter().rev().for_each(|seg| resolved.push(seg));
                return Some(resolved);
            }
            Err(_) => {
                if probe.symlink_metadata().is_ok() {
                    return None; // broken symlink or unreadable special node
                }
                let name = probe.file_name()?;
                let ns = name.to_string_lossy();
                if ns.is_empty() || ns == "." || ns == ".." || ns.ends_with(['.', ' ']) {
                    return None;
                }
                tail.push(name.to_os_string());
                probe = probe.parent()?;
            }
        }
    }
}

pub fn external_roots(vault_root: &Path, cfg: &Settings) -> Vec<ExternalRoot> {
    let mut out: Vec<ExternalRoot> = Vec::new();
    for entry in &cfg.external_pdf_roots {
        let prefix = entry.trim().replace('\\', "/").trim_end_matches('/').to_string();
        if let Some(root) = resolve_dir_from(vault_root, &prefix) {
            if !out.iter().any(|e| e.root == root) {
                out.push(ExternalRoot { prefix, root });
            }
        }
    }
    out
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

/// Maps an absolute path inside one of `cfg.external_pdf_roots` to `(portable_ref, real_path)` with zero copying.
pub fn path_in_external_roots(vault_root: &Path, cfg: &Settings, abs: &Path) -> Option<(String, PathBuf)> {
    if !abs.is_absolute() { return None; }
    let resolved = canonical_or_ancestor(abs)?;
    for ext in external_roots(vault_root, cfg) {
        if let Some(rel) = rel_path(&ext.root, &resolved) {
            if rel.is_empty() { return Some((ext.prefix, resolved)); }
            let (norm, checked) = safe_sub_in_root(&ext.root, &rel)?;
            return Some((format!("{}/{norm}", ext.prefix), checked));
        }
    }
    None
}

/// Resolves a portable external PDF reference (or absolute path inside an external root) safely against `ext.root`.
pub fn resolve_pdf_ref(vault_root: &Path, cfg: &Settings, raw_ref: &str) -> Option<(String, PathBuf)> {
    let cleaned = clean_ref_token(raw_ref);
    if cleaned.is_empty() || cleaned.contains('\0') { return None; }
    let norm = cleaned.replace('\\', "/");
    for (idx, ext) in external_roots(vault_root, cfg).into_iter().enumerate() {
        let ext_alias = format!("@ext/{idx}");
        if norm == ext.prefix || norm == ext_alias { return Some((ext.prefix, ext.root)); }
        if let Some(sub) = norm.strip_prefix(&format!("{}/", ext.prefix)).or_else(|| norm.strip_prefix(&format!("{ext_alias}/"))) {
            let (norm_sub, abs) = safe_sub_in_root(&ext.root, sub)?;
            return Some((format!("{}/{norm_sub}", ext.prefix), abs));
        }
    }
    if Path::new(cleaned).is_absolute() || Path::new(&norm).is_absolute() { path_in_external_roots(vault_root, cfg, Path::new(cleaned)) } else { None }
}

/// Resolves an external PDF reference to `(ext.root, sub_rel)` for sidecar placement matching `sidecar_path_for`.
pub fn resolve_pdf_root_and_sub(vault_root: &Path, cfg: &Settings, raw_ref: &str) -> Option<(PathBuf, String)> {
    let cleaned = clean_ref_token(raw_ref);
    if cleaned.is_empty() || cleaned.contains('\0') {
        return None;
    }
    let norm = cleaned.replace('\\', "/");
    for (idx, ext) in external_roots(vault_root, cfg).into_iter().enumerate() {
        let ext_alias = format!("@ext/{idx}");
        if norm == ext.prefix || norm == ext_alias {
            return Some((ext.root, String::new()));
        }
        if let Some(sub) = norm.strip_prefix(&format!("{}/", ext.prefix)).or_else(|| norm.strip_prefix(&format!("{ext_alias}/"))) {
            let (norm_sub, _) = safe_sub_in_root(&ext.root, sub)?;
            return Some((ext.root, norm_sub));
        }
    }
    if Path::new(cleaned).is_absolute() || Path::new(&norm).is_absolute() {
        let resolved = canonical_or_ancestor(Path::new(cleaned))?;
        for ext in external_roots(vault_root, cfg) {
            if let Some(rel) = rel_path(&ext.root, &resolved) {
                if rel.is_empty() {
                    return Some((ext.root, String::new()));
                }
                let (norm_sub, _) = safe_sub_in_root(&ext.root, &rel)?;
                return Some((ext.root, norm_sub));
            }
        }
    }
    None
}

fn str_val(m: &Mapping, k: &str) -> Option<String> {
    match m.get(k)? {
        Value::String(s) => Some(s.trim().to_string()).filter(|x| !x.is_empty()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn surnames_of(m: &Mapping) -> Vec<String> {
    let mut items: Vec<&str> = Vec::new();
    for key in ["author", "authors", "editor", "editors"] {
        match m.get(key) {
            Some(Value::Sequence(seq)) => {
                items = seq.iter().filter_map(Value::as_str).filter(|s| !s.trim().is_empty()).collect();
            }
            Some(Value::String(s)) if !s.trim().is_empty() => {
                items = vec![s.as_str()];
            }
            _ => {}
        }
        if !items.is_empty() {
            break;
        }
    }
    items
        .into_iter()
        .map(|a| a.split_once(',').map_or_else(|| a.split_whitespace().last().unwrap_or(""), |(l, _)| l.trim()).to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn year_of_mapping(m: &Mapping) -> Option<String> {
    for key in ["date", "published", "year"] {
        if let Some(y) = str_val(m, key).and_then(|d| year_of(&d)) {
            return Some(y);
        }
    }
    None
}

/// Whether `m` carries at least one bibliographic filename field (author/editor, year, or title).
pub fn has_filename_metadata(m: &Mapping) -> bool {
    !surnames_of(m).is_empty() || year_of_mapping(m).is_some() || str_val(m, "title").is_some()
}

/// Whether `m` carries an author/editor or publication year (beyond a bare filename stem).
pub fn has_author_or_year(m: &Mapping) -> bool {
    !surnames_of(m).is_empty() || year_of_mapping(m).is_some()
}

fn truncate_clean(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_string();
    }
    let cut: String = s.chars().take(max_chars).collect();
    let end = cut.rfind(' ').filter(|&i| i >= max_chars / 2).unwrap_or(cut.len());
    cut[..end].trim_end_matches([',', ';', ':', '-', ' ']).to_string()
}

pub fn sanitize_pdf_filename(raw: &str, fallback: &str) -> String {
    let base = raw.trim();
    let stem = base.strip_suffix(".pdf").or_else(|| base.strip_suffix(".PDF")).unwrap_or(base);
    let cleaned: String = stem
        .chars()
        .map(|c| if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') { ' ' } else { c })
        .collect();
    let mut trimmed = cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|c: char| c.is_whitespace() || c == '.' || c == '-')
        .to_string();
    if trimmed.is_empty() {
        trimmed = fallback.chars().filter(|c| c.is_alphanumeric() || matches!(c, '_' | '-')).collect();
    }
    if trimmed.is_empty() {
        trimmed = "paper".into();
    }
    if matches!(trimmed.to_ascii_uppercase().as_str(), "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9") {
        trimmed.push('_');
    }
    format!("{trimmed}.pdf")
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum FmtTok {
    Lit(String),
    Var(String),
}

fn is_sep_lit(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_whitespace() || matches!(c, '-' | '–' | '—' | '_' | ',' | ';' | '.'))
}

fn merge_sep_lits(a: &str, b: &str) -> String {
    if a.trim().is_empty() {
        b.to_string()
    } else {
        a.to_string()
    }
}

fn render_filename_template(tpl: &str, vars: &[(&str, &str)]) -> String {
    let base = tpl.trim();
    let stem = base.strip_suffix(".pdf").or_else(|| base.strip_suffix(".PDF")).unwrap_or(base);
    let mut toks: Vec<FmtTok> = Vec::new();
    let mut rest = stem;
    let mut lit = String::new();
    while !rest.is_empty() {
        if let Some((pat, val)) = vars.iter().find(|(p, _)| rest.starts_with(p)) {
            if !lit.is_empty() {
                toks.push(FmtTok::Lit(std::mem::take(&mut lit)));
            }
            toks.push(FmtTok::Var((*val).to_string()));
            rest = &rest[pat.len()..];
        } else {
            let ch = rest.chars().next().unwrap();
            lit.push(ch);
            rest = &rest[ch.len_utf8()..];
        }
    }
    if !lit.is_empty() {
        toks.push(FmtTok::Lit(lit));
    }

    // Strip empty wrapping pairs like `({Year})` or `[{Year}]` when the enclosed placeholder(s) are empty.
    loop {
        let mut changed = false;
        let mut i = 0;
        while i + 2 < toks.len() {
            let empty_var = matches!(&toks[i + 1], FmtTok::Var(v) if v.is_empty());
            if empty_var {
                if let (FmtTok::Lit(before), FmtTok::Lit(after)) = (&toks[i], &toks[i + 2]) {
                    let pair = (before.ends_with('(') && after.starts_with(')'))
                        || (before.ends_with('[') && after.starts_with(']'));
                    if pair {
                        let b_new = before[..before.len() - 1].to_string();
                        let a_new = after[1..].to_string();
                        toks[i] = FmtTok::Lit(b_new);
                        toks[i + 2] = FmtTok::Lit(a_new);
                        changed = true;
                        continue;
                    }
                }
            }
            i += 1;
        }
        toks.retain(|t| !matches!(t, FmtTok::Lit(s) if s.is_empty()));
        // Collapse consecutive empty vars so nested wrappers can also unwind cleanly.
        let mut dedup: Vec<FmtTok> = Vec::with_capacity(toks.len());
        for tok in toks {
            let prev_empty = matches!(dedup.last(), Some(FmtTok::Var(v)) if v.is_empty());
            let cur_empty = matches!(&tok, FmtTok::Var(v) if v.is_empty());
            if !(prev_empty && cur_empty) {
                dedup.push(tok);
            }
        }
        toks = dedup;
        if !changed {
            break;
        }
    }

    // Drop empty placeholders and collapse redundant separators introduced beside missing fields,
    // matching Zotero's conditional suffix behavior without touching hyphens inside field values.
    let mut out: Vec<FmtTok> = Vec::new();
    let mut dropped_empty = false;
    for tok in toks {
        match tok {
            FmtTok::Var(v) if v.is_empty() => {
                dropped_empty = true;
            }
            FmtTok::Var(v) => {
                out.push(FmtTok::Var(v));
                dropped_empty = false;
            }
            FmtTok::Lit(s) => {
                if is_sep_lit(&s) {
                    if let Some(FmtTok::Lit(prev)) = out.last_mut() {
                        if is_sep_lit(prev) {
                            *prev = merge_sep_lits(prev, &s);
                            continue;
                        }
                        if dropped_empty {
                            let sep_core = s.trim();
                            if !sep_core.is_empty() && prev.trim_end().ends_with(sep_core) {
                                continue;
                            }
                        }
                    }
                }
                out.push(FmtTok::Lit(s));
                dropped_empty = false;
            }
        }
    }
    while matches!(out.first(), Some(FmtTok::Lit(s)) if is_sep_lit(s)) {
        out.remove(0);
    }
    while matches!(out.last(), Some(FmtTok::Lit(s)) if is_sep_lit(s)) {
        out.pop();
    }

    let mut rendered = String::new();
    for tok in out {
        match tok {
            FmtTok::Lit(s) | FmtTok::Var(s) => rendered.push_str(&s),
        }
    }
    rendered
}

pub fn format_pdf_filename(fmt: &str, m: &Mapping, fallback_key: &str) -> String {
    let names = surnames_of(m);
    let author = names.first().cloned().unwrap_or_default();
    let authors = match names.len() {
        0 => String::new(),
        1 => names[0].clone(),
        2 => format!("{}, {}", names[0], names[1]),
        _ => format!("{} et al.", names[0]),
    };
    let year = year_of_mapping(m).unwrap_or_default();
    let title = truncate_clean(&str_val(m, "title").unwrap_or_default(), 100);
    let key = str_val(m, "citekey").unwrap_or_else(|| fallback_key.to_string());
    let journal = str_val(m, "publicationTitle").unwrap_or_default();
    let tpl = if fmt.trim().is_empty() { "{Author}{Year} - {Title}.pdf" } else { fmt };
    let rendered = render_filename_template(
        tpl,
        &[
            ("{Author}", &author),
            ("{Authors}", &authors),
            ("{Year}", &year),
            ("{Title}", &title),
            ("{Citekey}", &key),
            ("{Journal}", &journal),
        ],
    );
    sanitize_pdf_filename(&rendered, &key)
}

/// Human-readable root name derived from the last meaningful segment of `ext.prefix` or `ext.root`.
pub fn root_name_for(ext: &ExternalRoot) -> String {
    let from_prefix = ext
        .prefix
        .split('/')
        .rev()
        .find(|seg| !seg.is_empty() && *seg != "." && *seg != "..")
        .map(str::to_string);
    from_prefix
        .or_else(|| ext.root.file_name().map(|n| n.to_string_lossy().into_owned()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Papers".into())
}

fn is_pdf_file_name(name: &str) -> bool {
    name.len() > 4 && name.as_bytes()[name.len() - 4..].eq_ignore_ascii_case(b".pdf")
}

#[allow(clippy::too_many_arguments)]
fn walk_find_pdf(
    ext: &ExternalRoot,
    ext_real: &Path,
    dir: &Path,
    rel_dir: Option<&str>,
    inbox_real: Option<&Path>,
    visited: &mut HashSet<PathBuf>,
    target_len: u64,
    wanted: &[u8; 32],
) -> Option<(String, PathBuf)> {
    let dir_real = real(dir).ok()?;
    if !dir_real.starts_with(ext_real) || inbox_real.is_some_and(|ib| dir_real == ib || dir_real.starts_with(ib)) {
        return None;
    }
    if !visited.insert(dir_real) {
        return None;
    }
    let rd = std::fs::read_dir(dir).ok()?;
    let mut children: Vec<(String, PathBuf)> = rd
        .flatten()
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .collect();
    children.sort_by(|a, b| a.0.to_ascii_lowercase().cmp(&b.0.to_ascii_lowercase()).then_with(|| a.0.cmp(&b.0)));

    for (name, path) in children {
        if name.starts_with('.') {
            continue;
        }
        let Ok(resolved) = real(&path) else { continue };
        if !resolved.starts_with(ext_real) {
            continue;
        }
        if resolved.is_dir() {
            if name.eq_ignore_ascii_case("output") {
                continue;
            }
            let next_rel = match rel_dir {
                Some(d) => format!("{d}/{name}"),
                None => name,
            };
            if let Some(found) = walk_find_pdf(ext, ext_real, &resolved, Some(&next_rel), inbox_real, visited, target_len, wanted) {
                return Some(found);
            }
        } else if resolved.is_file()
            && is_pdf_file_name(&name)
            && resolved.metadata().is_ok_and(|md| md.len() == target_len)
            && std::fs::read(&resolved).is_ok_and(|b| <[u8; 32]>::from(Sha256::digest(&b)) == *wanted)
        {
            let rel_file = match rel_dir {
                Some(d) => format!("{d}/{name}"),
                None => name,
            };
            return Some((format!("{}/{rel_file}", ext.prefix), resolved));
        }
    }
    None
}

/// Searches all `external_pdf_roots` recursively (skipping `.`-dirs, `watch_inbox`, and `output` dirs)
/// for an existing byte-identical PDF (length pre-filter + SHA-256), returning `(portable_ref, abs_path)` with zero writes.
pub fn find_existing_external_pdf(vault_root: &Path, cfg: &Settings, bytes: &[u8]) -> Option<(String, PathBuf)> {
    let roots = external_roots(vault_root, cfg);
    if roots.is_empty() {
        return None;
    }
    let inbox_real = crate::inbox_dedupe::resolve_inbox_dir(vault_root, cfg)
        .ok()
        .map(|p| real(&p).unwrap_or(p));
    let target_len = bytes.len() as u64;
    let wanted: [u8; 32] = Sha256::digest(bytes).into();
    for ext in &roots {
        if !ext.root.is_dir() {
            continue;
        }
        let ext_real = real(&ext.root).unwrap_or_else(|_| ext.root.clone());
        let mut visited = HashSet::new();
        if let Some(found) = walk_find_pdf(ext, &ext_real, &ext_real, None, inbox_real.as_deref(), &mut visited, target_len, &wanted) {
            return Some(found);
        }
    }
    None
}

fn select_root_and_sub<'a>(roots: &'a [ExternalRoot], subfolder: Option<&str>) -> (&'a ExternalRoot, Option<String>) {
    let raw_sub = subfolder
        .map(|s| s.trim().replace('\\', "/").trim_matches('/').to_string())
        .filter(|s| !s.is_empty());
    if let Some(ref sub) = raw_sub {
        for ext in roots {
            let rname = root_name_for(ext);
            if sub.eq_ignore_ascii_case(&rname) {
                return (ext, None);
            }
            if let Some((head, tail)) = sub.split_once('/') {
                if head.eq_ignore_ascii_case(&rname) {
                    let rest = tail.trim_matches('/').to_string();
                    return (ext, (!rest.is_empty()).then_some(rest));
                }
            }
        }
    }
    (&roots[0], raw_sub)
}

/// Writes `bytes` into an external root (plus optional `subfolder`) with collision-free `Name - 2.pdf` naming,
/// reusing any existing byte-identical PDF across all `external_pdf_roots` with zero writes and avoiding `<RootName>` doubling.
pub fn write_external_pdf(vault_root: &Path, cfg: &Settings, subfolder: Option<&str>, filename: &str, bytes: &[u8]) -> Result<(String, PathBuf), String> {
    if let Some(existing) = find_existing_external_pdf(vault_root, cfg, bytes) {
        return Ok(existing);
    }
    let roots = external_roots(vault_root, cfg);
    if roots.is_empty() {
        return Err("no external_pdf_roots configured".to_string());
    }
    let (ext, effective_sub) = select_root_and_sub(&roots, subfolder);
    std::fs::create_dir_all(&ext.root).map_err(|e| format!("{}: {e}", ext.root.display()))?;
    let sub = match effective_sub {
        Some(raw_sub) => {
            let (norm_sub, sub_dir) = safe_sub_in_root(&ext.root, &raw_sub).ok_or_else(|| format!("invalid external subfolder: {raw_sub:?}"))?;
            std::fs::create_dir_all(&sub_dir).map_err(|e| format!("{}: {e}", sub_dir.display()))?;
            norm_sub
        }
        None => String::new(),
    };
    let clean_name = sanitize_pdf_filename(filename, "paper");
    let stem = clean_name.strip_suffix(".pdf").unwrap_or(&clean_name);
    let wanted: [u8; 32] = Sha256::digest(bytes).into();
    for n in 1usize.. {
        let cand = if n == 1 { format!("{stem}.pdf") } else { format!("{stem} - {n}.pdf") };
        let rel = if sub.is_empty() { cand } else { format!("{sub}/{cand}") };
        let dest = safe_join(&ext.root, &rel)?;
        if dest.exists() {
            if dest.is_file() && dest.metadata().is_ok_and(|md| md.len() == bytes.len() as u64) && std::fs::read(&dest).is_ok_and(|b| <[u8; 32]>::from(Sha256::digest(&b)) == wanted) {
                return Ok((format!("{}/{rel}", ext.prefix), dest));
            }
            continue;
        }
        kandinsky_plugin::write_file(&dest, bytes).map_err(|e| e.to_string())?;
        return Ok((format!("{}/{rel}", ext.prefix), dest));
    }
    unreachable!()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_external_refs_rejects_traversal_and_writes_collision_free() {
        let tmp = tempfile::tempdir().unwrap();
        let ws = real(tmp.path()).unwrap();
        let (vault, pool) = (ws.join("vault"), ws.join("Papers"));
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::create_dir_all(&pool).unwrap();
        std::fs::write(ws.join("secret.pdf"), b"%PDF-secret").unwrap();
        let cfg = Settings { external_pdf_roots: vec!["../Papers".into()], ..Settings::default() };
        assert!(resolve_pdf_ref(&vault, &cfg, "../Papers/../../secret.pdf").is_none());
        assert!(resolve_pdf_ref(&vault, &cfg, "../Papers/../secret.pdf").is_none());
        let m: Mapping = serde_yaml::from_str("title: \"More: Is <Different>?\"\nauthor:\n  - Anderson, P. W.\ndate: 1972-08-04\npublicationTitle: Science\n").unwrap();
        let name = format_pdf_filename("{Author}{Year} - {Title}.pdf", &m, "anderson1972more");
        assert_eq!(name, "Anderson1972 - More Is Different.pdf");
        let (r1, p1) = write_external_pdf(&vault, &cfg, Some("Physics"), &name, b"%PDF-1.4 one").unwrap();
        assert_eq!(r1, "../Papers/Physics/Anderson1972 - More Is Different.pdf");
        assert!(p1.is_file());
        assert_eq!(write_external_pdf(&vault, &cfg, Some("Physics"), &name, b"%PDF-1.4 one").unwrap().0, r1);
        assert_eq!(write_external_pdf(&vault, &cfg, Some("Physics"), &name, b"%PDF-1.4 two").unwrap().0, "../Papers/Physics/Anderson1972 - More Is Different - 2.pdf");
        assert_eq!(path_in_external_roots(&vault, &cfg, &p1).unwrap().0, r1);
        assert_eq!(resolve_pdf_ref(&vault, &cfg, &format!("[[{r1}#page=3]]")).unwrap().0, r1);
    }

    #[test]
    fn finds_existing_external_pdf_zero_copy_and_avoids_root_doubling() {
        let tmp = tempfile::tempdir().unwrap();
        let ws = real(tmp.path()).unwrap();
        let (vault, papers, books, inbox) = (
            ws.join("vault"),
            ws.join("Library/Papers"),
            ws.join("Library/Books"),
            ws.join("Library/Papers/Sort"),
        );
        std::fs::create_dir_all(&vault).unwrap();
        std::fs::create_dir_all(papers.join("Quantum")).unwrap();
        std::fs::create_dir_all(papers.join(".hidden")).unwrap();
        std::fs::create_dir_all(papers.join("output")).unwrap();
        std::fs::create_dir_all(&inbox).unwrap();
        std::fs::create_dir_all(&books).unwrap();

        let cfg = Settings {
            external_pdf_roots: vec!["../Library/Papers".into(), "../Library/Books".into()],
            watch_inbox: "../Library/Papers/Sort".into(),
            ..Settings::default()
        };

        let hidden_bytes = b"%PDF-1.4 hidden";
        let out_bytes = b"%PDF-1.4 build-output";
        let inbox_bytes = b"%PDF-1.4 inbox";
        let real_bytes = b"%PDF-1.4 existing-quantum";
        std::fs::write(papers.join(".hidden/h.pdf"), hidden_bytes).unwrap();
        std::fs::write(papers.join("output/main.pdf"), out_bytes).unwrap();
        std::fs::write(inbox.join("queued.pdf"), inbox_bytes).unwrap();
        std::fs::write(papers.join("Quantum/Existing.pdf"), real_bytes).unwrap();

        assert!(find_existing_external_pdf(&vault, &cfg, hidden_bytes).is_none());
        assert!(find_existing_external_pdf(&vault, &cfg, out_bytes).is_none());
        assert!(find_existing_external_pdf(&vault, &cfg, inbox_bytes).is_none());
        let (found_ref, _) = find_existing_external_pdf(&vault, &cfg, real_bytes).unwrap();
        assert_eq!(found_ref, "../Library/Papers/Quantum/Existing.pdf");

        // write_external_pdf returns existing file with zero writes, and strips matching <RootName> prefix.
        assert_eq!(write_external_pdf(&vault, &cfg, Some("Books"), "NewName.pdf", real_bytes).unwrap().0, found_ref);
        let (bref, bpath) = write_external_pdf(&vault, &cfg, Some("Books/Algebra"), "Artin.pdf", b"%PDF-1.4 artin").unwrap();
        assert_eq!(bref, "../Library/Books/Algebra/Artin.pdf");
        assert!(bpath.is_file() && !books.join("Books").exists());
        let (pref, _) = write_external_pdf(&vault, &cfg, Some("Papers/Field"), "Weinberg.pdf", b"%PDF-1.4 weinberg").unwrap();
        assert_eq!(pref, "../Library/Papers/Field/Weinberg.pdf");
    }

    #[test]
    fn zotero_style_format_handles_author_counts_missing_year_and_edge_cases() {
        let tpl = "{Authors} - {Year} - {Title}.pdf";
        // 1 author + year + title
        let m1: Mapping = serde_yaml::from_str("title: More Is Different\nauthor:\n  - Anderson, P. W.\ndate: 1972-08-04\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &m1, "anderson1972"), "Anderson - 1972 - More Is Different.pdf");

        // 2 authors
        let m2: Mapping = serde_yaml::from_str("title: Quantum Mechanics\nauthor:\n  - Landau, L. D.\n  - Lifshitz, E. M.\ndate: 1977\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &m2, "landau1977"), "Landau, Lifshitz - 1977 - Quantum Mechanics.pdf");

        // 3+ authors
        let m3: Mapping = serde_yaml::from_str("title: Theory of Superconductivity\nauthor:\n  - Bardeen, J.\n  - Cooper, L. N.\n  - Schrieffer, J. R.\ndate: 1957\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &m3, "bcs1957"), "Bardeen et al. - 1957 - Theory of Superconductivity.pdf");

        // Missing year omits the redundant `" - "` separator cleanly (Zotero behavior)
        let no_year: Mapping = serde_yaml::from_str("title: Spin - Orbit Coupling in Many-Body Systems\nauthor:\n  - Kitaev, A.\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &no_year, "kitaev"), "Kitaev - Spin - Orbit Coupling in Many-Body Systems.pdf");
        assert_eq!(format_pdf_filename("{Authors} ({Year}) - {Title}.pdf", &no_year, "kitaev"), "Kitaev - Spin - Orbit Coupling in Many-Body Systems.pdf");
        assert_eq!(format_pdf_filename("{Authors} [{Year}] - {Title}.pdf", &no_year, "kitaev"), "Kitaev - Spin - Orbit Coupling in Many-Body Systems.pdf");
        assert_eq!(format_pdf_filename("{Authors} - {Year} - {Journal} - {Title}.pdf", &no_year, "kitaev"), "Kitaev - Spin - Orbit Coupling in Many-Body Systems.pdf");
        assert_eq!(format_pdf_filename("{Author}{Year} - {Title}.pdf", &no_year, "kitaev"), "Kitaev - Spin - Orbit Coupling in Many-Body Systems.pdf");

        // Missing author, missing author+year, missing title, missing all
        let no_author: Mapping = serde_yaml::from_str("title: Lecture Notes\ndate: 2024\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &no_author, "notes2024"), "2024 - Lecture Notes.pdf");
        let title_only: Mapping = serde_yaml::from_str("title: Lecture Notes\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &title_only, "notes"), "Lecture Notes.pdf");
        let no_title: Mapping = serde_yaml::from_str("author:\n  - Dirac, P. A. M.\ndate: 1930\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &no_title, "dirac1930"), "Dirac - 1930.pdf");
        let author_only: Mapping = serde_yaml::from_str("author:\n  - Dirac, P. A. M.\n").unwrap();
        assert_eq!(format_pdf_filename(tpl, &author_only, "dirac"), "Dirac.pdf");
        let empty = Mapping::new();
        assert!(!has_filename_metadata(&empty));
        assert_eq!(format_pdf_filename(tpl, &empty, "fallback2025"), "fallback2025.pdf");

        // Fallback fields (`authors`, `editor`, `published`, `year`) and 100-char title truncation
        let ed: Mapping = serde_yaml::from_str("title: Collected Essays\neditor:\n  - Weyl, Hermann\npublished: 1968\n").unwrap();
        assert!(has_filename_metadata(&ed));
        assert_eq!(format_pdf_filename(tpl, &ed, "weyl1968"), "Weyl - 1968 - Collected Essays.pdf");
        let long_title: Mapping = serde_yaml::from_str(
            "title: A Very Long Scientific Paper Title That Continues Well Past Ninety Characters And Exceeds One Hundred Characters Total\nauthors:\n  - Example, Ada\nyear: 2025\n",
        ).unwrap();
        let rendered_long = format_pdf_filename(tpl, &long_title, "example2025");
        assert!(rendered_long.starts_with("Example - 2025 - A Very Long Scientific Paper Title"), "{rendered_long}");
        let title_part = rendered_long.strip_prefix("Example - 2025 - ").unwrap().strip_suffix(".pdf").unwrap();
        assert!(title_part.chars().count() <= 100 && title_part.chars().count() > 80, "{title_part}");
    }
}
