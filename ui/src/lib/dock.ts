// The dockview-core host: pane mounting, opening/focusing panes, layout persistence.
import { tabFacts } from "./tab-facts";
import { keyText } from "./keys";
import { onWide, phone } from "./phone.svelte";
import { isNotionShell } from "./shell-mode.svelte";
import {
  createDockview,
  type DockviewApi,
  type DockviewPanelApi,
  type ITabRenderer,
  type IWatermarkRenderer,
  type IHeaderActionsRenderer,
  type IGroupHeaderProps,
  type TabPartInitParameters,
  type AddPanelOptions,
  type IDockviewPanel,
} from "dockview-core";
import { mount, unmount, untrack } from "svelte";
import { basename, paneId, paneIcon, paneTitle, paneZone, specZone, type PaneKind, type PaneSpec, type SpecOf } from "./panes";
import { getDock, setDock, kindOf, panelZone, zoneGroup } from "./dock-instance";
import { besideActive, holdToolSizes, placement, reveal, hidePanel, setContentVisible, constrainTerminal, placeTerminalPanel, keepShape, nextTerminalN, noteToolSizes, paneElement } from "./dock-panels";
import { offerStep, paneCanStep } from "./pane-nav";
import { canStep, jumpTo, noteVisit, stepHistory, visits } from "./nav-history";
import { travelSign } from "./nav-signs";
import { isSideKind, showSide, sideInBar, sidePanel, toggleSide, type SideId, type SideKind } from "./side-panel.svelte";
import { TOOL, sideToolOf, sideTools, toolId } from "./side-tools.svelte";
import { emitPluginEvent } from "./plugin-events";
import { calendarGo, drawingPages, editors, noteEditorActive, shownHooks, openIntent, paneFocus, explorerGo, parkOf, pdfPages, pluginAnchors, terminals } from "./registry";
import { vaultFileDrag } from "./explorer/drag";
import { rememberFile } from "./recent";
import { app } from "./state.svelte";
import { iconSvg } from "./icons";
import { popMenu } from "./menu";
import { setPanes } from "./context.svelte";
import { onSettings, settings } from "./settings.svelte";
import { resolveSpec } from "./openers";
import { api } from "./api";
import type { PaneRef } from "./types";
import { shownPath } from "./paths";
import { isApp } from "./apps.svelte";
import { librariesSpec } from "./libraries.svelte";
import { SveltePane, setOpening, type AnyLoader, type PaneComponents } from "./pane-host";
import EditorTabActions from "../components/EditorTabActions.svelte";
import { recentTabItems, trackClosedTabs } from "./recent-tabs";
import { searchRequest } from "./registry";

export type { PaneProps, PaneComponents } from "./pane-host";

export { getDock, kindOf } from "./dock-instance";
export { dockTerminal, nextTerminalN } from "./dock-panels";

/** Tab: kind icon, title, unsaved dot that turns into the close button on hover. */
class KandinskyTab implements ITabRenderer {
  readonly element = document.createElement("div");
  private off: (() => void)[] = [];
  private stopDirty: (() => void) | null = null;
  init(p: TabPartInitParameters): void {
    const spec = p.params as PaneSpec;
    this.element.className = "kandinsky-tab atlas-tab"; // the old name too: user CSS written before the rename
    this.element.title = "path" in spec && spec.path ? spec.path : "url" in spec ? spec.url : paneTitle(spec);
    const icon = document.createElement("span");
    icon.className = "kandinsky-tab-icon atlas-tab-icon";
    icon.innerHTML = iconSvg(paneIcon(spec), 14);
    const title = document.createElement("span");
    title.className = "kandinsky-tab-title atlas-tab-title";
    title.textContent = p.api.title ?? paneTitle(spec);
    const close = document.createElement("button");
    close.className = "kandinsky-tab-close atlas-tab-close";
    close.setAttribute("aria-label", `Close ${title.textContent}`);
    close.tabIndex = -1; // the tab itself takes focus and handles Delete
    close.title = `Close (${keyText("Super+Q")}, Ctrl+W)`;
    close.innerHTML = iconSvg("close");
    close.addEventListener("pointerdown", (e) => e.stopPropagation());
    close.addEventListener("click", (e) => { e.stopPropagation(); void closePanel(p.api); });
    // the middle button closes the tab — without first making it active (which mounted its pane only to close it)
    this.element.addEventListener("pointerdown", (e) => { if (e.button === 1) { e.preventDefault(); e.stopPropagation(); } });
    this.element.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll
    this.element.addEventListener("auxclick", (e) => { if (e.button === 1) void closePanel(p.api); });
    this.element.append(icon, title, close);
    // Let a file from the tree or a Base reach a note in another tab.
    // Leave Dockview's own tab reordering and external drops alone.
    if (spec.kind === "editor" && /\.(md|markdown)$/i.test(spec.path)) {
      let hover: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => { clearTimeout(hover); hover = undefined; };
      this.element.addEventListener("dragover", e => {
        if (!vaultFileDrag(e.dataTransfer) || p.api.isActive || hover !== undefined) return;
        hover = setTimeout(() => {
          hover = undefined;
          if (this.element.isConnected) p.api.setActive();
        }, 450);
      });
      this.element.addEventListener("dragleave", e => {
        if (!(e.relatedTarget instanceof Node && this.element.contains(e.relatedTarget))) cancel();
      });
      this.element.addEventListener("drop", cancel);
      this.off.push(cancel);
    }
    if (spec.kind === "terminal") this.element.addEventListener("dblclick", () => renameTab(p.api, title, spec));
    const sub = p.api.onDidTitleChange((e) => {
      title.textContent = e.title;
      close.setAttribute("aria-label", `Close ${e.title}`);
    });
    this.off.push(() => sub.dispose());
    // dirty flag lives in app state; poll it through a tiny $effect-free watcher
    this.stopDirty = watchDirty(p.api.id, (d) => this.element.classList.toggle("is-dirty", d));
  }
  dispose(): void {
    this.off.forEach((f) => f());
    this.stopDirty?.();
  }
}

