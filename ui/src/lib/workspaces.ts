// Layouts and personal workspaces (docs/guides/SHELL.md):
//   .kandinsky/cache/layout.json        current window layout, autosaved and restored on start
//   .kandinsky/workspaces/<name>.json   named multi-pane workspace arrangement + shell visibility
//   .kandinsky/workspaces.json          per-vault index of saved workspaces & active layout metadata
import { errText } from "./text";
import { loadShellPrefs } from "./shell-prefs";
import type { Action } from "./actions";
import { api, apiBase, ApiError, vaultScoped } from "./api";
import { reloadOnChange } from "./reload-on-change";
import { applyLayout, currentLayout, getDock, migrateLayout, onLayoutChange, openSide, sideIdOf } from "./dock";
import { zoneGroup } from "./dock-instance";
import { hidePanel, reveal } from "./dock-panels";
import { mount, unmount } from "svelte";
import { fullscreen } from "./fullscreen.svelte";
import { setCommands } from "./keymap.svelte";
import { confirmDialog } from "./confirm";
import { load, drop, KEYS } from "./prefs";
import { parkAll } from "./registry";
import { settings } from "./settings.svelte";
import { SIDE_KINDS, type SideId } from "./side-panel.svelte";
import { sideTools, toolId } from "./side-tools.svelte";
import type { PaneSpec } from "./panes";
import { app, toast } from "./state.svelte";
import { checkpoint } from "./layout-history";
import { portable } from "./portable-workspace";
import type { SidebarSection } from "./sidebar-layout";
import { setFoldedSections, setSidebarWidth, tabs, toggleSidebar } from "./tabs.svelte";
import { restoreFromTrash, trashForUndo, TRASH_DIR } from "./trash";
import { workspaceState } from "./workspace-state.svelte";
export { workspaceState };

const CURRENT = ".kandinsky/cache/layout.json";
const SESSION = vaultScoped("kandinsky.session");
const OWN = vaultScoped("kandinsky.layout.window");
const ownLayout = (): unknown | null => {
  try { const t = sessionStorage.getItem(OWN); return t ? JSON.parse(t) : null; } catch { return null; }
};
const DIR = ".kandinsky/workspaces";
const INDEX_FILE = ".kandinsky/workspaces.json";
const fileOf = (name: string) => `${DIR}/${name}.json`;

export interface WorkspaceShellState {
  sidebarCollapsed?: boolean;
  sidebarWidth?: number;
  foldedSections?: SidebarSection[];
  sidePanelVisible?: boolean;
  sidePanelKind?: SideId;
  terminalVisible?: boolean;
  preserveTerminalSplit?: boolean;
}

export interface SavedWorkspaceRecord {
  version: 2;
  name: string;
  updatedAt: string;
  dock: unknown;
  shell: WorkspaceShellState;
}

interface WorkspacesIndexFile {
  version: 1;
  active?: string;
  updatedAt: string;
  workspaces: Record<string, SavedWorkspaceRecord>;
}

function sameSession(): boolean {
  try { const s = sessionStorage.getItem(SESSION) === "1"; sessionStorage.setItem(SESSION, "1"); return s; } catch { return false; }
}

let protectLayout = false;
export async function restoreLayout(acrossSessions: boolean): Promise<boolean> {
  const reload = sameSession();
  const legacy = load<unknown>(KEYS.layout, null);
  const prefs = loadShellPrefs(acrossSessions);
  if (!acrossSessions && !reload) { await prefs; return false; }
  const own = reload && ownLayout();
  if (own) {
    await prefs;
    if (applyLayout(own)) return true;
  }
  try {
    // The reads are independent. Apply sidebar state and zoom before
    // restored panes can start saving their own preferences.
    const read = api.exists(CURRENT).then(found => found ? api.file(CURRENT) : null);
    const [file] = await Promise.all([read, prefs]);
    if (file) {
      const { text } = file;
      let saved: unknown;
      try { saved = JSON.parse(text); } catch { /* preserve malformed JSON below */ }
      if (saved && applyLayout(saved)) return true;
      if (saved !== null) {
        const path = `.kandinsky/cache/layout-damaged-${Date.now()}.json`;
        if (!(await api.createFile(path, text)).written) throw Error("Could not preserve the damaged layout.");
        toast("Could not open the saved layout", `Original kept at ${path}. Earlier layouts are in Recovery Center.`, "error", 12000);
      }
    }
  } catch (e) {
    await prefs;
    protectLayout = true;
    toast("Layout autosave paused for this window", errText(e), "error", 12000);
  }
  if (!legacy || !applyLayout(legacy)) return false;
  drop(KEYS.layout);
  return true;
}

