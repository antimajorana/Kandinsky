// Workspace settings (.kandinsky/config.toml via /api/config): loaded at start, reloaded when the
// file changes on disk, applied live (CSS variables, theme, editors, terminals).
import { errText } from "./text";
import { load, loadRaw, save, saveRaw, KEYS } from "./prefs";
import { einkOn, inPhoneApp, setEinkRefresh } from "./eink";
import { applyAccent, phosphorAccent, resolvePalette } from "./palette-colors";
import { setDatePrefs } from "./dates";
import { api, ApiError } from "./api";
import type { PropertiesView, WorkspaceConfig } from "./types";
import { app, paintTheme, toast } from "./state.svelte";
import { deviceChose, deviceLook, lookOf, onDeviceLook, setDeviceLook } from "./device-look.svelte";

export const settings = $state({
  loadError: "",
  config: null as WorkspaceConfig | null,
  /** Every setting's default (marks what you changed, powers Reset). */
  defaults: null as WorkspaceConfig | null,
  schema: null as Record<string, unknown> | null,
  path: ".kandinsky/config.toml",
  /** Detected choices per dotted setting path (fonts, snippet files, themes). */
  suggestions: {} as Record<string, { value: string; label: string }[]>,
});

type Listener = (c: WorkspaceConfig) => void;
const listeners = new Set<Listener>();
/** Called with the config now and on every change; returns an unsubscribe. */
export function onSettings(f: Listener): () => void {
  listeners.add(f);
  if (settings.config) f(settings.config);
  return () => listeners.delete(f);
}

const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: light)") : null;
media?.addEventListener("change", () => settings.config && apply(settings.config));
// the system's reduced motion counts as ui.motion = "instant" (a shortened animation that repeats forever would spin flat out)
const still = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
still?.addEventListener("change", () => settings.config && apply(settings.config));
// ui.contrast = "system": the desktop's "more contrast"
const more = typeof matchMedia === "function" ? matchMedia("(prefers-contrast: more)") : null;
more?.addEventListener("change", () => settings.config && apply(settings.config));

onDeviceLook(() => settings.config && apply(settings.config));

const SHAPE_CHOICE_KEY = "kandinsky.shapeChosen";
const vaultScope = () => (typeof location !== "undefined" ? location.pathname.match(/^\/(?:v\/[^/]+|r\/[^/]+(?:\/v\/[^/]+)?)/)?.[0] ?? "" : "");
const paletteKey = () => `kandinsky.palette:${vaultScope()}`;
// Apply per-vault saved palette (defaulting to Plain) & Paper shape immediately before /api/config resolves (zero startup flash).
if (typeof document !== "undefined") {
  const root = document.documentElement;
  const savedPal = loadRaw(paletteKey());
  root.dataset.palette = resolvePalette(savedPal || root.dataset.palette);
  if (!deviceChose("ui.shape") && !load<string | null>(SHAPE_CHOICE_KEY, null)) root.dataset.shape = "paper";
}

function resolveShape(uiShape: WorkspaceConfig["ui"]["shape"]): WorkspaceConfig["ui"]["shape"] {
  if (deviceChose("ui.shape")) return uiShape;
  const saved = load<string | null>(SHAPE_CHOICE_KEY, null);
  if (saved === "cards" || saved === "paper") return saved;
  if (uiShape === "paper") return "paper";
  if (settings.defaults && uiShape !== settings.defaults.ui.shape) return uiShape;
  return "paper";
}

export function proseFamily(name: string): string {
  const fallback = name === "Georgia" ? "var(--journal-serif)" : name === "Courier New" ? "var(--font-mono)" : "var(--font-ui)";
  return name.trim() ? JSON.stringify(name.trim()) + ", " + fallback : fallback;
}

