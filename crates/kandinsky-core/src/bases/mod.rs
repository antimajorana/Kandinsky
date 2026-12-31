//! Obsidian Bases: a `.base` file (YAML) is a database view over the notes' frontmatter —
//! `filters`, `formulas`, `properties` (display names) and `views` (tables). The expression
//! engine (`expr`, `value`, `dates`) is lifted verbatim from obsidian-web (DECISION doc);
//! this module feeds it Kandinsky's link index and returns typed cells for the UI.
pub(crate) use kandinsky_template::dates;
pub mod automations;
mod edit;
mod expr;
pub mod form;
pub(crate) mod materials;
mod relations;
mod summary;
mod value;

pub use edit::{edit_view, new_row, new_row_from_request, prefill};
pub use relations::sync_back_relations;

use crate::api::{BaseCell, BaseColumn, BaseResult, BaseRow, BaseView, ColumnSummary, PropertyKind, RollupSpec, SummaryKind};
use crate::config::Config;
use crate::links::{self, Parsed};
use expr::{Context, Expr};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use value::{from_yaml, Val};

#[derive(Debug, Deserialize, Default)]
struct BaseFile {
    #[serde(default, rename = "fileSource")]
    file_source: Option<materials::Source>,
    #[serde(default)]
    form: Vec<crate::api::BaseField>,
    #[serde(default)]
    filters: Option<serde_yaml::Value>,
    #[serde(default)]
    formulas: BTreeMap<String, String>,
    #[serde(default)]
    properties: BTreeMap<String, PropMeta>,
    #[serde(default)]
    views: Vec<View>,
    #[serde(default)]
    automations: Vec<crate::api::BaseAutomation>,
    #[serde(default)]
    recurring: Vec<crate::api::BaseRecurringTemplate>,
}

#[derive(Debug, Clone, Deserialize, Default)]
struct PropMeta {
    #[serde(rename = "displayName")]
    display_name: Option<String>,
    #[serde(default)]
    format: Option<String>,
    #[serde(default)]
    currency: Option<String>,
    #[serde(default)]
    max: Option<f64>,
    #[serde(default, alias = "backRelation")]
    back_relation: Option<String>,
    #[serde(default)]
    rollup: Option<RollupSpec>,
}

#[derive(Debug, Deserialize)]
struct View {
    #[serde(rename = "type", default = "table")]
    kind: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    filters: Option<serde_yaml::Value>,
    #[serde(default)]
    order: Vec<String>,
    #[serde(default)]
    sort: Vec<SortSpec>,
    #[serde(default)]
    limit: Option<usize>,
    #[serde(rename = "columnSize", default)]
    column_size: BTreeMap<String, f64>,
    /// Obsidian's `groupBy: { property: x }` (a bare string works too); a `board` view's columns.
    #[serde(rename = "groupBy", default)]
    group_by: Option<GroupBy>,
    /// Obsidian's `summaries: {note.x: Sum}`; a name Kandinsky does not know (a custom formula summary) is left out.
    #[serde(default)]
    summaries: BTreeMap<String, serde_yaml::Value>,
    /// A cards view's picture: the property holding it (`note.cover`).
    #[serde(default)]
    image: Option<String>,
    /// A calendar or timeline view's chosen date field (`dateProperty: due`).
    #[serde(rename = "dateProperty", alias = "date_property", default)]
    date_property: Option<String>,
    /// Multi-day span / timeline end date (`endDateProperty: end`).
    #[serde(rename = "endDateProperty", alias = "end_date_property", default)]
    end_date_property: Option<String>,
    /// Relation property linking child items to parent rows (`subItemsBy: parent`).
    #[serde(rename = "subItemsBy", alias = "sub_items_by", default)]
    sub_items_by: Option<String>,
    /// Blocking dependency relation (`blockedBy: blocked_by`).
    #[serde(rename = "blockedBy", alias = "blocked_by", default)]
    blocked_by: Option<String>,
    #[serde(rename = "rowTemplate", default)]
    row_template: Option<String>,
}

impl View {
    fn name(&self) -> &str {
        self.name.as_deref().unwrap_or(&self.kind)
    }

    fn metadata(&self, count: u32) -> BaseView {
        let group_by = self.group_by.as_ref().map(|g| g.property().to_string());
        BaseView {
            name: self.name().to_owned(),
            kind: self.kind.clone(),
            group_key: group_by.as_deref().and_then(prop_key),
            group_by,
            columns: Vec::new(),
            rows: Vec::new(),
            count,
            properties: Vec::new(),
            filters: self.filters.as_ref().and_then(crate::api::Filter::from_yaml),
            sort: self.sort.iter().map(SortSpec::key).collect(),
            image: self.image.clone(),
            date_property: self.date_property.clone(),
            end_date_property: self.end_date_property.clone(),
            sub_items_by: self.sub_items_by.clone(),
            blocked_by: self.blocked_by.clone(),
            row_template: self.row_template.clone(),
        }
    }

    fn summary(&self, id: &str) -> Option<SummaryKind> {
        let key = prop_key(id).map(|k| format!("note.{k}"));
        let v = self.summaries.get(id).or_else(|| key.as_ref().and_then(|k| self.summaries.get(k)))
            .or_else(|| prop_key(id).and_then(|k| self.summaries.get(&k)))?;
        serde_yaml::from_value(v.clone()).ok()
    }
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum GroupBy {
    Bare(String),
    Spec { property: String },
}

impl GroupBy {
    fn property(&self) -> &str {
        match self {
            GroupBy::Bare(p) | GroupBy::Spec { property: p } => p,
        }
    }
}

fn table() -> String {
    "table".into()
}

#[derive(Debug, Deserialize)]
struct SortSpec {
    property: String,
    #[serde(default)]
    direction: Option<String>,
}

impl SortSpec {
    /// As the editor shows it: Obsidian's direction, ascending when none is written.
    fn key(&self) -> crate::api::SortKey {
        let desc = self.direction.as_deref().is_some_and(|d| d.eq_ignore_ascii_case("desc"));
        crate::api::SortKey { property: self.property.clone(), direction: if desc { crate::api::SortDir::Desc } else { crate::api::SortDir::Asc } }
    }
}

/// One note as Bases sees it (`file.*` fields + frontmatter).
struct Note<'a> {
    path: &'a str,
    name: String,
    data: &'a Parsed,
    out: &'a [String],
    incoming: &'a [String],
    upstream: std::cell::OnceCell<crate::api::UpstreamHealth>,
}

fn stem(p: &str) -> String {
    let n = p.rsplit('/').next().unwrap_or(p);
    n.strip_suffix(".md").unwrap_or(n).to_string()
}

fn local(t: Option<std::time::SystemTime>) -> Val {
    t.map_or(Val::Null, |t| Val::Date(chrono::DateTime::<chrono::Local>::from(t).naive_local()))
}

/// A note's tags, as Obsidian's `file.tags` gives them: its properties' as written, then the rest the index found (the
/// `#tags` in its text, its PDF marks' tags; tags.rs, lower case) that are not already there.
fn tags_of(props: &crate::note_props::Props, found: &[String]) -> Vec<String> {
    let mut out = own_tags(props);
    let have: std::collections::HashSet<String> = out.iter().map(|t| t.to_lowercase()).collect();
    out.extend(found.iter().filter(|t| !have.contains(*t)).cloned());
    out
}

