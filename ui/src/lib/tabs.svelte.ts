// Vertical tabs (docs/design/VERTICAL-TABS.md): a reactive list of every open dockview panel, grouped by
// dockview group in screen order, plus pinned tabs (Zen's Essentials), kept in the vault's bookmarks
// file (lib/bookmarks.svelte.ts).
// Dockview stays the source of truth for what is open and in which order (its saved layout
// restores both); this module only mirrors it, and moves panels through dockview's own API.
import { saveShellPrefs, shellPart } from "./shell-prefs";
import { LocalSelectionTransfer, PanelTransfer, type DockviewApi, type DockviewGroupPanel, type IDockviewPanel } from "dockview-core";
import { onPins, savePins as writePins, type Pin } from "./bookmarks.svelte";
import { closePanel, focusPanel, getDock, open, sideIdOf } from "./dock";
import { tabFacts } from "./tab-facts";
import { isApp } from "./apps.svelte";
import type { SideId } from "./side-panel.svelte";
import { panelZone } from "./dock-instance";
import { basename, dirOf } from "./paths";
import { fullscreen } from "./fullscreen.svelte";
import { paneIcon, paneId, paneTitle, type IconName, type PaneKind, type PaneSpec, type PaneZone } from "./panes";
import { load, save, KEYS } from "./prefs";
import { onSettings, settings } from "./settings.svelte";
import { glance, trackRecent } from "./tab-glance";
import { clearClosedTabs, reopenLastTab } from "./recent-tabs";
import { toast } from "./state.svelte";
import { iconSvg } from "./icons";
import { phone } from "./phone.svelte";
import { isNotionShell } from "./shell-mode.svelte";
import type { TabsLayout } from "./gen/TabsLayout";
import type { Action } from "./actions";

/** `shown`: the one its split displays (active: the one with the keyboard). */
export interface TabItem {
  /** The parent folder, when another open tab has the same name. */
  hint?: string; id: string; title: string; icon: IconName; kind: PaneKind; path?: string; tip: string; active: boolean; shown: boolean }
export interface TabGroup { id: string; label: string; zone: PaneZone; visible: boolean; active: boolean; tabs: TabItem[] }
export type { Pin };

import { foldedSections, sidebarWidth, type SidebarSection } from "./sidebar-layout";
type SidebarPrefs = { width: number; collapsed: boolean; folded: SidebarSection[] };
const sidebar = load<Partial<SidebarPrefs>>(KEYS.sidebar, {});

export const tabs = $state({
  /** cached until the settings arrive, so a restart does not flash the other layout */
  layout: load<TabsLayout>(KEYS.tabs, "horizontal"),
  groups: [] as TabGroup[],
  /** open apps (Home, Email…): shown with the pins, not in the groups (lib/apps.svelte.ts) */
  apps: [] as TabItem[],
  /** the side column's front tool while it is shown beside the editors (its heading lights it) */
  side: null as SideId | null,
  pins: [] as Pin[],
  open: [] as string[],
  active: null as string | null,
  sidebar: { width: 252, collapsed: false, ...sidebar, folded: foldedSections(sidebar.folded) },
});

export const pinId = (p: Pin) => paneId(p.spec);
export const isPinned = (id: string) => tabs.pins.some((p) => pinId(p) === id);
tabFacts.pinned = isPinned; // Back leaves a pinned tab open (dock.ts navigate)
const vertical = () => tabs.layout === "vertical";
// The shortcuts and pinned tiles live in the sidebar with either tab position.
const sidebarShortcuts = () => vertical() || isNotionShell();

// the user: the terminal section comes before the editors (side panel, terminal, editors)
const ZONE_RANK: Record<PaneZone, number> = { side: 0, bottom: 1, main: 2 };
const ZONE_LABEL: Record<PaneZone, string> = { side: "Side panel", main: "Editor", bottom: "Terminal" };

function groupZone(g: DockviewGroupPanel): PaneZone {
  return g.panels.length ? panelZone(g.panels[0]) : "main";
}

