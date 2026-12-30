import { api } from "./api";
import { openPath } from "./dock";
import { getDock } from "./dock-instance";
import { pickNote } from "./pick-note";
import { toast } from "./state.svelte";
import { errText } from "./text";

export interface Article {
  title: string;
  blocks: { text: string; heading: boolean }[];
  selected: string;
  truncated: boolean;
  selectionTruncated: boolean;
}

export function asArticle(value: unknown): Article | null {
  const a = value as Article;
  if (!a || typeof a.title !== "string" || typeof a.selected !== "string" || !Array.isArray(a.blocks)) return null;
  let length = 0;
  if (a.blocks.length > 2500 || a.selected.length > 300000 || a.title.length > 240 ||
    !a.blocks.every(b => b && typeof b.text === "string" && (length += b.text.length) <= 300000)) return null;
  return a;
}

export function webAddress(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export async function chooseBeside(id: string) {
  const path = await pickNote({ placeholder: "Open a note beside this page…" });
  if (!path) return;
  const web = getDock()?.getPanel(id);
  if (!web) return;
  web.api.setActive();
  const existing = getDock()?.panels.find(p => p.params?.path === path && p.id.startsWith("editor:"));
  if (existing && existing.group === web.group) existing.api.moveTo({ group: web.group, position: "right" });
  openPath(path, undefined, { beside: true });
}

// A quotation from the web must stay inert in Markdown, including wikilinks and plugin fences.
const literal = (s: string) => s.replace(/[\\`*_{}[\]()<>#!|~$^=]/g, "\\$&");
export async function clipPage(url: string, title: string, text: string, evergreen: boolean): Promise<boolean> {
  const source = webAddress(url);
  if (!source) return false;
  const name = title.trim().replace(/\s+/g, " ").slice(0, 120) || new URL(source).hostname;
  const quote = text ? "\n\n" + text.split(/\r?\n/).map(line => "> " + literal(line)).join("\n") : "";
  const content = (evergreen ? "#evergreen\n\n" : "") + "[Source](<" + source + ">)" + quote + "\n\n## My thoughts\n\n";
  try {
    const note = await api.newNote({ title: name, text: content });
    openPath(note.path, undefined, { beside: true });
    return true;
  } catch (e) {
    toast("Could not save this clip", errText(e), "error");
    return false;
  }
}
