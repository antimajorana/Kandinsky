// Built-in UI actions: one table drives the palette, the global keymap and the key hints.
import { builtinOn, type BuiltinId } from "./builtin-plugins";
import { openCaptures, openQuickCapture } from "./quick-capture.svelte";
import { errText } from "./text";
import { renameFile } from "./rename-file";
import { shownName } from "./paths";
import { api } from "./api";
import { toggleProperties } from "./properties-panel.svelte";
import { open, focusOrOpen, focusPanel, nextTerminalN, closeActive, resetLayout, openPath, toggleTerminalPanel, toggleSidePanel, focusTerminalPanel, navigate, historyList } from "./dock";
import { drawingExports, editors, lastEditorId, noteFormat, searchRequest, terminals, type TerminalHandle } from "./registry";
import { getDock } from "./dock-instance";
import { openLibraries } from "./libraries.svelte";
import { agentsOn, fillSelection } from "./agents";
import { context, currentSelection } from "./context.svelte";
import { extOf, openersFor, setDefaultOpener } from "./openers";
import { openPalette, pick } from "./palette.svelte";
import { app, toast } from "./state.svelte";
import { placeSidePanel, sideInBar } from "./side-panel.svelte";
import { toggleTheme, toggleVim, setTerminalPosition, setPropertiesView, settings } from "./settings.svelte";
import { zoom } from "./settings-schema";
import { toggleFullscreen } from "./fullscreen.svelte";
import { zoomPane } from "./pane-zoom";
import { reloadInterface } from "./ui-reload";
import { tabActions } from "./tabs.svelte";
import { vaultActions } from "./vaults";
import { sidebarActions } from "./sidebar.svelte";
import { notesActions } from "./notes-system";
import { paperActions } from "./papers";
import { applyWorkspacePreset, askManageWorkspaces, askSaveWorkspace } from "./workspaces";
import type { IconName, PaneSpec } from "./panes";
import { openSettingsAt } from "./settings-nav.svelte";
import { setHomeSpec } from "./apps.svelte";

export interface Action {
  id: string;
  title: string;
  keys?: string;
  /** More chords for the same command (not rebindable; `keys` is the one shown and overridden). */
  alsoKeys?: string[];
  /** "note": the chord counts only while the keyboard is in a note, and there it wins over a
   *  command bound to the same chord everywhere (Ctrl+B: bold in a note, the side panel elsewhere). */
  where?: "note";
  /** A focused terminal keeps every key without Super (F-keys aside) for its shell; `true` lets this
   *  command's keys reach it from a terminal too (switching tabs, the terminal toggle). */
  fromTerminal?: boolean;
  /** A built-in plugin's command (builtin-plugins.ts): it exists only while that plugin is on. */
  plugin?: BuiltinId;
  /** Developer-only command: hidden from palette, shortcuts, and menus when developer_mode is false. */
  developerOnly?: boolean;
  /** CSS selector of panes that keep this chord for themselves (the PDF zooms its page, not the app). */
  yieldTo?: string;
  /** As a toolbar button (lib/toolbar.ts): its icon, and a short name when the title is a sentence. */
  icon?: IconName | (() => IconName);
  label?: string;
  run(): void | Promise<void>;
}

export function openDaybook(): void {
  open({ kind: "research" });
}

/** The home document (`home` in config; a note of live blocks), or the classic Today pane when off.
 *  Resolved once per setting: the first screen must not wait on a request twice, and a home chosen in Settings is the
 *  one opened next. */
let home: { setting: string | undefined; doc: Promise<{ path: string | null; title: string | null }> } | null = null;
export const homeDoc = () => {
  const setting = settings.config?.home;
  if (home && home.setting === undefined) home.setting = setting; // asked before the settings came: that answer is theirs
  if (!home || home.setting !== setting) home = { setting, doc: api.home().then((h) => ({ path: h.path ?? null, title: h.title ?? null }), () => ({ path: null, title: null })) };
  return home.doc;
};
export async function openHome(still: () => boolean = () => true): Promise<void> {
  const { path, title } = await homeDoc();
  if (!still()) return; // something else was asked for while the home document was looked up
  const spec: PaneSpec = !path ? { kind: "today" } : path.endsWith(".page") ? { kind: "page", path, title: title ?? undefined } : { kind: "editor", path };
  setHomeSpec(spec); // Home is an app, not a tab (lib/apps.svelte.ts)
  open(spec);
  if (path) void import("./deadlines").then((m) => m.offerOnHome(path)); // what is due lives on Home: offered once when it lacks the box
}

