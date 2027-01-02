import { api, ApiError } from "./api";
import { shownPath } from "./paths";
import { getDock } from "./dock-instance";
import { editors } from "./registry";
import { app, toast, type ToastAction } from "./state.svelte";
import { errText } from "./text";
import type { Trashed } from "./types";

export const TRASH_DIR = ".kandinsky/trash";

/** Leave open drafts where they are. Discarding an editor after moving its
 * folder can either lose edits or save them back under the old path. */
export function requireSaved(path: string): void {
  const unsaved = getDock()?.panels.some(panel => {
    const file = panel.params?.path;
    return app.dirty[panel.id] && typeof file === "string" && (file === path || file.startsWith(path + "/"));
  });
  if (unsaved) throw Error("Save open changes before moving this file or folder.");
}

export async function trashForUndo(path: string, ifMatch?: string): Promise<Trashed> {
  requireSaved(path);
  // The tree or tab menu can request Trash while the same note is open.
  // A stale editor must not remove a different revision under the same name.
  for (const editor of editors.values()) {
    if (editor.path !== path) continue;
    const tag = editor.savedRevision();
    if (ifMatch !== undefined && tag !== ifMatch) throw Error("The note changed. Reload it before moving it to Trash.");
    ifMatch = tag;
  }
  if (ifMatch === "") throw Error("Could not verify the saved version. Reopen this file before moving it to Trash.");
  return api.trash(path, { vault: true, ifMatch });
}

export function originalTrashPath(from: string): string | undefined {
  if (!from.startsWith(`${TRASH_DIR}/`)) return;
  const bucketEnd = from.indexOf("/", TRASH_DIR.length + 1);
  return bucketEnd < 0 ? undefined : from.slice(bucketEnd + 1) || undefined;
}

export async function restoreFromTrash(from: string, to = originalTrashPath(from)): Promise<void> {
  if (!to) throw new Error("Choose a file or folder inside Trash.");
  requireSaved(from);
  requireSaved(to);
  await api.move(from, to);
}

/** A batch has one recovery action. Each item has its own receipt, even
 * when several removals share a timestamp. Never overwrite a replacement. */
export function notifyTrashed(items: Trashed[], onRestore: () => void = () => {}): void {
  if (!items.length) return;
  const kept = items.filter(item => item.to.startsWith(`${TRASH_DIR}/`));
  const label = items.length === 1 ? shownPath(items[0].path) : `${items.length} items`;
  if (!kept.length) {
    toast("Moved to system Trash", label);
    return;
  }
  const title = "Moved to Trash";
  const detail = kept.length === items.length ? `${label} · Vault Trash`
    : `${kept.length} in Vault Trash can be undone here. ${items.length - kept.length} in system Trash.`;
  const undo: ToastAction = { label: "Undo", run: async () => {
    const errors: string[] = [];
    for (const { path, to } of kept) {
      try { await restoreFromTrash(`${to}/${path}`); }
      catch (e) {
        const detail = e instanceof ApiError && e.status === 409
          ? "Already exists. The original is still in Trash." : errText(e);
        errors.push(`${shownPath(path)} · ${detail}`);
      }
    }
    if (errors.length) toast(kept.length === 1 ? "Could not restore" : `Could not restore ${errors.length} of ${kept.length}`, errors.slice(0, 3).join("\n"), "error");
    if (errors.length < kept.length) onRestore();
  } };
  toast(title, detail, "info", 10000, undo);
}