function apply(c: WorkspaceConfig): void {
  const root = document.documentElement;
  const ui = lookOf(c.ui); // the look: the vault's, or this device's own over it (device-look.svelte.ts)
  // the theme setting decides dark or light ("system": the desktop's); the palette, its colours on either side
  const eink = einkOn(c.ui.eink);
  root.classList.toggle("eink", eink); // tokens.css / base.css: black on white, no motion
  setEinkRefresh(c.ui.eink_refresh); // eink.ts: when the whole screen is refreshed
  setDatePrefs(c.editor.date_format ?? "", c.editor.date_names === "spanish"); // dates.ts: how dates read everywhere
  // the phone app follows the phone (the vault's theme is the desktop's: one vault, several screens) until the
  // phone chooses a theme of its own
  const follows = ui.theme === "system" || (inPhoneApp() && !deviceChose("ui.theme"));
  const theme = eink || (follows ? media?.matches : ui.theme === "light") ? "light" : "dark";
  paintTheme(theme);
  const pal = ((theme === "dark" && ui.palette_dark) || ui.palette) as string | undefined;
  const effectivePalette = resolvePalette(pal);
  root.dataset.palette = effectivePalette; // palettes.css: default Plain (maps legacy "atlas" → "kandinsky")
  saveRaw(paletteKey(), effectivePalette);
  const high = !eink && (ui.contrast === "high" || (ui.contrast === "system" && !!more?.matches));
  if (high) root.dataset.contrast = "high"; // contrast.css
  else delete root.dataset.contrast;
  const effectiveShape = resolveShape(ui.shape);
  root.dataset.shape = effectiveShape; // shape-paper.css: flush Paper layout by default
  app.vimEnabled = c.vim;
  save(KEYS.vim, c.vim);
  const px = (n: number) => `${n}px`;
  const font = (name: string, fallback: string) => (name.trim() ? `"${name.trim()}", ${fallback}` : fallback);
  root.style.setProperty("--ui-scale-set", String(ui.font_size / 14)); // base.css turns it into --ui-scale (larger on a phone)
  root.dataset.motion = eink || still?.matches ? "instant" : c.ui.motion;
  root.dataset.notices = c.ui.notices ?? "bottom-right"; // Toasts.svelte: the corner the notices appear in // base.css: "instant" turns transitions and fades off
  root.style.setProperty("--code-font", font(c.editor.code_font, "var(--font-mono)"));
  root.style.setProperty("--code-size", px(c.editor.code_font_size));
  root.style.setProperty("--prose-font", proseFamily(c.editor.prose_font));
  // Layouts may style the default page. Keep explicit editor choices across themes.
  const defaults = settings.defaults?.editor;
  root.toggleAttribute("data-auto-width", c.editor.prose_width === defaults?.prose_width);
  root.toggleAttribute("data-auto-font", c.editor.prose_font === defaults?.prose_font);
  root.toggleAttribute("data-auto-spacing", c.editor.prose_line_height === defaults?.prose_line_height);
  const defaultProse = settings.defaults?.editor.prose_font_size;
  const prosePx = defaultProse && c.editor.prose_font_size === defaultProse && c.editor.prose_font_size < 16 ? 16 : (c.editor.prose_font_size || 16);
  root.style.setProperty("--prose-size", px(prosePx));
  root.style.setProperty("--editor-size", px(prosePx));
  root.style.setProperty("--prose-line-height", String(c.editor.prose_line_height || 1.68));
  if (c.ui.ui_font.trim()) root.style.setProperty("--font-ui", font(c.ui.ui_font, "ui-sans-serif, system-ui, sans-serif"));
  else root.style.removeProperty("--font-ui");
  // the phone app on Android 12+, Kandinsky's own palette and no accent chosen: the wallpaper's (Material You) — its accent
  // here, its surface for the app's bars below (KandinskyActivity Bridge.wallpaper; "" on older Android or an older app)
  const you = !eink && !high && !ui.accent.trim() && root.dataset.palette === "kandinsky" ? wallpaper(theme === "dark") : null;
  applyAccent(root, high ? phosphorAccent(root, ui.accent.trim(), theme === "light") : ui.accent.trim() || (you?.accent ?? ""));
  root.style.setProperty("--prose-width", c.editor.prose_width ? `${c.editor.prose_width}ch` : "none");
  // the phone app's own bars take the page's background (KandinskyActivity Bridge.paper; an older app has no such call):
  // the palette's own token, not the body's computed colour, which is transparent (read as black) until it is styled
  // with the accent, so the app's home-screen widget is drawn in the vault's palette too
  const shell = nativeLook();
  shell?.paper?.(you?.bars ?? getComputedStyle(root).getPropertyValue("--bg-app").trim());
  shell?.accent?.(getComputedStyle(root).getPropertyValue("--accent").trim());
  // and the whole look, so the app's native screens (its bars' text and icons, Settings, sheets, the readers) are
  // drawn in the page's theme, palette and accent rather than the phone's own light or dark (Look.save)
  if (shell?.look) {
    const css = getComputedStyle(root), tokens: Record<string, string | boolean> = { dark: theme === "dark", system: follows };
    for (const t of NATIVE_TOKENS) tokens[t] = css.getPropertyValue(t).trim();
    shell.look(JSON.stringify(tokens));
  }
  const listenerCfg = c.ui.shape === effectiveShape ? c : { ...c, ui: { ...c.ui, shape: effectiveShape } };
  for (const f of listeners) f(listenerCfg);
}