export function autosaveLayout(): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  let last = "";
  let dirty = false;
  let pending: string | undefined, saving = false, warned = false;
  const put = async (text: string, keepalive: boolean) => {
    const result = await fetch(`${apiBase()}/api/file`, { method: "PUT", keepalive, headers: { "x-kandinsky": "1", "content-type": "application/json" }, body: JSON.stringify({ path: CURRENT, text }) });
    if (!result.ok) throw Error(`HTTP ${result.status}`);
  };
  const flush = async () => {
    if (saving) return;
    saving = true;
    try {
      while (pending) {
        const text = pending;
        pending = undefined;
        if (text === last) continue;
        try {
          await put(text, true).catch(() => put(text, false));
          last = text;
          if (settings.config?.ui.restore_layout !== false) {
            void checkpoint(layoutRecord(JSON.parse(text))).catch(e => {
              if (!warned) toast("Layout history unavailable", errText(e), "error");
              warned = true;
            });
          }
        } catch (e) {
          toast("Layout could not be saved", errText(e), "error", 12000, {
            label: "Retry", run: () => { dirty = true; write(); },
          });
        }
      }
    } finally { saving = false; }
  };
  const write = () => {
    clearTimeout(t);
    if (!dirty || fullscreen.on) return;
    dirty = false;
    const text = JSON.stringify(currentLayout());
    try { sessionStorage.setItem(OWN, text); } catch { /* file still has it */ }
    if (protectLayout) return;
    pending = text;
    void flush();
  };
  const off = onLayoutChange(() => { dirty = true; clearTimeout(t); t = setTimeout(write, 400); });
  const leave = () => write();
  window.addEventListener("pagehide", leave);
  return () => { off(); clearTimeout(t); window.removeEventListener("pagehide", leave); };
}

function layoutRecord(dock: unknown): SavedWorkspaceRecord {
  return {version: 2, name: "Snapshot", updatedAt: new Date().toISOString(), dock, shell: captureShellState()};
}

export async function restoreSnapshot(saved: SavedWorkspaceRecord): Promise<void> {
  const {record, paths} = portable(saved);
  for (let start = 0; start < paths.length; start += 10) {
    const batch = paths.slice(start, start + 10);
    const present = await Promise.all(batch.map(path => api.exists(path)));
    const missing = present.indexOf(false);
    if (missing >= 0) throw Error(`File missing from this layout — ${batch[missing]}`);
  }
  const checkSessions = () => {
    if (getDock()?.panels.some(panel => panel.params?.kind === "terminal"))
      throw Error("Close terminal sessions before restoring a layout so running jobs stay safe.");
  };
  checkSessions();
  await Promise.all(parkAll());
  await checkpoint(layoutRecord(currentLayout()));
  checkSessions();
  if (Object.values(app.dirty).some(Boolean)) throw Error("Save or recover open changes before switching layouts.");
  if (!applyLayout(record.dock)) throw Error("This layout could not be opened.");
  applyShellState(record.shell);
  workspaceState.active = "";
  toast("Layout restored");
}

export function captureShellState(): WorkspaceShellState {
  const dock = getDock(), bottom = zoneGroup("bottom"), sideGrp = zoneGroup("side");
  const rightTerm = settings.config?.terminal.position === "right";
  const preserveTerminalSplit = Boolean(
    dock && bottom?.api.isVisible && (rightTerm ? bottom.api.height < dock.height - 16 : bottom.api.width < dock.width - 16)
  );
  return {
    sidebarCollapsed: tabs.sidebar.collapsed,
    sidebarWidth: tabs.sidebar.width,
    foldedSections: [...tabs.sidebar.folded],
    sidePanelVisible: Boolean(sideGrp?.api.isVisible),
    sidePanelKind: sideIdOf(sideGrp?.activePanel?.params as PaneSpec | undefined) ?? undefined,
    terminalVisible: Boolean(bottom?.api.isVisible),
    ...(preserveTerminalSplit ? { preserveTerminalSplit: true } : {}),
  };
}

function applyShellState(shell?: WorkspaceShellState): void {
  if (!shell) return;
  if (Array.isArray(shell.foldedSections)) setFoldedSections(shell.foldedSections);
  if (typeof shell.sidebarWidth === "number") setSidebarWidth(shell.sidebarWidth);
  if (typeof shell.sidebarCollapsed === "boolean" && tabs.sidebar.collapsed !== shell.sidebarCollapsed) toggleSidebar();
  if (typeof shell.sidePanelVisible === "boolean") {
    const sg = zoneGroup("side");
    if (sg) { if (shell.sidePanelVisible) reveal(sg); else hidePanel(sg); }
    else if (shell.sidePanelVisible) {
      // Older workspaces stored a left-bar tool outside the dock. Restore only known tools.
      const id = shell.sidePanelKind;
      if (id && id !== "files" && (SIDE_KINDS.some(k => k === id) || sideTools.some(t => toolId(t.type) === id))) openSide(id);
    }
  }
  if (typeof shell.terminalVisible === "boolean") {
    const bg = zoneGroup("bottom");
    if (bg) { if (shell.terminalVisible) reveal(bg); else hidePanel(bg); }
  }
}

