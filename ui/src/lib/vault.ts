// Obsidian link resolution for the UI: one list of every workspace file (GET /api/files), refreshed
// on file events, so `[[note]]` and `![[pic.png]]` resolve synchronously while rendering.
// Same rules as the core's links.rs: explicit path (from the root for wikilinks, from the note for
// markdown links), then by file name — same folder first, then the shortest path.
import { dirOf, basename, resolveRel, resolveInVault } from "./paths";
import { isAgentFile } from "./agent-files";
import { api } from "./api";
import { isBookkeeping, on } from "./bus";
import { writable } from "svelte/store";

let all = new Set<string>();
// Most names are unique. Allocate a bucket only for collisions, including
// case-only differences, and collapse it again after a file moves away.
type Names = Map<string, string | string[]>;
let byName: Names = new Map();
let loading: Promise<void> | null = null;
let updating = 0;
const listeners = new Set<() => void>();

const nameOf = (f: string) => basename(f).toLowerCase();
export const indexProgress = writable<{ done: number; total: number } | "failed" | null>(null);

function add(f: string, paths = all, names = byName): void {
  if (paths.has(f)) return;
  paths.add(f);
  const key = nameOf(f);
  const list = names.get(key);
  if (list === undefined) names.set(key, f);
  else if (typeof list === "string") names.set(key, [list, f]);
  else list.push(f);
}
function remove(f: string): void {
  if (!all.delete(f)) return;
  const key = nameOf(f);
  const list = byName.get(key);
  if (!Array.isArray(list)) { byName.delete(key); return; }
  const i = list.indexOf(f);
  if (i !== -1) list.splice(i, 1);
  if (list.length === 1) byName.set(key, list[0]);
}

/** Load (or reload) the file list; listeners re-render whatever resolved against the old one. */
async function fullIndex(): Promise<void> {
  indexProgress.set({ done: 0, total: 0 });
  try {
    const files = await api.files();
    if (!Array.isArray(files)) throw Error("The vault did not return a file list.");
    const paths = new Set<string>(), names: Names = new Map();
    // Keep resolving against the previous snapshot until both lookups are complete.
    // Yield to painting and keystrokes between batches, even on a slow phone.
    let slice = performance.now();
    for (let i = 0; i < files.length; i++) {
      add(files[i], paths, names);
      if ((i + 1) % 512 === 0 && performance.now() - slice > 8) {
        indexProgress.set({ done: i + 1, total: files.length });
        await new Promise<void>((resume) => setTimeout(resume, 0));
        slice = performance.now();
      }
    }
    all = paths;
    byName = names;
    indexProgress.set(null);
  } catch {
    indexProgress.set("failed");
  }
  listeners.forEach((fn) => fn());
}

// Keep deltas behind in-flight listings. A slow directory answer must never be
// applied on top of a newer snapshot after a rename, deletion or manual refresh.
function enqueue(work: () => Promise<void>): Promise<void> {
  updating++;
  const task = loading ? loading.then(work, work) : work();
  loading = task.finally(() => { updating--; });
  return loading;
}
export const refreshVault = (): Promise<void> => enqueue(fullIndex);
export const vaultReady = (): Promise<void> => loading ?? refreshVault();
/** Every file of the vault, from the live index (no request once it is loaded): for pickers and one-off scans. */
export const listVault = (): Promise<string[]> => vaultReady().then(() => [...all]);
/** Every file of the vault, as last listed (after `vaultReady`). */
export const vaultFiles = (): ReadonlySet<string> => all;
export function onVaultChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

/** Calls `fn` (debounced by `wait` ms) when files appear, go or move — not when a known file is only rewritten,
 *  which is every autosave. Removals come as `gone` (the paths are still known when their `fs` arrives); an `fs`
 *  with no paths means "anything may have changed". Returns the unsubscribe. */
export function onFilesAddedOrRemoved(fn: () => void, wait: number): () => void {
  void vaultReady(); // "known" means in the index: loaded even when no note asked for it yet
  return whenAddedOrRemoved(fn, wait);
}
function whenAddedOrRemoved(fn: () => void, wait: number): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(t); t = setTimeout(fn, wait); };
  const offFs = on("fs", (e) => { if (!e.paths.length || !e.paths.every((p) => all.has(p) || isBookkeeping(p))) later(); });
  const offGone = on("gone", later);
  return () => { offFs(); offGone(); clearTimeout(t); };
}

