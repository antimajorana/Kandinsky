// Notecraft-inspired custom folder colors (`.kandinsky/folder-colors.json`) + lightweight per-note `icon:`
// frontmatter cache for the unified Notion-style vault page tree. Keeps Markdown syntax 100% untouched.
import { SvelteMap } from "svelte/reactivity";
import { untrack } from "svelte";
import { api } from "./api";
import { folderTint, type FolderTint } from "./oracle-explorer.svelte";
import { reloadOnChange } from "./reload-on-change";
import { readText } from "./vault-files";
import { on, touches } from "./bus";

export const FOLDER_COLORS_FILE = ".kandinsky/folder-colors.json";

export type FolderColorId =
  | "cobalt"
  | "viridian"
  | "ochre"
  | "vermilion"
  | "amber"
  | "mauve"
  | "cyan";

export interface FolderColorChoice {
  id: FolderColorId;
  label: string;
  cssVar: string;
}

export const FOLDER_COLOR_PALETTE: readonly FolderColorChoice[] = [
  { id: "cobalt", label: "Ultramarine Cobalt", cssVar: "var(--accent)" },
  { id: "viridian", label: "Viridian Teal", cssVar: "var(--green)" },
  { id: "ochre", label: "Cadmium Ochre", cssVar: "var(--yellow)" },
  { id: "vermilion", label: "Vermilion Red", cssVar: "var(--red)" },
  { id: "amber", label: "Weimar Amber", cssVar: "var(--orange)" },
  { id: "mauve", label: "Cosmic Mauve", cssVar: "var(--purple)" },
  { id: "cyan", label: "Horizon Cyan", cssVar: "var(--cyan)" },
];

const COLOR_MAP = new Map<string, string>(FOLDER_COLOR_PALETTE.map((c) => [c.id, c.cssVar]));

const customColors = new SvelteMap<string, FolderColorId>();
let knownJson = "";
let initialized = false;

function normPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

async function loadFolderColors(): Promise<void> {
  try {
    const text = await readText(FOLDER_COLORS_FILE);
    if (text === null) {
      if (knownJson !== "") {
        knownJson = "";
        customColors.clear();
      }
      return;
    }
    if (text === knownJson) return;
    const parsed = JSON.parse(text) as Record<string, unknown>;
    knownJson = text;
    customColors.clear();
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string" && COLOR_MAP.has(v)) {
          customColors.set(normPath(k), v as FolderColorId);
        }
      }
    }
  } catch {
    /* ignore malformed file */
  }
}

export function initFolderColors(): () => void {
  if (!initialized) {
    initialized = true;
    void loadFolderColors();
  }
  const offReload = reloadOnChange(() => void loadFolderColors(), {
    wait: 100,
    wants: (p) => normPath(p) === FOLDER_COLORS_FILE,
  });
  const offFs = on("fs", (e) => {
    if (!e.paths.length) {
      noteIcons.clear();
      pendingIcons.clear();
      refreshPending++;
      return;
    }
    for (const p of e.paths) {
      const np = normPath(p);
      if (touches([np], (x) => /\.(md|markdown)$/i.test(x))) {
        if (pendingIcons.delete(np)) refreshPending++;
        noteIcons.delete(np);
      }
    }
  });
  return () => {
    offReload();
    offFs();
  };
}

export function getCustomFolderColor(path: string): FolderColorId | null {
  return customColors.get(normPath(path)) ?? null;
}

export async function setCustomFolderColor(path: string, color: FolderColorId | null): Promise<void> {
  const np = normPath(path);
  if (!np) return;
  if (color) customColors.set(np, color);
  else customColors.delete(np);
  const obj: Record<string, FolderColorId> = {};
  for (const [k, v] of [...customColors.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    obj[k] = v;
  }
  const next = JSON.stringify(obj, null, 2) + "\n";
  knownJson = next;
  await api.putFile(FOLDER_COLORS_FILE, next);
}

/** Custom folder tint (exact folder or closest ancestor in `.kandinsky/folder-colors.json`), else semantic Bauhaus default. */
export function resolveFolderTint(path: string | undefined): FolderTint | null {
  if (!path) return null;
  const np = normPath(path);
  let cur = np;
  while (cur) {
    const id = customColors.get(cur);
    if (id) {
      const css = COLOR_MAP.get(id);
      if (css) return { color: css, dot: css };
    }
    const slash = cur.lastIndexOf("/");
    cur = slash > 0 ? cur.slice(0, slash) : "";
  }
  return folderTint(np);
}

// --- Lightweight per-note `icon:` frontmatter cache ------------------------------------------------

const noteIcons = new SvelteMap<string, string>(); // "" means checked & none
const pendingIcons = new Map<string, symbol>();
let refreshPending = $state(0);
const ICON_LIMIT = 2048;
// Leave connections available for opening and saving notes. The next
// visible rows get a turn when a pending lookup updates the reactive cache.
const ICON_READS = 3;
const HEADER_BYTES = 16 * 1024;

function cacheIcon(path: string, value: string) {
  untrack(() => {
    if (noteIcons.size >= ICON_LIMIT && !noteIcons.has(path)) {
      const oldest = noteIcons.keys().next().value;
      if (oldest !== undefined) noteIcons.delete(oldest);
    }
    noteIcons.set(path, value);
  });
}

async function loadIcon(path: string, size?: number) {
  if (size === undefined || size > HEADER_BYTES) {
    const { text, whole } = await api.rawHead(path, HEADER_BYTES);
    // A very long YAML header still needs its closing marker.
    if (whole || !/^---\r?\n/.test(text) || /\n(?:---|\.\.\.)\r?\n/.test(text)) return extractFrontmatterIcon(text);
  }
  // A tree row is already a known file. Avoid an existence probe on each read.
  return extractFrontmatterIcon((await api.file(path)).text);
}

export function extractFrontmatterIcon(text: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?:\r?\n|$)/.exec(text);
  if (!m) return "";
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^icon\s*:\s*(.+)$/.exec(line);
    if (kv) {
      return kv[1].trim().replace(/^["']|["']$/g, "").trim().slice(0, 12);
    }
  }
  return "";
}

export function setCachedNoteIcon(path: string, icon: string | null | undefined): void {
  const np = normPath(path);
  if (!np) return;
  pendingIcons.delete(np);
  cacheIcon(np, (icon ?? "").trim());
}

/** Reactive lookup of a Markdown note's `icon:` frontmatter property for tree rows. */
export function getNoteIcon(path: string, load = true, size?: number): string | null {
  if (!/\.(md|markdown)$/i.test(path)) return null;
  const np = normPath(path);
  const cached = noteIcons.get(np);
  if (cached !== undefined) return cached || null;
  // An in-flight first read has no map entry to invalidate on a file change.
  void refreshPending;
  if (load && !pendingIcons.has(np) && pendingIcons.size < ICON_READS) {
    const token = Symbol();
    pendingIcons.set(np, token);
    void loadIcon(np, size).catch(() => "").then(icon => {
      if (pendingIcons.get(np) !== token) return;
      pendingIcons.delete(np);
      cacheIcon(np, icon);
    });
  }
  return null;
}