function unwrapWorkspaceRecord(name: string, raw: unknown): SavedWorkspaceRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version === 2 && "dock" in obj && obj.dock) {
    return {
      version: 2,
      name,
      updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
      dock: obj.dock,
      shell: (obj.shell && typeof obj.shell === "object" ? obj.shell : {}) as WorkspaceShellState,
    };
  }
  return { version: 2, name, updatedAt: new Date().toISOString(), dock: raw, shell: {} };
}

// The individual files are authoritative. Older vaults can also have workspaces
// stored only in their index, so a failed read must never become an empty write.
type Revision = Awaited<ReturnType<typeof api.editorFile>>;
const revision = async (path: string) => await api.exists(path) ? api.editorFile(path) : null;

async function writeRecord(path: string, value: unknown, before: Revision | null) {
  const text = JSON.stringify(value, null, 2);
  const result = before
    ? await api.putFile(path, text, before.mtime, false, false, false, { ifMatch: before.tag, onTag: () => {} })
    : await api.createFile(path, text);
  if (!result.written) throw Error("That name is already in use. Choose another name.");
  return { text, mtime: result.mtime };
}

async function readIndex(): Promise<{index: WorkspacesIndexFile; doc: Revision | null}> {
  const doc = await revision(INDEX_FILE);
  if (!doc) return { index: { version: 1, updatedAt: "", workspaces: {} }, doc };
  const index = JSON.parse(doc.text);
  if (!index?.workspaces || typeof index.workspaces !== "object" || Array.isArray(index.workspaces))
    throw Error("Could not read the workspace list. The original file is untouched.");
  return { index, doc };
}

async function editIndex(change: (index: WorkspacesIndexFile) => void): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const {index, doc} = await readIndex();
    change(index);
    index.updatedAt = new Date().toISOString();
    try {
      await writeRecord(INDEX_FILE, index, doc);
      return;
    } catch (e) {
      // Only retry a stale index or a competing first save. Individual
      // workspace content conflicts must always go back to the user.
      const conflict = (e instanceof ApiError && e.status === 409) || (!doc && await api.exists(INDEX_FILE));
      if (!conflict || attempt === 2) throw e;
    }
  }
}

function safeKey(name: string) {
  return !!name.trim() && !/[\\/:\0]/.test(name) && name !== "." && name !== ".." && !(name in Object.prototype);
}

