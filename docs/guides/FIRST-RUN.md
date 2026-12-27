# The first start

What someone who has never run Kandinsky sees, on a computer that is not the developer's: no settings, no vault list,
no secrets, no `KANDINSKY_*` variables. The end-to-end spec `ui/tests/first-run.spec.ts` starts a core exactly so (an empty
`HOME` with its own `XDG_*` folders) and checks the path below on every gate.

## The desktop app

1. **No vault asked for and none remembered** → the app opens the **Welcome vault**, a folder in Kandinsky's own data
   folder (`$XDG_DATA_HOME/kandinsky/Welcome`, `vault_to_open` in `crates/kandinsky-app/src/main.rs`). It is a start page,
   nothing of the user's is written there.
2. Its page (`WELCOME_PAGE`) shows the greeting, then the **`vaults` block**, *Start with a vault*:
   - **New vault…** — makes a folder (e.g. `~/Notes`) and opens it;
   - **Open a folder…** — any folder; an Obsidian vault opens as it is;
   - **Connect to a server…** — an `kandinsky serve --listen` elsewhere;
   - **Your vaults (n)…** — once the list has others.
   Then *What a vault is*: one paragraph on vaults and `.kandinsky/`, and the two keys worth knowing — **Ctrl+Alt+V**
   switches vaults, **F1** lists every command. (An earlier page told the newcomer to press Ctrl+K, which is not
   Kandinsky's key, and offered no button.)
3. The chosen vault is remembered and opened at the next start.
4. **The window fits the screen.** The default 1400×900 window overflowed a 1366×768 laptop or a 1280×800 tablet;
   `fit_to_screen` shrinks a window larger than its monitor's work area to 95 % of it and centres it. A screen with
   room keeps the size asked for.

The `vaults` block (`ui/src/components/views/VaultsBlock.svelte`) is an ordinary block: `{view: vaults}` in any
`.page` or a ```` ```view ```` in a note. It goes through `lib/vaults.ts`, the same code as the vault switcher, so a
core that keeps no vault list (a server's) says so instead of offering buttons that cannot work.

## `kandinsky serve`

- `kandinsky serve <folder>` serves that folder; a folder that is not a vault yet gets its `.kandinsky/` and a `Home.page`,
  and the CLI says so on stderr.
- `kandinsky serve` with no folder serves the vault around the current folder, or the current folder — **except a bare
  home folder** (no `.kandinsky/` in it): there it stops with *"no vault here: name the folder to serve, e.g.
  `kandinsky serve ~/Notes`"*. Before, a newcomer's first `kandinsky serve` in `~` indexed the whole home folder and wrote
  `Home.page` and `.kandinsky/` into it (`serve_root` in `crates/kandinsky/src/main.rs`).

## Defaults that assumed the developer

- **Vim keys are off by default** (`Config::vim`), as in Obsidian: a newcomer's keys type text. The status bar's
  `vim off` turns them on; `vim = true` in `.kandinsky/config.toml` keeps them. The end-to-end workspace sets it, since its
  editor specs drive vim.
- Hints in Settings no longer quote anyone (the Motion setting).
- The Today page no longer flashes *"Activity — Invalid date"* while it loads (`TodayParts.svelte`: no day yet counts
  as today, the day-before button waits for a day).

## What the first start checks (`first-run.spec.ts`)

- A new vault opens Daybook with **New notebook**. **Dashboard** opens Today with an empty Focus and
  *Nothing captured yet today*. Neither view should show `Invalid date`,
  `undefined` or `NaN` anywhere, no error toast, no page error, no HTTP 5xx.
- The served folder became a vault (its `Home.page`), and nothing was written in the home folder.
- `vim` is off.
- Settings opens (Super+,) and its Plugins page reads sensibly with no plugin installed.
- The `vaults` block offers *New vault…* and *Open a folder…*.
- `kandinsky serve` in a bare home folder refuses, names what to do, and writes nothing there.

## Required and optional

**Required to run:** the desktop app needs WebKitGTK 4.1 and GTK 3 (the packages pull them in); the core and
`kandinsky serve` need nothing beyond the binary. **Required to build:** see the README's *Build from source*.

**Optional** — a feature that needs one of these is off or says what is missing, the rest works:

| Tool | Used for |
| --- | --- |
| `git` | the Git panel, history of a note, commits in Activity |
| `tesseract` | text of scanned PDFs and pictures (OCR) |
| `latexmk` / a TeX distribution | compiling `.tex` files |
| `ssh` | the SSH plugin's remote folders and terminals |
| `podman` | running a run's container (Runs plugin) |
| a Claude CLI | the Claude agent plugin |
| `gio` / a freedesktop file manager (D-Bus) | *Show in file manager*, the trash of the desktop |
| KDE / KWin | only the capture shortcut's one-time setup and the developer's hidden-window screenshots |

First start also fetches the ad-block lists of the built-in browser (EasyList and EasyPrivacy) once; offline, the
browser works without them.

## Walked through with no tools at all

A core started with an empty `HOME`, no `$SHELL` and a `PATH` holding only `sh`, `bash`, `env`, `ls` and `cat`: the
Welcome vault, *New vault…* (`~/Notes`), the Today screen, Settings and a terminal all work, in both themes. What it
found, fixed:

- **Text search found nothing without ripgrep** (`rg` is installed by default on neither Fedora nor Ubuntu, and no
  package pulled it in): the core now links ripgrep's own crates (`grep-searcher`, `grep-regex`) and searches the
  walk's files in process — no `rg` program at all, for search and Replace alike. The files are the walk's (the
  config's ignores, hidden folders skipped); a `.gitignore` is no longer consulted, as nothing else in Kandinsky does.
- **A repository without the git program:** the Git panel's status is read in process by the pure-Rust `gix`
  (`git_read.rs`) — the changed, staged and new files are listed, and the panel says git is missing for commits, pull
  and push. Writing (stage, commit, discard, pull, push) always goes through the `git` program, so hooks, signing and
  SSH behave as in a terminal. With git installed, status, log and diff still use it: gix there would need ahead/behind
  and the upstream reimplemented, worth it only after timing the panel on a large vault.
- **The Git panel showed `git: No such file or directory (os error 2)`**: `GitStatus.repo` is now `repo` /
  `outside` / `no_git`, and the panel says that git is not installed and how to get it. A plugin install from a git
  URL says the same.
- **"Show in the system's file manager" did nothing, silently**, when no file manager answers on D-Bus and
  `xdg-open` is missing: it now says so.
- The terminal falls back to `/bin/sh` when `$SHELL` is unset.

## Not checked yet

- A build and a run in a container of another distribution (Ubuntu 24.04, Debian 12), to check the package lists of
  the README and of the deb/rpm/Flatpak/AppImage against what the binaries really load.
- GNOME and X11 sessions; a machine without GPU/WebGL (the terminal falls back to its text renderer).