function item(p: IDockviewPanel, activeId: string | null): TabItem {
  const spec = p.params as PaneSpec;
  const path = "path" in spec ? spec.path : undefined;
  return { id: p.id, title: p.title ?? paneTitle(spec), icon: paneIcon(spec), kind: spec.kind, path, tip: path ?? ("url" in spec ? spec.url : paneTitle(spec)),
    active: p.id === activeId, shown: p.group.activePanel === p };
}

// Prefer a short parent name. If that still collides, show the directory path
// or the real filename for two extensions in the very same directory.
function titleHints(panels: IDockviewPanel[]): Map<string, string> {
  const files = new Map<string, { id: string; path: string; dir: string }[]>();
  for (const p of panels) {
    const path = p.params?.path;
    if (typeof path !== "string" || !path || !p.title) continue;
    const group = files.get(p.title) ?? [];
    group.push({ id: p.id, path, dir: dirOf(path) || "/" });
    files.set(p.title, group);
  }
  const hints = new Map<string, string>();
  for (const group of files.values()) {
    if (group.length < 2) continue;
    for (const { id, path, dir } of group) {
      const short = basename(dir);
      const sameDir = group.some(f => f.id !== id && f.dir === dir);
      const sameParent = group.some(f => f.id !== id && basename(f.dir) === short);
      hints.set(id, sameDir ? basename(path) : sameParent ? dir : short);
    }
  }
  return hints;
}