/** The phone app's side of the look (KandinskyActivity's Bridge; each call missing in an older app). */
interface NativeLook { paper?(css: string): void; accent?(css: string): void; wallpaper?(dark: boolean): string; look?(json: string): void }
/** The tokens the app's Look takes (Look.java TOKENS). */
const NATIVE_TOKENS = ["--bg", "--heading", "--bg-app", "--bg-elev", "--bg-hover", "--border", "--border-strong", "--text", "--text-muted", "--text-faint", "--accent", "--accent-soft", "--accent-fg"];
const nativeLook = () => (globalThis as unknown as { KandinskyNative?: NativeLook }).KandinskyNative;
/** The wallpaper's colours for a dark or light scheme, `#rrggbb` each; null when the app has none to give. */
function wallpaper(dark: boolean): { accent: string; bars: string } | null {
  try {
    const w = JSON.parse(nativeLook()?.wallpaper?.(dark) || "null") as { accent?: string; bars?: string } | null;
    const ok = (x?: string) => !!x && /^#[0-9a-f]{6}$/i.test(x);
    return w && ok(w.accent) && ok(w.bars) ? { accent: w.accent!, bars: w.bars! } : null;
  } catch { return null; }
}

// The last settings seen, per vault (a server keeps several under /v/<name>): with no connection the page
// still opens in its own look (e-ink, theme, fonts) instead of the bare defaults.
const cacheKey = () => `kandinsky.config:${vaultScope()}`;
let configTag = "";
let sequence = 0;

export async function loadSettings(): Promise<void> {
  let d: Awaited<ReturnType<typeof api.config>>;
  const started = ++sequence;
  let tag = "";
  try {
    d = await api.config(value => { tag = value; });
    if (started !== sequence) return;
    save(cacheKey(), d); // full or blocked: only the offline look is lost
  } catch (err) {
    if (started !== sequence) return;
    configTag = "";
    settings.loadError = errText(err) || "The workspace could not be reached.";
    const kept = load<typeof d | null>(cacheKey(), null);
    if (!kept?.config?.ui || !kept.config.editor) throw err;
    if (!settings.config) { settings.config = kept.config; apply(kept.config); } // looks right; writes still need the server
    throw err;
  }
  configTag = tag;
  settings.loadError = "";
  settings.schema = d.schema;
  settings.defaults = d.defaults;
  settings.path = d.path;
  settings.config = d.config;
  apply(d.config);
}

/** Mutate a copy, write it (only changed keys reach the file), apply on success. */
// Writes run one after another, each on the result of the previous: two quick toggles used to
// both start from the same old config, so "on, off" saved "off" twice (found by the UX audit).
let queue: Promise<void> = Promise.resolve();
let writing: Promise<void> | undefined;
/** A reload must see a failed in-flight write, even though the next edit may retry. */
export const pendingSettings = () => writing;
export function updateSettings(mut: (c: WorkspaceConfig) => void, { fresh = false } = {}): Promise<void> {
  const run = queue.then(async () => {
    if (!settings.config || settings.loadError) throw Error("Reload Settings before making changes.");
    let tag = configTag;
    const current = fresh || !tag ? (await api.config(value => { tag = value; })).config : $state.snapshot(settings.config);
    const prevShape = current.ui.shape;
    const next = structuredClone(current) as WorkspaceConfig;
    mut(next);
    try {
      await api.putConfig(next, tag, value => { configTag = value; });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      await loadSettings();
      throw Error("Settings changed in another window. Review the current values and try again.");
    }
    sequence++;
    if (next.ui.shape !== prevShape) save(SHAPE_CHOICE_KEY, next.ui.shape);
    settings.config = next;
    apply(next);
  });
  writing = run;
  queue = run.catch(() => {}).finally(() => { if (writing === run) writing = undefined; });
  return run;
}

/** Settings writes from buttons/keys: failures become a toast instead of an unhandled rejection. */
export function change(label: string, mut: (c: WorkspaceConfig) => void): void {
  updateSettings(mut).catch((err) => toast(`${label}: not saved`, errText(err), "error"));
}
/** Light ↔ dark, for whoever keeps the theme: this device's own look, else the vault. */
export const toggleTheme = () => {
  const next = app.theme === "dark" ? "light" : "dark";
  if (deviceLook.own) setDeviceLook("ui.theme", next);
  else change("Theme", (c) => { c.ui.theme = next; });
};
export const toggleVim = () => change("Vim mode", (c) => { c.vim = !c.vim; });
export const setTerminalPosition = (p: "bottom" | "right") => change("Terminal position", (c) => { c.terminal.position = p; });
export const setPropertiesView = (v: PropertiesView) => change("Properties", (c) => { c.editor.properties = v; });

/** Detected choices (fonts, snippet files, themes) — slow to compute, fetched by Settings only. */
export async function loadSuggestions(): Promise<void> {
  settings.suggestions = await api.configSuggestions();
}
