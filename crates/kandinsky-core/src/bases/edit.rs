//! Writing through a base: a new note that belongs to a view ("+ New", Notion), and view edits
//! (hide / show a column, add a board view) written back to the `.base` YAML.
use super::{evaluate, BaseFile, View};
use crate::api::{BaseNewRow, BaseRowCreated, ViewEdit};
use crate::config::Config;
use crate::{Error, Result};
use serde_yaml::{Mapping, Value};
use std::path::Path;

/// What a new note needs to land in a view: the folder from `file.inFolder("x")` /
/// `file.folder == "x"`, properties from `prop == value`, tags from `file.hasTag("t")` — read off
/// the `and` parts of the base's and the view's filters (an `or` / `not` cannot be prefilled).
pub fn prefill(base_src: &str, view: Option<&str>) -> (Option<String>, Vec<(String, Value)>) {
    let base: BaseFile = serde_yaml::from_str(base_src).unwrap_or_default();
    let v = pick(&base.views, view);
    let mut leaves = Vec::new();
    for f in [base.filters.as_ref(), v.and_then(|v| v.filters.as_ref())].into_iter().flatten() {
        and_leaves(f, &mut leaves);
    }
    let (mut folder, mut props, mut tags) = (None, Vec::<(String, Value)>::new(), Vec::new());
    for leaf in leaves {
        let leaf = leaf.trim();
        if let Some(x) = call_arg(leaf, "file.inFolder") {
            folder = Some(x);
        } else if let Some(x) = call_arg(leaf, "file.hasTag") {
            tags.push(Value::String(x));
        } else if let Some((k, val)) = leaf.split_once("==") {
            let k = k.trim().strip_prefix("note.").unwrap_or(k.trim());
            let Some(val) = literal(val.trim()) else { continue };
            if k == "file.folder" {
                folder = val.as_str().map(str::to_string);
            } else if !k.contains(['.', '(', ' ']) && !k.is_empty() {
                props.push((k.to_string(), val));
            }
        }
    }
    if !tags.is_empty() {
        props.push(("tags".into(), Value::Sequence(tags)));
    }
    (folder, props)
}

fn pick<'a>(views: &'a [View], name: Option<&str>) -> Option<&'a View> {
    name.and_then(|n| views.iter().find(|v| v.name.as_deref().unwrap_or(&v.kind) == n)).or(views.first())
}

/// The expression strings of a filter tree that must ALL hold (a list or an `and`).
fn and_leaves<'a>(node: &'a Value, out: &mut Vec<&'a str>) {
    match node {
        Value::String(s) => out.push(s),
        Value::Sequence(seq) => seq.iter().for_each(|i| and_leaves(i, out)),
        Value::Mapping(m) => {
            if let Some(and) = m.get("and") {
                and_leaves(and, out);
            }
        }
        _ => {}
    }
}

/// `name("x")` → x.
fn call_arg(s: &str, name: &str) -> Option<String> {
    let inner = s.strip_prefix(name)?.trim().strip_prefix('(')?.strip_suffix(')')?.trim();
    literal(inner)?.as_str().map(str::to_string)
}

/// A filter's literal: "text" / 'text', a number, true / false.
fn literal(s: &str) -> Option<Value> {
    let quoted = |q: char| s.strip_prefix(q).and_then(|r| r.strip_suffix(q)).filter(|r| !r.contains(q));
    if let Some(t) = quoted('"').or_else(|| quoted('\'')) {
        return Some(Value::String(t.to_string()));
    }
    match s {
        "true" => Some(Value::Bool(true)),
        "false" => Some(Value::Bool(false)),
        // `prio == 1` prefills `prio: 1`, not `1.0`
        _ => s.parse::<i64>().map(Value::from).ok().or_else(|| s.parse::<f64>().ok().map(Value::from)),
    }
}

/// Creates `Untitled.md` (or `Untitled N.md`) where the view's notes live, with the prefilled
/// properties and the view's other property columns as empty keys (the Properties panel shows
/// them, ready to fill). Says whether the note now shows in the view.
pub fn new_row(root: &Path, cfg: &Config, base_rel: &str, base_src: &str, view: Option<&str>) -> Result<BaseRowCreated> {
    new_row_with(root, cfg, base_rel, base_src, view, RowInit::default())
}

pub fn new_row_from_request(root: &Path, cfg: &Config, base_src: &str, req: &BaseNewRow) -> Result<BaseRowCreated> {
    let init = RowInit {
        title: req.title.as_deref().unwrap_or_default(),
        this: req.this.as_deref(),
        template: req.template.as_deref(),
        values: req.values.as_ref(),
        fields: req.fields.as_ref(),
        use_view_template: true,
        ..RowInit::default()
    };
    new_row_with(root, cfg, &req.path, base_src, req.view.as_deref(), init)
}

#[derive(Default)]
pub(super) struct RowInit<'a> {
    pub title: &'a str,
    pub source_link: Option<(&'a str, Value)>,
    pub this: Option<&'a str>,
    template: Option<&'a str>,
    fields: Option<&'a serde_json::Map<String, serde_json::Value>>,
    values: Option<&'a serde_json::Map<String, serde_json::Value>>,
    use_view_template: bool,
}

impl<'a> RowInit<'a> {
    pub(super) fn automation(title: &'a str, source_link: Option<(&'a str, Value)>, source: &'a str) -> Self {
        Self { title, source_link, this: Some(source), ..Self::default() }
    }
}

