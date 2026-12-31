// The note system's commands (docs/guides/NOTES-SYSTEM.md): a new note from a template, and installing the
// starter kit — files copied into the vault, only the ones that are not there, after the user says so.
import { errText } from "./text";
import type { Action } from "./actions";
import { api } from "./api";
import { inputWithChoice } from "./confirm";
import { context } from "./context.svelte";
import { openPath } from "./dock";
import { pick, type PickItem } from "./palette.svelte";
import { settings } from "./settings.svelte";
import { toast } from "./state.svelte";
import { exists } from "./vault-files";
import type { TemplateInfo } from "./gen/TemplateInfo";
import type { PromptAsk } from "./gen/PromptAsk";
import { mount, unmount } from "svelte";
/** The folder of the note the user is in (undefined: not in a note, or at the vault's root). */
const nearDir = (): string | undefined => { const p = context.active?.path ?? ""; return /\.md$/i.test(p) && p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : undefined; };

/** Creates a note and opens it. The core fills the template in, never replaces a file, and decides
 *  the folder: `dir` when given, else the template's `create_in:`, else beside the note the user is
 *  in, else `[notes] dir` — never the vault's root by accident. */
export function createNote(title: string, template?: string, dir?: string, values?: Record<string, string>): Promise<void> {
  return writeNote({ title, template, dir, values });
}

async function writeNote(note: import("./gen/NewNote").NewNote): Promise<void> {
  try {
    const r = await api.newNote({ ...note, near: nearDir() });
    openPath(r.path, r.line);
  } catch (e) { toast("The note was not created", errText(e), "error"); }
}

/** Optional starter sections are appended by the regular note writer in the same create request.
 *  Keep the vault's own template rules, properties and folder choices. No installation needed. */
const starters = new Map([
  ["Meeting notes", "## Attendees\n\n## Agenda\n\n## Decisions\n\n## Follow-up\n\n- [ ] "],
  ["Travel plan", "## Dates and destination\n\n## Itinerary\n\n| Day | Plans | Stay |\n| --- | --- | --- |\n| | | |\n\n## Packing list\n\n- [ ] "],
  ["Expenses", "## Budget\n\n## Expenses\n\n| Date | Item | Category | Amount |\n| --- | --- | --- | ---: |\n| | | | |\n\n## Notes\n"],
  ["Project plan", "## Goal\n\n## Milestones\n\n- [ ] \n\n## Resources\n\n## Next steps\n\n- [ ] "],
  ["Reading notes", "## Author and source\n\n## Key ideas\n\n## Quotes and page numbers\n\n## My thoughts\n"],
]);

/** Home and the sidebar follow Search's template and filing rules. The file tree
 *  retains a separate, literal file action for people choosing an exact path. */
export async function askNewNote(): Promise<void> {
  const folder = nearDir() ?? (settings.config?.notes.dir ?? "notes").trim().replace(/^\/+|\/+$/g, "");
  const where = folder ? `${folder}/` : "the top of this folder";
  const note = await inputWithChoice("New note", `Saves in ${where} unless a template chooses a different folder.`, "Create",
    { label: "Start with", choices: [...starters.keys()] });
  if (note) await writeNote({ title: note.value.replace(/\.md$/i, ""), text: starters.get(note.choice) });
}

/** The templates a list offers (`[notes] templates`, default templates/): every one but the vault's default — a plain
 *  note is already made from it. */
export async function templateChoices(): Promise<{ dir: string; list: TemplateInfo[] }> {
  const dir = (settings.config?.notes.templates ?? "templates").replace(/^\/+|\/+$/g, "");
  return { dir, list: (await api.templates().catch(() => [])).filter((t) => !t.default) };
}

