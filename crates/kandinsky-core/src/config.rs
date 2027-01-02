//! `.kandinsky/config.toml`: optional, and every key has a default (invariant: zero required fields).
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::path::Path;
use ts_rs::TS;

pub const CONFIG_FILE: &str = ".kandinsky/config.toml";

/// Every field's doc comment is its description in the Settings pane (generated from the JSON
/// schema), so a new setting needs only a field here: no hand-written form to forget.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct Config {
    /// Folder for daily capture files (`<folder>/YYYY-MM-DD.md`). Under notes/ by default; a vault whose logs are in `log/` already keeps them there.
    pub log_dir: String,
    /// The template a new day's log starts from (a name in the templates folder, `[notes] templates`). Empty: its date
    /// and `type: log` as properties and the day as a heading, in the vault's date names.
    pub log_template: String,
    /// The folders a day's log is filed in under the log folder, as a date format (`YYYY/MM-MMMM`: `2026/10-October/`,
    /// month names in the vault's date names). Empty: every day directly in the log folder.
    pub log_folders: String,
    /// Your focus file, shown on Today. Kandinsky only displays it, never writes it.
    pub focus: String,
    /// The home screen, opened first: a `.page` layout file (rows and columns of blocks: capture,
    /// focus, tasks, log, activity, views, notes…) or a `.md` note of view blocks. Created once from a
    /// template if missing, then yours. Empty = the built-in Today screen.
    pub home: String,
    /// Skipped by search, tasks and the file watcher. A bare name matches at any depth (`node_modules`);
    /// a path is that entry and what is under it (`refs/zotero`); a leading `/` means "only at the
    /// vault's root" (`/runs` skips the top-level `runs` but not `notes/runs`).
    pub ignore: Vec<String>,
    /// Vim keybindings in the editor. Off by default, as in Obsidian: a newcomer's keys type text.
    pub vim: bool,
    /// Show developer, terminal, server, language-server, script, and AI agent tools across the workspace and plugin catalog. Off by default.
    pub developer_mode: bool,
    pub ui: UiConfig,
    pub editor: EditorConfig,
    pub terminal: TerminalConfig,
    pub files: FilesConfig,
    pub activity: ActivityConfig,
    pub pdf: PdfConfig,
    pub draw: DrawConfig,
    pub lsp: LspConfig,
    /// The LaTeX plugin (built in; switched off with the other plugins): snippets while typing math, `.tex` files.
    pub latex: LatexConfig,
    pub automation: AutomationConfig,
    pub plugins: PluginsConfig,
    pub notes: NotesConfig,
    pub calendar: CalendarConfig,
    pub web: WebConfig,
    pub notifications: NotificationsConfig,
    /// The desktop app around its window: closing it, the tray, starting with the session.
    pub desktop: DesktopConfig,
    /// Notes while a film plays (the player's video engine, mpv).
    pub player: PlayerConfig,
}

/// What the keys every other program uses do while vim is on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum VimKeys {
    /// Vim's own: Ctrl+V is block selection, Ctrl+A / Ctrl+X change a number, `u` and Ctrl+R undo and redo.
    #[default]
    Classic,
    /// Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+Z, Ctrl+Y and Ctrl+A copy, cut, paste, undo, redo and select all —
    /// in normal, visual and insert mode alike. The rest of vim is untouched; what is given up is vim's
    /// own use of those keys (block selection on Ctrl+V, changing a number with Ctrl+A / Ctrl+X).
    Desktop,
}

/// Where a captured thought goes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum CaptureMode {
    /// A timestamped bullet in today's log file.
    #[default]
    Log,
    /// A note of its own in the inbox folder (a "fleeting note"), made from a template.
    Note,
}

/// Notes: capture, and new notes from templates (docs/guides/NOTES-SYSTEM.md).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct NotesConfig {
    /// What capture (Super+C, the capture box, `kandinsky capture`) writes: a bullet in today's log, or a note of its own.
    pub capture: CaptureMode,
    /// Folder for captured notes (when capture makes notes).
    pub inbox: String,
    /// The template captured notes start from (a file name in the templates folder, without `.md`).
    pub capture_template: String,
    /// Width in pixels of a picture a capture embeds in the day's log: written `![[shot.png|160]]` (Obsidian's size), so
    /// a screenshot is a thumbnail there and in Obsidian. 0 = full size.
    pub capture_thumbnail: u32,
    /// Folder of note templates for "New note from a template…": notes in Kandinsky's template language —
    /// `{{title}}`, `{{date:dddd D MMMM}}`, `{{day-1d}}`, `{{prompt:Who}}`, `{{#if …}}`… (docs/guides/TEMPLATES.md).
    /// A template may say where its notes go with a `create_in: <folder>` line in its frontmatter
    /// (the line is not copied into the note).
    pub templates: String,
    /// Folder a new note goes to when nothing says otherwise (no `create_in:` in its template, and
    /// it was not made from inside a folder of notes). Empty = the vault's root.
    pub dir: String,
    /// The template a new note made without one gets, by its name or its folder (first rule that fits). Empty:
    /// the vault's Templater "file templates" / "folder templates", when it has them switched on.
    pub template_rules: Vec<TemplateRule>,
    /// The template a new note gets when nothing else chose one (no template asked for, no rule fits), so every note
    /// starts with properties. Empty: `default` when the templates folder has one, else the
    /// built-in `date` / `type` / `tags`. Left out of the "New…" list: it is what a plain note already is.
    pub default_template: String,
}

/// One rule of `template_rules`: `title` is a regex searched in the note's path (as Templater does), `folder` a
/// folder the note goes into (or under); the rule fits when what it names fits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[ts(export)]
pub struct TemplateRule {
    #[serde(default)]
    #[ts(optional)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub folder: Option<String>,
    /// A new note that other notes already name through this property (`topics`): see template_rules.rs `linked_by`.
    #[serde(default)]
    #[ts(optional)]
    pub linked_by: Option<String>,
    /// A template's name in the templates folder (without `.md`).
    pub template: String,
}

impl Default for NotesConfig {
    fn default() -> Self {
        Self { capture: CaptureMode::Log, inbox: "inbox".into(), capture_template: "fleeting".into(), capture_thumbnail: 160, templates: "templates".into(), dir: "notes".into(), template_rules: Vec::new(), default_template: String::new() }
    }
}

/// Built-in plugins are controlled by `[plugins] off`. Optional ones also require `[plugins] opt_in`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuiltinPlugin {
    /// The References page, \cite completion, the PDF reader's paper actions (the references themselves are the
    /// catalog-papers plugin's).
    Library,
    /// Manuscript assembly, revision history and citation lookup.
    Manuscripts,
    /// Snippets while typing math, LaTeX completions, `.tex` files.
    Latex,
}

impl BuiltinPlugin {
    pub const fn id(self) -> &'static str {
        match self {
            Self::Library => "library",
            Self::Manuscripts => "manuscripts",
            Self::Latex => "latex",
        }
    }

    pub const fn title(self) -> &'static str {
        match self {
            Self::Library => "Library",
            Self::Manuscripts => "Manuscripts & citations",
            Self::Latex => "LaTeX",
        }
    }
}

impl PluginsConfig {
    pub fn is_on(&self, b: BuiltinPlugin) -> bool {
        !self.off.iter().any(|id| id == b.id()) && (b != BuiltinPlugin::Manuscripts || self.opt_in.iter().any(|id| id == b.id()))
    }

    /// GitHub's latest endpoint excludes prereleases. Resolve at runtime so shared
    /// vaults keep their configured source when opened again on a regular release.
    pub fn catalog_url(&self) -> &str {
        if cfg!(windows) && !env!("CARGO_PKG_VERSION_PRE").is_empty() && self.release_index == RELEASE_INDEX {
            concat!("https://github.com/antimajorana/kandinsky/releases/download/v", env!("CARGO_PKG_VERSION"), "/plugins.json")
        } else {
            &self.release_index
        }
    }
}

/// Plugins: the vault's own (`.kandinsky/plugins/<id>/`) and the built-in ones (`library`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct PluginsConfig {
    /// Plugins switched off: listed in Settings but not loaded (no command, button or views). A
    /// built-in plugin goes here too: `library` removes the References page from this vault.
    pub off: Vec<String>,
    /// Optional built-in plugins explicitly enabled for this vault (currently `manuscripts`).
    pub opt_in: Vec<String>,
    /// The OpenID Connect provider plugins sign in with when they name none (`https://auth.example.org`: Authelia,
    /// Keycloak, …). Empty: each plugin names its own, or finds it from the service it talks to.
    pub oidc_issuer: String,
    /// Kandinsky's client id at that provider, registered once for every plugin (a public client: no secret).
    pub oidc_client_id: String,
    /// The redirect address registered for that client (`https://localhost/kandinsky`).
    pub oidc_redirect: String,
    /// Where "Install a plugin" finds the released plugins: a `plugins.json` with the `kandinsky-plugin-<id>.tar.gz`
    /// archives beside it (a release's files need no sign-in). Empty: none offered.
    pub release_index: String,
}

/// The project's latest release.
pub const RELEASE_INDEX: &str = "https://github.com/antimajorana/kandinsky/releases/latest/download/plugins.json";

impl Default for PluginsConfig {
    fn default() -> Self {
        Self { off: Vec::new(), opt_in: Vec::new(), oidc_issuer: String::new(), oidc_client_id: String::new(), oidc_redirect: String::new(), release_index: RELEASE_INDEX.into() }
    }
}