pub(super) fn new_row_with(
    root: &Path, cfg: &Config, base_rel: &str, base_src: &str, view: Option<&str>, init: RowInit<'_>,
) -> Result<BaseRowCreated> {
    let this = init.this;
    let (folder, mut props) = prefill(base_src, view);
    let base: BaseFile = serde_yaml::from_str(base_src).map_err(|e| Error::BadRequest(format!("base: {e}")))?;
    if let Some(project) = base.file_source.as_ref().and_then(|s| s.project.as_ref()) {
        if !props.iter().any(|(k, _)| k == "project") {
            props.push(("project".into(), Value::String(project.clone())));
        }
    }
    let folder = folder.or_else(|| base.file_source.as_ref().map(|source| source.new_folder()));
    let folder = folder.or_else(|| {
        // no folder in the filters: where most of the view's notes already are, else beside the base
        let r = evaluate(root, cfg, base_src, this);
        let v = view.and_then(|n| r.views.iter().find(|v| v.name == n)).or(r.views.first())?;
        let mut count = std::collections::HashMap::<&str, u32>::new();
        for row in &v.rows {
            *count.entry(row.path.rsplit_once('/').map_or("", |(d, _)| d)).or_default() += 1;
        }
        // a tie goes to the first folder by name, not to the hash order
        count.into_iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(a.0))).map(|(d, _)| d.to_string())
    });
    let folder = folder.unwrap_or_else(|| base_rel.rsplit_once('/').map_or(String::new(), |(d, _)| d.to_string()));
    let selected_view = pick(&base.views, view);
    let mut keys: Vec<(String, Option<Value>)> = props.into_iter().map(|(k, v)| (k, Some(v))).collect();
    let title = init.title.trim();
    let title = crate::notes::file_stem(title.strip_suffix(".md").unwrap_or(title));
    let title = if title.is_empty() { "Untitled" } else { &title };
    let template = init.template
        .or_else(|| selected_view.filter(|_| init.use_view_template).and_then(|v| v.row_template.as_deref()))
        .filter(|t| !t.is_empty());
    let draft = template.map(|t| {
        let values = serde_json::Map::new();
        crate::notes::draft(root, cfg, Some(t), title, None, init.values.unwrap_or(&values), chrono::Local::now().naive_local())
    }).transpose()?;
    if let Some((key, value)) = init.source_link {
        if let Some((_, existing)) = keys.iter_mut().find(|(k, _)| k == key) {
            *existing = Some(value);
        } else {
            keys.push((key.to_string(), Some(value)));
        }
    }
    for id in selected_view.map(|v| v.order.as_slice()).unwrap_or_default() {
        if let Some(k) = super::prop_key(id) {
            if !keys.iter().any(|(x, _)| *x == k) {
                keys.push((k, None));
            }
        }
    }
    // one new row per vault at a time from reading the highest auto-ID to creating the note, so two quick "+ New"
    // never take the same ID (the next one's scan sees the note this one created)
    static NEW_ROW: crate::key_lock::KeyLocks = crate::key_lock::KeyLocks::new();
    let one = NEW_ROW.get(root);
    let turn = one.lock().unwrap_or_else(|e| e.into_inner());
    assign_auto_ids(root, cfg, &mut keys);
    let mut fm = String::new();
    for (k, v) in &keys {
        match v {
            Some(v) => {
                let mut m = Mapping::new();
                m.insert(Value::String(k.clone()), v.clone());
                fm.push_str(&serde_yaml::to_string(&m).map_err(|e| Error::BadRequest(e.to_string()))?);
            }
            None => fm.push_str(&format!("{k}:\n")),
        }
    }
    let text = if fm.is_empty() { String::new() } else { format!("---\n{fm}---\n") };
    let (text, line) = match draft {
        Some(draft) => {
            let (yaml, _) = kandinsky_text::frontmatter::split(&draft.text);
            if let Some(yaml) = yaml {
                serde_yaml::from_str::<Option<Mapping>>(yaml)
                    .map_err(|e| Error::BadRequest(format!("template properties: {e}")))?;
            }
            let merged = kandinsky_text::merge::merge(&text, &draft.text).text;
            let head_lines = |text: &str| {
                let (_, body) = kandinsky_text::frontmatter::split(text);
                text[..text.len() - body.len()].lines().count() as u32
            };
            let line = draft.cursor.map(|line| line.saturating_sub(head_lines(&draft.text)) + head_lines(&merged));
            (merged, line)
        }
        None => (text, None),
    };
    let text = super::form::submit(&base.form, text, init.fields)?;
    // the first free name, taken atomically: two quick "+ New" never write one note; the folder (from the base's
    // filters) stays in the vault
    let folder = folder.trim_matches('/');
    let mut made = None;
    for i in 0..1000 {
        let name = if i == 0 { format!("{title}.md") } else { format!("{title} {i}.md") };
        let rel = if folder.is_empty() { name } else { format!("{folder}/{name}") };
        let abs = crate::paths::safe_join(root, &rel)?;
        let rel = crate::paths::rel_path(root, &abs).ok_or_else(|| Error::BadPath(rel))?;
        if this.is_some() && (cfg.index_excluded(&rel) || crate::state_dir::is_state_rel(&rel)) {
            return Err(Error::BadRequest("the destination view places its rows outside indexed notes".into()));
        }
        if crate::vault_write::create(&abs, text.as_bytes())? == crate::vault_write::Created::New {
            made = Some(rel);
            break;
        }
    }
    let rel = made.ok_or_else(|| Error::BadRequest(format!("too many notes named {title}")))?;
    drop(turn);
    let r = evaluate(root, cfg, base_src, this);
    let v = view.and_then(|n| r.views.iter().find(|v| v.name == n)).or(r.views.first());
    let matches = v.is_some_and(|v| v.rows.iter().any(|row| row.path == rel));
    Ok(BaseRowCreated { path: rel, matches, line })
}

