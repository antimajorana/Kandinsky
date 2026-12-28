//! A mixed Base presents an asset as a row. Its optional Markdown note owns the editable properties.
//! Browsing never creates notes, claims a same-stem research note or reads a dataset as text.
use crate::{
    api::{FrontmatterEdit, Mtime},
    config::Config,
    files, frontmatter, links, vault_write, Error, Result, Workspace,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Source {
    folder: String,
    #[serde(default)]
    recursive: bool,
    #[serde(default)]
    pub project: Option<String>,
    #[serde(default)]
    search: String,
}

fn md(path: &str) -> bool {
    path.to_ascii_lowercase().ends_with(".md")
}

fn visible(path: &str, cfg: &Config) -> bool {
    !path.split('/').any(|p| p.starts_with('.'))
        && !cfg.index_excluded(path)
        && !path.to_ascii_lowercase().ends_with(".base")
}

fn field_has(v: &serde_yaml::Value, project: &str) -> bool {
    v.as_str() == Some(project) || v.as_sequence().is_some_and(|s| s.iter().any(|v| v.as_str() == Some(project)))
}

/// Only an explicit claim can make one document another file's metadata. A note that merely embeds a
/// figure is a consumer. Several notes claiming one file require manual disambiguation before editing.
#[derive(Default)]
struct Owners {
    by_file: HashMap<String, String>,
    by_note: HashMap<String, String>,
    disputed: HashSet<String>,
}

impl Owners {
    fn new(v: &links::Vault) -> Self {
        let mut owners = Self::default();
        let mut pdfs = HashMap::<_, Vec<_>>::new();
        for f in v.files() {
            if let Some((folder, name)) = f.rsplit_once('/') {
                if name.to_ascii_lowercase().ends_with(".pdf") {
                    pdfs.entry(folder).or_default().push(f);
                }
            }
        }
        for (note, parsed, _) in &v.notes {
            let p = &parsed.props;
            let mut candidates = p.wikilink_targets("file");
            if candidates.is_empty()
                && (p.get("shown").and_then(|v| v.as_bool()) == Some(false) || p.contains_key("citekey"))
            {
                for k in ["pdf", "book", "drawing"] {
                    candidates.extend(p.wikilink_targets(k));
                }
            }
            if candidates.is_empty() && p.contains_key("citekey") {
                if let Some((dir, name)) = note.rsplit_once('/') {
                    if dir.rsplit('/').next() == name.strip_suffix(".md") {
                        candidates.extend(pdfs.get(dir).into_iter().flatten().map(|p| p.to_string()));
                    }
                }
            }
            let [target] = candidates.as_slice() else { continue };
            let Some(asset) = v.resolve(target, note).filter(|s| !md(s)) else { continue };
            if owners.by_file.insert(asset.clone(), note.clone()).is_some() {
                owners.disputed.insert(asset.clone());
            }
            owners.by_note.insert(note.clone(), asset);
        }
        owners.by_note.retain(|_, f| !owners.disputed.contains(f));
        owners.by_file.retain(|f, _| !owners.disputed.contains(f));
        owners
    }
    fn links(&self, path: &str, values: impl Iterator<Item = String>) -> Vec<String> {
        let mut paths: Vec<_> =
            values.map(|p| self.by_note.get(&p).cloned().unwrap_or(p)).filter(|p| p != path).collect();
        paths.sort();
        paths.dedup();
        paths
    }
}

impl Source {
    pub fn title(&self) -> String {
        self.project
            .clone()
            .unwrap_or_else(|| if self.folder.is_empty() { "Vault".into() } else { self.folder.clone() })
    }
    pub fn new_folder(&self) -> String {
        self.folder.trim_matches('/').to_string()
    }
    pub fn include_files(&self, root: &Path, cfg: &Config, v: &mut links::Vault) -> HashSet<String> {
        let owners = Owners::new(v);
        let notes: HashMap<_, _> = v.notes.iter().map(|(p, d, o)| (p.as_str(), (d, o))).collect();
        let folder = self.new_folder();
        let prefix = if folder.is_empty() { String::new() } else { format!("{folder}/") };
        let search = self.search.to_lowercase();
        let mut members = HashSet::new();
        let mut assets = Vec::new();
        for path in v.files() {
            let Some(rest) = path.strip_prefix(&prefix) else { continue };
            if (!self.recursive && rest.contains('/'))
                || !visible(path, cfg)
                || owners.by_note.contains_key(path)
                || (!search.is_empty() && !rest.to_lowercase().contains(&search))
            {
                continue;
            }
            let owner = owners.by_file.get(path).unwrap_or(path);
            let record = notes.get(owner.as_str());
            if let Some(project) = &self.project {
                if path != &format!("research/notebooks/{project}.md")
                    && !path.starts_with(&format!("research/journal/{project}/"))
                    && !record.is_some_and(|(d, _)| {
                        ["project", "projects"].iter().any(|k| d.props.get(k).is_some_and(|v| field_has(v, project)))
                    })
                {
                    continue;
                }
            }
            if md(path) {
                if record.is_some_and(|(d, _)| d.props.get("shown").and_then(|p| p.as_bool()) != Some(false)) {
                    members.insert(path.clone());
                }
                continue;
            }
            if (path.ends_with(".ink.json") || path.ends_with(".excalidraw"))
                && crate::companion::thing_of(root, path).is_some()
            {
                continue;
            }
            let Ok(meta) = root.join(path).metadata() else { continue };
            let mut data = links::Parsed::default();
            let mut out = Vec::new();
            if let Some((d, links)) = record {
                data.props = d.props.clone();
                data.tags = d.tags.clone();
                out = owners.links(path, links.iter().cloned());
            }
            data.size = meta.len();
            data.mtime = meta.modified().ok();
            data.ctime = meta.created().ok();
            let incoming =
                owners.links(path, [path, owner].into_iter().filter_map(|p| v.incoming.get(p)).flatten().cloned());
            assets.push((path.clone(), Arc::new(data), out, incoming));
            members.insert(path.clone());
        }
        for (p, d, o, inc) in assets {
            v.incoming.insert(p.clone(), inc);
            v.notes.push((p, d, o));
        }
        v.notes.sort_by(|a, b| a.0.cmp(&b.0));
        members
    }
}

struct Record {
    note: Option<String>,
    incoming: Vec<String>,
    outgoing: Vec<String>,
}

fn record(ws: &Workspace, path: &str) -> Result<Record> {
    let cfg = ws.config()?;
    let v = links::vault(ws.root(), &cfg);
    if !visible(path, &cfg) || !v.files().iter().any(|f| f == path) || !ws.resolve(path)?.is_file() {
        return Err(Error::NotFound(path.into()));
    }
    let owners = Owners::new(&v);
    if owners.disputed.contains(path) {
        return Err(Error::BadRequest(
            "More than one note claims this file. Resolve the file properties before editing.".into(),
        ));
    }
    let note = if md(path) { Some(path.to_string()) } else { owners.by_file.get(path).cloned() };
    let incoming = owners
        .links(path, std::iter::once(path).chain(note.as_deref()).filter_map(|p| v.incoming.get(p)).flatten().cloned());
    let outgoing = owners.links(
        path,
        v.notes.iter().filter(|(p, _, _)| Some(p) == note.as_ref()).flat_map(|(_, _, o)| o.iter().cloned()),
    );
    Ok(Record { note, incoming, outgoing })
}

pub fn inspect(ws: &Workspace, path: &str) -> Result<Value> {
    let rec = record(ws, path)?;
    let props = match &rec.note {
        Some(p) => links::frontmatter(&files::read_text(ws, p)?.text),
        None => serde_yaml::Mapping::new(),
    };
    let meta = ws.resolve(path)?.metadata()?;
    Ok(json!({"note":rec.note,"properties":props,"incoming":rec.incoming,"outgoing":rec.outgoing,
        "size":meta.len(),"mtime":Mtime::of(&meta)?}))
}

#[derive(Deserialize)]
pub struct Edit {
    path: String,
    note: Option<String>,
    base: Option<String>,
    key: String,
    value: Value,
    expected: Value,
    #[serde(default)]
    remove: bool,
}

impl Edit {
    fn apply(&self, text: &str) -> Result<String> {
        let current = links::frontmatter(text);
        if current.get("locked").and_then(|v| v.as_bool()) == Some(true) {
            return Err(Error::BadRequest("This note is locked".into()));
        }
        let old = serde_json::to_value(current.get(&self.key)).map_err(|e| Error::BadRequest(e.to_string()))?;
        if old != self.expected {
            return Err(Error::Conflict { current: None });
        }
        let edit = if self.remove {
            FrontmatterEdit::Remove { key: self.key.clone() }
        } else {
            FrontmatterEdit::Set { key: self.key.clone(), value: self.value.clone() }
        };
        frontmatter::apply(text, &edit)
    }
}

/// A first edit is one create-only write (including the property), so two simultaneous first edits
/// can never replace an existing same-stem note.
pub fn write(ws: &Workspace, req: &Edit) -> Result<Vec<String>> {
    let key = frontmatter::plain_key(&req.key)?;
    if key != req.key
        || matches!(key, "file" | "shown" | "locked")
        || key.starts_with("file.")
        || key.starts_with("formula.")
    {
        return Err(Error::BadRequest(format!("Cannot edit {key} here")));
    }
    let cfg = ws.config()?;
    if let Some(base) = &req.base {
        let form = super::form::read(&files::read_text(ws, base)?.text)?;
        let value = if req.remove {
            serde_yaml::Value::Null
        } else {
            serde_yaml::to_value(&req.value).map_err(|e| Error::BadRequest(e.to_string()))?
        };
        super::form::validate(&form, key, &value)?;
    }
    if !req.remove {
        if let Some(spec) = crate::property_spec::load(ws.root(), &cfg.editor.properties_spec).properties.get(key) {
            crate::properties_audit::validate_property_json_value(spec, &req.value).map_err(Error::BadRequest)?;
        }
    }
    let rec = record(ws, &req.path)?;
    if rec.note != req.note {
        return Err(Error::Conflict { current: None });
    }
    if let Some(note) = rec.note {
        let abs = ws.resolve(&note)?;
        let (changed, mut paths, before) =
            crate::server::apply_note_property(ws, Some(&cfg), &note, &abs, |s| req.apply(s))?;
        if changed {
            paths.extend(super::automations::on_note_saved(ws, &note, Some(&before), None).touched);
            paths.push(note);
        }
        return Ok(paths);
    }
    if req.remove {
        return Ok(Vec::new());
    }
    let path = &req.path;
    if path.contains(['[', ']', '|', '#', '\n', '\r']) {
        return Err(Error::BadRequest("Rename this file to remove link punctuation before adding properties".into()));
    }
    let note = format!("{path}.md");
    let abs = ws.resolve(&note)?;
    let claim = serde_json::to_string(&format!("[[{path}]]")).unwrap();
    let text = req.apply(&format!("---\nfile: {claim}\nshown: false\n---\n\n![[{path}]]\n"))?;
    if matches!(vault_write::create(&abs, text.as_bytes())?, vault_write::Created::Taken) {
        return Err(Error::BadRequest(format!(
            "{note} already exists. Link the file explicitly with its file property."
        )));
    }
    let mut paths = super::sync_back_relations(ws.root(), &cfg, &note, "", &text).unwrap_or_default();
    paths.extend(super::automations::on_note_written(ws, &note, true));
    paths.push(note);
    Ok(paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn vault(files: &[(&str, &str)]) -> (tempfile::TempDir, Workspace) {
        let d = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let p = d.path().join(path);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        let ws = Workspace::open(d.path()).unwrap();
        (d, ws)
    }

    fn paths(ws: &Workspace, prefix: &str) -> Vec<String> {
        let src = format!("{prefix}\nviews:\n  - type: table\n    order: [file.name, status]\n");
        let mut r = crate::bases::evaluate(ws.root(), &ws.config().unwrap(), &src, None);
        assert!(r.error.is_none(), "{:?}", r.error);
        let mut paths: Vec<_> = r.views.remove(0).rows.into_iter().map(|r| r.path).collect();
        paths.sort();
        paths
    }

    fn edit(path: &str, note: Option<&str>, expected: Value) -> Edit {
        Edit {
            path: path.into(),
            note: note.map(Into::into),
            key: "status".into(),
            value: json!("Reviewed"),
            expected,
            remove: false,
            base: None,
        }
    }

    #[test]
    fn sources_are_live_scoped_and_opt_in() {
        let (d, ws) = vault(&[
            ("Run/a.csv", "x,y"),
            ("Run/b.md", ""),
            ("Run/other/a.csv", "x,z"),
            ("Run/.private", ""),
            ("Run/source.base", ""),
            ("Run2/c.md", ""),
        ]);
        assert_eq!(paths(&ws, ""), ["Run/b.md", "Run2/c.md"]);
        assert_eq!(paths(&ws, "fileSource: { folder: Run }"), ["Run/a.csv", "Run/b.md"]);
        assert_eq!(
            paths(&ws, "fileSource: { folder: Run, recursive: true, search: CSV }"),
            ["Run/a.csv", "Run/other/a.csv"]
        );
        assert!(!d.path().join("Run/a.csv.md").exists());
    }

    #[test]
    fn one_row_first_edit_preserves_the_original_and_survives_moves() {
        let (d, ws) = vault(&[("Run/a.csv", "x,y\n0,1"), ("Run/a.md", "Unrelated"), ("log.md", "See [[Run/a.csv]]")]);
        let first = edit("Run/a.csv", None, Value::Null);
        write(&ws, &first).unwrap();
        assert_eq!(fs::read_to_string(d.path().join("Run/a.md")).unwrap(), "Unrelated");
        assert_eq!(fs::read_to_string(d.path().join("Run/a.csv")).unwrap(), "x,y\n0,1");
        assert_eq!(paths(&ws, "fileSource: { folder: Run }\nfilters: 'status == \"Reviewed\"'"), ["Run/a.csv"]);
        let info = inspect(&ws, "Run/a.csv").unwrap();
        assert_eq!(info["note"], "Run/a.csv.md");
        assert_eq!(info["incoming"], json!(["log.md"]));
        assert!(matches!(write(&ws, &first), Err(Error::Conflict { .. })));
        crate::relink::move_with_links(&ws, "Run/a.csv", "Run/b.csv").unwrap();
        assert_eq!(inspect(&ws, "Run/b.csv").unwrap()["properties"]["status"], "Reviewed");
    }

    #[test]
    fn conflicting_claims_existing_notes_and_stale_edits_are_protected() {
        let (d, ws) = vault(&[
            ("a.csv", "x,y"),
            ("a.csv.md", "Unrelated"),
            ("b.csv", "z"),
            ("p.md", "---\nfile: '[[b.csv]]'\n---\n"),
            ("q.md", "---\nfile: '[[b.csv]]'\n---\n"),
            ("r.md", "---\nstatus: Ready\n---\n"),
        ]);
        for name in ["a.csv", "b.csv"] {
            assert!(write(&ws, &edit(name, None, Value::Null)).is_err());
        }
        assert_eq!(fs::read_to_string(d.path().join("a.csv.md")).unwrap(), "Unrelated");
        assert!(matches!(write(&ws, &edit("r.md", Some("r.md"), Value::Null)), Err(Error::Conflict { .. })));
        write(&ws, &edit("r.md", Some("r.md"), json!("Ready"))).unwrap();
        assert_eq!(inspect(&ws, "r.md").unwrap()["properties"]["status"], "Reviewed");
    }

    #[test]
    fn project_collects_journal_and_explicit_memberships_without_copying() {
        let (_d, ws) = vault(&[
            ("research/journal/Beam/01.md", ""),
            ("research/notebooks/Beam.md", ""),
            ("x.dat", "x"),
            ("about.md", "---\nfile: '[[x.dat]]'\nprojects: [Light, Beam]\n---\n"),
            ("draft.md", "---\nproject: Beam\n---\n"),
            ("other.md", "---\nproject: Beams\n---\n"),
        ]);
        assert_eq!(
            paths(&ws, "fileSource: { folder: '', recursive: true, project: Beam }"),
            ["draft.md", "research/journal/Beam/01.md", "research/notebooks/Beam.md", "x.dat"]
        );
    }
}
