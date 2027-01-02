// Oracle vault explorer conventions (.obsidian/snippets/oracle-explorer.css & vault-colors.css):
// hides AI agent plumbing from the FileTree by default (while keeping every file linkable and searchable),
// and assigns Bauhaus "Several Circles" pigments to semantic wiki/research folders.
import { api, ApiError } from "./api";
import type { MenuItem } from "./menu";
import { dirOf } from "./paths";
import { load, save } from "./prefs";
import { reloadOnChange } from "./reload-on-change";
import { settings } from "./settings.svelte";
import { toast } from "./state.svelte";
import { errText } from "./text";
import { treeView } from "./tree-view.svelte";

export const HIDE_PLUMBING_KEY = "kandinsky.hideAgentPlumbing";
const FOLDERS_FILE = ".kandinsky/agent-folders.json";

export const oracleExplorer = $state({
  hidePlumbing: load<boolean>(HIDE_PLUMBING_KEY, true),
  folders: [] as string[],
  saving: false,
  error: "",
});
const folders = $derived(new Set(oracleExplorer.folders));

export function setHidePlumbing(hide: boolean): void {
  oracleExplorer.hidePlumbing = hide;
  save(HIDE_PLUMBING_KEY, hide);
}

export function toggleHidePlumbing(): void {
  setHidePlumbing(!oracleExplorer.hidePlumbing);
}

const PLUMBING_EXACT = new Set([
  "AGENTS.md",
  "CLAUDE.md",
  "zAI",
  "zMeta",
  "zAttachments",
  "genkan",
  "wiki/hot.md",
  "wiki/index.md",
  "wiki/log.md",
  "wiki/overview.md",
  "wiki/meta",
]);

const PLUMBING_PREFIXES = [
  "zAI/",
  "zMeta/",
  "zAttachments/",
  "genkan/",
  "wiki/meta/",
];

function normPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

function builtIn(path: string): boolean {
  return !!settings.config?.developer_mode && (PLUMBING_EXACT.has(path) || PLUMBING_PREFIXES.some((pre) => path.startsWith(pre)));
}

/** Match whole folders, including descendants. A file replacing a removed folder stays visible. */
export function isAgentPlumbing(path: string, directory: boolean): boolean {
  if (builtIn(path)) return true;
  for (let p = directory ? path : dirOf(path); p; p = dirOf(p)) if (folders.has(p)) return true;
  return false;
}

/** Explicitly opening a hidden folder still gives access to its contents. */
export function hideAgentFolder(path: string): boolean {
  return !treeView.showAll && oracleExplorer.hidePlumbing && folders.has(path);
}

function folderPath(value: string): string {
  const path = value.replace(/\\/g, "/").replace(/\/+$/, "").replace(/\/{2,}/g, "/");
  if (!path || /^(?:\/|[a-z]:)/i.test(path) || /[\u0000-\u001f]/.test(path) || path.split("/").some(part => part === "." || part === "..")) {
    throw Error("Enter a folder path relative to the vault, such as Projects/Agents.");
  }
  return path;
}

async function readFolders() {
  const doc = await api.exists(FOLDERS_FILE) ? await api.editorFile(FOLDERS_FILE) : null;
  if (!doc) return { doc, paths: new Set<string>() };
  try {
    const list: unknown = JSON.parse(doc.text);
    if (!Array.isArray(list) || !list.every(p => typeof p === "string")) throw Error();
    return { doc, paths: new Set(list.map(folderPath)) };
  } catch {
    throw Error(`Check ${FOLDERS_FILE}. It must contain a list of vault folders.`);
  }
}

let revision = 0;
export function initAgentFolders(): () => void {
  const refresh = async () => {
    const mine = ++revision;
    try {
      const { paths } = await readFolders();
      if (mine !== revision) return;
      oracleExplorer.folders = [...paths].sort();
      oracleExplorer.error = "";
    } catch (e) {
      if (mine === revision) oracleExplorer.error = errText(e);
    }
  };
  void refresh();
  return reloadOnChange(refresh, { wait: 100, wants: p => p === FOLDERS_FILE });
}

/** A concurrent edit can add other folders. Reapply just this path to the newest list. */
export async function setAgentFolder(value: string, add: boolean): Promise<void> {
  const path = folderPath(value);
  if (oracleExplorer.saving) throw Error("Wait for the previous change to finish.");
  oracleExplorer.saving = true;
  try {
    if (add) {
      if (builtIn(path)) throw Error("Developer mode already includes this folder.");
      const entries = await api.tree(dirOf(path), true);
      if (!entries.some(e => e.kind === "dir" && e.path === path)) throw Error("Choose an existing folder in this vault.");
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const { doc, paths } = await readFolders();
      if (paths.has(path) !== add) {
        if (add) paths.add(path); else paths.delete(path);
        const text = JSON.stringify([...paths].sort(), null, 2) + "\n";
        try {
          const result = doc
            ? await api.putFile(FOLDERS_FILE, text, doc.mtime, false, false, false, { ifMatch: doc.tag, onTag: () => {} })
            : await api.createFile(FOLDERS_FILE, text);
          if (!result.written) continue;
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) continue;
          throw e;
        }
      }
      revision++;
      oracleExplorer.folders = [...paths].sort();
      oracleExplorer.error = "";
      return;
    }
    throw Error("The agent folder list changed in another window. Try again.");
  } finally { oracleExplorer.saving = false; }
}

/** Only local folder rows offer this. The list never changes the vault index or its files. */
export function plumbingFolderItems(path: string): MenuItem[] {
  const remove = folders.has(path);
  if (!path || (!remove && builtIn(path))) return [];
  return [{
    label: remove ? "Remove from agent plumbing" : "Add to agent plumbing",
    icon: "eye", disabled: oracleExplorer.saving,
    run: () => void setAgentFolder(path, !remove).then(() => {
      const message = remove ? "Removed from agent plumbing" : "Added to agent plumbing";
      const detail = !remove && treeView.showAll ? "Hide hidden files to hide this folder." :
        !remove && !oracleExplorer.hidePlumbing ? "Hide agent plumbing in Settings → Appearance." : path;
      toast(message, detail);
    }, e => toast("Could not change agent folders", errText(e), "error")),
  }];
}

export interface FolderTint {
  color: string;
  dot?: string;
}

/** Bauhaus "Several Circles" semantic pigment for Oracle wiki and problem folders. */
export function folderTint(path: string | undefined): FolderTint | null {
  if (!settings.config?.developer_mode || !path) return null;
  const p = normPath(path);
  if (p === "wiki/concepts" || p.startsWith("wiki/concepts/")) {
    return { color: "var(--accent)", dot: "var(--accent)" };
  }
  if (p === "wiki/sources" || p.startsWith("wiki/sources/")) {
    return { color: "var(--green)", dot: "var(--green)" };
  }
  if (p === "wiki/entities" || p.startsWith("wiki/entities/")) {
    return { color: "var(--purple)", dot: "var(--purple)" };
  }
  if (p === "wiki/meta" || p.startsWith("wiki/meta/")) {
    return { color: "var(--cyan)", dot: "var(--cyan)" };
  }
  if (p === "problems" || p.startsWith("problems/")) {
    return { color: "var(--yellow)", dot: "var(--yellow)" };
  }
  if (p === "wiki") {
    return { color: "var(--cyan)" };
  }
  return null;
}