/// Applies a view edit to the `.base` source and returns the new YAML. (Comments in the file are
/// not kept — Obsidian rewrites its bases the same way.)
pub fn edit_view(base_src: &str, view: &str, edit: &ViewEdit) -> Result<String> {
    let mut doc: Value = serde_yaml::from_str(base_src).map_err(|e| Error::BadRequest(format!("base: {e}")))?;
    // base-wide edits: the view only says where the editor was opened
    match edit {
        ViewEdit::BaseFilters { filters } => {
            match filters {
                Some(f) => set(&mut doc, "filters", f.to_yaml()),
                None => unset(&mut doc, "filters"),
            }
            return to_text(&doc);
        }
        ViewEdit::DisplayName { column, name } => {
            display_name(&mut doc, column, name.as_deref().map(str::trim).filter(|n| !n.is_empty()));
            return to_text(&doc);
        }
        ViewEdit::ColumnFormat { column, format, currency, max } => {
            column_format(
                &mut doc,
                column,
                format.as_deref().map(str::trim).filter(|f| !f.is_empty() && !f.eq_ignore_ascii_case("auto")),
                currency.as_deref().map(str::trim).filter(|c| !c.is_empty()),
                max.filter(|m| m.is_finite() && *m > 0.0),
            );
            return to_text(&doc);
        }
        ViewEdit::BackRelation { column, back_relation } => {
            mutate_prop_meta(&mut doc, column, |meta| {
                meta.remove("backRelation");
                match back_relation.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    Some(b) => {
                        meta.insert("back_relation".into(), b.into());
                    }
                    None => {
                        meta.remove("back_relation");
                    }
                }
            });
            return to_text(&doc);
        }
        ViewEdit::Form { fields } => {
            super::form::check_fields(fields)?;
            if fields.is_empty() {
                unset(&mut doc, "form");
            } else {
                set(&mut doc, "form", serde_yaml::to_value(fields).map_err(|e| Error::BadRequest(e.to_string()))?);
            }
            return to_text(&doc);
        }
        ViewEdit::Automations { automations } => {
            if automations.iter().any(|rule| rule.steps().is_empty()) {
                return Err(Error::BadRequest("an automation needs at least one action".into()));
            }
            if automations.is_empty() {
                unset(&mut doc, "automations");
            } else {
                let v = serde_yaml::to_value(automations).map_err(|e| Error::BadRequest(e.to_string()))?;
                set(&mut doc, "automations", v);
            }
            return to_text(&doc);
        }
        ViewEdit::Recurring { recurring } => {
            if recurring.is_empty() {
                unset(&mut doc, "recurring");
            } else {
                let v = serde_yaml::to_value(recurring).map_err(|e| Error::BadRequest(e.to_string()))?;
                set(&mut doc, "recurring", v);
            }
            return to_text(&doc);
        }
        ViewEdit::Formula { name, expr, was } => {
            let name = name.trim();
            if name.is_empty() || !name.chars().all(|c| c.is_alphanumeric() || c == '_') || name.starts_with(|c: char| c.is_ascii_digit()) {
                return Err(Error::BadRequest(format!("a formula's name is letters, digits and _ (\"{name}\")")));
            }
            let mut formulas = doc.get("formulas").and_then(Value::as_mapping).cloned().unwrap_or_default();
            // an empty expression removes the formula, as none does
            match expr.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(f) => {
                    // refused here rather than shown as an empty column: the message says what is wrong
                    super::expr::parse(f).map_err(|e| Error::BadRequest(format!("formula {name}: {e}")))?;
                    let old = was.as_deref().map(str::trim).filter(|w| *w != name);
                    if let Some(old) = old {
                        formulas.remove(old);
                        let (from, to) = (format!("formula.{old}"), format!("formula.{name}"));
                        for v in doc.get_mut("views").and_then(Value::as_sequence_mut).into_iter().flatten() {
                            for c in v.get_mut("order").and_then(Value::as_sequence_mut).into_iter().flatten() {
                                if c.as_str() == Some(from.as_str()) {
                                    *c = Value::String(to.clone());
                                }
                            }
                        }
                    }
                    formulas.insert(name.into(), f.into());
                    set(&mut doc, "formulas", Value::Mapping(formulas));
                }
                None => {
                    formulas.remove(name);
                    if formulas.is_empty() { unset(&mut doc, "formulas") } else { set(&mut doc, "formulas", Value::Mapping(formulas)) }
                    let id = format!("formula.{name}");
                    for v in doc.get_mut("views").and_then(Value::as_sequence_mut).into_iter().flatten() {
                        if let Some(o) = v.get_mut("order").and_then(Value::as_sequence_mut) {
                            o.retain(|c| c.as_str() != Some(id.as_str()));
                        }
                    }
                    return to_text(&doc);
                }
            }
        }
        _ => {}
    }
    let views = doc
        .get_mut("views")
        .and_then(Value::as_sequence_mut)
        .ok_or_else(|| Error::BadRequest("the base has no views".into()))?;
    let i = views
        .iter()
        .position(|v| v.get("name").and_then(Value::as_str) == Some(view))
        .or_else(|| views.iter().position(|v| v.get("name").is_none() && v.get("type").and_then(Value::as_str).unwrap_or("table") == view))
        .or_else(|| (!views.is_empty() && views[0].get("name").is_none()).then_some(0))
        .ok_or_else(|| Error::NotFound(format!("view {view}")))?;
    let order = |v: &Value| -> Vec<Value> {
        v.get("order").and_then(Value::as_sequence).cloned().unwrap_or_else(|| vec![Value::String("file.name".into())])
    };
    let same = |a: &Value, id: &str| {
        let a = a.as_str().unwrap_or("");
        a == id || a.strip_prefix("note.") == Some(id) || id.strip_prefix("note.") == Some(a)
    };
    match edit {
        ViewEdit::RowTemplate { template } => match template.as_deref().filter(|t| !t.is_empty()) {
            Some(t) => set(&mut views[i], "rowTemplate", t.into()),
            None => unset(&mut views[i], "rowTemplate"),
        },
        ViewEdit::Hide { column } => {
            let mut o = order(&views[i]);
            o.retain(|c| !same(c, column));
            set(&mut views[i], "order", Value::Sequence(o));
        }
        ViewEdit::Show { column } => {
            let mut o = order(&views[i]);
            if !o.iter().any(|c| same(c, column)) {
                o.push(Value::String(column.clone()));
            }
            set(&mut views[i], "order", Value::Sequence(o));
        }
        ViewEdit::Board { name, group_by } => {
            if views.iter().any(|v| v.get("name").and_then(Value::as_str) == Some(name)) {
                return Err(Error::Conflict { current: None });
            }
            let mut m = Mapping::new();
            m.insert("type".into(), "board".into());
            m.insert("name".into(), name.as_str().into());
            let mut g = Mapping::new();
            g.insert("property".into(), group_by.as_str().into());
            m.insert("groupBy".into(), Value::Mapping(g));
            m.insert("order".into(), Value::Sequence(order(&views[i])));
            if let Some(f) = views[i].get("filters") {
                m.insert("filters".into(), f.clone());
            }
            views.push(Value::Mapping(m));
        }
        ViewEdit::Filters { filters } => match filters {
            Some(f) => set(&mut views[i], "filters", f.to_yaml()),
            None => unset(&mut views[i], "filters"),
        },
        ViewEdit::Sort { sort } if sort.is_empty() => unset(&mut views[i], "sort"),
        ViewEdit::Sort { sort } => {
            let keys = sort.iter().map(|k| {
                let mut m = Mapping::new();
                m.insert("property".into(), k.property.as_str().into());
                m.insert("direction".into(), (if k.direction == crate::api::SortDir::Desc { "DESC" } else { "ASC" }).into());
                Value::Mapping(m)
            });
            set(&mut views[i], "sort", Value::Sequence(keys.collect()));
        }
        ViewEdit::Order { columns } => set(&mut views[i], "order", Value::Sequence(columns.iter().map(|c| Value::String(c.clone())).collect())),
        ViewEdit::Rename { name } | ViewEdit::Duplicate { name } => {
            let name = name.trim();
            if name.is_empty() {
                return Err(Error::BadRequest("a view needs a name".into()));
            }
            if views.iter().enumerate().any(|(j, v)| v.get("name").and_then(Value::as_str) == Some(name) && (j != i || matches!(edit, ViewEdit::Duplicate { .. }))) {
                return Err(Error::Conflict { current: None });
            }
            if matches!(edit, ViewEdit::Rename { .. }) {
                set(&mut views[i], "name", name.into());
            } else {
                let mut copy = views[i].clone();
                set(&mut copy, "name", name.into());
                views.insert(i + 1, copy);
            }
        }
        ViewEdit::Remove => {
            if views.len() == 1 {
                return Err(Error::BadRequest("a base keeps at least one view".into()));
            }
            views.remove(i);
        }
        ViewEdit::Add { name, kind } => {
            let name = name.trim();
            if name.is_empty() {
                return Err(Error::BadRequest("a view needs a name".into()));
            }
            if views.iter().any(|v| v.get("name").and_then(Value::as_str) == Some(name)) {
                return Err(Error::Conflict { current: None });
            }
            let mut m = Mapping::new();
            m.insert("type".into(), view_kind(kind)?.into());
            m.insert("name".into(), name.into());
            m.insert("order".into(), Value::Sequence(order(&views[i])));
            views.insert(i + 1, Value::Mapping(m));
        }
        ViewEdit::Kind { kind } => set(&mut views[i], "type", view_kind(kind)?.into()),
        ViewEdit::Width { column, width } => {
            let mut sizes = views[i].get("columnSize").and_then(Value::as_mapping).cloned().unwrap_or_default();
            let key = column_key(column);
            sizes.retain(|k, _| k.as_str().is_none_or(|k| column_key(k) != key));
            if let Some(w) = width.filter(|w| w.is_finite() && *w > 0.0) {
                sizes.insert(key.into(), Value::from(w.round() as i64));
            }
            if sizes.is_empty() {
                unset(&mut views[i], "columnSize");
            } else {
                set(&mut views[i], "columnSize", Value::Mapping(sizes));
            }
        }
        ViewEdit::Summary { column, summary } => {
            let mut sums = views[i].get("summaries").and_then(Value::as_mapping).cloned().unwrap_or_default();
            let key = column_key(column);
            sums.retain(|k, _| k.as_str().is_none_or(|k| column_key(k) != key));
            if let Some(s) = summary {
                sums.insert(key.into(), serde_yaml::to_value(s).map_err(|e| Error::BadRequest(e.to_string()))?);
            }
            if sums.is_empty() {
                unset(&mut views[i], "summaries");
            } else {
                set(&mut views[i], "summaries", Value::Mapping(sums));
            }
        }
        ViewEdit::Group { property: Some(p) } => {
            let mut g = Mapping::new();
            g.insert("property".into(), p.as_str().into());
            set(&mut views[i], "groupBy", Value::Mapping(g));
        }
        ViewEdit::Group { property: None } => {
            if views[i].get("type").and_then(Value::as_str) == Some("board") {
                return Err(Error::BadRequest("a board is grouped by a property: show it as a table first".into()));
            }
            unset(&mut views[i], "groupBy");
        }
        ViewEdit::Image { property: Some(p) } => set(&mut views[i], "image", column_key(p).into()),
        ViewEdit::Image { property: None } => unset(&mut views[i], "image"),
        // written above; a new formula also shows as a column of the view it was made from
        ViewEdit::Formula { name, .. } => {
            let id = format!("formula.{}", name.trim());
            let mut o = order(&views[i]);
            if !o.iter().any(|c| same(c, &id)) {
                o.push(Value::String(id));
                set(&mut views[i], "order", Value::Sequence(o));
            }
        }
        ViewEdit::Rollup { column, rollup } => {
            let clean_col = column.trim();
            if clean_col.is_empty() {
                return Err(Error::BadRequest("a rollup column needs a name".into()));
            }
            if let Some(r) = rollup {
                let mut o = order(&views[i]);
                if !o.iter().any(|c| same(c, clean_col)) {
                    o.push(Value::String(clean_col.to_string()));
                    set(&mut views[i], "order", Value::Sequence(o));
                }
                let r_yaml = serde_yaml::to_value(r).map_err(|e| Error::BadRequest(e.to_string()))?;
                mutate_prop_meta(&mut doc, clean_col, |meta| {
                    meta.insert("rollup".into(), r_yaml);
                });
            } else {
                let mut o = order(&views[i]);
                o.retain(|c| !same(c, clean_col));
                set(&mut views[i], "order", Value::Sequence(o));
                mutate_prop_meta(&mut doc, clean_col, |meta| {
                    meta.remove("rollup");
                });
            }
        }
        ViewEdit::DateProperty { column, end_column } => {
            match column.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(c) => set(&mut views[i], "dateProperty", c.into()),
                None => unset(&mut views[i], "dateProperty"),
            }
            match end_column.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(c) => set(&mut views[i], "endDateProperty", c.into()),
                None => unset(&mut views[i], "endDateProperty"),
            }
        }
        ViewEdit::SubItems { property } => match property.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(p) => set(&mut views[i], "subItemsBy", p.into()),
            None => unset(&mut views[i], "subItemsBy"),
        },
        ViewEdit::DependencyProperty { property } => match property.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(p) => set(&mut views[i], "blockedBy", p.into()),
            None => unset(&mut views[i], "blockedBy"),
        },
        ViewEdit::BaseFilters { .. }
        | ViewEdit::DisplayName { .. }
        | ViewEdit::ColumnFormat { .. }
        | ViewEdit::BackRelation { .. }
        | ViewEdit::Automations { .. }
        | ViewEdit::Form { .. }
        | ViewEdit::Recurring { .. } => unreachable!("handled above"),
    }
    to_text(&doc)
}

