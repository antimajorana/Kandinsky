// File moves report their old and new paths only after the core accepts them.
// Flush any pending reader position before the new tab looks for it.
import { movePlaces } from "./editor/places";
import { pdfPosKey } from "./pdf-position";
import { onPluginEvent } from "./plugin-events";
import { drop, loadRaw, saveRaw } from "./prefs";
import { moveRecent } from "./recent";
import { app } from "./state.svelte";

const goalPrefix = "kandinsky.word-goal:";
export const goalKey = (path: string) => goalPrefix + JSON.stringify([app.workspace?.root, path]);

const readers = new Map<() => void, string>();
export function beforeReaderMove(path: string, flush: () => void): () => void {
  readers.set(flush, path);
  return () => readers.delete(flush);
}

function movedKey(key: string, follow: (path: string) => string): string {
  if (key.startsWith(pdfPosKey(""))) return pdfPosKey(follow(key.slice(pdfPosKey("").length)));
  if (key.startsWith(goalPrefix)) {
    try {
      const [root, path] = JSON.parse(key.slice(goalPrefix.length));
      if (root === app.workspace?.root && typeof path === "string" && goalKey(path) === key) return goalKey(follow(path));
    } catch { /* Leave unknown preference formats untouched. */ }
  }
  return key;
}

onPluginEvent("core:file-progress", "file:rename", ({ from, to }) => {
  if (!from || !to || from === to) return;
  const follow = (path: string) => path === from || path.startsWith(from + "/") ? to + path.slice(from.length) : path;
  for (const [flush, path] of readers) {
    if (path === follow(path)) continue;
    readers.delete(flush);
    flush();
  }
  movePlaces(follow);
  // Snapshot the keys before mutating storage. Keep the original if a quota blocks the write.
  try {
    for (const key of Object.keys(localStorage)) {
      const dest = movedKey(key, follow);
      if (dest === key) continue;
      const value = loadRaw(key);
      if (value === null) continue;
      saveRaw(dest, value);
      if (loadRaw(dest) === value) drop(key);
    }
  } catch { /* Browser storage is optional. */ }
  moveRecent(follow);
});
