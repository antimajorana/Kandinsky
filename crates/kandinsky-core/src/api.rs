//! Every JSON shape on the wire. ts-rs mirrors these into `ui/src/lib/gen/` on `cargo test`,
//! so a UI/core mismatch fails the UI typecheck instead of failing at runtime.
use crate::config::Config;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Modification time in milliseconds since the Unix epoch (fits a JS number exactly).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Mtime(#[ts(type = "number")] pub u64);

impl Mtime {
    pub fn of(meta: &std::fs::Metadata) -> std::io::Result<Self> {
        let t = meta.modified()?;
        let ms = t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
        Ok(Self(ms))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct WorkspaceInfo {
    pub root: String,
    pub name: String,
    pub config: Config,
}

/// One plugin's answer to a search of the vault (`GET /api/search/plugins`, a tool with `on = "search"`).
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PluginHits {
    pub plugin: String,
    pub name: String,
    pub hits: Vec<PluginHit>,
}

/// One thing a plugin found: what the row shows, and the plugin tool that opens it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PluginHit {
    pub title: String,
    #[serde(default)]
    pub detail: Option<String>,
    #[serde(default)]
    pub date: Option<String>,
    #[serde(default)]
    pub open: PluginOpen,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PluginOpen {
    pub tool: String,
    #[ts(type = "Record<string, unknown>")]
    #[serde(default)]
    pub args: serde_json::Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum EntryKind {
    Dir,
    File,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TreeEntry {
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
    /// On the ignore list: shown dimmed, skipped by search/tasks/watcher.
    pub ignored: bool,
    /// Bytes (files only): the explorer's Size column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub size: Option<u64>,
    /// Last change, seconds since 1970: the explorer's Modified column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional, type = "number")]
    pub modified: Option<i64>,
    /// A folder's own note (`<folder>/<folder>.md`): the tree shows the folder as that note.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub note: Option<String>,
    /// A note with `shown: false`: a companion the tree hides unless asked (docs/design/DESIGN-shared-notes.md).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(optional, as = "Option<bool>")]
    pub unshown: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PathQuery {
    #[serde(default)]
    #[ts(optional)]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FileText {
    pub path: String,
    pub text: String,
    pub mtime: Mtime,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FileWrite {
    pub path: String,
    pub text: String,
    /// The mtime the client last read; a mismatch on disk → 409 instead of clobbering.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub base_mtime: Option<Mtime>,
    /// Write only if there is no such file yet (a plugin's `createFile`): an existing one is left as it is and the
    /// answer says `written: false` — a 200, so a browser logs no error. Not together with `base_mtime`.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub only_new: bool,
    /// The writer holds the note open (an editor): a template this save brings (template_apply.rs, a property set) is
    /// answered as text for it to apply as its own change, not written by the core.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub apply_here: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FileWritten {
    pub mtime: Mtime,
    /// False only for an `only_new` write that found the file there (`mtime` is then the existing file's).
    pub written: bool,
    /// A template this save brought (a property set to a value a template applies to): merged by the core, or, for a
    /// writer that applies it itself (`apply_here`), with the merged `text`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub template: Option<TemplateMerged>,
}

/// A template merged into a note (docs/design/DESIGN-templates-automation.md): which, what it added, and the note's
/// text after it when the caller applies it itself.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TemplateMerged {
    pub template: String,
    /// In words, for the notice: `course`, `tags: lecture`, `## Summary`.
    pub added: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub text: Option<String>,
    /// "Insert template": the template's body, filled in, for the editor to put at the cursor (only its properties
    /// were merged into `text`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub body: Option<String>,
    /// A save's answer whose `text` carries a .base automation's property edits, which the core also wrote into the
    /// file (`mtime` is that write's): the file then differs from what was sent, so a copy typed into since must merge it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub automation: bool,
}

/// `POST /api/note/merge-template`: `template` merged into `text`, the note at `path` as it is in an editor now;
/// `at_cursor`: only its properties merged, its body answered apart ("Insert template").
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct MergeTemplate {
    pub path: String,
    pub template: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    pub at_cursor: bool,
}

/// `POST /api/note/export-pdf`: export a Markdown note to PDF bytes.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NoteExportPdfRequest {
    pub path: String,
}

/// Body of every non-2xx `/api` response. `mtime` is set on 409 (current on-disk mtime, if any).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ApiError {
    pub error: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub mtime: Option<Mtime>,
}

/// A file Today shows (focus, log): `text` is null when the file does not exist yet.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DocSlot {
    pub path: String,
    pub text: Option<String>,
}

/// A text hit at a 1-based line (open tasks, search lines).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LineHit {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Commit {
    pub hash: String,
    pub subject: String,
    /// Commit time, ms since epoch.
    pub time: Mtime,
    pub by: CommitBy,
    /// The agent's name ("Claude") when `by` is `agent`.
    #[serde(default)]
    #[ts(optional)]
    pub agent: Option<String>,
    pub kind: CommitKind,
    /// Number of files the commit touches.
    pub files: u32,
}

/// Who made a commit: one of an agent plugin's `commit_marks` (its trailer, its author) means that agent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CommitBy {
    You,
    /// An AI agent a plugin declares (its `commit_marks` matched): which one is in `agent`.
    Agent,
}

/// Housekeeping = touches only files that record other work (HISTORY.md, session logs, HTML views).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CommitKind {
    Work,
    Housekeeping,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CommitDetail {
    /// Full hash.
    pub hash: String,
    pub subject: String,
    pub body: String,
    pub author: String,
    pub time: Mtime,
    pub by: CommitBy,
    /// The agent's name ("Claude") when `by` is `agent`.
    #[serde(default)]
    #[ts(optional)]
    pub agent: Option<String>,
    pub kind: CommitKind,
    pub files: Vec<FileStat>,
    pub patch: Patch,
}

/// `added`/`removed` are null for binary files.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FileStat {
    pub path: String,
    pub added: Option<u32>,
    pub removed: Option<u32>,
}

/// One commit as `git blame` names it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BlameCommit {
    pub author: String,
    /// Unix seconds (author time).
    #[ts(type = "number")]
    pub time: i64,
    pub summary: String,
}

/// `GET /api/git/blame?path=`: who last changed each line. `lines[i]` is the commit of line i+1 (a full hash; all zeros:
/// not committed yet), `commits` each one once. Empty outside a repository or for a file git does not track.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Blame {
    pub commits: std::collections::BTreeMap<String, BlameCommit>,
    pub lines: Vec<String>,
}