/// The tags a note's properties name (`tags` / `tag`: a list, or words separated by commas or spaces).
fn own_tags(props: &crate::note_props::Props) -> Vec<String> {
    let mut out = Vec::new();
    for key in ["tags", "tag"] {
        let items: Vec<&str> = match props.get(key) {
            Some(serde_yaml::Value::String(s)) => s.split([',', ' ']).collect(),
            Some(serde_yaml::Value::Sequence(seq)) => seq.iter().filter_map(|v| v.as_str()).collect(),
            _ => Vec::new(),
        };
        out.extend(items.into_iter().map(|t| t.trim().trim_start_matches('#').to_string()).filter(|t| !t.is_empty()));
    }
    out
}

impl Note<'_> {
    fn props(&self) -> BTreeMap<String, Val> {
        self.data.props.iter().map(|(k, v)| (k.to_string(), from_yaml(v))).collect()
    }

    fn field(&self, name: &str) -> Val {
        let p = self.path;
        match name {
            "name" => Val::Str(self.name.clone()),
            "basename" => Val::Str(self.name.clone()),
            "path" => Val::Str(p.to_string()),
            "ext" => Val::Str(p.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default()),
            "folder" => Val::Str(p.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default()),
            "size" => Val::Num(self.data.size as f64),
            "ctime" => local(self.data.ctime),
            "mtime" => local(self.data.mtime),
            "tags" => Val::List(tags_of(&self.data.props, &self.data.tags).into_iter().map(Val::Str).collect()),
            "links" => Val::List(self.out.iter().map(|t| Val::Link(stem(t))).collect()),
            "backlinks" => Val::List(self.incoming.iter().map(|t| Val::Link(stem(t))).collect()),
            "properties" => Val::Map(self.props()),
            _ => Val::Null,
        }
    }
}

struct Ctx<'a> {
    note: &'a Note<'a>,
    this: Option<&'a Note<'a>>,
    notes_by_path: &'a HashMap<&'a str, &'a Note<'a>>,
    vault: &'a links::Vault,
    base_props: &'a BTreeMap<String, PropMeta>,
    props: BTreeMap<String, Val>,
    formulas: BTreeMap<String, Val>,
}

fn parse_summary_kind(raw: &str) -> Option<SummaryKind> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "average" | "avg" | "mean" => Some(SummaryKind::Average),
        "median" => Some(SummaryKind::Median),
        "min" => Some(SummaryKind::Min),
        "max" => Some(SummaryKind::Max),
        "sum" => Some(SummaryKind::Sum),
        "range" => Some(SummaryKind::Range),
        "stddev" | "std" => Some(SummaryKind::Stddev),
        "earliest" => Some(SummaryKind::Earliest),
        "latest" => Some(SummaryKind::Latest),
        "checked" => Some(SummaryKind::Checked),
        "unchecked" => Some(SummaryKind::Unchecked),
        "empty" => Some(SummaryKind::Empty),
        "filled" => Some(SummaryKind::Filled),
        "unique" => Some(SummaryKind::Unique),
        _ => None,
    }
}

impl Ctx<'_> {
    fn upstream_of<'b>(&self, n: &'b Note<'_>) -> &'b crate::api::UpstreamHealth {
        n.upstream.get_or_init(|| {
            crate::upstream::check_with(
                n.path,
                &[],
                |p| self.notes_by_path.get(p).map(|tn| &tn.data.props),
                |target, from| self.vault.resolve(target, from),
            )
        })
    }

    fn note_field(&self, n: &Note<'_>, name: &str) -> Val {
        match name {
            "upstreamStatus" | "upstream_status" => Val::Str(self.upstream_of(n).label.clone()),
            _ => n.field(name),
        }
    }

    fn eval_rollup(&self, relation: &str, target: &str, summary_raw: Option<&str>) -> Val {
        let mut linked_paths: Vec<String> = Vec::new();
        let mut push_unique = |p: String| {
            if !linked_paths.contains(&p) {
                linked_paths.push(p);
            }
        };
        let rel_trim = relation.trim();
        if matches!(rel_trim, "file.links" | "links") {
            for p in self.note.out {
                push_unique(p.clone());
            }
        } else if matches!(rel_trim, "file.backlinks" | "backlinks") {
            for p in self.note.incoming {
                push_unique(p.clone());
            }
        } else {
            let rel_key = rel_trim.strip_prefix("note.").unwrap_or(rel_trim);
            if let Some(raw_val) = self.note.data.props.get(rel_key) {
                let mut candidates = crate::note_props::extract_wikilinks_from_yaml(raw_val);
                if candidates.is_empty() {
                    match raw_val {
                        serde_yaml::Value::String(s) if !s.trim().is_empty() => {
                            candidates.extend(s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()));
                        }
                        serde_yaml::Value::Sequence(seq) => {
                            candidates.extend(seq.iter().filter_map(|v| v.as_str()).map(|x| x.trim().to_string()).filter(|x| !x.is_empty()));
                        }
                        _ => {}
                    }
                }
                for cand in candidates {
                    if let Some(resolved) = self.vault.resolve(&cand, self.note.path) {
                        push_unique(resolved);
                    }
                }
            }
        }

        let linked_notes: Vec<&Note<'_>> = linked_paths
            .iter()
            .filter_map(|p| self.notes_by_path.get(p.as_str()).copied())
            .collect();

        let sum_norm = summary_raw.map(str::trim).unwrap_or("");
        if sum_norm.eq_ignore_ascii_case("count") {
            return Val::Num(linked_notes.len() as f64);
        }

        let target_trim = target.trim();
        let mut vals = Vec::new();
        for tn in &linked_notes {
            let v = if let Some(rest) = target_trim.strip_prefix("file.") {
                self.note_field(tn, rest)
            } else {
                let key = target_trim.strip_prefix("note.").unwrap_or(target_trim);
                tn.data.props.get(key).map(from_yaml).unwrap_or(Val::Null)
            };
            match v {
                Val::List(items) if !items.is_empty() => vals.extend(items),
                Val::List(_) => vals.push(Val::Null),
                other => vals.push(other),
            }
        }

        if sum_norm.is_empty() || sum_norm.eq_ignore_ascii_case("values") || sum_norm.eq_ignore_ascii_case("list") {
            return Val::List(vals.into_iter().filter(|v| !v.is_empty()).collect());
        }

        let Some(kind) = parse_summary_kind(sum_norm) else {
            return Val::Null;
        };
        match summary::summarize(kind, &vals) {
            Some(s) => {
                if matches!(kind, SummaryKind::Earliest | SummaryKind::Latest) {
                    dates::parse(&s).map_or(Val::Str(s), Val::Date)
                } else if let Ok(n) = s.parse::<f64>() {
                    Val::Num(n)
                } else {
                    Val::Str(s)
                }
            }
            None => {
                if kind == SummaryKind::Sum {
                    Val::Num(0.0)
                } else {
                    Val::Null
                }
            }
        }
    }
}

