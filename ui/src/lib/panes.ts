// Pane kinds (ARCHITECTURE.md "UI"). A pane is described by a PaneSpec; its id, title and icon
// derive from the spec by exhaustive switches, so adding a kind fails `npm run check` until handled.
import { sideToolOf } from "./side-tools.svelte";
import type { PtyPreset, RelPath } from "./types";
import { isIconName } from "./icons";
import { basename, IMAGE_RE, shownName } from "./paths";

export type PaneSpec =
  | { kind: "today" }
  | { kind: "calendar"; date?: string; view?: "month" | "week" | "agenda" | "day" }
  | { kind: "editor"; path: RelPath; line?: number }
  | { kind: "terminal"; preset: PtyPreset; n: number; /** the user's name for it (double-click the tab) */ title?: string; /** run directly (no interactive shell); the tab closes when it ends */ command?: string; /** a Claude tab's own session id: resumed when the layout is restored */ session?: string; /** an AI agent a plugin declares (`<plugin>/<id>`, agent_terminals.rs); its tab is an agent tab like Claude's */ agent?: string }
  | { kind: "files" }
  // the file explorer (Dolphin-like): a folder of a file source — the vault, an SSH host, a copyparty server (lib/file-sources.svelte.ts)
  | { kind: "explorer"; source: string; place: string; path?: string; /** the entry to select there (a file shown in it) */ select?: string;
    /** A local folder or Daybook project viewed as a live Base. */
    materials?: boolean; project?: string;
    /** a second explorer on the same place (split beside the first) */ n?: number }
  | { kind: "search"; q?: string }
  | { kind: "pdf"; path: RelPath; /** open at this page (a search hit inside the PDF) */ page?: number; /** and select these words on it (lib/pdf-place.ts) */ quote?: string; /** or flash this annotation */ annotation?: string }
  | { kind: "image"; path: RelPath }
  | { kind: "web"; url: string }
  | { kind: "settings" }
  | { kind: "git" }
  | { kind: "commit"; hash: string; subject?: string }
  | { kind: "diff"; path: RelPath; staged: boolean }
  /** `view`: a named view of the table's note to show (`x.csv#view=Cheap`, lib/csv/views.ts) */
  | { kind: "table"; path: RelPath; view?: string }
  /** `view`: the base's view to show first (`![[x.base#View]]`, `[[x.base#View]]`) */
  | { kind: "base"; path: RelPath; view?: string }
  // a .page layout file (rows/columns of blocks) — the home screen is one; title from the file
  | { kind: "page"; path: RelPath; title?: string }
  // Jupyter (.ipynb) computational notebooks
  | { kind: "notebook"; path: RelPath }
  | { kind: "excalidraw"; path: RelPath; page?: string } // `page`: shown at open (an embed's `#Page 2`, draw-pages.ts frameRef)
  | { kind: "canvas"; path: RelPath }
  | { kind: "outline" }
  | { kind: "commands" }
  | { kind: "research"; tool?: "vault" | "workspaces" | "manuscripts" | "citations" }
  | { kind: "graph" }
  // a workspace plugin's view (.kandinsky/plugins/<id>/); title and icon travel with the spec so a
  // restored layout can label the tab before the plugin list has loaded
  | { kind: "plugin"; id: string; title?: string; icon?: string; /** the file it was opened with (Open with…) */ path?: RelPath; /** what the pane shows (a host, an account): `kandinsky.openView(arg)`; one tab per value */ arg?: string; /** the link's `#…` it was opened at (`kandinsky.anchor`); not part of its id */ anchor?: string }
  // any block (lib/blocks.ts) alone in a tab: its YAML and the document whose context it reads
  | { kind: "block"; src: string; doc: RelPath; title?: string; /** the tab's icon, an IconName (default: a chart) */ icon?: string };

export type PaneKind = PaneSpec["kind"];

// Every pane kind, for coverage (the UX audit reports kinds no journey opened). A Record keyed by
// PaneKind: forgetting a new kind here is a compile error, not a silent gap.
const KINDS: Record<PaneKind, true> = {
  today: true, calendar: true, editor: true, terminal: true, files: true, search: true, pdf: true, image: true, web: true,
  settings: true, git: true, commit: true, diff: true, table: true, base: true, notebook: true, excalidraw: true,
  canvas: true, outline: true, plugin: true, commands: true, research: true, graph: true, page: true, block: true, explorer: true,
};
export const PANE_KINDS = Object.keys(KINDS) as PaneKind[];
export type SpecOf<K extends PaneKind> = Extract<PaneSpec, { kind: K }>;

