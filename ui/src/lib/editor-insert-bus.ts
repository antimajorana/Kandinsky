// Insert a selected block into an open Markdown editor.
import { activeEditorId, focusPanel, lastEditorId } from "./dock";
import { editors, type EditorHandle } from "./registry";

export interface InsertResult {
  ok: boolean;
  path?: string;
  reason?: string;
}

/** Find the best open Markdown editor handle (active first, then most recently focused, then any open .md editor). */
export function findTargetMarkdownEditor(): { id: string; handle: EditorHandle } | null {
  const isMd = (p: string) => /\.(md|markdown)$/i.test(p);
  const candidates = [activeEditorId(), lastEditorId()].filter((x): x is string => !!x);
  for (const id of candidates) {
    const h = editors.get(id);
    if (h && isMd(h.path)) return { id, handle: h };
  }
  for (const [id, h] of editors) {
    if (isMd(h.path)) return { id, handle: h };
  }
  for (const id of candidates) {
    const h = editors.get(id);
    if (h) return { id, handle: h };
  }
  return null;
}

/** Insert a Markdown / KaTeX block at the cursor of the active (or last focused) Markdown note. */
export function insertIntoActiveNote(markdown: string, opts: { focus?: boolean } = {}): InsertResult {
  const text = markdown.trim();
  if (!text) return { ok: false, reason: "Nothing to insert." };
  const found = findTargetMarkdownEditor();
  if (!found) return { ok: false, reason: "No open Markdown note. Open a note tab first." };
  found.handle.insertBlock(text);
  if (opts.focus !== false) focusPanel(found.id);
  return { ok: true, path: found.handle.path };
}

/** Extract an arXiv identifier from a PDF path or filename when present (e.g. `zAI/papers/2401.12345v2_foo.pdf`). */
export function extractArxivId(pathOrName: string): string | null {
  const base = pathOrName.split("/").pop() ?? pathOrName;
  const modern = /(?:arxiv[-_:]?)?(\d{4}\.\d{4,5}(?:v\d+)?)/i.exec(base);
  if (modern) return modern[1];
  const legacy = /((?:cond-mat|hep-th|hep-ph|quant-ph|math-ph|math|physics)[-_]\d{7}(?:v\d+)?)/i.exec(base);
  if (legacy) return legacy[1].replace("_", "/");
  return null;
}

if (typeof window !== "undefined") {
  const w = window as unknown as {
    __kandinskyInsertBusInstalled?: boolean;
    __kandinskyInsertIntoActiveNote?: typeof insertIntoActiveNote;
  };
  if (!w.__kandinskyInsertBusInstalled) {
    w.__kandinskyInsertBusInstalled = true;
    w.__kandinskyInsertIntoActiveNote = insertIntoActiveNote;
    window.addEventListener("kandinsky:insert-at-cursor", (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string; focus?: boolean; onResult?: (r: InsertResult) => void }>).detail;
      if (!detail?.text) return;
      const res = insertIntoActiveNote(detail.text, { focus: detail.focus });
      detail.onResult?.(res);
    });
  }
}
