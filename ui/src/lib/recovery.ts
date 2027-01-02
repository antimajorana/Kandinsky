// The recovery copy of a file whose save failed as its tab closed (.kandinsky/cache/recovery/<path>): written, and the
// toast says where it is only when it was — a failed copy says the work is lost instead of claiming it is kept.
import { api, ApiError } from "./api";
import { errText } from "./text";
import { resolveInVault, shownPath } from "./paths";
import { toast } from "./state.svelte";
import { exists } from "./vault-files";

export const recoveryPath = (path: string) => `.kandinsky/cache/recovery/${path}`;
export const copiesRoot = ".kandinsky/cache/recovery-copies";
const copies = (path: string) => `${copiesRoot}/${path}`;

// Keep the first draft at its original path. A second window can claim a
// separate numbered file without changing older recovery files or their text.
export function recoverySource(file: string) {
  const primary = recoveryPath("");
  const extra = file.startsWith(copiesRoot + "/") && /^(.+)\/(\d+)\.(?:txt|excalidraw)$/.exec(file.slice(copiesRoot.length + 1));
  const path = extra ? extra[1] : file.startsWith(primary) ? file.slice(primary.length) : "";
  if (!path || resolveInVault(path) !== path || /[\\:\0]/.test(path)) return null;
  return { path, file, slot: extra ? Number(extra[2]) : 1 };
}

interface Revision { file: string; tag: string; mtime: number }
export interface Draft extends Revision { text: string; multiple: boolean }

async function write(file: string, text: string, previous?: Revision): Promise<Revision | null> {
  try {
    let tag = "";
    const result = await api.putFile(file, text, previous?.mtime, true, false, !previous, {
      ifMatch: previous?.tag, onTag: value => { tag = value; },
    });
    return result.written ? {file, tag, mtime:result.mtime} : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) return null;
    throw e;
  }
}

// Each mounted editor serializes its writes through its own slot. Neither
// a late save nor a retry can clear a slot another window has since reused.
export class RecoverySlot {
  private mine: Revision | null = null;
  constructor(private readonly path: string) {}

  async store(text: string): Promise<string | undefined> {
    if (this.mine) {
      this.mine = await write(this.mine.file, text, this.mine);
      if (this.mine) return this.mine.file;
    }
    if (!text) return;
    const ext = /\.excalidraw(?:\.md|\.json)?$/.test(this.path) ? "excalidraw" : "txt";
    for (let n = 1; n <= 100; n++) {
      const file = n === 1 ? recoveryPath(this.path) : `${copies(this.path)}/${n}.${ext}`;
      let claimed = await write(file, text);
      if (!claimed) {
        const old = await api.editorFile(file);
        if (!old.text) claimed = await write(file, text, {file, tag:old.tag, mtime:old.mtime});
      }
      if (claimed) {
        this.mine = claimed;
        return file;
      }
    }
    throw Error("Review existing drafts in Recovery Center to make room.");
  }
}

export async function readDraft(path: string, skip: (text: string) => boolean): Promise<Draft | null> {
  const primary = recoveryPath(path), folder = copies(path);
  const [present, extra] = await Promise.all([
    exists(primary),
    exists(folder).then(found => found ? api.tree(folder, true) : []),
  ]);
  const files = extra.filter(e => e.kind === "file" && e.size !== 0 && recoverySource(e.path)?.path === path)
    .sort((a,b) => (b.modified ?? 0) - (a.modified ?? 0)).map(e => e.path);
  if (present) files.unshift(primary);
  for (const file of files) {
    const {text, tag, mtime} = await api.editorFile(file);
    if (text && !skip(text)) return {file, text, tag, mtime, multiple:files.length > 1};
  }
  return null;
}

export async function sameDraft(draft: Draft): Promise<boolean> {
  const current = await api.editorFile(draft.file);
  return current.mtime === draft.mtime && current.tag === draft.tag && current.text === draft.text;
}

export async function discardDraft(draft: Draft): Promise<boolean> {
  return !!await write(draft.file, "", draft);
}

export async function keepRecovery(path: string, text: string, kept: string, slot = new RecoverySlot(path)): Promise<boolean> {
  try {
    const file = await slot.store(text);
    if (file && file !== recoveryPath(path)) kept = `A separate recovery copy is kept in ${file}.`;
    toast(`${shownPath(path)} could not be saved`, kept, "error", 12000);
    return true;
  } catch (e) {
    toast(`${shownPath(path)} could not be saved, nor kept`, `Its recovery copy failed too (${errText(e)}): the unsaved changes are lost.`, "error", 20000);
    return false;
  }
}
