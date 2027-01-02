// Where each file was left: its caret and the line at the top of the screen, per device and vault,
// the last MAX files. A file opened at a given line (a link's heading, a search hit) goes there instead.
import type { EditorView } from "@codemirror/view";
import { createSubscriber } from "svelte/reactivity";
import { load, save } from "../prefs";
import { apiBase, vaultScoped } from "../api";

// Desktop vaults share an origin. Only the single-vault root may reuse
// the old unscoped key, whose entries have no vault identity.
const legacyKey = "kandinsky.places.v1";
const KEY = apiBase() ? vaultScoped(legacyKey) : legacyKey;
const MAX = 400;
/** Offsets into the file: the caret, the first line on screen. */
export interface Place { head: number; top: number; line?: number; anchor?: number; revision?: string }

type Places = Record<string, Place>;
let cache: Places | null = null;
const all = (): Places => (cache ??= load<Places>(KEY, {}));

// Home may be mounted before the editor parks its last selection. Keep the line
// number beside the offsets so showing it never needs a read of the note body.
let changed: (() => void) | undefined;
const subscribe = createSubscriber(update => {
  changed = update;
  return () => { changed = undefined; };
});

export function lastLine(path: string): number | undefined {
  subscribe();
  return placeOf(path)?.line;
}

export function placeOf(path: string): Place | null {
  const p = all()[path];
  return p && Number.isSafeInteger(p.head) && p.head >= 0 && Number.isSafeInteger(p.top) && p.top >= 0 ? p : null;
}

export function movePlaces(follow: (path: string) => string): void {
  const places = all();
  let moved = false;
  for (const path of Object.keys(places)) {
    const next = follow(path);
    if (next === path) continue;
    places[next] = places[path];
    delete places[path];
    moved = true;
  }
  if (moved) { save(KEY, places); changed?.(); }
}

/** `path`'s place now; the least recently left files are forgotten past MAX. */
export function keepPlace(path: string, p: Place): void {
  const places = all();
  const previous = places[path]?.line;
  delete places[path]; // re-inserted last: key order is the recency
  places[path] = p;
  const keys = Object.keys(places);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete places[k];
  save(KEY, places);
  if (previous !== p.line) changed?.();
}

/** The start of the line block at the scroller's top edge (reads the layout: call it in a measure phase). */
export function topIn(view: EditorView): number {
  return view.lineBlockAtHeight(view.scrollDOM.scrollTop - view.documentPadding.top).from;
}