/// Unified diff text, cut at 1 MB (`truncated`).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Patch {
    pub patch: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Change {
    Added,
    Modified,
    Deleted,
    Renamed,
    Untracked,
    Conflicted,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct StatusEntry {
    pub path: String,
    /// Source path of a rename.
    pub orig: Option<String>,
    /// Index vs HEAD.
    pub staged: Option<Change>,
    /// Working tree vs index (untracked and conflicted live here).
    pub unstaged: Option<Change>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum GitRepo {
    Repo,
    /// The workspace is not a git repository.
    Outside,
    /// git is not installed on this computer.
    NoGit,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitStatus {
    /// Outside a repository, or without git on this computer, everything else is empty — said, not an error
    pub repo: GitRepo,
    pub branch: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub entries: Vec<StatusEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitLogQuery {
    #[serde(default)]
    #[ts(optional)]
    pub skip: Option<u32>,
    #[serde(default)]
    #[ts(optional)]
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct HashQuery {
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitDiffQuery {
    pub path: String,
    #[serde(default)]
    #[ts(optional)]
    pub staged: Option<bool>,
}

/// Discard unstaged changes (POST /api/git/discard).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitDiscardRequest {
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitDiscarded {
    /// Where the discarded text was copied (workspace-relative).
    pub kept: String,
}

/// One hunk to the index or the working tree (POST /api/git/apply).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitApplyRequest {
    /// A unified diff: the file header and the hunk(s).
    pub patch: String,
    /// To the index (stage / unstage) rather than the working tree.
    pub cached: bool,
    /// Apply in reverse (unstage, discard).
    pub reverse: bool,
}

/// Pull / push result (POST /api/git/pull, /api/git/push): git's last line.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitSynced {
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitStageRequest {
    pub paths: Vec<String>,
    /// true = stage, false = unstage.
    pub stage: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitCommitRequest {
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GitCommitted {
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Changed {
    pub path: String,
    pub mtime: Mtime,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Activity {
    pub commits: Vec<Commit>,
    pub changed: Vec<Changed>,
    /// Files made today or yesterday, newest first — mail left out (it has its own list).
    pub created: Vec<Created>,
}

/// `GET /api/activity?day=`: what was made on a day and what else changed (the Activity card, a day's log).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DayActivity {
    /// `YYYY-MM-DD`
    pub day: String,
    pub created: Vec<Created>,
    pub changed: Vec<Changed>,
}

/// Where a file's "made" time comes from, most trusted first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum MadeBy {
    Property,
    Git,
    Disk,
}

/// `GET /api/file/made?path=`: when a file was made and last changed.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Made {
    #[ts(type = "number")]
    pub made: u64,
    pub day_only: bool,
    pub by: MadeBy,
    #[ts(type = "number")]
    pub changed: u64,
}

/// A file by when it was made (its creation time, not its last change).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Created {
    pub path: String,
    /// ms since 1970
    #[ts(type = "number")]
    pub created: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Today {
    /// Local date, `YYYY-MM-DD`.
    pub date: String,
    pub focus: DocSlot,
    pub log: DocSlot,
    pub tasks: Vec<LineHit>,
    pub activity: Activity,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CaptureRequest {
    pub text: String,
    /// Capture into another vault than this server's: the path of one of the known vaults (the
    /// quick-capture window's chooser). Written straight into that vault's files.
    #[serde(default)]
    #[ts(optional)]
    pub vault: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CaptureResult {
    pub path: String,
    /// 1-based line of the new bullet (log mode) or of the captured text (note mode).
    pub line: u32,
    /// The bullet as written (log mode), for `POST /api/capture/undo`; none when the capture is a note of its own.
    #[serde(default)]
    pub source: Option<String>,
}

/// `POST /api/capture/undo`: a capture just made, taken back, if it is still as it was written ([`CaptureResult`]).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CaptureUndo {
    pub path: String,
    pub line: u32,
    #[serde(default)]
    pub source: Option<String>,
}

/// What became of a capture (captures.rs), read from its file: the box, a `→ [[note]]`, a note's properties.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CaptureState {
    /// Not triaged yet: a plain `- HH:MM …` line, or an inbox note with no `review: done`.
    Open,
    /// An open task (`- [ ] …`).
    Task,
    /// A ticked box (`[x]`, or any status but ` ` and `-`).
    Done,
    /// Filed into a note: `… → [[note]]`, or a note's `filed:`.
    Filed,
    /// Seen and let go: `[-]` (Obsidian Tasks' cancelled), or a note's `review: done`.
    Dismissed,
}

/// Where a capture lives.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CaptureKind {
    /// A line of a day's log.
    Line,
    /// A note of the inbox folder (`[notes] capture = "note"`).
    Note,
}

/// One capture, as `GET /api/captures` lists it.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CaptureItem {
    pub kind: CaptureKind,
    pub path: String,
    /// 1-based line in `path`; 0 for a note.
    pub line: u32,
    /// YYYY-MM-DD: the log's day, a note's `created:` (else its file time).
    pub day: String,
    /// HH:MM when the line has its time.
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
    /// What was captured: the line without box, time and filing link; a note's first line.
    pub text: String,
    pub state: CaptureState,
    /// The note it was filed into (its name, as the link says).
    #[ts(optional)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub filed: Option<String>,
    /// The whole line as read, sent back with a triage so an edited line is never overwritten ("" for a note).
    pub source: String,
    /// The pictures it embeds (`![[x.png]]`, `![](x.png)`) on its line, the lines under it or in its note: link targets
    /// as written, resolved from `path`'s folder.
    #[serde(default)]
    pub pictures: Vec<String>,
}

/// `GET /api/captures`.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CaptureList {
    /// Newest first, at most `captures::MAX_LISTED`.
    pub items: Vec<CaptureItem>,
    /// How many are still open (all of them, listed or not).
    pub open: u32,
    pub total: u32,
}

/// One triage answer.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[ts(export)]
pub enum TriageAction {
    /// Make it an open task (`- [ ] HH:MM …`).
    Task,
    /// Tick it (a task ticks as every tick does).
    Done,
    Dismiss,
    /// Back to an untriaged capture: the box and the filing link taken off.
    Reopen,
    /// Add it to the note at `note` (a vault path, made when missing) and link the capture to it.
    File { note: String },
    /// Link the capture to the note at `note` (a vault path, already there: the note the catalog made of it) without
    /// copying the capture into it.
    Link { note: String },
    /// Take it out: a log's line and the lines under it leave the log (kept as a file in `.kandinsky/trash/`), a note of the
    /// inbox goes to `.kandinsky/trash/`.
    Delete,
}

/// `POST /api/captures/triage`.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TriageRequest {
    pub path: String,
    pub line: u32,
    /// The line as the view read it ([`CaptureItem::source`]).
    #[serde(default)]
    pub source: String,
    pub action: TriageAction,
}

/// `POST /api/log/today`: today's log, made from the log template when it was not there yet.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TodayLog {
    pub path: String,
    /// made by this call (the plugins' `on = "log"` tools then run: the weather of the day)
    pub created: bool,
}

/// `POST /api/note/new`: a new note, optionally from a template (`{{date}}`, `{{time}}`, `{{title}}`
/// filled in) and with `text` appended. Never replaces a file: a taken name gets a number.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NewNote {
    /// A file name in the templates folder, without `.md`.
    #[serde(default)]
    #[ts(optional)]
    pub template: Option<String>,
    /// The note's name (and `{{title}}`); empty = named by date and time.
    pub title: String,
    /// The folder it must go to. Without it the place is decided in order: the template's
    /// `create_in:`, then `near`, then `[notes] dir`.
    #[serde(default)]
    #[ts(optional)]
    pub dir: Option<String>,
    /// The folder of the note the user was in: a new note goes beside it unless its template says where.
    #[serde(default)]
    #[ts(optional)]
    pub near: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub text: Option<String>,
    /// Answers to the template's `{{prompt:…}}` questions and any other `{{name}}` it uses.
    #[serde(default)]
    #[ts(optional, type = "Record<string, unknown>")]
    pub values: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NewNoteResult {
    pub path: String,
    /// 1-based last line (where to put the caret).
    pub line: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SearchQuery {
    #[serde(default)]
    pub q: String,
    /// Match case exactly (default: smart case — case-insensitive unless the query has capitals).
    #[serde(default)]
    pub case: bool,
    /// Whole words only.
    #[serde(default)]
    pub word: bool,
    /// The query is a regular expression (default: literal text).
    #[serde(default)]
    pub regex: bool,
    /// Also search the agent's own files (`editor.index_exclude`); they are left out by default.
    #[serde(default)]
    pub agent: bool,
    /// Only the text of the vault's PDFs, not the files (without it both, the PDFs' hits after the files').
    #[serde(default)]
    pub pdf: bool,
    /// Read every text file, not only the notes (code, logs, a run's outputs, data): off by default.
    #[serde(default)]
    pub all: bool,
    /// Only the names (files matched by name), no file read: answered at once, before the lines.
    #[serde(default)]
    pub names: bool,
    /// Search lane id: a newer search in the same lane cancels earlier scans.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub lane: Option<String>,
}

/// Replace across files (POST /api/replace): the search options plus the replacement.
#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export)]
pub struct ReplaceRequest {
    pub q: String,
    pub with: String,
    #[serde(default)]
    pub case: bool,
    #[serde(default)]
    pub word: bool,
    #[serde(default)]
    pub regex: bool,
    #[serde(default)]
    pub agent: bool,
    #[serde(default)]
    pub all: bool,
    /// Only these files (the ones the user left ticked); all matching files when absent.
    #[serde(default)]
    #[ts(optional)]
    pub only: Option<Vec<String>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ReplaceResult {
    pub files: Vec<String>,
    pub replacements: u32,
}

/// A tag and how many notes carry it or a tag nested under it (GET /api/tags).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TagCount {
    pub tag: String,
    pub notes: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SearchResults {
    /// The files whose name or title matches, best first.
    pub files: Vec<String>,
    /// Matching lines, grouped by file, the files ranked (search.rs `rank`); a few per file.
    pub lines: Vec<LineHit>,
    /// Every file in `lines` with how many lines match in it (more than are listed).
    #[serde(default)]
    pub counts: std::collections::BTreeMap<String, u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CommandSource {
    Builtin,
    Script,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CommandInfo {
    pub id: String,
    pub title: String,
    /// Workspace scripts: the manifest file and who added it (git), so the user sees which
    /// recurring jobs Claude turned into commands and which are their own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub origin: Option<CommandOrigin>,
    /// Default keybinding, e.g. `Super+C`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub keys: Option<String>,
    pub source: CommandSource,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub description: Option<String>,
    /// Required arguments (a path, a text…): not runnable bare from the palette or a shortcut.
    #[serde(default)]
    pub needs_args: bool,
    /// Scripts that run by themselves (`daily 03:00`, `every 2h`…), and how the last run went.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub schedule: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_run: Option<ScheduledRun>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ScheduledRun {
    pub time: Mtime,
    pub ok: bool,
    /// The last output line, or the error.
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CommandOrigin {
    pub by: CommitBy,
    /// The agent's name ("Claude") when `by` is `agent`.
    #[serde(default)]
    #[ts(optional)]
    pub agent: Option<String>,
    pub time: Mtime,
}

/// `POST /api/commands`: a new workspace script command (`.kandinsky/commands/<id>.toml`).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NewCommand {
    /// File name / command id; derived from the title when empty.
    #[serde(default)]
    pub id: String,
    pub title: String,
    /// Shell command line, run with `sh -c` in the workspace root.
    pub run: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
    /// Optional: `daily 03:00`, `every 2h`…
    #[serde(default)]
    pub schedule: Option<String>,
}

/// `.kandinsky/keys.toml`: command id → chord (`""` = unbound). Overrides every default.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Keymap {
    pub keys: std::collections::BTreeMap<String, String>,
}

/// `PUT /api/keys`: set (`keys: Some`) or reset to the default (`None`) one binding.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct KeyBinding {
    pub id: String,
    pub keys: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CmdRequest {
    #[serde(default = "empty_args")]
    #[ts(type = "Record<string, unknown>")]
    pub args: serde_json::Value,
}

fn empty_args() -> serde_json::Value {
    serde_json::Value::Object(Default::default())
}

/// `{ok:true, result}` or `{ok:false, error}`. Build it only via [`CmdResponse::from_result`],
/// which keeps `ok` consistent with the variant.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export)]
pub enum CmdResponse {
    Ok {
        #[ts(type = "true")]
        ok: bool,
        #[ts(type = "unknown")]
        result: serde_json::Value,
    },
    Err {
        #[ts(type = "false")]
        ok: bool,
        error: String,
    },
}

impl CmdResponse {
    pub fn from_result(r: &crate::Result<serde_json::Value>) -> Self {
        match r {
            Ok(result) => Self::Ok { ok: true, result: result.clone() },
            Err(e) => Self::Err { ok: false, error: e.to_string() },
        }
    }
}

/// Where `focus` moves the UI. Pane kinds the UI can raise without extra arguments.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum FocusPane {
    Today,
    Files,
    Search,
    Commands,
    Terminal,
    Claude,
    Editor,
}

/// How much a notice matters (Apprise's types): a failure reaches the system even while Kandinsky is being looked at.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum NoticeLevel {
    #[default]
    Info,
    Success,
    Warning,
    Failure,
}

/// What a notice says, and what delivery to the system needs (docs/design/DESIGN-notifications.md): everything past
/// the title is optional, so a producer says only what it knows.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Notice {
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub body: Option<String>,
    /// Who says it: `kandinsky`, a plugin's id, a notifications source (the system's group, a mute's key).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub source: Option<String>,
    /// None: info.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub level: Option<NoticeLevel>,
    /// A vault path or an address opened by a click on the system notification.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub open: Option<String>,
    /// A later notice with the same id replaces the earlier one ("3 new mails" updated, never stacked), and
    /// `Event::Withdraw` with it takes it away.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub id: Option<String>,
    /// Buttons on the notification (`kandinsky:*` internal actions or plugin action ids).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    #[ts(as = "Option<Vec<NoticeAction>>", optional)]
    pub actions: Vec<NoticeAction>,
    /// What the notice is about (`<path>#^<block id>`), so ending it withdraws every notice about it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub subject: Option<String>,
}

/// One button of a notice: the id its press is answered by, and the words on it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NoticeAction {
    pub id: String,
    pub label: String,
}

