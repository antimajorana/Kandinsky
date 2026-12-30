import type { DockviewApi } from "dockview-core";
import { api } from "./api";
import { panelZone } from "./dock-instance";
import type { MenuItem } from "./menu";
import { visits } from "./nav-history";
import { paneIcon, paneId, paneTitle, type PaneKind, type PaneSpec } from "./panes";
import { saveShellPrefs, shellPart } from "./shell-prefs";
import { resolveInVault } from "./paths";
import { toast } from "./state.svelte";

type Row = { label: string; spec: PaneSpec; run: () => void };

const fileViewers = new Set<PaneKind>(["editor", "pdf", "image", "table", "base", "page", "notebook", "excalidraw", "canvas"]);

/** Closed entries reopen local files through their original built-in viewer. */
function vaultFile(spec: PaneSpec): string | undefined {
  if (!fileViewers.has(spec.kind) || !("path" in spec)) return;
  const { path } = spec;
  if (path && !/^[a-z]:|[\\\0]/i.test(path) && resolveInVault(path) === path) return path;
}

function detail(spec: PaneSpec): string | undefined {
  if ("path" in spec && spec.path) return spec.path;
  if (spec.kind === "web") return spec.url;
  if (spec.kind === "plugin") return spec.arg;
}

// Back/forward navigation drops the forward branch on a new visit. Keep the last
// few actual closures independently and in closing order, per vault.
const closedFiles = new Map<string, PaneSpec>();
shellPart("closedTabs", {
  get: () => ({ files: [...closedFiles.values()].map(spec => ({kind:spec.kind, path:vaultFile(spec)})) }),
  set: ({files}) => {
    if (!Array.isArray(files)) return;
    closedFiles.clear();
    for (const entry of files.slice(-20)) {
      if (typeof entry?.path !== "string" || !vaultFile(entry)) continue;
      const spec = {kind:entry.kind, path:entry.path} as PaneSpec;
      closedFiles.set(paneId(spec), spec);
    }
  },
});

export function clearClosedTabs(): void {
  closedFiles.clear();
  saveShellPrefs("closedTabs");
  toast("Recently closed files cleared");
}

function forgetClosed(id: string): void {
  if (closedFiles.delete(id)) saveShellPrefs("closedTabs");
}

export function trackClosedTabs(dock: DockviewApi): void {
  closedFiles.clear();
  dock.onDidAddPanel(p => forgetClosed(p.id));
  dock.onDidRemovePanel(p => {
    const spec = p.params as PaneSpec | undefined;
    if (!spec || panelZone(p) !== "main" || !vaultFile(spec)) return;
    closedFiles.delete(p.id);
    closedFiles.set(p.id, spec);
    if (closedFiles.size > 20) closedFiles.delete(closedFiles.keys().next().value!);
    saveShellPrefs("closedTabs");
  });
}

async function reopenFile(id: string, spec: PaneSpec, show: (id: string) => boolean, reopen: (spec: PaneSpec) => void) {
  const path = vaultFile(spec);
  if (!path || show(id)) return;
  try {
    if (!await api.exists(path)) {
      forgetClosed(id);
      return toast("File no longer exists", path, "error");
    }
    if (!show(id)) reopen(spec);
  } catch { toast("Could not check the file. Try again.", path, "error"); }
}

export function reopenLastTab(reopen: (spec: PaneSpec) => void): void {
  const last = [...closedFiles].at(-1);
  if (!last) return toast("No recently closed files");
  void reopenFile(last[0], last[1], () => false, reopen);
}

export function recentTabItems(dock: DockviewApi, show: (id: string) => boolean, reopen: (spec: PaneSpec) => void): MenuItem[] {
  const panels = new Map(dock.panels.filter((p) => p.params?.kind && panelZone(p) === "main").map(p => [p.id, p]));
  const opened: Row[] = [];
  const order = new Set([dock.activePanel?.id ?? "", ...visits().map(({ visit }) => visit.id), ...panels.keys()]);
  for (const id of order) {
    const panel = panels.get(id);
    if (!panel) continue;
    const spec = panel.params as PaneSpec;
    opened.push({ label: panel.title ?? paneTitle(spec), spec, run: () => show(id) });
  }

  const closed: Row[] = [];
  for (const [id, spec] of [...closedFiles].reverse()) {
    if (panels.has(id)) continue;
    closed.push({ label: paneTitle(spec), spec, run: () => void reopenFile(id, spec, show, reopen) });
  }

  const counts = new Map<string, number>();
  for (const { label } of [...opened, ...closed]) counts.set(label, (counts.get(label) ?? 0) + 1);
  const item = ({ label, spec, run }: Row): MenuItem => ({
    label, icon: paneIcon(spec), run,
    detail: (counts.get(label) ?? 0) > 1 ? detail(spec) : undefined,
  });
  const items: MenuItem[] = [];
  if (opened.length) items.push({ info: "Open tabs" }, ...opened.map(item));
  if (opened.length && closed.length) items.push("sep");
  if (closed.length) items.push({ info: "Recently closed" }, ...closed.map(item));
  return items.length ? items : [{ info: "No recent tabs" }];
}