impl Context for Ctx<'_> {
    fn file_field(&self, name: &str) -> Val {
        if name == "properties" {
            return Val::Map(self.props.clone());
        }
        self.note_field(self.note, name)
    }
    fn property(&self, name: &str) -> Val {
        if let Some(meta) = prop_meta(name, self.base_props) {
            if let Some(r) = &meta.rollup {
                return self.eval_rollup(&r.relation, &r.property, r.summary.as_deref());
            }
        }
        self.props.get(name).cloned().unwrap_or(Val::Null)
    }
    fn has_property(&self, name: &str) -> bool {
        self.props.get(name).is_some_and(|v| !v.is_empty())
    }
    fn formula(&self, name: &str) -> Val {
        self.formulas.get(name).cloned().unwrap_or(Val::Null)
    }
    fn this_field(&self, name: &str) -> Val {
        // no host note: `this.file.name` is null, so `x != this.file.name` keeps rows
        self.this.map_or(Val::Null, |n| self.note_field(n, name))
    }
    fn rollup(&self, relation: &str, target: &str, summary: Option<&str>) -> Val {
        self.eval_rollup(relation, target, summary)
    }
    fn upstream_status(&self) -> Val {
        Val::Str(self.upstream_of(self.note).label.clone())
    }
    fn is_upstream_stale(&self) -> Val {
        Val::Bool(self.upstream_of(self.note).state != crate::api::UpstreamState::Ok)
    }
}

/// Compile the expressions once per evaluation, even when thousands of notes use the same filter.
enum Predicate {
    Leaf(Expr),
    All(Vec<Self>),
    Any(Vec<Self>),
    NoneOf(Vec<Self>),
}

impl Predicate {
    fn compile(node: &serde_yaml::Value) -> Self {
        use serde_yaml::Value as Y;
        match node {
            // Unparseable leaves pass (real vaults have typos; hiding rows silently would be worse).
            Y::String(s) => expr::parse(s).map_or_else(|_| Self::All(vec![]), Self::Leaf),
            Y::Sequence(seq) => Self::All(seq.iter().map(Self::compile).collect()),
            Y::Mapping(m) => Self::All(m.iter().filter_map(|(k, v)| {
                let items = v.as_sequence().map_or_else(|| std::slice::from_ref(v), Vec::as_slice);
                // An empty group, even "or", is a filter the user has not filled in yet.
                if items.is_empty() { return None; }
                let children = items.iter().map(Self::compile);
                match k.as_str()? {
                    "and" => Some(Self::All(children.collect())),
                    "or" => Some(Self::Any(children.collect())),
                    "not" => Some(Self::NoneOf(children.collect())),
                    _ => None,
                }
            }).collect()),
            _ => Self::All(vec![]),
        }
    }

    fn matches(&self, ctx: &dyn Context) -> bool {
        match self {
            Self::Leaf(e) => expr::eval(e, ctx).truthy(),
            Self::All(xs) => xs.iter().all(|x| x.matches(ctx)),
            Self::Any(xs) => xs.iter().any(|x| x.matches(ctx)),
            Self::NoneOf(xs) => !xs.iter().any(|x| x.matches(ctx)),
        }
    }
}

fn passes(node: &serde_yaml::Value, ctx: &dyn Context) -> bool {
    Predicate::compile(node).matches(ctx)
}

fn resolve_field(ctx: &Ctx, id: &str) -> Val {
    if let Some(rest) = id.strip_prefix("formula.") {
        ctx.formula(rest)
    } else if let Some(rest) = id.strip_prefix("file.") {
        ctx.file_field(rest)
    } else if let Some(r) = prop_meta(id, ctx.base_props).and_then(|m| m.rollup.as_ref()) {
        ctx.eval_rollup(&r.relation, &r.property, r.summary.as_deref())
    } else {
        ctx.property(id.strip_prefix("note.").unwrap_or(id))
    }
}

fn is_rollup_col(id: &str, base_props: &BTreeMap<String, PropMeta>) -> bool {
    prop_meta(id, base_props).is_some_and(|m| m.rollup.is_some())
}

/// The frontmatter value behind an editable column (`note.x` / bare `x`), if the note has it.
fn raw_value<'a>(id: &str, note: &'a Note, base_props: &BTreeMap<String, PropMeta>) -> Option<&'a serde_yaml::Value> {
    if id.starts_with("file.") || id.starts_with("formula.") || is_rollup_col(id, base_props) {
        return None;
    }
    note.data.props.get(id.strip_prefix("note.").unwrap_or(id))
}

fn yaml_text(v: &serde_yaml::Value) -> String {
    use serde_yaml::Value as Y;
    match v {
        Y::Null => String::new(),
        Y::Bool(b) => b.to_string(),
        Y::Number(n) => n.to_string(),
        Y::String(s) => s.clone(),
        Y::Sequence(seq) => seq.iter().map(yaml_text).collect::<Vec<_>>().join(", "),
        _ => String::new(),
    }
}

fn columns_raw(order: &[String], note: &Note, base_props: &BTreeMap<String, PropMeta>) -> Vec<Option<String>> {
    order
        .iter()
        .map(|id| {
            let editable = !id.starts_with("file.") && !id.starts_with("formula.") && !is_rollup_col(id, base_props);
            editable.then(|| raw_value(id, note, base_props).map(yaml_text).unwrap_or_default())
        })
        .collect()
}

fn prop_meta<'a>(id: &str, props: &'a BTreeMap<String, PropMeta>) -> Option<&'a PropMeta> {
    let bare = id.strip_prefix("note.").unwrap_or(id);
    [id.to_string(), format!("note.{bare}"), bare.to_string()]
        .iter()
        .find_map(|c| props.get(c))
}

fn column_label(id: &str, props: &BTreeMap<String, PropMeta>) -> String {
    prop_meta(id, props)
        .and_then(|m| m.display_name.clone())
        .unwrap_or_else(|| {
            let last = id.rsplit('.').next().unwrap_or(id);
            let mut c = last.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
        })
}

fn cell(v: &Val, resolve: &dyn Fn(&str) -> Option<String>) -> BaseCell {
    match v {
        Val::Null | Val::Map(_) => BaseCell::Null,
        Val::Bool(b) => BaseCell::Bool { value: *b },
        Val::Num(n) => BaseCell::Num { value: *n },
        Val::Str(s) => BaseCell::Text { value: s.clone() },
        Val::Link(t) => {
            let (raw, alias) = t.split_once('|').map_or((t.trim(), None), |(a, b)| (a.trim(), Some(b.trim())));
            let target = raw.split('#').next().unwrap_or(raw).trim();
            BaseCell::Link { text: alias.unwrap_or(target).to_string(), path: resolve(target) }
        }
        Val::Date(d) => BaseCell::Date {
            text: d.format(if d.time() == chrono::NaiveTime::MIN { "%Y-%m-%d" } else { "%Y-%m-%d %H:%M" }).to_string(),
        },
        Val::List(items) => BaseCell::List { items: items.iter().map(|i| cell(i, resolve)).collect() },
    }
}

