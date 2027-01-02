import { api, ApiError } from "./api";
import { getDock } from "./dock-instance";
import { app } from "./state.svelte";
import { errText } from "./text";
import type { PreviewRow } from "./base-forms";
import type { FileDoc } from "./types";

// The device-local journal keeps the exact text and modification time at both ends of a write.
// A note is restored only when both still match, even if it is open under another Base.
interface Revision { path: string; before: string; after: string; beforeTime: number; afterTime?: number; blocked?: boolean }
interface Batch { id: string; rows: Revision[] }
interface History { version: 1; undo: Batch[]; redo: Batch[] }
export type BulkDirection = "undo" | "redo";
export interface BulkResult { changed: number; problems: string[] }
const maxBytes = 4 * 1024 * 1024;
const maxBatches = 10;
const abandonedAfter = 60 * 60 * 1000;
const cachePath = (base: string) => `.kandinsky/cache/base-bulk/${base}/history.json`;
const blank = (): History => ({ version: 1, undo: [], redo: [] });

function pathIs(p: unknown, ext: string): p is string {
  return typeof p === "string" && p.toLowerCase().endsWith(ext) && !p.includes("\\") &&
    p.split("/").every(part => Boolean(part) && part !== "." && part !== "..") && !/^\.(kandinsky|atlas)\//i.test(p);
}
function validRevision(r: Revision): boolean {
  return Boolean(r && pathIs(r.path, ".md") && typeof r.before === "string" && typeof r.after === "string" &&
    Number.isSafeInteger(r.beforeTime) && (r.afterTime === undefined || Number.isSafeInteger(r.afterTime)) &&
    (r.blocked === undefined || typeof r.blocked === "boolean"));
}
function validBatches(batches: Batch[]) {
  return Array.isArray(batches) && batches.every(b => b && typeof b.id === "string" && Array.isArray(b.rows) && b.rows.every(validRevision) &&
    new Set(b.rows.map(r => r.path)).size === b.rows.length);
}
async function read(base: string): Promise<{ history: History; mtime?: number; tag?: string }> {
  if (!pathIs(base, ".base")) throw Error("A vault Base file is required for bulk edit history.");
  const path = cachePath(base);
  try {
    const file = await api.editorFile(path);
    const history: History = JSON.parse(file.text);
    if (history?.version !== 1 || !validBatches(history.undo) || !validBatches(history.redo)) {
      throw Error("The Base’s bulk edit history could not be read.");
    }
    return { history, mtime: file.mtime, tag: file.tag };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { history: blank() };
    throw e;
  }
}

function encode(history: History, protect: string): string {
  const encodeText = () => JSON.stringify(history);
  const pending = history.undo.reduce((count, batch) => count + batch.rows.filter(r => !ready(r)).length, 0);
  const trim = (batches: Batch[]) => {
    const i = batches.findIndex(b => b.id !== protect && b.rows.every(r => r.afterTime !== undefined));
    if (i < 0) return false;
    batches.splice(i, 1);
    return true;
  };
  while (history.undo.length + history.redo.length > maxBatches) {
    if (!trim(history.undo) && !trim(history.redo)) throw Error("The Base’s bulk edit history is full.");
  }
  let text = encodeText();
  // Reserving these bytes keeps recording a confirmed revision from growing a batch past the limit.
  while (new TextEncoder().encode(text).length + pending * 32 > maxBytes) {
    if (!trim(history.undo) && !trim(history.redo)) throw Error("This batch is too large for bulk undo. Preview fewer rows at a time.");
    text = encodeText();
  }
  return text;
}

// The disk clock can give two revisions the same timestamp. Ask the core to
// compare the exact version we inspected at the point of every write.
function saveChecked(path: string, text: string, mtime: number, tag?: string) {
  if (!tag) throw Error("Could not verify the current version. Reopen this vault and try again.");
  return api.putFile(path, text, mtime, false, false, false, { ifMatch: tag, onTag: () => {} });
}

// Other Base tabs and windows can share this cache. Replay a mutation on the latest copy after a cache conflict.
async function amend(base: string, id: string, edit: (h: History) => void): Promise<void> {
  const path = cachePath(base);
  for (let attempt = 0; attempt < 5; attempt++) {
    const { history, mtime, tag } = await read(base);
    edit(history);
    const text = encode(history, id);
    try {
      const saved = mtime === undefined ? await api.createFile(path, text) : await saveChecked(path, text, mtime, tag);
      if (saved.written) return;
    } catch (e) { if (!(e instanceof ApiError) || e.status !== 409) throw e; }
  }
  throw Error("The Base’s bulk edit history changed in another window. Try again.");
}

const ready = (r: Revision) => r.afterTime !== undefined;
const eligible = (r: Revision) => ready(r) && !r.blocked;
const latest = (batches: Batch[]) => [...batches].reverse().find(b => b.rows.some(eligible));
export async function bulkHistoryCounts(base: string) {
  const { history } = await read(base);
  return {
    undo: latest(history.undo)?.rows.filter(eligible).length ?? 0,
    redo: latest(history.redo)?.rows.filter(eligible).length ?? 0,
    skipped: [...history.undo, ...history.redo].reduce((n, batch) => n + batch.rows.filter(r => r.blocked).length, 0),
  };
}

function dirty(path: string) {
  return Boolean(getDock()?.panels.some(panel => app.dirty[panel.id] && panel.params?.path === path));
}
class RevisionChanged extends Error {}