/// Code intelligence (language servers): completion, hover, diagnostics, go to definition (F12),
/// rename (F2), format (Shift+Alt+F), references (Shift+F12). Per language: empty = the first
/// known server found on PATH, `off` = none, anything else = the command line to run.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct LspConfig {
    /// Language servers on or off altogether.
    pub enabled: bool,
    /// Rust (.rs). Auto: rust-analyzer.
    pub rust: String,
    /// Python (.py). Auto: basedpyright, pyright, pylsp.
    pub python: String,
    /// LaTeX (.tex, .bib). Auto: texlab.
    pub latex: String,
    /// C / C++. Auto: clangd.
    pub c: String,
    /// The locale the servers write their messages in (e.g. en_US.UTF-8, es_ES.UTF-8). Empty = the
    /// system's (yours is Spanish; the default asks for English).
    pub language: String,
    /// Hints the server draws inside the code, faint: a parameter's name at a call, the type a variable was given.
    pub inlay_hints: bool,
    /// The Python environment for the Python server and new terminals: a folder (a venv, a conda env; relative to the
    /// vault or absolute), "none" for the system's Python. Empty = the vault's own .venv or venv when there is one.
    pub python_env: String,
}

/// The LaTeX plugin's settings. Its id in `[plugins] off` switches all of it off: no snippets, no Tab stops, no LaTeX
/// completions, no `/api/snippets`. Rendering `$…$` in notes is the core's and stays.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct LatexConfig {
    /// LaTeX Suite snippets while typing math in markdown (and in .tex files).
    pub snippets: bool,
    /// Snippet file or folder in Obsidian LaTeX Suite format (a JS array of {trigger, replacement, options}).
    /// A relative path is inside the vault (`.kandinsky/snippets/snippets.coffee`); `~/…` is under home.
    pub snippets_file: String,
    /// Snippet variables file (e.g. `${GREEK}` → `alpha|beta|…`).
    pub variables_file: String,
}

impl Default for LatexConfig {
    fn default() -> Self {
        Self { snippets: true, snippets_file: String::new(), variables_file: String::new() }
    }
}

/// Keys that moved to another section: (old section, old key, new section, new key).
const MOVED: &[(&str, &str, &str, &str)] = &[
    ("editor", "latex_snippets", "latex", "snippets"),
    ("editor", "latex_snippets_file", "latex", "snippets_file"),
    ("editor", "latex_snippet_variables_file", "latex", "variables_file"),
];

/// Moves keys of an older config to where they live now, keeping their value (and comments, as far as toml_edit can);
/// a key already set at its new place wins. Read and save both go through it, so an old file loads and is rewritten
/// in the new shape on the next save.
fn migrate(doc: &mut toml_edit::DocumentMut) {
    for (from, key, to, new) in MOVED {
        let Some(v) = doc.get_mut(from).and_then(|t| t.as_table_like_mut()).and_then(|t| t.remove(key)) else { continue };
        let dest = doc.entry(to).or_insert_with(toml_edit::table);
        if let Some(t) = dest.as_table_like_mut() {
            if t.get(new).is_none() {
                t.insert(new, v);
            }
        }
    }
}

/// A raw editor save should meet the same requirements as Settings. Never
/// rewrite a user's hand-edited TOML merely to validate it.
pub(crate) fn validate_edit(bytes: &[u8]) -> crate::Result<()> {
    let text = std::str::from_utf8(bytes)
        .map_err(|_| crate::Error::BadRequest("Workspace settings must be UTF-8".into()))?;
    parse(text).map(|_| ()).map_err(|e| crate::Error::BadRequest(format!("Settings not saved. Check config.toml: {e}")))
}

/// The parse every reader uses: `toml_edit` for the migration, then serde.
fn parse(text: &str) -> anyhow::Result<(Config, toml_edit::DocumentMut)> {
    let mut doc: toml_edit::DocumentMut = text.parse()?;
    migrate(&mut doc);
    Ok((toml::from_str::<Config>(&doc.to_string())?, doc))
}

impl Default for LspConfig {
    fn default() -> Self {
        Self { enabled: true, rust: String::new(), python: String::new(), latex: String::new(), c: String::new(), language: "en_US.UTF-8".into(), inlay_hints: true, python_env: String::new() }
    }
}

/// Things Kandinsky does by itself.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct AutomationConfig {
    /// Run workspace commands that have a `schedule` (e.g. `daily 03:00`) while Kandinsky is open.
    /// Results: the Commands pane and `.kandinsky/cache/schedule.log`; failures notify.
    pub run_schedules: bool,
    /// The computers that run them, by host name; empty: every computer that opens the vault. A vault synced to
    /// several computers runs a schedule on one, so two never write its output at once (Syncthing conflict copies).
    pub schedules_on: Vec<String>,
    /// Where each background job runs when the vault is also on a server (docs/design/DESIGN-server-role.md), over
    /// what its plugin says: `server` (the always-on server, here when there is none), `device` (never a server) or
    /// `any`. By the job's id in the schedule log (`"plugin.finance.bank_sync"`), a whole plugin (`"plugin.runs"`) or a
    /// command's id.
    pub background: std::collections::BTreeMap<String, crate::server_role::Background>,
}

impl Default for AutomationConfig {
    fn default() -> Self {
        Self { run_schedules: true, schedules_on: Vec::new(), background: Default::default() }
    }
}

impl AutomationConfig {
    /// Whether the computer named `host` runs the schedules.
    pub fn schedules_here(&self, host: &str) -> bool {
        self.run_schedules && self.named_here(host)
    }

    /// Whether the computer named `host` is one of those `schedules_on` names (every computer when it names none).
    /// Unlike [`Self::schedules_here`], `run_schedules = false` does not change it: switching the timer off leaves a
    /// round's manual call (a button, an agent) where it was.
    pub fn named_here(&self, host: &str) -> bool {
        self.schedules_on.is_empty() || self.schedules_on.iter().any(|h| h.trim().eq_ignore_ascii_case(host))
    }
}

/// Appearance.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct UiConfig {
    /// Color theme: dark, light, or `system` to follow the desktop's setting. The phone app always follows the phone's.
    pub theme: Theme,
    /// Accent colour (links, selection, buttons), as `#rrggbb`. Empty: the colour scheme's own.
    pub accent: String,
    /// Colour scheme by day (and by night, unless the night's is set).
    pub palette: Palette,
    /// Colour scheme by night (the dark theme). Empty: the day's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub palette_dark: Option<Palette>,
    /// Contrast: `high` turns any colour scheme up, beyond even Phosphor — black or white paper,
    /// full-strength text and rules, and the scheme's accent pushed to a phosphor-bright tone (with a faint glow on
    /// links by night). `system` follows the desktop's "more contrast" setting.
    pub contrast: Contrast,
    /// Shapes: `cards` (panes as rounded cards floating on the window) or `paper` (one flat sheet: panes flush,
    /// hairline rules between them, square corners, the selected tab or row marked by a bar).
    pub shape: Shape,
    /// Font for the interface (menus, panes, tabs). Empty = Inter.
    pub ui_font: String,
    /// Interface text size, in px (14 = default; everything scales with it).
    #[schemars(range(min = 10, max = 22))]
    pub font_size: u32,
    /// Desktop window rendering (applies on the next app start). Auto = compatible: nothing runs
    /// while idle. Accelerated scrolls more smoothly but keeps the window busy.
    pub gpu_rendering: GpuRendering,
    /// CSS snippets switched off. Every `.css` file in `.kandinsky/snippets/` restyles Kandinsky live (like
    /// Obsidian snippets) unless its name is here.
    pub css_snippets_off: Vec<String>,
    /// Where open tabs are listed: a vertical sidebar (Zen-style, with pinned tabs) or the
    /// classic horizontal strip above each pane.
    pub tabs: TabsLayout,
    /// One tab per pane: opening a file or a view in the editor area replaces what that pane shows instead of adding
    /// a tab beside it (Back and Forward step through what it showed). Splits each keep their own; terminals keep
    /// their tabs; an unsaved or pinned tab is never replaced.
    pub one_tab: bool,
    /// New tabs on top: a tab opened goes first in its list (at the left of a horizontal strip) instead of last, so
    /// the newest is always at the top. Terminals too; a tab opened beside another still goes beside it.
    pub new_tabs_first: bool,
    /// Where the side panel (files, search, outline, git) shows: its own column beside the editors
    /// (`dock`), or inside the left bar, under the list of tabs (`sidebar`; vertical tabs only).
    pub side_panel: SidePanelPlace,
    /// Motion: `full` (the default: short, subtle transitions and fades) or `instant` (the interface changes at
    /// once). Off on e-ink and under the system's reduced motion; the swipe and history signs and spinners move either way.
    pub motion: Motion,
    /// The corner where the interface's notices (what was saved, copied, failed) appear: `bottom-right` (the
    /// default), `bottom-left`, `top-right` or `top-left`. On a phone they span the width, at the bottom or the top.
    pub notices: NoticeCorner,
    /// E-ink screens (a Boox and the like): pure black on white, no motion, no shadows, no tints that only say
    /// something in colour, links underlined. `auto` turns it on where the screen is one — the phone app on a Boox, or
    /// a browser that reports a slow-refresh screen.
    pub eink: Eink,
    /// E-ink: when the whole screen is refreshed (black, then white) to clear the ghosts partial updates leave.
    pub eink_refresh: EinkRefresh,
    /// Reopen the tabs of the last session when Kandinsky starts. Off: every start shows only the home
    /// screen (reloading the window still keeps your tabs).
    pub restore_layout: bool,
    /// Resting the pointer on a tab in the left bar shows what it holds (a note, a picture, a PDF's
    /// first page).
    pub tab_preview: bool,
    /// Tell your other devices which file this one shows (and where in it), so each can open it in one click: the
    /// lower bar's device chips on the desktop, "On your other devices" in the phone's Files. Off: this vault's devices
    /// keep their place to themselves; the others are still listed.
    pub share_place: bool,
    /// Ctrl+Tab: `glance` shows the focused split's tabs, most recent first, and switches when Ctrl
    /// is let go (Esc stays); `cycle` steps through every tab in the bar's order.
    pub tab_switcher: TabSwitcher,
    /// Background tabs sleep to free memory: after this many minutes unseen a tab's view is closed, and it comes back
    /// where it was when shown again (notes wait three times as long; terminals and unsaved tabs never sleep). 0: never.
    pub sleep_after_min: u32,
    /// The tabs seen last never sleep, however long unseen: switching among these stays instant.
    pub awake_tabs: u32,
    /// The vault's libraries, in this order (libraries.rs; docs/design/DESIGN-android-native-app.md §4): a folder or a
    /// Base of a kind (`{ id = "books", kind = "books", folder = "Books" }`), or a library Kandinsky or a plugin gives, by
    /// its id (`drawings`, `references`, `catalog.music`…; a bare `"drawings"` reads as `{ id = "drawings" }`). The
    /// page shows one library per kind: a plugin's library of the same kind joins it. When the list names none of the
    /// libraries Kandinsky and the plugins give, every one of them shows. Settings → Libraries edits it.
    #[serde(deserialize_with = "crate::libraries::specs_any")]
    #[schemars(with = "Vec<LibrarySpec>")]
    pub libraries: Vec<LibrarySpec>,
    /// The apps at the top of the left bar (Home, the Library, plugins' panes with `rail = true`) put first, in this
    /// order, by key (`home`, a built-in's or a plugin's id); the others follow in their own order.
    pub apps_order: Vec<String>,
    /// Apps not shown at the top of the left bar (same keys); they still open from the palette and their keys.
    pub apps_hidden: Vec<String>,
    /// Folder name inside `.obsidian/themes/` whose `theme.css` overrides Kandinsky tokens; empty = built-in only.
    pub obsidian_theme: String,
}