impl NoticeAction {
    pub const OPEN: &'static str = "kandinsky:open";
    pub const DISMISSED: &'static str = "kandinsky:dismissed";

    pub fn new(id: impl Into<String>, label: impl Into<String>) -> Self {
        Self { id: id.into(), label: label.into() }
    }

    pub fn snooze(minutes: u32) -> Self {
        Self::new(format!("kandinsky:snooze:{minutes}"), format!("Snooze {minutes} min"))
    }
}

impl Notice {
    pub fn new(title: impl Into<String>) -> Self {
        Self { title: title.into(), ..Self::default() }
    }
    pub fn body(mut self, body: impl Into<String>) -> Self {
        self.body = Some(body.into());
        self
    }
    pub fn source(mut self, source: impl Into<String>) -> Self {
        self.source = Some(source.into());
        self
    }
    pub fn level(mut self, level: NoticeLevel) -> Self {
        self.level = Some(level);
        self
    }
    pub fn open(mut self, open: impl Into<String>) -> Self {
        self.open = Some(open.into());
        self
    }
    pub fn id(mut self, id: impl Into<String>) -> Self {
        self.id = Some(id.into());
        self
    }
    pub fn action(mut self, action: NoticeAction) -> Self {
        self.actions.push(action);
        self
    }
    pub fn subject(mut self, subject: impl Into<String>) -> Self {
        self.subject = Some(subject.into());
        self
    }
    pub fn withdrawn_by(&self, id: &str) -> bool {
        self.id.as_deref() == Some(id) || self.subject.as_deref() == Some(id)
    }
}

/// `POST /api/notices/action`: a button of a notice pressed on a page.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NoticePress {
    pub action: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub notice: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub open: Option<String>,
}

/// Server → client messages on `WS /api/events`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "lowercase")]
#[ts(export)]
pub enum Event {
    /// Workspace-relative paths that changed on disk (debounced). None at all: anything may have changed (the page
    /// fell behind the bus and missed events), so every listener looks again.
    Fs {
        paths: Vec<String>,
    },
    /// The paths of an `fs` batch that no longer exist (deleted, or the old name of a move), sent just before
    /// it: a client that skips rewrites of files it already knows still sees removals.
    Gone {
        paths: Vec<String>,
    },
    Open {
        path: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        line: Option<u32>,
    },
    /// A notice: a toast on every open page, and a system notification when nobody is looking (notify.rs).
    Notify(Notice),
    Withdraw {
        id: String,
    },
    Focus {
        pane: FocusPane,
    },
    /// A sign-in window of the desktop app reached its return address (`kandinsky.signIn`): the whole
    /// address, carrying the provider's `code` or `error`.
    Signin {
        url: String,
    },
    /// A plugin's request met a sign-in in front of its service (`service_signin`): the page offers it.
    SigninNeeded {
        plugin: String,
        signin: crate::service_signin::Needed,
    },
    /// A sign-in to a service was kept (the desktop's sign-in window came back): plugins waiting on it may retry.
    SignedIn {
        host: String,
    },
    /// From a plugin's helper process: a line it printed without an id (`kandinsky.helper.on`), or
    /// `helper:exit` when it stopped.
    Plugin {
        plugin: String,
        event: String,
        #[ts(type = "unknown")]
        data: serde_json::Value,
    },
    /// A plugin or helper tried to execute an external binary that is not yet trusted.
    BinaryApproval(PendingBinaryApproval),
    Palette {
        command: String,
    },
}