/// A card's picture from a property's value: a web address as written, a `[[link]]` (an embed `![[x.jpg]]` too) or a
/// path resolved in the vault (a list: its first).
fn picture(v: &Val, from: &str, vault: &links::Vault) -> Option<String> {
    match v {
        Val::List(l) => l.iter().find_map(|i| picture(i, from, vault)),
        Val::Str(s) if s.starts_with("https://") || s.starts_with("http://") => Some(s.trim().to_string()),
        Val::Link(t) | Val::Str(t) => {
            let t = t.trim().trim_start_matches('!');
            let t = t.strip_prefix("[[").and_then(|x| x.strip_suffix("]]")).unwrap_or(t);
            let target = t.split('|').next().unwrap_or(t).trim();
            vault.resolve(target, from)
        }
        _ => None,
    }
}

/// A cell as plain text (board column titles; lists joined).
fn cell_text(c: &BaseCell) -> String {
    match c {
        BaseCell::Null => String::new(),
        BaseCell::Bool { value } => value.to_string(),
        BaseCell::Num { value } => value.to_string(),
        BaseCell::Text { value } => value.clone(),
        BaseCell::Link { text, .. } | BaseCell::Date { text } => text.clone(),
        BaseCell::List { items } => items.iter().map(cell_text).collect::<Vec<_>>().join(", "),
    }
}

/// The frontmatter key behind a column id (`note.x` / `x`); None for computed `file.*` / `formula.*`.
fn prop_key(id: &str) -> Option<String> {
    (!id.starts_with("file.") && !id.starts_with("formula.")).then(|| id.strip_prefix("note.").unwrap_or(id).to_string())
}

/// The kind a frontmatter value has by its shape (None for an empty one, which says nothing).
fn kind_of(key: &str, v: &serde_yaml::Value) -> Option<PropertyKind> {
    use serde_yaml::Value as Y;
    let wiki = |s: &str| s.starts_with("[[") && s.ends_with("]]");
    let tag_key = matches!(key.to_ascii_lowercase().as_str(), "tags" | "tag" | "aliases" | "alias" | "cssclasses");
    Some(match v {
        Y::Null => return None,
        Y::Bool(_) => PropertyKind::Bool,
        Y::Number(_) => PropertyKind::Number,
        Y::Sequence(_) if tag_key => PropertyKind::Tags,
        Y::Sequence(items) if !items.is_empty() && items.iter().all(|i| i.as_str().is_some_and(wiki)) => PropertyKind::Links,
        Y::Sequence(_) => PropertyKind::List,
        Y::String(_) if tag_key => PropertyKind::Tags,
        Y::String(s) if wiki(s.trim()) => PropertyKind::Link,
        Y::String(s) => match from_yaml(v) {
            Val::Date(d) if d.time() == chrono::NaiveTime::MIN && s.trim().len() == 10 => PropertyKind::Date,
            Val::Date(_) => PropertyKind::Datetime,
            _ => PropertyKind::Text,
        },
        _ => PropertyKind::Text,
    })
}

/// Every property of the notes, with the kind most of its values have.
fn kinds(notes: &[Note]) -> BTreeMap<String, PropertyKind> {
    let mut votes: HashMap<&str, Vec<(PropertyKind, u32)>> = HashMap::new();
    for n in notes {
        for (k, v) in n.data.props.iter() {
            let tally = votes.entry(k).or_default();
            let Some(kind) = kind_of(k, v) else { continue };
            match tally.iter_mut().find(|(x, _)| *x == kind) {
                Some((_, c)) => *c += 1,
                None => tally.push((kind, 1)),
            }
        }
    }
    votes
        .into_iter()
        .map(|(k, tally)| (k.to_string(), tally.into_iter().max_by_key(|(_, c)| *c).map_or(PropertyKind::Text, |(x, _)| x)))
        .collect()
}

/// Evaluates the `.base` at `base_path` (workspace-relative); `this` is the note embedding it
/// (Obsidian's `this.file`), else the base file itself.
pub fn evaluate(root: &Path, cfg: &Config, base_src: &str, this: Option<&str>) -> BaseResult {
    evaluate_view(root, cfg, base_src, this, None)
}

