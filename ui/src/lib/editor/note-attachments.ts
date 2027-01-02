import { isolateHistory } from "@codemirror/commands";
import { MapMode } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { attachDroppedFiles, attachFiles } from "../attach";
import { toast } from "../state.svelte";
import { errText } from "../text";

type Anchor = { pos: number | null; moved: boolean };

// An upload or file-choice dialog can take seconds. Follow edits made before
// the insertion point and abandon it if its paragraph goes away.
export const attachments = ViewPlugin.fromClass(class {
  pending = new Set<Anchor>();
  update(u: ViewUpdate) {
    for (const point of this.pending) {
      if (point.pos === null) continue;
      if (u.state.readOnly) point.pos = null;
      else if (u.docChanged) point.pos = u.changes.mapPos(point.pos, -1, MapMode.TrackDel);
      if (u.docChanged || u.selectionSet) point.moved = true;
    }
  }
  destroy() {
    for (const point of this.pending) point.pos = null;
    this.pending.clear();
  }
});

export async function attachAt(
  view: EditorView, notePath: string, files: File[] | Promise<File[]>, at: number,
  mode: "paste" | "drop" | "pane" = "paste", uriHint?: string,
): Promise<void> {
  const tracker = view.plugin(attachments);
  if (!tracker || view.state.readOnly) return;
  const point: Anchor = { pos: at, moved: false };
  tracker.pending.add(point);
  try {
    const items = await files;
    if (!items.length || point.pos === null) return;
    const done = mode === "paste" ? await attachFiles(notePath, items) : await attachDroppedFiles(notePath, items, uriHint);
    if (!done.length) return;
    const pos = point.pos;
    if (pos === null || view.state.readOnly) {
      toast("Attachment link not inserted", `The note closed or changed. Check ${done[0].path}.`);
      return;
    }
    let insert = done.map(a => a.embed).join("\n");
    if (mode === "pane") {
      const needsBreak = pos > 0 && view.state.sliceDoc(pos - 1, pos) !== "\n";
      insert = (needsBreak ? "\n" : "") + insert + "\n";
    }
    // Let CodeMirror map the current selection if typing continued in the meantime.
    view.dispatch({
      changes: { from: pos, insert },
      selection: point.moved ? undefined : { anchor: pos + insert.length },
      scrollIntoView: !point.moved && view.dom.isConnected,
      userEvent: mode === "paste" ? "input.paste" : "input.drop",
      annotations: isolateHistory.of("full"),
    });
    if (mode !== "paste" && view.dom.isConnected && document.activeElement === document.body) view.focus();
  } catch (error) {
    toast("Couldn’t insert the attachment", errText(error), "error");
  } finally { tracker.pending.delete(point); }
}