/// Terminal presets for `WS /api/pty`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PtyPreset {
    #[default]
    Shell,
    /// An AI agent's tab: a plugin's agent (`agent`, else the `claude` agent, else the first one declared). The name
    /// stays for the layouts saved with it, from when Claude was built in.
    Claude,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PtyQuery {
    #[serde(default)]
    #[ts(as = "Option<PtyPreset>", optional)]
    pub preset: PtyPreset,
    #[serde(default)]
    #[ts(optional)]
    pub cols: Option<u16>,
    #[serde(default)]
    #[ts(optional)]
    pub rows: Option<u16>,
    /// Workspace-relative start dir; defaults to the root.
    #[serde(default)]
    #[ts(optional)]
    pub cwd: Option<String>,
    /// Run this with `sh -c` instead of the preset's program: no interactive shell (no rc files,
    /// no login banner), and the tab ends when the command does. A plugin's `terminal.open`.
    #[serde(default)]
    #[ts(optional)]
    pub command: Option<String>,
    /// An AI agent's terminal, as a plugin declares it (`<plugin>/<id>`, agent_terminals.rs).
    #[serde(default)]
    #[ts(optional)]
    pub agent: Option<String>,
    /// An agent tab's own session (a UUID kept in its saved layout): resumed when the agent has it (its
    /// `session_file`), else started under that id — so a restored tab comes back to its own conversation.
    #[serde(default)]
    #[ts(optional)]
    pub session: Option<String>,
    /// The tab's id: a socket with the key of a terminal still running (the page was reloaded) takes
    /// it over instead of starting a new one.
    #[serde(default)]
    #[ts(optional)]
    pub key: Option<String>,
}

/// Text frame client → server on `WS /api/pty`: `{"resize":[cols,rows]}`, or `"end"` when the tab
/// is closed (a socket that just drops leaves its terminal running for a reload to take over).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PtyControl {
    Resize((u16, u16)),
    End,
}

/// `.kandinsky/cache/server.json`: how the CLI and scripts find a running server.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ServerFile {
    pub port: u16,
    pub pid: u32,
    pub root: String,
    /// Where this vault's API is on that port: "" (at `/`), or `/v/<name>` on a server of several vaults.
    #[serde(default)]
    pub path: String,
}

/// What the user is looking at, as last reported by the UI — lets Claude (via `kandinsky mcp`) see
/// the current file and selection without the user pasting it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UiState {
    /// Active pane, e.g. `{kind:"editor", path:"notes/a.md"}`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub active: Option<PaneRef>,
    #[serde(default)]
    pub open: Vec<PaneRef>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub selection: Option<Selection>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub commands: Option<Vec<UiCommand>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UiCommand {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PaneRef {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub path: Option<String>,
}

/// 1-based inclusive line range plus the selected text (capped by the UI at 20 kB).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Selection {
    pub path: String,
    pub from_line: u32,
    pub to_line: u32,
    pub text: String,
}

/// Settings pane payload: the effective config plus the schema the form is generated from.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ConfigDoc {
    pub config: crate::config::Config,
    #[ts(type = "Record<string, unknown>")]
    pub schema: serde_json::Value,
    /// Every setting's default, so Settings can mark what you changed and reset it.
    pub defaults: crate::config::Config,
    /// Workspace-relative path of the file settings are written to.
    pub path: String,
}

/// Detected choices per dotted setting path (e.g. `editor.code_font` → the monospace fonts installed).
/// Separate from ConfigDoc: detection spawns processes, config reads must stay cheap.
pub type Suggestions = std::collections::BTreeMap<String, Vec<Suggestion>>;

/// A diagnostic from the UI (uncaught errors, layout self-checks) → `.kandinsky/cache/ui.log`.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UiLog {
    pub level: String,
    pub message: String,
}

/// One library entry, summarised from its note's properties: the wire shape of catalog-papers' helper (`list`), which
/// the References view reads (the fields stay in the note).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Paper {
    pub key: String,
    /// Workspace-relative folder of the entry.
    pub dir: String,
    pub title: String,
    /// Zotero item type (journalArticle, book, preprint, …).
    pub kind: String,
    /// "Last, First" as stored.
    pub authors: Vec<String>,
    pub year: Option<String>,
    pub venue: Option<String>,
    pub doi: Option<String>,
    pub arxiv: Option<String>,
    pub url: Option<String>,
    pub abstract_text: Option<String>,
    /// Zotero collections.
    pub collections: Vec<String>,
    /// Zotero tags: keywords and arXiv categories (imported automatically).
    pub tags: Vec<String>,
    /// Workspace-relative PDF, when there is one.
    pub pdf: Option<String>,
    /// When the entry joined the library (`dateAdded`, "YYYY-MM-DD hh:mm:ss"), for sorting.
    pub added: Option<String>,
    pub has_notes: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub isbn: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub volume: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub issue: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pages: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub publisher: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub edition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub series: Option<String>,
}

/// catalog-papers' `edit`: the fields the Library edits in place (the note's other properties are kept).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PaperEdit {
    pub key: String,
    pub title: String,
    /// "Last, First" each.
    pub authors: Vec<String>,
    /// A year or a full date.
    pub date: String,
    pub venue: String,
    pub collections: Vec<String>,
    pub tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub doi: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub arxiv: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub isbn: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub volume: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub issue: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pages: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub publisher: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub edition: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub series: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[serde(rename = "abstractNote")]
    #[ts(optional, rename = "abstractNote")]
    pub abstract_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PaperAdded {
    pub paper: Paper,
    /// false when the DOI / arXiv id was already in the library.
    pub created: bool,
    pub pdf: bool,
}

/// `POST /api/companion`: the companion note of a file or a folder entry (companion.rs), made when missing.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CompanionNote {
    /// Workspace-relative path of the note.
    pub path: String,
    /// Written just now.
    pub created: bool,
    /// The legacy `notes.md` it was renamed from just now.
    pub migrated_from: Option<String>,
}

/// What `POST /api/companion` is asked: a file (`books/x.pdf`) or a folder entry (`refs/papers/<key>/`), with the
/// properties and the block a new note gets (an existing note is returned as it is).
#[derive(Debug, Clone, Deserialize, TS)]
#[ts(export)]
pub struct CompanionRequest {
    pub path: String,
    #[serde(default)]
    pub title: Option<String>,
    /// In order; the vault's template's own names and values win. An object, or YAML text: a caller whose JSON sorts
    /// keys (serde_json without `preserve_order`, every plugin call relayed through the core) sends text to keep it.
    #[serde(default, deserialize_with = "mapping_or_yaml")]
    #[ts(type = "Record<string, unknown> | string")]
    pub properties: serde_yaml::Mapping,
    /// The `view` block type drawing the thing (`library.paper`); default: a PDF's viewer, or the file embedded.
    #[serde(default)]
    pub block: Option<String>,
    /// Only say which note it is, make none (a reader looking up where you are; it writes its own note when it must).
    #[serde(default)]
    pub find: bool,
}

/// A mapping given as an object or as YAML text (`CompanionRequest::properties`); either keeps its order.
fn mapping_or_yaml<'de, D: serde::Deserializer<'de>>(d: D) -> Result<serde_yaml::Mapping, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Given {
        Map(serde_yaml::Mapping),
        Text(String),
    }
    match Given::deserialize(d)? {
        Given::Map(m) => Ok(m),
        Given::Text(t) if t.trim().is_empty() => Ok(serde_yaml::Mapping::new()),
        Given::Text(t) => serde_yaml::from_str(&t).map_err(serde::de::Error::custom),
    }
}

/// `POST /api/fs/upload?path=<vault path>[&replace=true]` with the raw bytes as the body.
#[derive(Debug, Clone, Deserialize)]
pub struct UploadQuery {
    pub path: String,
    /// Write over a file already there (otherwise 409).
    #[serde(default)]
    pub replace: bool,
}

