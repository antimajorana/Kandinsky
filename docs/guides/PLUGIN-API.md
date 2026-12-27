# The plugin API on one page (API 9)

For someone writing a plugin. This page says **what exists and how to call it**; why each piece is the way it is, and how it is built, is in [PLUGINS.md](PLUGINS.md) ("v4"). The source of truth is the interface `PluginApi` in `ui/src/lib/plugin-api.ts`: if this page and that file disagree, the file is right and this page needs fixing.

Working examples to copy from, in `plugins/`: `examples/wordcount/` (smallest), `examples/ttrpg/` (most of the page side), `examples/helper-js/` (a helper the core runs), `examples/freshrss/`, `examples/immich/`, `examples/jellyfin/` and `examples/paperless/` (a block over a service's API, its key kept by the core), `beta/run-tools/` (Run / Test above code files), `beta/notifications/` (to and from the phone, a JavaScript helper), `beta/plan/` (planned notices with buttons, a ledger in notes, a JavaScript helper tested in node), `stable/ssh/` (a pane per host — the Files pane over sftp — opened with `openView`), `stable/email/` (a full pane: folders, list, reading view, replies).

## A plugin is a folder

```
.kandinsky/plugins/<id>/          id: letters, digits, - and _
  plugin.toml                 the manifest (only `title` is required)
  main.js                     export function register(kandinsky) { … }   — runs at start and again on every save
  view.js                     export default function mount(host, kandinsky) { … }   — optional: a pane of its own
  anything else               a data script, a helper, styles, pictures
```

Everything a plugin registers is undone when it reloads or is switched off; you never clean up registrations yourself. Subscriptions (`onFilesChanged`, `onContext`, `on`, `helper.on`) last as long as what made them: from `register`, the plugin; from a pane or a dialog, that pane — closed or remounted, its listeners go with it. A function you hand to Kandinsky may throw: the failure is written to the plugin's log (Settings → Plugins → "N problems") and costs only that one row, block or key.

Get one: **Settings → Plugins → New block / New plugin** writes a working one; `kandinsky plugin install <folder | git address | archive>` copies someone else's in (switched off until you switch it on).

## The manifest — `plugin.toml`

```toml
title = "TTRPG"                       # required
description = "one line"
icon = "table"                        # an app icon name
version = "0.1.0"                     # shown
api = 4                               # the plugin API it was written for
needs = ">=0.1"                       # the oldest Kandinsky it works with (older: listed with the reason, not loaded)
keys = "Ctrl+Alt+R"                   # default key for its pane
rail = true                           # a tile for its pane among the apps atop the left bar (a vault may hide or move it: [ui] apps_hidden / apps_order)
view = "view.js"                      # default when the file exists
main = "main.js"                      # default when the file exists
opens = ["*.tsv", "runs/**"]          # files its pane offers to open ("Open with…")
claims = ["*.epub"]                   # (API 7) files its pane is the DEFAULT view of: a click in the tree or a link opens
                                      #   them there, unless the vault's [files] open_with says otherwise; implies opens
data = "\"$KANDINSKY_PLUGIN_DIR/bin/$KANDINSKY_PLUGIN_TARGET/data\""   # a program run once per kandinsky.data(args) call
timeout_secs = 30
background = "server"                 # where its tools' schedules and fs/start hooks run when the vault is also on a
                                      #   server: "server", "device" or "any" (the default); see "Where background work runs"

[settings]                            # starting values only — the vault's own are in .kandinsky/plugin-settings/<id>.toml
dir = "runs"

[[setting]]                           # the settings as a form in Settings (one table per field)
key = "dir"
label = "Folder"
kind = "text"                         # text · longtext (several lines: a box) · number · toggle · list · choice (+ choices = [...]) · secret · records
hint = "where the runs are"
default = "runs"
when = { mode = "local" }             # shown and saved only while the field `mode` is "local" (or ["a", "b"], true / false)
group = "Paths"                       # drawn with the other "Paths" fields under a heading that starts closed
suggest = "folders"                   # text only: the [helper] method answering [{value, label}] — what it finds on the
                                      #   machine, offered under the box when the form opens (the Claude plugin's commands)

[[setting]]                           # a list of cards: [[settings.hosts]] tables, the first is the main one
key = "hosts"
kind = "records"
add = "Add host"                      # the button's label
name = "name"                         # the field that names a card (default "name"; added when not declared)
actions = [{ label = "Connect", command = "connect", when = { kind = "ssh" } }]   # on each card: runs your command with { setting, record }
list_actions = [{ label = "Import…", command = "import" }]                         # under the list: { setting }
fields = [
  { key = "kind", kind = "choice", choices = ["ssh", "mosh"], default = "ssh" },
  { key = "password", kind = "secret" },                                         # kept as hosts.<card name>.password
  { key = "token", kind = "secret", readonly = true },                           # shown as Set / Not set yet, set by the plugin
]

[permissions]                         # nothing outside the page unless it is written here
net = ["links.example.org", "*.arxiv.org"]   # or ["*"]: any host
secrets = true
exec = ["pandoc"]                     # programs a JavaScript helper may run (kandinsky.exec): by name, on the PATH

[helper]                              # a program of its own, kept running
run = "\"$KANDINSKY_PLUGIN_DIR/bin/$KANDINSKY_PLUGIN_TARGET/helper\""   # or js = "helper.js" (below)
start = "open"                        # optional: start it with the vault (it listens for something itself);
                                      # default "call": at the first call
idle = "10m"                          # optional (API 15): stopped after this long with no call, started again by
                                      # the next — for a helper that only answers; unset: it runs until Kandinsky stops

[media]                               # API 29: what the app's player (kandinsky.player) asks of the plugin
progress = "progress"                 # the helper method its position reports go to (below, kandinsky.player)

[[tool]]                              # offered to agents (`kandinsky mcp`) as <plugin id>_<name>; needs [helper]
name = "open"
description = "what it does and when to use it"   # the agent reads only this
input = { host = "string", wait = "number?" }     # or { type, description, optional = true } per key
method = "open"                       # the helper method (default: the name)
secrets = ["token"]                   # handed to the helper with each call; "*" = all of the plugin's
timeout_secs = 60                     # how long a call may run (default 60); the agent's bridge waits as long
schedule = "every 1h"                 # optional: called with {} on this schedule while the vault is served (a sync)
on = "capture"                        # optional: called with { text, path, line } after every capture, from any door
template = "weather"                  # optional: answers {{weather.…}} in a note made from a template (below)
background = "device"                 # optional: this tool's own word, over the plugin's `background`
```

A plugin's modules (`main.js`, `view.js`) are loaded from their own URL, so they import as any web module does: by a relative path, statically or with `import()`, and a sibling plugin's file as `../charts/charts.js` — see "A plugin's own files by URL" below. Since API 9 modules load by URL, so dynamic imports and `import.meta.url` work too.

An unknown key is an error shown in Settings (a typo should be seen), not ignored.

- **`schedule`** uses the vault commands' words (`every 30m`, `every 2h`, `daily 03:00`, `hourly`; 5-minute floor) and runs in the server's helpers, recorded in `.kandinsky/cache/schedule.json` / `schedule.log` as `plugin.<id>.<tool>`; a failure is a notice (once per new failure, not at every run). An answer's `summary` is what the log keeps; `{ skipped: "why" }` says the run had nothing it could do (a server not reachable, a login not there): logged, never a failure, never a notice. `notices: [{ title, body?, level?, open?, id?, actions? }]` in an answer are delivered as notices from the plugin (a toast, or the system's notification when no window is looked at): what the run found that the user wants to know, such as a job that finished; `withdraw: ["id", …]` takes away the notices of those ids (their system notifications closed). Examples: `catalog-letterboxd`'s `sync`; the Runs plugin's `auto` (a vault plugin) skips while the cluster is not connected and says each run that ended.
- **`on = "capture"`**: after a capture is written — the app's box, the phone, the desktop's capture window, `kandinsky capture`, an agent — the tool runs in the background (`capture_hooks.rs`); the capture never waits for it. Answer `{ skipped }` to leave it alone, or `{ path, notice? }` (a note): the capture's line gets ` → [[note]]` and the user the notice. Example: the catalog's `capture`, which files a link or identifier and never searches on plain words.
- **`on = "fs"`**: called with `{ paths }` (vault-relative) for each batch of files the vault's watcher saw change: Kandinsky's own writes, Syncthing's, any program's; never `.kandinsky/cache` or the trash. One call at a time; the batches that arrive meanwhile are joined into the next call (`capture_hooks.rs spawn_fs`). An empty `paths` means anything may have changed (events were lost: the kernel's queue overflowed, or the core fell behind): look at everything the tool cares about. Example: the Syncthing plugin's `scan`.
- **`on = "start"`**: called with `{}` in the background once the vault is served, and again for the plugin when it is installed or updated and whenever its settings are saved. For preparing what a hook would otherwise do on its first call, where every capture behind it would wait. Example: OCR's `prepare`, which fetches the setting's language models.
- **`on = "plan"`: planned notices** — notices for a later moment, such as an event's reminder. Called with `{}` every 5 minutes on a core that shows notices to a person (the desktop app's own, the phone's; not a headless server, not under `KANDINSKY_NO_SCHEDULE`), it answers `planned: [{ at, until?, title, body?, level?, open?, id }]` (`at`, `until`: RFC 3339; `id` required). The list replaces the plugin's whole plan, so what is no longer listed (an event deleted) never fires; an answer without `planned` (a round that could not look) keeps the last plan. The core fires each once at `at` (checked every 15 s) as an ordinary notice from the plugin (`Event::Notify`: the toast, the system's notification by the usual rules), and only while `until` (default: 15 minutes after `at`) has not passed. Just before firing it calls the tool again and fires only what the fresh plan still has due, so a reminder follows an event moved a minute ago. What fired is kept by id and moment in `.kandinsky/cache/planned-fired.json` (the plan in `planned.json`): never twice, not after a restart either, and a notice whose `at` moved fires again at its new moment (`planned.rs`). Example: the Calendar's `reminders`. A planned notice that names no `actions` rings with **Open** (when it has an `open`) and **Snooze 10 min**, both the core's: a snooze rings a copy of it ten minutes after the press (`.kandinsky/cache/planned-snoozed.json`), as long as the plugin's plan still lists its id.
- **`on = "notice"`: a notice's buttons.** A notice may carry `actions: [{ id, label }]`, shown as buttons on the system's notification (the desktop's over D-Bus, the phone's `Notification.Action`; Windows toasts show none yet). A press calls the notice's source plugin's `on = "notice"` tool with `{ notice_id, action, open }`, on the core that showed it (notice_actions.rs); its answer may carry `notices` (said from the plugin) and `withdraw: ["id", …]` (the notices taken away — a task done: its reminder gone). Ids starting with `kandinsky:` are the core's own and never reach a plugin: `kandinsky:open` (what a click does: the notice's `open`) and `kandinsky:snooze:<minutes>` (a planned notice rung again later). The notification goes when a button is pressed. **Dismissed by the person** (closed, swiped away — not timed out, not withdrawn), it reaches the same tool as `action: "kandinsky:dismissed"`, so a plugin can back off (the Plan plugin pauses a task dismissed three times); quietly: a plugin with no such tool, or one that fails, is only logged. Android says it for notices with buttons only. The page's toast shows the same buttons, answered the same way. A notice about a task names it in `subject: "<path>#^<block id>"`: ticking that task done (anywhere in Kandinsky) withdraws it, and `withdraw: ["<subject>"]` takes away every notice about it. A planned notice that drops out of the plan while it still rings (the event deleted) is withdrawn too. Example: the Plan plugin's Done and Snooze (`plugins/beta/plan`), whose nudges are planned notices with their own buttons.
- **`on = "hook"`: a call from outside Kandinsky, with no sign-in** — an ntfy notification's button pressed on a phone that has no Kandinsky app, a webhook. The plugin asks for an address with `POST /api/plugins/<id>/hooks/sign` `{ hook, data, ttl_secs }` (only for itself; `ttl_secs` from 1 s to 7 days) and gets `{ token, path, origin }`: `path` is the vault's own `/api/plugins/<id>/hook/<hook>?t=<token>`, `origin` the server's address as the person's devices reach it (the last signed-in request that came by name, not loopback; `null` until one came — a plugin may name its own in a setting). A `POST` to that address is let through the sign-in and the `x-kandinsky` header (the token is the check: signed by a key only this vault's core holds, kept in the secret store outside the vault; it names the plugin, the hook, the plugin's `data` and an expiry, and any change breaks it) and calls the plugin's tool named `<hook>` with `on = "hook"`, given `{ data, body }` (the request's body as JSON, else its text); its answer's `notices` / `withdraw` are said as a notice button's are. A wrong or changed token is 403, an expired one too, a hook the plugin does not have 404. The gate in front of a server (Authelia, …) must let `/api/plugins/*/hook/*` through to Kandinsky. The core keeps no list of tokens: a token cannot be withdrawn before its time, so its `data` should be something whose second use is harmless (the Plan plugin's Done on a task already done does nothing). Example: the Plan plugin's `press`, the Done / Snooze buttons of a nudge sent through ntfy (hooks.rs).
- **`on = "search"`: answering the vault's search.** Called with `{ q, limit }` whenever the Search pane searches (two characters or more; not for regular expressions or the PDF switch), beside the files' own search, and given a second and a half (`plugin_tools::search`): a late or failing plugin's group is left out, never waited for. Answer `{ hits: [{ title, detail?, date?, open: { tool, args } }] }` (`date` RFC 3339); the pane lists them under the plugin's title, after the files, and a click calls the plugin's tool `open.tool` with `open.args` — or, for a hit with `url` in place of `open`, opens that web address as any web link (a tab, `[web] open_links`): a server's page. Such a tool is not offered to agents. Example: the Email plugin's `search` (its own index, its ranking), whose hits open the conversation in the Email pane through its `open` tool; Kiwix's (a JavaScript helper), whose hits are its articles' addresses.
- **`on = "log"`**: today's log was just made by the log card's button (`POST /api/log/today`, `capture_hooks::log_made`): the tool runs in the background with `{ text: "", path, line: 1 }`. Example: the Weather plugin's `log_made`, which writes the day's weather on it.
- A helper is restarted on its next call once its `plugin.toml` is newer than the running helper (an `kandinsky plugin update`, a copy): the new code runs without restarting Kandinsky.
- **A tool as a view's source**: a ```` ```view ```` block with `from: plugin:<id>/<tool>` (and `args:`, the tool's input) shows the tool's answer in any view (calendar, list, table…). The answer becomes rows by its shape (`views::plugin_rows`): an array of objects, or the first array in an object (`{events: […]}`). A row's title is `title`, `summary` or `name`; its date is the day of `date`, `start` or `due`; it opens `path`, or a `source` that is a note; every other plain field is a prop. The call is an ordinary tool call, with the plugin's permissions and secrets (`views::from_plugin`, asked by the server's `POST /api/view`). Example: the DAV plugin's events in the calendar view, `type: calendar` / `from: plugin:dav/events` / `args: {to: 2026-12-31}`.
- **`template = "<name>"`**: the tool provides a template value. A note made from a template that uses `{{<name>…}}` (or includes one that does) gets the tool's answer as that value, asked with `{ title }` just before the note is made and only then (`template_values.rs`; docs/guides/TEMPLATES.md "Values from plugins"). The template stays data; the program is the plugin, with its permissions. Example: the Weather plugin's `now` (`template = "weather"`). A capture made with no Kandinsky serving the vault is kept in `.kandinsky/pending/` and the `on = "capture"` tools run on it when the vault is next served.
- A helper may call Kandinsky while Kandinsky calls it (a sync asking the catalog, which asks this helper's lookup): the `kandinsky-plugin` crate (`serve_threads`) and the JavaScript runtime answer such a request at once, nested, instead of queueing it behind the call that waits for it.

### Where background work runs — `background`

A vault can be served by several cores at once, each on its own copy: the desktop's, the phone's, and a server's that
mirrors it (docs/design/DESIGN-mirror-v2.md). A person's action runs where it was made. Work nobody asked for at that
moment — a tool's `schedule`, its `on = "fs"` and `on = "start"` hooks — runs where `background` says:

| `background` | runs on |
|---|---|
| `"any"` (the default) | every core that serves the vault, as before this key existed |
| `"server"` | the vault's server; a desktop or phone whose vault has a `mirror` leaves it to the server; a vault with no server runs it where it is served. For what needs an always-on machine or the secrets kept there: a bank sync, a feed poll, push |
| `"device"` | never a server core. For work that needs what only a person's device has (an ssh session it may not open itself), or that writes files the person is editing at the same time |

**The rule**: the server steps in only for what needs an always-on machine or the secrets kept there — a bank sync,
push, a feed poll that files notes (one poller, not one per open device). Work that writes files a person edits at the
same time (a cluster round updating run pages) is `"device"`. A hook that writes nothing in the vault, or whose writes
are the same from every core, may stay `"any"`.

**A round called by hand follows the same rule.** A tool with a `schedule` is a round; called directly — a page's
button, an agent over MCP, a hook — on a core where its schedule would not run (a computer `[automation] schedules_on`
does not name, or the kind of core its `background` excludes), the call is refused with where it runs instead. So a
round that writes files runs on one machine: an agent on the server cannot call the Runs round while the desktop runs
it. `run_schedules = false` only stops the timer; it refuses no call.

- Set it for the whole plugin (a top-level key) or per `[[tool]]` (its own word wins).
- **Every background job says it, with its reason**: a plugin with a `schedule` or an `on = "fs"` / `"start"` tool
  names its `background`, and any word but `"device"` carries a comment giving the reason on that line
  (`background = "server"  # the bank sync writes the journal: one writer`). The repository's plugins are held to it by
  `plugins::tests::every_shipped_background_job_says_where_it_runs_and_why`.
- A `"server"` job needs what it uses on the server: its settings travel with the vault, but secrets are kept per
  computer (secrets.rs), so sign the plugin in on the server too. Without them the server's run answers `{ skipped }`
  (its schedule log says why) and a mirrored device does not take over; a vault that wants it on its devices instead
  says so in `[automation] background`.
- **The vault decides last**: `[automation] background` in `.kandinsky/config.toml` maps a job's id, as the schedule log
  names it (`"plugin.finance.bank_sync"`), or a whole plugin (`"plugin.runs"`), to one of the three — for a plugin
  whose manifest does not say, or says what this vault does not want. A vault command takes `background` in its own
  `.kandinsky/commands/<id>.toml` and in that table by its id.
- `[automation] schedules_on` still names the computers that run the schedules at all; `background` chooses among the
  kinds of core.
- A capture's, a log's and a template's hooks are not background work: they run on the core where the person acted.
- Core: `server_role.rs` (`Background`, `Seat`); it is read by `schedule.rs` and `plugin_tools::listening`.
  **An older core refuses the key** (an unknown manifest key is an error): a plugin that sets it needs `needs` set to
  the first release that reads it, or the vault's table instead.

### Platforms — `[platforms]`

A plugin says where it runs, platform by platform: the three desktops (`linux`, `macos`, `windows`), the phone app (`android`) and a server (`server`: a core started by `kandinsky serve` or the Docker image, whatever system is under it). Each is `"works"` (tried there), `"untested"`, or `"no"`, bare or with a reason:

```toml
[platforms]
linux = "works"
macos = { support = "untested", why = "CUPS ships with macOS" }
windows = { support = "no", why = "no `lp` (CUPS) on Windows" }
server = "works"
```

- **A platform not named is `untested`**, except `android`, which is `no` unless `phone = true` (the phone app starts only plugins made for it; `phone = true` is short for `android = "works"`).
- **Only `no` stops a plugin.** Where its core runs on a platform it says `no` for, the core does not run its helper, tools or contributions (`plugins::blocked`), the page does not load it, and Settings shows the reason ("Print does not run on Windows: no `lp`…"). Inside the phone app the page checks the `android` entry, even on a server's vault. A plugin that `requires` a stopped one stops too.
- **Settings shows all five** on the plugin's row and page (works ✓, untested ?, no ✕, the reason on hover). `/api/plugins` gives them as `platforms: [{ platform, support, why? }]` in that order, plus `not_here`, the reason it cannot run on this core's platform.
- An unknown platform name is a manifest error: the plugin is listed with the error, not loaded.

The core knows its platform from its build (`platform::Platform::os()`) and from server mode (`Platform::mark_server()` when `kandinsky serve` starts listening).

### A meta plugin and its subplugins — `requires`, `[contributes.<id>]`

A plugin can be built on another (the catalog and its `catalog-*` sources):

```toml
title = "TMDB"
requires = ["catalog"]            # not loaded while catalog is missing, broken or off (Settings says why)
# or, with the oldest version of each it works with (API 16):  requires = { catalog = ">=0.5" }

[contributes.catalog]             # any TOML: the core does not read it, it hands it to `catalog`
recognize = [{ pattern = "themoviedb\\.org/movie/(\\d+)", kind = "movie", id = "tmdb" }]
sources = [{ kind = "movie", tool = "lookup" }]
```

- Contributing is **optional**: a plugin with only `[contributes.catalog]` (a service's own plugin, such as Downloader or Linkwarden) runs whether or not the catalog does, and its table is simply unused while the catalog is off. A subplugin that is nothing without its meta plugin says `requires = ["catalog"]` (before that, contributing implied requiring). A requirement at any depth counts, and an installed version older than the table asks for blocks as a missing one does ("needs catalog 0.5 or newer; this vault has 0.4.2"). The rule lives in the core only (`plugins::blocked`): `GET /api/plugins` fills each plugin's `blocked` (`?platform=android` as the phone app sees them), and the page reads it (`pluginBlocked`), re-reading the list when `[plugins] off` changes. A blocked plugin's main.js, pane, commands and tools are all off, and the plugins it requires start before it.
- A catalog source with no program of its own can be read by the catalog's engine: `engine = "clip"` `{ url }` → a web page's `kind`, `ids`, `fields` (title, site, author, published, updated, description, keywords, language, reading time, cover, journal, and a film's, a record's or a book's own: director, cast, artist, pages…) and readable `text` as Markdown (clip.rs) — the catalog reads every linked page with it itself (its "Read the page a link points to" setting; it was the Catalog · Web pages plugin, a manifest pointing at it).
- The meta plugin reads what every plugin that can run contributes to it: `GET /api/plugins/<its id>/contributions` → `{ "<plugin id>": <its table as JSON>, … }` — from its helper over the pipe (`kandinsky.get(…)`, `Kandinsky::get`) or from its page (`fetch`). The shape of the table is the meta plugin's to check and document.

### Roles — `provides`

The core and the page never name a plugin to get something done; they name a **role**, and whichever plugin can run and
`provides` it answers (the first by id when several do; `plugins::provider`):

```toml
provides = ["references"]         # catalog-papers: the references library (citations, PDFs, Zotero)
```

Roles in use: `catalog` (the capture box's hint, the target of `[contributes.catalog]`, what OCR, Audiobookshelf and
Letterboxd file through), `references` (the papers library the page's citations and PDF import call), `pdf-export`
(Export: the PDF Print prints a note as), `mail` (Email: the Calendar's Exchange sign-in, `calendar_token`), `calendar`
(the Calendar: Email's invitations, contacts and agenda; its new-event dialog also opens on the window event
`kandinsky-calendar:new` `{ title, guests, description, ack }`, answered by `kandinsky-calendar:heard`; an audiobook plugin
answers the Books reader's ▶ on the window events `kandinsky-audiobook:ask` `{ item }` — it sets `plugin` to its id while
the event is dispatched, only when it can play — and `kandinsky-audiobook:play` `{ item, from? }`, setting `started` to the
promise of the playing; `kandinsky-audiobook:ready`, when it loads, makes open readers ask again), `libraries` (the plugin whose pane is the Libraries page: `kandinsky.openLibrary`,
the Library tile and the phone's Library open it; the Catalog's — see "Libraries" below). A vault can swap one plugin for another that provides the same role.

A plugin calls another by its role too: **`/api/plugins/@<role>/tools/<tool>`** and **`/api/plugins/@<role>/helper`**
reach whichever plugin fills the role (`plugins::resolve`; a 404 says no plugin that can run provides it), with that
plugin's own settings and secrets put in by the core — `kandinsky.post("/api/plugins/@catalog/tools/add", …)`, never
`/api/plugins/catalog/…`.

### One plugin in place of others — `replaces` (API 19)

When plugins are merged into one, a vault that had them keeps what it set:

```toml
replaces = ["catalog-anime", "catalog-books"]                  # their settings carried over as they are
# or, per plugin, how its settings come over:
[replaces]
ntfy = { rename = { topic = "phone_topic" } }                   # a setting (or secret) whose name changed
catalog-web = { if_off = { read_pages = false } }               # a plugin folded into a setting: off there, the setting off here
tubearchivist = { set = { preset = "TubeArchivist" } }          # values added with its settings: which mode it was
```

- When the plugin is installed (`kandinsky plugin install`, Settings) and at every start of the vault, for each plugin it
  replaces (plugin_install.rs `adopt_replaced`): each key of that plugin's settings file (`.kandinsky/plugin-settings/<old>.toml`),
  renamed, that the new plugin's file lacks is copied in, then the `set` values; keys the new plugin has win, and the
  first plugin listed wins over the next. Its secrets are copied under their (renamed) names where the new plugin has
  none. A replaced plugin the vault had switched off gives its `if_off` values (a plugin folded into a setting:
  Catalog · Web pages became the catalog's `read_pages`). Its settings file and its folder go to `.kandinsky/trash/`, and its id leaves `[plugins] off`.
- Switched off: a plugin installed starts on; at a start (a merged plugin copied in by
  hand, with no settings file yet) it is switched off when every plugin it replaces that the vault had was off. A
  plugin the vault already used is never switched off by what it absorbs.
- Nothing happens for a plugin the vault never had, so the key stays in a manifest for good; the adoption is said on
  the terminal (and by `kandinsky plugin install`).

### Settings

- **Where the values live**: the vault's own values are in **`.kandinsky/plugin-settings/<id>.toml`**, a plain TOML table (top-level
  keys, `[[<records key>]]` cards), outside the plugin's folder — so updating, reinstalling or removing a plugin never
  touches them. A manifest's `[settings]` are only starting values: the file is laid over them key by key, and the first
  save (or `kandinsky plugin update`) moves any manifest values into the file, comments kept, and takes `[settings]` out of
  the vault's copy of the manifest. The plugin reloads when its settings file changes.
- Saving the form writes that settings file (comments kept). An empty field, or one set to its default, is taken out; so is a field whose `when` does not hold (a hidden records field is left as it is). `kandinsky.plugin.settings` always has the defaults filled in — in every card too, for the fields that apply — and a records field missing from the file is `[]`.
- A `secret` goes to the store outside the vault, never the file: `<key>` for a top-level field, `<key>.<card name>.<field>` for a card's. The form shows only whether it is set; left empty, it is kept. Removing a card forgets its secrets.
- A card's name: unique, letters, digits and `. @ - _`. **A saved card can be renamed**: the form sends
  `renamed_from` on the card, the core moves its secrets to the new name and tells the plugin
  (`kandinsky.helper.on("settings:renamed", ({ key, from, to }) => …)`) so it can move what it keeps by the name (Email moves
  `mail/<old>/` and its fetch progress).
- A records field is saved whole: send the full list, in order (the first card is the main one).
- `kandinsky.plugin.saveSettings(values)` saves as the form does: declared keys, a records field as its list, `null` to take a key out — also a key no longer declared, which is how a new version moves old settings (`plugins/stable/email/`: flat settings and `accounts.json` become cards; secrets are renamed with `kandinsky.secrets`). It resolves once the plugin was reloaded with them, so **do not await it inside `register`** (call it from a command, or start it there without awaiting). `kandinsky.plugin.openSettings()` opens the form.
- A card's button saves the form first, then calls your command's `run({ setting, record })`; a list button `run({ setting })`. Commands run from the palette get no argument.

#### Accounts, folded fields and sections you draw (v12, Settings v2)

Settings were hard to use, and remote servers poorly handled. Settings has an **Accounts** page above everything else: every plugin's accounts in one list, each with its state, opened in place to change, test or sign in. A plugin opts in per records field:

```toml
[[setting]]
key = "accounts"
kind = "records"
fields = [ … ]
account = { kind = "Mail", summary = "{user} · {imap_host}", status = "account_status", test = "test_account", presets = [
  { label = "Gmail", hint = "with an app password", values = { auth = "password", imap_host = "imap.gmail.com" } },
] }
```

- `kind`: what one is, in a word ("Mail", "Calendar", "Bank") — the list's heading and the Add menu's.
- `summary`: the line under the card's name, `{field}` filled from the card; a part whose field is empty drops out with its `·`.
- `status`: a helper method called with `{ setting, records, settings }` (the saved cards) → `{ "<card name>": { state: "ok" | "warn" | "error" | "busy", text } }`. Asked when Settings opens and after each save; an `error` puts a red dot on the Accounts entry.
- `test`: a helper method called with `{ setting, record, settings }` — the card **as typed, not saved**, a typed secret under its field's key (`record.password`), else the kept one through `secrets` → `{ ok, text }`, shown under the card.
- `presets`: Add offers them first (then "Other…"); `values` start the new card.
- A card is saved alone (Save under it): the records field is written with that card changed, the plugin's other settings as they are. Its `actions` (Sign in) save it first, then run. On the plugin's own page the same list stands above the form, which no longer shows the field.

On any `[[setting]]`:
- `advanced = true`: folded under "Advanced", closed, at the end of the form.
- `hidden = true`: kept in the settings, never in the form — what the plugin's own page writes (a pane's colours, the calendars it hides).
- `group = "…"`: on a plugin's page each group is a card of its own with a heading (fields as rows: label and hint at the left, the control at the right).

A section the plugin draws itself, among its settings — a rules editor, calendars with their colours:

```js
kandinsky.plugin.registerSettingsSection?.({ id: "rules", title: "Rules", hint: "What happens to new mail by itself.", place: "after",
  mount(host, ctx) {           // ctx.settings() · ctx.save(patch) → true once saved · ctx.call(method, params, timeoutSecs)
    const app = mount(Rules, { target: host, props: { … } });
    return () => unmount(app);
  } });
```

`place`: `"before"` or `"after"` (default) the generated settings. Settings a section changes go through `ctx.save`, so the settings file stays the one truth (Settings as text, Claude's view of the settings). Email draws its rules there (`plugins/stable/email/ui/src/main.ts`).

## A pane in Svelte — `ui/` built by `scripts/dev/plugin-ui.mjs`

A plugin of this repo may write its pane and its page side in Svelte 5 + TypeScript instead of plain JS. What reaches a vault is still `view.js` / `main.js`: the sources are built, and the build is committed beside them (as a helper's `bin/` is).

```
plugins/<tier>/<id>/
  ui/tsconfig.json        { "extends": "../../../../ui/tsconfig.json", "include": ["src/**/*.ts", "src/**/*.svelte"] }
  ui/src/view.ts          export default function (host, kandinsky) { const app = mount(App, { target: host, props: { kandinsky } }); return () => unmount(app); }
  ui/src/main.ts          export function register(kandinsky) { … }   (blocks mounted with svelte's mount() the same way)
  view.js  main.js  ui-lib/   the build: committed
```

- `node scripts/dev/plugin-ui.mjs plugins/<tier>/<id>` builds it with the app's own toolchain (`ui/node_modules`: one Svelte and Vite for the repo, no second `package.json`). The script links `ui/node_modules` into the plugin's `ui/` (git-ignored) so `import … from "svelte"` resolves. Component styles are injected by the components (`css: "injected"`), so there is no stylesheet to load. Svelte's runtime goes once into `ui-lib/`, under stable names, and both entries import it.
- Types: `import type { PluginApi } from "<repo>/ui/src/lib/plugin-api"`, the contract itself, erased at build.
- `--check` (the gate's `ui` stage, for every plugin with a `ui/`): `svelte-check` with warnings as errors, then a fresh build compared with the committed one. A stale `view.js` fails the gate.
- Draw with the app's CSS variables and shared classes (Styling, below). A prop read once at mount (`kandinsky`) still goes through `$derived` or a closure, which `--check` enforces.
- Example: `plugins/beta/finance/ui/` (a pane with three tabs, three blocks, a keyboard queue).
- **Built with the app's own pieces:** a pure module or component of the app (`ui/src/components/Icon.svelte`, `Select.svelte`, `lib/marquee.ts`, `lib/prefs.ts`) may be imported by its path and is bundled into the plugin; anything that holds the app's state (the API, the dock, toasts, the backlinks) is reached through `kandinsky` instead — a bundled copy would be a second, empty one. `lib/back.ts` keeps its list on the window, so a bundled dropdown still closes on the phone's Back. Likewise `lib/pane-nav.ts`: a pane with places of its own (folders, conversations, dates) records them in a `Steps<T>` and attaches it to its root element (`$effect(() => (root ? steps.attach(root) : undefined))`), and every Back and Forward of the app — mouse buttons, swipes, Super+[ / Super+], the phone's Back — steps through them before leaving the pane (Email and Calendar do; docs/guides/DEVELOPING.md, "Back and Forward inside a pane"). Example: `plugins/beta/catalog/ui/` (the Libraries page).


## A plugin's own files by URL — modules, fonts, pictures, workers (v9)

Every file in the plugin's folder has an address the page can load: **`kandinsky.assetUrl("fonts/serif.woff2")`** (relative to the folder) → `…/plugin-files/<rev>/.kandinsky/plugins/<id>/fonts/serif.woff2`, served by the core with its type (`font/woff2`, `text/javascript`, `image/png`, `application/wasm`…; HTML as plain text) on the desktop, on a server (under its `/v/<name>/`, behind its sign-in) and in the phone's app. Use it wherever a URL is wanted:

```js
const face = new FontFace("Book", `url(${kandinsky.assetUrl("fonts/serif.woff2")})`);   // or a <style> @font-face
img.src = kandinsky.assetUrl("pics/cover.png");
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" }); // the same, from a module
const { pdf } = await import("./lib/heavy.js");                                       // loaded when needed
```

- `kandinsky.assetUrl("fonts/")` (ending in `/`) is the folder's address: a base for a library that fetches its own files (Excalidraw's `window.EXCALIDRAW_ASSET_PATH`, pdf.js's `cMapUrl`).
- Only the plugin's own folder: a path with `..`, a hidden part (`.git`) or a link leading out of the folder is refused (by `assetUrl`, and by the core whatever the URL). `.kandinsky/init.js` is served too (so it may import `./plugins/<id>/x.js`), nothing else of `.kandinsky/`.
- **Modules are loaded the same way**, so a module's `import.meta.url` is its address and every relative import resolves as in a browser — static, dynamic, a worker's, `new URL("./x", import.meta.url)`. The `<rev>` part changes whenever a file under `.kandinsky/plugins/` changes (a page keeps an imported module for its life): an edited module runs on the plugin's next load (at once: the plugin reloads on the save). Files are revalidated on each page load (`no-cache` + ETag: an unchanged one costs a 304).
- **Sharing a module between plugins** — one copy of a library for every plugin that needs it: put it in a *library plugin* (a folder with a `plugin.toml` and the module; no pane, no `main.js`) that names the files others may import, and import one by its path beside yours, declaring it:

  ```toml
  exports = ["charts.js"]  # in the library plugin "charts" (API 18): its files other plugins may import; Settings shows "offers charts.js to other plugins"
  requires = ["charts"]    # in each plugin using it: blocked (and Settings says why) while "charts" is missing or off
  ```
  ```js
  import { lineChart } from "../charts/charts.js";
  ```

  Plugins sit side by side in `.kandinsky/plugins/` as they do in the repo's `plugins/<tier>/`, so the same import works in the page, in node (a spec importing `view.js`) and on an older Kandinsky (API < 9 rewrote relative imports itself). A library's own change reaches the plugins that import it when they next reload. Anything not in `exports` is the library's own business and may change in any version: a plugin that reaches into another's folder for a file that plugin does not export, or without `requires`, fails the repository's test (`shipped_plugins_import_only_what_another_exports` in plugins.rs, which resolves every relative import of a plugin's page modules). There are no bare specifiers (`"kandinsky:zip"`): a module of the core's own that plugins may use is offered on `kandinsky` (`kandinsky.editor.codemirror`; `kandinsky.zip`, which was a library plugin until reading a zip in the page proved a core need of every reader), and the core carries no plugin's library (PHILOSOPHY.md §3).
- `kandinsky.fileUrl(path)` stays the way to show a *vault* file (a picture of a note, a book): it is read through the API and handed over as a `blob:` URL.


## `kandinsky` — by what you want to do

Every `register…` / `on…` returns a function that undoes it (rarely needed).

### Know where you are
| | |
|---|---|
| `kandinsky.version` | the API number (14; test it before using something newer) |
| `kandinsky.plugin` | your manifest as Kandinsky read it: `id`, `title`, `version`, `settings` (with defaults filled in), `fields`, … |
| `await kandinsky.plugin.saveSettings(values)` / `kandinsky.plugin.openSettings()` | save your settings as the form does (see "Settings") / open your page in Settings: your form inline, your problems, your actions |
| `kandinsky.path` | in a pane opened on a file ("Open with…"): that file |
| `kandinsky.arg` | in a pane opened by `openView(arg)`: that string (a host, an account; JSON for more) |
| `kandinsky.anchor` (v7) | in a pane opened by a link with `#…`: what follows it (`Chapter 3` of `[[x.epub#Chapter 3]]`, `page=3`) |
| `kandinsky.pane` (v7) | in a pane (view.js; undefined in main.js and blocks): the editor contract, see "A file's editor" below |
| `kandinsky.live.join(path, on)` (v8) | the file's live room (core `live.rs`, the same the notes and drawings use): `on.message(from, m)`, `hello(others)`, `joined({peer,name})`, `left(peer)`, `writing()` (this device became the one that saves); returns `{ send(m), peers(), others(), writes(), close() }`. Only the device whose `writes()` is true saves the file (in a mirrored vault the room is the server's). Left when the plugin unloads. |
| `await kandinsky.pen.shape(xyt)` (v8) | the core's pen recogniser (kandinsky-pen, the phone's own): a held stroke as `[x, y, t, …]` (null breaks a line) → `{ wire }`, the recognised shape's points (`[]`: none); what the drawings use to snap a held stroke (`lib/pen-shapes.ts`). |
| `kandinsky.context()` | what the user is looking at: `active`, `open`, `selection` (`path`, lines, `text`), `section`, `hover` |
| `kandinsky.onContext(fn)` | called with a new snapshot on every change |
| `kandinsky.hover(path \| null, line?)` | point at a note: other panes highlight it |

### Files and notes
| | |
|---|---|
| `await kandinsky.readText(path)` | a file's text |
| `await kandinsky.insertIntoNote(path, expected, offset, text)` (v36) | Insert into a Markdown note at the UTF-16 offset in the previewed text. The disk text and open editors must still match `expected`. A conflicting change stops the edit. |
| `await kandinsky.list(dir)` | a folder's entries, one level: `{ name, path, dir, ignored, size?, mtime? }` (`""` = the vault's top) |
| `await kandinsky.exists(path)` | whether a file or folder is there — never an error and never a 404 in the console; ask it before `list` of a folder that may be missing |
| `await kandinsky.writeText(path, text, { baseMtime? })` | write a file whole → `{ mtime }`; with `baseMtime`, a 409 when it changed on disk since. For the plugin's own files (a `reading.json`), never the user's notes |
| `await kandinsky.writeBytes(path, blob)` (v23) | write bytes whole (a picture the plugin made); the same rule as `writeText`: the plugin's own files |
| `await kandinsky.capture(text)` | capture as the capture box does (today's log, or a note); `[] ` makes a to-do |
| `await kandinsky.createFile(path, text)` | a new file; `false` (nothing written) when it exists |
| `await kandinsky.noteProps(path)` | a note's frontmatter as an object |
| `await kandinsky.writeProperty(path, key, value)` | one frontmatter key (an array → a YAML list) |
| `await kandinsky.query(basesYaml, thisPath?)` | Bases filters / views over all notes → `{ views: [{ rows: [{ path, cells, edit }] }] }` |
| `await kandinsky.view(src, path?)` | the rows a ```` ```view ```` block of this YAML gets (`type: task-list\nfrom: tasks\ndue: today`) → `{ kind, rows: [{ path, line, title, date, done, props }] }` |
| `await kandinsky.tickTask(path, line, text?)` (v31) | ticks the open task at `path`:`line` (a view's row gives both) as Home does: its `✅` date, a repeating task's next occurrence, the notices about it withdrawn (`POST /api/task/tick`); `text` guards against a line that moved. The Calendar's agenda ticks its tasks with it |
| `await kandinsky.table(path)` | a TSV / CSV parsed |
| `await kandinsky.fileUrl(path)` / `thumbUrl(path, width?)` | an address for `<img src>`; thumbnails are made small by the core (up to 2048 px; smaller pictures pass through untouched) and a JPEG XL always comes back as PNG — show pictures from the network through `thumbUrl`, since WebKit can hang on a JXL and Chromium shows none |
| `kandinsky.assetUrl(rel)` (v9) | the address of a file of the plugin's own folder (`fonts/x.woff2`, `cover.png`, `worker.js`) for a font, a picture, a worker, an `import()` — see "A plugin's own files by URL" |
| `await kandinsky.thumbUrl(path, width?)` | the address of a downscaled copy of a vault picture (at most `width` px, 320 by default), for galleries and covers: a figure shown small is never loaded full size. `path` may name the file as a link does (`[[cover.png]]`, found as a link is); (v24) a PDF gives its first page |
| `kandinsky.trash(path)` (v10) | a file to the vault's Trash (`.kandinsky/trash/`, taken back from there) — a library's Delete… |
| `kandinsky.companion(path, { find?, title?, properties? })` | the one note of a file (a book, a PDF, a series folder `x/`), made by the core when missing — the vault's template rules (`apply_when: { file: … }`), the file's block, your `properties` — exactly as every device makes it; `find: true` only says which. Never write a companion note's text yourself |
| `kandinsky.templates()` (v13) | the vault's templates: name, title, folder, questions (`asks`), when each applies by itself (`applies`, in words) |
| `kandinsky.newNote({ title, folder?, template?, values?, body? })` (v13) | a new note made the way every new note is: the template named, else the vault's rules for that folder, else its default template; `values` answer the template's questions → its path. Use it instead of writing a new note's text |
| `kandinsky.applyTemplate(path, template)` (v13) | a template merged into an existing note — only what it lacks (properties, list items, sections, blocks) → what was added |
| `kandinsky.marks(file)` (v14) | the marks of a PDF or a book of pictures (a manga chapter: an archive, or a folder ending in `/`) → `{ note, marks }`: the note that keeps them (a chapter's: its series' note, a block per chapter) — watch it with `onFilesChanged` |
| `kandinsky.marksSvg(marks, page, size?)` (v14) | a page's marks drawn as Kandinsky draws them (ink with its pressure, highlights, post-its…) → an `<svg>` filling its positioned parent; `size` the page in the marks' space (PDF points; default a picture page, 1000 × 1000) |
| `kandinsky.changeMarks(file, ops)` (v30) | changes to a file's marks, as `kandinsky.marks` reads them: `[{ op: "put", mark }, { op: "remove", id }]` → `{ note, marks }` after; the core writes them into the file's note (made with the first mark) and leaves a tombstone for a removal, so a copy on another device does not bring it back. A reflowed book's ink is a `text-ink` mark: `page` the chapter (from 1), `k` the character of its text it is pinned to, the samples and `width` in em (docs/design/DESIGN-ebook-ink.md) |
| `kandinsky.samples` (v30) | `encode(samples)` / `decode(string)`: a stroke's samples (`{ x, y, pressure, tilt_x, tilt_y, t }`) as marks keep them (`Stroke.samples`) |
| `kandinsky.open(path, line?, { beside? })` / `openTable(path)` | open in a tab (the phone's own reader first, when one opens the file); a PDF's `line` is its page (handed to the phone's reader as `path#page=N`) |
| `kandinsky.openLink(url, { outside? })` | (v28) a web link opened as Kandinsky opens links (`[web] open_links`); `outside`: the system's browser, what Shift+click means. A pane that draws foreign HTML (a mail's body) hands its links here |
| `kandinsky.openNative(path)` (v6) | hand `path` to the phone app's own reader (a native plugin whose `opens` takes it: an `.epub`, a `.cbz`, a chapter folder, `suwayomi:<id>/<name>`); `true` when the app took it, `false` on the desktop or in a browser — show it in the page then. A library stays the page's on the phone too; only its reader is native (Books' and Manga's Read) |
| `kandinsky.onFilesChanged((paths) => …)` | any change on disk, also from other programs; `paths` empty means anything may have changed (the connection to the core came back): treat it as touching every path |
| `kandinsky.files.source({ title, icon?, places, list, local, save?, mkdir?, rename?, remove?, upload?, download?, onPlaces?, thumb?, owns?, hideEmpty? })` | your places (hosts, servers) in Kandinsky's explorer, one source per plugin; a remote file opens from its local copy in `.kandinsky/remote/<your id>/` and every save of it comes to `save(local, force)` → `{ saved }` / `{ changed }` / `{ waiting }`; `thumb(place, path, width)` → image bytes (a `Blob`), a vault path of an image (e.g. the `saved` of an `kandinsky.fetch`), or `null`, for the Thumbnails view; `hideEmpty: true` hides the source's group while it has no places; `owns(url)` → `{ place, path }` or `null` (synchronous) claims a web address as a file of yours, so a link to it in a note opens that file through `local` instead of a web page. Offline comes free: Kandinsky remembers each copy your `local` returned, and when a later `local` throws (the server out of reach) it opens that copy instead and says so — don't keep a copy map of your own for that. Your places also show in the vault's tree (folded until opened, listed through `list`, opened through `local`); a `list` or `save` that meets a sign-in answers `{ waiting }` rather than throwing. Examples: `ssh`, `copyparty` |
| `kandinsky.files.explore({ source?, place?, path? })` | open the explorer there (default: your source) |
| `kandinsky.files.list(source, place, path)` / `kandinsky.files.local(source, place, path)` | any file source's folder (`{ path, entries }`), and a vault path to open one of its files (a fresh local copy of a remote one): another plugin's server read as the explorer reads it — Books' server folders through copyparty. Rejects when that source's plugin is off |
| `kandinsky.plugin.registerSettingsSection({ id, title, hint?, place?, mount })` (v12) | a section the plugin draws on its page in Settings (Settings, "Accounts, folded fields and sections you draw") |
| `kandinsky.files.thumb(source, place, path)` (v11) | a URL of the source's own picture of a file (copyparty's thumbnail of a PDF), as the explorer's Thumbnails view gets it, three at a time and kept for the run; null when it has none — Books' covers of a server's books |

### Things that happen — `kandinsky.on(type, fn)`
`file:open` `{ path }` · `file:save` `{ path }` · `file:create` `{ path }` · `file:rename` `{ from, to }` · `file:delete` `{ path }` · `capture` `{ path, text }` · `command` `{ id }`. About what is done **in Kandinsky**; listeners run after the action and cannot break it.

### Add to notes and pages
| | |
|---|---|
| `kandinsky.registerBlock("id.name", (host, block) => cleanup, { title?, options? })` | a block for ```` ```view ```` in notes and for pages; `block`: `options`, `note`, `src`, `props()` |
| `kandinsky.editor.registerFence("statblock", (host, { source, path, props }) => cleanup)` | draws every ```` ```statblock ```` fence |
| `kandinsky.editor.place(view, pos?)` (v22) | what a place is: `{ kind: "math", form, textArg }`, `{ kind: "text" }` or `{ kind: "code", lang }`. It scans the text: ask when something needs it, not on every key |
| `kandinsky.editor.claimTab({ overList(view), whileAsking(view) })` (v22) | Tab has a job of yours here: over a completion list on screen, or while one is on its way |
| `kandinsky.editor.path(view)` · `kandinsky.editor.drawMath(host, source, block?)` (v22) | the file an editor shows · a formula, drawn with the app's math |
| `await kandinsky.tikz.png(source, scale?)` (v23) | a ```` ```tikz ```` fence's source drawn by the page's TeX as a PNG, its fonts inside, `scale` (4) times its size → `{ png, width }` (`width` in points, as TeX set it). For a document without the web fonts (Export's Typst and Word roads). Throws TeX's error |
| `await kandinsky.confirm(question, { ok?, hint?, danger? })` · `await kandinsky.input(title, { value?, hint?, ok? })` (v23) | the app's own yes/no (→ boolean) and one-line question (→ the text, or `null` when cancelled), themed, Esc cancels. `ok` is the button's verb ("Create", "Rename"): say what it does rather than OK. Never `window.confirm` / `window.prompt`: unthemed, and blocked in some webviews |
| `kandinsky.registerEmbed(patterns, (host, embed) => cleanup)` (v7) | draws `![[file]]` for these files: `patterns` an extension (`"epub"`, `".excalidraw.md"`), a glob (`"maps/*.json"`) or a list of them; `embed`: `path` (resolved as a link is), `anchor` (after `#`), `options` (after `\|`, split: `["600", "center"]`), `width` (`\|600` as px), `note` (the note it is in), `compact` (a card on Home: draw small), `open()` (as a click on its link). May be async. Asked before the core's own embeds — the newest registration wins, so a plugin can take over the core's drawing embed; pictures stay the core's. Drawn embeds are drawn again when the registration comes, changes (a reload) or goes (switched off) |
| `kandinsky.registerView(type, render)` | a row view (rows come from the block's `from:`) |
| `kandinsky.registerNoteView(name, { title, types?, render })` | a kind of note drawn the plugin's way (a mail note as the mail): a note whose `view` property is `name`, or whose `type` is in `types`, opens drawn by `render(host, { path, text, props, showNote })` → cleanup (again on each change of its text); the pane's "Show as note" / "Show as <title>" switches (ui/src/lib/note-views.svelte.ts) |
| `kandinsky.registerEntities({ prefix, get, list? })` | an `@prefix:id` mention kind |
| `kandinsky.registerSuggestion(provider)` | offer a view for the section under the caret |
| `kandinsky.mountBlock(host, block, notePath?)` | draw any block inside yours |
| `kandinsky.plot(host, { x, ys, xLabel?, yLabels? })` | Kandinsky's plot |
| `kandinsky.registerLibrary(source)` | One of the vault's libraries: a tab of the Libraries page (the phone's **Library** in its bottom bar), shown as the vault's `[ui] libraries` says. `source` is a `LibrarySource` (`ui/src/lib/plugin-api.ts`) — `load()` → items, `detail(item)` → fields, actions (`more: true`, v34: a seldom-used one, behind the panel's "⋯" and in the item's right-click menu), links, a choice; the item's `cover` is the panel's picture beside its fields whatever the layout; optional tabs, groups (`groupOrder`: listed first in that order, kept when empty; `regroup(items, group)`: cards dragged onto a group go there), layouts (`list`, `covers`), sorts, an add box, dropped files, header tools, a file watch, keys, `many(items)` for several picked. Returns its removal. **One tab per subject:** libraries of the same `subject` (default: the slug of the title) show as one tab, each source a tab inside it, each item still detailed, opened and moved by its own source — the catalog's Books and Books' E-books (`subject: "books"`) are one Books; the catalog's Comics and Manga's Comics one Comics. `openLibrary` with any member's id opens it; Settings lists each source on its own. See "Libraries" below |

### Libraries — `registerLibrary`, and the page that draws them (v24)

A library is a **source** (`LibrarySource`, the plugin API's): its items and what can be done with one. Kandinsky keeps only
the **list** of the vault's libraries (`ui/src/lib/libraries.svelte.ts`): plugins add theirs with
`kandinsky.registerLibrary`, and Kandinsky's own features add theirs with the same call (`ui/src/lib/core-libraries.ts`:
Drawings, and References while the built-in Library is on). The vault's `[ui] libraries` (Settings → Appearance →
Libraries) says which show, in which order.

**A server's things are kept apart (v33).** An item that lives on a server, not in the vault, says so with **`from`**
(`"Suwayomi"`), or its whole source does (`LibrarySource.from`, every item a service's, as Jellyfin's films): the page
draws the vault's own things first and each service's under a "From <service>" band, never mixed with them, and a
library that is all a service's after the vault's, under "On your servers". **`homes`** (`[{ from, label, run }]`) puts
a button on that band that opens the service's own app — its home, its browse screen: the Library is a server app's way
in. The vault's own libraries (a folder or a Base with a kind) are the vault's `[ui] libraries`, not code; a plugin's
library of the same `subject` (`books`, `comics`, `audiobooks`, `films-and-series`…) joins the vault's of that kind.

An item may carry **`progress`** (0–1; 1 is finished) and **`lastUsed`** (ms since 1970), as Books, Manga and
Audiobookshelf give them from their notes and the server: the page draws a bar under the cover, and the items begun
and not finished, latest first, in a **Continue** row above the grid. Both are optional; an item without them is drawn
as before.

The **page** that draws them — the tabs, search, sort, groups and tags at the side, a list or covers, the selected
item's card, picking several — is a plugin's pane: the plugin that `provides = ["libraries"]`, the Catalog
(`plugins/beta/catalog/ui/`, its `view.js`). It reads the list with **`kandinsky.libraries`**:

| | |
|---|---|
| `kandinsky.libraries.list()` (v24) | the libraries the vault shows, in its order: `{ id, title, icon, by, subject?, from?, source() }`, `source()` made when first shown (`from`, v33: a service's library) |
| `kandinsky.libraries.onChange(fn)` (v24) | `fn(list)` now and whenever the list changes (a plugin registers one, Settings hides one) → the unsubscribe |

`kandinsky.openLibrary(id?)` opens that pane at a library (its `anchor`; a later one goes to `kandinsky.pane.onAnchor`), the
built-in Library's tile opens it at References, and the phone's Library is the same pane. With no plugin giving the
page there is no page: the tile is gone and `openLibrary` says which plugin to switch on. A `library` / `libraries`
block of an older note or page is that pane. `kandinsky.mountLibrary` (the page over one source, for a plugin's own block)
is gone with the page: the Catalog draws its collection and Library app blocks with its own `view.js`.

### A file's editor — `claims` and `kandinsky.pane` (v7)
A plugin with a pane (`view.js`) becomes the view a file type opens in on a click (the file tree, a link, the palette) with `claims = ["*.epub"]` in its manifest. Which view a plain open uses, first that applies: the vault's `[files] open_with` for the extension, a plugin's claim (enabled plugins only; two claiming the same file: the first to load), Kandinsky's built-in viewer. Settings → Files & search → Open with lists the rules and, under them, what each enabled plugin claims; Settings → Plugins says "opens *.epub by default" under the plugin. In the pane:

```js
export default function mount(host, kandinsky) {
  // kandinsky.path: the file; kandinsky.anchor: the link's #… ("Chapter 3"), or undefined
  kandinsky.pane.onSave(async () => { await kandinsky.writeText(kandinsky.path, serialise()); }); // Ctrl+S, closing the tab, leaving
  editor.oninput = () => kandinsky.pane.setDirty(true);                                    // the tab's unsaved dot
  kandinsky.pane.onAnchor((a) => goTo(a));                                                 // a later [[file#…]] while open
}
```

`kandinsky.pane.close()` closes the tab (saving first, as closing it by hand does): for a view that hands the file on, such as the Rnote plugin's, which converts the `.rnote` it claims, opens the drawing, then closes itself.

`setDirty(true)` puts the dot on the tab; while it is on, Back keeps the tab. The save hook runs on Ctrl+S in the pane (keys inside an iframe of your own stay there: forward them), on closing the tab (awaited up to 2 s, as the core's editors), on the window closing or reloading and on switching workspace — each only while dirty. When it resolves the dot goes; when it throws the dot stays and the error is shown and logged. One hook per pane: a later `onSave` replaces it. When the plugin's files change the pane saves (if dirty) before it is mounted again. Examples: `plugins/beta/books` (claims `.epub`, opens at the contents entry the anchor names), `plugins/beta/manga` (claims `.cbz`; `.cbr` is RAR, which the web side cannot read).

### Add to the editor — `kandinsky.editor`
| | |
|---|---|
| `registerCompletion({ where?, trigger?, complete })` | `complete({ path, line, before, word })` → `[{ label, detail?, insert?, kind? }]`; `trigger`: only when the text before the caret ends like it |
| `registerKey("Ctrl+Alt+J", (t) => …, where?)` | `t`: `path`, `line`, `selection`, `replace(text)`, `insert(text)`; return `false` to pass the key on |
| `onPaste(fn)` / `onDrop(fn)` | `fn({ text, html, files, path })` → text to insert, or `null` |
| `registerDecoration(/pattern/, (m) => ({ class?, title?, replace?(host) }))` | mark or redraw every match |
| `toolbar((file) => [{ label, title?, run }])` | buttons in the bar above a code file, for the files you choose by `file.path` (run, build, test) |
| `extension(ext)` + `codemirror.{ state, view }` | **escape hatch**: a raw CodeMirror 6 extension, built from Kandinsky's own copies of the library. Unstable |

`where` is `"note"`, `"code"` or `"all"`.

### Add to the frame
| | |
|---|---|
| `kandinsky.registerNew({ id, title, detail?, icon?, run })` | a kind of new thing in **New…** (the command `ui.new`; the phone app's + button): `run` makes it — asking what it needs with `kandinsky.pick` — places it where it belongs and opens it (e.g. the Lectures plugin: a lecture note, a lecture drawing) |
| `kandinsky.registerCommand({ id, title, keys?, run })` | in the palette as `plugin.<plugin id>.<id>`; bindable; usable in toolbars. `run(arg)`: a settings card's button passes `{ setting, record }`, a button under the cards `{ setting }`; the palette and keys pass nothing |
| `kandinsky.shell.menu(where, (target) => rows)` | rows in a right-click menu: `"file"` `{ path, dir }` · `"tab"` `{ path?, kind }` · `"editor"` `{ path, selection }` · `"block"` `{ type, note }` · `"terminal"` `{}` (the terminal's "+" menu: something to start) · `"task"` `{ path, line, selection, done }` (a task row of Home, Deadlines, a task block: the Calendar's Time-block…); a row: `{ label, run, icon?, hint?, detail?, danger?, disabled?, top? }` — `top: true` puts it first, before the app's rows, for what is about the thing under the pointer (Spelling's suggestions); the others end the menu |
| `kandinsky.shell.popMenu(e, rows, about?)` (v34) | a right-click menu of the plugin's own, at the pointer, from a `contextmenu` handler: `rows` as above (`null`: a separator), then, when `about.path` names a vault file, the rows every file has (Open beside, Show in the explorer, Copy link…; their Open named `about.openLabel`); a finger's or a pen's long press is left to the system. The Library page uses it for an item's menu: its Open, its actions, its shelf, then the file's rows |
| `kandinsky.shell.statusItem({ id, text, title?, run?, panel?, panelWidth? })` | a cell in the status bar → `{ set(text, title?), remove() }`; (v27) `panel(host, close)`: a click opens a popover the plugin draws |
| `kandinsky.shell.greetingItem({ id, text, icon?, title?, order?, run? })` | a chip under the date in Today's greeting (the Weather plugin's sky and place, the Home plugin's week, moon and what is due), lower `order` first → `{ set(text, title?), remove() }` |
| `kandinsky.shell.sideTool({ id, title, icon?, mount })` | a tool in the side panel, with a command "Side panel: <title>" |
| `kandinsky.pick({ placeholder, items, typed?, search?, onpick, oncancel? })` | ask the user to choose or type, in the palette; `search(q)` (v35): choices that follow the typed text (a mail search), asked as typing pauses and listed after `items` in the order given; `oncancel` runs when it closes with nothing chosen (Escape, a click outside, another chooser in its place), so an `await`ed choice always settles; returns a function that closes it if it is still showing |
| `kandinsky.pickNote({ placeholder?, tag? })` (v35) | a note chosen in the palette (recent first, then every note, mail saved as notes included) → its path, or `null` when closed: what "Link to a note…" asks with |
| `kandinsky.backlinks(path)` (v35) | the notes linking to `path` (the core's link index: `{ source, line, context }`): a plugin's "Linked" list beside its own thing |
| `kandinsky.systemPrint?.(path, title?)` (v35) | the system's own print dialog for a vault PDF (the phone's: its printers, its options, "Save as PDF") → `true` once shown; `undefined` where the system gives none (the desktop prints through CUPS: the Print plugin's `lp`) |
| `kandinsky.signIn(url, back)` | an OAuth sign-in page whose answer comes back to `back` (a localhost address such as `https://localhost`): the desktop app shows it in a window of its own and resolves with the address it ended on (`?code=…` or `?error=…`); the phone app the same in its own sign-in window (`back` may be any scheme there, `audiobookshelf://oauth` too); in a browser it opens a tab and never resolves, so keep a way to paste that address (plugins/stable/email) |
| `kandinsky.signInReturned?.(back)` | in a browser, the address a sign-in to `back` came back to while no tab was waiting for it (the one that asked was closed or reloaded): kept 30 minutes by the server's return page and handed out once; check it when the pane opens. Test for it: absent before the server keeps returns |
| `kandinsky.toast(title, body?, kind?, { run?, label?, timeout? })` | a notification; `run` puts a button on it (`label`, "Open" by default); `timeout` (v24): how long it stays, in ms |
| `kandinsky.richTitle(text)` (v24) | a title's little markup as safe HTML, as the app draws titles: Zotero's and Crossref's `<i>`, `<b>`, `<sub>`, `<sup>`, `<sc>` and `$math$`; everything else escaped — for `{@html}` / `innerHTML` |
| `kandinsky.eink.on` / `kandinsky.eink.refresh()` | whether the e-ink mode is on; one full refresh of the screen against ghosts (on a Boox Onyx's own, elsewhere a black-white flash) — e.g. a reader's page turn |
| `kandinsky.eink.pen(host, take, opts?)` (v5) | the phone app's native pen over `host` (on a Boox: the firmware's instant line, and every sample of each stroke) — `take([{clientX, clientY, pressure}, …])` per stroke, in the page's CSS px; `opts`: `active()` (wanted now?), `top` (a strip left to the fingers), `line()` → `[width, onyxStyle]` (0 pencil, 1 brush, 2 marker). Returns `{ sync(), off() }`, or `null` where there is no native pen (read pointer events there). One holder at a time (`ui/src/lib/pen-target.ts`). The book reader's pen highlights use it |
| `kandinsky.openView(arg?, { title?, icon?, beside? })` | open the plugin's pane (`view.js`) in a tab, or show the one already open on that `arg`. Each `arg` is a tab of its own, kept in the layout; the pane reads it as `kandinsky.arg`. `title` names the tab, `icon` is an app icon name |
| `kandinsky.openLibrary(id?)` (API 19) | open the Libraries page at a library (`registerLibrary`'s id; the catalog's are `catalog.<group>`, such as `catalog.films-series`), or at the last one seen there: a plugin's "library" command goes here rather than drawing a list of its own. The page is the pane of the plugin that provides `libraries`; with none on, a notice says which to switch on (v24) |
| `kandinsky.openDialog(arg?, { title?, width?, height?, view? })` (API 20; `view` 23) | the plugin's pane (view.js) in a popup over the app instead of a tab, for a moment rather than a place (Export's and Print's dialogs): the same module and API, `kandinsky.arg` = `arg`; `kandinsky.pane.close()`, Escape, Back and the ✕ close it; resolves when it closes. `view: "signin.js"`: another module of the plugin's folder, shaped as view.js (`export default (host, kandinsky) => cleanup`), so a plugin with several dialogs keeps each its own module |
| `kandinsky.zip.index(buf)`, `kandinsky.zip.blob(buf, entry, type?)` (API 20) | a zip read in the page — an EPUB or a CBZ a reader fetched: name → entry, then one entry's bytes as a Blob (stored or deflated), without a request per page (Books, Manga) |

### Reach outside the page
| | |
|---|---|
| `await kandinsky.data(args)` | run the manifest's `data` script once (stdin `{ settings, args }`, stdout JSON) |
| `await kandinsky.fetch(url, { method?, headers?, body?, timeout?, saveTo? })` | a request made by the core to a host listed in `[permissions] net`; → `{ status, ok, headers, url, saved?, text(), json() }`. A header may be `{ secret: "token", prefix: "Bearer " }`; `saveTo` writes the body to the plugin's cache folder (`saveIn: "remote"`: to the local copies of remote files, `.kandinsky/remote/<id>/`, which the explorer opens); `bodyFile: <vault path>` sends that file's bytes as the body (an upload). A sign-in in front of the service (Authelia, Authentik…) comes back as `signin: { kind: "door", host, page }` with `ok: false`: Kandinsky has offered the sign-in and sends it with later requests to hosts your `net` names. With a header `{ oauth: name }` whose sign-in is not made yet (nothing is sent then), or that the service refuses with a `Bearer` 401, the answer carries `signin: { kind: "token", host, name, page }`: Kandinsky offers the OpenID sign-in, its provider found from the service — so a plugin can just send `{ oauth: "svc" }` and retry once signed in |
| `await kandinsky.media(url, { headers? })` | an address to play (`<audio src>`, `<video src>`) for media on a server that wants your secret on every request: the core keeps the headers — `{ secret: "token", prefix: "Bearer " }` filled in by the core, never in the page — under a random ticket for a day and answers `/media/<ticket>` by asking the server with them, the player's `Range` passed through (seeking) and the bytes streamed. Same hosts as `fetch` (`[permissions] net`). (v32) `kandinsky.media({ file })`: a file of the plugin's own cache instead (a download kept for listening offline, `fetch`'s `saveTo`), served from disk by the same ticket with the same ranges — the player and the phone's media service take it as any other address. Core: `plugin_media.rs`; the Audiobookshelf plugin plays its server and its kept downloads with it |
| `kandinsky.player` (API 29) | the app's one player, outside any pane: `await play({ key, title, author?, cover?, tracks: [{ src, start, duration }], chapters?: [{ start, end, title }], at?, speed?, open? })` plays a plugin's audio — `src` an address the page can play (`kandinsky.media`), `start` where the track begins in the item's time — and replaces whatever played (that one is reported closed); closing the plugin's pane does not stop it, and the lower bar shows what plays (title, time, play/pause; a click opens the plugin's pane with `open` as its argument). `pause()`, `resume()`, `toggle()`, `seek(t)`, `skip(±s)`, `chapter(±1)`, `speed(x)`, `sleep({ minutes } \| "chapter" \| null)`, `close()` act on what plays; `state()` and `on(fn)` give `{ plugin, key, title, at, duration, playing, speed, chapter, chapters, sleep, error, … }`. On the desktop and in a browser it is one `<audio>` of the page with the system's media keys; in the phone app it is the app's media service: it plays on with the screen off, with the lock screen's, the notification's and a headset's controls. **Where you are** is reported to the helper method `[media] progress` names — every 15 s while playing, on pause, at the end and on close, by the service itself on the phone (the page may be gone) — with `{ key, at, duration, listened, state }` (`listened`: seconds by the clock since the last report it took; `state`: `playing`, `paused`, `ended`, `closed`) and the plugin's settings and secrets as any helper call; an answer `{ key }` replaces the key for the reports after it (a new session on the plugin's server). With no `[media] progress` the reports are not sent. Core: `plugin_media.rs` `progress_call`; page: `lib/player.svelte.ts`; phone: `MediaService.java`. The Audiobookshelf plugin plays with it |
| `kandinsky.player.timeLink(at?, note?)` | a time as the link the player seeks by — `[[note#t=1:02:03]]` (a note by its name, another file with its extension), the bare clock with no note; `at` and `note` default to what plays now (an item played with `note` set: its time links in that note seek it). A plugin writing a bookmark or a quote into a note writes this form, the one the app's own *insert the time* writes (`player-time.ts` `timeLink`) |
| `kandinsky.secrets.get / set / delete / has (name)` | this plugin's secrets in this vault, kept outside the vault (`[permissions] secrets = true`). `get` answers only the plugin's helper: a page is refused (a secret's value never reaches a page — let `fetch` fill it in, or use it in the helper, which gets the secrets with each call as `params.secrets`) |
| `await kandinsky.oauth.signIn(name, { issuer?, resource?, clientId?, redirect?, scopes? })` | an OpenID Connect sign-in (Authelia as an OIDC provider, or any other): authorization code + PKCE as a public client. The provider is `issuer`; else the one the service at `resource` names when asked without a token (its 401's `WWW-Authenticate: Bearer resource_metadata=…`, RFC 9728, or its `/.well-known/oauth-protected-resource`); else the vault's (Settings → Plugins, `[plugins] oidc_issuer`). `clientId` and `redirect` fall back to the vault's `oidc_client_id` / `oidc_redirect`, so one client registered at Authelia serves every plugin. A service behind a sign-in *door* (a redirect to the portal) is said to be one: sign in to it with `kandinsky.signIn` instead; the provider's page opens in the desktop's sign-in window, the tokens stay with the core, once per provider and shared by every plugin of the vault (the plugin's secret `oauth.<name>` only names the provider): a second plugin asking `{ oauth: name }` takes the vault's provider's token with no click, and with a gate session kept (a door signed in) the core gets a first token silently (`prompt=none`), so the window shows only when the provider insists. Then a header `{ oauth: name }` in `fetch` is `Bearer <access token>`, renewed by the core with the refresh token (scope `offline_access`, the default with `openid`). `oauth.status(name)` → `{ signed_in, expires, renews }`; `oauth.signOut(name)`; in a browser the page opens in a tab and never comes back by itself: let the user paste the address it ended on into `oauth.finish(address)`. Needs `secrets = true` and the provider's host in `net`. Since API 4 of 2026-10-17 — test `kandinsky.oauth` before using it |
| `await kandinsky.helper.call(method, params?, { timeout? })` | ask the `[helper]` program; the core adds `params.settings` (the plugin's saved settings, defaults filled in, unless the page sends its own) and `params.secrets`, as for a tool, and refuses while the plugin is off or blocked; `helper.on(event, fn)`, `helper.state()`, `helper.restart()` |
| `await kandinsky.terminal.run(command)` | type a command into the shell terminal and enter it (opened when there is none): the user sees the command and its output. `false` when no terminal became ready |
| `await kandinsky.terminal.open(command, title?)` | a terminal tab of its own running the command directly (`sh -c`, no interactive shell: no rc files, no login banner); the tab closes when the command ends. For a session (ssh) or a prompt the user must answer |
| `await kandinsky.terminal.shell()` (API 17) | what words the terminal's shell reads: `"posix"` (sh, bash, zsh, fish…), `"powershell"` or `"cmd"` — the shell of the machine the terminal runs on (a server's too), so a command typed with `run` is quoted for it. Run tools is the example |
| `kandinsky.terminal.quote(arg, shell?)` · `kandinsky.terminal.line(shell, program, ...args)` (v23) | one argument quoted the way that shell (`posix` by default, `powershell`, `cmd`) reads it back, plain words left bare; a whole command line, PowerShell's `&` before a quoted program. Ask `shell()` once, then quote with it: never hand-write POSIX quotes into a command a Windows terminal will read (ssh's Copy to host is the example) |
| `kandinsky.other(id)` | another plugin's `settings` and `data(args)`; `null` when absent or off |

## The helper's protocol

One JSON object per line on stdin / stdout. Flush every line.

```
Kandinsky → helper   {"id": 7, "method": "search", "params": {"q": "x"}}
helper → Kandinsky   {"id": 7, "result": …}            or   {"id": 7, "error": "why"}
helper → Kandinsky   {"event": "progress", "data": …}  (no id: an event for kandinsky.helper.on)
```

A tool call arrives as a request for its `method`, with the agent's arguments plus `settings` and `secrets` in `params`. A call that must wait on the user (a login, a 2FA) should return a "come back" answer within a few seconds rather than block, so the agent can tell the user what is going on (the SSH plugin's `ssh_open` returns `waiting_for_login`).

A tool that must make something happen **in the user's window** (open a tab, show a panel) cannot do it from the helper: it prints an event with an id, the page's `kandinsky.helper.on` listener does the work and calls a helper method with that id to say it is done, and only then does the tool answer. With no page listening (Kandinsky closed: `kandinsky mcp` then runs the helper itself) nobody answers, and the tool says so after a few seconds instead of claiming success. The SSH plugin's `ssh_terminal` is the example: `terminal` → a `tab` event → `kandinsky.terminal.open` → `tab_opened {id, ok}`.

stderr and non-JSON lines go to `.kandinsky/cache/plugins/<id>.log`. Environment: `KANDINSKY_ROOT` (the vault, also the working folder), `KANDINSKY_PLUGIN_DIR`, `KANDINSKY_PLUGIN_CACHE`, `KANDINSKY_PLUGIN_TARGET`, and `KANDINSKY_PLUGIN_ID`. A helper may also **call the core back** over the same pipe (below). Started by the first call; restarted by the next call after it exits; left stopped after five starts in ten minutes; stopped with the plugin and with Kandinsky, and — with `[helper] idle` — after that long with no call and none waiting (never under a call; at least a minute; not counted as a crash). Give `idle` to a helper that keeps nothing running between calls (a lookup, a conversion): each one idle costs a process's memory. A helper that listens (mail, push, a connector) leaves it out.

### Calling Kandinsky back — the `kandinsky-plugin` crate, or the protocol by hand

A helper talks to the Rust backend over its **own pipe** rather than a web interface: the `kandinsky-plugin` crate does it for a compiled helper, a JavaScript helper (below) has the same calls as `kandinsky.*`, and any other program speaks the two lines below.

A helper calls the core on the same pipe it answers on. It writes a call on **stdout**; the core runs it through the vault's own API **in-process** (the same routes the pages use: no socket, no port, no key — the pipe is the identity) and writes the reply to the helper's **stdin**:

```
helper → Kandinsky   {"call": 4, "verb": "GET", "path": "/api/file?path=notes/a.md"}
Kandinsky → helper   {"reply": 4, "status": 200, "body": {"path": "notes/a.md", "text": "…", "mtime": …}}
```

`verb` is GET, POST, PUT or DELETE; `path` must start with `/api/`; `body` is JSON — or, in its place, `"bytes": "<base64>"`, a file's bytes for `PUT /api/raw?path=…` (a PDF, an attachment, a picture). `status` is the API's own (a 4xx carries `{"error": "why"}`). An answer that is not text (a picture from `/api/thumb`, a file from `/api/raw`) comes as `"bytes": "<base64>"` in place of `body`. A request from the core can arrive while a call waits for its reply: the libraries keep it and answer it next. What a helper reaches: everything a signed-in page may, **except what acts as another plugin** — its secrets, sign-ins (`oauth`), `fetch` (which fills in its secrets), settings, update and removal — and the user's sign-ins (403; `helper_api::may`). Nor does a helper write another plugin's files: a call other than GET whose target — a query parameter or a JSON value under a key that names a file (`path`, `from`, `to`, `dest`, `paths`, `new_path`…) — lies in `.kandinsky/plugins/<other>/`, is `.kandinsky/plugin-settings/<other>.toml`, or is a folder holding them (`.kandinsky`, `.kandinsky/plugins`) is refused with a 403 (`helper_api::may_write`, read where the body is at hand). Its own folder and settings stay writable. Another plugin's tools, helper, data and contributions stay open: they run that plugin's own code. A fetch that carries a secret (a `{secret}` header or form value) follows a redirect only on the host it asked, since a header of the plugin's naming is not one dropped on the way to another host. In server mode it acts as the vault's owner. Where nothing serves the vault (`kandinsky mcp` running a helper with Kandinsky closed) a call is answered 503.

**Rust** — the `kandinsky-plugin` crate (`crates/kandinsky-plugin`; only std and serde_json, so a static musl build stays small): `Kandinsky::new()` with `read`, `write`, `write_bytes`, `files`, `tree`, `search`, `capture`, `secret`, `set_secret`, `get` / `get_bytes` / `post` / `put` / `call(Verb, …)`; `Methods::add(name, |params| …)` and `serve(methods)`; `event(name, data)`. An engine that works on the vault's own paths (absolute, under `KANDINSKY_ROOT`) writes with `kandinsky_plugin::write_file(path, bytes)` and `move_path(from, to)` instead of `std::fs`: through Kandinsky when Kandinsky started it (the search index, the mirror and open tabs follow; a move rewrites the links), straight to the disk in a test, a run by hand, for `.kandinsky/cache/`, and when Kandinsky answers 503. A whole helper is `crates/kandinsky-plugin/examples/notes-count.rs`.

Data scripts (`data = …`) cannot call back: their stdout is their result. A plugin that needs the core from its script makes it a helper.

Checked by `server::tests::a_process_helper_calls_the_core_back_over_its_pipe` (a real vault, a helper speaking the bare protocol writing and reading a note, refused another plugin's secret and code), `helper_api::tests`, and the crate's own tests.

### Any program

`[helper] run` and `data` are command lines run on the machine running Kandinsky's server, so the helper can be **any program speaking the protocol above** — a binary compiled from Rust, C++, Go, or a script for an interpreter the machine has (Kandinsky ships none: a script helper that should run everywhere is JavaScript, `[helper] js`). Everything a helper does (files, notes, the network, secrets) happens on that machine; the page only shows it, so a plugin with a helper works the same from a browser or a phone talking to a remote server.

A line is a program and its arguments: words quoted with `"…"` or `'…'`, `\` escapes, `$VAR`, `${VAR}`, `${VAR:-default}` and a leading `~/`. Kandinsky reads it itself and starts the program without a shell, so the same line works on Windows, which has no `sh`. An expanded variable stays one argument, spaces and all. A line that uses more of the shell (pipes, `&&`, `;`, redirects, globs, `$(…)`) is run by `sh -c`: on Windows that needs Git for Windows' `sh` on the PATH. Keep plugin lines to the simple shape (`crates/kandinsky-core/src/platform/run_line.rs`; a test checks every bundled plugin).

A compiled helper is built per platform. `KANDINSKY_PLUGIN_TARGET` is `<arch>-<os>` of the server (`x86_64-linux`, `aarch64-android`, `aarch64-macos`, `x86_64-windows`), so a plugin can carry one build per platform. On Windows the program's `.exe` is found without being written:

```toml
[helper]
run = "\"$KANDINSKY_PLUGIN_DIR/bin/$KANDINSKY_PLUGIN_TARGET/helper\""
```

Build Linux helpers **static** (`cargo build --target x86_64-unknown-linux-musl`, or `-static` for C/C++): the same file then runs on the desktop and in the server's container (Debian, an older glibc than a desktop's), wherever the vault is served. Keep the executable bit (installing from a folder, an archive or git keeps it). On Android, a phone may run programs only from inside the app's APK: there the helpers are compiled into kandinsky.apk (`crates/kandinsky-android/helpers/`) and found by name on `PATH`; a phone has no interpreter for script helpers (docs/guides/ANDROID.md). The test `helper::a_compiled_helper_runs_like_a_script` builds one with `rustc`.

### JavaScript helpers — `[helper] js` (API 16)

```toml
[helper]
js = "helper.js"          # run inside the core by QuickJS: no process, no interpreter to install, the same on the phone
```

A helper may instead be a script the core runs itself: one QuickJS context per plugin, on a thread of its own,
speaking the same protocol as a process helper (the global `kandinsky` turns each call into those lines). The repo's
plugins write it in TypeScript, `helper/helper.ts`, and commit the build: `node scripts/dev/plugin-ui.mjs <plugin>`
builds `helper.js`; `--check` type-checks it, checks the build is current and runs `helper/*.test.ts` in node against
a stand-in core (`import { harness } from "kandinsky-helper/testing"`: `harness.web`, `harness.api`, `harness.zips`, `harness.exec` with the runs asked in `harness.ran`). The
types are `crates/kandinsky-core/sdk/js/kandinsky-helper.d.ts`.

- **Methods**: `kandinsky.method(name, fn)` / `kandinsky.methods({…})`; `fn(params)` returns (or resolves to) the answer.
- **Files and the core**: `read`, `write`, `files`, `tree`, `search`, `today`, `capture`, `secret`, `setSecret`,
  `get` / `post` / `put` / `del` / `call` for any endpoint; errors are `KandinskyError` (`.status`).
- **Tasks and this device** (any endpoint, as above): `GET /api/tasks?status=open|done|all` lists the vault's tasks
  with their fields read by the core (`path, line, text, done, title, due, scheduled, start, priority, tags,
  recurrence, block`: never parse the emoji yourself); `POST /api/task/tick` with `{ path, line, text, block? }` ticks
  one through the core's one tick path (409 when the line changed); `POST /api/task/block` with the same gives the
  task a block id (`{ block }`) — only for an action the user took on it; `POST /api/task/schedule` with `{ task, scheduled: "YYYY-MM-DD", link?: { target, label } }` plans it into an event (⏳ set, `[[target|label]]` before its fields, one per target, its block id kept last; `{ block, line }`) — the Calendar's Time-block; `GET /api/device` answers `{ name,
  schedules, active_at, devices }`, this computer's name, whether the vault's schedules run here, for work that must
  happen on one device only (the Plan plugin's nudges), when the person last used it (ms since the epoch: an Kandinsky
  window coming into focus, the system's lock and idle state; `null` while unknown), and the person's devices as the
  mirror server shares them (`[{ id, name, kind: "desktop"|"phone", active_at, reported_at, here, alarms? }]`, a
  phone's `alarms` being `{ exact, armed_at, nudges }`, the `plan/next.md` moments its app set alarms for; empty for
  a vault that is not mirrored).
- **The web**: `fetch(url, {method, headers, body, timeout, every, missing, waits})` → text (`null` for a `missing`
  status), `fetchJson`, `fetchResponse` (the whole answer), `download` (streamed into the plugin's cache), within
  `[permissions] net`. A header may be `{ secret: "token", prefix: "Bearer " }`, filled in by the core.
- **Native primitives** (done in Rust, one call each): `html.select`, `html.unescape`, `csv.parse`, `zip.list`,
  `zip.read`, `hash.sha256`, and (API 19) `convert.comicToCbz(path)` / `convert.djvuToPdf(path)`: a comic archive (zip,
  tar, 7z; a RAR through the machine's bsdtar, unar or unrar) or a DjVu book (djvu-rs, its text kept) made once into a
  `.cbz` / PDF in the plugin's cache, → that copy's vault-relative path (`crates/kandinsky-core/src/convert.rs`; Manga and
  Books use them); (API 20) `convert.typstPdf(path, to, { source?, fence? })`: the vault's `.typ` at `path` — or
  `source` standing at that path, its pictures read beside it — compiled by the core's Typst into the PDF `to` (a vault
  path), → `to`; `fence: true` sizes the page to what it holds, as a ```typst fence is drawn (`typst_doc.rs`; Export
  uses it); (API 34) `convert.unzstd(path)`: a vault `x/y.tsv.zst` decompressed by the core's decoder (Rust, every
  frame, made afresh on each call) into `.kandinsky/cache/plugins/<id>/x/y.tsv` — the name without `.zst`, so the copy opens
  in that file's view — → that path; no `zstd` program needed, so it works on the phone too (Zstandard uses it);
  `url.quote`, `url.resolve`, `text.title` in script.
- **Programs** (API 17): `await kandinsky.exec(program, args, { stdin, cwd, timeout, locale })` → `{ status, stdout, stderr }`
  (`timedOut`, `truncated` when so). Only a program the manifest names, `[permissions] exec = ["pandoc"]`, found on
  the PATH (a path is refused), started with no shell, `cwd` inside the vault (default the vault), killed with its
  children after `timeout` seconds (default 60, at most 600) or when the helper is stopped (`kandinsky.helper.restart()`, the
  plugin switched off; then `stopped`), each output kept to 8 MB; `locale: "C"` makes it
  answer in English (LC_ALL, LANG), the only environment a script may set. Where the program is not
  installed (the phone) it throws, saying so: test for it and degrade. Only the helper's script reaches it, never a
  page.
- **What QuickJS lacks**: no `fetch`, `URL`, `TextEncoder`, `btoa`, no Node modules; `console` and timers come from the
  core. The node harness removes them too, so a helper leaning on Node fails its tests.
- **Limits**: 128 MB of memory per context, 5 s of CPU per turn (a call and the promise jobs it starts); past them
  the call fails and the next one starts the helper again.

Design and measurements: docs/design/DESIGN-js-helpers.md.

## Native Android side (`[android]`)

A plugin may also carry a native side for the Kandinsky and Kandinsky-for-Boox apps — where Java does better than the page: codecs, the e-ink refresh, the pen. Examples: `plugins/beta/manga/` and `plugins/beta/books/` (readers: their libraries are the page's, which hand a book over with `kandinsky.openNative`). The notepad (pen drawings on a Boox, saved as `.excalidraw`) began as one and is now the app's own screen, the same interface (`org.kandinsky.notepad`; docs/guides/NOTEPAD.md).

```toml
[android]
main = "org.kandinsky.plugins.manga.Manga"   # a class in the plugin's android/*.java implementing org.kandinsky.capture.NativePlugin
opens = ["*.cbz"]                        # vault files the app opens with it instead of the web pane
launcher = { label = "Manga", icon = "pages", home = "manga:library" } # optional: its own app in the phone's launcher
```

**Its own app in the launcher** (`launcher`): `label` under the icon, `icon` one of the app's icon names (`ic_<name>`,
drawn white on Kandinsky's tile as an adaptive icon), `home` the native place it opens. `build-apk.sh` turns each one, through
`scripts/dev/android-launchers.mjs` (tested by `android-launchers.test.mjs`), into an `<activity>` of the full apps'
manifest with its own `LAUNCHER` filter, label, icon and `taskAffinity` — so it shows as its own app in recents — named by
an empty generated `PluginLaunchers` subclass of `PluginActivity`, which reads the plugin and the place from the entry's
meta-data. It runs in the same process as Kandinsky, on the same core and the vault in use. Audiobookshelf
(`audiobookshelf:home`) and Manga (`manga:library`) have one.

(`place = "…"`, an entry of its own in the app, is still parsed but unused: the app's places are the page's libraries.)

- **`NativePlugin`** (`crates/kandinsky-android/android/java/org/kandinsky/capture/NativePlugin.java`): `String id()` (the folder's name) · `boolean opens(String path)` (may narrow `[android] opens` — the notepad claims `.excalidraw` only when `Host.einkScreen()`, so a phone keeps the web Excalidraw) · `View view(Host host, String path)` (`path` a vault path or an address of its own like `suwayomi:<id>/<name>`; never empty since `place()` went) · `boolean ready(JSONObject settings)` (default true: whether its places may be offered to other plugins, `Host.offers` — Audiobookshelf says no until its server is set). A screen with places inside it implements **`NativePlugin.Back`** — `boolean back()`, `false` when at its top and the app should take Back.
- **Compiled in, never loaded from a vault**: `crates/kandinsky-android/build-apk.sh` runs `crates/kandinsky-android/native-plugins.sh`, which finds every `plugins/<tier>/<id>/plugin.toml` with an `[android] main`, hands its `android/` folder to javac with the app, and generates `NativePlugins.java` (the list the app reads). A new native side needs a new APK; each vault still switches the plugin on and off.
- **`Host`** — what a native side may do, nothing more:
  - the app: `activity()`, `look()` (the app's palette and widgets)
  - files (vault paths, never outside the vault): `list`, `isDir`, `exists`, `modified`, `read` (a stream), `readText`, `local` (a `File`, for `ZipFile`), `write` (whole, atomically)
  - drawings: `drawingSaved(path, scene)` — the companion `.md` written by the core's `drawing_note`
  - settings: `settings()` — the same values the web side reads, never null
  - e-ink: `eink()`, static `einkScreen()`, `einkRefresh()`
  - pictures: `decode(bytes, maxW, maxH)`, `pickPicture(done)`, `hasCamera()`, `takePhoto(done)`, the `Picture` callback
  - the pen: `PENS`, `penInk`, `penDefaults`, `penOutput`, `penShape(xyt, openink)`; `quickInk(view)` → `QuickInk` (`area`, `up`, `repaint`, `stop`)
  - the network and the player, through the vault's core: `fetch(request)` (`kandinsky.fetch`'s request, its `{secret, prefix}` headers filled in by the core — a token never reaches Java), `media(url, headers)` (a playable `/media/<ticket>` address), `play(item)` (the app's one player, MediaService, reporting to the plugin's `[media] progress`), `player(cmd, arg)`, `watchPlayer(state)` (its state as it changes; returns the stop)
  - back to the app: `open(path)`, `openLink(link, from)`; and `toast(text)`
  - another plugin's place: `openPlugin(id, path)` (in place of this screen), `offers(place)` (a screen of the app opens it, its plugin is on and `ready`; off the UI thread) and `openOver(place)` (above this screen, Back returns here) — the Books reader's ▶ opens `audiobookshelf:play/<item>` this way (the book played at once, its player over the reader)
  - shared widgets of the shell: `TopBar`, `Tile`, `PlaceList` / `PlaceItem`, and `Json` (plain JSON for logic tested on the JVM)
- The web side and the native side are separate and both optional; the web Settings shows the plugin's settings for both.

## Links to web pages

A plain `<a href="https://…">` in a plugin's view behaves like any link of Kandinsky: a click opens it as a web tab (or as
`[web] open_links` says), Shift+click in the system's browser. Mark a link `data-outside` when its page belongs in the
system's browser every time (a video call's Join: the meeting app takes it from there); `openOutside(url)` of
`ui/src/lib/web-links.ts` does the same from code. Both ask the desktop's core (`POST /api/open-outside`, http, https and
mailto only), since the desktop window turns every `window.open` into a tab of Kandinsky.

## Styling

Draw with plain DOM and the app's CSS variables so the plugin follows the theme: `--bg`, `--bg-elev`, `--bg-hover`, `--text`, `--text-muted`, `--text-faint`, `--accent`, `--accent-soft`, `--border`, `--radius`, `--radius-sm`, `--font-mono`, `--ui-scale`, `--red`, `--yellow`, `--green`.

**Shared looks (classes, `ui/src/styles/base.css`)** — so a plugin's empty, loading and error states look like Kandinsky's own:

- `.kandinsky-notice` — a message in place of content: a calm box (muted text, `--bg-alt`). Add `.error` for a failure: a red edge, **never red text**. Put the way out inside it, in a `.actions` row of buttons (Sign in, Settings…, Try again) — an error without a next step is a dead end.
- `.kandinsky-empty` — one faint line: "Nothing unread.", "Reading the inbox…".
- `.kandinsky-btn` (`.primary` for the main action) — a small button in the app's style.
- The same classes under the names from before the rename (`.atlas-notice`, `.atlas-empty`, `.atlas-btn`) still look the same, for plugins built then.

Strip the transport's prefix from an error before showing it (`POST /api/…: 500 …: plugin x: method: RuntimeError: ` says nothing to the user). The email, clip and ssh examples each carry a 12-line `notice(text, { error, actions })` helper that does both.

A **side tool** (`kandinsky.shell.sideTool`) gets the same heading (its title, in the side panel's small caps) and margins as the built-in tools; draw only the content.

### Compiled helpers and release archives

A plugin whose helper is a Rust crate keeps it in `engine/` (its `Cargo.toml`); `scripts/dev/plugin-pack.mjs` builds
every such engine and packs every plugin, so no plugin carries a build script of its own (its `engine/build.sh` is one
line calling it):

- `node scripts/dev/plugin-pack.mjs engines [--target <arch>-<os>] [--only id,…] [--keep-going]` builds the crate's
  binary (the one the `run` line names, when it has several) into `bin/<arch>-<os>/`. Targets: `x86_64-linux` and
  `aarch64-linux` (static, musl; a crate with C++ inside says `[package.metadata.kandinsky] libc = "gnu"` and is built on
  an old glibc instead: CI's Ubuntu 22.04; a desktop build links against that desktop's glibc, which the server image,
  Ubuntu 26.04, matches up to 2.43), `x86_64-macos`, `aarch64-macos`, `x86_64-windows`. Default: this machine.
- `node scripts/dev/plugin-pack.mjs pack [--out dir] [--bins dir]` makes one `kandinsky-plugin-<id>.tar.gz` per plugin of
  `plugins/stable` and `plugins/beta`: its tracked files without its sources (`engine/`, `ui/`), plus every platform's
  `bin/` that was built, in one archive for every desktop. Beside them, `plugins.json` lists each one's id, title,
  description, icon, version, tier, platforms (`"any"` for a plugin with no engine), size and sha256 — what the Plugin
  store in Settings shows on each card (an older index without description, icon or size still reads).

CI builds the engines on Linux (x86_64 and arm64), macOS (both) and Windows, packs them, and keeps the archives as the
run's artifact `plugins`; a release attaches them (`.github/workflows/packages.yml`). Kandinsky installs an archive from a
file or from its web address; `kandinsky-plugin-<id>.tar.gz` installs as `<id>`, and an address such as
`https://github.com/<owner>/kandinsky/releases/latest/download/kandinsky-plugin-<id>.tar.gz` is kept, so `kandinsky plugin
update <id>` fetches the newest release. Public release files need no sign-in or token. On macOS the download's
quarantine mark is taken off the unpacked files (the plugin is installed switched off, as any).

## From a terminal

`kandinsky plugin list` · `kandinsky plugin install <from> [--id name] [--off]` (`<from>`: a folder, a git address, a `.zip` /
`.tar.gz` file or its web address) · `kandinsky plugin update <id>` · `kandinsky plugin remove <id>` · `kandinsky cmd plugin.<plugin id>.<command id>` runs one of its commands.

## What is promised to stay

Every name on this page, with these shapes; the helper protocol; the manifest keys. `kandinsky.editor.extension` and `codemirror` follow the editor library, not Kandinsky. Not promised: the app's CSS classes, the DOM around a block.