/// A pane requests one view plus the other views' names and counts. Callers that need every row
/// (automations, widgets, the public API without a view parameter) still get complete results.
pub(crate) fn evaluate_view(root: &Path, cfg: &Config, base_src: &str, this: Option<&str>, active: Option<&str>) -> BaseResult {
    let base: BaseFile = match serde_yaml::from_str(base_src) {
        Ok(b) => b,
        Err(e) => {
            return BaseResult {
                file_source: None,
                views: Vec::new(),
                error: Some(format!("could not read the base: {e}")),
                filters: None,
                formulas: Vec::new(),
                kinds: BTreeMap::new(),
                formula_exprs: BTreeMap::new(),
                automations: Vec::new(),
                form: Vec::new(),
                recurring: Vec::new(),
            }
        }
    };
    let _names = dates::names(cfg.editor.date_names == crate::config::DateNames::Spanish);
    let mut vault = links::vault(root, cfg);
    let members = base.file_source.as_ref().map(|s| s.include_files(root, cfg, &mut vault));
    let none: Vec<String> = Vec::new();
    let notes: Vec<Note> = vault
        .notes
        .iter()
        .map(|(path, data, out)| Note {
            path,
            name: stem(path),
            data,
            out,
            incoming: vault.incoming.get(path).unwrap_or(&none),
            upstream: std::cell::OnceCell::new(),
        })
        .collect();
    let host = this.and_then(|t| notes.iter().find(|n| n.path == t));
    let notes_by_path: HashMap<&str, &Note> = notes.iter().map(|n| (n.path, n)).collect();
    let formulas: Vec<(String, Option<Expr>)> =
        base.formulas.iter().map(|(k, v)| (k.clone(), expr::parse(v).ok())).collect();
    // a formula may use another (`formula.x`), whatever their order: one pass per formula reaches the end of any chain
    let rounds = if base.formulas.values().any(|v| v.contains("formula.")) { formulas.len() } else { 1 };

    // View filters share this snapshot of each row's formulas, host, linked values and base filter.
    // Retain a context only when some displayed view needs it, even for a sparse single-view Base.
    let active = active.map(|name| base.views.iter().position(|v| v.name() == name).unwrap_or(0));
    let filter = base.filters.as_ref().map(Predicate::compile);
    let filters: Vec<_> = base.views.iter().map(|view| view.filters.as_ref().map(Predicate::compile)).collect();
    let mut contexts = Vec::new();
    let mut matches = vec![Vec::new(); base.views.len()];
    let mut counts = vec![0u32; base.views.len()];
    for note in &notes {
        if filters.is_empty() { break; }
        if members.as_ref().is_some_and(|m| !m.contains(note.path)) { continue; }
        let mut ctx = Ctx {
            note,
            this: host,
            notes_by_path: &notes_by_path,
            vault: &vault,
            base_props: &base.properties,
            props: note.props(),
            formulas: BTreeMap::new(),
        };
        for _ in 0..rounds {
            for (name, e) in &formulas {
                let v = e.as_ref().map_or(Val::Null, |e| expr::eval(e, &ctx));
                ctx.formulas.insert(name.clone(), v);
            }
        }
        if filter.as_ref().is_some_and(|f| !f.matches(&ctx)) { continue; }
        let mut keep = false;
        for (i, view_filter) in filters.iter().enumerate() {
            if view_filter.as_ref().is_some_and(|f| !f.matches(&ctx)) { continue; }
            counts[i] += 1;
            if active.is_none_or(|index| i == index) {
                matches[i].push(contexts.len());
                keep = true;
            }
        }
        if keep { contexts.push(ctx); }
    }

    let views = base
        .views
        .iter()
        .enumerate()
        .map(|(i, view)| {
            let metadata = view.metadata(counts[i]);
            if active.is_some_and(|index| i != index) { return metadata; }
            let mut rows: Vec<&Ctx> = matches[i].iter().map(|&index| &contexts[index]).collect();
            rows.sort_by(|a, b| {
                view.sort
                    .iter()
                    .map(|s| {
                        let o = resolve_field(a, &s.property)
                            .cmp_val(&resolve_field(b, &s.property))
                            .unwrap_or(std::cmp::Ordering::Equal);
                        if s.direction.as_deref().is_some_and(|d| d.eq_ignore_ascii_case("desc")) {
                            o.reverse()
                        } else {
                            o
                        }
                    })
                    .find(|o| o.is_ne())
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            // properties the matching notes have that the view does not show (the "+ column" menu)
            let mut seen: BTreeMap<String, u32> = BTreeMap::new();
            for r in &rows {
                for k in r.note.data.props.keys() {
                    *seen.entry(k.to_string()).or_default() += 1;
                }
            }
            for (col_id, meta) in &base.properties {
                if meta.rollup.is_some() {
                    let bare = col_id.strip_prefix("note.").unwrap_or(col_id).to_string();
                    seen.entry(bare).or_insert(rows.len() as u32 + 1);
                }
            }
            let shown: Vec<String> = view.order.iter().filter_map(|id| prop_key(id)).collect();
            let mut properties: Vec<(u32, String)> =
                seen.into_iter().filter(|(k, _)| !shown.contains(k)).map(|(k, n)| (n, k)).collect();
            properties.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
            rows.truncate(view.limit.unwrap_or(usize::MAX));
            let mut order = if view.order.is_empty() { vec!["file.name".to_string()] } else { view.order.clone() };
            let has_col = |cols: &[String], cand: &str| {
                let bare = cand.strip_prefix("note.").unwrap_or(cand);
                cols.iter().any(|c| c == cand || c.strip_prefix("note.").unwrap_or(c) == bare)
            };
            if let Some(sub) = view.sub_items_by.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                if !has_col(&order, sub) {
                    order.push(sub.to_string());
                }
            }
            if matches!(view.kind.as_str(), "calendar" | "timeline") {
                if let Some(dp) = view.date_property.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    if !has_col(&order, dp) {
                        order.insert(order.len().min(1), dp.to_string());
                    }
                }
                if let Some(edp) = view.end_date_property.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    if !has_col(&order, edp) {
                        order.insert(order.len().min(2), edp.to_string());
                    }
                }
                if view.kind == "timeline" {
                    if let Some(dep) = view.blocked_by.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                        if !has_col(&order, dep) {
                            order.push(dep.to_string());
                        }
                    }
                }
                for cand in ["date", "due", "updated", "start", "end", "created"] {
                    if rows.iter().any(|r| r.props.contains_key(cand)) && !has_col(&order, cand) {
                        order.push(cand.to_string());
                    }
                }
                if !has_col(&order, "file.mtime") {
                    order.push("file.mtime".to_string());
                }
            }
            let columns = order
                .iter()
                .map(|id| {
                    let meta = prop_meta(id, &base.properties);
                    let rollup = meta.and_then(|m| m.rollup.clone());
                    BaseColumn {
                        id: id.clone(),
                        label: column_label(id, &base.properties),
                        width: view.column_size.get(id).or_else(|| view.column_size.get(&format!("note.{id}"))).copied(),
                        key: (!id.starts_with("file.") && !id.starts_with("formula.") && rollup.is_none())
                            .then(|| id.strip_prefix("note.").unwrap_or(id).to_string()),
                        summary: view.summary(id).map(|kind| {
                            let vals: Vec<Val> = rows.iter().map(|r| resolve_field(r, id)).collect();
                            ColumnSummary { kind, value: summary::summarize(kind, &vals).unwrap_or_default() }
                        }),
                        format: meta
                            .and_then(|m| m.format.as_deref())
                            .map(str::trim)
                            .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("auto"))
                            .map(str::to_string),
                        currency: meta
                            .and_then(|m| m.currency.as_deref())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string),
                        max: meta.and_then(|m| m.max).filter(|v| v.is_finite() && *v > 0.0),
                        back_relation: meta
                            .and_then(|m| m.back_relation.as_deref())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string),
                        rollup,
                    }
                })
                .collect();
            let rows = rows
                .iter()
                .map(|ctx| {
                    // a cell's link found as the note's own links are (its folder first, then the shortest path)
                    let resolve = |t: &str| vault.resolve(t, ctx.note.path);
                    BaseRow {
                    group: metadata.group_by.as_ref().map(|g| cell_text(&cell(&resolve_field(ctx, g), &resolve))),
                    image: view.image.as_ref().and_then(|p| picture(&resolve_field(ctx, p), ctx.note.path, &vault)),
                    edit: columns_raw(&order, ctx.note, &base.properties),
                    is_list: order.iter().map(|id| raw_value(id, ctx.note, &base.properties).is_some_and(|v| v.is_sequence())).collect(),
                    values: order
                        .iter()
                        .map(|id| raw_value(id, ctx.note, &base.properties).and_then(|v| serde_json::to_value(v).ok()).unwrap_or_default())
                        .collect(),
                    path: ctx.note.path.to_string(),
                    cells: order
                        .iter()
                        .map(|id| match id.as_str() {
                            "file.name" => {
                                BaseCell::Link { text: ctx.note.name.clone(), path: Some(ctx.note.path.to_string()) }
                            }
                            _ => cell(&resolve_field(ctx, id), &resolve),
                        })
                        .collect(),
                    }
                })
                .collect();
            BaseView {
                columns,
                rows,
                properties: properties.into_iter().map(|(_, k)| k).collect(),
                ..metadata
            }
        })
        .collect();
    let mut kinds_map = kinds(&notes);
    for (k, spec) in crate::property_spec::load(root, &cfg.editor.properties_spec).properties {
        kinds_map.insert(k, spec.kind);
    }
    BaseResult {
        file_source: base.file_source.as_ref().map(materials::Source::title),
        views,
        error: None,
        filters: base.filters.as_ref().and_then(crate::api::Filter::from_yaml),
        formulas: base.formulas.keys().cloned().collect(),
        kinds: kinds_map,
        formula_exprs: base.formulas,
        automations: base.automations,
        form: base.form,
        recurring: base.recurring,
    }
}