/// `POST /api/attach?note=<note path>&name=<file name>` with the raw bytes as the body. An empty `note` is a
/// capture's file: it goes beside today's log.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct AttachQuery {
    pub note: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Attached {
    /// Workspace-relative path of the saved file.
    pub path: String,
    /// What to write in the note: `![[name]]`.
    pub embed: String,
}

/// What kind of Python environment a folder is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PythonEnvKind {
    Venv,
    Conda,
}

/// A Python environment found for the vault (`python_env.rs`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PythonEnv {
    /// The environment's folder.
    pub path: String,
    /// Its interpreter.
    pub python: String,
    /// `.venv`, `sim/venv`, `conda: physics`.
    pub name: String,
    pub kind: PythonEnvKind,
}

/// `GET /api/python-envs`: the setting (`[lsp] python_env`), the folder it comes to (None: the system's Python), and
/// the environments found.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PythonEnvs {
    pub setting: String,
    pub chosen: Option<String>,
    pub found: Vec<PythonEnv>,
}

/// `GET /api/lsp`: per language, the files it covers and the server that would run (None = none).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LspServerInfo {
    pub lang: crate::lsp::LspLang,
    pub extensions: Vec<String>,
    pub command: Option<Vec<String>>,
    /// `file://` URI of the workspace root (the server's rootUri).
    #[serde(default)]
    pub root_uri: String,
}

/// `GET /api/lsp/peek?uri=&line=`: the lines around a definition the language server found outside the vault (a
/// library, the language's own stubs), shown read-only where the name was asked about.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LspPeek {
    /// The file on disk (the server's own machine).
    pub path: String,
    /// 1-based number of `lines[0]`.
    pub start: u32,
    /// 1-based line of the definition.
    pub line: u32,
    pub lines: Vec<String>,
}

/// `PUT /api/property`: set one frontmatter property of a note (a Bases cell edit).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PropertyEdit {
    #[serde(default)]
    #[ts(optional)]
    pub base: Option<String>,
    pub path: String,
    pub key: String,
    /// What the user typed; lists are comma-separated.
    pub text: String,
    /// Write a YAML list (the cell showed a list).
    #[serde(default)]
    pub list: bool,
    /// The typed value to write instead of `text` (a list whose items hold commas, a checkbox, a number); null leaves
    /// `key:` empty.
    #[serde(default)]
    #[ts(optional, type = "unknown")]
    pub value: Option<serde_json::Value>,
}

/// One cell of a Bases table, typed so the UI picks the widget.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "t", rename_all = "lowercase")]
#[ts(export)]
pub enum BaseCell {
    Null,
    Bool {
        value: bool,
    },
    Num {
        value: f64,
    },
    Text {
        value: String,
    },
    /// A note or file; `path` when it resolves in the workspace.
    Link {
        text: String,
        path: Option<String>,
    },
    Date {
        text: String,
    },
    List {
        items: Vec<BaseCell>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseColumn {
    /// `file.name`, `formula.X`, `note.X` or a bare property.
    pub id: String,
    pub label: String,
    /// Pixels, from the base's `columnSize`.
    pub width: Option<f64>,
    /// The frontmatter key behind the column (None for computed `file.*` / `formula.*`).
    pub key: Option<String>,
    /// The view's summary of the column (Obsidian's `summaries`), worked out over the rows shown.
    pub summary: Option<ColumnSummary>,
    /// Optional rich display mode from `properties.<col>.format` (`status`, `progress`, `percent`, `currency`, `url`, `email`, `phone`, `file`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub format: Option<String>,
    /// Optional currency symbol/code from `properties.<col>.currency` (`€`, `$`, `£`, …).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub currency: Option<String>,
    /// Optional target / maximum for `progress` columns from `properties.<col>.max` (default 100).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub max: Option<f64>,
    /// Optional paired property name on target notes (`properties.<col>.back_relation`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub back_relation: Option<String>,
    /// Optional rollup specification (`properties.<col>.rollup`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub rollup: Option<RollupSpec>,
}

/// A `.base` rollup property aggregating `property` across notes linked via `relation`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RollupSpec {
    #[serde(alias = "relation_prop")]
    pub relation: String,
    #[serde(alias = "target", alias = "target_prop")]
    pub property: String,
    #[serde(default, alias = "summary_kind", alias = "function", skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub summary: Option<String>,
}

/// A column's summary and its value as shown under the table.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ColumnSummary {
    pub kind: SummaryKind,
    pub value: String,
}

/// Obsidian's built-in summaries, under their names in the `.base`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum SummaryKind {
    Average,
    Median,
    Min,
    Max,
    Sum,
    Range,
    Stddev,
    Earliest,
    Latest,
    Checked,
    Unchecked,
    Empty,
    Filled,
    Unique,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseRow {
    pub path: String,
    pub cells: Vec<BaseCell>,
    /// Per column: the property's raw text for editing (lists comma-separated, `[[links]]` kept);
    /// None for computed columns.
    pub edit: Vec<Option<String>>,
    /// Per column: the property is a list in this note.
    pub is_list: Vec<bool>,
    /// Per column: the frontmatter value as written (null when missing or computed), for the cell editors.
    #[ts(type = "Array<unknown>")]
    pub values: Vec<serde_json::Value>,
    /// The row's value of the view's `groupBy` (a board column, a group of rows), as text.
    pub group: Option<String>,
    /// The card's picture (the view's `image` property): a workspace path, or a web address.
    pub image: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseView {
    pub name: String,
    /// `table` (others render as a table too, for now).
    pub kind: String,
    pub columns: Vec<BaseColumn>,
    pub rows: Vec<BaseRow>,
    /// Rows matching before `limit`.
    pub count: u32,
    /// The `groupBy` column id (a board's columns), and its frontmatter key when editable
    /// (dragging a card rewrites it).
    pub group_by: Option<String>,
    pub group_key: Option<String>,
    /// Properties the matching notes have that the view does not show, most common first.
    pub properties: Vec<String>,
    /// The view's own filter (the base's top-level one applies too), as the editor shows and edits it.
    pub filters: Option<Filter>,
    pub sort: Vec<SortKey>,
    /// The property whose value is each card's picture (Obsidian's cards `image`).
    pub image: Option<String>,
    /// Primary date property used by Calendar and Timeline views (`dateProperty`).
    #[serde(default)]
    #[ts(optional)]
    pub date_property: Option<String>,
    /// End date property for multi-day Calendar spans and Timeline bars (`endDateProperty`).
    #[serde(default)]
    #[ts(optional)]
    pub end_date_property: Option<String>,
    /// Relation property linking child sub-items to parent rows (`subItemsBy`).
    #[serde(default)]
    #[ts(optional)]
    pub sub_items_by: Option<String>,
    /// Relation property indicating blocking dependencies (`blockedBy`).
    #[serde(default)]
    #[ts(optional)]
    pub blocked_by: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub row_template: Option<String>,
}

/// A Base filter as Obsidian writes it: one expression (`status == "done"`, `file.hasTag("paper")`), or a group of them
/// that must all hold (`and`), any hold (`or`) or none hold (`not`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export)]
pub enum Filter {
    Expr(String),
    Group(FilterGroup),
}

/// One of `and` / `or` / `not` (Obsidian's YAML has exactly one key per group).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum FilterGroup {
    And(Vec<Filter>),
    Or(Vec<Filter>),
    Not(Vec<Filter>),
}

impl Filter {
    /// From a `.base`'s YAML. Through JSON: serde_yaml reads and writes an enum as a YAML tag (`!and`), never as the
    /// one-key mapping Obsidian writes.
    pub fn from_yaml(v: &serde_yaml::Value) -> Option<Self> {
        serde_json::to_value(v).ok().and_then(|j| serde_json::from_value(j).ok())
    }
    pub fn to_yaml(&self) -> serde_yaml::Value {
        serde_json::to_value(self).ok().and_then(|j| serde_yaml::to_value(j).ok()).unwrap_or(serde_yaml::Value::Null)
    }
}

/// One sort key of a view, as Obsidian writes it (`{property: due, direction: DESC}`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct SortKey {
    pub property: String,
    pub direction: SortDir,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "UPPERCASE")]
#[ts(export)]
pub enum SortDir {
    Asc,
    Desc,
}