/** Inline rename of a tab (terminals): Enter keeps it — also across restarts, via the spec —
 *  Escape cancels, an empty name goes back to the default. */
function renameTab(api: DockviewPanelApi, title: HTMLElement, spec: SpecOf<"terminal">): void {
  const input = document.createElement("input");
  input.className = "kandinsky-tab-rename";
  input.value = api.title ?? "";
  input.setAttribute("aria-label", "Terminal name");
  title.replaceWith(input);
  let done = false;
  // the tab's activation focuses the terminal a frame later: take the focus now and again after
  // it, and only then let a blur (a click elsewhere) commit the name
  input.focus();
  input.select();
  setTimeout(() => {
    if (done) return;
    if (document.activeElement !== input) { input.focus(); input.select(); }
    input.addEventListener("blur", () => finish(true));
  }, 60);
  const finish = (keep: boolean) => {
    if (done) return;
    done = true;
    input.replaceWith(title);
    if (!keep) return;
    const next = { ...spec, title: input.value.trim() || undefined };
    api.updateParameters(next);
    api.setTitle(paneTitle(next));
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // not a shortcut, not vim
    if (e.key === "Enter") finish(true);
    else if (e.key === "Escape") finish(false);
  });
  for (const ev of ["pointerdown", "mousedown", "click", "dblclick"]) input.addEventListener(ev, (e) => e.stopPropagation());
}

/** Document tab actions in the editor header, and the terminal group's new shell button. */
class GroupActions implements IHeaderActionsRenderer {
  readonly element = document.createElement("div");
  private editor: ReturnType<typeof mount> | null = null;
  private subs: { dispose(): void }[] = [];
  private offSettings: (() => void) | null = null;
  init(p: IGroupHeaderProps): void {
    this.element.className = "kandinsky-group-actions";
    const add = document.createElement("button");
    add.className = "icon-btn";
    add.title = "New terminal";
    add.setAttribute("aria-label", "New terminal");
    add.innerHTML = iconSvg("plus", 14);
    add.addEventListener("click", () => open({ kind: "terminal", preset: "shell", n: nextTerminalN() }));
    this.element.append(add);
    const activateGroup = () => p.group.activePanel?.api.setActive();
    const sync = () => {
      const first = p.group.panels[0];
      const main = !!first && panelZone(first) === "main";
      const terminal = !!settings.config?.developer_mode && p.group.panels.some((x) => kindOf(x) === "terminal");
      add.style.display = terminal ? "" : "none";
      this.element.style.display = main || terminal ? "" : "none";
      if (main && !this.editor) {
        this.editor = mount(EditorTabActions, { target: this.element, props: {
          onnew: () => { activateGroup(); void import("./new-thing").then(({ newThing }) => newThing()); },
          recent: () => recentTabItems(p.containerApi, show, (spec) => { activateGroup(); open(spec); }),
        } });
      } else if (!main && this.editor) {
        void unmount(this.editor);
        this.editor = null;
      }
    };
    sync();
    this.offSettings = onSettings(sync);
    this.subs.push(p.containerApi.onDidAddPanel(sync), p.containerApi.onDidRemovePanel(sync), p.containerApi.onDidMovePanel(sync));
  }
  dispose(): void {
    this.offSettings?.();
    this.subs.forEach((s) => s.dispose());
    if (this.editor) void unmount(this.editor);
  }
}

/** With vertical tabs the side column's header is the side panel's row of tools (SideHead.svelte), as on top
 *  of the panel in the left bar; its tabs are hidden (tabs.svelte.ts applyHeaders). Mounted while the group is
 *  the side column. Imported late: the component imports this module. */
class SideHeadActions implements IHeaderActionsRenderer {
  readonly element = document.createElement("div");
  private instance: ReturnType<typeof mount> | null = null;
  private subs: { dispose(): void }[] = [];
  private side = false;
  private loading = false;
  init(p: IGroupHeaderProps): void {
    this.element.className = "kandinsky-side-head";
    const sync = () => {
      this.side = p.group.panels.length > 0 && panelZone(p.group.panels[0]) === "side";
      if (this.side && !this.instance && !this.loading) {
        this.loading = true;
        void import("../components/sidebar/SideHead.svelte").then((m) => { this.loading = false; if (this.side && !this.instance) this.instance = mount(m.default, { target: this.element }); });
      } else if (!this.side && this.instance) { void unmount(this.instance); this.instance = null; }
    };
    sync();
    this.subs.push(p.containerApi.onDidAddPanel(sync), p.containerApi.onDidRemovePanel(sync), p.containerApi.onDidMovePanel(sync));
  }
  dispose(): void { this.side = false; this.subs.forEach((s) => s.dispose()); if (this.instance) void unmount(this.instance); }
}