/// One library of the vault (`[ui] libraries`): a view over files with a kind — a folder's files, a Base's notes — or
/// one Kandinsky or a plugin gives, named by its id (neither `folder` nor `base`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct LibrarySpec {
    pub id: String,
    pub title: String,
    pub kind: LibraryKind,
    pub folder: String,
    pub base: String,
    pub sort: String,
    pub layout: LibraryLayout,
    pub hidden: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum LibraryKind {
    #[default]
    Any,
    Notes,
    Books,
    Comics,
    Audio,
    Video,
    Pictures,
    Papers,
    Drawings,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum LibraryLayout {
    #[default]
    Covers,
    List,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TabSwitcher {
    /// The focused split's tabs as cards, most recently used first; let go of Ctrl to switch.
    Glance,
    /// The next tab in the left bar's order, at once.
    Cycle,
}


#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PropertiesView {
    /// Out of the way: a faint "Properties" line above the note; a click shows the YAML.
    Hidden,
    /// In the note, above its text, as Obsidian shows them.
    Inline,
    /// In a panel at the right of the note, one control per property (date, list, link…).
    Panel,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TabsLayout {
    /// One sidebar on the left lists every open tab; pinned tabs on top.
    Vertical,
    /// A tab strip on top of every pane group.
    Horizontal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum SidePanelPlace {
    /// A column of its own, left of the editors.
    Dock,
    /// The lower half of the left bar, under the tab list.
    Sidebar,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Eink {
    /// On where the screen is e-ink (detected), off elsewhere.
    #[default]
    Auto,
    /// Always: this device's screen is e-ink.
    On,
    /// Never.
    Off,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum EinkRefresh {
    /// After every change of tab and every scroll that came to rest (a PDF page, a note read down): the least ghosting.
    #[default]
    Often,
    /// Only when another tab comes to the front.
    Navigation,
    /// Only by the command "E-ink: clear the screen".
    Manual,
}

/// The interface's colour family (tokens.css, palettes.css); light or dark comes from the theme.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Palette {
    /// Kandinsky's own: cool greys, indigo links and buttons. (`atlas`: its name before the rename.)
    #[serde(alias = "atlas")]
    Kandinsky,
    /// Warm paper, deep ink-blue links and buttons.
    Ink,
    /// Warm paper, terracotta links and buttons.
    Clay,
    /// Green-grey paper, moss links and buttons.
    Sage,
    /// Blue-grey, sea-teal links and buttons.
    Sea,
    /// Lavender-grey, plum links and buttons.
    Dusk,
    /// Neutral greys, links and buttons in ink alone: no colour but the marks.
    Graphite,
    /// Black on white and white on black at full strength, phosphor green (deep by day, bright by night). It took the
    /// place of the former Contrast scheme: a saved `contrast` reads as this.
    #[serde(alias = "contrast")]
    Phosphor,
    /// Blush paper, raspberry.
    Rose,
    /// Cream, amber.
    Honey,
    /// Cool slate, steel blue.
    Slate,
    /// Pine paper, deep green.
    Forest,
    /// Latte paper, mocha.
    Coffee,
    /// Warm ash, ember orange.
    Ember,
    /// Ice, cold cyan.
    Glacier,
    /// Sand, olive.
    Sand,
    /// Navy, gold.
    Midnight,
    /// A white or near-black page, grey side column and selection, one blue for what is primary.
    #[default]
    Plain,
}

/// How panes and controls are drawn (shape-paper.css).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Shape {
    /// Rounded cards floating on the window's background.
    Cards,
    /// One flat sheet: flush panes, hairline rules, square corners.
    #[default]
    Paper,
}

/// How strongly the colour scheme is drawn (palettes.css, then contrast.css over it).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Contrast {
    /// The scheme as drawn.
    #[default]
    Normal,
    /// Beyond even Phosphor: black or white paper, full-strength text and rules, the accent phosphor-bright.
    High,
    /// High when the desktop asks for more contrast, else normal.
    System,
}

/// Short (≈120 ms) transitions and fades by default; e-ink screens and the system's reduced motion turn them off.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Motion {
    /// No transitions or fades.
    Instant,
    /// The interface's transitions and fades.
    #[default]
    Full,
}

/// Where the notices (toasts) appear.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum NoticeCorner {
    #[default]
    BottomRight,
    BottomLeft,
    TopRight,
    TopLeft,
}