fn assign_auto_ids(root: &Path, cfg: &Config, keys: &mut [(String, Option<Value>)]) {
    let specs = crate::property_spec::load(root, &cfg.editor.properties_spec);
    if specs.properties.is_empty() {
        return;
    }
    let vault = crate::links::vault(root, cfg);
    for (k, val) in keys.iter_mut() {
        if val.is_some() {
            continue;
        }
        let Some(spec) = specs.properties.get(k) else { continue };
        if spec.kind != crate::api::PropertyKind::AutoId {
            continue;
        }
        let prefix = spec.prefix.as_deref().unwrap_or("");
        let pad = spec.padding.unwrap_or(2) as usize;
        let mut max_num = 0u64;
        for (_, data, _) in &vault.notes {
            let Some(v) = data.props.get(k.as_str()) else { continue };
            let raw = match v {
                Value::String(s) => s.trim().to_string(),
                Value::Number(n) => n.to_string(),
                _ => continue,
            };
            let rest = raw.strip_prefix(prefix).unwrap_or(raw.as_str());
            if let Ok(n) = rest.trim().parse::<u64>() {
                max_num = max_num.max(n);
            }
        }
        *val = Some(Value::String(format!("{prefix}{:0pad$}", max_num + 1)));
    }
}

fn to_text(doc: &Value) -> Result<String> {
    serde_yaml::to_string(doc).map_err(|e| Error::BadRequest(e.to_string()))
}

