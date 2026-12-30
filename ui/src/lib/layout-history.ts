import { api, ApiError } from "./api";
import { portable } from "./portable-workspace";
import type { SavedWorkspaceRecord } from "./workspaces";

const file = ".kandinsky/cache/layout-history.json";
const limit = 12;
const maxBytes = 2_000_000;
type Snapshot = ReturnType<typeof portable>;

// Rebuild each time, including on the way back in. These snapshots can never
// run a terminal, launch a plugin, or navigate to an external site.
async function readHistory() {
  const items: Snapshot[] = [];
  if (!await api.exists(file)) return { items, mtime: undefined, damaged: false };
  const { text, mtime } = await api.file(file);
  const rows: unknown = JSON.parse(text);
  if (!Array.isArray(rows)) throw Error("Invalid layout history");
  for (const row of rows.slice(0, limit)) {
    if (typeof row?.updatedAt !== "string" || !Number.isFinite(Date.parse(row.updatedAt))) continue;
    try {
      const item = portable(row);
      item.record.updatedAt = row.updatedAt;
      items.push(item);
    } catch { /* skip only the damaged entry */ }
  }
  return { items, mtime, damaged: items.length !== rows.length };
}

export const snapshots = async () => (await readHistory()).items;

function identity(snapshot: Snapshot) {
  const { dock, shell } = snapshot.record;
  // Switching tabs and resizing the window should not push earlier layouts out.
  return JSON.stringify([dock, shell], (key, value) =>
    ["activeView", "activeGroup", "width", "height", "size", "page", "line"].includes(key) ? undefined : value);
}

let previous = "", writing = Promise.resolve();
export function checkpoint(layout: SavedWorkspaceRecord): Promise<void> {
  let snapshot: Snapshot;
  try { snapshot = portable(layout); } catch { return Promise.resolve(); }
  const key = identity(snapshot);
  const save = async () => {
    if (previous === key) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const {items, mtime, damaged} = await readHistory();
      if (damaged) throw Error(`Some layouts could not be read. Preserved ${file} for review.`);
      if (items.length && identity(items[0]) === key) { previous = key; return; }
      const records = [snapshot.record, ...items.filter(item => identity(item) !== key).map(item => item.record)].slice(0, limit);
      let text = JSON.stringify(records);
      while (new Blob([text]).size > maxBytes) {
        if (records.length === 1) throw Error("This layout is too large to keep in history");
        records.pop();
        text = JSON.stringify(records);
      }
      try {
        const saved = mtime === undefined ? await api.createFile(file, text) : await api.putFile(file, text, mtime);
        if (saved.written) { previous = key; return; }
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 409) throw e;
      }
    }
    throw Error("Another window is updating layout history. Try again.");
  };
  writing = writing.then(save, save);
  return writing;
}