/// When the task fields (due date, priority, repeat…) are offered while a task is typed.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TaskSuggestMode {
    #[default]
    /// Always, on a task line, as Obsidian Tasks with "minimum match 0": the fields the last word matches, else all of them.
    Always,
    /// Only when the last word matches a field's name ("du" → due date), or after `@`.
    Match,
    /// Never by itself (Ctrl+Space still asks).
    Off,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum GpuRendering {
    /// Compatible: idle costs nothing (DMA-BUF kept a core 14–41 % busy with nothing happening).
    Auto,
    /// WebKit's DMA-BUF renderer: smoother scrolling, but busy while idle.
    Accelerated,
    /// No DMA-BUF (`WEBKIT_DISABLE_DMABUF_RENDERER=1`).
    Compatible,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum DateNames {
    /// January, Monday…
    English,
    /// enero, lunes…
    Spanish,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum Theme {
    Dark,
    Light,
    /// Follow the desktop setting.
    System,
}

/// Text and code editor.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct EditorConfig {
    /// Font for code files (any installed monospace font).
    pub code_font: String,
    /// Code font size, in px.
    #[schemars(range(min = 9, max = 28))]
    pub code_font_size: u32,
    /// Font for markdown notes.
    pub prose_font: String,
    /// Markdown font size, in px.
    #[schemars(range(min = 10, max = 28))]
    pub prose_font_size: u32,
    /// Line numbers in code files.
    pub line_numbers: bool,
    /// Wrap long lines in code files (markdown always wraps).
    pub wrap_code: bool,
    /// Vertical indentation guides in code files.
    pub indent_guides: bool,
    /// Minimap (zoomed-out overview) on the right of code files. Costs CPU on large files.
    pub minimap: bool,
    /// Path bar (folder › file) above the editor.
    pub breadcrumbs: bool,
    /// `[[` / `![[` completion of notes, files and `#headings` in markdown.
    pub link_completion: bool,
    /// Citations from the Library while writing: `@key` in notes (inserts `[@key]`) and `\cite{…}` in notes and .tex.
    pub citation_completion: bool,
    /// `/` menu of blocks (headings, to-do, callouts, math, table…) in markdown.
    pub slash_menu: bool,
    /// Fold markdown sections under their heading (gutter arrow, Ctrl+Shift+[ / ]).
    pub fold_headings: bool,
    /// "Linked mentions" under each note: the notes that link to it, with the line around the link.
    pub backlinks: bool,
    /// Show the note's file name as a title above its first line (Obsidian's "inline title").
    pub inline_title: bool,
    /// Editing a note's first `# heading` that says its file name renames the file too (when the caret leaves it).
    pub heading_renames: bool,
    /// Typewriter scrolling in notes: the line being written stays at the middle of the pane, so
    /// the text moves and your eyes do not.
    pub typewriter: bool,
    /// In a code file, mark the lines that differ from what git has (new, changed, removed) in the gutter.
    pub git_gutter: bool,
    /// A bar of tools above a code file: find, replace, go to line, format, problems, and what
    /// plugins add for the file (run, build, test).
    pub code_bar: bool,
    /// A bar of formatting buttons above a note (bold, italic, heading, lists, to-do, quote, code,
    /// link, table) — for when the keys are not in the fingers yet.
    pub format_bar: bool,
    /// Show a compact floating toolbar above selected text in Markdown notes (bold, italic, strikethrough, code, highlight, link, turn into).
    pub floating_toolbar: bool,
    /// Convert rich HTML pasted from web pages, Google Docs, or Word into clean Markdown.
    pub rich_paste: bool,
    /// While the caret is inside a formula — in a note or a .tex file — show it drawn, updated as it is
    /// typed: display math (`$$…$$`, `\[…\]`, equation environments) under it in the text, inline math in a
    /// small box above its line.
    pub math_preview: bool,
    /// Resting the pointer on a link in a note ([[note]], [text](address)) shows what it leads to.
    pub link_preview: bool,
    /// A task's dates, priority and repeat rule drawn as small chips (a calendar and "Fri 17 Oct")
    /// instead of Obsidian Tasks' emoji; the line under the caret shows its text. The file keeps the emoji.
    pub task_chips: bool,
    /// While a task is typed — in a note, the capture box on the Home page and the quick-capture window alike —
    /// the list of its fields (dates, priority, repeat), in Obsidian Tasks' order and words.
    pub task_suggest: TaskSuggestMode,
    /// `[] ` or `todo ` (any case) at the start of a line in a note becomes `- [ ] `, as in the capture boxes.
    pub task_short_forms: bool,
    /// Save code files (anything but notes) by themselves as they are typed, as notes are. Off: only Ctrl+S
    /// saves them (a dot on the tab meanwhile), and their unsaved text is kept in a recovery copy that is
    /// offered back when the file is opened again.
    pub autosave_code: bool,
    /// Live editing: a note open on two devices (the desktop and the Boox, two windows) is edited together — each
    /// one's typing and cursor show on the other as it happens, and drawings share their strokes and pen. Off: each
    /// device saves on its own, as files do.
    pub live: bool,
    /// A note's properties (its frontmatter): hidden behind a "Properties" line, shown in the note,
    /// or in a panel at the right of the note where each one is edited with a control of its kind.
    pub properties: PropertiesView,
    /// The vault's property spec: which properties exist, their kinds and which note types use
    /// them (the panel's controls and suggestions). A path from the vault's root; without the
    /// file, kinds are guessed from the values.
    pub properties_spec: String,
    /// With vim on: `classic` leaves every key to vim; `desktop` gives Ctrl+C / X / V / Z / Y / A back
    /// to copy, cut, paste, undo, redo and select all, also in visual mode.
    pub vim_keys: VimKeys,
    /// With vim on: a yank (`y` over a visual selection, `yy`, `yw`…) also copies to the system clipboard, to paste
    /// with Ctrl+V in any program. Deletes stay in vim's registers. Off: only vim's registers (`"+y` still copies).
    pub vim_clipboard: bool,
    /// An AI agent's own files (memories, session logs, its instructions): not your notes. They are
    /// left out of links, backlinks, the graph, `[[` completion, Bases, open tasks, quick open, the
    /// activity list and search (the Search pane has a switch to include them); the file tree still
    /// shows them. Same pattern rules as `ignore`: `/docs` is the top-level folder, `/AGENTS.md` a file.
    pub index_exclude: Vec<String>,
    /// Month and day names in Bases dates (`.format("MMMM")`, `dddd`), templates and daily notes.
    pub date_names: DateNames,
    /// How dates are shown in Bases, task chips and the note's date, in moment.js tokens as Obsidian's (`DD/MM/YYYY`,
    /// `D MMM YYYY HH:mm`; a time is left out for a date without one). Empty: automatic — Today, Yesterday, a weekday
    /// within the week, else `16 Nov`. The full date and how far it is show on hover.
    pub date_format: String,
    /// Obsidian's "Strict line breaks": on, a single newline inside a paragraph is not a break in rendered notes (the
    /// Markdown rule); off (Obsidian's default), each line shows as written — an address, a poem, a screenshot's text.
    pub strict_line_breaks: bool,
    /// Where pasted / dropped files go, relative to the note's folder ("" = next to the note).
    pub attachment_folder: String,
    /// Line spacing in markdown notes (1.68 = default).
    #[schemars(range(min = 1.2, max = 2.2))]
    pub prose_line_height: f32,
    /// Maximum width of a markdown note, in characters (0 = full width).
    #[schemars(range(min = 0, max = 200))]
    pub prose_width: u32,
}

/// Terminal and Claude panes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct TerminalConfig {
    /// Where the terminal panel docks.
    pub position: PanelPosition,
    /// Smallest width (docked right) or height (docked bottom) of the terminal panel, in px, so
    /// other panes cannot squeeze it out of sight.
    #[schemars(range(min = 80, max = 1200))]
    pub min_size: u32,
    /// Terminal font size, in px.
    #[schemars(range(min = 9, max = 24))]
    pub font_size: u32,
    /// How the terminal draws its text.
    pub renderer: TerminalRenderer,
    /// `[[wikilinks]]` printed in a terminal are links: a click opens the note (Ctrl+click beside),
    /// the pointer on one previews it; a link to no note yet starts it.
    pub wikilinks: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum TerminalRenderer {
    /// WebGL: fast, and box-drawing lines join exactly (falls back to text when WebGL is missing).
    Gpu,
    /// Plain page text (the terminal's text is in the page, for tests and screen readers).
    Text,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PanelPosition {
    Bottom,
    Right,
}

/// Where a link to a web page opens.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum WebLinks {
    /// A tab of Kandinsky when the site lets itself be shown inside another page; else a browsing window, as below.
    #[default]
    Tab,
    /// A browsing window of Kandinsky: back / forward with Alt+← / Alt+→, ads blocked (below), Super+Shift+O hands the page to
    /// the desktop's browser.
    Window,
    /// The desktop's own browser.
    Browser,
}

/// When a notice (a failed schedule, a filed capture, a conflict copy, a plugin's word) also reaches the system's
/// notifications, outside Kandinsky's window.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum SystemNotices {
    /// Never: notices are only Kandinsky's own toasts.
    Off,
    /// Only failures (a scheduled job, a capture hook), whether or not Kandinsky is being looked at.
    Failures,
    /// When no window of Kandinsky is visible and focused, and failures always.
    #[default]
    Away,
    /// Every notice, also while you are looking at Kandinsky.
    Always,
}

/// Notices (docs/design/DESIGN-notifications.md).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct NotificationsConfig {
    /// When a notice also shows as a system notification (the desktop's, the phone's).
    pub system: SystemNotices,
    /// How many seconds a system notification stays on the desktop before the system puts it away; a failure stays
    /// three times as long. 0: until you close it. (A phone keeps its notifications by its own rules.)
    #[schemars(range(min = 0, max = 120))]
    pub system_seconds: u32,
    /// Show local desktop or toast reminders before upcoming calendar events and timed @date mentions.
    pub calendar_reminders: bool,
    /// Sources whose notices stay on the device that raised them (a plugin's id, `kandinsky`, a notifications source):
    /// every other vault notice also reaches your other devices through the vault's server, and is taken away on all
    /// of them when dismissed on one.
    pub this_device_only: Vec<String>,
}

impl Default for NotificationsConfig {
    fn default() -> Self {
        Self { system: SystemNotices::default(), system_seconds: 10, calendar_reminders: true, this_device_only: Vec::new() }
    }
}

/// Which view opens first when entering the Calendar pane.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum CalendarDefaultView {
    #[default]
    Month,
    Week,
    Agenda,
}

/// Which weekday opens each row in the Calendar.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum WeekStart {
    #[default]
    Monday,
    Sunday,
}

/// Native click-a-day calendar and event notes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
pub struct CalendarConfig {
    /// Folder where full-page event notes (`YYYY-MM-DD Title.md`) are created.
    pub events_dir: String,
    /// Default Calendar layout when opening the pane (`month`, `week`, `agenda`).
    pub default_view: CalendarDefaultView,
    /// First day of the week in grid views (`monday` or `sunday`).
    pub week_start: WeekStart,
    /// First hour displayed in the Week time grid (0–12).
    #[schemars(range(min = 0, max = 12))]
    pub day_start_hour: u8,
    /// Vault `.base` files whose dated items appear directly on the Calendar.
    pub bases: Vec<String>,
    /// Optional `.ics` subscription URLs or vault-relative paths merged into Calendar views.
    pub ics_feeds: Vec<String>,
}

impl Default for CalendarConfig {
    fn default() -> Self {
        Self {
            events_dir: "events".into(),
            default_view: CalendarDefaultView::default(),
            week_start: WeekStart::default(),
            day_start_hour: 8,
            bases: Vec::new(),
            ics_feeds: Vec::new(),
        }
    }
}

/// What closing the desktop window does.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum OnClose {
    /// Kandinsky keeps running in the tray: schedules, mail checks and notifications go on; the tray icon brings it back.
    #[default]
    Background,
    /// Kandinsky quits, and with it everything it runs in the background.
    Quit,
}

/// The desktop app (Linux, Windows, macOS): what happens around its window (docs/guides/SHELL.md, "The tray").
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct DesktopConfig {
    /// When the window is closed: keep running in the tray (where the desktop has one), or quit. The tray's menu can
    /// quit either way.
    pub on_close: OnClose,
    /// Minutes the window may stay hidden before its page is closed to give its memory back; Kandinsky keeps running in
    /// the tray, and opening it again reloads the page and its tabs. 0: keep the page.
    #[schemars(range(min = 0, max = 1440))]
    pub sleep_after_min: u32,
    /// Start Kandinsky, in the tray, when you log in, so its schedules and notifications run from the start.
    pub start_at_login: bool,
}

impl Default for DesktopConfig {
    fn default() -> Self {
        Self { on_close: OnClose::Background, sleep_after_min: 30, start_at_login: false }
    }
}

/// The web: links, and ad blocking in Kandinsky's browsing windows (docs/design/WEB-WINDOWS.md).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct WebConfig {
    /// Where a link to a web page (in a note, a mail, a plugin) opens.
    pub open_links: WebLinks,
    /// Block ads and trackers in Kandinsky's browsing windows: WebKit's own content blocker, fed from the lists below.
    pub block_ads: bool,
    /// Filter lists in Adblock Plus / uBlock Origin syntax, fetched once a week (uBlock's extended syntax — scriptlets —
    /// has no WebKit equivalent and is skipped). A change applies to the next window.
    pub filter_lists: Vec<String>,
}

impl Default for WebConfig {
    fn default() -> Self {
        Self {
            open_links: WebLinks::Tab,
            block_ads: true,
            filter_lists: vec![
                "https://easylist.to/easylist/easylist.txt".into(),
                "https://easylist.to/easylist/easyprivacy.txt".into(),
                "https://ublockorigin.github.io/uAssets/filters/filters.txt".into(),
            ],
        }
    }
}

/// File tree.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct FilesConfig {
    /// Show folders from the ignore list (dimmed) in the file tree.
    pub show_ignored: bool,
    /// Show dotfiles and dot-folders (except `.git`).
    pub show_hidden: bool,
    /// Mark changed files in the tree from git (M modified, A added, U untracked, D deleted, R renamed,
    /// C conflict); folders holding changes get a dot.
    pub git_status: bool,
    /// The view each file extension opens in, when not Kandinsky's usual one (`tsv = "editor"`,
    /// `dat = "table"`, `json = "plugin:runs"`). Set from "Open with… → always".
    pub open_with: std::collections::BTreeMap<String, String>,
}