/** Above this many new paths in one go (an unzip, a sync) the whole list is fetched again instead. */
const MOST_ASKED = 20;
let pending = { gone: new Set<string>(), fresh: new Set<string>(), all: false };
let timer: ReturnType<typeof setTimeout> | undefined;
// The list kept current from the events themselves: a path gone takes what was under it, a new one is asked for alone
// (`/api/files?under=`, a file or a whole new folder); only an event that names nothing refetches the whole list.
on("gone", (e) => { for (const p of e.paths) pending.gone.add(p); later(); });
on("fs", (e) => {
  if (!e.paths.length) pending.all = true;
  // An ordinary autosave needs no request. During a listing or after a
  // removal, the same path may have been recreated before the index caught up.
  for (const p of e.paths) if ((!all.has(p) || updating || pending.gone.size) && !isBookkeeping(p)) pending.fresh.add(p);
  if (pending.all || pending.fresh.size) later();
});
function later(): void { clearTimeout(timer); timer = setTimeout(() => void apply(), 300); }
function apply(): void {
  const { gone, fresh, all: everything } = pending;
  pending = { gone: new Set(), fresh: new Set(), all: false };
  if (!loading) return; // never listed: the first listing will be current
  if (everything || fresh.size > MOST_ASKED) return void refreshVault();
  void enqueue(async () => {
    try {
      const lists = await Promise.all([...fresh].map((under) => api.files({ under })));
      if (!lists.every(Array.isArray)) return fullIndex();
      // What is at or under an asked path is its answer, even without a gone event.
      for (const p of fresh) gone.add(p);
      dropUnder(gone);
      lists.forEach((l) => { for (const f of l) add(f); });
    } catch { return fullIndex(); }
    listeners.forEach((fn) => fn());
  });
}

/** Every known file at or under one of `paths`, removed in one pass over the list (a big delete is not paths × files). */
function dropUnder(paths: ReadonlySet<string>): void {
  if (!paths.size) return;
  const under = (f: string) => { for (let p = f; ; p = p.slice(0, p.lastIndexOf("/"))) { if (paths.has(p)) return true; if (!p.includes("/")) return false; } };
  for (const f of all) if (under(f)) remove(f);
}

/**
 * The workspace path a link points at, or null when nothing matches.
 * `fromDir` is the folder of the note holding the link; `wiki` selects wikilink rules.
 */
export function resolveLink(target: string, fromDir: string, wiki = true): string | null {
  let t = target.split("#")[0].split("|")[0].trim();
  try { t = decodeURI(t); } catch { /* keep as written */ }
  if (!t) return null;
  if (t.startsWith("/")) t = t.slice(1);
  const name = basename(t);
  // `x.excalidraw` names the vault's `x.excalidraw.md` (Obsidian appends .md when the file is a note)
  const cands = name.includes(".") ? [t, `${t}.md`] : [`${t}.md`, t];
  for (const c of cands) {
    // a `..` out of the vault names nothing there (links.rs `normalize`), not the file at the root
    const rel = resolveInVault(c, fromDir);
    const root = resolveInVault(c);
    for (const p of wiki ? [root, rel] : [rel, root]) if (p !== null && all.has(p)) return p;
  }
  if (!wiki) return null;
  const fromAgent = isAgentFile(fromDir);
  for (const c of cands) {
    const n = basename(c).toLowerCase();
    const hits = byName.get(n);
    if (!hits) continue;
    const suffix = c.includes("/") ? `/${c.toLowerCase()}` : "";
    // a note's `[[name]]` never lands on one of the agent's files (they link among themselves)
    const eligible = (p: string) => (!suffix || p.toLowerCase().endsWith(suffix)) && (fromAgent || !isAgentFile(p));
    if (typeof hits === "string") {
      if (eligible(hits)) return hits;
      continue;
    }
    // Same directory, shortest path, then lexical order as in links.rs.
    // Scan once without allocating and sorting a filtered array on every link.
    let best: string | undefined, local = false;
    for (const p of hits) {
      if (!eligible(p)) continue;
      const here = dirOf(p) === fromDir;
      if (!best || (here !== local ? here : p.length < best.length || (p.length === best.length && p < best))) {
        best = p;
        local = here;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Like resolveLink, but always a path: unresolved targets fall back to beside the note. */
export function resolveOrBeside(target: string, fromDir: string, wiki = true): string {
  return resolveLink(target, fromDir, wiki) ?? resolveRel(target.split("|")[0].split("#")[0].trim(), fromDir);
}
