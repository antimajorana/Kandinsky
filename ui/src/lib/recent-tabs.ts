import type { DockviewApi } from "dockview-core";
import { api } from "./api";
import { panelZone } from "./dock-instance";
import type { MenuItem } from "./menu";
import { visits } from "./nav-history";
import { paneIcon, paneTitle, type PaneKind, type PaneSpec } from "./panes";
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
// few actual closures independently and in closing order, for this window only.
const closedFiles = new Map<string, PaneSpec>();
export function trackClosedTabs(dock: DockviewApi): void {
  closedFiles.clear();
  dock.onDidAddPanel(p => closedFiles.delete(p.id));
  dock.onDidRemovePanel(p => {
    const spec = p.params as PaneSpec | undefined;
    if (!spec || panelZone(p) !== "main" || !vaultFile(spec)) return;
    closedFiles.delete(p.id);
    closedFiles.set(p.id, spec);
    if (closedFiles.size > 20) closedFiles.delete(closedFiles.keys().next().value!);
  });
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
    const path = vaultFile(spec);
    if (!path) continue;
    closed.push({ label: paneTitle(spec), spec, run: async () => {
      if (show(id)) return;
      const exists = await api.exists(path).catch(() => false);
      if (!exists) return toast("Could not reopen tab", path, "error");
      if (!show(id)) reopen(spec);
    } });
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