/// The view types Kandinsky draws; anything else would silently show as a table.
fn view_kind(kind: &str) -> Result<&str> {
    match kind {
        "table" | "cards" | "list" | "board" | "calendar" | "timeline" => Ok(kind),
        _ => Err(Error::BadRequest(format!("unknown view type {kind}"))),
    }
}

/// A column id as Obsidian keys it in `columnSize` / `properties`: `note.x` for a frontmatter property.
fn column_key(id: &str) -> String {
    match super::prop_key(id) {
        Some(k) => format!("note.{k}"),
        None => id.to_string(),
    }
}

/// Sets (or clears) `properties.<column>.displayName`, dropping the other spellings of the same column.
fn display_name(doc: &mut Value, column: &str, name: Option<&str>) {
    mutate_prop_meta(doc, column, |meta| match name {
        Some(n) => {
            meta.insert("displayName".into(), n.into());
        }
        None => {
            meta.remove("displayName");
        }
    });
}

/// Sets (or clears) `properties.<column>.{format, currency, max}`, preserving `displayName`.
fn column_format(doc: &mut Value, column: &str, format: Option<&str>, currency: Option<&str>, max: Option<f64>) {
    mutate_prop_meta(doc, column, |meta| match format {
        Some(fmt) => {
            meta.insert("format".into(), fmt.into());
            match currency {
                Some(c) if fmt == "currency" => {
                    meta.insert("currency".into(), c.into());
                }
                _ => {
                    meta.remove("currency");
                }
            }
            match max {
                Some(m) if fmt == "progress" => {
                    let v = if (m.fract()).abs() < 1e-9 { Value::from(m.round() as i64) } else { Value::from(m) };
                    meta.insert("max".into(), v);
                }
                _ => {
                    meta.remove("max");
                }
            }
        }
        None => {
            meta.remove("format");
            meta.remove("currency");
            meta.remove("max");
        }
    });
}

fn mutate_prop_meta(doc: &mut Value, column: &str, f: impl FnOnce(&mut Mapping)) {
    let key = column_key(column);
    let mut props = doc.get("properties").and_then(Value::as_mapping).cloned().unwrap_or_default();
    let mut meta = Mapping::new();
    props.retain(|k, v| {
        let same = k.as_str().is_some_and(|k| column_key(k) == key);
        if same {
            if let Some(m) = v.as_mapping() {
                meta.extend(m.clone());
            }
        }
        !same
    });
    f(&mut meta);
    if !meta.is_empty() {
        props.insert(key.into(), Value::Mapping(meta));
    }
    if props.is_empty() {
        unset(doc, "properties");
    } else {
        set(doc, "properties", Value::Mapping(props));
    }
}

fn unset(v: &mut Value, key: &str) {
    if let Some(m) = v.as_mapping_mut() {
        m.remove(key);
    }
}

