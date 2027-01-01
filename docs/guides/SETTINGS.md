# Settings — pages, features, and the next rung

## About & feedback

On Windows, **Check for updates** reads the latest stable release from GitHub. **Check weekly** is optional and applies to this device. Turn on **Download automatically** to save future installers in the background. Selecting **Show in folder** checks the saved file again. Kandinsky never runs a downloaded installer automatically.

Open **Settings → About & feedback** to see your version, view available releases, report a bug or give feedback. **Copy version** includes the version and available build identifiers. It leaves out notes, paths and account information. GitHub reports are public.

Use **Prepare a bug report** to describe a problem and preview optional diagnostics. The link opens a prefilled public issue form on GitHub. It sends the draft in a URL when you follow the link. You decide whether to post it.

## Everyday settings

- **Appearance → Workspace theme** sets the desktop layout. Choose Kandinsky for paired shortcuts, Notion for a stacked list, Obsidian for a tool rail, or Folio for a narrow reading page. The layout stays on this device. Colour presets, compact navigation and the editor's full-width option are independent.
- **Appearance → My themes** creates a named preset on this device when using the built-in palettes. Preview before applying, or use Undo to return to the last look. To share a preset, export it as a JSON file. Import opens a draft for review.
- **Focus on one pane** temporarily sets aside other splits while in Focus. Turn it off to keep working side by side during Focus. Search in Settings also finds controls inside collapsed sections.
- **Calendar → Windows alerts when Kandinsky is closed** opts this vault into Windows notifications. It is also available in Reminders. Only times and generic notification text are sent to Windows. Quiet hours and disabled permissions can prevent delivery. A retry is offered after a scheduling failure.
- **Files & Links** can put inactive web tabs to sleep on demand.
- **Extensions → Installed → Check health** queries helper state and highlights known problems. Open an affected extension for its settings and compatibility details.
- In **Notifications → Reminders**, the repeat, snooze and reschedule controls apply to personal reminders in this device's profile. Calendar and timed note notifications can also be snoozed locally. A snoozed alert leaves the original event untouched.

## Sidebar shortcuts