/// A change to one view of a `.base` (POST /api/base/view), written back to the file.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "op", rename_all = "snake_case")]
#[ts(export)]
pub enum ViewEdit {
    Form { fields: Vec<BaseField> },
    /// Stop showing a column.
    Hide { column: String },
    /// Show a property as a column (at the end).
    Show { column: String },
    /// A new board view grouped by a property, with the current view's columns on its cards.
    Board { name: String, group_by: String },
    /// The view's own filter (none: every note the base's filter lets in).
    Filters { filters: Option<Filter> },
    /// How the rows are sorted, first key first (none: the files' order).
    Sort { sort: Vec<SortKey> },
    /// The columns shown, in this order.
    Order { columns: Vec<String> },
    Rename { name: String },
    /// A copy of the view under a new name (a table), to change without losing the first.
    Duplicate { name: String },
    /// The view goes; the base keeps at least one.
    Remove,
    /// A new empty view after this one, of a type (`table`, `cards`, `list`), showing this one's columns.
    Add { name: String, kind: String },
    /// The view's type (`table`, `cards`, `list`, `board`).
    Kind { kind: String },
    /// A column's width in pixels (Obsidian's `columnSize`); none: its natural width.
    Width { column: String, width: Option<f64> },
    /// The base's own filter, applied by every view (Obsidian's "All views" scope).
    BaseFilters { filters: Option<Filter> },
    /// A column's display name, base-wide (Obsidian's `properties: {note.x: {displayName}}`); none: the default.
    DisplayName { column: String, name: Option<String> },
    /// A column's rich display format in `properties: {note.x: {format, currency, max}}`; `format: None` resets to auto.
    ColumnFormat {
        column: String,
        #[serde(default)]
        format: Option<String>,
        #[serde(default)]
        currency: Option<String>,
        #[serde(default)]
        max: Option<f64>,
    },
    /// A column's summary under the table (Obsidian's `summaries`); none: no summary.
    Summary { column: String, summary: Option<SummaryKind> },
    /// Rows gathered by a property's value, in every view type (a board's lanes); none: not grouped.
    Group { property: Option<String> },
    /// The property holding each card's picture; none: cards without pictures.
    Image { property: Option<String> },
    /// Set or clear a bidirectional `back_relation` in `properties: {<col>: {back_relation}}`.
    BackRelation {
        column: String,
        #[serde(default)]
        back_relation: Option<String>,
    },
    /// Set, update, or clear a rollup column in `properties: {<col>: {rollup}}` (and show it in the view when set).
    Rollup {
        column: String,
        #[serde(default)]
        rollup: Option<RollupSpec>,
    },
    /// Set or clear primary/end date properties (`dateProperty` / `endDateProperty`).
    DateProperty {
        #[serde(default)]
        column: Option<String>,
        #[serde(default)]
        end_column: Option<String>,
    },
    /// Set or clear sub-item parent link property (`subItemsBy`).
    SubItems {
        #[serde(default)]
        property: Option<String>,
    },
    /// Set or clear blocking dependency property (`blockedBy`).
    DependencyProperty {
        #[serde(default)]
        property: Option<String>,
    },
    RowTemplate { template: Option<String> },
    /// Add, update, rename, or remove a formula expression in `formulas:`.
    Formula {
        name: String,
        #[serde(default, alias = "formula")]
        expr: Option<String>,
        #[ts(optional)]
        #[serde(default, skip_serializing_if = "Option::is_none")]
        was: Option<String>,
    },
    /// Replace the base's local rule automations (`automations:`).
    Automations {
        automations: Vec<BaseAutomation>,
    },
    /// Replace the base's recurring templates (`recurring:`).
    Recurring {
        recurring: Vec<BaseRecurringTemplate>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseViewEdit {
    pub path: String,
    pub view: String,
    pub edit: ViewEdit,
}

/// `POST /api/base/query`: Bases YAML that is not a file (a view block in a note, a plugin's query).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseInline {
    pub src: String,
    /// The note it lives in (Obsidian's `this.file`).
    #[serde(default)]
    #[ts(optional)]
    pub this: Option<String>,
}

/// `GET /api/home`: the home document (None: the classic Today screen) and its title.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct HomeDoc {
    pub path: Option<String>,
    pub title: Option<String>,
}

/// A tool Kandinsky drafted from how the workspace is used (`GET /api/tools/suggestions`). Nothing is
/// written until it is kept.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ToolDraft {
    pub id: String,
    pub title: String,
    /// The observed pattern, in a sentence.
    pub why: String,
    pub files: Vec<DraftFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DraftFile {
    pub path: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ToolId {
    pub id: String,
}

/// A `.page` file as the core reads it: only to take the home page's title and to check the pages
/// the toolsmith drafts. The UI has the full model (`ui/src/lib/page-doc.ts`); these types are not
/// part of the HTTP contract.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageDoc {
    pub title: Option<String>,
    pub rows: Vec<PageRow>,
}

/// One row: one or more columns, each a list of blocks top to bottom.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PageRow {
    pub columns: Vec<Vec<PageBlock>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum PageBlock {
    /// A Today part or a registered view; `src` is its YAML, as in a view block.
    View { view: String, title: Option<String>, src: String },
    /// A note, rendered.
    Note { path: String, title: Option<String> },
    /// A `.base` table (optionally one of its views).
    Base { path: String, view: Option<String>, title: Option<String> },
    /// Free markdown.
    Text { text: String, title: Option<String> },
}

/// A CSS snippet (`GET /api/css-snippets`).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct CssSnippet {
    pub name: String,
    pub path: String,
    pub css: String,
}

/// `POST /api/view`: a ```` ```view ```` block of a note (its YAML body) → rows for a registered view.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ViewBlock {
    pub path: String,
    pub src: String,
}

/// One item a view draws: a task (path + line) or a note (path).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ViewRow {
    pub path: Option<String>,
    pub line: Option<u32>,
    pub title: String,
    /// `YYYY-MM-DD`.
    pub date: Option<String>,
    /// For tasks: ticked or not.
    pub done: Option<bool>,
    pub props: std::collections::BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ViewResult {
    /// The view to draw it with (`calendar`, `list`, `table`, a plugin view…).
    pub kind: String,
    pub rows: Vec<ViewRow>,
}

/// `POST /api/base/row`: a new note in a base's view.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseNewRow {
    #[serde(default)]
    #[ts(optional)]
    pub fields: Option<serde_json::Map<String, serde_json::Value>>,
    pub path: String,
    /// The `.base` file, and the view (default: the first).
    #[serde(default)]
    #[ts(optional)]
    pub view: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub template: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub values: Option<serde_json::Map<String, serde_json::Value>>,
    #[serde(default)]
    #[ts(optional)]
    pub this: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseRowCreated {
    pub path: String,
    /// The new note shows in the view (its filters could not all be satisfied by prefilling).
    pub matches: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub line: Option<u32>,
}

/// `GET /api/base?path=<.base>&this=<embedding note>`.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseResult {
    /// A mixed-file Base's source label. Absent for ordinary note-only Bases.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub file_source: Option<String>,
    #[serde(default)]
    pub form: Vec<BaseField>,
    pub views: Vec<BaseView>,
    pub error: Option<String>,
    /// The base's own filter (Obsidian's "All views"): every view applies it before its own.
    pub filters: Option<Filter>,
    /// The base's formula names (`formula.<name>` columns).
    pub formulas: Vec<String>,
    /// Every frontmatter property of the vault's notes and its kind, read off the values (the commonest shape wins):
    /// the filter editor's operators and the cell editors follow it (a vault's property spec, when there is one, wins
    /// in the UI).
    pub kinds: std::collections::BTreeMap<String, PropertyKind>,
    /// Formula sources keyed by name (without `formula.` prefix) for guided editing.
    #[serde(default)]
    pub formula_exprs: std::collections::BTreeMap<String, String>,
    /// Local automations triggered when matching notes change.
    #[serde(default)]
    pub automations: Vec<BaseAutomation>,
    /// Recurring note templates configured on this base.
    #[serde(default)]
    pub recurring: Vec<BaseRecurringTemplate>,
}

