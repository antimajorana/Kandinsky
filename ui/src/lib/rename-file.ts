// Renaming a file from where it is open: the palette, the tab's menu, and a note's inline title (typed in place).
// One rule for the new name (`renameTo`); open tabs follow the file.
import { api, ApiError } from "./api";
import { openPath } from "./dock";
import { movedTabs } from "./gone-files";
import { pick } from "./palette.svelte";
import { app, toast } from "./state.svelte";
import { dirOf, shownPath } from "./paths";
import { requireSaved } from "./trash";
import { errText } from "./text";

/** The parts of a path a rename needs: its folder, its name, and a note's `.md` (outside the explorer it has none). */
function parts(path: string) {
  const slash = path.lastIndexOf("/"), dir = slash < 0 ? "" : path.slice(0, slash + 1), name = path.slice(slash + 1);
  const ext = /\.md$/i.test(name) ? ".md" : "";
  /** The file's new name from what was typed: no folder separators; a note keeps its .md. */
  const target = (typed: string) => {
    const to = typed.trim().replace(/[\\/]/g, "-");
    return !to || !ext || to.toLowerCase().endsWith(ext) ? to : to + ext;
  };
  return { dir, name, ext, target };
}

/** The tree, Files pane, native shell, tabs and inline title all move through here.
 * The core issues an Undo tag only for verifiable single-file changes. */
export async function moveTo(from: string, to: string): Promise<void> {
  const root = app.workspace?.root;
  const assertClean = () => {
    if (app.workspace?.root !== root) throw Error("The vault changed. Return to the original vault first.");
    requireSaved(from);
    requireSaved(to);
  };
  assertClean();
  const follow = movedTabs(from, to);
  let tag = "";
  const result = await api.move(from, to, { onTag: value => { tag = value; } });
  if (app.workspace?.root !== root) return;
  for (const p of follow) openPath(p);
  if (!tag || !result) return;
  const action = dirOf(from) === dirOf(to) ? "Renamed" : "Moved";
  const links = result.links ? ` · ${result.links} link${result.links === 1 ? "" : "s"} updated` : "";
  toast(`${action} ${shownPath(from)}`, `${shownPath(to)}${links}`, "info", 10000, {
    label: "Undo", run: async () => {
      try {
        assertClean();
        for (const path of result.notes) requireSaved(path);
        const back = movedTabs(to, from);
        const undone = await api.move(to, from, { ifMatch: tag });
        if (undone && (undone.links !== result.links || undone.notes.length !== result.notes.length)) {
          const skipped = result.notes.map(path => path === to ? from : path).filter(path => !undone.notes.includes(path));
          toast("File restored. Check the links", `Updated ${undone.links} of ${result.links} links. ${skipped.slice(0, 3).map(shownPath).join(", ")}`, "error");
        }
        if (app.workspace?.root === root) for (const p of back) openPath(p);
      } catch (e) {
        toast("Could not undo move", e instanceof ApiError && e.status === 409
          ? "The original name is taken or a file changed. Your current files were kept." : errText(e), "error");
      }
    },
  });
}

/** Renames `path` to the typed name (beside it); the open tabs follow. False when nothing changed or it failed (said). */
export async function renameTo(path: string, typed: string): Promise<boolean> {
  const { dir, name, target } = parts(path);
  const to = target(typed);
  if (!to || to === name) return false;
  try {
    await moveTo(path, dir + to);
    return true;
  } catch (e) { toast("Could not rename", errText(e), "error"); return false; }
}

export function renameFile(path: string): void {
  const { name, ext, target } = parts(path);
  pick({
    placeholder: `New name for ${name}`, tag: "Rename", icon: "edit", items: [], seed: ext ? name.slice(0, -ext.length) : name,
    // the name as it stands offers nothing to do
    typed: (t) => { const to = target(t); return to && to !== name ? `Rename to ${to}` : null; }, typedAs: { section: "", icon: "edit" },
    onpick: (typed) => void renameTo(path, typed),
  });
}