/// Evaluates a candidate formula expression live against a sample note for the Guided Formula Editor.
pub fn formula_preview(
    root: &Path,
    cfg: &Config,
    req: &crate::api::FormulaPreviewRequest,
) -> crate::Result<crate::api::FormulaPreviewResponse> {
    let parsed_expr = match expr::parse(&req.expr) {
        Ok(e) => e,
        Err(e) => {
            return Ok(crate::api::FormulaPreviewResponse {
                ok: false,
                sample_title: String::new(),
                value: None,
                kind: None,
                error: Some(e),
            });
        }
    };
    let abs = crate::paths::safe_join(root, &req.path)?;
    let base_src = std::fs::read_to_string(&abs).unwrap_or_default();
    let base: BaseFile = serde_yaml::from_str(&base_src).unwrap_or_default();
    let _names = dates::names(cfg.editor.date_names == crate::config::DateNames::Spanish);
    let vault = links::vault(root, cfg);
    let none: Vec<String> = Vec::new();
    let notes: Vec<Note> = vault
        .notes
        .iter()
        .map(|(path, data, out)| Note {
            path,
            name: stem(path),
            data,
            out,
            incoming: vault.incoming.get(path.as_str()).map_or(none.as_slice(), Vec::as_slice),
            upstream: std::cell::OnceCell::new(),
        })
        .collect();
    let notes_by_path: HashMap<&str, &Note> = notes.iter().map(|n| (n.path, n)).collect();
    let sample_path = req.sample_note.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let target_note = sample_path
        .and_then(|p| notes_by_path.get(p).copied())
        .or_else(|| notes.iter().find(|n| {
            let ctx = Ctx {
                note: n,
                this: None,
                notes_by_path: &notes_by_path,
                vault: &vault,
                base_props: &base.properties,
                props: n.props(),
                formulas: BTreeMap::new(),
            };
            base.filters.as_ref().is_none_or(|f| passes(f, &ctx))
        }))
        .or_else(|| notes.first());
    let Some(note) = target_note else {
        struct EmptyCtx;
        impl expr::Context for EmptyCtx {
            fn file_field(&self, _: &str) -> Val { Val::Null }
            fn property(&self, _: &str) -> Val { Val::Null }
            fn has_property(&self, _: &str) -> bool { false }
            fn formula(&self, _: &str) -> Val { Val::Null }
            fn this_field(&self, _: &str) -> Val { Val::Null }
        }
        let val = expr::eval(&parsed_expr, &EmptyCtx);
        let c = cell(&val, &|_| None);
        return Ok(crate::api::FormulaPreviewResponse {
            ok: true,
            sample_title: "Sample".into(),
            kind: Some(val_kind(&val)),
            value: Some(c),
            error: None,
        });
    };
    let formulas: Vec<(String, Option<expr::Expr>)> =
        base.formulas.iter().map(|(n, s)| (n.clone(), expr::parse(s).ok())).collect();
    let mut ctx = Ctx {
        note,
        this: None,
        notes_by_path: &notes_by_path,
        vault: &vault,
        base_props: &base.properties,
        props: note.props(),
        formulas: BTreeMap::new(),
    };
    for _ in 0..formulas.len().clamp(1, 4) {
        for (name, e) in &formulas {
            let v = e.as_ref().map_or(Val::Null, |e| expr::eval(e, &ctx));
            ctx.formulas.insert(name.clone(), v);
        }
    }
    let val = expr::eval(&parsed_expr, &ctx);
    let c = cell(&val, &|t| vault.resolve(t, note.path));
    Ok(crate::api::FormulaPreviewResponse {
        ok: true,
        sample_title: note.name.clone(),
        kind: Some(val_kind(&val)),
        value: Some(c),
        error: None,
    })
}

