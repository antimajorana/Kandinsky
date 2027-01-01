//! Preserve the files that local links name when vault paths move. The same plan drives preview and rewrites.
//! Link targets keep their spelling where it still resolves to the same file, and their anchors and aliases throughout.
use crate::config::Config;
use crate::error::{Error, Result};
use crate::links::{self, Names};
use crate::vault_write;
use crate::workspace::Workspace;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt::Write;
use std::path::Path;

struct Plan {
    old: std::sync::Arc<Names>,
    new: Names,
    moved: HashMap<String, String>,
    sources: Vec<String>,
    preview: MovePreview,
}

/// Links rewritten by a move, with the paths of the affected notes after the move.
#[derive(Debug, Default, PartialEq)]
pub struct Relinked {
    pub links: usize,
    pub notes: Vec<String>,
}

/// A move's prospective link rewrites, with note paths after the move.
#[derive(Debug, Default, PartialEq, serde::Serialize)]
pub struct MovePreview {
    pub links: usize,
    pub notes: Vec<String>,
    pub samples: Vec<MoveSample>,
}

/// A link target as written before and after the move, without its surrounding markup.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct MoveSample {
    pub note: String,
    pub from: String,
    pub to: String,
}

// Two moves in one vault must each plan against the names left by the previous move.
static MOVES: crate::key_lock::KeyLocks = crate::key_lock::KeyLocks::new();
const PREVIEW_SAMPLES: usize = 8;

/// Read what links a move would rewrite, leaving the files and notes in place.
pub fn preview_move(ws: &Workspace, from: &str, to: &str) -> Result<MovePreview> {
    let vault = MOVES.get(ws.root());
    let _held = vault.lock().unwrap_or_else(|e| e.into_inner());
    Ok(prepare(ws, from, to)?.preview)
}

/// Move and preserve local link targets. The window and an agent's `kandinsky mcp` both come here.
pub fn move_with_links(ws: &Workspace, from: &str, to: &str) -> Result<Relinked> {
    move_with_undo(ws, from, to, false, None).map(|(changes, _)| changes)
}

/// A single-note Undo is another link-aware move. Bind it to the exact notes
/// changed by this move, including the moved note if its own links changed.
pub(crate) fn move_with_undo(
    ws: &Workspace, from: &str, to: &str, capture: bool, expected: Option<&str>,
) -> Result<(Relinked, Option<String>)> {
    let vault = MOVES.get(ws.root());
    let _held = vault.lock().unwrap_or_else(|e| e.into_inner());
    let plan = prepare(ws, from, to)?;
    let checked = if let Some(tag) = expected {
        // The inverse preview names files *after* the planned move. Read them
        // at their current paths. Refuse newly affected notes as well as edits.
        let notes: Vec<_> = plan.preview.notes.iter().map(|p| if p == to { from } else { p.as_str() }).collect();
        vault_write::locked(&ws.resolve(from)?, || {
            let (_, revisions) = move_tag(ws, from, to, plan.preview.links, notes)
                .filter(|(actual, _)| actual == tag).ok_or(Error::Conflict { current: None })?;
            crate::files::move_path(ws, from, to)?;
            Ok(Some(revisions))
        })?
    } else {
        crate::files::move_path(ws, from, to)?;
        None
    };
    let changes = apply(ws, &plan, checked.as_ref());
    let tag = if capture && changes.links == plan.preview.links && changes.notes == plan.preview.notes {
        move_tag(ws, to, from, changes.links, changes.notes.iter().map(String::as_str).collect()).map(|(tag, _)| tag)
    } else { None };
    Ok((changes, tag))
}

type Revisions = HashMap<String, [u8; 32]>;

fn revision(meta: &std::fs::Metadata, bytes: &[u8]) -> Option<[u8; 32]> {
    if !meta.is_file() || bytes.len() as u64 != meta.len() { return None; }
    let mut hash = Sha256::new();
    hash.update(crate::platform::proc::file_id(meta).to_le_bytes());
    hash.update(meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos().to_le_bytes());
    hash.update(bytes);
    Some(hash.finalize().into())
}