/// PDF reader and annotator.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct PdfConfig {
    /// Colour a new highlight, pen stroke or text note starts with.
    pub color: AnnotationColor,
    /// Pen (ink) stroke width.
    #[schemars(range(min = 1, max = 12))]
    pub ink_thickness: u32,
    /// Zoom a PDF opens at.
    pub open_zoom: PdfZoom,
    /// Also export annotations to the paper's reading note every time the PDF is saved.
    pub export_on_save: bool,
    /// What reads PDFs: the reader, covers, thumbnails, previews and embedded pages. One engine per document, never
    /// both; a file the chosen one cannot open offers the other.
    pub engine: PdfEngine,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PdfEngine {
    /// PDFium (WebAssembly, in a worker): fast on scans and books.
    Pdfium,
    /// pdf.js: the backup.
    Pdfjs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum AnnotationColor {
    Yellow,
    Green,
    Blue,
    Pink,
    Red,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum PdfZoom {
    /// Fit the page width.
    PageWidth,
    /// Whole page visible.
    PageFit,
    /// 100 %.
    Actual,
}

impl Default for PdfConfig {
    fn default() -> Self {
        Self { color: AnnotationColor::Yellow, ink_thickness: 2, open_zoom: PdfZoom::PageWidth, export_on_save: false, engine: PdfEngine::Pdfium }
    }
}

/// Drawing: Excalidraw (in Kandinsky). An `.rnote` is an input the Rnote plugin converts into one.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct DrawConfig {
    /// Folder where "New drawing" creates `.excalidraw` files.
    pub dir: String,
    /// Drawings open as a notepad (the Boox's look: its bar of pens and paper, fingers move the page). Off: plain
    /// Excalidraw with its own toolbar. An e-ink screen always has the notepad.
    pub notepad: bool,
    /// The pages a new drawing gets. Ask: chosen each time from the list.
    pub page_format: PageFormat,
    // ── the notepad: the Boox's (org.kandinsky.notepad) and the desktop's pen mode (draw-excalidraw.ts) start from the
    // same pen, paper, width, colour, snapping and recogniser; scribble, eraser, shape and text size are the Boox's ──
    /// Pen at the start (knote2's pens, Boox Notes'); the pen menu changes it while drawing.
    pub pen: NotepadPen,
    /// Paper of a new page.
    pub paper: NotepadPaper,
    /// Hold the pen still for half a second at the end of a stroke: a line, rectangle, ellipse or triangle drawn
    /// cleanly, as Boox Notes does.
    pub snap: bool,
    /// Shape recogniser. openink: boox_5c_re's trained one (lines, boxes, ellipses, triangles, polygons, arcs,
    /// arrows); kandinsky: the earlier one (lines, boxes, ellipses, triangles).
    pub shapes: ShapeRecogniser,
    /// Scribble back and forth over strokes (as Boox Notes does) and they are erased instead of the scribble kept
    /// (the Boox's notepad).
    pub scribble: bool,
    /// A drawing opens with the pen, width and colour in hand when the notepad last closed; off: the defaults below.
    pub remember_pen: bool,
    /// Pen width at the start.
    pub width: PenWidth,
    /// Colour at the start.
    pub color: PenColor,
    /// Eraser (the Boox's notepad). Whole strokes: a touch takes the stroke; part of strokes: only where the eraser
    /// passes.
    pub eraser: EraserMode,
    /// Shape at the start (the Boox's notepad).
    pub shape: StartShape,
    /// Text size at the start (the Boox's notepad).
    pub text_size: TextSize,
    /// A notebook shows one page filling the screen: the fingers zoom into it but never out of it or past its edges; a
    /// swipe from a side or the arrows turn it. Off: the canvas pans and zooms freely.
    pub page_mode: bool,
    /// A notebook's pages as a grid on one canvas, as Rnote lays them out (1: one under another).
    #[schemars(range(min = 1, max = 4))]
    pub per_row: u32,
}

/// Declares a setting's choices: each variant written as the given name (the names the notepad has always used).
macro_rules! choices {
    ($(#[$m:meta])* $name:ident { $($(#[$vm:meta])* $v:ident = $s:literal),+ $(,)? }) => {
        $(#[$m])*
        #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
        #[ts(export)]
        pub enum $name { $($(#[$vm])* #[serde(rename = $s)] $v,)+ }
        impl $name {
            pub fn as_str(self) -> &'static str { match self { $(Self::$v => $s,)+ } }
        }
    };
}
choices!(/// knote2's pens.
    NotepadPen { Ballpoint = "ballpoint", #[default] Fountain = "fountain", Brush = "brush", Marker = "marker", Square = "square", Pencil = "pencil", Charcoal = "charcoal" });
choices!(/// A new page's paper.
    NotepadPaper { #[default] Blank = "blank", Lines = "lines", Grid = "grid", Dots = "dots", Fine = "fine", Graph = "graph", Staff = "staff" });
// `atlas`: the same recogniser, as a config from before the rename names it (legacy.rs SHAPES)
choices!(ShapeRecogniser { #[default] Openink = "openink", #[serde(alias = "atlas")] Kandinsky = "kandinsky" });
choices!(PenWidth { Thin = "thin", #[default] Normal = "normal", Thick = "thick", VeryThick = "very thick" });
choices!(PenColor { #[default] Black = "black", DarkGrey = "dark grey", LightGrey = "light grey", Red = "red", Blue = "blue", Green = "green", Orange = "orange", Purple = "purple" });
choices!(EraserMode { #[default] WholeStrokes = "whole strokes", PartOfStrokes = "part of strokes" });
choices!(StartShape { Line = "line", Arrow = "arrow", #[default] Rectangle = "rectangle", Ellipse = "ellipse", Diamond = "diamond", Triangle = "triangle", Axes = "axes", AxesFull = "axes_full" });
choices!(TextSize { Small = "small", #[default] Medium = "medium", Large = "large", VeryLarge = "very large" });

/// A new drawing's pages (ui/src/lib/draw-new.ts draws each).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "kebab-case")]
#[ts(export)]
pub enum PageFormat {
    /// Chosen each time a drawing is made.
    #[default]
    Ask,
    /// Pages the shape of the Boox Note Air's screen.
    Boox,
    /// The Boox Note Air's screen turned: landscape pages.
    BooxLandscape,
    /// A4 pages, portrait (210 × 297 mm): older drawings. A5 and Letter were taken out; a setting
    /// still naming them is read as A4.
    #[serde(alias = "a5", alias = "letter")]
    A4,
    /// A4 pages, landscape.
    A4Landscape,
    /// No pages: endless in every direction.
    Canvas,
    /// No pages: an origin at the top left, growing right and down.
    Corner,
}

impl Default for DrawConfig {
    fn default() -> Self {
        Self {
            dir: "notes/drawings".into(),
            notepad: true,
            page_format: PageFormat::Ask,
            pen: NotepadPen::default(),
            paper: NotepadPaper::default(),
            snap: true,
            shapes: ShapeRecogniser::default(),
            scribble: true,
            remember_pen: true,
            width: PenWidth::default(),
            color: PenColor::default(),
            eraser: EraserMode::default(),
            shape: StartShape::default(),
            text_size: TextSize::default(),
            page_mode: true,
            per_row: 4,
        }
    }
}

/// The Activity card on Today.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct ActivityConfig {
    /// Show commits made by Claude (co-authored).
    pub show_claude: bool,
    /// Show housekeeping commits (only history, session logs, HTML views touched) instead of one summary line.
    pub show_housekeeping: bool,
    /// List every file made or changed, not only notes (pictures, data, a run's output).
    pub show_files: bool,
    /// Changed files in the same folder collapse into one row from this many on.
    #[schemars(range(min = 2, max = 50))]
    pub group_threshold: u32,
}

/// Writing in a note while a film plays (docs/design/DESIGN-video-player.md §5).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(default)]
#[ts(export)]
pub struct PlayerConfig {
    /// Typing in a note pauses the film that plays, so nothing is missed while a thought is written down.
    pub pause_on_type: bool,
    /// Seconds without a key after which a film paused by typing plays on (0: it stays paused until you play it).
    #[schemars(range(min = 0, max = 60))]
    pub resume_after: u32,
    /// A line started while a film plays begins with the time, as a link that seeks it (`[[film#t=1:02:03]]`).
    pub stamp_lines: bool,
}

impl Default for PlayerConfig {
    fn default() -> Self {
        Self { pause_on_type: false, resume_after: 2, stamp_lines: false }
    }
}

/// Where a new vault's daily logs go.
pub const DEFAULT_LOG_DIR: &str = "notes/log";

impl Default for Config {
    fn default() -> Self {
        Self {
            log_dir: DEFAULT_LOG_DIR.into(),
            log_template: String::new(),
            log_folders: String::new(),
            focus: "FOCUS.md".into(),
            home: "Home.page".into(),
            ignore: ["runs", "lib", "archive", "node_modules", "target", ".git"].map(String::from).to_vec(),
            vim: false,
            developer_mode: false,
            ui: UiConfig::default(),
            editor: EditorConfig::default(),
            terminal: TerminalConfig::default(),
            files: FilesConfig::default(),
            activity: ActivityConfig::default(),
            pdf: PdfConfig::default(),
            draw: DrawConfig::default(),
            lsp: LspConfig::default(),
            latex: LatexConfig::default(),
            automation: AutomationConfig::default(),
            plugins: PluginsConfig::default(),
            notes: NotesConfig::default(),
            calendar: CalendarConfig::default(),
            web: WebConfig::default(),
            notifications: NotificationsConfig::default(),
            desktop: DesktopConfig::default(),
            player: PlayerConfig::default(),
        }
    }
}

impl Default for UiConfig {
    fn default() -> Self {
        Self { theme: Theme::System, accent: String::new(), palette: Palette::default(), palette_dark: None, contrast: Contrast::default(), shape: Shape::default(), ui_font: String::new(), font_size: 14, gpu_rendering: GpuRendering::Auto, css_snippets_off: Vec::new(), tabs: TabsLayout::Horizontal, one_tab: false, new_tabs_first: false, side_panel: SidePanelPlace::Dock, motion: Motion::default(), notices: NoticeCorner::default(), eink: Eink::Auto, eink_refresh: EinkRefresh::Often, restore_layout: true, tab_preview: true, share_place: true, tab_switcher: TabSwitcher::Glance, sleep_after_min: 10, awake_tabs: 8, libraries: Vec::new(), apps_order: Vec::new(), apps_hidden: Vec::new(), obsidian_theme: String::new() }
    }
}

impl Default for EditorConfig {
    fn default() -> Self {
        Self {
            code_font: "JetBrains Mono".into(),
            code_font_size: 14,
            prose_font: "Inter".into(),
            prose_font_size: 15,
            line_numbers: true,
            wrap_code: false,
            indent_guides: true,
            minimap: false,
            breadcrumbs: true,
            link_completion: true,
            citation_completion: true,
            slash_menu: true,
            fold_headings: true,
            backlinks: true,
            inline_title: true,
            heading_renames: true,
            typewriter: false,
            vim_keys: VimKeys::Classic,
            vim_clipboard: true,
            math_preview: true,
            link_preview: true,
            task_chips: true,
            task_suggest: TaskSuggestMode::Always,
            task_short_forms: true,
            autosave_code: false,
            live: true,
            properties: PropertiesView::Inline,
            properties_spec: "templates/properties.yaml".into(),
            format_bar: false,
            floating_toolbar: true,
            rich_paste: true,
            code_bar: true,
            git_gutter: true,
            index_exclude: vec!["docs/memory".into()],
            date_names: DateNames::English,
            date_format: String::new(),
            strict_line_breaks: false,
            attachment_folder: "attachments".into(),
            prose_line_height: 1.68,
            prose_width: 88,
        }
    }
}

impl Default for TerminalConfig {
    fn default() -> Self {
        Self {
            position: PanelPosition::Bottom,
            min_size: 280,
            font_size: 13,
            renderer: TerminalRenderer::Gpu,
            wikilinks: true,
        }
    }
}

impl Default for FilesConfig {
    fn default() -> Self {
        Self { show_ignored: true, show_hidden: false, git_status: true, open_with: Default::default() }
    }
}

impl Default for ActivityConfig {
    fn default() -> Self {
        Self { show_claude: true, show_housekeeping: false, show_files: false, group_threshold: 3 }
    }
}

/// Legacy installations remain on disk but cannot start, including in Developer Mode.
pub const RETIRED_PLUGINS: &[&str] = &["solver", "antigravity", "gemini", "claude"];

/// Plugins gated behind `Config::developer_mode` (hidden from catalog and effectively off when `developer_mode == false`).
pub const DEV_GATED_PLUGINS: &[&str] = &[
    "oracle-runner",
    "ssh",
    "run-tools",
    "syncthing",
    "zstd",
    "rnote",
    "kiwix",
    "copyparty",
    "finance",
    "jellyfin",
    "audiobookshelf",
];

/// Example plugins never shown in the user-facing plugin catalog.
pub const EXAMPLE_EXCLUDED_PLUGINS: &[&str] = &[
    "freshrss",
    "helper-js",
    "immich",
    "paperless",
    "ttrpg",
    "wordcount",
];

/// The config files parsed last, per vault: (stamp, config, (set_log_dir, set_templates, set_attachment_folder)).
mod parsed {
    use super::Config;
    use crate::file_stamp::FileStamp;
    use std::collections::HashMap;
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, MutexGuard};

    type Kept = HashMap<PathBuf, (FileStamp, Config, (bool, bool, bool))>;

    fn kept() -> MutexGuard<'static, Kept> {
        static KEPT: std::sync::LazyLock<Mutex<Kept>> = std::sync::LazyLock::new(Mutex::default);
        // a poisoned lock only means a panic elsewhere; the table is still whole
        KEPT.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(super) fn get(path: &Path, stamp: &FileStamp) -> Option<(Config, (bool, bool, bool))> {
        kept().get(path).filter(|(s, ..)| s == stamp).map(|(_, c, set)| (c.clone(), *set))
    }

    pub(super) fn put(path: &Path, stamp: FileStamp, c: &Config, set: (bool, bool, bool)) {
        kept().insert(path.to_path_buf(), (stamp, c.clone(), set));
    }

    pub(super) fn forget(path: &Path) {
        kept().remove(path);
    }
}

impl Config {
    /// Whether plugin `id` is gated behind `developer_mode`.
    pub fn is_dev_gated_plugin(id: &str) -> bool {
        DEV_GATED_PLUGINS.contains(&id)
    }

    /// Whether plugin `id` is an internal/example plugin excluded from the user catalog.
    pub fn is_example_plugin(id: &str) -> bool {
        EXAMPLE_EXCLUDED_PLUGINS.contains(&id) || RETIRED_PLUGINS.contains(&id)
    }

    /// Whether plugin `id` is effectively switched off in this vault (`plugins.off`, or dev-gated while `!developer_mode`).
    /// Never write this back to `config.toml` (`set_off` mutates the raw `plugins.off` list only).
    pub fn is_plugin_effectively_off(&self, id: &str) -> bool {
        RETIRED_PLUGINS.contains(&id)
            || (id == BuiltinPlugin::Manuscripts.id() && !self.plugins.is_on(BuiltinPlugin::Manuscripts))
            || self.plugins.off.iter().any(|x| x == id)
            || (!self.developer_mode && Self::is_dev_gated_plugin(id))
    }

    /// Effective `off` list combining `self.plugins.off` with `DEV_GATED_PLUGINS` when `!self.developer_mode`.
    pub fn effective_plugins_off(&self) -> Vec<String> {
        let mut out = self.plugins.off.clone();
        let manuscripts = BuiltinPlugin::Manuscripts;
        if !self.plugins.is_on(manuscripts) && !out.iter().any(|x| x == manuscripts.id()) {
            out.push(manuscripts.id().into());
        }
        for &id in RETIRED_PLUGINS {
            if !out.iter().any(|x| x == id) { out.push(id.into()); }
        }
        if !self.developer_mode {
            for &id in DEV_GATED_PLUGINS {
                if !out.iter().any(|x| x == id) {
                    out.push(id.to_string());
                }
            }
        }
        out
    }

    /// Missing file → defaults. A malformed file is an error so the user sees it, not a silent reset. Nearly every
    /// request asks for it: the parsed file is kept while its size, time and inode stay the same (any write changes
    /// them; `save` forgets it outright).
    pub fn load(root: &Path) -> anyhow::Result<Self> {
        let path = crate::state_dir::join(root, CONFIG_FILE);
        let stamp = match crate::file_stamp::seen(&path) {
            crate::file_stamp::Seen::Stamped(s) => Some(s),
            _ => None,
        };
        let (mut c, (set_log, set_templates, set_attach)) = match stamp.as_ref().and_then(|s| parsed::get(&path, s)) {
            Some(hit) => hit,
            None => {
                let (c, set_flags) = match std::fs::read_to_string(&path) {
                    Ok(text) => {
                        let (cfg, doc) = parse(&text).map_err(|e| anyhow::anyhow!("{}: {e}", path.display()))?;
                        let set_log = doc.get("log_dir").is_some();
                        let set_tpl = doc.get("notes").and_then(|t| t.get("templates")).is_some();
                        let set_att = doc.get("editor").and_then(|t| t.get("attachment_folder")).is_some();
                        (cfg, (set_log, set_tpl, set_att))
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => (Self::default(), (false, false, false)),
                    Err(e) => return Err(e.into()),
                };
                if let Some(s) = stamp {
                    parsed::put(&path, s, &c, set_flags);
                }
                (c, set_flags)
            }
        };
        Self::apply_vault_defaults(&mut c, root, set_log, set_templates, set_attach);
        Ok(c)
    }

    fn apply_vault_defaults(&mut self, root: &Path, set_log: bool, set_templates: bool, set_attach: bool) {
        // a vault from before the log moved under notes/ keeps writing where its logs are
        if !set_log && self.log_dir == DEFAULT_LOG_DIR && root.join("log").is_dir() && !root.join(DEFAULT_LOG_DIR).exists() {
            self.log_dir = "log".into();
        }
        // a vault using Obsidian Templater's `templates_folder` (e.g. `zMeta/Templates`) without `templates/`
        if !set_templates && self.notes.templates == "templates" && !root.join("templates").exists() {
            if let Some(obs) = Self::obsidian_templates_dir(root) {
                self.notes.templates = obs;
            }
        }
        // a vault with `.obsidian/app.json` `attachmentFolderPath` keeps its Obsidian attachment folder unless configured
        if !set_attach && self.editor.attachment_folder == "attachments" && !root.join("attachments").exists() {
            if let Some(obs) = Self::obsidian_attachment_dir(root) {
                self.editor.attachment_folder = obs;
            }
        }
    }

    /// JSON schema (titles, descriptions, enums, ranges) that the Settings pane renders.
    /// The config's JSON schema, with what Settings shows on every client: labels, choices' labels, hosts
    /// (settings_layout.rs).
    pub fn schema() -> serde_json::Value {
        let mut s = serde_json::to_value(schemars::schema_for!(Config)).unwrap_or_default();
        crate::settings_layout::annotate(&mut s);
        s
    }

    /// Writes only the keys whose value changed, into the existing file, keeping its comments and
    /// layout. The result is re-parsed before it replaces the file, so a bad write never lands.
    /// Under the file's lock: two saves at once (two windows' Settings) each change the file as the other left it.
    pub fn save(root: &Path, new: &Config) -> anyhow::Result<()> {
        let path = crate::state_dir::join(root, CONFIG_FILE);
        crate::vault_write::locked(&path, || Ok(Self::save_now(root, &path, new)))?
    }

    pub(crate) fn revision(&self) -> crate::Result<String> {
        use sha2::{Digest, Sha256};
        let bytes = serde_json::to_vec(self).map_err(anyhow::Error::from)?;
        Ok(format!("\"config-{:x}\"", Sha256::digest(bytes)))
    }

    /// Settings submits the whole document. Compare under the same lock as
    /// the write so a reset cannot revert edits made in another window.
    pub(crate) fn save_from_editor(&self, root: &Path, expected: Option<&str>) -> crate::Result<bool> {
        let path = crate::state_dir::join(root, CONFIG_FILE);
        crate::vault_write::locked(&path, || {
            parsed::forget(&path);
            let current = Self::load(root)?;
            if let Some(tag) = expected {
                if current.revision()? != tag {
                    return Err(crate::Error::Conflict { current: None });
                }
            }
            Self::save_now(root, &path, self).map_err(|e| crate::Error::BadRequest(format!("{e:#}")))?;
            Ok(current.developer_mode)
        })
    }

    fn save_now(root: &Path, path: &Path, new: &Config) -> anyhow::Result<()> {
        parsed::forget(path);
        let text = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(e.into()),
        };
        let old = toml::Value::try_from(Self::load(root)?)?;
        let mut doc = parse(&text)?.1;
        let new_v = toml::Value::try_from(new)?;
        merge_changed(
            doc.as_table_mut(),
            old.as_table(),
            new_v.as_table().ok_or_else(|| anyhow::anyhow!("config is not a table"))?,
        );
        let out = doc.to_string();
        let (mut check, check_doc) = parse(&out)?;
        check.apply_vault_defaults(
            root,
            check_doc.get("log_dir").is_some(),
            check_doc.get("notes").and_then(|t| t.get("templates")).is_some(),
            check_doc.get("editor").and_then(|t| t.get("attachment_folder")).is_some(),
        );
        anyhow::ensure!(&check == new, "config did not round-trip; not written");
        crate::vault_write::write(path, out.as_bytes())?;
        Ok(())
    }

    /// Whether a workspace-relative path (forward slashes) falls under the ignore list.
    pub fn is_ignored(&self, rel: &str) -> bool {
        matches_any(&self.ignore, rel)
    }

    /// An agent's own file (`editor.index_exclude`): kept apart from the user's notes everywhere but
    /// the file tree.
    pub fn is_agent_file(&self, rel: &str) -> bool {
        matches_any(&self.editor.index_exclude, rel)
    }

    /// Markdown that is not one of the user's notes for the index (backlinks, graph, Bases, tasks):
    /// `editor.index_exclude`, and the note templates — a template says `type: project` without
    /// being a project.
    pub fn index_excluded(&self, rel: &str) -> bool {
        self.is_agent_file(rel) || self.in_templates(rel)
    }

    /// The note templates' folder (`[notes] templates`); None when it is empty: no templates, never the vault's top.
    pub fn templates_dir(&self) -> Option<&str> {
        Some(self.notes.templates.trim().trim_matches('/')).filter(|d| !d.is_empty())
    }

    /// Read-only lookup of Obsidian Templater (`templates_folder`) or core Templates (`folder`) when the default
    /// `templates/` folder does not exist in `root`. Never mutates `.obsidian`.
    pub fn obsidian_templates_dir(root: &Path) -> Option<String> {
        for (rel, key) in [
            (".obsidian/plugins/templater-obsidian/data.json", "templates_folder"),
            (".obsidian/templates.json", "folder"),
        ] {
            let Ok(text) = std::fs::read_to_string(root.join(rel)) else { continue };
            let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { continue };
            let Some(raw) = v.get(key).and_then(serde_json::Value::as_str) else { continue };
            let dir = raw.trim().replace('\\', "/");
            let dir = dir.trim_matches('/');
            if !dir.is_empty() && !dir.split('/').any(|p| p == ".." || p.is_empty()) && root.join(dir).is_dir() {
                return Some(dir.to_string());
            }
        }
        None
    }

    /// Read-only lookup of Obsidian's `.obsidian/app.json` `attachmentFolderPath` when `attachments/` is absent.
    pub fn obsidian_attachment_dir(root: &Path) -> Option<String> {
        let text = std::fs::read_to_string(root.join(".obsidian/app.json")).ok()?;
        let v: serde_json::Value = serde_json::from_str(&text).ok()?;
        let raw = v.get("attachmentFolderPath").and_then(serde_json::Value::as_str)?.trim().replace('\\', "/");
        if raw == "." || raw == "./" {
            return Some(String::new());
        }
        let dir = raw.strip_prefix("./").unwrap_or(&raw).trim_matches('/');
        if dir.is_empty() || raw.starts_with('/') || dir.contains(':') || dir.split('/').any(|p| p == ".." || p.is_empty()) {
            return None;
        }
        Some(dir.to_string())
    }

    /// The vault's effective templates folder: `[notes] templates`, auto-detecting Obsidian's `templates_folder`
    /// (e.g. `zMeta/Templates`) when `notes.templates` is at its `"templates"` default and `templates/` is absent.
    pub fn templates_dir_in(&self, root: &Path) -> Option<String> {
        let configured = self.templates_dir()?;
        if configured == "templates" && !root.join("templates").exists() {
            if let Some(obs) = Self::obsidian_templates_dir(root) {
                return Some(obs);
            }
        }
        Some(configured.to_string())
    }

    /// The inbox folder (`[notes] inbox`); None when it is empty: no inbox — every note at the top is not a capture.
    pub fn inbox_dir(&self) -> Option<&str> {
        Some(self.notes.inbox.trim().trim_matches('/')).filter(|d| !d.is_empty())
    }

    /// `rel` is inside the templates folder.
    pub fn in_templates(&self, rel: &str) -> bool {
        self.templates_dir().is_some_and(|d| rel.strip_prefix(d).is_some_and(|r| r.starts_with('/')))
    }
}

/// Whether a pattern names one place in the vault (it has a `/`: `refs/zotero`, or `/runs` for a
/// top-level entry) rather than a name to match at any depth (`target`, `node_modules`).
pub fn is_path_pattern(pat: &str) -> bool {
    pat.starts_with('/') || pat.trim_matches('/').contains('/')
}

/// A path pattern is that entry and everything under it; a bare name matches at any depth.
pub fn matches_any(pats: &[String], rel: &str) -> bool {
    pats.iter().any(|pat| {
        let path = is_path_pattern(pat);
        let pat = pat.trim_matches('/');
        if path {
            rel.strip_prefix(pat).is_some_and(|r| r.is_empty() || r.starts_with('/'))
        } else {
            rel.split('/').any(|seg| seg == pat)
        }
    })
}

fn merge_changed(doc: &mut toml_edit::Table, old: Option<&toml::Table>, new: &toml::Table) {
    // a key gone from the new value (an entry removed from a map like `open_with`) leaves the file
    for k in old.into_iter().flat_map(|o| o.keys()).filter(|k| !new.contains_key(*k)) {
        doc.remove(k);
    }
    for (k, v) in new {
        let was = old.and_then(|o| o.get(k));
        if let toml::Value::Table(sub) = v {
            let entry = doc.entry(k).or_insert_with(|| {
                let mut t = toml_edit::Table::new();
                t.set_implicit(true);
                toml_edit::Item::Table(t)
            });
            if let Some(t) = entry.as_table_mut() {
                merge_changed(t, was.and_then(toml::Value::as_table), sub);
            }
        } else if was != Some(v) {
            doc[k.as_str()] = toml_edit::value(edit_value(v));
        }
    }
}

fn edit_value(v: &toml::Value) -> toml_edit::Value {
    match v {
        toml::Value::String(s) => s.as_str().into(),
        toml::Value::Integer(i) => (*i).into(),
        toml::Value::Float(f) => (*f).into(),
        toml::Value::Boolean(b) => (*b).into(),
        toml::Value::Array(a) if a.iter().any(toml::Value::is_table) => {
            let mut out: toml_edit::Array = a.iter().map(edit_value).collect();
            for v in out.iter_mut() {
                v.decor_mut().set_prefix("\n  ");
            }
            out.set_trailing("\n");
            out.set_trailing_comma(true);
            toml_edit::Value::Array(out)
        }
        toml::Value::Array(a) => toml_edit::Value::Array(a.iter().map(edit_value).collect()),
        toml::Value::Table(t) => {
            let blank = |v: &toml::Value| matches!(v, toml::Value::String(s) if s.is_empty()) || *v == toml::Value::Boolean(false);
            let fields = t.iter().filter(|(_, v)| !blank(v));
            let (id, rest): (Vec<_>, Vec<_>) = fields.partition(|(k, _)| k.as_str() == "id");
            toml_edit::Value::InlineTable(id.into_iter().chain(rest).map(|(k, v)| (k.as_str(), edit_value(v))).collect())
        }
        other => other.to_string().parse().unwrap_or_else(|_| other.to_string().into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_windows_beta_uses_its_own_catalog_without_changing_shared_settings() {
        let mut plugins = PluginsConfig::default();
        if cfg!(windows) && !env!("CARGO_PKG_VERSION_PRE").is_empty() {
            assert!(plugins.catalog_url().ends_with(&format!("/download/v{}/plugins.json", env!("CARGO_PKG_VERSION"))));
        } else {
            assert_eq!(plugins.catalog_url(), RELEASE_INDEX);
        }
        assert_eq!(plugins.release_index, RELEASE_INDEX);
        plugins.release_index = "https://example.org/plugins.json".into();
        assert_eq!(plugins.catalog_url(), plugins.release_index);
        plugins.release_index.clear();
        assert_eq!(plugins.catalog_url(), "");
    }

    #[test]
    fn manuscripts_require_an_explicit_opt_in_in_existing_vaults() {
        let mut plugins: PluginsConfig = toml::from_str("off = ['latex']").unwrap();
        assert!(!plugins.is_on(BuiltinPlugin::Manuscripts));
        assert!(plugins.is_on(BuiltinPlugin::Library));
        plugins.opt_in.push("manuscripts".into());
        assert!(plugins.is_on(BuiltinPlugin::Manuscripts));
        plugins.off.push("manuscripts".into());
        assert!(!plugins.is_on(BuiltinPlugin::Manuscripts));
    }

    #[test]
    fn the_palettes_old_name_reads_as_kandinsky() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "[ui]\npalette = \"atlas\"\npalette_dark = \"atlas\"\n").unwrap();
        let ui = Config::load(dir.path()).unwrap().ui;
        assert_eq!((ui.palette, ui.palette_dark), (Palette::Kandinsky, Some(Palette::Kandinsky)));
    }

    #[test]
    fn the_recognisers_old_name_reads_as_the_same_one() {
        #[derive(serde::Deserialize)]
        struct S {
            shapes: ShapeRecogniser,
        }
        assert_eq!(toml::from_str::<S>("shapes = \"atlas\"").unwrap().shapes, ShapeRecogniser::Kandinsky);
        assert_eq!(toml::from_str::<S>("shapes = \"kandinsky\"").unwrap().shapes, ShapeRecogniser::Kandinsky);
        assert_eq!(ShapeRecogniser::Kandinsky.as_str(), "kandinsky", "written with the current name");
    }

    #[test]
    fn a_kept_config_is_read_again_when_the_file_changes() {
        let d = tempfile::tempdir().unwrap();
        let file = crate::state_dir::join(d.path(), CONFIG_FILE);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        let ago = |s: u64| std::time::SystemTime::now() - std::time::Duration::from_secs(s);
        let write = |text: &str, at| {
            std::fs::write(&file, text).unwrap(); // in place: the same inode, and here the same size
            std::fs::File::options().write(true).open(&file).unwrap().set_modified(at).unwrap();
        };
        write("log_dir = \"a\"\n", ago(60));
        assert_eq!(Config::load(d.path()).unwrap().log_dir, "a");
        assert_eq!(Config::load(d.path()).unwrap().log_dir, "a", "kept");
        write("log_dir = \"b\"\n", ago(30));
        assert_eq!(Config::load(d.path()).unwrap().log_dir, "b", "a new time is a new version");
        write("log_dir = \"c\"\n", std::time::SystemTime::now());
        assert_eq!(Config::load(d.path()).unwrap().log_dir, "c", "just written: never taken from what was kept");
    }

    #[test]
    fn the_contrast_scheme_taken_out_reads_as_phosphor() {
        // Phosphor took its place: a vault's day or night scheme naming it must still load
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "[ui]\npalette = \"contrast\"\npalette_dark = \"contrast\"\n").unwrap();
        let ui = Config::load(dir.path()).unwrap().ui;
        assert_eq!((ui.palette, ui.palette_dark), (Palette::Phosphor, Some(Palette::Phosphor)));
    }

    #[test]
    fn a_page_format_taken_out_reads_as_a4() {
        // A5 and Letter were removed: a vault's setting naming them must still load
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        for old in ["a5", "letter"] {
            std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), format!("[draw]\npage_format = \"{old}\"\n")).unwrap();
            assert_eq!(Config::load(dir.path()).unwrap().draw.page_format, PageFormat::A4, "{old}");
        }
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "[draw]\npage_format = \"boox-landscape\"\n").unwrap();
        assert_eq!(Config::load(dir.path()).unwrap().draw.page_format, PageFormat::BooxLandscape);
    }

    #[test]
    fn defaults_when_missing() {
        let dir = tempfile::tempdir().unwrap();
        let c = Config::load(dir.path()).unwrap();
        assert_eq!(c, Config::default());
        assert_eq!(c.log_dir, "notes/log");
        // a vault whose logs are in log/ already keeps them there, unless it says otherwise
        std::fs::create_dir_all(dir.path().join("log")).unwrap();
        assert_eq!(Config::load(dir.path()).unwrap().log_dir, "log");
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "log_dir = \"notes/log\"\n").unwrap();
        assert_eq!(Config::load(dir.path()).unwrap().log_dir, "notes/log");
        assert_eq!(c.focus, "FOCUS.md");
        assert!(!c.vim, "vim is asked for, never assumed");
        assert!(!c.developer_mode, "developer mode is off by default");
        assert_eq!(c.ui.palette, Palette::Plain, "plain palette is the default");
        assert!(c.editor.floating_toolbar && c.editor.rich_paste);
        assert!(c.ignore.contains(&"node_modules".to_string()));
    }

    #[test]
    fn developer_mode_effective_plugins_and_obsidian_attachment_folder() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".obsidian")).unwrap();
        std::fs::write(dir.path().join(".obsidian/app.json"), "{\"attachmentFolderPath\":\"zAttachments\"}\n").unwrap();
        let mut c = Config::load(dir.path()).unwrap();
        assert_eq!(c.editor.attachment_folder, "zAttachments");
        assert!(c.is_plugin_effectively_off("solver"));
        assert!(c.is_plugin_effectively_off("claude"));
        assert!(!c.is_plugin_effectively_off("dataview"));
        assert!(c.is_plugin_effectively_off("manuscripts"));
        assert!(c.effective_plugins_off().iter().any(|id| id == "manuscripts"));
        c.plugins.opt_in.push("manuscripts".into());
        assert!(!c.is_plugin_effectively_off("manuscripts"));
        assert!(!c.effective_plugins_off().iter().any(|id| id == "manuscripts"));
        c.developer_mode = true;
        for &id in RETIRED_PLUGINS { assert!(c.is_plugin_effectively_off(id)); }
        assert!(!c.is_plugin_effectively_off("ssh"));
        c.plugins.off.push("solver".into());
        assert!(c.is_plugin_effectively_off("solver"));
    }

    #[test]
    fn partial_file_keeps_other_defaults() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "log_dir = \"journal\"\nvim = true\n").unwrap();
        let c = Config::load(dir.path()).unwrap();
        assert_eq!(c.log_dir, "journal");
        assert!(c.vim);
        assert_eq!(c.focus, "FOCUS.md");
        assert_eq!(c.ignore, Config::default().ignore);
    }

    #[test]
    fn malformed_file_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "log_dir = [").unwrap();
        assert!(Config::load(dir.path()).is_err());
    }

    #[test]
    fn a_map_entry_removed_in_settings_leaves_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut c = Config::default();
        c.files.open_with.insert("tsv".into(), "editor".into());
        c.files.open_with.insert("dat".into(), "table".into());
        Config::save(dir.path(), &c).unwrap();
        c.files.open_with.remove("tsv");
        Config::save(dir.path(), &c).unwrap();
        let text = std::fs::read_to_string(crate::state_dir::join(dir.path(), CONFIG_FILE)).unwrap();
        assert!(!text.contains("tsv") && text.contains("dat = \"table\""), "{text}");
        assert_eq!(Config::load(dir.path()).unwrap(), c);
    }

    #[test]
    fn latex_keys_of_the_editor_section_move_to_latex() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        let old = "[editor]\nlatex_snippets = false\nlatex_snippets_file = \"s.js\" # mine\nlatex_snippet_variables_file = \"v.js\"\nbacklinks = false\n";
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), old).unwrap();
        let mut c = Config::load(dir.path()).unwrap();
        assert_eq!(c.latex, LatexConfig { snippets: false, snippets_file: "s.js".into(), variables_file: "v.js".into() });
        assert!(!c.editor.backlinks);
        // the next save writes the new shape; the value and its comment survive
        c.ui.font_size = 15;
        Config::save(dir.path(), &c).unwrap();
        let text = std::fs::read_to_string(crate::state_dir::join(dir.path(), CONFIG_FILE)).unwrap();
        assert!(!text.contains("latex_snippet") && text.contains("[latex]") && text.contains("# mine"), "{text}");
        assert_eq!(Config::load(dir.path()).unwrap(), c);
    }

    #[test]
    fn editor_rejects_a_stale_settings_document() {
        let dir = tempfile::tempdir().unwrap();
        let mut a = Config::load(dir.path()).unwrap();
        let old = a.revision().unwrap();
        let mut b = a.clone();
        a.vim = !a.vim;
        a.save_from_editor(dir.path(), Some(&old)).unwrap();
        b.ui.font_size = 15;
        assert!(matches!(b.save_from_editor(dir.path(), Some(&old)), Err(crate::Error::Conflict { .. })));
        assert_eq!(Config::load(dir.path()).unwrap(), a);
    }

    #[test]
    fn save_keeps_comments_and_writes_only_changes() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".kandinsky")).unwrap();
        std::fs::write(crate::state_dir::join(dir.path(), CONFIG_FILE), "# mine\nlog_dir = \"journal\" # keep\n").unwrap();
        let mut c = Config::load(dir.path()).unwrap();
        c.terminal.position = PanelPosition::Right;
        c.ui.font_size = 15;
        Config::save(dir.path(), &c).unwrap();
        let text = std::fs::read_to_string(crate::state_dir::join(dir.path(), CONFIG_FILE)).unwrap();
        assert!(text.contains("# mine") && text.contains("# keep"), "{text}");
        assert!(text.contains("position = \"right\"") && !text.contains("focus"), "{text}");
        assert_eq!(Config::load(dir.path()).unwrap(), c);
    }

    #[test]
    fn schema_carries_descriptions_and_enums() {
        let s = Config::schema().to_string();
        assert!(s.contains("Where the terminal panel docks"));
        assert!(s.contains("\"right\""));
    }

    #[test]
    fn ignore_matches_names_at_any_depth_and_prefixes() {
        let c = Config { ignore: vec!["runs".into(), "notes/private".into()], ..Config::default() };
        assert!(c.is_ignored("runs"));
        assert!(c.is_ignored("projects/x/runs/a.tsv"));
        assert!(!c.is_ignored("projects/runsheet.md"));
        assert!(c.is_ignored("notes/private/a.md"));
        // a leading `/` means the vault's root only: the big top-level runs/, not the notes about runs
        let c = Config { ignore: vec!["/runs".into()], ..Config::default() };
        assert!(c.is_ignored("runs") && c.is_ignored("runs/x/a.tsv"));
        assert!(!c.is_ignored("notes/runs/a.md"));
        assert!(!c.is_ignored("notes/privateer.md"));
    }
}