function refresh(): void {
  const d = getDock();
  if (!d) return;
  if (isNotionShell() && !phone.on) {
    const dupFiles = d.panels.filter((p) => (p.params as PaneSpec | undefined)?.kind === "files");
    if (dupFiles.length) {
      if (dupFiles.some((p) => d.activePanel === p)) {
        d.panels.find((x) => panelZone(x) === "main")?.api.setActive();
      }
      for (const p of dupFiles) p.api.close();
      return;
    }
  }
  const v = vertical();
  const managed = sidebarShortcuts();
  const hidden = new Set(managed ? tabs.pins.map(pinId) : []);
  const app = (p: IDockviewPanel) => managed && isApp(p.id, p.params as PaneSpec);
  const activeId = d.activePanel?.id ?? null;
  // order: terminal, editors left→right / top→bottom (hidden groups measure 0). With vertical tabs the
  // side panel is not a group of tabs: its tools are the row on top of it (SideHead.svelte).
  // Only splits within the same zone need screen coordinates. Avoid forcing
  // layout of a newly attached editor on every ordinary tab switch.
  const all = d.groups.map((g) => ({ g, zone: groupZone(g), rect: null as DOMRect | null }));
  const gs = all.filter((x) => !v || x.zone !== "side")
    .sort((a, b) => {
      if (a.zone !== b.zone) return ZONE_RANK[a.zone] - ZONE_RANK[b.zone];
      a.rect ??= a.g.element.getBoundingClientRect();
      b.rect ??= b.g.element.getBoundingClientRect();
      return Math.round(a.rect.left - b.rect.left) || Math.round(a.rect.top - b.rect.top);
    });
  const mains = gs.filter((x) => x.zone === "main").length;
  let n = 0;
  const hints = titleHints(d.panels);
  // Two notes with the same title need a folder hint in the tab strip as well as in the sidebar.
  if (!v && !phone.on) {
    for (const { g, zone } of gs) {
      if (zone !== "main") continue;
      for (const el of g.element.querySelectorAll<HTMLElement>(".dv-tab[data-tab-panel-id]")) {
        const p = d.getPanel(el.dataset.tabPanelId!);
        if (!el.hasAttribute("aria-keyshortcuts")) el.setAttribute("aria-keyshortcuts", "Delete Backspace");
        const spec = p?.params as PaneSpec | undefined;
        const icon = el.querySelector<HTMLElement>(".kandinsky-tab-icon");
        if (p && spec && icon && el.classList.contains("tab-pinned") !== isPinned(p.id)) {
          const pinned = isPinned(p.id);
          el.classList.toggle("tab-pinned", pinned);
          icon.innerHTML = iconSvg(pinned ? "pin" : paneIcon(spec), 14);
          icon.title = pinned ? "Pinned" : "";
        }
        if (!p || !spec || !("path" in spec) || !spec.path) continue;
        const title = p.title ?? paneTitle(spec);
        const detail = hints.get(p.id);
        const extra = el.querySelector(".kandinsky-tab-hint");
        if (detail && !extra) {
          const label = document.createElement("span");
          label.className = "kandinsky-tab-hint";
          label.textContent = detail;
          el.querySelector(".kandinsky-tab-title")?.after(label);
        } else if (detail && extra && extra.textContent !== detail) extra.textContent = detail;
        else if (!detail) extra?.remove();
        const name = (detail ? `${title}, ${detail}` : title) + (isPinned(p.id) ? ", pinned" : "");
        if (el.getAttribute("aria-label") !== name) el.setAttribute("aria-label", name);
      }
    }
  }
  const hint = (t: TabItem): TabItem => ({ ...t, hint: hints.get(t.id) });
  tabs.groups = gs.map(({ g, zone }) => ({
    id: g.id, zone, visible: g.api.isVisible, active: d.activeGroup === g,
    label: zone === "main" && mains > 1 ? `${ZONE_LABEL.main} ${++n}` : ZONE_LABEL[zone],
    tabs: g.panels.filter((p) => !hidden.has(p.id) && !app(p)).map((p) => hint(item(p, activeId))),
  }));
  tabs.apps = d.panels.filter(app).map((p) => item(p, activeId));
  const sideGroup = all.find((x) => x.zone === "side")?.g;
  tabs.side = sideGroup?.api.isVisible && sideGroup.activePanel ? sideIdOf(sideGroup.activePanel.params as PaneSpec) : null;
  applyHeaders(d);
  tabs.open = d.panels.map((p) => p.id);
  tabs.active = activeId;
  // the tab shown alone closed: back to the pair (as Zen does); the pair gone when one of it closed or nothing is alone
  if (splitPair.ids.length) {
    const pairGone = splitPair.ids.some((pid) => !d.getPanel(pid)), aloneGone = !!splitPair.alone && !d.getPanel(splitPair.alone);
    if (d.hasMaximizedGroup() && (pairGone || aloneGone)) {
      d.exitMaximizedGroup();
      if (!pairGone) for (const pid of splitPair.ids) d.getPanel(pid)?.api.setActive();
    }
    if (pairGone || aloneGone || !d.hasMaximizedGroup()) { splitPair.ids = []; splitPair.alone = ""; }
  }
  // a pinned terminal renamed while open keeps its name on the tile
  let changed = false;
  for (const pin of tabs.pins) {
    const p = d.getPanel(pinId(pin));
    if (pin.spec.kind === "terminal" && p && p.title && p.title !== pin.title) { pin.title = p.title; pin.spec = p.params as PaneSpec; changed = true; }
  }
  if (changed) savePins();
}

let frame = 0;
const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); }); };

/** The document strip and the sidebar's Open section are alternatives. Phones have their own tab sheet.
 *  Terminal and tool headers keep their independent controls. */
function applyHeaders(d: DockviewApi): void {
  for (const g of d.groups) {
    const zone = groupZone(g), side = zone === "side";
    const hide = zone === "main" && (vertical() || phone.on || fullscreen.on);
    if (g.header.hidden !== hide) g.header.hidden = hide;
    g.element.classList.toggle("document-group", zone === "main");
    for (const c of ["kandinsky-side-group", "atlas-side-group"]) g.element.classList.toggle(c, side && sidebarShortcuts()); // the old name: user CSS
  }
  halfCloses(d);
}

/** Without a tab strip, each half of a split editor carries its own close button. */
function halfCloses(d: DockviewApi): void {
  const halves = d.groups.filter((g) => groupZone(g) === "main" && g.panels.length && g.api.isVisible);
  const split = (vertical() || fullscreen.on) && !phone.on && halves.length > 1 && !d.hasMaximizedGroup();
  for (const g of d.groups) {
    let b = g.element.querySelector<HTMLButtonElement>(":scope > .half-close");
    if (!split || !halves.includes(g)) { b?.remove(); continue; }
    if (b) continue;
    b = document.createElement("button");
    b.className = "half-close";
    b.setAttribute("aria-label", "Close this half");
    b.title = "Close this half: its tab closed, the split ended";
    b.innerHTML = iconSvg("close", 12);
    b.onclick = (e) => { e.stopPropagation(); const id = g.activePanel?.id; if (id) void closeHalf(id); };
    g.element.append(b);
  }
}