/// Keep undo work bounded and never turn a completed move into a reported failure.
/// A folder, drawing companion or unreadable revision gets no instant Undo.
fn move_tag<'a>(ws: &Workspace, current: &'a str, original: &str, links: usize, mut notes: Vec<&'a str>) -> Option<(String, Revisions)> {
    use std::io::Read;
    if ![current, original].iter().all(|p| p.to_ascii_lowercase().ends_with(".md")) { return None; }
    notes.push(current);
    notes.sort_unstable();
    notes.dedup();
    let mut hash = Sha256::new();
    hash.update(serde_json::to_vec(&(ws.root(), current, original, links, &notes)).ok()?);
    let mut remaining = 10 * 1024 * 1024_u64;
    let mut revisions = Revisions::new();
    for path in notes {
        let abs = ws.resolve(path).ok()?;
        let meta = abs.symlink_metadata().ok()?;
        if !meta.is_file() || meta.len() > remaining { return None; }
        remaining -= meta.len();
        let mut bytes = Vec::new();
        std::fs::File::open(&abs).ok()?.take(meta.len() + 1).read_to_end(&mut bytes).ok()?;
        let digest = revision(&meta, &bytes)?;
        hash.update(digest);
        revisions.insert(path.to_owned(), digest);
    }
    Some((format!("\"move-{:x}\"", hash.finalize()), revisions))
}

fn prepare(ws: &Workspace, from: &str, to: &str) -> Result<Plan> {
    let (a, b) = crate::files::move_paths(ws, from, to)?;
    let from = crate::paths::rel_path(ws.root(), &a).ok_or_else(|| Error::BadPath(from.into()))?;
    let to = crate::paths::rel_path(ws.root(), &b).ok_or_else(|| Error::BadPath(to.into()))?;
    plan(ws.root(), &ws.config()?, &from, &to)
}

fn plan(root: &Path, cfg: &Config, from: &str, to: &str) -> Result<Plan> {
    let snap = links::snapshot(root, cfg);
    let moved: HashMap<String, String> = snap
        .files()
        .iter()
        .filter_map(|f| {
            let rest = f.strip_prefix(from).filter(|r| r.is_empty() || r.starts_with('/'))?;
            Some((f.clone(), format!("{to}{rest}")))
        })
        .collect();
    let new = Names::new(snap.files().iter().map(|path| moved.get(path).unwrap_or(path).clone()).collect());
    let mut plan = Plan { old: snap.names.clone(), new, moved, sources: Vec::new(), preview: MovePreview::default() };
    if plan.moved.is_empty() {
        return Ok(plan);
    }
    let mut notes: Vec<_> = snap.parsed.keys().collect();
    notes.sort_unstable_by(|a, b| plan.destination(a).cmp(plan.destination(b)));
    let mut preview = MovePreview::default();
    for src_old in notes {
        let src_new = plan.destination(src_old);
        let count_before = preview.links;
        for (written, wiki, was) in snap.written_targets(src_old) {
            let Some(next) = plan.replacement(written, wiki, was, src_new) else { continue };
            let next = next?;
            preview.links += 1;
            if preview.samples.len() < PREVIEW_SAMPLES {
                preview.samples.push(MoveSample { note: src_new.to_string(), from: written.to_string(), to: next });
            }
        }
        if preview.links > count_before {
            preview.notes.push(src_new.to_string());
        }
        if preview.links > count_before || src_old.as_str() != src_new {
            plan.sources.push(src_old.clone());
        }
    }
    plan.preview = preview;
    Ok(plan)
}