/** An address opens as it is (`example.org` gets https://), anything else is searched for, in a tab (web-links.ts). */
function browse(): void {
  pick({
    placeholder: "An address, or words to search the web for…", tag: "Web", icon: "globe", items: [],
    typed: (t) => (webAddress(t) ? `Open ${t}` : `Search the web for “${t}”`),
    onpick: (t) => {
      const text = t?.trim();
      if (!text) return;
      void import("./web-links").then((m) => m.openWeb(webAddress(text) ?? `https://duckduckgo.com/?q=${encodeURIComponent(text)}`));
    },
  });
}

/** `text` as a web address when it looks like one: a scheme, or a dotted host with no spaces (`wikipedia.org/wiki/X`). */
export function webAddress(text: string): string | null {
  const t = text.trim();
  if (/^https?:\/\//i.test(t)) return t;
  return !/\s/.test(t) && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(t) ? `https://${t}` : null;
}


/** The active drawing as an SVG beside it — on demand, never on every save. */
async function exportDrawing(): Promise<void> {
  const run = drawingExports.get(getDock()?.activePanel?.id ?? "");
  if (!run) return void toast("No drawing here", "Open a drawing first: this writes its SVG beside it.");
  try { toast("Drawing exported", await run(), "success"); } catch (e) { toast("Not exported", errText(e), "error"); }
}

/** The active drawing's note beside it: its tags, project and topics are the Library's Drawings filters. */
function drawingProperties(): void {
  const spec = getDock()?.activePanel?.params as PaneSpec | undefined;
  if (spec?.kind !== "excalidraw") return void toast("No drawing here", "Open a drawing first: its properties are its note's.");
  openPath(spec.path.replace(/\.excalidraw$/i, ".md"), undefined, { beside: true });
}

/** The project's symbols, from the current code file's language server. */
function goToSymbol(): void {
  const id = lastEditorId();
  if (!id || !editors.get(id)?.symbols()) toast("No symbols here", "Symbols come from a language server: open a code file.");
}

/** Git blame beside the current file's lines, or away again. */
async function toggleBlame(): Promise<void> {
  const id = lastEditorId();
  if (!id || !editors.get(id)) return void toast("No file here", "Open a file to see who changed each line.");
  await editors.get(id)!.toggleBlame();
}

export function showProblems(): void {
  const id = lastEditorId();
  if (!id || !editors.get(id)?.showProblems()) toast("No problems list here", "Problems come from a language server: open a code file.");
}

export const shellTerminal = () => focusOrOpen("terminal", () => ({ kind: "terminal", preset: "shell", n: nextTerminalN() }), (id) => id.startsWith("terminal:shell:"));
export const claudeTerminal = () => focusOrOpen("terminal", () => ({ kind: "terminal", preset: "claude", n: nextTerminalN() }), (id) => id.startsWith("terminal:claude:"));

/** Runs a command in the shell terminal (opened when there is none; shown, not focused away from on purpose):
 *  typed and entered there, so the user sees it, its output, and can press ↑ to run it again. */
export async function runInTerminal(command: string): Promise<boolean> {
  shellTerminal();
  return typeInto(() => [...terminals.values()].find((x) => x.preset === "shell" && x.ready()), command);
}

/** Opens a terminal tab (named `title`) running the command itself — no interactive shell, so no
 *  rc files or login banner — that closes when the command ends; e.g. an ssh connection. */
export async function runInNewTerminal(command: string, title?: string): Promise<boolean> {
  const n = nextTerminalN();
  open({ kind: "terminal", preset: "shell", n, title, command });
  for (let i = 0; i < 80; i++) {
    const t = terminals.get(`terminal:shell:${n}`);
    if (t) { t.focus(); return true; }
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/** Waits (up to 8 s) for the terminal `find` returns, then types and enters the command. */
async function typeInto(find: () => { run(c: string): void } | undefined, command: string): Promise<boolean> {
  for (let i = 0; i < 80; i++) {
    const t = find();
    if (t) { t.run(command); return true; }
    await new Promise((r) => setTimeout(r, 100));
  }
  toast("The terminal is not ready", `Run it yourself: ${command}`, "info", 8000);
  return false;
}

/** The selection (or the open file) typed into an AI agent's terminal, in that agent's own words (its plugin's
 *  `send_selection`, e.g. Claude Code's `@path#L10-20 `): the agent tab used last, else the first agent's (opened). */
export async function sendToAgent(): Promise<void> {
  const id = lastEditorId();
  const sel = currentSelection();
  const path = sel?.text ? sel.path : id ? editors.get(id)?.path : undefined;
  if (!path) { toast("Nothing to send", "Open a file, select some lines, then send them to the agent."); return; }
  const lines = sel?.text && sel.path === path ? { from: sel.from_line, to: sel.to_line } : undefined;
  const declared = agentsOn().filter((a) => a.send_selection);
  // an agent tab's agent: the one it names, else (a tab of the "claude" preset saved without one) what the core starts
  // for it — the `claude` agent, else the first declared (pty.rs)
  const agentOf = (t: TerminalHandle) => t.agent ? declared.find((a) => a.ref === t.agent)
    : t.preset === "claude" ? declared.find((a) => a.id === "claude") ?? declared[0] : undefined;
  const sends = (t: TerminalHandle) => !!agentOf(t);
  const live = () => [...terminals].filter(([, t]) => sends(t) && t.ready()).sort(([, a], [, b]) => b.usedAt - a.usedAt)[0];
  const first = declared[0];
  if (!live()) {
    if (!first) { toast("No AI agent here", "Enable Developer mode and an AI agent plugin in Settings → Plugins", "info"); return; }
    open({ kind: "terminal", preset: "claude", agent: first.ref, n: nextTerminalN() });
  }
  for (let i = 0; i < 80; i++) {
    const [panel, t] = live() ?? [];
    if (panel && t) {
      const text = fillSelection(agentOf(t)?.send_selection ?? "", path, lines);
      focusPanel(panel); // a hidden terminal panel (Ctrl+J) comes back
      t.paste(text); t.focus(); return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  toast("The agent is not ready yet", `Type it yourself: ${fillSelection(first.send_selection ?? "", path, lines)}`, "info", 8000);
}

/** Open with…: every view that can show the file, plus "always open .ext with…" (docs/guides/MALLEABLE.md R2). */
export function openWith(path?: string): void {
  const file = path ?? context.active?.path;
  if (!file) { toast("Open with…", "Open or select a file first."); return; }
  const ext = extOf(file);
  const views = openersFor(file);
  const custom = !!settings.config?.files.open_with?.[ext];
  pick({
    placeholder: `Open ${shownName(file)} with…`, tag: "Open with", icon: "file",
    items: [
      ...views.map((o) => ({ value: `once:${o.id}`, title: o.title, detail: o.isDefault ? "default" : "", icon: o.icon, section: "Open with" })),
      ...views.filter((o) => !o.isDefault).map((o) => ({ value: `always:${o.id}`, title: `Always open .${ext} with ${o.title}`, icon: o.icon, section: "Default" })),
      ...(custom ? [{ value: "always:", title: `Open .${ext} with Kandinsky's usual view again`, icon: "refresh" as const, section: "Default" }] : []),
    ],
    onpick: async (v) => {
      const [how, id] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)];
      if (how === "always") {
        try { await setDefaultOpener(file, id || null); } catch (e) { toast("Not saved", errText(e), "error"); return; }
        openPath(file);
      } else {
        const o = views.find((x) => x.id === id);
        if (o) open(o.spec(file));
      }
    },
  });
}

export async function runServerCommand(id: string, title: string): Promise<void> {
  try {
    const r = await api.cmd(id);
    if (r.ok) {
      const body = r.result === undefined || r.result === null ? undefined : typeof r.result === "string" ? r.result : JSON.stringify(r.result, null, 1);
      toast(title, body?.slice(0, 400), "success");
    } else toast(`${title} failed`, r.error, "error");
  } catch (err) {
    toast(`${title} failed`, errText(err), "error");
  }
}

/** This vault in the desktop's browser: a locked core gives a link that works once (DESIGN-local-lock.md), an open one its address. */
async function openInBrowser(): Promise<void> {
  const url = await api.localLink().then((l) => l.url, () => location.href.split("#")[0]);
  window.open(url, "_blank", "noopener");
}

const PAGE_ZOOM = ".pdf-pane"; // panes with a zoom of their own

// Every `run` calls its function when run, never holds it (`run: () => f()`, not `run: f`): this table is built while
// modules load, and in an import cycle (dock.ts ↔ tabs ↔ libraries) an imported function may not exist yet.
export const actions: Action[] = [
  { id: "ui.palette", title: "Command palette", keys: "Super+E", alsoKeys: ["F1"], run: () => openPalette("all") },
  { id: "ui.open-in-browser", title: "Open Kandinsky in the browser", run: () => openInBrowser() },
  // e-ink (Settings → Appearance: ui.eink_refresh): the ghosts of earlier screens cleared by one full refresh
  { id: "ui.eink-refresh", title: "E-ink: clear the screen", run: () => void import("./eink").then((m) => m.einkRefresh(true)) },
  // the store before the note's pdf-marks block: each older drawing's marks moved over, after a yes (lib/pdf-migrate.ts)
  { id: "pdf.migrate-marks", title: "PDF: move older marks (drawings) into their notes", run: () => void import("./pdf-migrate").then((m) => m.migratePdfMarks()) },
  { id: "pdf.export-marks", title: "PDF: export a copy with its marks inside", run: () => {
    const p = context.active?.path;
    if (!p?.toLowerCase().endsWith(".pdf")) { toast("Export with marks", "Open the PDF to export first."); return; }
    void import("./pdf-export").then((m) => m.exportWithMarks(p));
  } },
  { id: "pdf.export-marks-flat", title: "PDF: export a copy with its marks drawn into the pages (for printing)", run: () => {
    const p = context.active?.path;
    if (!p?.toLowerCase().endsWith(".pdf")) { toast("Export with marks", "Open the PDF to export first."); return; }
    void import("./pdf-export").then((m) => m.exportWithMarks(p, "flat"));
  } },
  // Obsidian's keys, in notes only (lib/editor/md-format.ts sets noteFormat when the editor loads)
  { id: "note.bold", title: "Note: bold", keys: "Ctrl+B", where: "note", run: () => noteFormat.run?.("bold") },
  { id: "note.italic", title: "Note: italic", keys: "Ctrl+I", where: "note", run: () => noteFormat.run?.("italic") },
  { id: "note.highlight", title: "Note: highlight selection (==mark==)", keys: "Ctrl+Shift+H", where: "note", run: () => noteFormat.run?.("highlight") },
  { id: "note.rtl", title: "Note: toggle RTL / LTR text direction", keys: "Ctrl+Shift+X", where: "note", run: () => noteFormat.run?.("rtl") },
  { id: "note.toggle", title: "Note: insert collapsible toggle block", where: "note", run: () => noteFormat.run?.("toggle") },
  { id: "note.columns", title: "Note: insert multi-column block", where: "note", run: () => noteFormat.run?.("columns") },
  { id: "note.toc", title: "Note: insert Table of Contents ([[_TOC_]])", where: "note", run: () => noteFormat.run?.("toc") },
  { id: "note.voice", title: "Note: record voice memo (/voice)", icon: "headphones", run: () => { window.dispatchEvent(new CustomEvent("kandinsky:voice-record")); } },
  { id: "note.link", title: "Note: link", keys: "Ctrl+K", where: "note", run: () => noteFormat.run?.("link") },
  { id: "note.task", title: "Note: to-do on this line (again: done, again: open)", keys: "Ctrl+L", where: "note", run: () => noteFormat.run?.("task") },
  // Obsidian Tasks' dialog: the caret's line (a to-do, or text that becomes one) with its fields in a form
  { id: "file.rename", title: "File: rename this file…", run: () => { const p = context.active?.path; if (p) renameFile(p); else toast("Rename", "Open the file to rename first."); } },
  { id: "note.task-edit", title: "Note: create or edit task…", where: "note", run: () => noteFormat.run?.("taskDialog") },
  { id: "note.insert-template", title: "Note: insert a template…", where: "note", run: () => noteFormat.run?.("insertTemplate") },
  // notes while watching (lib/watch-notes.ts): what plays, into the note being written
  { id: "player.time", title: "Player: insert the time as a link", keys: "Super+Alt+T", run: () => void import("./watch-notes").then((m) => m.insertTime()) },
  { id: "player.quote", title: "Player: quote the subtitle shown", keys: "Super+Alt+S", run: () => void import("./watch-notes").then((m) => m.quoteSubtitle()) },
  { id: "player.frame", title: "Player: grab the frame into the note", keys: "Super+Alt+F", run: () => void import("./watch-notes").then((m) => m.grabFrame()) },
  { id: "note.cycle", title: "Note: cycle this line — text, list item, to-do, text", keys: "Ctrl+Q", where: "note", run: () => noteFormat.run?.("cycle") },
  { id: "note.sourceToggle", title: "Note: toggle Source / Live preview mode", keys: "Ctrl+E", run: () => { window.dispatchEvent(new CustomEvent("kandinsky-toggle-source")); } },
  { id: "ui.quickSwitcher", title: "Quick switcher: search notes & commands", alsoKeys: ["Ctrl+O", "Ctrl+K"], run: () => openPalette("all") },
  { id: "ui.quickOpen", title: "Open file…", keys: "Super+P", alsoKeys: ["Ctrl+P"], run: () => openPalette("files") },
  // no default keys: Alt+←/→ move by word in the editor; the mouse's side buttons and a swipe do this (nav-input.ts)
  { id: "ui.back", title: "Go back (in the pane, else the previous pane)", keys: "Super+[", run: () => { navigate(-1); } },
  { id: "ui.history", title: "History: the tabs visited, to go back to one…", run: () => historyList() },
  { id: "ui.forward", title: "Go forward", keys: "Super+]", run: () => { navigate(1); } },
  { id: "ui.today", title: "Home (your home document)", icon: "home", label: "Home", keys: "Super+H", run: () => void openHome() },
  { id: "ui.capture", title: "Capture (a popup over the current pane)", icon: "inbox", label: "Quick capture", keys: "Super+C", alsoKeys: ["Ctrl+Alt+N"], run: () => openQuickCapture() },
  // the bar as a capture box, wherever one is: the same completions (task fields, [[notes, #tags, @days)
  { id: "ui.capture-bar", title: "Capture in the bar", run: () => openPalette("capture") },
  // every capture by day, to triage (components/views/Captures.svelte): the `captures` block alone in a tab
  { id: "ui.captures", title: "Inbox for captures and loose notes", label: "Inbox", icon: "inbox", run: () => openCaptures() },
  // what must be done by a day — dated tasks, notes with due:, deadline calendars (lib/deadlines.ts): its page, and its box on Home
  { id: "ui.deadlines", title: "Deadlines: what is due, overdue first", icon: "flag", label: "Deadlines", run: () => void import("./deadlines").then((m) => m.openDeadlines()) },
  { id: "ui.home.addDeadlines", title: "Home: add the deadlines box", icon: "flag", run: () => void import("./deadlines").then((m) => m.addDeadlinesToHome()) },
  // every Syncthing conflict copy left to settle (components/views/SyncConflicts.svelte), with the note banner's ways out
  { id: "ui.syncConflicts", title: "Sync conflicts: the copies Syncthing left to settle", icon: "refresh", run: () => void import("./sync-copies").then((m) => m.openSyncConflicts()) },
  // the notes that wait for a decision (unsorted, untagged, orphaned, stale): a Base of the vault (lib/note-triage.ts)
  { id: "ui.note-triage", title: "Notes: triage (unsorted, untagged, orphaned, stale)", icon: "table", run: () => void import("./note-triage").then((m) => m.openNoteTriage()) },
  // New…: every kind of new thing, each placed by its kind; the phone app's + opens it
  { id: "ui.new", title: "New… (a note, from a template, a drawing, or what a plugin adds)", icon: "plus", label: "New…", run: () => void import("./new-thing").then((m) => m.newThing()) },
  { id: "ui.browse", title: "Browse the web… (an address, or words to search)", icon: "globe", label: "Browse", keys: "Super+Shift+B", run: () => browse() },
  { id: "ui.drawing", title: "New drawing (Excalidraw)", keys: "Super+Shift+D", run: () => import("./draw-new").then((m) => m.newExcalidraw()) },
  { id: "ui.canvas", title: "New canvas whiteboard (.canvas)", icon: "grid", keys: "Super+Shift+C", run: () => import("./canvas-new").then((m) => m.newCanvas()) },
  { id: "draw.exportSvg", title: "Drawing: export as SVG (beside it)", run: () => void exportDrawing() },
  { id: "draw.properties", title: "Drawing: its properties (tags, project, topics — its note, beside it)", run: () => drawingProperties() },
  { id: "ui.terminal", title: "Focus terminal (again: hide)", keys: "Ctrl+`", fromTerminal: true, developerOnly: true, run: () => focusTerminalPanel() },
  // Super+F fullscreen; F11 distraction-free Zen mode across notes, pages, canvas & drawings
  { id: "ui.zen", title: "Focus mode for reading and writing (Zen)", icon: "maximize", keys: "F11", run: () => { window.dispatchEvent(new CustomEvent("kandinsky:toggle-zen")); } },
  { id: "ui.fullscreen", title: "Fullscreen: this tab (terminal or editor) over the whole window; again: back", keys: "Super+F", run: () => { void toggleFullscreen(); } },
  { id: "ui.terminal.new", title: "New shell terminal", developerOnly: true, run: () => { open({ kind: "terminal", preset: "shell", n: nextTerminalN() }); } },
  // the id stays (keys the user rebound); the agent is the one used last (lib/agents.ts)
  { id: "ui.sendToClaude", title: "Send selection to a configured agent", keys: "Ctrl+Alt+Enter", developerOnly: true, run: () => sendToAgent() },
  // the ids stay (keys the user rebound): the agent is a plugin's (pty.rs: the `claude` agent, else the first declared)
  { id: "ui.claude", title: "Open a configured agent terminal", icon: "claude", label: "Agent", keys: "Super+K", developerOnly: true, run: () => claudeTerminal() },
  { id: "ui.claude.new", title: "New AI agent session (another one beside the first)", developerOnly: true, run: () => { open({ kind: "terminal", preset: "claude", n: nextTerminalN() }); } },
  { id: "ui.files", title: "Show files", icon: "files", label: "Files", keys: "Super+Shift+F", run: () => { open({ kind: "files" }); } },
  // the big explorer (a tab, like Dolphin): the vault, SSH hosts, copyparty servers in one list
  { id: "ui.explorer", title: "Files: the explorer (vault, SSH hosts, servers)", icon: "folder-open", label: "Explorer", run: () => { open({ kind: "explorer", source: "vault", place: "" }); } },
  { id: "ui.properties", title: "Properties: show / hide the panel beside notes", icon: "table", run: () => toggleProperties() },
  { id: "ui.search", title: "Search in workspace", icon: "search", label: "Search", keys: "Ctrl+Shift+F", run: () => { open({ kind: "search" }); } },
  { id: "ui.replace", title: "Replace in files", keys: "Ctrl+Shift+H", run: () => { searchRequest.replace = true; open({ kind: "search" }); window.dispatchEvent(new Event("kandinsky-search-replace")); } },
  // Super+Q is Kandinsky's key (also from a terminal, which keeps Ctrl+W for the shell); Ctrl+W stays
  { id: "ui.close", title: "Close tab", keys: "Super+Q", alsoKeys: ["Ctrl+W"], run: () => closeActive() },
  { id: "ui.reload", title: "Reload the interface", run: () => { void reloadInterface(); } },
  { id: "ui.vim", title: "Toggle vim mode", developerOnly: true, run: () => { toggleVim(); toast(`Vim mode ${app.vimEnabled ? "off" : "on"}`); } },
  { id: "ui.theme", title: "Toggle light / dark theme", icon: () => (app.theme === "dark" ? "sun" : "moon"), label: "Toggle theme", run: () => toggleTheme() },
  { id: "ui.plugins", title: "Plugins: browse & manage plugins", label: "Plugins", icon: "plugin", run: () => { openSettingsAt("plugins"); } },
  { id: "ui.settings", title: "Settings", icon: "settings", keys: "Super+,", run: () => { open({ kind: "settings" }); } },
  // the keys zoom the tab they are in (lib/pane-zoom.ts); everything at once is its own trio
  { id: "ui.zoomIn", title: "Zoom in: this tab's text larger", keys: "Ctrl+Plus", alsoKeys: ["Ctrl+="], yieldTo: PAGE_ZOOM, run: () => zoomPane(1) },
  { id: "ui.zoomOut", title: "Zoom out: this tab's text smaller", keys: "Ctrl+Minus", yieldTo: PAGE_ZOOM, run: () => zoomPane(-1) },
  { id: "ui.zoomReset", title: "Zoom: this tab back to the normal size", keys: "Ctrl+0", yieldTo: PAGE_ZOOM, run: () => zoomPane(0) },
  { id: "ui.zoomAllIn", title: "Zoom everything in (all text sizes, a setting)", keys: "Ctrl+Alt+Plus", alsoKeys: ["Ctrl+Alt+="], run: () => zoom(1) },
  { id: "ui.zoomAllOut", title: "Zoom everything out (all text sizes, a setting)", keys: "Ctrl+Alt+Minus", run: () => zoom(-1) },
  { id: "ui.zoomAllReset", title: "Zoom everything: back to the default text sizes", keys: "Ctrl+Alt+0", run: () => zoom(0) },
  { id: "ui.outline", title: "Outline of the current note", icon: "outline", label: "Outline", keys: "Super+O", run: () => { open({ kind: "outline" }); } },
  // the Libraries page is a plugin's pane (the Catalog's: libraries.svelte.ts); without one on, a notice says so
  { id: "ui.libraries", title: "Libraries (drawings, references, films, comics…)", icon: "library", label: "Libraries", run: () => openLibraries() },
  // one Library page: References is its first library
  // the Library page is the Catalog's: its tile and key stay when References (the built-in "library") is off — a
  // vault of books and films only, no papers — and open the page at its first library then
  { id: "ui.library", title: "Library: references", icon: "library", label: "Library", keys: "Super+Shift+L", run: () => openLibraries(builtinOn("library") ? "references" : undefined) },
  { id: "ui.git", title: "Git: changes and history", icon: "git", label: "Git", keys: "Super+G", developerOnly: true, run: () => { open({ kind: "git" }); } },
  { id: "ui.git.blame", title: "Git: who changed each line (blame)", icon: "git", developerOnly: true, run: () => void toggleBlame() },
  { id: "note.history", title: "Page: Version history, diff & restore…", icon: "clock", run: () => {
    const p = context.active?.path;
    if (!p) { toast("Version history", "Open a note or page first to view its history."); return; }
    void import("./page-history.svelte").then((m) => m.openPageHistory(p));
  } },
  { id: "ui.import", title: "Import Notes… (Notion export, Obsidian vault, NoteCraft notebook, OneNote)", icon: "move-in", label: "Import", run: () => void import("./import-modal.svelte").then((m) => m.openImportModal()) },
  { id: "ui.properties.audit", title: "Properties: audit frontmatter schema & broken links…", icon: "check", label: "Audit properties", run: () => { open({ kind: "block", src: "type: properties-audit\n", doc: "", title: "Properties audit" }); } },
  { id: "ui.papers.zotero", title: "References: import from Zotero…", icon: "library", run: () => void import("./paper-modals.svelte").then((m) => m.openZoteroImportModal()) },
  { id: "ui.papers.add", title: "References: add, search INSPIRE / Crossref / arXiv, or paste BibTeX…", icon: "plus", run: () => void import("./paper-modals.svelte").then((m) => m.openPaperWorkflowModal("add")) },
  { id: "ui.papers.inbox", title: "References: triage PDF drop inbox…", icon: "folder-open", run: () => void import("./paper-modals.svelte").then((m) => m.openPaperWorkflowModal("inbox")) },
  { id: "ui.papers.duplicates", title: "References: find & merge duplicate papers…", icon: "library", run: () => void import("./paper-modals.svelte").then((m) => m.openPaperWorkflowModal("duplicates")) },
  { id: "ui.papers.scan", title: "References: scan external folders…", icon: "folder-open", run: () => void import("./paper-modals.svelte").then((m) => m.openPaperWorkflowModal("scan")) },
  { id: "ui.sidePanel", title: "Show / hide the side panel (files, search, outline, git)", icon: "folder-tree", label: "Side panel (show / hide)", keys: "Super+B", run: () => toggleSidePanel() },
  { id: "ui.sidePanel.move", title: "Move side panel (beside the editors ↔ in the left bar)", run: () => placeSidePanel(sideInBar() ? "dock" : "sidebar") },
  { id: "ui.customizeSidebar", title: "Customize sidebar and phone shortcuts", icon: "sliders", run: () => void import("./navigation.svelte").then(({ navigation }) => { navigation.customizing = true; }) },
  { id: "ui.research", title: "Open Journal (Daybook)", icon: "edit", label: "Journal", run: openDaybook },
  { id: "ui.daybook", title: "Open Daybook and notebook shelf", icon: "edit", label: "Journal", run: openDaybook },
  { id: "ui.research.vault", title: "Vault health and link repair", icon: "search", run: () => { open({kind: "research", tool: "vault"}); } },
  { id: "ui.recovery", title: (globalThis as { __kandinskyDesktop?: boolean }).__kandinskyDesktop ? "Recovery Center and backups…" : "Recovery Center…", icon: "clock", run: () => void import("./recovery-center").then(m => m.showRecovery()) },
  { id: "ui.notifications", title: "Notifications and alerts", icon: "bell", run: () => void import("./notifications-inbox.svelte").then(m => m.openNotificationsModal()) },
  { id: "ui.reminders", title: "Reminders: add, snooze or reschedule", icon: "bell", run: () => void import("./notifications-inbox.svelte").then(m => m.openReminders()) },
  { id: "ui.research.workspaces", title: "Portable workspaces", icon: "grid", run: () => { open({kind: "research", tool: "workspaces"}); } },
  { id: "ui.research.manuscripts", title: "Manuscripts and draft revisions", icon: "file-text", label: "Manuscripts", plugin: "manuscripts", run: () => { open({kind: "research", tool: "manuscripts"}); } },
  { id: "ui.research.citations", title: "Explore citations and arXiv versions", icon: "graph", plugin: "manuscripts", run: () => { open({kind: "research", tool: "citations"}); } },
  { id: "ui.calendar", title: "Calendar: open monthly, weekly, agenda & Daily Note schedule", icon: "calendar", label: "Calendar", keys: "Alt+C", run: () => { open({ kind: "calendar" }); } },
  { id: "ui.panel", title: "Show / hide terminal panel", icon: "terminal", label: "Terminal (show / hide)", keys: "Super+J", developerOnly: true, run: () => toggleTerminalPanel() },
  { id: "ui.panel.move", title: "Move terminal panel (bottom ↔ right)", developerOnly: true, run: () => setTerminalPosition(settings.config?.terminal.position === "right" ? "bottom" : "right") },
  { id: "ui.properties.inline", title: "Properties: show them in the note (as Obsidian)", run: () => setPropertiesView("inline") },
  { id: "ui.web", title: "Open web page…", run: () => openPalette("url") },
  { id: "web.forgetSiteData", title: "Web tabs: forget sign-ins and site data", icon: "globe", run: () => void import("./web-links").then((m) => m.forgetWebData()) },
  { id: "ui.openWith", title: "Open with… (this file in another view)", keys: "Ctrl+Alt+O", run: () => openWith() },
  { id: "ui.focusFile", title: "Edit FOCUS.md", run: () => openPath(app.workspace?.config.focus ?? "FOCUS.md") },
  { id: "ui.workspace.preset.quad", title: "Workspace: Research Quad (PDF + Note + Notebook + Journal)", icon: "grid", label: "Research Quad", run: () => void applyWorkspacePreset("research-quad") },
  { id: "ui.workspace.preset.derivation", title: "Workspace: Derivation Studio (Note + Notebook + Terminal)", icon: "sigma", label: "Derivation Studio", run: () => void applyWorkspacePreset("derivation-studio") },
  { id: "ui.workspace.preset.focus", title: "Workspace: Focus Sheet (Distraction-free writing)", icon: "file-text", label: "Focus Sheet", run: () => void applyWorkspacePreset("focus-sheet") },
  { id: "ui.workspace.save", title: "Workspace: Save current layout…", icon: "panel-left", run: () => askSaveWorkspace() },
  { id: "ui.workspace.switch", title: "Workspace: Load / manage saved workspaces…", keys: "Ctrl+Alt+W", icon: "grid", run: () => askManageWorkspaces() },
  { id: "ui.resetLayout", title: "Reset layout", run: () => resetLayout() },
  { id: "ui.python.env", title: "Python: choose the environment (for the Python server and new terminals)", icon: "terminal", developerOnly: true, run: () => void import("./python-env").then((m) => m.choosePythonEnv()) },
  { id: "ui.elsewhere", title: "Open what another device shows", icon: "eye", run: () => void import("./where.svelte").then((m) => m.openElsewhere()) },
  { id: "ui.glance", title: "Glance: follow another device (what it shows, full screen)", icon: "eye", run: () => void import("./where.svelte").then((m) => m.followDevice()) },
  { id: "ui.symbols", title: "Go to a symbol in the project (functions, classes…)", icon: "file-code", developerOnly: true, run: () => goToSymbol() },
  { id: "ui.problems", title: "Problems: errors and warnings of the current file", keys: "Super+M", developerOnly: true, run: () => showProblems() },
  { id: "ui.graph", title: "Graph view: the notes and the links between them", icon: "graph", label: "Graph view", keys: "Super+Shift+G", plugin: "graph", run: () => { open({ kind: "graph" }); } },
  { id: "ui.bases", title: "Bases: open one of the vault's bases, or make a new one", icon: "table", label: "Bases", plugin: "bases", run: () => void import("./bases-pick").then((m) => m.pickBase()) },
  { id: "ui.commands", title: "Commands & keyboard shortcuts (all commands, new command)", icon: "command", label: "Commands & shortcuts", keys: "Super+Shift+K", run: () => { open({ kind: "commands" }); } },
  ...tabActions,
  ...vaultActions,
  ...sidebarActions,
  ...notesActions,
  ...paperActions,
];

/** Server built-ins that the UI fronts with a better interaction than a bare POST. */
export const serverBuiltinToUi: Record<string, string | null> = {
  capture: "ui.capture",
  open: "ui.quickOpen",
  today: "ui.today",
  "properties-audit": "ui.properties.audit",
};