// Dirty dots: panes call setDirty(); tabs subscribe. Kept outside runes so plain DOM can listen.
const dirtyWatchers = new Map<string, Set<(d: boolean) => void>>();
function watchDirty(id: string, fn: (d: boolean) => void): () => void {
  let set = dirtyWatchers.get(id);
  if (!set) dirtyWatchers.set(id, (set = new Set()));
  set.add(fn);
  fn(!!app.dirty[id]);
  return () => {
    if (set.delete(fn) && !set.size) dirtyWatchers.delete(id);
  };
}
export function setDirty(id: string, dirty: boolean): void {
  const previous = untrack(() => app.dirty);
  if (!!previous[id] === dirty) return;
  const next: Record<string, boolean> = Object.assign(Object.create(null), previous);
  if (dirty) next[id] = true;
  else delete next[id];
  app.dirty = next;
  dirtyWatchers.get(id)?.forEach((fn) => fn(dirty));
}

class Watermark implements IWatermarkRenderer {
  readonly element = document.createElement("div");
  constructor() {
    this.element.className = "kandinsky-watermark";
    this.element.innerHTML = `<div class="kandinsky-watermark-inner"><div class="wm-mark">Kandinsky</div>
      <div class="wm-row"><span>Command palette</span><span class="kbd-group"><kbd>Ctrl</kbd><kbd>K</kbd></span></div>
      <div class="wm-row"><span>Open file</span><span class="kbd-group"><kbd>Ctrl</kbd><kbd>P</kbd></span></div>
      <div class="wm-row"><span>Capture</span><span class="kbd-group"><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>C</kbd></span></div>
      <div class="wm-row"><span>Terminal</span><span class="kbd-group"><kbd>Ctrl</kbd><kbd>\`</kbd></span></div></div>`;
  }
  init(): void {}
}

// the space between groups: cards float 6 px apart; on the paper shape (shape-paper.css) or Notion shell groups are flush and their
// 1 px gap, showing the dock's colour, is the rule between them
const dockTheme = (shape: string) => ({ name: "kandinsky", className: "dockview-theme-kandinsky", gap: shape === "paper" || isNotionShell() ? 1 : 6,
  dndOverlayMounting: "relative" as const, dndPanelOverlay: "group" as const, dndTabIndicator: "line" as const });