export function nameProblem(raw: string, names: string[]): string {
  const name = raw.trim();
  if (!safeKey(name) || /[*?"<>|]/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))
    return "Choose a name that can be used as a file name.";
  if (name.length > 80) return "Use a name of 80 characters or fewer.";
  if (names.some(n => n.toLowerCase() === name.toLowerCase()))
    return "That name is already in use. Choose another name.";
  return "";
}

export async function listWorkspaces(): Promise<string[]> {
  const [files, indexed] = await Promise.all([
    api.exists(DIR).then(ok => ok ? api.tree(DIR, true) : []),
    readIndex().catch(() => null),
  ]);
  // A damaged index cannot hide the independently saved files.
  workspaceState.indexUnavailable = !indexed;
  const names = new Set(Object.keys(indexed?.index.workspaces ?? {}));
  for (const e of files) if (e.kind === "file" && e.name.endsWith(".json")) names.add(e.name.slice(0, -5));
  const result = [...names].filter(safeKey).sort((a, b) => a.localeCompare(b));
  workspaceState.saved = result;
  if (!result.includes(workspaceState.active)) {
    const active = indexed?.index.active;
    workspaceState.active = active && result.includes(active) ? active : "";
  }
  return result;
}

export async function workspaceRevision(name: string) {
  if (!safeKey(name)) throw Error("Invalid workspace name.");
  const doc = await revision(fileOf(name));
  const raw = doc ? JSON.parse(doc.text) : (await readIndex()).index.workspaces[name];
  const record = unwrapWorkspaceRecord(name, raw);
  if (!record) throw Error(`Could not read the saved layout for “${name}”.`);
  return {record, doc, indexed: doc ? undefined : JSON.stringify(raw)};
}

export type WorkspaceRevision = Awaited<ReturnType<typeof workspaceRevision>>;

export async function readNamedWorkspace(name: string) {
  return (await workspaceRevision(name)).record;
}

async function addRecord(record: SavedWorkspaceRecord, activate: boolean) {
  const name = record.name.trim();
  const issue = nameProblem(name, await listWorkspaces());
  if (issue) throw Error(issue);
  const saved = {...record, name};
  await writeRecord(fileOf(name), saved, null);
  if (activate) workspaceState.active = name;
  await remember(saved, activate);
}

async function remember(record: SavedWorkspaceRecord, activate: boolean) {
  try {
    await editIndex(index => {
      index.workspaces[record.name] = record;
      if (activate) index.active = record.name;
    });
  } catch (e) {
    // The named file was already saved. Never encourage a duplicate save.
    toast("Layout saved, but the workspace list could not be updated", errText(e), "error");
  }
  await syncCommands();
}

export async function importWorkspace(record: SavedWorkspaceRecord) {
  await addRecord(record, false);
}

function currentWorkspace(name: string): SavedWorkspaceRecord {
  const dock = currentLayout();
  if (!dock || !getDock()?.panels.length) throw Error("Open a tab to save a workspace.");
  return { ...layoutRecord(dock), name };
}

export async function saveWorkspace(name: string) {
  await addRecord(currentWorkspace(name.trim()), true);
  toast(`Workspace “${name.trim()}” saved`, undefined, "success");
}

const workspaceChanged = () => Error("This workspace changed. Reopen its options and try again.");

// A rename or first edit of a legacy layout creates a file before committing
// the index. Roll back only our own copy, even if another window edits it.
async function createAndCommit(saved: SavedWorkspaceRecord, commit: () => Promise<void>) {
  const path = fileOf(saved.name);
  const copy = await writeRecord(path, saved, null);
  try { await commit(); }
  catch (e) {
    try {
      const current = await revision(path);
      if (current) {
        if (!current.tag || current.mtime !== copy.mtime || current.text !== copy.text) throw workspaceChanged();
        await trashForUndo(path, current.tag);
      }
    } catch (cleanup) {
      throw Error(`${errText(e)} Could not remove the copy “${saved.name}”. ${errText(cleanup)}`);
    } finally { await syncCommands(); }
    throw e;
  }
}

export async function updateWorkspace({record, doc, indexed}: WorkspaceRevision) {
  const name = record.name;
  const saved = currentWorkspace(name);
  if (doc) {
    await writeRecord(fileOf(name), saved, doc);
    await remember(saved, true);
  } else {
    await createAndCommit(saved, () => editIndex(index => {
      if (JSON.stringify(index.workspaces[name]) !== indexed) throw workspaceChanged();
      index.workspaces[name] = saved;
      index.active = name;
    }));
    await syncCommands();
  }
  workspaceState.active = name;
  toast(`Workspace “${name}” updated`, undefined, "success", 10000, {
    label: "Undo", run: async () => {
      try {
        const latest = await revision(fileOf(name));
        if (!latest || latest.text !== JSON.stringify(saved, null, 2))
          throw Error("The workspace has changed since this update.");
        await writeRecord(fileOf(name), record, latest);
        await remember(record, false);
        toast(`Previous layout restored for “${name}”`);
      } catch (e) { toast("Could not undo workspace update", errText(e), "error"); }
    },
  });
}

// A conflicting source must leave the index untouched. If the index fails
// afterwards, put back the source without replacing anything at its old path.
async function removeOriginal({record, doc, indexed}: WorkspaceRevision, replacement?: SavedWorkspaceRecord) {
  const name = record.name;
  const entry = JSON.stringify((await readIndex()).index.workspaces[name]);
  if (doc ? !doc.tag : entry !== indexed || await api.exists(fileOf(name))) throw workspaceChanged();
  const removed = doc ? await trashForUndo(fileOf(name), doc.tag) : null;
  try {
    await editIndex(index => {
      if (JSON.stringify(index.workspaces[name]) !== entry) throw workspaceChanged();
      if (replacement) {
        if (Object.hasOwn(index.workspaces, replacement.name)) throw workspaceChanged();
        index.workspaces[replacement.name] = replacement;
      }
      delete index.workspaces[name];
      if (index.active === name) index.active = replacement?.name;
    });
  } catch (e) {
    if (removed && doc) {
      if (removed.to.startsWith(TRASH_DIR + "/")) await restoreFromTrash(`${removed.to}/${removed.path}`);
      else if (!(await api.createFile(removed.path, doc.text)).written) throw workspaceChanged();
    }
    throw e;
  }
  return removed;
}

export async function renameWorkspace(before: WorkspaceRevision, raw: string) {
  const from = before.record.name;
  const name = raw.trim();
  if (from === name) return;
  const issue = nameProblem(name, await listWorkspaces());
  if (issue) throw Error(issue);
  if (workspaceState.indexUnavailable) throw Error("Repair the workspace index before renaming a layout.");
  const saved = {...before.record, name, updatedAt: new Date().toISOString()};
  await createAndCommit(saved, async () => { await removeOriginal(before, saved); });
  if (workspaceState.active === from) workspaceState.active = name;
  await syncCommands();
  toast(`Renamed workspace to “${name}”`, undefined, "success");
}

export async function deleteWorkspace(before: WorkspaceRevision) {
  const {record} = before, name = record.name;
  const removed = await removeOriginal(before);
  if (workspaceState.active === name) workspaceState.active = "";
  await syncCommands();
  toast(`Deleted workspace “${name}”`, undefined, "info", 12000, {
    label: "Undo", run: async () => {
      try {
        if (removed?.to.startsWith(TRASH_DIR + "/")) {
          await restoreFromTrash(`${removed.to}/${removed.path}`);
          await remember(record, false);
        } else await addRecord(record, false);
        toast(`Workspace “${name}” restored`);
      } catch (e) { toast("Could not restore the workspace", errText(e), "error"); }
    },
  });
}

async function activateLayout(record: SavedWorkspaceRecord, name: string) {
  const closing = getDock()?.panels.some(panel => panel.params?.kind === "terminal");
  const panels = (record.dock as {panels?: Record<string, {params?: {kind?: string}}>})?.panels;
  const opening = Object.values(panels ?? {}).some(panel => panel?.params?.kind === "terminal");
  if (closing || opening) {
    const hint = [closing && "This closes open terminals and may stop running jobs.",
      opening && "The saved layout can start terminal commands. Open it only if you trust its source."].filter(Boolean).join(" ");
    if (!await confirmDialog("Switch workspaces?", hint, "Switch")) return false;
  }
  await Promise.all(parkAll());
  if (Object.values(app.dirty).some(Boolean)) throw Error("Save or recover open changes before switching layouts.");
  if (!applyLayout(record.dock)) throw Error("This workspace does not describe a valid layout.");
  if (record.shell?.preserveTerminalSplit) {
    const dock = getDock();
    try {
      dock?.fromJSON(migrateLayout(structuredClone(record.dock)) as Parameters<NonNullable<typeof dock>["fromJSON"]>[0]);
      window.dispatchEvent(new Event("kandinsky-layout"));
    } catch { /* fallback already applied */ }
  }
  applyShellState(record.shell);
  workspaceState.active = name;
  try { await editIndex(index => { index.active = name; }); }
  catch (e) { toast("Could not remember the active workspace", errText(e), "error"); }
  return true;
}

export async function switchWorkspace(name: string): Promise<void> {
  try {
    const record = await readNamedWorkspace(name);
    const previous = getDock()?.panels.length ? currentWorkspace(workspaceState.active) : null;
    if (!await activateLayout(record, name)) return;
    if (previous) toast(`Opened “${name}”`, undefined, "info", 10000, {
      label: "Undo", run: () => void activateLayout(previous, previous.name).catch(e =>
        toast("Could not reopen the previous layout", errText(e), "error")),
    });
  } catch (e) { toast("Workspace unchanged", errText(e), "error"); }
}

let showing = false;
export async function showWorkspaces(create = false): Promise<void> {
  if (showing) return;
  showing = true;
  try {
    const {default: WorkspaceSwitcher} = await import("../components/WorkspaceSwitcher.svelte");
    await new Promise<void>(resolve => {
      const dialog = mount(WorkspaceSwitcher, {target: document.body, props: {create, onclose() {
        void unmount(dialog);
        resolve();
      }}});
    });
  } catch (e) { toast("Could not open Workspaces", errText(e), "error"); }
  finally { showing = false; }
}

const PREFIX = "workspace.";
async function syncCommands(): Promise<void> {
  try {
    const names = await listWorkspaces();
    setCommands(PREFIX, names.map((n): Action => ({ id: `${PREFIX}${n}`, title: `Workspace: ${n}`, run: () => switchWorkspace(n) })));
  } catch (e) { console.warn("[kandinsky] could not refresh workspaces", e); }
}

export function initWorkspaces(): () => void {
  void syncCommands();
  return reloadOnChange(() => void syncCommands(), { wait: 0, wants: (p) => p.startsWith(`${DIR}/`) || p === INDEX_FILE });
}
