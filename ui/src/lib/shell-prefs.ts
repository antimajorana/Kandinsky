// The shell's small per-machine choices (the sidebar's width and collapsed state, the left-bar side
// panel's tool and whether it shows) in one file of the vault, `.kandinsky/cache/shell.json`, so the
// desktop app and a browser tab on the same vault agree (docs/guides/SHELL.md). Each part still keeps its
// copy in the browser's storage, but only to draw the first frame where it was; the file wins once
// read. Like the layout, the file is read only when "reopen the last tabs at start" is on.
import { api, ApiError } from "./api";
import { exists } from "./vault-files";

const FILE = ".kandinsky/cache/shell.json";
/** `merge`: how this window's choices go over the file's (another window's) — the whole part by default; a part
 *  keyed by tab (the zoom) gives back the file's keys with only the ones this window touched replaced. */
type Part = {
  get: () => unknown;
  set: (v: Record<string, unknown>) => void;
  merge?: (saved: Record<string, unknown>) => Record<string, unknown>;
  committed?: () => void;
};
const parts = new Map<string, Part>();
let loaded = false;

/** A part of the shell that wants its choices in the file: `get` gives them, `set` takes saved ones. */
export function shellPart(name: string, part: Part): void { parts.set(name, part); }

function parse(text: string): Record<string, unknown> {
  const all: unknown = JSON.parse(text);
  if (!all || typeof all !== "object" || Array.isArray(all)) throw Error("Unreadable shell settings");
  return all as Record<string, unknown>;
}

export async function loadShellPrefs(read = true): Promise<void> {
  try {
    if (read && await exists(FILE)) {
      const all = parse((await api.file(FILE)).text);
      for (const [name, p] of parts) {
        const v = all[name];
        if (!v || typeof v !== "object") continue;
        const saved = v as Record<string, unknown>;
        p.set(dirty.has(name) && p.merge ? p.merge(saved) : saved);
      }
    }
  } catch { /* keep this window's defaults and leave the unreadable file intact */ }
  loaded = true;
  for (const name of dirty) saveShellPrefs(name);
}

let t: ReturnType<typeof setTimeout> | undefined;
/** The parts changed here since the last write. */
const dirty = new Set<string>();
let writes = Promise.resolve();
/** Write the parts this window changed a moment after the change (never before the file was read: that would erase
 *  it). Read-modify-write: a second window or a browser tab on the vault writing its sidebar used to write its own
 *  idea of every other part too — the zoom of tabs it never had went back to 100 % at the next start. */
export function saveShellPrefs(part?: string): void {
  // The sidebar is interactive before the vault responds. Keep the specific
  // changes we can merge, then write once the initial read has finished.
  if (!loaded) {
    if (part && parts.get(part)?.merge) dirty.add(part);
    return;
  }
  if (part) dirty.add(part);
  else for (const name of parts.keys()) dirty.add(name);
  clearTimeout(t);
  t = setTimeout(() => {
    writes = writes.then(write).catch(e => console.warn("[kandinsky] shell prefs not saved", e));
  }, 400);
}

async function write(): Promise<void> {
  const names = [...dirty];
  if (!names.length) return;
  dirty.clear();
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const doc = await exists(FILE) ? await api.editorFile(FILE) : null;
        const all = doc ? parse(doc.text) : {};
        const before = JSON.stringify(all);
        for (const [name, p] of parts) {
          if (!names.includes(name) && name in all) continue;
          const saved = all[name];
          all[name] = p.merge && saved && typeof saved === "object" ? p.merge(saved as Record<string, unknown>) : p.get();
        }
        if (JSON.stringify(all) !== before) {
          const text = JSON.stringify(all, null, 1);
          const result = doc ? await api.putFile(FILE, text, doc.mtime, false, false, false, {
            ifMatch: doc.tag, onTag: () => {},
          }) : await api.createFile(FILE, text);
          if (!result.written) continue;
        }
        for (const name of names) if (!dirty.has(name)) parts.get(name)?.committed?.();
        return;
      } catch (e) {
        // A competing window got there first. Reapply only this window's
        // changed parts to its version, including any newly saved zoom levels.
        if (!(e instanceof ApiError && (e.status === 409 || e.status === 404))) throw e;
      }
    }
    throw Error("Shell settings changed in another window");
  } catch (e) {
    for (const name of names) dirty.add(name);
    throw e;
  }
}