/** Mirror the dock from now on; called once, right after the dock is created. */
export function attachTabs(d: DockviewApi): void {
  const watchTitle = (p: IDockviewPanel) => p.api.onDidTitleChange(schedule);
  d.panels.forEach(watchTitle);
  d.onDidAddPanel((p) => { watchTitle(p); applyHeaders(d); schedule(); });
  d.onDidAddGroup(() => { applyHeaders(d); schedule(); });
  window.addEventListener("kandinsky-layout", () => { applyHeaders(d); schedule(); }); // panel shown / hidden or shellMode switched
  window.addEventListener("kandinsky-expand-sidebar", () => {
    if (tabs.sidebar.collapsed) { tabs.sidebar.collapsed = false; saveSidebar("collapsed"); }
  });
  window.addEventListener("kandinsky-toggle-sidebar", toggleSidebar);
  for (const ev of [d.onDidRemovePanel, d.onDidMovePanel, d.onDidActivePanelChange, d.onDidActiveGroupChange, d.onDidRemoveGroup, d.onDidLayoutChange]) ev(schedule);
  applyHeaders(d);
  trackRecent(d);
  onPins((pins) => { tabs.pins = pins; schedule(); });
  onSettings((c) => {
    if (c.ui.tabs === tabs.layout) return;
    tabs.layout = c.ui.tabs;
    save(KEYS.tabs, c.ui.tabs);
    applyHeaders(d);
    schedule();
  });
  refresh();
}

// --- operations (the sidebar's clicks, menus and keys, and the palette commands) ----------------

const panel = (id: string) => getDock()?.getPanel(id);

/** Zen's split view: a split shows a pair; a tab outside it is shown alone (its group
 *  maximized), the pair kept, and a click on the pair brings it back side by side. The pair's ids while one is alone. */
export const splitPair = $state({ ids: [] as string[], /** the tab shown alone */ alone: "" });

export function activate(id: string): void {
  const p = panel(id), d = getDock();
  if (p && d) {
    const gs = d.groups.filter((g) => g.panels.length && groupZone(g) === panelZone(p));
    if (d.hasMaximizedGroup() && splitPair.ids.includes(id)) {
      // back to the pair, each half showing its own
      d.exitMaximizedGroup();
      for (const pid of splitPair.ids) d.getPanel(pid)?.api.setActive();
      splitPair.ids = [];
      splitPair.alone = "";
    } else if (vertical() && gs.length > 1 && p.group.activePanel?.id !== id && panelZone(p) === "main") {
      // a tab outside the split: alone, the split remembered as it was
      if (!d.hasMaximizedGroup()) splitPair.ids = gs.map((g) => g.activePanel?.id).filter((x): x is string => !!x);
      else d.exitMaximizedGroup();
      p.api.setActive();
      d.maximizeGroup(p);
      splitPair.alone = id;
    }
    focusPanel(id);
    return;
  }
  const pin = tabs.pins.find((p) => pinId(p) === id);
  if (pin) open(pin.spec);
}

export function closeTab(id: string): void {
  const p = panel(id);
  if (p) void closePanel(p.api);
}

/** A half's ×: its tab closed, the
 *  tabs behind it joining the other half, which goes on showing what it showed. */
export async function closeHalf(id: string): Promise<void> {
  const p = panel(id), d = getDock();
  if (!p || !d) return;
  const zone = panelZone(p);
  const other = d.groups.find((g) => g !== p.group && g.panels.length && groupZone(g) === zone);
  await closePanel(p.api);
  other?.activePanel?.api.setActive(); // unsplit gathers into the active group
  unsplit(zone);
}

function savePins(): void { void writePins($state.snapshot(tabs.pins) as Pin[]); }