/// Read the planned notes again so that edits since planning are kept.
fn apply(ws: &Workspace, plan: &Plan, checked: Option<&Revisions>) -> Relinked {
    let mut out = Relinked::default();
    for src_old in &plan.sources {
        let src_new = plan.destination(src_old);
        let Ok(abs) = ws.resolve(src_new) else { continue };
        let mut n = 0;
        let done = vault_write::modify(&abs, |text| {
            // A linked note may have been saved after undo preflight. Compare
            // it again under its own edit lock before touching any links.
            if let Some(checked) = checked {
                let current = revision(&abs.symlink_metadata()?, text.as_bytes()).ok_or(Error::Conflict { current: None })?;
                if checked.get(src_old) != Some(&current) { return Err(Error::Conflict { current: None }); }
            }
            let (next, changed) = rewrite(text, src_old, src_new, plan)?;
            n = changed;
            Ok(next)
        });
        match done {
            Ok(()) if n > 0 => {
                out.links += n;
                out.notes.push(src_new.to_string());
            }
            Ok(()) => {}
            Err(e) => eprintln!("kandinsky: the links of {src_new} were not rewritten after the move: {e}"),
        }
    }
    out
}

impl Plan {
    fn destination<'a>(&'a self, path: &'a str) -> &'a str {
        self.moved.get(path).map_or(path, String::as_str)
    }

    fn replacement(&self, written: &str, wiki: bool, was: &str, src_new: &str) -> Option<Result<String>> {
        let target = self.destination(was);
        if self.new.resolve_target(written, wiki, src_new).as_deref() == Some(target) {
            return None;
        }
        let next = if wiki { wiki_target(written, target, src_new, &self.new) } else { markdown_target(written, target, src_new) };
        Some(if self.new.resolve_target(&next, wiki, src_new).as_deref() == Some(target) {
            Ok(next)
        } else {
            Err(Error::BadRequest(format!("moving would break the link {written:?} in {src_new:?} to {target:?}")))
        })
    }
}

/// One note's text with the links that would change targets rewritten → (text, links changed).
fn rewrite(text: &str, src_old: &str, src_new: &str, plan: &Plan) -> Result<(String, usize)> {
    let mut edits = Vec::new();
    links::link_lines(text, |_, offset, line, _| {
        for sp in links::link_spans(line) {
            let written = &line[sp.start..sp.end];
            let Some(was) = plan.old.resolve_target(written, sp.wiki, src_old) else { continue };
            if let Some(next) = plan.replacement(written, sp.wiki, &was, src_new) {
                edits.push((offset + sp.start, offset + sp.end, next));
            }
        }
    });
    let n = edits.len();
    let mut out = text.to_string();
    for (a, b, t) in edits.into_iter().rev() {
        out.replace_range(a..b, &t?);
    }
    Ok((out, n))
}

/// `(base, "#anchor")` of a written target.
fn split_anchor(written: &str) -> (&str, &str) {
    written.find('#').map_or((written, ""), |i| written.split_at(i))
}

/// Prefer the name and extension style already used, then a path that resolves to the intended file.
fn wiki_target(written: &str, target: &str, src: &str, new: &Names) -> String {
    let (base, anchor) = split_anchor(written);
    let with_md = base.to_ascii_lowercase().ends_with(".md");
    let full = link_path(target, true);
    let shown = if !with_md && full.to_ascii_lowercase().ends_with(".md") { &full[..full.len() - 3] } else { &full };
    let name = shown.rsplit('/').next().unwrap_or(shown);
    // a bare name only when it can mean nothing else: the one file of that name, or the one beside the note (Obsidian's
    // first choice) — a tie between folders is decided by nothing a reader sees
    let file = target.rsplit('/').next().unwrap_or(target);
    let unique = new.sharing(file) == 1 || links::dir_of(target) == links::dir_of(src);
    let resolves = |path| new.resolve_target(path, true, src).as_deref() == Some(target);
    let path = if !base.contains('/') && unique && resolves(name) {
        name
    } else if resolves(shown) {
        shown
    } else {
        &full
    };
    format!("{path}{anchor}")
}