fn val_kind(v: &Val) -> String {
    match v {
        Val::Null => "empty",
        Val::Bool(_) => "boolean",
        Val::Num(_) => "number",
        Val::Str(_) => "text",
        Val::Link(_) => "link",
        Val::Date(_) => "date",
        Val::List(_) => "list",
        Val::Map(_) => "duration",
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn active_view_keeps_matching_counts_sort_limits_summaries_and_formula_filters() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        for (name, price) in [("alpha", 1), ("beta", 3), ("gamma", 2), ("skip", 8)] {
            std::fs::write(root.join(format!("{name}.md")), format!("---\nprice: {price}\n---\n")).unwrap();
        }
        let src = r#"filters:
  not: file.name == "skip"
formulas:
  cost: formula.unit * 2
  unit: price + 1
views:
  - name: All
    order: [file.name, formula.cost]
    summaries: {formula.cost: Sum}
  - name: Top
    filters:
      or: [formula.cost > 5, file.name == "skip"]
    sort:
      - {property: formula.cost, direction: DESC}
    order: [file.name, formula.cost]
    summaries: {formula.cost: Sum}
    limit: 1
"#;
        let cfg = Config::default();
        let check = |top: &str, count: u32, sum: &str| {
            let all = evaluate(root, &cfg, src, None);
            assert_eq!(all.error, None);
            assert_eq!(all.views[0].count, 3);
            assert_eq!(all.views[0].columns[1].summary.as_ref().unwrap().value, sum);
            for (name, active) in [("All", 0), ("Top", 1), ("missing", 0)] {
                let result = evaluate_view(root, &cfg, src, None, Some(name));
                assert_eq!(result.views[1].count, count);
                assert_eq!(result.views[0].count, 3);
                assert!(result.views[1 - active].rows.is_empty());
                assert!(result.views[1 - active].columns.is_empty());
                assert_eq!(serde_json::to_value(&result.views[active]).unwrap(), serde_json::to_value(&all.views[active]).unwrap());
            }
            assert_eq!(all.views[1].rows.len(), 1);
            assert_eq!(all.views[1].rows[0].path, top);
        };
        check("beta.md", 2, "18");
        std::fs::write(root.join("alpha.md"), "---\nprice: 12\n---\n").unwrap();
        check("alpha.md", 3, "40");
    }

    #[test]
    fn an_empty_group_lets_every_note_through() {
        let d = tempfile::tempdir().unwrap();
        for n in ["a", "b"] {
            std::fs::write(d.path().join(format!("{n}.md")), "x\n").unwrap();
        }
        for f in ["or: []", "and: []", "not: []"] {
            let src = format!("views:\n  - type: table\n    filters:\n      {f}\n");
            let r = evaluate(d.path(), &Config::default(), &src, None);
            assert_eq!((r.error.as_deref(), r.views[0].count), (None, 2), "{f}");
        }
    }

    /// The user's own topic base (from the Obsidian vault), over a tiny vault.
    const TOPIC: &str = r#"filters:
  and:
    - '!file.path.startsWith("templates")'
    - file.name != this.file.name
    - or:
        - topics.contains(link(this.file.name))
        - file.links.contains(this.file.name)
    - type != "Documentation"
formulas:
  Date: date(file.properties["date"]).format("YY.MM-DD")
  Links: file.backlinks.length+file.links.length
views:
  - type: table
    name: Total
    order: [formula.Date, file.name, formula.Links]
    sort:
      - property: formula.Date
        direction: DESC
  - type: table
    name: Lectures
    filters:
      and:
        - type == "Lecture"
    order: [file.name, type, topics]
"#;

    #[test]
    fn evaluates_the_users_topic_base() {
        let d = tempfile::tempdir().unwrap();
        let w = |p: &str, s: &str| {
            let p = d.path().join(p);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, s).unwrap();
        };
        w("notes/Condensed Matter.md", "# CM\n![[topic.base]]\n");
        w("notes/l1.md", "---\ntype: Lecture\ndate: 2025-02-03\ntopics:\n  - \"[[Condensed Matter]]\"\n---\nbody\n");
        w("notes/l2.md", "---\ntype: subtopic\ndate: 2025-03-01\n---\nsee [[Condensed Matter]]\n");
        w("notes/doc.md", "---\ntype: Documentation\ntopics: [\"[[Condensed Matter]]\"]\n---\n");
        w("templates/t.md", "---\ntopics: [\"[[Condensed Matter]]\"]\n---\n");
        w("notes/other.md", "nothing\n");
        let r = evaluate(d.path(), &Config::default(), TOPIC, Some("notes/Condensed Matter.md"));
        assert_eq!(r.error, None);
        let total = &r.views[0];
        let names: Vec<String> = total.rows.iter().map(|r| r.path.clone()).collect();
        assert_eq!(names, vec!["notes/l2.md", "notes/l1.md"], "filtered, sorted by date desc");
        // the view says its sort and filter, for the editor
        assert_eq!(total.sort, vec![crate::api::SortKey { property: "formula.Date".into(), direction: crate::api::SortDir::Desc }]);
        assert_eq!(total.columns.iter().map(|c| c.label.as_str()).collect::<Vec<_>>(), vec!["Date", "Name", "Links"]);
        assert!(matches!(&total.rows[0].cells[0], BaseCell::Text { value } if value == "25.03-01"));
        assert!(matches!(&total.rows[1].cells[2], BaseCell::Num { value } if *value == 1.0));
        let lectures = &r.views[1];
        assert_eq!(lectures.count, 1);
        assert!(matches!(&lectures.rows[0].cells[2], BaseCell::List { items }
            if matches!(&items[0], BaseCell::Link { text, path } if text == "Condensed Matter" && path.as_deref() == Some("notes/Condensed Matter.md"))));
        assert_eq!(lectures.columns[1].key.as_deref(), Some("type"));
    }

    #[test]
    fn a_property_named_like_a_function_is_still_a_property() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.md"), "---\ndate: 2025-02-01\n---\n").unwrap();
        std::fs::write(d.path().join("b.md"), "---\ndate: 2025-04-01\n---\n").unwrap();
        let src = "views:\n  - type: table\n    filters:\n      and:\n        - date < \"2025-03-01\"\n";
        let r = evaluate(d.path(), &Config::default(), src, None);
        assert_eq!(r.views[0].rows.iter().map(|r| r.path.as_str()).collect::<Vec<_>>(), vec!["a.md"]);
    }

    #[test]
    fn summaries_and_card_pictures() {
        let d = tempfile::tempdir().unwrap();
        let w = |n: &str, s: &str| std::fs::write(d.path().join(n), s).unwrap();
        w("a.md", "---\nprice: 3\ncover: \"[[a.png]]\"\n---\n");
        w("b.md", "---\nprice: 5\ncover: https://example.org/b.jpg\n---\n");
        w("c.md", "---\nprice: 0\ncover: \"![[c.jpg]]\"\n---\n");
        w("a.png", "");
        w("c.jpg", "");
        let src = "views:\n  - type: cards\n    order: [file.name, price]\n    image: note.cover\n    summaries:\n      note.price: Sum\n      file.name: Nope\n";
        let v = &evaluate(d.path(), &Config::default(), src, None).views[0];
        let s = v.columns[1].summary.as_ref().unwrap();
        assert_eq!((s.kind, s.value.as_str()), (SummaryKind::Sum, "8"));
        assert!(v.columns[0].summary.is_none(), "an unknown summary is left out");
        let pics: Vec<_> = v.rows.iter().map(|r| r.image.as_deref()).collect();
        assert_eq!(pics, [Some("a.png"), Some("https://example.org/b.jpg"), Some("c.jpg")], "a link, an address, an embed");
    }

    #[test]
    fn a_formula_uses_another_whatever_their_names_and_links_resolve_from_the_row() {
        let d = tempfile::tempdir().unwrap();
        let w = |p: &str, s: &str| {
            let p = d.path().join(p);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, s).unwrap();
        };
        w("a/deep/x.md", "");
        w("z/x.md", "");
        w("z/row.md", "---\nprice: 4\nup: \"[[x]]\"\n---\n");
        let src = "formulas:\n  a: formula.z * 2\n  z: price + 1\nviews:\n  - type: table\n    filters: 'file.name == \"row\"'\n    order: [formula.a, up]\n";
        let r = evaluate(d.path(), &Config::default(), src, None);
        let row = &r.views[0].rows[0];
        assert!(matches!(&row.cells[0], BaseCell::Num { value } if *value == 10.0), "{:?}", row.cells[0]);
        assert!(matches!(&row.cells[1], BaseCell::Link { path, .. } if path.as_deref() == Some("z/x.md")), "the row's own folder: {:?}", row.cells[1]);
    }

    #[test]
    fn property_kinds_follow_most_values() {
        let d = tempfile::tempdir().unwrap();
        let w = |n: &str, s: &str| std::fs::write(d.path().join(n), s).unwrap();
        w("a.md", "---\ndue: 2025-02-01\nprio: 2\ndone: true\ntags: [x]\nup: \"[[b]]\"\nsee: [\"[[a]]\"]\nat: 2025-02-01 10:30\n---\n");
        w("b.md", "---\ndue: 2025-03-01\nprio: high\nnote: hi\nlist: [1, 2]\n---\n");
        w("c.md", "---\nprio: 3\ndue:\n---\n");
        let r = evaluate(d.path(), &Config::default(), "views: [{type: table}]", None);
        let k = |p: &str| r.kinds.get(p).copied();
        use PropertyKind as K;
        assert_eq!(
            [k("due"), k("prio"), k("done"), k("tags"), k("up"), k("see"), k("at"), k("note"), k("list")],
            [Some(K::Date), Some(K::Number), Some(K::Bool), Some(K::Tags), Some(K::Link), Some(K::Links), Some(K::Datetime), Some(K::Text), Some(K::List)]
        );
    }

    #[test]
    fn file_tags_are_every_tag_of_the_note_as_in_obsidian() {
        let d = tempfile::tempdir().unwrap();
        let w = |n: &str, s: &str| std::fs::write(d.path().join(n), s).unwrap();
        w("a.md", "---\ntags: [Physics]\n---\nsome #inline/nested words, #physics again\n");
        w("b.md", "nothing\n\n```pdf-marks\nm-0000000a postit p1 {\"version\":1,\"at\":[1,2],\"text\":\"#question\",\"tags\":[\"question\"]}\n```\n");
        w("c.md", "no tags\n");
        let src = "filters: 'file.hasTag(\"inline\") || file.hasTag(\"question\")'\nviews:\n  - type: table\n    order: [file.name, file.tags]\n";
        let v = &evaluate(d.path(), &Config::default(), src, None).views[0];
        let paths: Vec<&str> = v.rows.iter().map(|r| r.path.as_str()).collect();
        assert_eq!(paths, ["a.md", "b.md"], "a by its inline tag, b by its PDF mark's tag");
        let tags = format!("{:?}", v.rows[0].cells[1]);
        assert!(tags.contains("\"Physics\"") && tags.contains("\"inline/nested\"") && !tags.contains("\"physics\""), "the property as written, no duplicate: {tags}");
    }

    #[test]
    fn calendar_and_timeline_views_surface_date_columns_and_default_formula() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("a.md"), "---\ndue: 2026-11-20\n---\n").unwrap();
        std::fs::write(d.path().join("b.md"), "---\nstatus: draft\n---\n").unwrap();
        let src = "formulas:\n  Effective: default(due, \"2026-12-01\")\nviews:\n  - type: calendar\n    name: Schedule\n    dateProperty: due\n    order: [file.name, formula.Effective]\n  - type: timeline\n    name: Roadmap\n";
        let r = evaluate(d.path(), &Config::default(), src, None);
        assert_eq!(r.error, None);
        let cal = &r.views[0];
        assert_eq!(cal.kind, "calendar");
        assert!(cal.columns.iter().any(|c| c.id == "due") && cal.columns.iter().any(|c| c.id == "file.mtime"));
        let row_b = cal.rows.iter().find(|row| row.path == "b.md").unwrap();
        let eff_idx = cal.columns.iter().position(|c| c.id == "formula.Effective").unwrap();
        assert!(matches!(&row_b.cells[eff_idx], BaseCell::Text { value } if value == "2026-12-01"));
        assert_eq!(r.views[1].kind, "timeline");
    }

    #[test]
    fn a_broken_base_reports_instead_of_failing() {
        let d = tempfile::tempdir().unwrap();
        let r = evaluate(d.path(), &Config::default(), "views: [oops", None);
        assert!(r.error.is_some() && r.views.is_empty());
    }

    #[test]
    fn rollup_columns_and_rollup_expressions_aggregate_linked_notes() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(
            d.path().join("Alpha.md"),
            "---\ntype: project\ntasks:\n  - '[[Task 1]]'\n  - '[[Task 2]]'\n---\n",
        )
        .unwrap();
        std::fs::write(d.path().join("Task 1.md"), "---\ntype: task\nhours: 3\ndone: true\nstatus: Done\n---\n").unwrap();
        std::fs::write(d.path().join("Task 2.md"), "---\ntype: task\nhours: 7\ndone: false\nstatus: In progress\n---\n").unwrap();
        let src = r#"filters: 'type == "project"'