Open **Customize sidebar** beside **More tools**, from F1 or in **Settings → Appearance → Quick actions**. The same list is in **Settings → Extensions → Additional workspace options**. Use the arrows to move visible tools. Turning a tool off moves it to **More tools** and keeps its command available. The first two visible shortcuts appear on the mobile web bar. **Restore default shortcuts** resets these choices. Keyboard bindings are under **Keyboard**. See [Moving a workspace](RESEARCH.md#move-a-workspace) for optional export and review.

## Settings design

Select a page in the sidebar to see its settings. **Quick actions** lists commands and their keyboard shortcuts. Open it to try a command. Less common options live under **Additional workspace options**, called **Advanced & Server settings** in developer mode. Searching also finds commands when Quick actions is closed. **Clear settings search** returns to the current page and keeps the cursor in the search field.

## Optional writing tools

Use **Extensions → Installed → Manuscripts & citations** to enable the [writing tools](RESEARCH.md#optional-writing-tools) for a vault. The switch adds `"manuscripts"` to `[plugins] opt_in` in `.kandinsky/config.toml`. An entry in `off` always takes precedence. The plugin starts disabled, including when a vault already has a list of disabled plugins. The journal and vault diagnostics are available either way.

**Extensions → Your Obsidian Plugins** lists [matching adapters](COMPATIBILITY.md#obsidian-adapters) when Kandinsky detects Obsidian plugins in this vault.

## Shape
```
Settings pane (panes/Settings.svelte)
├── sidebar: search box, Accounts, then the pages in groups — General, Working, Connections, Plugins (the list,
│            Automation, each plugin's own page), Advanced (PAGES[].group, GROUPS) — with "N changed" badges
└── main: the current page, or search results across all pages
     SettingsPage (components/settings/SettingsPage.svelte)
     ├── header: title + one-line blurb
     ├── Quick actions (title and shortcut)                  ← PAGES[].features (action ids)
     ├── panels: overview cards, preview, CSS snippets, keys,  ← PAGES[].panels
     │           plugins, workspace commands, toolsmith drafts
     ├── options: one SettingField per config leaf             ← placed by placeFields()
     └── go further: the next rung (snippet, Home.page, plugin, command, view block)
```

### Where the options come from (no hand-written forms)
- The config schema is still the source. `lib/settings-schema.ts` walks it into leaves (`editor.code_font`, `vim`…).
- `lib/settings-pages.ts` (`PAGES`) **only places** them: explicit dotted paths, or `section.*` for the rest of a section.
- **Shape over lists:** a leaf no page claims lands on its section's own page, generated from the section key, or on
  "General" for top-level keys. So a new `[foo]` config section shows up as a "Foo" page with no UI work, and a new
  field in an existing section joins that section's page.
- `HIDDEN` lists leaves edited by a custom panel (`ui.css_snippets_off` → the snippets panel, `plugins.off` → the
  plugins panel).
- Page icons are typed `IconName`, so a wrong icon is a type error.

### Controls by shape (SettingField)
| field shape | control |
|---|---|
| boolean | switch |
| enum of ≤ 4 | segmented buttons (radios) |
| enum of more | the themed Select |
| number with min/max | slider + number box (slider saves at most every 150 ms) |
| array of strings | textarea, one per line |
| string named `*accent` / `*colour` | colour picker + hex box + clear |
| string named `*dir` / `*folder` / `log_dir` / `lectures` | text + datalist of workspace folders |
| string named `*file` / `home` / `focus` / `*bib` / `*path` | text + datalist of workspace files |
| string with detected choices (`/api/config/suggestions`) | Select: Default (when "" is allowed), the current value even if undetected, detected values, "Type a value…" |

Every row whose value differs from the default gets an accent bar and a **"modified · reset to X"** button.
Defaults come from `GET /api/config` → `defaults` (`Config::default()`), so they cannot drift from the Rust code.
Labels come from keys with acronyms fixed (`vscode_theme` → "VS Code theme") plus a few overrides (`ui_font` →
"Interface font").

### Search
Words must all appear in the label, dotted path, description, section description or page title. Results are
grouped by page, include matching **features** (with Try), and the box is focused when the pane opens, so
`Ctrl+,` then typing works as in VS Code.

## Pages
| page | options | features | panels | go further |
|---|---|---|---|---|
| Overview | — | palette, open file, capture, commands | cards per area: features with shortcuts, "N changed" | — |
| Appearance | theme, colour scheme by day and by night (palette, palette_dark), contrast, shape, accent, text size, interface font, motion, e-ink screen and its full refresh, tabs, side panel, restore layout, tab preview, Ctrl+Tab, prose font/size/line height/width, code font/size, inline title, title heading renames the file | toggle theme, zoom, side panel, fullscreen, reset layout | live preview, CSS snippets | write a CSS snippet |
| Writing | vim, format bar, math and link preview, task chips/suggestions/short forms, properties and their spec, completions, slash menu, folding, typewriter, **live editing between devices**, backlinks, LaTeX snippets, attachments, date names, strict line breaks, notes.* (capture, inbox, fleeting note template, templates folder, templates by name or folder, **default template**) | vim, New…, new note, cycle a line, properties panel / inline, kit, outline, graph | — | put a live view in a note (copies a ```` ```view ```` example) |
| Home & Today | home, focus, **daily log folder**, **daily log template**, activity.* | home, capture, edit FOCUS.md | — | reshape the home screen (opens Home.page) |
| Code | autosave, tool bar, git gutter, line numbers, wrap, guides, minimap, breadcrumbs, lsp.* | problems, git, replace | — | — |
| Files & search | ignore, index exclude, files.* | files, explorer, open file, search, history, open with, switch vault | open with | — |
| Web | web.* (open links in **a tab**, a window or the browser; block ads — in web tabs too; filter lists) | open web page | sign-ins and site data (forget them) | — |
| Sign-ins | — (the OpenID provider fields `plugins.oidc_*` are drawn by the panel) | — | one page for every way past a sign-in in front of a service, under "Which one do I need?": sessions kept from a sign-in gate (Authelia, Authentik…: hosts, since/until, the plugins using each, Forget, sign in ahead at an address); OpenID providers (renews, the plugins using each, Forget) and the vault's provider in plain words; keys that skip the gate (hosts and header only, the key in a password field, "key kept" after saving; hosts checked as the core does: `*.org` and `*` refused) | — |
| Server | — (kept outside the vault: `~/.config/kandinsky/server.toml`) | — | this Kandinsky serving or not; sign-in (password / a sign-in gate / both), the gate's addresses and user header, plain HTTP, AI agents; the password; device tokens (made, shown once, revoked); signed-in browsers, sign out everywhere (docs/guides/SERVER.md) | — |
| References & PDF | pdf.* (the references' own settings are the Catalog · Science plugin's) | References | — | — |
| Drawing | draw.* (folder, Rnote commands, notepad, **a new drawing's pages**) | new drawing, export as SVG | — | — |
| Terminal & agents | terminal.* | terminal, panel, Claude, send to Claude, move panel, new shell | — | — |
| Keyboard | — | — | every command grouped (Kandinsky / plugins / workspace / server), filter, "only with a shortcut", rebind in place | turn a shell line into a command |
| Plugins | — | — | plugins (on/off, open, its page, its settings file, update, remove, install, new) | write a plugin; make a block |
| Automation | automation.* | commands | toolsmith drafts (Keep / Dismiss), workspace commands (schedule, origin, shortcut) | turn a shell line into a command |
| AI agents | — | — | agents allowed through `kandinsky mcp`, each with its own token | — |
| Advanced | gpu rendering | — | the settings file (Edit the file) | — |

## New config (all optional, defaults unchanged)
- `[ui] accent = "#rrggbb"`: derives `--accent`, `--accent-strong`, `--accent-soft`, `--accent-sel`, `--link`,
  `--tag-*` with `color-mix`. Clearing it removes Kandinsky's override: the colour scheme's own accent comes back.
- `[ui] palette`: the colour scheme, built in, light and dark alike — `plain` (the default: white or near-black page, neutral grey sidebar and selection, one blue accent), `kandinsky`, `ink`, `clay`, `sage`, `sea`, `dusk`,
  `graphite`, `phosphor`, `rose`, `honey`, `slate`, `forest`, `coffee`, `ember`, `glacier`, `sand`, `midnight`
  (`ui/src/styles/palettes.css`; `phosphor` is black on white / white on black at full strength with its green, and
  a saved `contrast` — the scheme it replaced — reads as it; the last nine generated with every text colour and accent checked for contrast: text ≥ 7:1,
  muted ≥ 4.5:1, faint ≥ 4:1, links ≥ 4.6:1 on the page). VS Code theme files are no longer read: a scheme is one of
  these, so every one is drawn for both sides and checked for contrast like the rest. `[ui] palette_dark`: the night's
  scheme, used whenever the theme is dark (`palette` is then the day's); unset, the same scheme by day and night.
  `[ui] shape` is `paper` by default (flush panes, hairline rules), `cards` the rounded one.
- `[ui] contrast`: `normal` (default), `high` or `system` (high when the desktop asks for more contrast,
  `prefers-contrast: more`). High turns any scheme up (`ui/src/styles/contrast.css`, `<html data-contrast="high">`):
  black or white paper, full-strength text and rules, and the accent — the chosen one, else the scheme's — at full
  saturation in its own hue, as bright as it must be for 8:1 on black by night or as deep for 7:1 on white by day
  (`phosphorAccent` in `settings.svelte.ts`); by night links and the caret glow faintly. E-ink is unchanged.
- `[ui] ui_font`: sets `--font-ui`; fonts are detected like the prose font.
- `[editor] prose_line_height` (1.2–2.2, default 1.68): sets `--prose-line-height` in the live preview.
- `[plugins] off = ["id"]`: a switched-off plugin is still listed in Settings, but gets no command, rail button or
  pane (`pluginOn()` in `plugins.svelte.ts`; the pane says it is switched off).

## Blocks: Settings and drafts where you work
`lib/views.ts` registers two more own-data view types, lazily imported (they pull in actions, so a static import
would cycle):
- `settings` (`page: appearance`): `{ view: settings, page: terminal }` in a `.page`, or a ```` ```view ```` block
  with `type: settings`, draws that page inline. "Go further" is hidden there.
- `suggestions`: the toolsmith's drafts (`components/ToolDrafts.svelte`, also on the automation page). The Home.page
  **template** now ends its second column with `{ view: suggestions, title: Drafted for you }`. Existing home files
  are the user's and are not edited.
- `welcome`: Getting started (`components/views/Welcome.svelte`), the first row of a new vault's Home.page. The main
  functions as buttons, each running the command its key runs and showing that key (`keysOf`), so using the button
  teaches the key; then the release's plugins that run here and are not installed, each one click from installed
  through `installFrom` (`lib/plugin-manage.ts`, the same path as Settings → Plugins → Install…). "Remove this guide"
  takes its `- [welcome]` row out of the home file, on that click only. Existing home files get it only if added.

## Shared pieces extracted
- `components/ShortcutButton.svelte`: click, press keys, clash handling, reset to the default. Used by the Commands
  pane and the Keyboard page (it used to be inline in Commands.svelte).
- `components/ToolDrafts.svelte` + `api.toolDrafts / keepTool / dismissTool`: the toolsmith's first UI (Phase 5).
- `lib/settings-actions.ts`: next-rung makers: `newSnippet`, `newPlugin` (plugin.toml + a view.js that follows the
  shared context), `editHome`, `copyViewExample`.

## Tests
- `ui/tests/settings.spec.ts` (6):
  - the overview opens a page, and every page draws;
  - search spans pages and descriptions;
  - accent applies live and resets;
  - the keyboard page rebinds;
  - a settings block works in a `.page`;
  - a plugin switched off loses its rail button and comes back.
- `smoke.spec.ts`: rewritten for pages, segmented radios and reset. It now waits for the app before `Ctrl+,`; that
  was the "intermittent Settings smoke test": the key was pressed before the keymap was attached.
- `ux/coverage.spec.ts` "Every setting": walks every page for undocumented rows, then flips each switch through search.
- `commands.spec.ts`: "New command" is matched exactly, because the shortcut button's label names the commands pane.
- `draw.spec.ts`: the vault-drawing test is skipped unless its converted fixtures exist (a past session's scratchpad).
- Gates at commit: cargo 235 passed, clippy clean, svelte-check 0/0, Playwright 92 passed and 1 skipped.

## Watch out for
- Fields are placed by dotted path. Renaming a config field silently moves it to its section's page (it never
  disappears), so check `PAGES` when renaming.
- A Settings page as a block shares the config with the pane: editing in either saves to the same file at once.
- Suggestions (fonts, Claude installs) load lazily and slowly (font scan). Until they arrive, those fields are text
  boxes with a "default" placeholder.
- **One place per thing.** A panel appears on one page only, and a field a panel edits is in `HIDDEN` so it is not
  placed again as a row: the sign-ins in front of services and the OpenID provider fields (`plugins.oidc_*`) are
  Sign-ins' only (SigninsPanel draws the fields; Accounts links there). A page's `group` is required, so a new page cannot land outside the nav's order.
- **One word for forward-auth: "gate".** Sign-ins, Server, Accounts and the sign-in toast all call Authelia and its
  kind a *sign-in gate*; "proxy" is not used for it in Settings (the reverse proxy is only the gate's address).
- **A plugin's file buttons open its settings file** (`.kandinsky/plugin-settings/<id>.toml`, the one its page writes);
  its manifest and code are links at the foot of its page, for whoever writes plugins.

## The reorganization
Settings had grown page by page: Plugins and automation shared one page while every plugin was also its own page
under a second "Plugins" heading, the OpenID sign-ins showed three times (Accounts, the same panel on that page, its
three fields there), "Edit the file" stood loose at the nav's foot, and a plugin's row had a manifest icon beside its
settings gear that looked like settings. Now: Accounts on top (every sign-in); General (Overview, Appearance,
Keyboard); Working (Writing, Home & Today, Code, Files & search, Web, References & PDF, Drawing, Terminal & agents);
Connections (AI agents, Vaults & sync, Sign-ins, Server); Plugins (the list, Automation, then each plugin's page, built-ins first); Advanced
(the settings file, rendering — on every host now, the rendering field only where it does something, by `x-hosts`).


## A Settings pass
After a day of features, Settings had fallen behind: many new things were not in it. An audit listed what was missing; this pass:
- **Labels by path, from the core.** The core writes each setting's label into the schema it serves
  (`settings_layout.rs`: `title` from `FIELD_LABELS` by the dotted path, else `human(key)`; a choice's label in
  `x-labels`; the clients a setting does something on in `x-hosts` — terminals and language servers where a desktop
  page runs, the GPU and the web window's ad blocker in the desktop app). The web's Settings and the phone's read them
  from there (`fieldTitle`, `choiceLabel`, `shownOn` in `settings-schema.ts`; `ConfigPages.java`), so both name and
  leave out the same fields. Keys alone collided (`notes.dir` and `draw.dir` were both "Folder") or read badly
  ("Log dir", "Eink refresh", "Oidc issuer", "C", "Show claude"). Search uses the same label.
- **Placed:** `editor.live` (live editing between devices) sat alone on an automatic "Editor" page; it is on Writing.
- **New options, each doing something:**
  - `log_template`: the template a new day's log starts from (`notes::daily_log_start`). Empty: the date and
    `type: log` as properties and the day as a heading, now in the vault's date names (Spanish when
    `editor.date_names` says so; it was always English). A named template that is missing falls back, so a capture
    never fails over it.
  - **Files & Links → Web links open in** (`web.open_links`) offers Tab, Window and Browser.
    Tab uses a native WebView2 child on Windows. Window opens a separate app window.
    Browser uses the default browser. Use the external browser button in a tab to remember a
    choice for one host. Files & Links lists saved choices and lets you forget them. On Windows,
    close web tabs before clearing their separate cookies and site data. A server viewed in a
    normal browser uses that browser's tabs.
  - `draw.page_format`: `ask` (default) or one of the formats of "New drawing" (A4, A4 landscape, A5, Letter, Boox,
    an endless canvas, a canvas with a corner); set, the question is skipped.
- **Blurbs and commands** brought up to date: zen split and fullscreen (Appearance); default template,
  `template_title`, live editing, Ctrl+Q (Writing); the daily log in `notes/log`, its template, the Weather plugin
  (Home & Today); the explorer's other vaults, SSH hosts and servers, history, switch vault (Files); links as tabs
  (Web); notepad, page formats, live drawing, export as SVG (Drawing).
- **Stale text fixed:** the built-in "Scientific tools" is "References" and no longer claims `@` completion or the
  Zotero connector (both the Catalog · Papers plugin's); `refs.*` gone from the table above (the section was removed
  in 68524e6); `pdf.export_on_save` no longer names `<citekey>.md`; `clip.rs` no longer mentions the Clip plugin.
- **Not done, on purpose:** a device name for live editing (config is per vault and shared between devices, so a
  name there would be every device's); a Vaults page (it comes with "core serves all"); a kinds editor for
  the catalog (it comes with the library page).

## Streamlined 7-Page Layout

To keep normal workspaces uncluttered, `ui/src/lib/settings-pages.ts` consolidates Settings into 7 primary workspace categories plus active extensions:

1. **Workspace:** `Appearance`, `Editor & Writing`, `Calendar & Daily Notes`, `Files & Search`, `References & PDF`, and `Keyboard Shortcuts`.
2. **Plugins:** the `Plugins` page (`developer_mode` switch off by default, manage active plugins, browse catalog plugins, review trusted helper programs when `developer_mode` is on) plus navigation entries only for enabled plugins that declare settings (`fields` or custom `registerSettingsSection` panels).
3. **Folded Advanced & Server Settings:** workspace options (`desktop.*`, `notifications.*`, `Sidebar shortcuts`) remain accessible inside a collapsed `<details>` drawer at the bottom of `Plugins`, while developer plumbing (`terminal.*`, `automation.*`, `lsp.*`, `Scripts`, `ServerPanel`, `AgentsPanel`, settings file) and code-editor toggles on `Editor & Writing` (`vim`, `editor.vim_keys`, `editor.code_bar`, `editor.git_gutter`, `editor.line_numbers`, `editor.wrap_code`, `editor.indent_guides`, `editor.minimap`, `editor.breadcrumbs`, `editor.autosave_code`) appear when `developer_mode = true`.
4. **Editor defaults:** `editor.floating_toolbar = true` shows a contextual formatting toolbar over selected Markdown prose, and `editor.rich_paste = true` converts pasted HTML from web pages, Google Docs, or Word into Markdown.