/** Pin (at `index`, default last) or move an existing pin there. */
export function pin(id: string, index = tabs.pins.length): void {
  const p = panel(id);
  const existing = tabs.pins.find((x) => pinId(x) === id);
  const entry = existing ?? (p ? { spec: $state.snapshot(p.params) as PaneSpec, title: p.title ?? paneTitle(p.params as PaneSpec) } : null);
  if (!entry) return;
  const rest = tabs.pins.filter((x) => pinId(x) !== id);
  rest.splice(Math.min(index, rest.length), 0, entry);
  tabs.pins = rest;
  savePins();
  refresh();
}

export function unpin(id: string): void {
  tabs.pins = tabs.pins.filter((x) => pinId(x) !== id);
  savePins();
  refresh();
}

export function togglePin(id: string | null = tabs.active): void {
  if (!id) return;
  if (isPinned(id)) unpin(id); else pin(id);
}

// "close" commands close documents, never terminals: a shell or a Claude session is work in progress, not a page
const closable = (o: { id: string; params?: unknown }) => panelZone(o) === "main" && !isPinned(o.id);

/** Closes these tabs, the ones not on screen first: closing the one shown brings its neighbour forward — mounting its
 *  editor or PDF only to close it next. */
function closeTabs(list: IDockviewPanel[]): void {
  const shown = (o: IDockviewPanel) => o.group.activePanel?.id === o.id;
  for (const o of [...list.filter((o) => !shown(o)), ...list.filter(shown)]) void closePanel(o.api);
}

/** Close the other unpinned document tabs of this tab's group (never terminals, never other splits). */
export function closeOthers(id: string): void {
  const p = panel(id);
  if (!p) return;
  p.api.setActive(); // the one kept comes forward first: nothing else is mounted on the way
  closeTabs(p.group.panels.filter((o) => o.id !== id && closable(o)));
}

/** Close every unpinned document tab, in every split; the terminals stay. Home comes back by itself (whenNoTabs). */
export function closeAllTabs(): void {
  closeTabs((getDock()?.panels ?? []).filter(closable));
}

/** `fn` when the last document tab is gone (closed by hand or by closeAllTabs): the window is never left empty. A
 *  layout being replaced removes and adds panes in one go, so the check waits a moment. */
export function whenNoTabs(dock: DockviewApi, fn: () => void): void {
  let t: ReturnType<typeof setTimeout> | undefined;
  dock.onDidRemovePanel(() => {
    clearTimeout(t);
    t = setTimeout(() => { if (!dock.panels.some((o) => panelZone(o) === "main")) fn(); }, 250);
  });
}

/** Move a tab into a group at an index (the sidebar's drag and drop). */
export function moveTab(id: string, groupId: string, index: number): void {
  const p = panel(id), g = getDock()?.groups.find((x) => x.id === groupId);
  if (!p || !g) return;
  p.api.moveTo({ group: g, position: "center", index });
  schedule();
}

/** Moves a tab right before (or after) another one, counted in the dock group's own order: the
 *  left bar draws some of a group's tabs elsewhere (the home page on top), so its rows are not
 *  the group's indices — a drop landed one row too high. */
export function moveTabBeside(id: string, targetId: string, after: boolean): void {
  const target = panel(targetId);
  if (!target || id === targetId) return;
  const order = target.group.panels.map((x) => x.id).filter((x) => x !== id);
  moveTab(id, target.group.id, order.indexOf(targetId) + (after ? 1 : 0));
}

/** Moves a tab to the end of a dock group (counted in the group's own order, as above). */
export function moveTabToEnd(id: string, groupId: string): void {
  const g = getDock()?.groups.find((x) => x.id === groupId);
  if (g) moveTab(id, groupId, g.panels.filter((x) => x.id !== id).length);
}

export const canSplit = (id: string) => (panel(id)?.group.panels.length ?? 0) > 1;
export function splitRight(id: string): void {
  const p = panel(id);
  if (p && canSplit(id)) p.api.moveTo({ group: p.group, position: "right" });
}

