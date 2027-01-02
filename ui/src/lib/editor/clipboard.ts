import { isolateHistory } from "@codemirror/commands";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { toast } from "../state.svelte";

// Clipboard permission prompts can outlive a selection, the note or even
// the editor. A late reply must never delete or replace unrelated text.
function unchanged(view: EditorView, before: EditorState): boolean {
  return view.dom.isConnected && !view.state.readOnly && before.doc === view.state.doc &&
    before.selection.eq(view.state.selection);
}

export async function copy(view: EditorView, cut = false): Promise<void> {
  const before = view.state;
  const text = before.selection.ranges.map(r => before.sliceDoc(r.from, r.to)).filter(Boolean).join("\n");
  if (!text || (cut && before.readOnly)) return;
  try { await navigator.clipboard.writeText(text); }
  catch { toast("Clipboard", "Couldn’t copy the selection. Your text is unchanged."); return; }
  if (!cut) return;
  if (!unchanged(view, before)) {
    toast("Selection copied", "The editor changed, so the original text was kept.");
    return;
  }
  view.dispatch(before.replaceSelection(""), { userEvent: "delete.cut", annotations: isolateHistory.of("full") });
}

export async function paste(view: EditorView): Promise<void> {
  const before = view.state;
  if (before.readOnly) return;
  let text: string;
  try { text = await navigator.clipboard.readText(); }
  catch { toast("Clipboard", "Use Ctrl+V to paste from the clipboard."); return; }
  if (text) insertClipboardText(view, before, text);
}

export function insertClipboardText(view: EditorView, before: EditorState, text: string, action: "paste" | "drop" = "paste") {
  if (!unchanged(view, before)) {
    toast("Clipboard", "The editor changed. Select where to insert the text and try again.");
    return;
  }
  view.dispatch(before.replaceSelection(text), {
    userEvent: "input." + action, scrollIntoView: true, annotations: isolateHistory.of("full"),
  });
}