/// Ordered fields in the Base's entry form and validation rules.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseField {
    pub key: String,
    #[serde(default)]
    pub label: String,
    pub kind: PropertyKind,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub choices: Vec<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseAutomation {
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub trigger: AutomationTrigger,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub action: Option<AutomationAction>,
    // Older rules store a single step in `action`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub actions: Option<Vec<AutomationAction>>,
}

impl BaseAutomation {
    pub fn steps(&self) -> &[AutomationAction] {
        self.actions.as_deref().unwrap_or(self.action.as_slice())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum AutomationTrigger {
    PropertyChanged {
        property: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        to: Option<String>,
    },
    NoteCreated,
    Manual,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum AutomationAction {
    SetProperty { property: String, value: String },
    AppendLog { text: String },
    CreateRow {
        base: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        view: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        title: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        #[ts(optional)]
        link_property: Option<String>,
    },
    UpdateRelated {
        base: String,
        relation: String,
        property: String,
        value: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseAutomationRequest {
    pub path: String,
    pub note: String,
    pub rule: BaseAutomation,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub this: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseAutomationRun {
    pub rule: String,
    pub note: String,
    pub trigger: AutomationTrigger,
    pub at: String,
    pub files: Vec<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum RecurringCadence {
    Daily,
    #[default]
    Weekly,
    Monthly,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseRecurringTemplate {
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub cadence: RecurringCadence,
    #[serde(default)]
    pub folder: String,
    #[serde(default)]
    pub title_pattern: String,
    #[serde(default)]
    pub template: String,
    #[serde(default)]
    pub last_run: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FormulaPreviewRequest {
    pub path: String,
    pub expr: String,
    #[serde(default)]
    #[ts(optional)]
    pub sample_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FormulaPreviewResponse {
    pub ok: bool,
    pub sample_title: String,
    pub value: Option<BaseCell>,
    pub kind: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PendingBinaryApproval {
    pub id: String,
    pub plugin: String,
    pub command: String,
    pub args: Vec<String>,
    pub sha256: String,
    pub reason: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum BinaryApprovalChoice {
    AllowOnce,
    AlwaysAllow,
    Deny,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BinaryDecision {
    pub id: String,
    pub choice: BinaryApprovalChoice,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TrustedBinary {
    pub plugin: String,
    pub command: String,
    pub sha256: String,
    pub allowed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct BaseQuery {
    pub path: String,
    #[serde(default)]
    #[ts(optional)]
    pub this: Option<String>,
}

/// `GET /api/graph`: notes and the (undirected, unique) links between them, by index.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Graph {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<[u32; 2]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct GraphNode {
    pub path: String,
}

/// One link to a note, as written in another note.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Backlink {
    /// Workspace-relative note that contains the link.
    pub source: String,
    /// 1-based line of the link.
    pub line: u32,
    /// That line, trimmed (and cut when long).
    pub context: String,
    /// `![[…]]` / `![](…)`: the note embeds the target.
    pub embed: bool,
    /// The property the link is the value of (`up: "[[X]]"`, `up:: [[X]]`): a typed link.
    pub relation: Option<String>,
}

/// One suggested related note computed from shared links, tags, and title overlap.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct RelatedNote {
    pub path: String,
    pub title: String,
    pub reason: String,
    pub score: u32,
}

/// `GET /api/backlinks?path=` — notes linking to `path`, sorted by source then line.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Backlinks {
    pub path: String,
    pub links: Vec<Backlink>,
    /// Lines naming the note without linking to it (Obsidian's "unlinked mentions"), max 200.
    pub unlinked: Vec<Backlink>,
    /// Related notes discovered from shared links, tags, and title keywords.
    #[serde(default)]
    pub related: Vec<RelatedNote>,
}

/// `POST /api/link-mention`: turn the mention of `target` on `line` of `source` into a link.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LinkMention {
    pub source: String,
    pub line: u32,
    pub target: String,
}

/// `POST /api/task/tick`: tick the open task at `path`:`line`.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskRef {
    pub path: String,
    pub line: u32,
    /// The task's text as the client saw it: when the line no longer holds it (an earlier tick shifted the lines), 409.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub block: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct TaskFields {
    pub lead: String,
    pub status: String,
    pub block_id: String,
    pub description: String,
    pub done: bool,
    pub priority: String,
    pub repeat: String,
    pub created: String,
    pub start: String,
    pub scheduled: String,
    pub due: String,
    pub done_on: String,
}

impl Default for TaskFields {
    fn default() -> Self {
        let none = String::new;
        Self { lead: "- ".into(), status: " ".into(), block_id: none(), description: none(), done: false, priority: "none".into(), repeat: none(), created: none(), start: none(), scheduled: none(), due: none(), done_on: none() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskRendered {
    pub line: String,
}

/// What a `[[` link can point at (link_targets.rs).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TargetKind {
    Note,
    Mail,
    Page,
    Pdf,
    Image,
    Base,
    Canvas,
    Other,
}

/// `GET /api/link-targets?q=&from=`: one row of the `[[` list.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct LinkTarget {
    pub path: String,
    /// what goes between `[[` and `]]`: the name, or the path when another file shares it
    pub link: String,
    pub kind: TargetKind,
    /// the alias or title the query matched (then `[[link|alias]]`)
    pub alias: Option<String>,
    pub title: Option<String>,
    /// linked from or to the note being written
    pub near: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LinkTargetsQuery {
    #[serde(default)]
    pub q: String,
    pub from: Option<String>,
}

/// `POST /api/task/line`: one task line ticked (`done`) or opened again, as text — no file is read or
/// written (the note editor holds the line). Answers the lines that replace it (`TaskTicked`).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskTick {
    pub text: String,
    pub done: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TaskTicked {
    pub lines: Vec<String>,
}

/// `POST /api/fs/move`: rename or move a file or folder (no overwrite).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct MoveRequest {
    pub from: String,
    pub to: String,
}

/// `POST /api/fs/move` → the links that followed it (relink.rs): how many, in which notes (paths after the move).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Moved {
    pub links: u32,
    pub notes: Vec<String>,
}

/// `POST /api/tags/rename`: a tag renamed in every note (tags.rs `rename`), nested tags with it.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TagRename {
    pub from: String,
    pub to: String,
}

/// What a tag rename changed: tags renamed, in which notes.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct TagRenamed {
    pub tags: u32,
    pub notes: Vec<String>,
}

/// `POST /api/fs/trash` → where it went (`the Trash` or `.kandinsky/trash/<stamp>`).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Trashed {
    pub path: String,
    pub to: String,
}


/// LaTeX Suite snippet sources (JS text; the UI evaluates the array) + the variables file text.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Snippets {
    pub sources: Vec<String>,
    pub variables: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct Suggestion {
    pub value: String,
    pub label: String,
}

/// `POST /api/frontmatter/edit`: one properties-panel change applied to the text the editor holds
/// (not the file: the editor owns the open note, so the change is one undoable edit there).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FrontmatterEditRequest {
    pub text: String,
    pub edit: FrontmatterEdit,
}

/// What the properties panel can do to one property; everything else in the file stays as it was.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(tag = "op", rename_all = "lowercase")]
#[ts(export)]
pub enum FrontmatterEdit {
    /// Set `key` (added at the end when missing); `null` leaves `key:` empty, a list is block style.
    Set {
        key: String,
        #[ts(type = "unknown")]
        value: serde_json::Value,
    },
    Remove { key: String },
    Rename { from: String, to: String },
}

/// The note's whole text after a frontmatter edit.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct FrontmatterText {
    pub text: String,
}

/// How a property is shown and edited in the properties panel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PropertyKind {
    Text,
    Number,
    Bool,
    Date,
    Datetime,
    List,
    Tags,
    Link,
    Links,
    Enum,
    Status,
    Rating,
    AutoId,
}

/// Meta-groups for `status` properties (`todo`, `in_progress`, `done`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct StatusGroups {
    #[serde(default)]
    pub todo: Vec<String>,
    #[serde(default)]
    pub in_progress: Vec<String>,
    #[serde(default)]
    pub done: Vec<String>,
}

/// One property of the vault's spec file.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PropertySpec {
    pub kind: PropertyKind,
    /// The choices of an `enum` or `status`.
    #[serde(default)]
    pub values: Vec<String>,
    /// Values offered while typing (a `link` / `links` / `list` property's usual hubs).
    #[serde(default)]
    pub suggest: Vec<String>,
    #[serde(default)]
    pub description: String,
    /// How a date is written (`YYYY-MM-DD HH:mm`); empty = the kind's usual form.
    #[serde(default)]
    pub format: String,
    /// Optional status meta-groups (`todo`, `in_progress`, `done`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub groups: Option<StatusGroups>,
    /// Prefix for `auto_id` properties (e.g. `"PRJ-"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub prefix: Option<String>,
    /// Minimum zero-padded digits for `auto_id` properties (default 2).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub padding: Option<u8>,
}

/// The properties a note of one `type:` has.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct NoteTypeSpec {
    #[serde(default)]
    pub required: Vec<String>,
    #[serde(default)]
    pub optional: Vec<String>,
}