export { basename };
// names every folder of a kind repeats (a folder's index.md, an old paper's notes.md): told apart by the folder
const GENERIC = /^(notes|index|readme|info|main|_index)\.\w+$/i;
/** A file's name on a tab (no extension): its own, or `folder · name` when the name alone says nothing. */
export function tabName(path: string): string {
  const parts = path.split("/"), name = parts.pop() || path, folder = parts.pop();
  return folder && GENERIC.test(name) ? `${folder} · ${shownName(name)}` : shownName(name);
}

export function paneId(s: PaneSpec): string {
  switch (s.kind) {
    case "today":
    case "calendar":
    case "files":
    case "search":
    case "settings":
    case "git":
    case "outline":
    case "commands":
    case "graph":
      return s.kind;
    case "research": return s.tool ? "research:" + s.tool : "research";
    case "plugin":
      return s.path ? `plugin:${s.id}:${s.path}` : s.arg !== undefined ? `plugin:${s.id}#${s.arg}` : `plugin:${s.id}`;
    case "commit":
      return `commit:${s.hash}`;
    case "diff":
      return `diff:${s.staged ? "staged" : "work"}:${s.path}`;
    case "editor":
    case "pdf":
    case "image":
    case "table":
    case "base":
    case "page":
    case "notebook":
    case "excalidraw":
    case "canvas":
      return `${s.kind}:${s.path}`;
    case "terminal":
      return `terminal:${s.preset}:${s.n}`;
    case "explorer":
      if (s.materials) return "materials:" + JSON.stringify([s.path ?? "", s.project]);
      return `explorer:${s.source}:${s.place}${s.n ? `:${s.n}` : ""}`; // where it opened: it may wander since (its title says where it is)
    case "web":
      return `web:${s.url}`;
    case "block":
      return `block:${s.doc}:${hash(s.src)}`;
  }
}

