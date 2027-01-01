// A theme file describes a look. It carries no CSS, fonts, scripts, paths or
// vault-specific settings. Use the same decoder for disk and device storage.
import type { Palette } from "./gen/Palette";
import type { Shape } from "./gen/Shape";
import type { Theme } from "./gen/Theme";
import { applyDesktopLook, desktopLook, deviceLook, workspaceThemes, type DesktopLook, type WorkspaceTheme } from "./device-look.svelte";
import { inPhoneApp } from "./eink";
import { updateSettings } from "./settings.svelte";
import type { WorkspaceConfig } from "./types";

const key = "kandinsky.custom-themes.v1";
const limit = 32;
export const maxFileSize = 4096;
export const schemes = {
  plain: "Plain", graphite: "Graphite", ink: "Warm paper", sage: "Sage", midnight: "Midnight", kandinsky: "Kandinsky",
  clay: "Clay", sea: "Sea", dusk: "Dusk", phosphor: "Phosphor", rose: "Rose", honey: "Honey", slate: "Slate",
  forest: "Forest", coffee: "Coffee", ember: "Ember", glacier: "Glacier", sand: "Sand",
} satisfies Record<Palette, string>;

export interface CustomTheme {
  format: "kandinsky-theme";
  version: 1;
  name: string;
  layout: WorkspaceTheme;
  mode: Theme;
  palette: Palette;
  night: Palette | null;
  accent: string;
  shape: Shape;
  compact: boolean;
}

export function checkedTheme(data: unknown): CustomTheme {
  const d = data as Partial<CustomTheme> | null;
  if (!d || d.format !== "kandinsky-theme" || d.version !== 1 || Object.keys(d).length !== 10 ||
      !d.layout || !workspaceThemes.some(t => t.id === d.layout) ||
      !(d.mode === "light" || d.mode === "dark" || d.mode === "system") ||
      !(d.shape === "paper" || d.shape === "cards") || typeof d.compact !== "boolean" ||
      typeof d.palette !== "string" || !Object.hasOwn(schemes, d.palette) ||
      !(d.night === null || (typeof d.night === "string" && Object.hasOwn(schemes, d.night))) ||
      typeof d.accent !== "string" || (d.accent !== "" && !/^#[0-9a-f]{6}$/i.test(d.accent))) {
    throw Error("Choose a Kandinsky theme JSON file with supported settings.");
  }
  const name = typeof d.name === "string" ? d.name.normalize("NFC").trim() : "";
  if (!name || name.length > 48 || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
    throw Error("Use a theme name with 1 to 48 printable characters.");
  }
  return { format: d.format, version: d.version, name, layout: d.layout, mode: d.mode, palette: d.palette,
    night: d.night, accent: d.accent.toLowerCase(), shape: d.shape, compact: d.compact };
}

export function readThemes(): CustomTheme[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return [];
    if (raw.length > limit * maxFileSize) throw Error();
    const records: unknown = JSON.parse(raw);
    if (!Array.isArray(records) || records.length > limit) throw Error();
    return records.map(checkedTheme);
  } catch {
    throw Error("Couldn’t load your saved themes. Your originals are untouched.");
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Check for changes by other windows before updating or removing a saved theme.
export async function saveTheme(selected: CustomTheme | undefined, draft: CustomTheme | null) {
  function commit() {
    const list = readThemes();
    const index = selected ? list.findIndex(t => same(t, selected)) : -1;
    if (selected && index < 0) throw Error("This theme changed in another window. Reopen My themes to review it.");
    if (!draft) {
      if (index >= 0) list.splice(index, 1);
    } else {
      const entry = checkedTheme(draft);
      if (list.some((item, i) => i !== index && item.name.toLowerCase() === entry.name.toLowerCase())) {
        throw Error("You already have a theme with this name. Choose a different name.");
      }
      if (index >= 0) list[index] = entry;
      else list.push(entry);
      if (list.length > limit) throw Error("You can keep 32 themes. Remove one to make room.");
    }
    try { localStorage.setItem(key, JSON.stringify(list)); }
    catch { throw Error("Couldn’t save your themes. Check storage permissions and free space."); }
    return list;
  }
  return navigator.locks ? navigator.locks.request(key, commit) : commit();
}

export type ThemeScope = "device" | "vault";
const coloursOf = ({ theme, palette, palette_dark, accent }: WorkspaceConfig["ui"]) =>
  ({ theme, palette, palette_dark: palette_dark ?? null, accent });

export async function useTheme(theme: CustomTheme, scope: ThemeScope) {
  const colours = { theme: theme.mode, palette: theme.palette, palette_dark: theme.night, accent: theme.accent };
  if (scope === "vault") {
    let previous: ReturnType<typeof coloursOf> | undefined;
    // The device-own switch and the native phone's system mode can both mask vault colours.
    await updateSettings(c => {
      if (deviceLook.own || inPhoneApp()) throw Error("Turn off the device look in Appearance to apply colours to this vault.");
      if (c.ui.obsidian_theme) throw Error("Choose the workspace palette before applying a theme.");
      previous = coloursOf(c.ui);
      Object.assign(c.ui, colours);
    }, { fresh: true });
    return () => updateSettings(c => {
      if (!previous || !same(coloursOf(c.ui), colours)) {
        throw Error("This vault’s colours have changed since the theme was applied.");
      }
      Object.assign(c.ui, previous);
    }, { fresh: true });
  }

  const previous = desktopLook();
  const next: DesktopLook = {
    layout: theme.layout, compact: theme.compact,
    look: { own: true, ui: { ...previous.look.ui, ...colours, shape: theme.shape }, tint: !!theme.accent },
  };
  applyDesktopLook(next);
  // The saved preferences also guard against a stale Undo from another window.
  return () => applyDesktopLook(previous, next);
}