formulas:
  AvgHours: rollup(tasks, "hours", "Average")
  UniqueStates: rollup("tasks", "status", "Unique")
properties:
  tasks:
    back_relation: project
  total_hours:
    displayName: Total Hours
    rollup:
      relation: tasks
      property: hours
      summary: Sum
  done_tasks:
    rollup:
      relation: tasks
      property: done
      summary: Checked
views:
  - type: table
    order: [file.name, tasks, total_hours, done_tasks, formula.AvgHours, formula.UniqueStates]
"#;
        let r = evaluate(d.path(), &Config::default(), src, None);
        assert_eq!(r.error, None);
        let v = &r.views[0];
        assert_eq!(v.columns[1].back_relation.as_deref(), Some("project"));
        assert!(v.columns[2].key.is_none() && v.columns[2].rollup.is_some(), "rollup columns are computed/read-only");
        let cells = &v.rows[0].cells;
        assert!(matches!(&cells[2], BaseCell::Num { value } if *value == 10.0), "{:?}", cells[2]);
        assert!(matches!(&cells[3], BaseCell::Num { value } if *value == 1.0), "{:?}", cells[3]);
        assert!(matches!(&cells[4], BaseCell::Num { value } if *value == 5.0), "{:?}", cells[4]);
        assert!(matches!(&cells[5], BaseCell::Num { value } if *value == 2.0), "{:?}", cells[5]);
    }

    #[test]
    fn upstream_status_file_field_and_formulas_surface_stale_and_changed() {
        let d = tempfile::tempdir().unwrap();
        let w = |n: &str, s: &str| std::fs::write(d.path().join(n), s).unwrap();
        w("Lemma.md", "---\nstatus: stale\nupdated: 2026-10-01\n---\n");
        w("Bridge.md", "---\nstatus: accepted\nupdated: 2026-10-02\ndepends_on: \"[[Lemma]]\"\n---\n");
        w("Theorem.md", "---\ntype: claim\nstatus: accepted\naccepted_date: 2026-10-05\ndepends_on: \"[[Bridge]]\"\n---\n");
        w("Units.md", "---\ntype: conventions\nupdated: 2026-10-20\n---\n");
        w("Corollary.md", "---\ntype: claim\nstatus: accepted\nupdated: 2026-10-10\nconventions: \"[[Units]]\"\n---\n");
        w("Fresh.md", "---\ntype: claim\nstatus: accepted\nupdated: 2026-10-25\nconventions: \"[[Units]]\"\n---\n");

        let src = r#"filters: 'type == "claim"'
formulas:
  Status: upstreamStatus()
  NeedsReview: isUpstreamStale()
views:
  - type: table
    name: All
    order: [file.name, file.upstreamStatus, file.upstream_status, formula.Status, formula.NeedsReview]
    sort:
      - property: file.name
        direction: ASC
  - type: table
    name: Flagged
    filters: 'isUpstreamStale()'
    order: [file.name, file.upstreamStatus]
"#;
        let r = evaluate(d.path(), &Config::default(), src, None);
        assert_eq!(r.error, None);
        let all = &r.views[0];
        let by_path = |p: &str| all.rows.iter().find(|row| row.path == p).unwrap();
        let cor = &by_path("Corollary.md").cells;
        assert!(matches!(&cor[1], BaseCell::Text { value } if value == "Upstream changed"), "{cor:?}");
        assert!(matches!(&cor[2], BaseCell::Text { value } if value == "Upstream changed"), "{cor:?}");
        assert!(matches!(&cor[3], BaseCell::Text { value } if value == "Upstream changed"), "{cor:?}");
        assert!(matches!(&cor[4], BaseCell::Bool { value: true }), "{cor:?}");

        let fresh = &by_path("Fresh.md").cells;
        assert!(matches!(&fresh[1], BaseCell::Text { value } if value.is_empty()), "{fresh:?}");
        assert!(matches!(&fresh[4], BaseCell::Bool { value: false }), "{fresh:?}");

        let thm = &by_path("Theorem.md").cells;
        assert!(matches!(&thm[1], BaseCell::Text { value } if value == "Upstream stale"), "{thm:?}");
        assert!(matches!(&thm[4], BaseCell::Bool { value: true }), "{thm:?}");

        let flagged: Vec<&str> = r.views[1].rows.iter().map(|row| row.path.as_str()).collect();
        assert_eq!(flagged.len(), 2);
        assert!(flagged.contains(&"Corollary.md") && flagged.contains(&"Theorem.md"));
    }
}