fn set(v: &mut Value, key: &str, val: Value) {
    if let Some(m) = v.as_mapping_mut() {
        m.insert(key.into(), val);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "filters:\n  and:\n    - file.inFolder(\"db/items\")\n    - type == \"Task\"\nviews:\n  - type: table\n    name: Open\n    filters:\n      and:\n        - status == \"todo\"\n        - or:\n            - prio == 1\n    order: [file.name, status, due]\n";

    #[test]
    fn prefill_reads_the_and_parts_only() {
        let (folder, props) = prefill(BASE, Some("Open"));
        assert_eq!(folder.as_deref(), Some("db/items"));
        assert_eq!(props, vec![("type".into(), Value::from("Task")), ("status".into(), Value::from("todo"))]);
        let (_, tagged) = prefill("filters: 'file.hasTag(\"paper\")'\nviews: [{type: table}]\n", None);
        assert_eq!(tagged, vec![("tags".into(), Value::Sequence(vec!["paper".into()]))]);
        let (_, n) = prefill("filters: 'prio == 1'\nviews: [{type: table}]\n", None);
        assert_eq!(n, vec![("prio".into(), Value::from(1))], "an integer stays one");
    }

    #[test]
    fn a_new_row_lands_in_the_view_with_empty_columns() {
        let d = tempfile::tempdir().unwrap();
        let r = new_row(d.path(), &Config::default(), "db/items.base", BASE, Some("Open")).unwrap();
        assert_eq!(r.path, "db/items/Untitled.md");
        assert!(!r.matches, "the `or: prio == 1` part cannot be prefilled → the UI says so");
        let plain = BASE.replace("        - or:\n            - prio == 1\n", "");
        assert!(new_row(d.path(), &Config::default(), "db/items.base", &plain, Some("Open")).unwrap().matches);
        let text = std::fs::read_to_string(d.path().join(&r.path)).unwrap();
        assert_eq!(text, "---\ntype: Task\nstatus: todo\ndue:\n---\n");
        assert!(d.path().join("db/items/Untitled 1.md").exists(), "never overwrites");
        let out = "filters: 'file.inFolder(\"../out\")'\nviews: [{type: table}]\n";
        assert!(new_row(d.path(), &Config::default(), "db/items.base", out, None).is_err(), "a folder out of the vault is refused");
    }

    #[test]
    fn a_configured_row_template_keeps_filter_values_and_can_be_skipped() {
        let d = tempfile::tempdir().unwrap();
        let cfg = Config::default();
        std::fs::create_dir(d.path().join("templates")).unwrap();
        std::fs::write(d.path().join("templates/brief.md"), "---\nstatus: Closed\n---\n# {{title}}\n\n{{cursor}}Draft\n").unwrap();
        let source = "filters: 'file.inFolder(\"db/items\")'\nviews:\n  - name: Open\n    filters: 'status == \"Open\"'\n    order: [file.name, owner]\n";
        let source = edit_view(source, "Open", &ViewEdit::RowTemplate { template: Some("brief".into()) }).unwrap();
        let mut req = BaseNewRow {
            path: "items.base".into(), view: Some("Open".into()), title: Some("Roadmap.md".into()),
            template: None, values: None, fields: None, this: None,
        };
        let row = new_row_from_request(d.path(), &cfg, &source, &req).unwrap();
        let text = std::fs::read_to_string(d.path().join(&row.path)).unwrap();
        assert_eq!(row.path, "db/items/Roadmap.md");
        assert!(row.matches);
        assert_eq!(text, "---\nstatus: Open\nowner:\n---\n# Roadmap\n\nDraft\n");
        assert_eq!(text.lines().nth(row.line.unwrap() as usize - 1), Some("Draft"));
        req.template = Some(String::new());
        let blank = new_row_from_request(d.path(), &cfg, &source, &req).unwrap();
        assert_eq!(blank.path, "db/items/Roadmap 1.md");
        assert_eq!(std::fs::read_to_string(d.path().join(&blank.path)).unwrap(), "---\nstatus: Open\nowner:\n---\n");
    }

    #[test]
    fn rows_added_at_once_take_distinct_auto_ids() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("templates")).unwrap();
        std::fs::create_dir_all(d.path().join("db")).unwrap();
        std::fs::write(d.path().join("templates/properties.yaml"), "properties:\n  code: {kind: auto_id, prefix: \"PRJ-\", padding: 3}\n").unwrap();
        std::fs::write(d.path().join("db/First.md"), "---\ncode: PRJ-004\n---\n").unwrap();
        let base = "filters: 'file.inFolder(\"db\")'\nviews:\n  - type: table\n    order: [file.name, note.code]\n";
        let start = std::sync::Barrier::new(4);
        let made: Vec<String> = std::thread::scope(|s| {
            let hs: Vec<_> = (0..4)
                .map(|_| {
                    s.spawn(|| {
                        start.wait();
                        new_row(d.path(), &Config::default(), "db.base", base, None).unwrap().path
                    })
                })
                .collect();
            hs.into_iter().map(|h| h.join().unwrap()).collect()
        });
        let mut codes: Vec<String> = made
            .iter()
            .map(|p| {
                let text = std::fs::read_to_string(d.path().join(p)).unwrap();
                text.lines().find_map(|l| l.strip_prefix("code: ")).unwrap().to_string()
            })
            .collect();
        codes.sort();
        assert_eq!(codes, ["PRJ-005", "PRJ-006", "PRJ-007", "PRJ-008"]);
    }

    #[test]
    fn a_formula_is_written_shown_in_its_view_and_removed_from_every_view() {
        let f = |name: &str, formula: Option<&str>| ViewEdit::Formula { name: name.into(), expr: formula.map(str::to_string), was: None };
        let with = edit_view(BASE, "Open", &f("late", Some("due < today()"))).unwrap();
        let doc: Value = serde_yaml::from_str(&with).unwrap();
        assert_eq!(doc["formulas"]["late"], Value::from("due < today()"));
        assert_eq!(doc["views"][0]["order"].as_sequence().unwrap().last(), Some(&Value::from("formula.late")));
        let again = edit_view(&with, "Open", &f("late", Some("due <= today()"))).unwrap();
        let doc: Value = serde_yaml::from_str(&again).unwrap();
        assert_eq!(doc["views"][0]["order"].as_sequence().unwrap().iter().filter(|c| c.as_str() == Some("formula.late")).count(), 1, "a changed formula keeps one column");
        let renamed = edit_view(&again, "Open", &ViewEdit::Formula { name: "overdue".into(), expr: Some("due < today()".into()), was: Some("late".into()) }).unwrap();
        let doc: Value = serde_yaml::from_str(&renamed).unwrap();
        assert!(doc["formulas"].get("late").is_none() && doc["formulas"].get("overdue").is_some());
        assert_eq!(doc["views"][0]["order"].as_sequence().unwrap().last(), Some(&Value::from("formula.overdue")), "the column keeps its place");
        let gone = edit_view(&again, "Open", &f("late", None)).unwrap();
        assert!(!gone.contains("late"), "{gone}");
        assert!(edit_view(BASE, "Open", &f("late", Some("due <"))).is_err(), "a formula that does not parse is refused");
        assert!(edit_view(BASE, "Open", &f("two words", Some("1"))).is_err());
    }

    #[test]
    fn view_edits_rewrite_the_yaml() {
        let order = |src: &str| serde_yaml::from_str::<BaseFile>(src).unwrap().views[0].order.clone();
        let hidden = edit_view(BASE, "Open", &ViewEdit::Hide { column: "status".into() }).unwrap();
        assert_eq!(order(&hidden), ["file.name", "due"]);
        let shown = edit_view(&hidden, "Open", &ViewEdit::Show { column: "note.prio".into() }).unwrap();
        assert_eq!(order(&shown), ["file.name", "due", "note.prio"]);
        assert_eq!(order(&edit_view(&shown, "Open", &ViewEdit::Show { column: "prio".into() }).unwrap()).len(), 3, "no duplicate");
        let board = edit_view(BASE, "Open", &ViewEdit::Board { name: "Board".into(), group_by: "status".into() }).unwrap();
        let b: BaseFile = serde_yaml::from_str(&board).unwrap();
        assert_eq!(b.views[1].kind, "board");
        assert_eq!(b.views[1].group_by.as_ref().map(|g| g.property().to_string()).as_deref(), Some("status"));
        assert!(edit_view(BASE, "Nope", &ViewEdit::Hide { column: "x".into() }).is_err());
    }

    #[test]
    fn filters_sort_columns_and_views_are_edited_as_obsidian_writes_them() {
        use crate::api::{Filter, FilterGroup, SortDir, SortKey};
        let f = Filter::Group(FilterGroup::And(vec![Filter::Expr("status == \"todo\"".into()), Filter::Group(FilterGroup::Or(vec![Filter::Expr("prio == 1".into()), Filter::Expr("file.hasTag(\"urgent\")".into())]))]));
        let out = edit_view(BASE, "Open", &ViewEdit::Filters { filters: Some(f.clone()) }).unwrap();
        let doc: Value = serde_yaml::from_str(&out).unwrap();
        let view = &doc["views"][0];
        assert_eq!(Filter::from_yaml(&view["filters"]), Some(f), "read back the same: {out}");
        assert_eq!(view["filters"]["and"][1]["or"][1].as_str(), Some("file.hasTag(\"urgent\")"));
        assert!(doc["filters"]["and"].is_sequence(), "the base's own filter is not the view's");
        let cleared: Value = serde_yaml::from_str(&edit_view(&out, "Open", &ViewEdit::Filters { filters: None }).unwrap()).unwrap();
        assert!(cleared["views"][0].get("filters").is_none());

        let sorted: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Sort { sort: vec![SortKey { property: "due".into(), direction: SortDir::Desc }] }).unwrap()).unwrap();
        assert_eq!((sorted["views"][0]["sort"][0]["property"].as_str(), sorted["views"][0]["sort"][0]["direction"].as_str()), (Some("due"), Some("DESC")));
        let ordered: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Order { columns: vec!["due".into(), "file.name".into()] }).unwrap()).unwrap();
        assert_eq!(ordered["views"][0]["order"], serde_yaml::from_str::<Value>("[due, file.name]").unwrap());

        let two: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Duplicate { name: "Mine".into() }).unwrap()).unwrap();
        assert_eq!((two["views"][1]["name"].as_str(), two["views"][1]["filters"]["and"][0].as_str()), (Some("Mine"), Some("status == \"todo\"")));
        let src = serde_yaml::to_string(&two).unwrap();
        assert!(matches!(edit_view(&src, "Mine", &ViewEdit::Rename { name: "Open".into() }), Err(Error::Conflict { .. })), "a name taken");
        let renamed: Value = serde_yaml::from_str(&edit_view(&src, "Mine", &ViewEdit::Rename { name: "Later".into() }).unwrap()).unwrap();
        assert_eq!(renamed["views"][1]["name"].as_str(), Some("Later"));
        let one: Value = serde_yaml::from_str(&edit_view(&src, "Mine", &ViewEdit::Remove).unwrap()).unwrap();
        let summed: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Summary { column: "prio".into(), summary: Some(crate::api::SummaryKind::Sum) }).unwrap()).unwrap();
        assert_eq!(summed["views"][0]["summaries"]["note.prio"], "Sum");
        let unsummed: Value = serde_yaml::from_str(&edit_view(&to_text(&summed).unwrap(), "Open", &ViewEdit::Summary { column: "note.prio".into(), summary: None }).unwrap()).unwrap();
        assert!(unsummed["views"][0].get("summaries").is_none());
        let grouped: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Group { property: Some("status".into()) }).unwrap()).unwrap();
        assert_eq!(grouped["views"][0]["groupBy"]["property"], "status");
        let pictured: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Image { property: Some("cover".into()) }).unwrap()).unwrap();
        assert_eq!(pictured["views"][0]["image"], "note.cover");
        assert_eq!(one["views"].as_sequence().unwrap().len(), 1);
        assert!(edit_view(BASE, "Open", &ViewEdit::Remove).is_err(), "the last view stays");
    }

    #[test]
    fn base_wide_filters_and_display_names_leave_the_views_alone() {
        use crate::api::{Filter, FilterGroup};
        let f = Filter::Group(FilterGroup::Or(vec![Filter::Expr("file.hasTag(\"a\")".into())]));
        let doc: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::BaseFilters { filters: Some(f.clone()) }).unwrap()).unwrap();
        assert_eq!(Filter::from_yaml(&doc["filters"]), Some(f));
        assert_eq!(doc["views"][0]["filters"]["and"][0].as_str(), Some("status == \"todo\""), "the view's own filter stays");
        let none: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::BaseFilters { filters: None }).unwrap()).unwrap();
        assert!(none.get("filters").is_none());

        let src = "properties:\n  status:\n    displayName: Old\nviews: [{type: table, name: V}]\n";
        let named: Value = serde_yaml::from_str(&edit_view(src, "V", &ViewEdit::DisplayName { column: "note.status".into(), name: Some("State".into()) }).unwrap()).unwrap();
        assert_eq!(named["properties"], serde_yaml::from_str::<Value>("{note.status: {displayName: State}}").unwrap(), "one spelling, as Obsidian writes it");
        let back: Value = serde_yaml::from_str(&edit_view(&serde_yaml::to_string(&named).unwrap(), "V", &ViewEdit::DisplayName { column: "status".into(), name: None }).unwrap()).unwrap();
        assert!(back.get("properties").is_none());

        let fmt_src = edit_view(
            src,
            "V",
            &ViewEdit::ColumnFormat {
                column: "budget".into(),
                format: Some("currency".into()),
                currency: Some("€".into()),
                max: None,
            },
        )
        .unwrap();
        let fmt_doc: Value = serde_yaml::from_str(&fmt_src).unwrap();
        assert_eq!(fmt_doc["properties"]["note.budget"]["format"].as_str(), Some("currency"));
        assert_eq!(fmt_doc["properties"]["note.budget"]["currency"].as_str(), Some("€"));
        assert_eq!(fmt_doc["properties"]["status"]["displayName"].as_str(), Some("Old"));
        let cleared_fmt = edit_view(
            &fmt_src,
            "V",
            &ViewEdit::ColumnFormat { column: "note.budget".into(), format: None, currency: None, max: None },
        )
        .unwrap();
        let cleared_doc: Value = serde_yaml::from_str(&cleared_fmt).unwrap();
        assert!(cleared_doc["properties"].get("note.budget").is_none());
    }

    #[test]
    fn widths_types_and_new_views() {
        let wide: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Width { column: "status".into(), width: Some(151.4) }).unwrap()).unwrap();
        assert_eq!(wide["views"][0]["columnSize"], serde_yaml::from_str::<Value>("{note.status: 151}").unwrap());
        let src = serde_yaml::to_string(&wide).unwrap();
        let b: BaseFile = serde_yaml::from_str(&src).unwrap();
        assert_eq!(b.views[0].column_size.get("note.status"), Some(&151.0), "read back by the evaluator");
        let narrow: Value = serde_yaml::from_str(&edit_view(&src, "Open", &ViewEdit::Width { column: "note.status".into(), width: None }).unwrap()).unwrap();
        assert!(narrow["views"][0].get("columnSize").is_none());

        let cards: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Kind { kind: "cards".into() }).unwrap()).unwrap();
        assert_eq!(cards["views"][0]["type"].as_str(), Some("cards"));
        let cal: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Kind { kind: "calendar".into() }).unwrap()).unwrap();
        assert_eq!(cal["views"][0]["type"].as_str(), Some("calendar"));
        let tl: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Add { name: "Roadmap".into(), kind: "timeline".into() }).unwrap()).unwrap();
        assert_eq!(tl["views"][1]["type"].as_str(), Some("timeline"));
        assert!(edit_view(BASE, "Open", &ViewEdit::Kind { kind: "map".into() }).is_err());

        let two: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Add { name: "Gallery".into(), kind: "cards".into() }).unwrap()).unwrap();
        let v = &two["views"][1];
        assert_eq!((v["name"].as_str(), v["type"].as_str()), (Some("Gallery"), Some("cards")));
        assert!(v.get("filters").is_none(), "a new view starts unfiltered");
        assert_eq!(v["order"], two["views"][0]["order"]);
        assert!(matches!(edit_view(BASE, "Open", &ViewEdit::Add { name: "Open".into(), kind: "table".into() }), Err(Error::Conflict { .. })));
    }

    #[test]
    fn formulas_automations_timeline_props_and_auto_ids_persist() {
        let f_doc: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::Formula { name: "Score".into(), expr: Some("prio * 2".into()), was: None }).unwrap()).unwrap();
        assert_eq!(f_doc["formulas"]["Score"].as_str(), Some("prio * 2"));
        let dp: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::DateProperty { column: Some("start".into()), end_column: Some("end".into()) }).unwrap()).unwrap();
        assert_eq!((dp["views"][0]["dateProperty"].as_str(), dp["views"][0]["endDateProperty"].as_str()), (Some("start"), Some("end")));
        let sub: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::SubItems { property: Some("parent".into()) }).unwrap()).unwrap();
        assert_eq!(sub["views"][0]["subItemsBy"].as_str(), Some("parent"));
        let dep: Value = serde_yaml::from_str(&edit_view(BASE, "Open", &ViewEdit::DependencyProperty { property: Some("blocked_by".into()) }).unwrap()).unwrap();
        assert_eq!(dep["views"][0]["blockedBy"].as_str(), Some("blocked_by"));

        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("templates")).unwrap();
        std::fs::write(d.path().join("templates/properties.yaml"), "properties:\n  code:\n    kind: auto_id\n    prefix: \"PRJ-\"\n    padding: 3\n").unwrap();
        std::fs::write(d.path().join("One.md"), "---\ncode: PRJ-004\n---\n").unwrap();
        let r = new_row(d.path(), &Config::default(), "Tasks.base", "views:\n  - type: table\n    order: [file.name, code]\n", None).unwrap();
        let created = std::fs::read_to_string(d.path().join(&r.path)).unwrap();
        assert!(created.contains("code: PRJ-005"), "{created}");
    }
}