/** Unsplit (the split row's button): the tabs of every other group of this zone join one group — the
 *  active one when it is there — which keeps showing what it showed. */
export function unsplit(zone: PaneZone): void {
  const d = getDock();
  if (!d) return;
  if (d.hasMaximizedGroup()) d.exitMaximizedGroup();
  splitPair.ids = [];
  splitPair.alone = "";
  const gs = d.groups.filter((g) => groupZone(g) === zone);
  if (gs.length < 2) return;
  const into = gs.find((g) => g === d.activeGroup) ?? gs[0], keep = into.activePanel;
  for (const g of gs) if (g !== into) for (const p of [...g.panels]) p.api.moveTo({ group: into, position: "center", index: into.panels.length });
  keep?.api.setActive();
  schedule();
}

export function revealInTree(path: string): void {
  if (isNotionShell() && !phone.on) {
    if (tabs.sidebar.collapsed || tabs.sidebar.folded.includes("pages")) {
      tabs.sidebar.collapsed = false;
      tabs.sidebar.folded = tabs.sidebar.folded.filter(key => key !== "pages");
      saveSidebar("collapsed", "folded");
    }
    window.dispatchEvent(new CustomEvent("kandinsky-active-file", { detail: path }));
  } else {
    open({ kind: "files" });
  }
  // the tree listens once mounted; a first open mounts it a moment later
  const tell = () => window.dispatchEvent(new CustomEvent("kandinsky-active-file", { detail: path }));
  for (const ms of [60, 500]) setTimeout(tell, ms);
}

export async function copyPath(path: string): Promise<void> {
  try { await navigator.clipboard.writeText(path); toast("Path copied", path); }
  catch { toast("Could not copy", path, "error"); }
}

export function renameTab(id: string, name: string): void {
  const p = panel(id);
  const spec = p?.params as PaneSpec | undefined;
  if (!p || spec?.kind !== "terminal") return;
  const next = { ...spec, title: name.trim() || undefined };
  p.api.updateParameters(next);
  p.api.setTitle(paneTitle(next));
}

/** Sidebar, phone and the optional cross-group cycle use all groups, pins first. */
export function tabOrder(): string[] {
  return [...tabs.pins.map(pinId), ...tabs.groups.flatMap((g) => g.tabs.map((t) => t.id))];
}

/** Desktop number keys follow the visible strip, including Home and other app tabs. */
function numberKeyOrder(): string[] {
  if (!vertical() && !phone.on) {
    const dock = getDock();
    const active = dock?.activeGroup;
    const group = active && groupZone(active) === "main" ? active : dock?.groups.find(g => groupZone(g) === "main" && g.api.isVisible);
    if (group) return group.panels.map(p => p.id);
  }
  return tabOrder();
}

/** Ctrl+Tab / Ctrl+Shift+Tab: the next open tab in sidebar order, wrapping. */
export function cycle(delta: 1 | -1): void {
  refresh();
  const ids = tabOrder().filter((id) => tabs.open.includes(id));
  if (ids.length < 2) return;
  const i = tabs.active ? ids.indexOf(tabs.active) : -1;
  activate(ids[(i + delta + ids.length) % ids.length]);
}

/** Ctrl+Tab: the glance over the focused split (lib/tab-glance.ts), or the older cycle. */
function switchTab(step: 1 | -1): void {
  const d = getDock();
  if (d && (settings.config?.ui.tab_switcher ?? "glance") === "glance") glance(d, step);
  else cycle(step);
}

/** Ctrl+1…8: the nth tab (a resting pin opens); Ctrl+9: the last one — as in browsers. */
export function gotoTab(n: number | "last"): void {
  refresh();
  const ids = numberKeyOrder();
  const id = n === "last" ? ids[ids.length - 1] : ids[n - 1];
  if (id) activate(id);
}

// --- sidebar geometry ------------------------------------------------------------------------------