/** A short stable id for a text (djb2): a block tab's identity is its YAML. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** `type: runs.plot` → "runs.plot" (the first line that names the block; "list" when none does). */
export const blockType = (src: string) => /^\s*type:\s*["']?([\w.:-]+)/m.exec(src)?.[1] ?? "list";

export function paneTitle(s: PaneSpec): string {
  switch (s.kind) {
    case "today": return "Home";
    case "calendar": return s.date ? `Calendar · ${s.date}` : "Calendar";
    case "files": return "Files";
    case "explorer": return s.materials ? (s.project || (s.path && basename(s.path)) || "Files & Bases") : s.path ? basename(s.path) : s.place || "Files";
    case "search": return "Search";
    case "editor":
    case "pdf":
    case "image":
    case "table":
    case "base":
    case "notebook":
    case "excalidraw":
    case "canvas":
      return tabName(s.path);
    case "page": return s.title ?? shownName(s.path);
    case "terminal": return s.title || (s.preset === "claude" ? "Agent" : s.n > 1 ? `Shell ${s.n}` : "Shell");
    case "settings": return "Settings";
    case "outline": return "Outline";
    case "commands": return "Commands";
    case "research": return s.tool ? { vault: "Vault health", workspaces: "Portable workspaces", manuscripts: "Manuscripts", citations: "Citations" }[s.tool] : "Journal";
    case "graph": return "Graph";
    case "plugin": return s.path ? shownName(s.path) : (s.title ?? s.arg ?? s.id);
    case "git": return "Git";
    case "commit": return s.hash.slice(0, 7) + (s.subject ? ` ${s.subject.length > 28 ? s.subject.slice(0, 27) + "…" : s.subject}` : "");
    case "diff": return `${shownName(s.path)} (${s.staged ? "staged" : "changes"})`;
    case "web": {
      try { return new URL(s.url).host || s.url; } catch { return s.url; }
    }
    case "block": return s.title ?? blockType(s.src);
  }
}

export type IconName =
  | "graph"
  | "today" | "home" | "files" | "search" | "lecture" | "command" | "file" | "file-code" | "file-text" | "file-plus" | "pdf"
  | "image" | "terminal" | "claude" | "globe" | "mail" | "folder" | "folder-open" | "chevron" | "close" | "edit" | "trash"
  | "eye" | "check" | "circle" | "commit" | "clock" | "sun" | "moon" | "plus" | "minus" | "more" | "refresh" | "zoom"
  | "settings" | "git" | "panel-bottom" | "panel-right" | "chevron-down" | "table" | "library" | "copy" | "scissors" | "clipboard" | "select-all" | "link" | "outline" | "plugin" | "chart"
  | "error" | "warning" | "undo" | "arrow-up" | "arrow-down" | "download" | "folder-plus" | "upload" | "columns" | "arrow-left" | "arrow-right" | "pin" | "panel-left"
  | "calendar" | "flag" | "repeat" | "chevrons-up" | "chevrons-down" | "return" | "hash" | "sigma" | "inbox" | "bell" | "server" | "grid" | "rows"
  | "pen" | "headphones" | "ballpoint" | "highlighter" | "eraser" | "pointer" | "hand" | "redo" | "maximize" | "sliders"
  | "folder-tree" | "move-out" | "move-in" | "external-link" | "user" | "key" | "film"
  | "bold" | "italic" | "code" | "heading" | "list" | "list-ordered" | "list-todo" | "quote"
  | "contents" | "pages" | "bookmark" | "notes" | "text" | "underline" | "strike" | "sticky" | "crop" | "stamp"
  | "mic" | "camera" | "indent" | "outdent" | "brackets" | "keyboard-down";

export function paneIcon(s: PaneSpec): IconName {
  switch (s.kind) {
    case "today": return "home";
    case "calendar": return "calendar";
    case "files": return "files";
    case "explorer": return s.materials ? "table" : s.source === "vault" ? "folder-open" : "server";
    case "search": return "search";
    case "editor": return fileIcon(s.path);
    case "pdf": return "pdf";
    case "image": return "image";
    case "terminal": return s.preset === "claude" ? "claude" : "terminal";
    case "web": return "globe";
    case "settings": return "settings";
    case "git": return "git";
    case "commit": return "commit";
    case "diff": return "git";
    case "table":
    case "base":
      return "table";
    case "page": return s.path === "Home.page" ? "home" : "today";
    case "notebook": return "sigma";
    case "excalidraw":
      return "edit";
    case "canvas":
      return "grid";
    case "outline": return "outline";
    case "commands": return "command";
    case "research": return s.tool === "vault" ? "search" : s.tool === "workspaces" ? "grid" : s.tool === "citations" ? "graph" : s.tool ? "file-text" : "edit";
    case "graph": return "graph";
    case "plugin": return s.icon && isIconName(s.icon) ? s.icon : "plugin";
    case "block": return s.icon && isIconName(s.icon) ? s.icon : "chart";
  }
}

/** Delimited data opens as a table (the pane has a "view as text" switch). */
export const TABLE_RE = /\.(tsv|csv|tab|xlsx)$/i;
const CODE_RE = /\.(rs|py|ts|js|mjs|cjs|tsx|jsx|svelte|c|h|cc|cpp|hpp|go|java|kt|jl|f90|f|sh|zsh|bash|toml|ya?ml|json|lua|rb|css|scss|html|tex|bib|nix|cmake|sql)$/i;

export const NOTEBOOK_RE = /\.(?:ipynb|wln)$/i;

export function fileIcon(path: string): IconName {
  if (/\.canvas$/i.test(path)) return "grid";
  if (/\.(excalidraw|rnote|excalidraw\.md)$/i.test(path)) return "edit";
  if (NOTEBOOK_RE.test(path)) return "sigma";
  if (/\.pdf$/i.test(path)) return "pdf";
  if (IMAGE_RE.test(path)) return "image";
  if (TABLE_RE.test(path) || /\.base$/i.test(path)) return "table";
  if (/\.(md|markdown|txt)$/i.test(path)) return "file-text";
  if (CODE_RE.test(path)) return "file-code";
  return "file";
}

/** Which pane opens a file: PDFs and images get viewers, everything else the editor. */
/** The view a table link names: `x.csv#view=Cheap` → "Cheap". */
export const tableViewIn = (anchor?: string) => /^view=(.+)$/.exec(anchor?.trim() ?? "")?.[1].trim() || undefined;

export function specForPath(path: RelPath, line?: number, anchor?: string): PaneSpec {
  if (/\.canvas$/i.test(path)) return { kind: "canvas", path };
  if (/\.excalidraw(\.md)?$/i.test(path)) return { kind: "excalidraw", path }; // .md: the Obsidian plugin's format
  if (NOTEBOOK_RE.test(path)) return { kind: "notebook", path };
  if (/\.pdf$/i.test(path)) return line === undefined ? { kind: "pdf", path } : { kind: "pdf", path, page: line }; // a PDF's "line" is its page
  if (IMAGE_RE.test(path)) return { kind: "image", path }; // SVG too, as a picture; "Open with" → the text editor for its code
  if (TABLE_RE.test(path)) return tableViewIn(anchor) ? { kind: "table", path, view: tableViewIn(anchor) } : { kind: "table", path };
  if (/\.base$/i.test(path)) return anchor?.trim() ? { kind: "base", path, view: anchor.trim() } : { kind: "base", path };
  if (/\.page$/i.test(path)) return { kind: "page", path };
  return line === undefined ? { kind: "editor", path } : { kind: "editor", path, line };
}

/** "Document" panes live in the main area; tools (files/search) go to the side, terminals below. */
export type PaneZone = "main" | "side" | "bottom";
/** Where a pane goes. A block is in the main zone unless it is a plugin's side tool. */
export const specZone = (s: PaneSpec): PaneZone => (s.kind === "block" && sideToolOf(s.src) ? "side" : paneZone(s.kind));

export function paneZone(k: PaneKind): PaneZone {
  switch (k) {
    case "files":
    case "search":
    case "git":
    case "outline":
      return "side";
    case "terminal":
      return "bottom";
    case "today":
    case "calendar":
    case "editor":
    case "pdf":
    case "image":
    case "web":
    case "settings":
    case "commit":
    case "diff":
    case "table":
    case "base":
    case "page":
    case "notebook":
    case "excalidraw":
    case "canvas":
    case "plugin":
    case "commands":
    case "research":
    case "graph":
    case "block":
    case "explorer":
      return "main";
  }
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
/** The block that shows this pane inside a note (the reverse of specFromOptions), or null for a
 *  pane that is not a thing to embed (a terminal, a commit, another block's own tab). */
export function embedOptions(s: PaneSpec): Record<string, string> | null {
  switch (s.kind) {
    case "today": case "calendar": case "files": case "git": case "outline": case "commands":
    case "graph":
      return {};
    case "research": return s.tool ? null : {};
    case "search": return s.q ? { q: s.q } : {};
    case "table": return s.view ? { path: s.path, view: s.view } : { path: s.path };
    case "base": return s.view ? { path: s.path, table: s.view } : { path: s.path }; // the block's option is `table`
    case "editor": case "pdf": case "image": case "excalidraw": case "canvas": case "page": case "notebook":
      return { path: s.path };
    default: return null;
  }
}

let embeddedTerminals = 1000; // terminal numbers for embedded shells, clear of the tabs' 1, 2, 3…

/** The pane a block's options describe (`{ view: pdf, path: a.pdf }`), or what is missing, as text.
 *  Exhaustive over PaneKind: a new kind must say here how it is embedded. */
export function specFromOptions(kind: PaneKind, o: Record<string, unknown>): PaneSpec | string {
  const path = str(o.path);
  const needPath = `a ${kind} block needs \`path:\` (a file in the workspace)`;
  switch (kind) {
    case "today":
    case "files":
    case "settings":
    case "git":
    case "outline":
    case "commands":
    case "research":
    case "graph":
      return { kind };
    case "calendar":
      return {
        kind: "calendar",
        date: str(o.date),
        view: o.view === "month" || o.view === "week" || o.view === "agenda" || o.view === "day" ? o.view : undefined,
      };
    case "search": return { kind, q: str(o.q) };
    case "editor":
    case "pdf":
    case "image":
    case "notebook":
    case "excalidraw":
    case "canvas":
      return path ? { kind, path } : needPath;
    case "base": return path ? { kind, path, view: str(o.table) || undefined } : needPath;
    case "table": return path ? { kind, path, view: str(o.view) } : needPath;
    case "page": return path ? { kind, path, title: str(o.title) } : needPath;
    case "diff": return path ? { kind, path, staged: o.staged === true } : needPath;
    case "commit": return str(o.hash) ? { kind, hash: str(o.hash)! } : "a commit block needs `hash:`";
    case "web": return str(o.url) ? { kind, url: str(o.url)! } : "a web block needs `url:`";
    // `n` and `title`: a pinned terminal keeps its number and name (lib/bookmarks.svelte.ts)
    case "terminal": return { kind, preset: o.preset === "agent" || o.preset === "claude" ? "claude" : "shell", n: typeof o.n === "number" ? o.n : ++embeddedTerminals, title: str(o.title) };
    case "plugin": return str(o.id) ? { kind, id: str(o.id)!, path, title: str(o.title), icon: str(o.icon), arg: str(o.arg), anchor: str(o.anchor) } : "a plugin block needs `id:`";
    case "block": return "a block cannot embed itself";
    case "explorer": return { kind, source: str(o.source) ?? "vault", place: str(o.place) ?? "", path,
      ...(o.materials === true ? { materials: true, project: str(o.project), select: str(o.select) } : {}),
      n: typeof o.n === "number" ? o.n : undefined };
  }
}
