import { api, ApiError } from "./api";
import { shownPath } from "./paths";
import { toast, type ToastAction } from "./state.svelte";
import { errText } from "./text";
import type { Trashed } from "./types";

export const TRASH_DIR = ".kandinsky/trash";

export function originalTrashPath(from: string): string | undefined {
  if (!from.startsWith(`${TRASH_DIR}/`)) return;
  const bucketEnd = from.indexOf("/", TRASH_DIR.length + 1);
  return bucketEnd < 0 ? undefined : from.slice(bucketEnd + 1) || undefined;
}

export async function restoreFromTrash(from: string, to = originalTrashPath(from)): Promise<void> {
  if (!to) throw new Error("Choose a file or folder inside Trash.");
  await api.move(from, to);
}

export function trashUndo({ path, to }: Trashed, onRestore: () => void): ToastAction | undefined {
  if (!to.startsWith(`${TRASH_DIR}/`)) return;
  // The core returns the timestamp directory. The trashed item keeps its full vault-relative path inside it.
  return { label: "Undo", run: () => {
    void restoreFromTrash(`${to}/${path}`).then(onRestore, (err) => {
      const detail = err instanceof ApiError && err.status === 409
        ? "A file or folder already exists there. The original is still in Trash."
        : errText(err);
      toast(`Could not restore ${shownPath(path)}`, detail, "error");
    });
  } };
}