const sidebarEdits = new Set<keyof SidebarPrefs>();
function saveSidebar(...fields: (keyof SidebarPrefs)[]): void {
  for (const field of fields) sidebarEdits.add(field);
  save(KEYS.sidebar, $state.snapshot(tabs.sidebar));
  saveShellPrefs("sidebar");
}
shellPart("sidebar", {
  get: () => $state.snapshot(tabs.sidebar),
  set: (v) => {
    if (typeof v.width === "number") tabs.sidebar.width = sidebarWidth(v.width);
    tabs.sidebar.folded = foldedSections(v.folded);
    if (typeof v.collapsed === "boolean") tabs.sidebar.collapsed = v.collapsed;
  },
  merge: (saved) => {
    const current = $state.snapshot(tabs.sidebar);
    const merged: Record<string, unknown> = { ...current, ...saved };
    for (const field of sidebarEdits) merged[field] = current[field];
    return merged;
  },
  committed: () => sidebarEdits.clear(),
});
export function setSidebarWidth(w: number): void {
  tabs.sidebar.width = sidebarWidth(w);
  saveSidebar("width");
}
export function setFoldedSections(sections: SidebarSection[]): void {
  tabs.sidebar.folded = foldedSections(sections);
  saveSidebar("folded");
}
export function toggleSection(key: SidebarSection): void {
  const { folded } = tabs.sidebar;
  setFoldedSections(folded.includes(key) ? folded.filter(s => s !== key) : [...folded, key]);
}
export function toggleSidebar(): void {
  tabs.sidebar.collapsed = !tabs.sidebar.collapsed;
  saveSidebar("collapsed");
}

// --- drag: a sidebar row carries dockview's own drag payload, so dropping it on a pane splits ----

export function startDrag(e: DragEvent, id: string): void {
  const d = getDock(), p = panel(id);
  if (!d || !p || !e.dataTransfer) return;
  LocalSelectionTransfer.getInstance<PanelTransfer>().setData([new PanelTransfer(d.id, p.group.id, id)], PanelTransfer.prototype);
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", item(p, null).tip);
}
export function endDrag(): void {
  LocalSelectionTransfer.getInstance<PanelTransfer>().clearData(PanelTransfer.prototype);
}

/** Open the recent-tabs menu, or the tab finder without a visible strip. */
export function focusTabList(): void {
  const group = getDock()?.activeGroup;
  const button = group?.element.querySelector<HTMLButtonElement>('[data-testid="recent-tabs"]');
  if (button?.getClientRects().length) {
    button.focus({ preventScroll: true });
    button.click();
  } else {
    void import("./palette.svelte").then(({ openPalette }) => openPalette("all", "%"));
  }
}

const nth = (n: number): Action => ({ id: `ui.tabs.${n}`, title: `Go to tab ${n}`, keys: `Ctrl+${n}`, run: () => gotoTab(n) });
export const tabActions: Action[] = [
  { id: "ui.tabs.reopen", title: "Reopen last closed tab", keys: "Ctrl+Shift+T", run: () => reopenLastTab(open) },
  { id: "ui.tabs.clearClosed", title: "Clear recently closed files", run: clearClosedTabs },
  { id: "ui.tabs.next", title: "Next tab (glance over this split's tabs)", keys: "Ctrl+Tab", fromTerminal: true, run: () => switchTab(1) },
  { id: "ui.tabs.prev", title: "Previous tab", keys: "Ctrl+Shift+Tab", fromTerminal: true, run: () => switchTab(-1) },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(nth),
  { id: "ui.tabs.last", title: "Go to the last tab", keys: "Ctrl+9", run: () => gotoTab("last") },
  { id: "ui.tabs.find", title: "Find a tab", keys: "Ctrl+Shift+A", run: focusTabList },
  { id: "ui.tabs.pin", title: "Pin / unpin the current tab", keys: "Ctrl+Alt+P", run: () => togglePin() },
  { id: "ui.tabs.closeOthers", title: "Close the other tabs of this group (not terminals)", run: () => { if (tabs.active) closeOthers(tabs.active); } },
  { id: "ui.tabs.closeAll", title: "Close all tabs (not terminals; Home stays)", run: closeAllTabs },
  { id: "ui.sidebar", title: "Collapse / expand the sidebar", keys: "Super+S", run: toggleSidebar },
];