/// A markdown link's target for `target`: relative to `src`'s folder.
fn markdown_target(written: &str, target: &str, src: &str) -> String {
    let (_, anchor) = split_anchor(written);
    let rel = relative(links::dir_of(src), target);
    format!("{}{anchor}", link_path(&rel, false))
}

fn link_path(path: &str, wiki: bool) -> String {
    let mut out = String::new();
    for c in path.chars() {
        let escape = c.is_control()
            || matches!(c, '%' | '\\' | '\'' | '"')
            || if wiki { matches!(c, '[' | ']' | '|') } else { c.is_whitespace() || matches!(c, '(' | ')' | '<' | '>') };
        if escape {
            for byte in c.encode_utf8(&mut [0; 4]).bytes() {
                let _ = write!(out, "%{byte:02X}");
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// `to` (from the vault's top) as seen from the folder `from_dir`: `a/b` → `a/c/x.md` = `c/x.md`, → `d.md` = `../../d.md`.
fn relative(from_dir: &str, to: &str) -> String {
    let from: Vec<&str> = from_dir.split('/').filter(|s| !s.is_empty()).collect();
    let to_parts: Vec<&str> = to.split('/').collect();
    let common = from.iter().zip(&to_parts).take_while(|(a, b)| a == b).count();
    let mut out: Vec<&str> = vec![".."; from.len() - common];
    out.extend(&to_parts[common..]);
    out.join("/")
}

/// Rewrites `[[from_key]]` (and `[[.../from_key]]`) wikilinks plus `\cite*{...from_key...}` citations across `.md` and
/// `.tex` files when two duplicate references are merged into `to_key`.
pub fn relink_citekey(ws: &Workspace, from_key: &str, to_key: &str) -> Result<Relinked> {
    let (from_key, to_key) = (from_key.trim(), to_key.trim());
    if from_key.is_empty() || to_key.is_empty() || from_key == to_key {
        return Ok(Relinked::default());
    }
    let cfg = ws.config()?;
    let cite_re = regex::Regex::new(r"\\(cite[a-zA-Z]*\*?|parencite\*?|textcite\*?|autocite\*?|footcite\*?)\{([^}]*)\}")
        .expect("valid cite regex");
    let mut out = Relinked::default();
    for (abs, rel) in crate::walk::files(ws.root(), &cfg) {
        if !(rel.ends_with(".md") || rel.ends_with(".tex")) || cfg.is_agent_file(&rel) {
            continue;
        }
        let mut count = 0usize;
        let done = vault_write::modify(&abs, |text| {
            let (t1, c1) = if rel.ends_with(".md") { rewrite_wiki_citekey(text, from_key, to_key) } else { (text.to_string(), 0) };
            let (t2, c2) = rewrite_tex_cite(&t1, &cite_re, from_key, to_key);
            count = c1 + c2;
            Ok(t2)
        });
        if done.is_ok() && count > 0 {
            out.links += count;
            out.notes.push(rel);
        }
    }
    out.notes.sort();
    Ok(out)
}

fn rewrite_wiki_citekey(text: &str, from_key: &str, to_key: &str) -> (String, usize) {
    let mut edits: Vec<(usize, usize, String)> = Vec::new();
    links::link_lines(text, |_, offset, line, _| {
        for sp in links::link_spans(line).into_iter().filter(|s| s.wiki) {
            let written = &line[sp.start..sp.end];
            let (base, anchor) = split_anchor(written);
            let bare = base.strip_suffix(".md").unwrap_or(base);
            let next_base = if bare == from_key {
                if base.ends_with(".md") { format!("{to_key}.md") } else { to_key.to_string() }
            } else if let Some(prefix) = bare.strip_suffix(&format!("/{from_key}/{from_key}")) {
                if base.ends_with(".md") { format!("{prefix}/{to_key}/{to_key}.md") } else { format!("{prefix}/{to_key}/{to_key}") }
            } else {
                continue;
            };
            let next = format!("{next_base}{anchor}");
            if next != written {
                edits.push((offset + sp.start, offset + sp.end, next));
            }
        }
    });
    let n = edits.len();
    let mut out = text.to_string();
    for (a, b, rep) in edits.into_iter().rev() {
        out.replace_range(a..b, &rep);
    }
    (out, n)
}

fn rewrite_tex_cite(text: &str, cite_re: &regex::Regex, from_key: &str, to_key: &str) -> (String, usize) {
    let mut count = 0usize;
    let out = cite_re.replace_all(text, |caps: &regex::Captures| {
        let cmd = &caps[1];
        let inner = &caps[2];
        let mut changed = false;
        let parts: Vec<String> = inner
            .split(',')
            .map(|part| {
                let trimmed = part.trim();
                if trimmed == from_key {
                    changed = true;
                    count += 1;
                    part.replacen(from_key, to_key, 1)
                } else {
                    part.to_string()
                }
            })
            .collect();
        if changed { format!("\\{cmd}{{{}}}", parts.join(",")) } else { caps[0].to_string() }
    });
    (out.into_owned(), count)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        for (p, t) in files {
            let abs = dir.path().join(p);
            std::fs::create_dir_all(abs.parent().unwrap()).unwrap();
            std::fs::write(abs, t).unwrap();
        }
        let ws = Workspace::open(dir.path()).unwrap();
        (dir, ws)
    }

    fn mv(ws: &Workspace, from: &str, to: &str) -> Relinked {
        move_with_links(ws, from, to).unwrap()
    }

    fn read(ws: &Workspace, p: &str) -> String {
        std::fs::read_to_string(ws.resolve(p).unwrap()).unwrap()
    }

    #[test]
    fn undo_verifies_the_moved_note_and_every_rewritten_link() {
        let (_d, ws) = vault(&[("a.md", "body"), ("other.md", "see [[a]]")]);
        let (_, receipt) = move_with_undo(&ws, "a.md", "b.md", true, None).unwrap();
        let tag = receipt.expect("small Markdown move");
        assert_eq!(read(&ws, "other.md"), "see [[b]]");
        move_with_undo(&ws, "b.md", "a.md", false, Some(&tag)).unwrap();
        assert_eq!(read(&ws, "a.md"), "body");
        assert_eq!(read(&ws, "other.md"), "see [[a]]");

        for (path, new_text) in [
            ("a.md", "replacement at original path"),
            ("b.md", "new body"),
            ("other.md", "edited since the rename, still [[b]]"),
            ("new.md", "a new [[b]] link"),
        ] {
            let (dir, ws) = vault(&[("a.md", "body"), ("other.md", "see [[a]]")]);
            let (_, receipt) = move_with_undo(&ws, "a.md", "b.md", true, None).unwrap();
            let tag = receipt.unwrap();
            std::fs::write(dir.path().join(path), new_text).unwrap();
            let result = move_with_undo(&ws, "b.md", "a.md", false, Some(&tag));
            assert!(matches!(result, Err(Error::Conflict { .. })), "{path}: {result:?}");
            assert_eq!(read(&ws, path), new_text);
            assert!(dir.path().join("b.md").is_file());
        }
    }

    #[test]
    fn late_edit_after_undo_preflight_is_skipped_during_relink() {
        let (dir, ws) = vault(&[("b.md", "body"), ("other.md", "see [[b]]")]);
        let plan = prepare(&ws, "b.md", "a.md").unwrap();
        let (_, revisions) = move_tag(&ws, "b.md", "a.md", 1, vec!["other.md"]).unwrap();
        crate::files::move_path(&ws, "b.md", "a.md").unwrap();
        std::fs::write(dir.path().join("other.md"), "edited [[b]]").unwrap();
        let changes = apply(&ws, &plan, Some(&revisions));
        assert_eq!(changes.links, 0);
        assert_eq!(read(&ws, "other.md"), "edited [[b]]");
    }

    #[test]
    fn a_renamed_note_keeps_its_links_by_name_anchor_and_alias() {
        let (_d, ws) = vault(&[
            ("notes/Hubbard.md", "# Hubbard\n"),
            ("notes/a.md", "see [[Hubbard]], [[Hubbard#Phases|the phases]] and ![[Hubbard]]\n```\n[[Hubbard]] in code\n```\n`[[Hubbard]]`\n"),
            ("b.md", "---\nup: \"[[Hubbard]]\"\n---\n[md](notes/Hubbard.md#Phases)\n"),
        ]);
        let r = mv(&ws, "notes/Hubbard.md", "notes/Hubbard model.md");
        assert_eq!(read(&ws, "notes/a.md"), "see [[Hubbard model]], [[Hubbard model#Phases|the phases]] and ![[Hubbard model]]\n```\n[[Hubbard]] in code\n```\n`[[Hubbard]]`\n");
        assert_eq!(read(&ws, "b.md"), "---\nup: \"[[Hubbard model]]\"\n---\n[md](notes/Hubbard%20model.md#Phases)\n");
        assert_eq!(r, Relinked { links: 5, notes: vec!["b.md".into(), "notes/a.md".into()] });
    }

    #[test]
    fn a_moved_folder_takes_path_links_and_its_notes_relative_links_along() {
        let (_d, ws) = vault(&[
            ("old/x.excalidraw", "{}"),
            ("old/note.md", "[up](../top.md) and [[x.excalidraw]]\n"),
            ("top.md", "[[old/x.excalidraw]] and [[note]] and [n](old/note.md)\n"),
        ]);
        let r = mv(&ws, "old", "new/place");
        assert_eq!(read(&ws, "top.md"), "[[new/place/x.excalidraw]] and [[note]] and [n](new/place/note.md)\n");
        assert_eq!(read(&ws, "new/place/note.md"), "[up](../../top.md) and [[x.excalidraw]]\n");
        assert_eq!(r.links, 3);
    }

    #[test]
    fn a_name_that_becomes_ambiguous_gets_its_path() {
        let (_d, ws) = vault(&[("a/Plan.md", ""), ("b/Plan 2.md", ""), ("c.md", "[[Plan 2]]\n")]);
        mv(&ws, "b/Plan 2.md", "b/Plan.md");
        assert_eq!(read(&ws, "c.md"), "[[b/Plan]]\n");
    }

    #[test]
    fn preview_and_move_keep_a_moving_notes_original_figure() {
        let original = "![[dispersion.svg#peak|the figure]]\n![curve](dispersion.svg#peak)\n![[Run 07/dispersion.svg]]\n";
        let (_d, ws) = vault(&[
            ("Run 07/Wave speed.md", original),
            ("Run 07/dispersion.svg", "first"),
            ("Run 08/dispersion.svg", "second"),
            ("overview.md", "[[Run 07/Wave speed#Summary]]\n"),
        ]);
        let (from, to) = ("Run 07/Wave speed.md", "Run 08/Wave speed.md");
        let preview = preview_move(&ws, from, to).unwrap();
        assert_eq!(preview.links, 3);
        assert_eq!(preview.notes, [to, "overview.md"]);
        let changes: Vec<_> = preview.samples.iter().map(|s| (s.note.as_str(), s.from.as_str(), s.to.as_str())).collect();
        assert_eq!(
            changes,
            [
                (to, "dispersion.svg#peak", "Run 07/dispersion.svg#peak"),
                (to, "dispersion.svg#peak", "../Run%2007/dispersion.svg#peak"),
                ("overview.md", "Run 07/Wave speed#Summary", "Run 08/Wave speed#Summary"),
            ]
        );
        assert_eq!(read(&ws, from), original);
        assert!(!ws.resolve(to).unwrap().exists());
        let result = mv(&ws, from, to);
        assert_eq!(result, Relinked { links: preview.links, notes: preview.notes });
        assert_eq!(
            read(&ws, to),
            "![[Run 07/dispersion.svg#peak|the figure]]\n![curve](../Run%2007/dispersion.svg#peak)\n![[Run 07/dispersion.svg]]\n"
        );
        assert_eq!(read(&ws, "overview.md"), "[[Run 08/Wave speed#Summary]]\n");
    }

    #[test]
    fn incoming_files_cannot_hijack_stationary_links() {
        let (_d, ws) = vault(&[
            ("Archive/chart.svg", "archived"),
            ("Imports/figure.svg", "new"),
            ("Imports/data.csv", "new"),
            ("data.csv", "original"),
            ("Notes/index.md", "![[chart.svg|original figure]] and [original data](data.csv)\n"),
        ]);
        assert_eq!(mv(&ws, "Imports/figure.svg", "Notes/chart.svg").links, 1);
        assert_eq!(mv(&ws, "Imports/data.csv", "Notes/data.csv").links, 1);
        assert_eq!(read(&ws, "Notes/index.md"), "![[Archive/chart.svg|original figure]] and [original data](../data.csv)\n");
    }

    #[test]
    fn a_moved_file_updates_its_companions_explicit_links() {
        let (_d, ws) = vault(&[
            ("data/file.csv", "x\n1\n"),
            ("data/file.md", "---\nfile: \"[[data/file.csv]]\"\n---\n![[data/file.csv]]\n"),
        ]);
        let (from, to) = ("./data//file.csv", "./archive//file.csv");
        let preview = preview_move(&ws, from, to).unwrap();
        assert_eq!(preview.links, 2);
        assert_eq!(preview.notes, ["data/file.md"]);
        assert!(!ws.resolve("archive").unwrap().exists());
        assert_eq!(mv(&ws, from, to).links, 2);
        assert_eq!(read(&ws, "data/file.md"), "---\nfile: \"[[archive/file.csv]]\"\n---\n![[archive/file.csv]]\n");
    }

    #[test]
    fn preview_and_move_reject_an_occupied_destination() {
        let (_d, ws) = vault(&[("a.md", "[[b]]\n"), ("b.md", "original")]);
        assert!(matches!(preview_move(&ws, "a.md", "b.md"), Err(Error::Conflict { .. })));
        assert!(matches!(move_with_links(&ws, "a.md", "b.md"), Err(Error::Conflict { .. })));
        assert_eq!(read(&ws, "a.md"), "[[b]]\n");
        assert_eq!(read(&ws, "b.md"), "original");
    }

    #[test]
    fn preview_and_move_reject_a_rename_that_would_break_a_link() {
        let (_d, ws) = vault(&[("chart.svg", "original"), ("index.md", "![[chart.svg]]\n")]);
        let to = "chart#1.svg";
        assert!(matches!(preview_move(&ws, "chart.svg", to), Err(Error::BadRequest(_))));
        assert!(matches!(move_with_links(&ws, "chart.svg", to), Err(Error::BadRequest(_))));
        assert_eq!(read(&ws, "chart.svg"), "original");
        assert_eq!(read(&ws, "index.md"), "![[chart.svg]]\n");
        assert!(!ws.resolve(to).unwrap().exists());
    }

    #[test]
    fn rewritten_links_keep_ambiguous_extensions_and_encode_filename_punctuation() {
        let (_d, ws) = vault(&[
            ("assets/a.md", "note"),
            ("assets/A (100%).svg", "image"),
            ("index.md", "[[assets/a#Point]]\n[reference](assets/a.md \"title\")\n"),
        ]);
        let target = "assets/A (100%).svg.md";
        let result = mv(&ws, "assets/a.md", target);
        assert_eq!(result.links, 2);
        assert_eq!(
            read(&ws, "index.md"),
            "[[assets/A (100%25).svg.md#Point]]\n[reference](assets/A%20%28100%25%29.svg.md \"title\")\n"
        );
    }

    #[test]
    fn unrelated_notes_are_not_written() {
        let (_d, ws) = vault(&[("x.md", ""), ("y.md", "[[z]]\n")]);
        let r = mv(&ws, "x.md", "w.md");
        assert_eq!(r, Relinked::default());
    }
}