export function initDock(el: HTMLElement, components: PaneComponents): DockviewApi {
  const dock = createDockview(el, {
    theme: dockTheme(""),
    createComponent: (o) => new SveltePane(components[o.name as PaneKind] as AnyLoader, o.name as PaneKind),
    createTabComponent: () => new KandinskyTab(),
    defaultTabComponent: "kandinsky",
    createWatermarkComponent: () => new Watermark(),
    createRightHeaderActionComponent: () => new GroupActions(),
    createPrefixHeaderActionComponent: () => new SideHeadActions(),
    scrollbars: "native",
  });
  setDock(dock);
  // Dragging a divider: no text selection anywhere (WebKit selected the whole side panel), and
  // terminals wait for the drop to refit (see Terminal.svelte).
  el.addEventListener("pointerdown", (e) => {
    if (!(e.target as HTMLElement).closest?.(".dv-sash")) return;
    document.body.classList.add("kandinsky-resizing");
    const end = () => {
      document.body.classList.remove("kandinsky-resizing");
      window.getSelection()?.removeAllRanges();
      window.dispatchEvent(new Event("kandinsky-resize-end"));
      window.removeEventListener("pointerup", end, true);
      window.removeEventListener("pointercancel", end, true);
    };
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  }, true);
  // Dockview supplies roving tab focus and drag reordering. Keep our file actions and
  // save-before-close path for both keyboard and pointer commands on the strip.
  const tabAt = (target: EventTarget | null) => {
    const tab = target instanceof Element ? target.closest<HTMLElement>(".document-group .dv-tab") : null;
    const panel = tab?.dataset.tabPanelId && dock.getPanel(tab.dataset.tabPanelId);
    return tab && panel ? { tab, panel } : null;
  };
  el.addEventListener("contextmenu", (e) => {
    const hit = tabAt(e.target);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    const { tab, panel } = hit;
    const spec = panel.params as PaneSpec;
    const pos = tab.getBoundingClientRect();
    const x = e.clientX || pos.left, y = e.clientY || pos.bottom;
    void import("./sidebar.svelte").then(({ tabMenuItems }) => {
      if (!tab.isConnected) return;
      const items = tabMenuItems({ id: panel.id, kind: spec.kind, path: "path" in spec ? spec.path : undefined });
      popMenu({ x, y, items }, () => tab.focus({ preventScroll: true }));
    });
  }, true);
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Delete" && e.key !== "Backspace") return;
    const hit = tabAt(e.target);
    if (!hit || hit.tab !== e.target) return;
    e.preventDefault();
    e.stopPropagation();
    const group = hit.panel.group;
    void closePanel(hit.panel.api).then(() => {
      if (document.activeElement === document.body) group.element.querySelector<HTMLElement>(".dv-active-tab")?.focus();
    });
  }, true);
  // vertical wheel over a tab strip scrolls it sideways (its scrollbar is hidden)
  el.addEventListener("wheel", (e) => {
    const strip = (e.target as HTMLElement).closest?.(".dv-tabs-container");
    if (!strip || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  trackClosedTabs(dock);
  dock.onDidActivePanelChange(reportPanes);
  dock.onDidActivePanelChange((e) => { if (e.panel && editors.has(e.panel.id)) noteEditorActive(e.panel.id); });
  dock.onDidActivePanelChange((e) => { if (e.panel) noteVisit(e.panel); });
  // the other devices hear what this one shows (lib/where: glance mode follows it); a PDF adds its page itself
  dock.onDidActivePanelChange((e) => { const s = e.panel?.params as { path?: unknown } | undefined; if (typeof s?.path === "string" && s.path) for (const f of shownHooks) f(s.path); });
  // a click on the tab of the pane already in front fires no activation: hand it the keys anyway
  el.addEventListener("pointerup", (e) => {
    const tab = (e.target as HTMLElement).closest?.(".dv-tab.dv-active-tab");
    const id = dock.activePanel?.id;
    if (!tab || !id || e.button !== 0) return;
    requestAnimationFrame(() => {
      const a = document.activeElement;
      if (!a || a === document.body || tab.contains(a)) giveKeys(id);
    });
  });
  dock.onDidAddPanel(reportPanes);
  dock.onDidRemovePanel(reportPanes);
  dock.onDidAddPanel(numberTerminals);
  dock.onDidRemovePanel(numberTerminals);
  dock.onDidLayoutChange(noteToolSizes);
  reportPanes();
  let lastPos: string | undefined;
  onSettings(moveSidePanel);
  onWide(moveSidePanel);
  let lastShape = "cards";
  let lastGap = isNotionShell() ? 1 : 6;
  const syncDockTheme = (shape = lastShape) => {
    lastShape = shape;
    const gap = shape === "paper" || isNotionShell() ? 1 : 6;
    if (gap !== lastGap) { lastGap = gap; dock.updateOptions({ theme: dockTheme(shape) }); }
  };
  onSettings((c) => syncDockTheme(c.ui.shape));
  window.addEventListener("kandinsky-layout", () => syncDockTheme());
  onSettings((c) => {
    if (lastPos !== undefined && lastPos !== c.terminal.position) placeTerminalPanel(c.terminal.position);
    lastPos = c.terminal.position;
    constrainTerminal();
  });
  dock.onDidAddPanel((p) => { if (paneZone(kindOf(p)) === "bottom") requestAnimationFrame(constrainTerminal); });
  return dock;
}

// --- the layout as data (lib/workspaces.ts keeps it in files) ------------------------------------

/** Which tabs are open and where, as plain JSON. */
export const currentLayout = (): unknown => getDock()?.toJSON() ?? null;

/** Called after every change of the layout; returns the unsubscribe. */
export function onLayoutChange(fn: () => void): () => void {
  const sub = getDock()?.onDidLayoutChange(fn);
  return () => sub?.dispose();
}

type SavedPanel = { id: string; contentComponent?: string; tabComponent?: string; title?: string; params?: { kind?: string }; renderer?: string };
type SavedNode = { type: string; data: SavedNode[] | { views: string[]; activeView?: string } };
type SavedLayout = { grid?: { root?: SavedNode }; panels?: Record<string, SavedPanel> };

/** An older saved layout brought to today's panes, one step per retired shape. */
export function migrateLayout<T>(layout: T): T {
  const l = layout as SavedLayout | null;
  if (!l?.panels) return layout;
  for (const p of Object.values(l.panels)) if (p.tabComponent === "atlas") p.tabComponent = "kandinsky";
  // Older layouts must never start a retired helper on restore.
  for (const p of Object.values(l.panels)) {
    const s = p.params as PaneSpec | undefined;
    if ((s?.kind === "plugin" && ["solver","antigravity","claude","gemini"].includes(s.id)) ||
        (s?.kind === "terminal" && (/^(?:antigravity|gemini|claude)(?:\/|$)/.test(s.agent??"") ||
        /^agy\b/.test(s.command??"") || s.preset==="claude" && !s.agent && !s.command))) {
      p.contentComponent="research";
      p.params={kind:"research"};
      p.title="Journal";
    }
  }
  keepOnlyTerminalsRendered(l.panels);
  librariesAsPluginPane(l);
  return layout;
}

/** PDFs were saved rendered "always" (in the page while in the background) until 2026-10-23: now only terminals. */
function keepOnlyTerminalsRendered(panels: Record<string, SavedPanel>): void {
  for (const p of Object.values(panels)) if (p.renderer === "always" && p.params?.kind !== "terminal") delete p.renderer;
}

/** The core's Library panes of older layouts — the References pane (`library`), the Libraries page (`libraries`) — as
 *  the one Libraries page, now a plugin's pane (libraries.svelte.ts): one tab, the first one's place kept, the other
 *  dropped (two tabs, two sidebar tiles otherwise). */
function librariesAsPluginPane(l: SavedLayout): void {
  const panels = l.panels;
  if (!panels) return;
  const old = Object.values(panels).filter((p) => p.params?.kind === "library" || p.params?.kind === "libraries");
  if (!old.length) return;
  const spec = librariesSpec();
  const id = paneId(spec);
  const keep = panels[id] ? null : old[0];
  const at = (keep?.params as { at?: string } | undefined)?.at ?? (keep?.params?.kind === "library" ? "references" : undefined);
  for (const p of old) delete panels[p.id];
  if (keep) panels[id] = { ...keep, id, contentComponent: "plugin", title: "Library", params: { ...spec, ...(at ? { anchor: at } : {}) } } as SavedPanel;
  const gone = new Set(old.map((p) => p.id));
  const walk = (n?: SavedNode): void => {
    if (!n) return;
    if (Array.isArray(n.data)) { n.data.forEach(walk); return; }
    const leaf = n.data;
    const was = leaf.activeView;
    leaf.views = [...new Set(leaf.views.map((v) => (keep && v === keep.id ? id : v)))].filter((v) => !gone.has(v) || v === id);
    if (was && gone.has(was)) leaf.activeView = keep && was === keep.id ? id : leaf.views[0];
  };
  walk(l.grid?.root);
}

/** Check the complete graph before Dockview starts unmounting existing panes. */
function usableLayout(layout: SavedLayout): boolean {
  const panels = layout?.panels, root = layout?.grid?.root;
  if (!panels || !root || !Array.isArray(root.data)) return false;
  const seen = new Set<string>();
  const valid = (node: SavedNode, depth: number): boolean => {
    if (!node?.data || depth > 64) return false;
    if (Array.isArray(node.data)) return node.data.every(n => valid(n, depth + 1));
    const { views, activeView } = node.data;
    if (!Array.isArray(views) || (activeView && !views.includes(activeView))) return false;
    for (const id of views) {
      if (typeof id !== "string" || seen.has(id) || !Object.hasOwn(panels, id) || panels[id]?.id !== id) return false;
      seen.add(id);
    }
    return true;
  };
  return valid(root, 0) && seen.size > 0;
}

/** Replace what is open with a saved layout, retaining a usable fallback on error. */
export function applyLayout(layout: unknown): boolean {
  const dock = getDock();
  if (!dock) return false;
  let previous: ReturnType<DockviewApi["toJSON"]> | undefined;
  try {
    const next = migrateLayout(structuredClone(layout)) as Parameters<DockviewApi["fromJSON"]>[0];
    if (!usableLayout(next as SavedLayout)) return false;
    previous = dock.toJSON();
    dock.fromJSON(next);
    for (const g of dock.groups) if (!g.api.isVisible) setContentVisible(g, false);
    // a layout saved before names lost their extension: an automatic "hubbard.md" title reads "hubbard" again
    for (const p of dock.panels) {
      const spec = p.params as PaneSpec | undefined, path = spec && "path" in spec ? spec.path : undefined;
      if (spec && path && p.api.title === basename(path) && paneTitle(spec) !== p.api.title) p.api.setTitle(paneTitle(spec));
    }
    moveSidePanel();
    keepShape();
    window.dispatchEvent(new Event("kandinsky-layout"));
    return true;
  } catch (err) {
    console.warn("[kandinsky] unusable layout", err);
    if (previous) {
      try { dock.fromJSON(previous); } catch { dock.clear(); }
    }
    return false;
  }
}

export function resetLayout(): void {
  getDock()?.clear();
  open({ kind: "today" });
}

// --- opening panes ------------------------------------------------------------------------------

function paneRef(p: { id: string; params?: Record<string, unknown> }): PaneRef {
  const path = p.params?.path;
  // an explorer's path is a vault path only in the vault (an SSH host's /home is not one)
  const inVault = kindOf(p) !== "explorer" || (p.params?.source ?? "vault") === "vault";
  return typeof path === "string" && inVault ? { kind: kindOf(p), path } : { kind: kindOf(p) };
}

function reportPanes(): void {
  const dock = getDock();
  if (dock) setPanes(dock.activePanel ? paneRef(dock.activePanel) : undefined, dock.panels.map(paneRef));
}

/** Show an open pane: its group back if hidden, the pane in front, the keys in it. */
function show(id: string): boolean {
  const p = getDock()?.getPanel(id);
  if (!p) return false;
  reveal(p.group);
  p.api.setActive();
  // already active panes get no activation event, so give them the keys here
  giveKeys(id);
  return true;
}

/** The keys into pane `id`: its own focus function, else its editor's or terminal's. */
function giveKeys(id: string): void {
  const f = paneFocus.get(id);
  if (f) f(); else (editors.get(id) ?? terminals.get(id))?.focus();
}

/** `beside`: not over what is being looked at but next to it — in the other split when there is
 *  one, else in a new one on the right (a PDF and its notes; a draft and its figures). */
export function open(spec: PaneSpec, opts: { activate?: boolean; beside?: boolean } = {}): DockviewPanelApi | null {
  const dock = getDock();
  if (!dock) return null;
  if (spec.kind === "terminal" && settings.config && !settings.config.developer_mode) return null;
  if (spec.kind === "files" && isNotionShell() && !phone.on) {
    window.dispatchEvent(new Event("kandinsky-expand-sidebar"));
    return null;
  }
  if (spec.kind === "search" && spec.q) {
    searchRequest.q = spec.q;
    window.dispatchEvent(new Event("kandinsky-search-replace"));
  }
  const side = sideIdOf(spec);
  if (side && sideInBar()) { showSide(side); return null; } // it lives in the left bar
  if ("path" in spec && spec.path) { rememberFile(spec.path); journalOpen(spec.path); }
  const id = paneId(spec);
  const existing = dock.getPanel(id);
  if (!existing && "path" in spec && spec.path) emitPluginEvent({ type: "file:open", path: spec.path }); // a new tab, not a return to one
  if (existing) {
    if (opts.activate !== false) {
      reveal(existing.group); existing.api.setActive(); paneFocus.get(id)?.();
      // the file asked for again: the tree scrolls back to it (the active file did not change, so nothing else says so)
      if (spec.kind !== "explorer" && "path" in spec && spec.path) window.dispatchEvent(new CustomEvent("kandinsky-active-file", { detail: spec.path }));
    }
    if (spec.kind === "editor" && spec.line !== undefined) {
      const editor = editors.get(id);
      if (editor) editor.gotoLine(spec.line);
      else existing.api.updateParameters({ line: spec.line }); // consumed when the editor finishes loading
    }
    if (spec.kind === "pdf" && spec.page !== undefined) {
      const showPage = pdfPages.get(id);
      const at = { quote: spec.quote, annotation: spec.annotation };
      if (showPage) showPage(spec.page, at);
      else existing.api.updateParameters({ page: spec.page, ...at });
    }
    if (spec.kind === "excalidraw" && spec.page) {
      const showPage = drawingPages.get(id);
      if (showPage) showPage(spec.page);
      else existing.api.updateParameters({ page: spec.page });
    }
    if (spec.kind === "plugin" && spec.anchor) {
      const goTo = pluginAnchors.get(id);
      if (goTo) goTo(spec.anchor);
      else existing.api.updateParameters({ anchor: spec.anchor });
    }
    if (spec.kind === "explorer" && spec.path !== undefined) {
      // the folder asked for goes into the tab's own parameters too: an explorer asleep (unseen a while, hibernate.ts)
      // has no `explorerGo` and wakes from them — it showed the folder it was opened on, not the one asked for
      existing.api.updateParameters({ ...(existing.params ?? {}), ...spec });
      explorerGo.get(id)?.({ source: spec.source, place: spec.place, path: spec.path }, spec.select);
    }
    if (spec.kind === "calendar" && (spec.date !== undefined || spec.view !== undefined)) calendarGo.get(id)?.(spec.date, spec.view);
    return existing.api;
  }
  setOpening(opts.activate === false ? null : id);
  const groupsBefore = dock.groups.length, restoreTools = holdToolSizes();
  const panel = dock.addPanel({
    id,
    component: spec.kind,
    tabComponent: "kandinsky",
    title: paneTitle(spec),
    params: spec,
    // only terminals stay in the page in the background (a shell's screen must keep up); every other pane
    // leaves it — out of layout and of global listeners (pdf.js's selection watch cost every key ~60 ms with
    // 8 PDFs open) — and keeps its place through pane-scroll.ts
    renderer: spec.kind === "terminal" ? "always" : "onlyWhenVisible",
    inactive: opts.activate === false,
    ...((opts.beside && besideActive()) || newestFirst(placement(specZone(spec)))),
  } as AddPanelOptions<PaneSpec>);
  setOpening(null);
  // a new group among the editors takes its room from them, not from the side panel or the terminal
  if (dock.groups.length > groupsBefore && specZone(spec) === "main") restoreTools();
  if (opts.activate !== false && !opts.beside) replaceInGroup(panel);
  // a pane added to a hidden tool panel (a new shell, an SSH session while Ctrl+J hid the terminals) shows it, as
  // asking again for an open one does; added in the background it stays hidden, its always-rendered content too
  if (opts.activate !== false) reveal(panel.group);
  else if (!panel.group.api.isVisible) setContentVisible(panel.group, false);
  return panel.api;
}

/** New tabs on top (`ui.new_tabs_first`): a pane added to an existing group goes first in it — the side list and a
 *  horizontal strip both follow the group's order, and so do drags. A new group (a split) is left as placed. */
function newestFirst(at: Partial<AddPanelOptions>): Partial<AddPanelOptions> {
  const pos = at.position;
  if (!Boolean((settings.config?.ui as { new_tabs_first?: boolean } | undefined)?.new_tabs_first) || !pos || !("referenceGroup" in pos) || pos.direction) return at;
  return { ...at, position: { ...pos, index: 0 } };
}

/** One tab per pane (`ui.one_tab`): the pane just opened in the editor area takes the place of what its group showed —
 *  every other tab there closes, but a terminal, an unsaved or a pinned one. Splits are other groups: untouched. */
function replaceInGroup(panel: IDockviewPanel): void {
  if (!settings.config?.ui.one_tab || panelZone(panel) !== "main") return;
  for (const p of [...panel.group.panels]) {
    const spec = p.params as PaneSpec | undefined;
    if (p.id !== panel.id && spec?.kind !== "terminal" && !app.dirty[p.id] && !tabFacts.pinned(p.id)) p.api.close();
  }
}

// the usage journal (toolsmith miners): one entry per file per 10 s, so tab-hopping is not "use"
const journaled = new Map<string, number>();
function journalOpen(path: string): void {
  const now = Date.now();
  if (now - (journaled.get(path) ?? 0) < 10_000) return;
  // only the last 10 s matter: the older ones go, not one entry per file opened all day
  if (journaled.size >= 200) for (const [p, t] of journaled) if (now - t >= 10_000) journaled.delete(p);
  journaled.set(path, now);
  api.usage({ kind: "open", path });
}

/** Set by the phone app's shell (native-shell.svelte.ts): true when the app opened `path` itself, natively (a native
 *  plugin's side: docs/refactor/REFACTOR-native-plugins.md), so no tab is made here. A hook, not an import: the shell imports the dock. */
let nativeOpener: ((path: string) => boolean) | null = null;
export function setNativeOpener(fn: ((path: string) => boolean) | null): void { nativeOpener = fn; }

/** `path` handed to the phone app's native plugin that opens it (a reader): false off the phone, or none opens it. */
export const openNative = (path: string): boolean => nativeOpener?.(path) ?? false;

/** `anchor`: the link's `#…` (`Chapter 3`), handed to a plugin's pane that shows the file (`kandinsky.anchor`). A PDF's
 *  `line` is its page, which the phone's native reader is handed as `path#page=N` (openPdfAt's form). */
export function openPath(path: string, line?: number, opts: { beside?: boolean; anchor?: string } = {}): void {
  if (openNative(line !== undefined && /\.pdf$/i.test(path) ? `${path}#page=${line}` : path)) return;
  openIntent.path = path;
  openIntent.t = Date.now();
  open(resolveSpec(path, line, opts.anchor), { beside: opts.beside }); // the vault's "Open with… → always", a plugin's claim, else the usual viewer
}

/** A drawing at one of its pages (`[[x.excalidraw#Page 2]]`, `#^frame=…`): the phone app's native Notepad when it
 *  opens drawings (it is handed `path#page`), else the drawing's pane at that page. */
export function openDrawingAt(path: string, page: string, opts: { beside?: boolean } = {}): void {
  if (openNative(`${path}#${page}`)) return;
  open({ kind: "excalidraw", path, page }, opts);
}

/** A PDF at a page (`[[x.pdf#page=3]]`, a mark): the phone app's native reader when it opens PDFs (handed
 *  `path#page=N`, Obsidian's form), else the PDF pane there — `extra` the quote or mark it shows. */
export function openPdfAt(path: string, page: number, extra: { quote?: string; annotation?: string } = {}, opts: { beside?: boolean } = {}): void {
  if (openNative(`${path}#page=${page}`)) return;
  open({ kind: "pdf", path, page, ...extra }, opts);
}

/** A tab put back as it was (the phone app's restored tabs, at the page's start): in the page, behind what is shown —
 *  never a native viewer opened over the screen, never brought to the front over the view the app asked for. */
export function restorePath(path: string): void {
  open(resolveSpec(path), { activate: false });
}

/** Terminals that would read the same ("Claude", "iq"): the first keeps the name, the others get
 *  2, 3… in the order they were opened, so two Claude sessions or two tabs on one host tell apart. */
function numberTerminals(): void {
  const groups = new Map<string, { n: number; api: DockviewPanelApi }[]>();
  for (const p of getDock()?.panels ?? []) {
    const spec = p.params as PaneSpec | undefined;
    if (spec?.kind !== "terminal") continue;
    const base = paneTitle(spec);
    groups.set(base, [...(groups.get(base) ?? []), { n: spec.n, api: p.api }]);
  }
  for (const [base, list] of groups) {
    list.sort((a, b) => a.n - b.n).forEach((t, i) => {
      const want = i === 0 ? base : `${base} ${i + 1}`;
      if (t.api.title !== want) t.api.setTitle(want);
    });
  }
}

/** Bring an open pane to the front by id (its group shown again if hidden) and focus it. */
export function focusPanel(id: string): void { show(id); }

/** Focus an existing pane of a kind (optionally matching a predicate) or create one. */
export function focusOrOpen<K extends PaneKind>(kind: K, make: () => SpecOf<K>, match?: (id: string) => boolean): void {
  const found = getDock()?.panels.find((p) => kindOf(p) === kind && (!match || match(p.id)));
  // a hidden panel (Ctrl+J) must come back: activating alone left Claude invisible (UX audit)
  if (found) { reveal(found.group); found.api.setActive(); }
  else open(make());
}

/** Go to the previous (-1) or next (+1) visited pane; a closed one is reopened. */
/** The history of tabs as a list (roadmap 7.3: "a way to see the history"): pick one to go back to it. */
export function historyList(): void {
  const items = visits().map(({ visit, here, index }) => ({ value: String(index), title: paneTitle(visit.spec), detail: here ? "here" : "path" in visit.spec && visit.spec.path ? shownPath(String(visit.spec.path)) : undefined, icon: paneIcon(visit.spec) }));
  void import("./palette.svelte").then(({ pick }) => pick({
    placeholder: items.length ? "Go back to… (the tabs visited, the latest first)" : "No history yet in this window", tag: "History", icon: "clock",
    items, onpick: (v) => jumpTo(Number(v), (x) => { if (!show(x.id)) open(x.spec); }),
  }));
}

let steppedAt = 0;
/** A step was taken a moment ago (the mouse's side button): the browser's own Back for that same press is not another. */
export const steppedJustNow = (): boolean => Date.now() - steppedAt < 400;
/** Back (-1) / forward (+1): first inside the pane (its own places, lib/pane-nav.ts) — the one under the pointer when
 *  `at` is given (a mouse button, a swipe), else the active one — then to the previous / next pane visited, a closed
 *  one reopened. Whether a step was taken. */
export function navigate(step: -1 | 1, at?: Element | null): boolean {
  steppedAt = Date.now();
  const leaving = getDock()?.activePanel;
  if (offerStep(step, at ?? (leaving ? paneElement(leaving.id) : null))) return true;
  const went = stepHistory(step, leaving?.id, (v) => { if (!show(v.id)) open(v.spec); });
  if (!went) return false;
  travelSign(step < 0, paneTitle(went.visit.spec), went.at, went.of);
  // back closes the tab it leaves, forward opens it again from the history
  if (step < 0 && leaving && leaving.id !== went.visit.id && closesOnBack(leaving)) leaving.api.close();
  return true;
}

/** A document tab (one with a file: never a terminal), nothing unsaved, not pinned, not an app (Home, a plugin's
 *  view): what Back may close. A pane on the side or bottom is not in the history. */
function closesOnBack(p: IDockviewPanel): boolean {
  const spec = p.params as PaneSpec | undefined;
  return !!spec && "path" in spec && !!spec.path && panelZone(p) === "main"
    && !app.dirty[p.id] && !tabFacts.pinned(p.id) && !isApp(p.id, spec);
}

/** Whether back (-1) / forward (+1) has anywhere to go, in the pane (at `at`, else the active one) or between panes —
 *  the swipe sign greys out when not. */
export function canNavigate(step: -1 | 1, at?: Element | null): boolean {
  const active = getDock()?.activePanel;
  return paneCanStep(step, at ?? (active ? paneElement(active.id) : null)) || canStep(step, active?.id);
}

// --- the two tool panels (lib/dock-panels.ts), by key ---------------------------------------------

/** No panel yet → open its first pane; hidden → show and focus; shown → hide. With `whenFocused`
 *  a shown panel is hidden only if the keys are already in it (else they go there). */
function togglePanel(zone: "side" | "bottom", first: () => PaneSpec, whenFocused = false): void {
  const g = zoneGroup(zone);
  if (!g) { open(first()); return; }
  if (g.api.isVisible && (!whenFocused || getDock()?.activeGroup === g)) { hidePanel(g); return; }
  reveal(g);
  g.activePanel?.api.setActive();
}
/** The side panel's name for a pane (a built-in tool's kind, `tool:<type>` for a plugin's), if it is one. */
export function sideIdOf(spec: PaneSpec | undefined): SideId | null {
  if (!spec) return null;
  if (isSideKind(spec.kind)) return spec.kind;
  const t = spec.kind === "block" ? sideToolOf(spec.src) : undefined;
  return t ? toolId(t.type) : null;
}
/** …and back: the pane that shows it beside the editors. */
export function sideSpec(id: SideId): PaneSpec {
  if (!id.startsWith(TOOL)) return { kind: id as SideKind };
  const type = id.slice(TOOL.length);
  const tool = sideTools.find((t) => t.type === type);
  return { kind: "block", src: `type: ${type}\n`, doc: "", title: tool?.title, icon: tool?.icon };
}
/** Shows a side tool where the side panel is: in the left bar, or as a tab of the side column. */
export const openSide = (id: SideId): void => { open(sideSpec(id)); };

const newShell = (): PaneSpec => ({ kind: "terminal", preset: "shell", n: nextTerminalN() });

/** Ctrl+B / Super+B (VS Code): the side panel (files, search, outline, git); in Notion shell toggles the unified sidebar when no side tool is open. */
export const toggleSidePanel = (): void => {
  if (isNotionShell() && !phone.on && !zoneGroup("side")) {
    window.dispatchEvent(new Event("kandinsky-toggle-sidebar"));
    return;
  }
  if (sideInBar()) toggleSide();
  else togglePanel("side", () => ({ kind: "files" }));
};

/** Follows ui.side_panel: the side tools leave the dock for the left bar, or come back to it. */
let sideWasInBar: boolean | undefined;
function moveSidePanel(): void {
  const dock = getDock(), inBar = sideInBar();
  if (!dock) return;
  if (inBar) {
    const docked = dock.panels.filter((p) => panelZone(p) === "side");
    const front = docked.find((p) => p.group.activePanel === p) ?? docked[0];
    if (front) { const id = sideIdOf(front.params as PaneSpec), shown = front.group.api.isVisible; if (id && shown) showSide(id); else sidePanel.visible = false; }
    for (const p of docked) p.api.close();
  } else if (sideWasInBar && sidePanel.visible) open(sideSpec(sidePanel.kind));
  sideWasInBar = inBar;
}
/** Super+J: the terminal panel; the shells keep running while hidden. */
export const toggleTerminalPanel = (): void => togglePanel("bottom", newShell);
/** Ctrl+`: focus the terminal (showing it if hidden); if it already has the keys, hide it. */
export const focusTerminalPanel = (): void => togglePanel("bottom", newShell, true);

// --- closing ------------------------------------------------------------------------------------

export async function closePanel(api: DockviewPanelApi): Promise<void> {
  const park = parkOf(api.id);
  // save first, but never let a slow server keep a tab open (the save goes on; a failure toasts)
  if (park) await Promise.race([park().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
  api.close();
}

export function closeActive(): void {
  const p = getDock()?.activePanel;
  if (p) void closePanel(p.api);
}

export { lastEditorId } from "./registry";

export function activeEditorId(): string | null {
  const p = getDock()?.activePanel;
  return p && editors.has(p.id) ? p.id : null;
}
