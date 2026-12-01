// "Show in the explorer" (Kandinsky's, at the file's folder) and "Show in the system's file manager" (the desktop's own,
// the file selected): the same two items in a tab's menu and the file tree's.
import { api } from "./api";
import { open } from "./dock";
import { basename, dirOf } from "./paths";
import { me } from "./me.svelte";
import { phone } from "./phone.svelte";
import { nativeShell } from "./native-shell.svelte";
import { toast } from "./state.svelte";
import { errText } from "./text";
import type { IconName } from "./panes";

export const canRevealOutside = (): boolean => !me.info?.server && !phone.on && !nativeShell.on;

/** Menu entry to reveal `path` in the desktop's file manager, or null where no local file manager exists. */
export function revealOutsideItem(path: string): { label: string; icon: IconName; run: () => void } | null {
  if (!canRevealOutside()) return null;
  return {
    label: "Show in the system's file manager",
    icon: "folder",
    run: () => void api.revealOutside(path).catch((e) => toast("Not shown", errText(e), "error")),
  };
}

export function revealItems(path: string, isDir = false): { label: string; icon: IconName; run: () => void }[] {
  const dir = isDir ? path : dirOf(path);
  const items: { label: string; icon: IconName; run: () => void }[] = [
    // at the file's folder with the file selected, in a new split on the right so neither half of an existing split is covered
    { label: "Show in the explorer", icon: "folder-open", run: () => { open({ kind: "explorer", source: "vault", place: "", path: dir, ...(isDir ? {} : { select: basename(path) }) }, { beside: "new" }); } },
  ];
  // only the desktop has a file manager of its own to show it in (not a server's page, not a phone)
  const outside = revealOutsideItem(path);
  if (outside) items.push(outside);
  return items;
}
