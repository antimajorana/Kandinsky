// The look this screen keeps for itself, over the vault's `[ui]`. One vault is opened on a desktop, a phone and an
// e-ink tablet, and its settings file travels with it: a black scheme chosen for one screen would reach them all.
// With "own" on, the look's settings (LOOK_PATHS) are read and written here, in this browser's storage, and the
// vault's stay as they are; a setting never changed here still follows the vault's.
import { load, save } from "./prefs";
import { themeAccent } from "./palette-colors";
import type { WorkspaceConfig } from "./types";

type Ui = WorkspaceConfig["ui"];
/** The settings that are a screen's look. Settings → Appearance draws them from here when the device keeps its own. */
export const LOOK_PATHS = ["ui.theme", "ui.palette", "ui.palette_dark", "ui.contrast", "ui.shape", "ui.accent", "ui.font_size"] as const;
const LOOK_KEYS = LOOK_PATHS.map((p) => p.slice(3)) as (keyof Ui)[];
const KEY = "kandinsky.device-look.v1";

interface Kept { own: boolean; ui: Partial<Ui>; tint?: boolean }
const kept = load<Kept>(KEY, { own: false, ui: {} });
export const deviceLook = $state<Kept>({ own: kept?.own === true, ui: kept?.ui && typeof kept.ui === "object" ? kept.ui : {}, tint: kept?.tint === true });

// Desktop spacing is a property of the screen. A compact sidebar must never shrink a phone's touch targets.
const DENSITY = "kandinsky.compact-navigation";
const FOCUS = "kandinsky.focus-single-pane";
const WORKSPACE = "kandinsky.workspace-theme";
export const workspaceThemes = [
  {id: "kandinsky", name: "Kandinsky", hint: "Book-style headings and a balanced writing column."},
  {id: "notion", name: "Notion", hint: "A spacious, sans-serif page with underlined tabs."},
  {id: "obsidian", name: "Obsidian", hint: "Wider notes, rounded tabs and a file selection marker."},
  {id: "folio", name: "Folio", hint: "A narrow reading column with serif text and quiet tabs."},
] as const;
export type WorkspaceTheme = (typeof workspaceThemes)[number]["id"];
const savedTheme = load<string>(WORKSPACE, "");
export const navigation = $state({
  theme: workspaceThemes.find(t => t.id === savedTheme)?.id ?? "kandinsky",
  compact: load<boolean>(DENSITY, false) === true,
  singlePane: load<boolean>(FOCUS, false) === true,
});
function drawTheme() {
  if (typeof document !== "undefined") document.documentElement.dataset.workspaceTheme = navigation.theme;
}
drawTheme();
export function setWorkspaceTheme(id: WorkspaceTheme) {
  navigation.theme = id;
  save(WORKSPACE, id);
  drawTheme();
  window.dispatchEvent(new Event("kandinsky-layout"));
}
export function setSinglePaneFocus(on: boolean): void {
  navigation.singlePane = on;
  save(FOCUS, on);
}
function drawDensity(): void {
  if (typeof document !== "undefined") document.documentElement.classList.toggle("compact-navigation", navigation.compact);
}
drawDensity();
export function setCompactNavigation(on: boolean): void {
  navigation.compact = on;
  drawDensity();
  save(DENSITY, on);
}

let changed: () => void = () => {};
/** settings.svelte.ts: called after every change here, to draw the look again. */
export function onDeviceLook(f: () => void): void { changed = f; }
function keep(): void {
  save(KEY, $state.snapshot(deviceLook));
  changed();
}

/** Whether `path` is kept by this device now (Settings reads and writes it here instead of the vault's file). */
export const deviceKeeps = (path: string): boolean => deviceLook.own && (LOOK_PATHS as readonly string[]).includes(path);
/** Whether this device chose `path` itself (it shows as modified; reset gives it back to the vault). */
export const deviceChose = (path: string): boolean => deviceKeeps(path) && path.slice(3) in deviceLook.ui;

/** The vault's `[ui]` as this device draws it. */
export function lookOf(ui: Ui): Ui {
  if (!deviceLook.own) return ui;
  const out = { ...ui } as Record<string, unknown>;
  for (const k of LOOK_KEYS) if (k in deviceLook.ui) out[k] = (deviceLook.ui as Record<string, unknown>)[k];
  if (deviceLook.tint && deviceLook.ui.accent) {
    const light = out.theme === "system" ? matchMedia("(prefers-color-scheme: light)").matches : out.theme === "light";
    out.accent = themeAccent(deviceLook.ui.accent, light);
  }
  return out as Ui;
}

/** Turns the device's own look on or off. What it chose is kept while off, so on again brings it back. */
export function setOwnLook(on: boolean): void {
  deviceLook.own = on;
  keep();
}
export function setDeviceLook(path: string, value: unknown): void {
  if (path === "ui.accent") deviceLook.tint = false;
  (deviceLook.ui as Record<string, unknown>)[path.slice(3)] = value;
  keep();
}
/** Apply related colours together so the window is repainted only once. */
export function setDeviceColours(colours: Pick<Ui, "theme" | "palette" | "palette_dark" | "accent">): void {
  deviceLook.tint = false;
  Object.assign(deviceLook.ui, colours);
  keep();
}
/** Back to the vault's value. */
export function resetDeviceLook(path: string): void {
  if (path === "ui.accent") deviceLook.tint = false;
  delete (deviceLook.ui as Record<string, unknown>)[path.slice(3)];
  keep();
}

export type DesktopLook = { layout: WorkspaceTheme; compact: boolean; look: Kept };
export function desktopLook(): DesktopLook {
  return { layout: navigation.theme, compact: navigation.compact, look: $state.snapshot(deviceLook) };
}

/** Repaint once, after all device preferences have been written. On a
 * storage failure leave the current session and previous look intact. */
export function applyDesktopLook(next: DesktopLook, expected?: DesktopLook): void {
  const keys = [WORKSPACE, DENSITY, KEY];
  const values = [next.layout, next.compact, next.look];
  const before = keys.map(k => localStorage.getItem(k));
  if (expected) {
    const saved = [expected.layout, expected.compact, expected.look];
    if (JSON.stringify(desktopLook()) !== JSON.stringify(expected) ||
        saved.some((v, i) => JSON.stringify(v) !== before[i])) {
      throw Error("Your appearance has changed since this theme was applied.");
    }
  }
  let written = 0;
  try {
    for (const key of keys) {
      localStorage.setItem(key, JSON.stringify(values[written]));
      written++;
    }
  } catch {
    while (written > 0) {
      const i = --written;
      if (before[i] === null) localStorage.removeItem(keys[i]);
      else localStorage.setItem(keys[i], before[i]);
    }
    throw Error("Couldn’t save this look. Check device storage and try again.");
  }
  navigation.theme = next.layout;
  navigation.compact = next.compact;
  Object.assign(deviceLook, next.look);
  drawTheme();
  drawDensity();
  changed();
  window.dispatchEvent(new Event("kandinsky-layout"));
}