/// `GET /api/properties/spec`: the vault's property spec (`[editor] properties_spec`). Without the
/// file every map is empty and the panel infers each kind from the value's shape.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PropertySpecs {
    /// The file it was read from, relative to the vault.
    pub path: String,
    pub found: bool,
    pub properties: std::collections::BTreeMap<String, PropertySpec>,
    pub types: std::collections::BTreeMap<String, NoteTypeSpec>,
    /// What could not be read (an unknown kind, a YAML error); the rest is still used.
    pub problems: Vec<String>,
}

/// Settings → Server: how this core serves itself (`GET /api/server`, docs/guides/SERVER.md).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ServerState {
    pub serving: bool,
    pub port: u16,
    pub options: ServerOptions,
    pub has_password: bool,
    pub gate_key_header: Option<String>,
    #[ts(type = "number")]
    pub sessions: usize,
    /// Why the server can't serve yet (no password set for password sign-in, …).
    pub not_ready: Option<String>,
    pub tokens: Vec<IssuedToken>,
    pub files: ServerFiles,
}

/// The server's settings Settings edits (`PUT /api/server/options`).
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ServerOptions {
    pub auth: crate::auth::AuthMode,
    #[serde(default)]
    pub trusted_proxies: Vec<String>,
    /// The proxy's header naming the user; empty = `Remote-User`.
    #[serde(default)]
    pub remote_user_header: String,
    #[serde(default)]
    pub allow_plain_http: bool,
    #[serde(default)]
    pub mcp: bool,
}

/// Where the server keeps its settings and its sessions/tokens, shown so they can be found.
#[derive(Debug, Clone, Serialize, TS)]
#[ts(export)]
pub struct ServerFiles {
    pub settings: String,
    pub state: String,
}

/// A device's or an agent's token as listed (never the token itself). `scope` is a device's only.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IssuedToken {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scope: Option<crate::auth::Scope>,
    #[ts(type = "number")]
    pub created: u64,
    #[ts(type = "number | null")]
    pub last_used: Option<u64>,
}

impl IssuedToken {
    pub fn of(t: &crate::auth::Token, with_scope: bool) -> Self {
        Self { name: t.name.clone(), scope: with_scope.then_some(t.scope), created: t.created, last_used: t.last_used }
    }
}

/// Settings → Agents (`GET /api/agents`).
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AgentsState {
    pub agents: Vec<IssuedToken>,
    pub locked: bool,
    pub file: String,
    pub terminals: bool,
    pub terminal_agent: String,
}

/// How a request got in (`GET /api/auth/me`).
#[derive(Debug, Clone, Copy, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Via {
    Password,
    Proxy,
    Token,
}

/// Who this window is to the server; `server: false` when the core serves only its own machine.
#[derive(Debug, Clone, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Me {
    pub server: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub via: Option<Via>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub user: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub device: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scope: Option<crate::auth::Scope>,
    /// The sign-out button works (a password session); a proxy's or a token's can't be signed out here.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub sign_out: Option<bool>,
}

/// What a capture's text will become, said before it is sent (`POST /api/capture/describe`): every capture box's hint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct CaptureHint {
    /// A to-do in capture's short forms (its text perhaps still being typed): the boxes offer the task fields.
    pub task: bool,
    /// The day it names (`@fri`, `📅 2026-10-30`), `YYYY-MM-DD`.
    pub due: Option<String>,
    /// In words: "a to-do, due tomorrow", "a line in today's log · catalogued as a film".
    pub says: String,
}

/// A day word the boxes offer after `@`, and the day it names today (`GET /api/capture/days`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct CaptureDay {
    pub word: String,
    /// `YYYY-MM-DD`.
    pub date: String,
}

// --- Round 4: Per-Page Snapshot History & Importers -----------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum HistorySource {
    Snapshot,
    Git,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageHistoryEntry {
    pub id: String,
    pub source: HistorySource,
    pub time: Mtime,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub author: Option<String>,
    #[ts(type = "number")]
    pub bytes: u64,
    pub lines: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageHistoryList {
    pub path: String,
    pub git_repo: bool,
    pub entries: Vec<PageHistoryEntry>,
    #[serde(default)]
    pub local_unavailable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageHistoryDetail {
    pub path: String,
    pub id: String,
    pub source: HistorySource,
    pub old_text: String,
    pub current_text: String,
    pub unified_diff: String,
    pub added: u32,
    pub removed: u32,
    // Changed blocks as zero-based, half-open line intervals [saved start, saved end, current start, current end].
    #[serde(default)]
    pub parts: Vec<[u32; 4]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageSnapshotRequest {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageHistoryRestore {
    pub path: String,
    pub source: HistorySource,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageHistorySelection {
    pub version: PageHistoryRestore,
    pub parts: Vec<[u32; 4]>,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PageHistoryRestored {
    pub path: String,
    pub text: String,
    pub mtime: Mtime,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ImportFormat {
    #[default]
    Auto,
    Notion,
    Obsidian,
    Notecraft,
    Onenote,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ImportPathRequest {
    pub source_path: String,
    #[serde(default)]
    pub format: ImportFormat,
    #[serde(default)]
    pub target_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ImportBundleFile {
    pub rel_path: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ImportBundleRequest {
    #[serde(default)]
    pub format: ImportFormat,
    #[serde(default)]
    pub target_dir: String,
    pub files: Vec<ImportBundleFile>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ImportReport {
    pub detected_format: String,
    pub target_dir: String,
    pub notes_created: u32,
    pub bases_created: u32,
    pub attachments_saved: u32,
    pub created_paths: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub first_open_path: Option<String>,
    pub warnings: Vec<String>,
}

/// Kind of schema violation reported by `properties-audit`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum PropertyIssueKind {
    MissingRequired,
    InvalidValue,
    BrokenLink,
    UnknownProperty,
}

/// One frontmatter property violation in an indexed note (`properties_audit.rs`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PropertyIssue {
    pub path: String,
    /// 1-based line in `path` where the property (or closing frontmatter fence) sits.
    pub line: u32,
    pub key: String,
    pub kind: PropertyIssueKind,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub note_type: Option<String>,
}

/// Result of `GET /api/properties/audit` and `kandinsky properties-audit`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct PropertiesAuditReport {
    pub spec_path: String,
    pub spec_found: bool,
    pub strict: bool,
    pub notes_scanned: u32,
    pub spec_problems: Vec<String>,
    pub issues: Vec<PropertyIssue>,
}

/// Upstream dependency health state for a note (`upstream.rs`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum UpstreamState {
    #[default]
    Ok,
    Changed,
    Stale,
}

/// One upstream target causing a note to be marked stale or changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UpstreamReason {
    pub target: String,
    pub relation: String,
    pub state: UpstreamState,
    pub detail: String,
}

/// Computed upstream health for a note (`GET /api/note/upstream` and Bases `file.upstreamStatus`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct UpstreamHealth {
    pub state: UpstreamState,
    /// `""`, `"Upstream stale"`, or `"Upstream changed"`.
    pub label: String,
    pub reasons: Vec<UpstreamReason>,
}