async function write(row: Revision, current: string, mtime: number, next: string, conflict: string): Promise<number> {
  const file = await api.editorFile(row.path).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) throw new RevisionChanged("The note was moved or deleted.");
    throw e;
  });
  if (file.path !== row.path || file.mtime !== mtime || file.text !== current) throw new RevisionChanged(conflict);
  if (dirty(row.path)) throw Error("The note has unsaved changes in an editor.");
  const saved = await saveChecked(row.path, next, file.mtime, file.tag);
  if (!saved.written) throw Error("Could not save this note.");
  const check = await api.file(row.path);
  if (check.path !== row.path || check.mtime !== saved.mtime || check.text !== next) {
    throw Error("Saved, then changed again. Review the note’s version history.");
  }
  return check.mtime;
}

export async function applyBulkEdit(base: string, schema: FileDoc | undefined, edits: PreviewRow[]): Promise<BulkResult> {
  const rows = edits.flatMap(({ path, edit }) => edit ? [{ path, before: edit.original, after: edit.next, beforeTime: edit.mtime }] : []);
  if (!rows.length) return { changed: 0, problems: [] };
  if (!rows.every(validRevision) || new Set(rows.map(r => r.path)).size !== rows.length) throw Error("The preview contains ambiguous note paths.");
  const schemaMatches = async () => {
    const current = await api.file(base);
    return current.mtime === schema?.mtime && current.text === schema.text;
  };
  if (!(await schemaMatches())) throw Error("This Base changed. Review the current rules and preview again.");
  const id = `${Date.now()}-${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
  await amend(base, id, h => {
    // Unconfirmed entries from an interrupted session have no verified revision to undo.
    for (const batch of h.undo) {
      if (Date.now() - Number(batch.id.split("-")[0]) > abandonedAfter) batch.rows = batch.rows.filter(ready);
    }
    h.undo = h.undo.filter(b => b.rows.length);
    h.undo.push({ id, rows });
  });

  const result: BulkResult = { changed: 0, problems: [] };
  try {
    for (const row of rows) {
      try {
        if (!(await schemaMatches())) throw Error("This Base changed. Preview the remaining rows again.");
        const afterTime = await write(row, row.before, row.beforeTime, row.after, "Changed since preview");
        result.changed++;
        await amend(base, id, h => {
          const batch = h.undo.find(b => b.id === id);
          const pending = batch?.rows.find(r => r.path === row.path);
          if (!batch || !pending) throw Error("The bulk edit history changed before this row could be recorded.");
          if (!batch.rows.some(ready)) h.redo = [];
          pending.afterTime = afterTime;
        });
      } catch (e) { result.problems.push(`${row.path} · ${errText(e)}`); }
    }
  } finally {
    try {
      await amend(base, id, h => {
        const batch = h.undo.find(b => b.id === id);
        if (batch) batch.rows = batch.rows.filter(ready);
        h.undo = h.undo.filter(b => b.rows.length);
      });
    } catch (e) { result.problems.push(`Bulk edit history · ${errText(e)}`); }
  }
  return result;
}

function moveRevision(history: History, id: string, row: Revision, direction: BulkDirection, time: number) {
  const source = history[direction], dest = history[direction === "undo" ? "redo" : "undo"];
  const index = source.findIndex(b => b.id === id);
  const batch = source[index];
  const recorded = batch?.rows.find(r => r.path === row.path);
  if (!recorded || recorded.beforeTime !== row.beforeTime || recorded.afterTime !== row.afterTime) {
    throw Error("The bulk edit history changed before this row could be recorded.");
  }
  batch.rows = batch.rows.filter(r => r.path !== row.path);
  // An older edit touching this same note can follow only if it was already the exact revision reached here.
  const adjacent = source.slice(0, index).reverse().flatMap(b => b.rows).find(r => r.path === row.path && eligible(r));
  if (direction === "undo") {
    if (adjacent?.afterTime === row.beforeTime && adjacent.after === row.before) adjacent.afterTime = time;
    recorded.beforeTime = time;
  } else {
    if (adjacent?.beforeTime === row.afterTime && adjacent?.before === row.after) adjacent.beforeTime = time;
    recorded.afterTime = time;
  }
  if (!batch.rows.length) source.splice(index, 1);
  const target = dest.find(b => b.id === id);
  if (target) target.rows.push(recorded);
  else dest.push({ id, rows: [recorded] });
}

export async function travelBulkHistory(base: string, direction: BulkDirection): Promise<BulkResult> {
  const { history } = await read(base);
  const batch = latest(history[direction]);
  const result: BulkResult = { changed: 0, problems: [] };
  if (!batch) return result;
  for (const row of batch.rows.filter(eligible)) {
    try {
      const undo = direction === "undo";
      const time = await write(row, undo ? row.after : row.before, undo ? row.afterTime! : row.beforeTime,
        undo ? row.before : row.after, "The note changed after this edit. Kept its current version.");
      result.changed++;
      await amend(base, batch.id, h => moveRevision(h, batch.id, row, direction, time));
    } catch (e) {
      result.problems.push(`${row.path} · ${errText(e)}`);
      if (e instanceof RevisionChanged) {
        try {
          await amend(base, batch.id, h => {
            const recorded = h[direction].find(b => b.id === batch.id)?.rows.find(r => r.path === row.path);
            if (recorded?.beforeTime === row.beforeTime && recorded?.afterTime === row.afterTime) recorded.blocked = true;
          });
        } catch (e) { result.problems.push(`Bulk edit history · ${errText(e)}`); }
      }
    }
  }
  return result;
}