/** A template's name in the lists: its `template_title:`, else its file name made readable ("my-report" → "My report"). */
export const templateLabel = (t: { name: string; title?: string }): string => {
  if (t.title) return t.title;
  const s = t.name.replace(/^\d+[_-]/, "").replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Name the new note (from `template`, or blank), then create it where it belongs. */
export function nameAndCreate(template?: string): void {
  pick({
    placeholder: template ? `Name of the new ${templateLabel({ name: template })} note…` : "Name of the new note…", tag: template ? templateLabel({ name: template }) : "Note", icon: "file-text",
    items: [],
    typed: (name) => `Create “${name}”`,
    onpick: async (name) => {
      const asks = template ? (await api.templates().catch(() => [])).find((t) => t.name === template)?.asks ?? [] : [];
      askPrompts(name, asks, (values) => void createNote(name, template, undefined, values));
    },
  });
}

/** A template's `{{prompt:…}}` questions, all in one form (components/PromptForm.svelte), then the answers handed on;
 *  none: at once. */
function askPrompts(title: string, asks: PromptAsk[], done: (values: Record<string, string>) => void): void {
  if (!asks.length) return done({});
  void import("../components/PromptForm.svelte").then(({ default: PromptForm }) => {
    const host = document.body.appendChild(document.createElement("div"));
    let app: ReturnType<typeof mount> | null = null;
    const close = () => { if (app) void unmount(app); app = null; host.remove(); };
    app = mount(PromptForm, { target: host, props: { title: `“${title}”`, asks, oncancel: close, onsubmit: (v: Record<string, string>) => { close(); done(v); } } });
  });
}

/** New note from a template…: choose the template, then name the note. */
function newFromTemplate(): void {
  pick({
    placeholder: "New note from which template?", tag: "Template", icon: "file-text",
    items: async (): Promise<PickItem[]> => {
      const { list } = await templateChoices();
      return [
        ...list.map((t) => ({ value: "template:" + t.name, title: templateLabel(t), detail: t.path, section: "Your templates" })),
        ...[...starters.keys()].map(title => ({ value: title, title, section: "Personal starters" })),
      ];
    },
    onpick: (t) => {
      if (t.startsWith("template:")) return nameAndCreate(t.slice("template:".length));
      pick({ placeholder: "Name of the new note…", tag: t, icon: "file-text", items: [],
        typed: name => `Create “${name}”`, onpick: title => writeNote({ title, text: starters.get(t) }) });
    },
  });
}

// --- the starter kit ----------------------------------------------------------------------------------

// the kit's files, bundled as text (kits/flap/ in the Kandinsky repository): path in the vault → content.
// Its pages go to `.kandinsky/pages/` (the vault's root stays the user's; the core lists that folder, so
// links and quick open find them); `exhaustive` because a glob skips dot-folders otherwise.
const KIT = Object.fromEntries(Object.entries(import.meta.glob("../../../kits/flap/**/*", { query: "?raw", import: "default", eager: true, exhaustive: true }) as Record<string, string>)
  .map(([p, text]) => [p.slice(p.indexOf("kits/flap/") + "kits/flap/".length), text]));
const PAGES = ".kandinsky/pages/";
/** Where a kit file may already be: its path, or (a page) the vault's root, where older kits put it. */
const START = "Start here.md";
/** Where a kit file is written: as in the kit, except its one root note, which goes to the notes folder. */
const kitPlace = (p: string): string => { const d = (settings.config?.notes.dir ?? "notes").replace(/^\/+|\/+$/g, ""); return p === START && d ? `${d}/${p}` : p; };
const placesOf = (p: string): string[] => (p.startsWith(PAGES) ? [p, p.slice(PAGES.length)] : p === START ? [kitPlace(p), p] : [p]);
const present = async (p: string): Promise<string | null> => { for (const at of placesOf(p)) if (await exists(at)) return at; return null; };

/** Lists what the kit would add; writes only the files that are not in the vault, and only when asked. */
async function installKit(): Promise<void> {
  const paths = Object.keys(KIT).sort();
  const there = new Map((await Promise.all(paths.map(async (p) => [p, await present(p)] as const))).filter((e): e is [string, string] => !!e[1]));
  const missing = paths.filter((p) => !there.has(p));
  pick({
    placeholder: missing.length ? `The starter kit would add ${missing.length} file${missing.length === 1 ? "" : "s"} (nothing is replaced)` : "Every file of the starter kit is already in this vault", tag: "Starter kit", icon: "file-text",
    items: [
      ...(missing.length ? [{ value: "install", title: `Add the ${missing.length} missing file${missing.length === 1 ? "" : "s"}`, icon: "plus" as const, section: "Confirm" }] : []),
      { value: "cancel", title: missing.length ? "Cancel" : "Close", section: "Confirm" },
      ...paths.map((p) => ({ value: there.has(p) ? `open:${there.get(p)}` : `new:${p}`, title: kitPlace(p), detail: there.has(p) ? `already in the vault${there.get(p) === p ? "" : ` (${there.get(p)})`} — kept as it is` : "new", icon: "file-text" as const, section: "Files" })),
    ],
    onpick: async (v) => {
      if (v.startsWith("open:")) return openPath(v.slice(5));
      if (v !== "install") return;
      try {
        // checked again at the moment of writing: a file made meanwhile is still never replaced
        for (const p of missing) if (!(await present(p))) await api.putFile(kitPlace(p), KIT[p]);
        toast("Starter kit added", `${missing.length} files. “Start here” explains them.`, "success");
        openPath(kitPlace(START));
      } catch (e) { toast("The starter kit was not fully added", errText(e), "error", 9000); }
    },
  });
}

export const notesActions: Action[] = [
  { id: "ui.note.evergreen", title: "New evergreen note…", icon: "file-text", run: () => void import("./evergreen").then(m => m.newEvergreen()) },
  { id: "ui.notes.evergreen", title: "Browse evergreen notes", icon: "file-text", run: () => void import("./evergreen").then(m => m.showEvergreen()) },
  { id: "ui.note.new", title: "New note from a template…", icon: "file-text", label: "New note from a template…", keys: "Super+N", alsoKeys: ["Alt+N"], run: newFromTemplate },
  { id: "ui.kit.install", title: "Starter kit: add the note system's files (inbox, next actions, templates)…", run: () => void installKit() },
];
