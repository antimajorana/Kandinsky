// Typed client for the Kandinsky HTTP + WebSocket API v0 (docs/ARCHITECTURE.md).
// Every HTTP request carries `x-kandinsky: 1` (the server's CSRF guard); WebSockets rely on Origin.
import type { CaptureKey } from "./gen/CaptureKey";
import type {
  ApiErrorBody, CaptureResult, CmdResult, CommandInfo, FileDoc, PtyPreset, PtyControl,
  PutFileResult, RelPath, ReplaceRequest, TaskTicked, LinkTarget, ReplaceResult, SearchResult, ServerEvent, Today, TreeEntry, UiState, Workspace,
  ConfigDoc, WorkspaceConfig, GitCommit, CommitDetail, GitStatus, Patch, GitCommitted, GitDiscarded, GitSynced,
  ServerState, ServerOptions, AgentsState, Me, PluginFetchRequest, PluginFetchResponse,
} from "./types";

import { emitPluginEvent } from "./plugin-events";

import { basename } from "./paths";
import type { VaultList } from "./gen/VaultList";
import type { GuestInfo } from "./gen/GuestInfo";
import type { Plugin } from "./gen/Plugin";
import type { CaptureHint } from "./gen/CaptureHint";
import type { CaptureList } from "./gen/CaptureList";
import type { TriageRequest } from "./gen/TriageRequest";
import type { CaptureDay } from "./gen/CaptureDay";

declare global {
  interface Window { __KANDINSKY_API__?: string }
}


/** Origin of the API. Empty = same origin (Vite proxy in dev, kandinsky-core serving dist in prod). */
export const apiBase = (): string => (typeof window !== "undefined" && window.__KANDINSKY_API__) || "";
/** A sessionStorage key of this window's vault: a vault switch loads the other vault in the same window, which keeps
 *  its sessionStorage — unscoped, the next vault restored this one's tabs and took over its terminals. */
export const vaultScoped = (key: string): string => `${key}@${apiBase() || "/"}`;

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly body?: unknown) {
    super(message);
  }
  /** On 409 the server reports the current on-disk mtime (ms). */
  get diskMtime(): number | undefined {
    const b = this.body as ApiErrorBody | undefined;
    return typeof b === "object" && b && typeof b.mtime === "number" ? b.mtime : undefined;
  }
}

type Query = Record<string, string | number | undefined>;
/** How the task list is asked for (`Ask` in crates/kandinsky-core/src/task_suggest.rs). */
export type TaskAsk = { explicit?: boolean; at?: boolean; browse?: boolean; keepEnter?: boolean };

function url(path: string, query?: Query, base = apiBase()): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) qs.set(k, String(v));
  const s = qs.toString();
  return `${base}${path}${s ? `?${s}` : ""}`;
}

let bridgeAsked = 0;
/** The gate's sign-in for the server this page reaches through the bridge; once it lets the page in, a reload. */
function signInThroughBridge(page: string): void {
  if (Date.now() - bridgeAsked < 60_000) return;
  bridgeAsked = Date.now();
  window.open(`/signin/door?url=${encodeURIComponent(page)}`, "_blank"); // the desktop app catches it (its own core)
  const t = setInterval(() => {
    void fetch(url("/api/workspace"), { headers: { "x-kandinsky": "1" } }).then((r) => { if (r.ok) { clearInterval(t); location.reload(); } }, () => {});
  }, 2500);
  setTimeout(() => clearInterval(t), 300_000);
}

/** A page served by a server behind a sign-in gate (Authelia's forward-auth): once the gate's session ends, every call
 *  is redirected to the gate's own domain, which the browser refuses (CORS) as a bare "Failed to fetch" — the page sat
 *  empty, nothing said why. A call failing so is asked again without following redirects; a redirect means the gate
 *  wants a sign-in, and the page is loaded again, which goes through the sign-in and comes back here. At most once a
 *  minute (a gate that keeps redirecting must not reload the page in a loop). */
async function signInAgainIfGated(to: string): Promise<void> {
  if (typeof location === "undefined" || /^https?:/.test(to)) return; // only the page's own server (a remote vault through the bridge has its own door)
  const KEY = "kandinsky.gate-reload";
  try { if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return; } catch { return; }
  let gated = false;
  try { gated = (await fetch(to, { headers: { "x-kandinsky": "1" }, redirect: "manual" })).type === "opaqueredirect"; } catch { /* offline: not a gate */ }
  if (!gated) return;
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* no storage: still once, this page */ }
  console.warn("[kandinsky] the server's sign-in ended: loading the page again to sign in");
  location.reload();
}

// Every call goes to this vault's own core (apiBase): a mirrored vault's writes are local, and the core asks the server
// for a lease first (core mirror_guard.rs; docs/design/DESIGN-mirror-v2.md). `base: ""` is the desktop's own core
// whatever vault the page shows (ownCore).
async function request<T>(method: string, path: string, opts: { query?: Query; body?: unknown; base?: string; signal?: AbortSignal; keepalive?: boolean; ifMatch?: string; onTag?: (tag:string) => void } = {}): Promise<T> {
  const headers: Record<string, string> = { "x-kandinsky": "1" };
  if (opts.ifMatch) headers["if-match"] = opts.ifMatch;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const to = url(path, opts.query, opts.base);
  let res: Response;
  try {
    res = await fetch(to, {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
      keepalive: opts.keepalive,
    });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === "AbortError")) void signInAgainIfGated(to);
    throw e;
  }
  const text = await res.text();
  let data: unknown = undefined;
  try { data = text ? JSON.parse(text) : undefined; } catch { data = text; }
  if (!res.ok) {
    // a vault on a server through the desktop's bridge (core remote_bridge.rs): the gate wants a sign-in — its page in
    // a window of the app (the door, as for the plugins; a security key works there), then this page again
    if (res.status === 401 && apiBase().startsWith("/remote/") && typeof data === "object" && data && "signin" in data) signInThroughBridge(String((data as { signin: { url: string } }).signin.url));
    // server mode: the session ended (signed out elsewhere, 30 days unused) → the sign-in page, then back here
    if (res.status === 401 && !/^https?:/.test(apiBase()) && typeof location !== "undefined") location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    const msg = typeof data === "object" && data && "error" in data ? String((data as { error: unknown }).error) : text || res.statusText;
    throw new ApiError(res.status, `${method} ${path}: ${res.status} ${msg}`, data);
  }
  opts.onTag?.(res.headers.get("etag") ?? "");
  return data as T;
}


/** The references library: whichever plugin can run and `provides = ["references"]` (catalog-papers ships it), asked
 *  by role, never by id; found once per plugin list (`forgetRoles` when it changes). */
let references: Promise<string | null> | null = null;
export const forgetRoles = (): void => { references = null; };
const referencesPlugin = (): Promise<string | null> =>
  (references ??= api.plugins().then((ps) => ps.find((p) => p.provides.includes("references") && p.has_helper && !p.blocked)?.id ?? null, () => null));
/** A call to its helper (typed: the answers are the core's Paper shapes). */
const papers = async <T>(method: string, params?: unknown, timeout?: number): Promise<T> => {
  const id = await referencesPlugin();
  if (!id) throw new Error("No references plugin is on: switch on Catalog · Papers (or another plugin that provides references) in Settings → Plugins");
  return request<T>("POST", `/api/plugins/${id}/helper`, { body: { method, params: params ?? null, timeout_secs: timeout } });
};
/** Is there one? Asked before listing: a missing helper answers 404, which the browser logs on every start of a vault
 *  without it (as a missing init.js would). */
const papersHere = (): Promise<boolean> => referencesPlugin().then((id) => id !== null);

/** A call to the desktop's own core, whatever vault this page shows (a server vault's page goes through its bridge). */
export const ownCore = <T>(method: string, path: string, body?: unknown): Promise<T> => request<T>(method, path, { body, base: "" });

const fileTag = (tag: string) => /^"file-[0-9a-f]{64}"$/.test(tag) ? tag : "";

async function versioned<T>(read: (onTag: (tag: string) => void) => Promise<T>) {
  let tag = "";
  const doc = await read(value => { tag = fileTag(value); });
  return { ...doc, tag };
}

export const api = {
  backup: (action?: "choose" | "run" | "enable" | "disable" | "verify" | "reveal") => request<{
    folder: string; daily: boolean; failure: string | null;
    last: { name: string; time: number; files: number; bytes: number; digest: string } | null;
  }>(action ? "POST" : "GET", "/api/backups", { body: action }),
  vaults: () => request<VaultList>("GET", "/api/vaults"),
  /** A vault's sync state in plain words (core sync_state.rs): this window's, or with `path` another vault on the list. */
  syncState: (path?: string) => request<import("./gen/SyncStatus").SyncStatus>("GET", "/api/sync/state", { query: { path: path || undefined } }),
  /** This window's vault becomes the one the capture box starts on. */
  vaultActive: () => request<void>("POST", "/api/vaults/active"),
  /** This window's guest folder (core guest.rs), `null` for a vault. */
  guest: () => request<GuestInfo | null>("GET", "/api/guest"),
  /** The guest window's Edit switch. */
  guestEdit: (on: boolean) => request<GuestInfo>("POST", "/api/guest/edit", { body: { on } }),
  /** The guest folders open in this desktop's core (Settings → Vaults). */
  guests: () => request<GuestInfo[]>("GET", "/api/guests"),
  /** A guest closed now: no longer served, its link and state removed, its files kept. */
  guestClose: (folder: string) => request<null>("POST", "/api/guests/close", { body: { folder } }),
  /** `blocked` filled by the core (the one rule); `android`: as the phone app sees them. */
  /** The vault's libraries (`[ui] libraries`, libraries.rs), one with its items, a folder or Base added. */
  libraries: () => request<import("./gen/LibraryInfo").LibraryInfo[]>("GET", "/api/libraries"),
  library: (id: string) => request<import("./gen/LibraryView").LibraryView>("GET", "/api/library", { query: { id } }),
  addLibrary: (req: Partial<import("./gen/LibraryAdd").LibraryAdd>) => request<import("./gen/LibrarySpec").LibrarySpec>("POST", "/api/libraries/add", { body: req }),
  plugins: (platform?: "android") => request<Plugin[]>("GET", "/api/plugins", { query: { platform } }),
  /** What a capture's text will become (capture.rs `describe`), for `vault` when it is not this window's. */
  describeCapture: (text: string, vault?: string) => request<CaptureHint>("POST", "/api/capture/describe", { body: { text, vault } }),
  captureDays: () => request<CaptureDay[]>("GET", "/api/capture/days"),
  /** Every capture and its state (captures.rs). */
  captures: () => request<CaptureList>("GET", "/api/captures"),
  /** One triage answer; 409 when the line changed since it was listed. */
  triageCapture: (req: TriageRequest) => request<void>("POST", "/api/captures/triage", { body: req }),
  /** Files opened lately (the usage journal), then changed lately: `limit` in all. */
  recent: (limit: number) => request<string[]>("GET", "/api/recent", { query: { limit } }),
  /** The ids of the commands run lately (the usage journal), newest first. */
  recentCommands: (limit: number) => request<string[]>("GET", "/api/recent/commands", { query: { limit } }),
  pluginData: (id: string, args?: unknown) => request<unknown>("POST", `/api/plugins/${encodeURIComponent(id)}/data`, { body: args }),
  me: () => request<Me>("GET", "/api/auth/me"),
  /** The core: its version, HTTP API level (`api`), plugin API, the commit it was built from, interface build and its
   *  terminal's shell (`posix`, `powershell`, `cmd`). */
  version: () => request<{ version: string; api: number; plugin_api?: number; commit?: string; ui: string; shell?: "posix" | "powershell" | "cmd" }>("GET", "/api/version"),
  /** A locked local core's one-time link for another window (local_lock.rs); 400 when the core is open. */
  localLink: () => request<{ url: string }>("POST", "/api/local/link"),
  signOut: () => request<void>("POST", "/api/auth/logout"),
  /** What a pen stroke was meant as (kandinsky-pen, the phone's recogniser): `x, y, t` triples, null triples between two
   *  strokes → the wire (pen-shapes.ts), `[0]` for none. */
  penShape: (xyt: (number | null)[], openink = true) => request<{ wire: number[] }>("POST", "/api/pen/shape", { body: { xyt, openink } }),
  server: () => request<ServerState>("GET", "/api/server"),
  serverOptions: (o: ServerOptions) => request<void>("PUT", "/api/server/options", { body: o }),
  serverPassword: (current: string | null, next: string) => request<void>("POST", "/api/server/password", { body: { current, new: next } }),
  serverGateKey: (header: string, key: string | null) => request<void>("PUT", "/api/server/gate-key", { body: { header, key } }),
  serverToken: (name: string, scope: "capture" | "full") => request<{ token: string }>("POST", "/api/server/tokens", { body: { name, scope } }),
  serverRevoke: (name: string) => request<void>("DELETE", `/api/server/tokens/${encodeURIComponent(name)}`),
  /** Sign-ins to services kept for the plugins (service_signin.rs): hosts and dates, never a cookie. */
  serviceSignins: () => request<import("./gen/Kept").Kept[]>("GET", "/api/signin/doors"),
  forgetServiceSignin: (host: string) => request<boolean>("DELETE", `/api/signin/doors/${encodeURIComponent(host)}`),
  oidcSignins: () => request<import("./gen/OidcSignin").OidcSignin[]>("GET", "/api/signin/tokens"),
  forgetOidcSignin: (key: string) => request<boolean>("DELETE", `/api/signin/tokens/${encodeURIComponent(key)}`),
  /** A gate's bypass keys (service_signin.rs): hosts and header only, never the key. `value` empty keeps the kept key.
   *  Always this machine's own core (`base: ""`), also on a server vault's page through the bridge: the key is what
   *  this machine sends to get past the server's gate, so it is kept here, never on the server. */
  signinBypasses: () => request<import("./gen/Bypass").Bypass[]>("GET", "/api/signin/bypass", { base: "" }),
  setSigninBypass: (rule: import("./gen/Bypass").Bypass, value: string) => request<boolean>("PUT", "/api/signin/bypass", { body: { ...rule, value }, base: "" }),
  forgetSigninBypass: (rule: import("./gen/Bypass").Bypass) => request<boolean>("DELETE", "/api/signin/bypass", { body: rule, base: "" }),
  /** Settings → AI agents (agents.rs): this machine's agents, each with its own token; 400 on a server (device tokens there). */
  agents: () => request<AgentsState>("GET", "/api/agents"),
  allowAgent: (name: string) => request<{ token: string; mcp: unknown }>("POST", "/api/agents", { body: { name } }),
  /** Whether the terminals Kandinsky starts for an agent get the shared agent's token (agents.rs TERMINAL_AGENT). */
  agentTerminals: (on: boolean) => request<void>("PUT", "/api/agents/terminals", { body: { on } }),
  revokeAgent: (name: string) => request<void>("DELETE", `/api/agents/${encodeURIComponent(name)}`),
  serverSignOutAll: () => request<{ ended: number }>("POST", "/api/server/signout-all"),
  workspace: () => request<Workspace>("GET", "/api/workspace"),
  /** Every file (the tree); `index`: the user's own only, the agent's (`editor.index_exclude`) left out. */
  exists: (path: RelPath) => request<boolean>("GET", "/api/exists", { query: { path } }),
  /** When a file was made (its property, first commit or birth) and last changed (today.rs `made`); null when gone. */
  fileMade: (path: RelPath) => request<import("./gen/Made").Made | null>("GET", "/api/file/made", { query: { path } }),
  /** `under`: only what is at or under that file or folder (a file event's path) */
  files: (o: { index?: boolean; under?: RelPath } = {}) => request<string[]>("GET", "/api/files", { query: { ...(o.index ? { index: "true" } : {}), ...(o.under !== undefined ? { under: o.under } : {}) } }),
  /** One folder's entries; `hidden`: dotfiles too, whatever `[files] show_hidden` says. */
  tree: (path?: RelPath, hidden = false) => request<TreeEntry[]>("GET", "/api/tree", { query: { path: path || undefined, hidden: hidden ? "true" : undefined } }),
  file: (path: RelPath) => request<FileDoc>("GET", "/api/file", { query: { path } }),
  editorFile: (path: RelPath) =>
    versioned(onTag => request<FileDoc>("GET", "/api/file", { query: { path }, onTag })),
  /** 409 (ApiError.status) when `base_mtime` is given and the file changed on disk (or, in a mirrored vault, this copy
   *  is behind the server's: core mirror_guard.rs). */
  /** `applyHere`: the caller (an editor holding the note) applies a template the save brings itself — the answer's
   *  `template.text` (core template_apply.rs). */
  putFile: (path: RelPath, text: string, base_mtime?: number, applyHere = false, keepalive = false, onlyNew = false,
            version?: { ifMatch?: string; onTag: (tag: string) => void }) =>
    request<PutFileResult>("PUT", "/api/file", { body: { path, text, ...(base_mtime === undefined ? (onlyNew ? { only_new: true } : {}) : { base_mtime }), ...(applyHere ? { apply_here: true } : {}) }, keepalive,
      ifMatch: version?.ifMatch, onTag: tag => version?.onTag(fileTag(tag)) })
      .then((r) => { if (r.written) emitPluginEvent({ type: "file:save", path }); return r; }),
  /** `template` merged into `text` (the note at `path` as an editor holds it): only what it lacks is added. */
  mergeTemplate: (path: RelPath, template: string, text: string, atCursor = false) =>
    request<import("./gen/TemplateMerged").TemplateMerged>("POST", "/api/note/merge-template", { body: { path, template, text, ...(atCursor ? { at_cursor: true } : {}) } }),
  /** Writes only if there is no such file (atomic on the server); `written: false` when one was there, kept as it is. */
  createFile: (path: RelPath, text: string) => request<PutFileResult>("PUT", "/api/file", { body: { path, text, only_new: true } }),
  today: () => request<Today>("GET", "/api/today"),
  /** What was made and what else changed on a day (default today). */
  activity: (day?: string) => request<import("./gen/DayActivity").DayActivity>("GET", "/api/activity", { query: { day } }),
  /** Today's log, made from the log template when it is not there yet. */
  todayLog: () => request<{ path: string; created: boolean }>("POST", "/api/log/today"),
  /** `vault`: capture into another known vault than this window's (the quick-capture window). */
  /** A capture just made, taken back while still as written (the Captured notice's Undo). */
  captureUndo: (r: CaptureResult) => request<void>("POST", "/api/capture/undo", { body: { path: r.path, line: r.line, source: r.source } }),
  capture: (text: string, vault?: string) => request<CaptureResult>("POST", "/api/capture", { body: vault ? { text, vault } : { text } }).then((r) => { emitPluginEvent({ type: "capture", path: r.path, text }); return r; }),
  /** A new note, optionally from a template; never replaces a file. */
  templates: () => request<import("./gen/TemplateInfo").TemplateInfo[]>("GET", "/api/note/templates"),
  newNote: (r: import("./gen/NewNote").NewNote) => request<import("./gen/NewNoteResult").NewNoteResult>("POST", "/api/note/new", { body: r }).then((n) => { emitPluginEvent({ type: "file:create", path: n.path }); return n; }),
  /** `agent`: also the agent's own files (editor.index_exclude), left out by default. */
  /** A definition outside the vault, read for a look (lsp.rs `peek`): `line` 0-based, as the language server says. */
  lspPeek: (uri: string, line: number) => request<import("./gen/LspPeek").LspPeek>("GET", "/api/lsp/peek", { query: { uri, line: String(line) } }),
  /** `pdf`: the PDFs' text instead of the files; `names`: only the names, no file read (answered at once).
   *  `lane`: the asker's own id (a Search pane's): a newer search in the same lane stops this one reading files. */
  search: (q: string, o: { case?: boolean; word?: boolean; regex?: boolean; agent?: boolean; pdf?: boolean; all?: boolean; names?: boolean; lane?: string } = {}, signal?: AbortSignal) =>
    request<SearchResult>("GET", "/api/search", { signal, query: { q, case: o.case ? "true" : undefined, word: o.word ? "true" : undefined, regex: o.regex ? "true" : undefined, agent: o.agent ? "true" : undefined, pdf: o.pdf ? "true" : undefined, all: o.all ? "true" : undefined, names: o.names ? "true" : undefined, lane: o.lane } }),
  /** The plugins' answers to a search (mail…), a group per plugin; each hit opens through `pluginTool(plugin, open.tool, open.args)`. */
  searchPlugins: (q: string, signal?: AbortSignal) => request<import("./gen/PluginHits").PluginHits[]>("GET", "/api/search/plugins", { signal, query: { q } }),
  /** Every tag with its number of notes; a tag's notes are `search("tag:<name>").files`. */
  tags: () => request<import("./gen/TagCount").TagCount[]>("GET", "/api/tags"),
  /** A tag renamed in every note, the tags nested under it too (core tags.rs `rename`). */
  renameTag: (from: string, to: string) => request<import("./gen/TagRenamed").TagRenamed>("POST", "/api/tags/rename", { body: { from, to } }),
  /** What to offer while a task is typed (task_suggest.rs). */
  taskSuggest: (before: string, o: TaskAsk = {}) =>
    request<import("./gen/TaskSuggest").TaskSuggest | null>("GET", "/api/tasks/suggest", { query: { before, explicit: String(!!o.explicit), at: String(!!o.at), browse: String(!!o.browse), keep_enter: String(!!o.keepEnter) } }),
  /** Rewrites the matching files on disk (see search::replace). */
  replace: (r: ReplaceRequest) => request<ReplaceResult>("POST", "/api/replace", { body: r }),
  commands: () => request<CommandInfo[]>("GET", "/api/commands"),
  cmd: (id: string, args: Record<string, unknown> = {}) =>
    request<CmdResult>("POST", `/api/cmd/${encodeURIComponent(id)}`, { body: { args } }),
  /** Raw bytes (PDF, images). Fetched with the header, so it works under the CSRF guard. */
  thumb: async (path: RelPath, w: number, signal?: AbortSignal): Promise<Blob> => {
    const res = await fetch(url("/api/thumb", { path, w: String(Math.round(w)) }), { headers: { "x-kandinsky": "1" }, signal });
    if (!res.ok) throw new ApiError(res.status, `GET /api/thumb: ${res.status}`);
    return res.blob();
  },
  raw: async (path: RelPath, signal?: AbortSignal): Promise<Blob> => {
    const res = await fetch(url("/api/raw", { path }), { headers: { "x-kandinsky": "1" }, signal });
    if (!res.ok) throw new ApiError(res.status, `GET /api/raw: ${res.status}`);
    return res.blob();
  },
  /** A file's first `n` bytes as text, and whether that is all of it (an empty file: an error, there is no range). */
  rawHead: async (path: RelPath, n: number, signal?: AbortSignal): Promise<{ text: string; whole: boolean }> => {
    const res = await fetch(url("/api/raw", { path }), { headers: { "x-kandinsky": "1", range: `bytes=0-${n - 1}` }, signal });
    if (!res.ok) throw new ApiError(res.status, `GET /api/raw: ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const total = Number(res.headers.get("content-range")?.split("/")[1] ?? bytes.length);
    return { text: new TextDecoder().decode(bytes.subarray(0, n)), whole: total <= n };
  },
  rawUrl: (path: RelPath) => url("/api/raw", { path }),
  /** What the user is looking at, for Claude via `kandinsky mcp` (kandinsky_context). */
  putUiState: (state: UiState) => request<void>("PUT", "/api/ui/state", { body: state }),
  config: (onTag?: (tag: string) => void) => request<ConfigDoc>("GET", "/api/config", { onTag }),
  /** Raw bytes in the body; the server picks a free name in the note's attachment folder. */
  /** The desktop clipboard's picture (the core reads it: core/clipboard.rs); null when it holds none. */
  clipboardImage: async (): Promise<Blob | null> => {
    const res = await fetch(url("/api/clipboard/image"), { headers: { "x-kandinsky": "1" } });
    return res.status === 200 ? res.blob() : null;
  },
  attach: async (note: RelPath, name: string, data: Blob) => {
    const res = await fetch(url("/api/attach", { note, name }), { method: "POST", headers: { "x-kandinsky": "1" }, body: data });
    if (!res.ok) throw new ApiError(res.status, `POST /api/attach: ${res.status} ${await res.text()}`);
    return (await res.json()) as { path: string; embed: string };
  },
  // the references library is the catalog-papers plugin's (its helper, plugins/beta/catalog-papers/engine;
  // docs/refactor/REFACTOR-references-plugin.md): these call it
  refsPdf: async (name: string, data: Blob) => {
    // the PDF into the plugin's cache, then filed by the helper (which removes the upload)
    const path = `.kandinsky/cache/plugins/${(await referencesPlugin()) ?? "references"}/import-${Date.now()}-${name.replace(/[^\w.-]+/g, "_")}`;
    const res = await fetch(url("/api/fs/upload", { path }), { method: "POST", headers: { "x-kandinsky": "1" }, body: data });
    if (!res.ok) throw new ApiError(res.status, `${await res.text()}`);
    return papers<import("./types").PaperAdded>("import", { path, name });
  },
  refsEdit: (e: import("./types").PaperEdit) => papers<import("./types").Paper>("edit", e),
  refsDelete: (key: string) => papers<import("./types").Trashed>("delete", { key }),
  /** The library; empty in a vault without the plugin. */
  refs: async (): Promise<import("./types").Paper[]> => ((await papersHere()) ? papers<import("./types").Paper[]>("list") : []),
  refsAdd: (id: string) => papers<import("./types").PaperAdded>("add", { id }, 300),
  refsBibtex: (key: string) => papers<string>("bibtex", { key }),
  /** The paper's reading note `<dir>/<citekey>.md`, made (or renamed from a legacy notes.md) if needed. */
  /** Whether a web page lets itself be shown as a tab (web_frame.rs). */
  /** A language's general word frequencies as text (words.rs); not JSON: the page parses it once (editor/word-freq.ts). */
  wordList: (lang: string) => fetch(url(`/api/words/${encodeURIComponent(lang)}`), { headers: { "x-kandinsky": "1" } }),
  webFrameable: (url: string) => request<boolean>("GET", "/api/web/frameable", { query: { url } }),
  /** A file's one note (companion.rs): `find` says which without making it; else made when missing. */
  companion: (req: import("./gen/CompanionRequest").CompanionRequest) => request<import("./types").CompanionNote>("POST", "/api/companion", { body: req }),
  /** A PDF's marks, from its note's `pdf-marks` block (core pdf_marks.rs). */
  pdfMarks: (pdf: string) => request<import("./gen/PdfMarks").PdfMarks>("GET", "/api/pdf-marks", { query: { pdf } }),
  /** The PDF a note holds the marks of (core companion.rs `pdf_of_note`); null: none. */
  /** "Export with marks": `x (marked).pdf` beside the PDF, its marks as real annotations (core pdf_export.rs). */
  exportPdfMarks: (pdf: string, mode: import("./gen/PdfExportMode").PdfExportMode = "annotations") =>
    request<import("./gen/PdfExported").PdfExported>("POST", "/api/pdf-export", { query: { pdf, mode } }),
  /** A ```typst fence drawn by the core (typst_doc.rs): its pages as SVG, or Typst's errors. */
  typstSvg: (path: string, source: string) => request<import("./gen/TypstDrawn").TypstDrawn>("POST", "/api/typst/svg", { body: { path, source } }),
  /** The text column under (x, y) of a page whose characters' boxes (left, top, right, bottom in shown points, four
   *  numbers each) are `boxes` (core pdf_columns.rs, the phone's reader asks the same); null: no text there.
   *  With `after`, the column read after that one. */
  pdfColumn: (boxes: number[], x: number, y: number, after?: [number, number, number, number]) =>
    request<[number, number, number, number] | null>("POST", "/api/pdf-column", { body: { boxes, x, y, ...(after ? { after } : {}) } }),
  pdfOfNote: (note: string) => request<{ pdf: string | null }>("GET", "/api/pdf-of-note", { query: { note } }),
  /** Changes a PDF's marks (its note made with the first one); the marks after. */
  changePdfMarks: (pdf: string, ops: import("./gen/Op").Op[]) => request<import("./gen/PdfMarks").PdfMarks>("POST", "/api/pdf-marks", { query: { pdf }, body: ops }),
  refsNote: (key: string) => papers<import("./types").CompanionNote>("note", { key }),
  material: (path: string) => request<import("./materials").Material>("GET", "/api/base/material", { query: { path } }),
  editMaterial: (body: import("./materials").MaterialEdit) => request<null>("PUT", "/api/base/material", { body }),
  movePreview: (from: string, to: string) =>
    request<import("./materials").MovePreview>("GET", "/api/fs/move-preview", { query: { from, to } }),
  /** Omit active for all views. A pane asks for just its current view plus the other views' metadata and counts. */
  base: (path: string, thisPath?: string, active?: string) =>
    request<import("./types").BaseResult>("GET", "/api/base", { query: { path, this: thisPath, active } }),
  keys: () => request<import("./types").Keymap>("GET", "/api/keys"),
  setKey: (id: string, keys: string | null) => request<import("./types").Keymap>("PUT", "/api/keys", { body: { id, keys } }),
  newCommand: (c: import("./types").NewCommand) => request<import("./types").CommandInfo>("POST", "/api/commands", { body: c }),
  lspServers: () => request<import("./types").LspServerInfo[]>("GET", "/api/lsp"),
  setProperty: (e: import("./types").PropertyEdit) => request<void>("PUT", "/api/property", { body: e }),
  /** One properties-panel edit applied to `text` (the editor's text); nothing is written. */
  editFrontmatter: (text: string, edit: import("./types").FrontmatterEdit) =>
    request<import("./gen/FrontmatterText").FrontmatterText>("POST", "/api/frontmatter/edit", { body: { text, edit } }),
  propertySpec: () => request<import("./types").PropertySpecs>("GET", "/api/properties/spec"),
  /** The properties the vault's notes use, with their commonest values (the panel's completion). */
  knownProperties: () => request<import("./gen/KnownProperty").KnownProperty[]>("GET", "/api/properties/known"),
  /** Vault-wide frontmatter schema & typed-link validation report (`properties_audit.rs`). */
  propertiesAudit: (strict = false) =>
    request<import("./gen/PropertiesAuditReport").PropertiesAuditReport>("GET", "/api/properties/audit", { query: strict ? { strict: "true" } : {} }),
  /** Upstream staleness & convention/dependency health for one note (`upstream.rs`). */
  noteUpstream: (path: RelPath) => request<import("./gen/UpstreamHealth").UpstreamHealth>("GET", "/api/note/upstream", { query: { path } }),
  /** Export or import a shared `.kandinsky-marks` sidecar for a PDF inside `external_pdf_roots`. */
  pdfSidecar: (pdf: string, action: "export" | "import") =>
    request<{ sidecar_path: string; marks: number; note: string | null }>("POST", "/api/pdf-marks/sidecar", { query: { pdf, action } }),
  /** Rewrite `[[from_key]]` and `\cite{from_key}` references across the vault after merging duplicate papers. */
  refsRelink: (from_key: string, to_key: string) => request<import("./gen/Moved").Moved>("POST", "/api/refs/relink", { body: { from_key, to_key } }),
  home: () => request<import("./gen/HomeDoc").HomeDoc>("GET", "/api/home"),
  /** The usage journal (core usage.rs): fire-and-forget, never in the way of what the user did. */
  usage: (e: import("./gen/UsageEvent").UsageEvent) => { void request<void>("POST", "/api/usage", { body: e }).catch(() => {}); },
  /** Tools Kandinsky drafted from how the workspace is used (docs/guides/MALLEABLE.md R5); nothing is written until kept. */
  toolDrafts: () => request<import("./gen/ToolDraft").ToolDraft[]>("GET", "/api/tools/suggestions"),
  keepTool: (id: string) => request<string[]>("POST", "/api/tools/keep", { body: { id } }),
  dismissTool: (id: string) => request<void>("POST", "/api/tools/dismiss", { body: { id } }),
  cssSnippets: () => request<import("./gen/CssSnippet").CssSnippet[]>("GET", "/api/css-snippets"),
  /** A ```view block of a note → rows for a registered view. */
  view: (path: string, src: string) => request<import("./gen/ViewResult").ViewResult>("POST", "/api/view", { body: { path, src } }),
  /** Bases YAML evaluated without a file (view blocks in notes, plugin queries). */
  baseQuery: (src: string, thisPath?: string) => request<import("./types").BaseResult>("POST", "/api/base/query", { body: thisPath ? { src, this: thisPath } : { src } }),
  /** A new note in a base's view (folder and properties from its filters). */
  basePreview: (path: string, rows: {path:string; values?:Record<string,unknown>}[]) =>
    request<import("./base-forms").PreviewRow[]>("POST", "/api/base/preview", { body: { path, rows } }),
  baseRow: (body: import("./gen/BaseNewRow").BaseNewRow) => request<import("./gen/BaseRowCreated").BaseRowCreated>("POST", "/api/base/row", { body }),
  /** Hide / show a column, add a board view: written to the `.base`. */
  baseView: (e: import("./gen/BaseViewEdit").BaseViewEdit) => request<void>("POST", "/api/base/view", { body: e }),
  linkMention: (m: import("./types").LinkMention) => request<void>("POST", "/api/link-mention", { body: m }),
  mkdir: (path: string) => request<void>("POST", "/api/fs/mkdir", { query: { path } }),
  /** Raw bytes to a vault path (an upload in the explorer); 409 (ApiError.status) when it exists and not `replace`. */
  upload: async (path: RelPath, data: Blob, replace = false): Promise<void> => {
    const res = await fetch(url("/api/fs/upload", { path, replace: replace ? "true" : undefined }), { method: "POST", headers: { "x-kandinsky": "1" }, body: data });
    if (!res.ok) throw new ApiError(res.status, `POST /api/fs/upload: ${res.status} ${await res.text()}`);
  },
  /** A request made by the core for a plugin (`kandinsky.fetch`): only to hosts its manifest lists. */
  pluginFetch: (id: string, req: PluginFetchRequest) => request<PluginFetchResponse>("POST", `/api/plugins/${encodeURIComponent(id)}/fetch`, { body: req }),
  /** A plugin's media address (core plugin_media.rs): the ticket the core keeps its headers under, secrets filled in. */
  /** A report of the app's player to the plugin whose media it plays (lib/player.svelte.ts; the core's `[media] progress`). */
  mediaProgress: (id: string, report: object) => request<{ key?: unknown } | null>("POST", `/api/plugins/${encodeURIComponent(id)}/media/progress`, { body: report }),
  /** The player's video engine (mpv.rs): always the desktop's own core (`base: ""`), whatever vault the page shows —
   *  mpv opens its window where the person sits; a server's stream reaches it through the bridge. */
  mpv: (cmd: { cmd: string; [k: string]: unknown }) => request<null>("POST", "/api/player/mpv", { body: cmd, base: "" }),
  mpvState: () => request<MpvState>("GET", "/api/player/mpv", { base: "" }),
  /** The frame mpv shows now (a PNG), or null when nothing plays there. */
  mpvFrame: async (): Promise<Blob | null> => {
    const res = await fetch(url("/api/player/mpv/frame", undefined, ""), { headers: { "x-kandinsky": "1" } });
    return res.status === 200 ? res.blob() : null;
  },
  pluginMedia: (id: string, req: { url: string; headers?: PluginFetchRequest["headers"] } | { file: string }) => request<{ src: string; ticket: string }>("POST", `/api/plugins/${encodeURIComponent(id)}/media`, { body: req }),
  /** The plugins the bundled catalog and configured release offer, marked with what this vault has. */
  availablePlugins: () => request<import("./gen/Available").Available[]>("GET", "/api/plugins/available"),
  /** Obsidian community plugins detected in `<vault>/.obsidian/plugins/` (read-only). */
  obsidianPlugins: () => request<{ id: string; name: string; version?: string; description?: string; author?: string; enabled: boolean }[]>("GET", "/api/plugins/obsidian"),
  /** Moves unnecessary `.obsidian/plugins/<id>` folders safely into `.kandinsky/trash/`. */
  removeObsidianPlugins: (ids: string[]) => request<{ moved: string[] }>("POST", "/api/plugins/obsidian/remove", { body: { ids } }),
  /** Inspect a plugin source's `plugin.toml` permissions inside a disposable cache folder without installing it. */
  inspectPlugin: (from: string, id?: string) =>
    request<{ id: string; title: string; version?: string; permissions: import("./gen/Permissions").Permissions; has_helper: boolean }>(
      "POST",
      "/api/plugins/inspect",
      { body: { from, id } },
    ),
  /** Copy a plugin into the vault (a folder, a git address, an archive); it arrives switched off. */
  installPlugin: (from: string, id?: string) => request<import("./gen/Installed").Installed>("POST", "/api/plugins/install", { body: { from, id } }),
  updatePlugin: (id: string) => request<import("./gen/Installed").Installed>("POST", `/api/plugins/${encodeURIComponent(id)}/update`),
  removePlugin: (id: string) => request<{ to: string }>("POST", `/api/plugins/${encodeURIComponent(id)}/remove`),
  /** Ask a plugin's helper process (started by the first call) and wait for its answer. */
  // the core answers within timeout_secs (default 60); the page gives up a little later, so a request lost to a core
  // restart or a sleep never leaves a plugin waiting for ever
  pluginHelper: (id: string, method: string, params?: unknown, timeout_secs?: number) => request<unknown>("POST", `/api/plugins/${encodeURIComponent(id)}/helper`, { body: { method, params: params ?? null, timeout_secs }, signal: AbortSignal.timeout(((timeout_secs ?? 60) + 15) * 1000) }),
  /** A plugin's tool, as an agent calls it (its settings and secrets added by the core). */
  pluginTool: (id: string, name: string, args?: unknown) => request<unknown>("POST", `/api/plugins/${encodeURIComponent(id)}/tools/${encodeURIComponent(name)}`, { body: args ?? {} }),
  pluginHelperState: (id: string) => request<{ state: "stopped" | "running" | "crashed" }>("GET", `/api/plugins/${encodeURIComponent(id)}/helper`),
  stopPluginHelper: (id: string) => request<{ state: string }>("POST", `/api/plugins/${encodeURIComponent(id)}/helper/stop`),
  pluginSecretNames: (id: string) => request<string[]>("GET", `/api/plugins/${encodeURIComponent(id)}/secrets`),
  pluginSecret: (id: string, name: string) => request<{ value: string | null }>("GET", `/api/plugins/${encodeURIComponent(id)}/secrets/${encodeURIComponent(name)}`),
  setPluginSecret: (id: string, name: string, value: string) => request<void>("PUT", `/api/plugins/${encodeURIComponent(id)}/secrets/${encodeURIComponent(name)}`, { body: { value } }),
  /** A plugin's OpenID sign-ins (plugin_oauth.rs): start → the provider's page; finish with the address it came back to. */
  pluginOauthStart: (id: string, req: import("./gen/OauthStart").OauthStart) => request<import("./gen/OauthStarted").OauthStarted>("POST", `/api/plugins/${encodeURIComponent(id)}/oauth/start`, { body: req }),
  pluginOauthFinish: (id: string, address: string) => request<{ name: string }>("POST", `/api/plugins/${encodeURIComponent(id)}/oauth/finish`, { body: { address } }),
  pluginOauthStatus: (id: string, name: string) => request<import("./gen/OauthStatus").OauthStatus>("GET", `/api/plugins/${encodeURIComponent(id)}/oauth/${encodeURIComponent(name)}`),
  pluginOauthSignOut: (id: string, name: string) => request<boolean>("DELETE", `/api/plugins/${encodeURIComponent(id)}/oauth/${encodeURIComponent(name)}`),
  deletePluginSecret: (id: string, name: string) => request<boolean>("DELETE", `/api/plugins/${encodeURIComponent(id)}/secrets/${encodeURIComponent(name)}`),
  /** The declared settings of a plugin (`[[setting]]`), written into its plugin.toml; null takes a key out. */
  pluginSettings: (id: string, values: Record<string, unknown>) => request<void>("PUT", `/api/plugins/${encodeURIComponent(id)}/settings`, { body: values }),
  /** A move; the core rewrites every link to what moved (relink.rs) and the notice says how many — wherever it started. */
  move: async (from: string, to: string, options?: { onTag?: (tag: string) => void; ifMatch?: string }) => {
    let receipt = "";
    const r = await request<import("./gen/Moved").Moved | null>("POST", "/api/fs/move", {
      body: { from, to, ...(options?.onTag ? { undo: true } : {}) },
      ifMatch: options?.ifMatch,
      onTag: tag => { if (options?.onTag && /^"move-[0-9a-f]{64}"$/.test(tag)) receipt = tag; },
    });
    if (receipt) options?.onTag?.(receipt);
    emitPluginEvent({ type: "file:rename", from, to });
    if (r?.links && !receipt && !options?.ifMatch) {
      const n = r.notes.length, show = r.notes.slice(0, 6).map((p) => basename(p).replace(/\.md$/i, "")).join(", ");
      void import("./state.svelte").then((m) => m.toast(`${r.links} link${r.links === 1 ? "" : "s"} updated in ${n} note${n === 1 ? "" : "s"}`, `${show}${n > 6 ? ` and ${n - 6} more` : ""}`, "success"));
    }
    return r;
  },
  /** The Syncthing conflict copies left for the user (core sync_merge.rs `left_copies`): all, or `of` one file's. */
  syncConflicts: (of?: RelPath) => request<import("./gen/ConflictCopy").ConflictCopy[]>("GET", "/api/sync/conflicts", { query: { path: of || undefined } }),
  trash: async (path: string, options?: { vault: true; ifMatch?: string }) => {
    const t = await request<import("./types").Trashed>("POST", "/api/fs/trash", {
      query: { path, vault: options?.vault ? "true" : undefined }, ifMatch: options?.ifMatch,
    });
    emitPluginEvent({ type: "file:delete", path });
    return t;
  },
  /** The file shown selected in the desktop's own file manager (the desktop's core only: 403 elsewhere). */
  /** The desktop's global key for Kandinsky Capture (platform/capture_key.rs); `set` binds one where Kandinsky can. */
  captureKey: () => request<CaptureKey>("GET", "/api/desktop/capture-key"),
  setCaptureKey: (key: string) => request<CaptureKey>("POST", "/api/desktop/capture-key", { body: { key } }),
  revealOutside: (path: string) => request<void>("POST", "/api/fs/reveal-outside", { query: { path } }),
  /** `text`: the task as shown; the tick is refused (409) when that line now holds another one */
  tickTask: (path: string, line: number, text?: string) => request<void>("POST", "/api/task/tick", { body: { path, line, text } }),
  /** The `[[` list for `q`, ranked by the core (link_targets.rs); `from`: the note being written (its neighbours rank higher). */
  linkTargets: (q: string, from?: string, signal?: AbortSignal) => request<LinkTarget[]>("GET", "/api/link-targets", { signal, query: from ? { q, from } : { q } }),
  /** One task line ticked (`done`) or opened again, as text: the lines that replace it (no file is touched). */
  taskLine: (text: string, done: boolean, path?: string) => request<TaskTicked>("POST", "/api/task/line", { body: { text, done, path } }),
  /** A notice's button pressed on its toast: answered by the core's router, as a press on the system's notification. */
  noticeAction: (press: import("./gen/NoticePress").NoticePress) => request<void>("POST", "/api/notices/action", { body: press }),
  /** The task dialog's form → its line, written by the core's one task writer (tasks.rs `render_line`); no file is touched. */
  renderTask: (f: import("./types").TaskFields) => request<import("./types").TaskRendered>("POST", "/api/task/render", { body: f }),
  graph: () => request<import("./types").Graph>("GET", "/api/graph"),
  backlinks: (path: string) => request<import("./types").Backlinks>("GET", "/api/backlinks", { query: { path } }),
  snippets: () => request<{ sources: string[]; variables: string }>("GET", "/api/snippets"),
  configSuggestions: () => request<Record<string, { value: string; label: string }[]>>("GET", "/api/config/suggestions"),
  uiLog: (level: string, message: string) => request<void>("POST", "/api/ui/log", { body: { level, message } }),
  putConfig: (c: WorkspaceConfig, ifMatch?: string, onTag?: (tag: string) => void) =>
    request<void>("PUT", "/api/config", { body: c, ifMatch, onTag }),
  gitLog: (skip = 0, limit = 100) => request<GitCommit[]>("GET", "/api/git/log", { query: { skip: String(skip), limit: String(limit) } }),
  gitCommit: (hash: string) => request<CommitDetail>("GET", "/api/git/commit", { query: { hash } }),
  gitStatus: () => request<GitStatus>("GET", "/api/git/status"),
  pythonEnvs: () => request<import("./gen/PythonEnvs").PythonEnvs>("GET", "/api/python-envs"),
  gitBlame: (path: RelPath) => request<import("./gen/Blame").Blame>("GET", "/api/git/blame", { query: { path } }),
  gitDiff: (path: RelPath, staged = false) => request<Patch>("GET", "/api/git/diff", { query: { path, staged: staged ? "true" : undefined } }),
  gitStage: (paths: RelPath[], stage: boolean) => request<void>("POST", "/api/git/stage", { body: { paths, stage } }),
  gitCommitIndex: (message: string) => request<GitCommitted>("POST", "/api/git/commit", { body: { message } }),
  /** Unstaged changes thrown away (a copy is kept; untracked files go to the Trash). */
  gitDiscard: (paths: RelPath[]) => request<GitDiscarded>("POST", "/api/git/discard", { body: { paths } }),
  /** A hunk patch to the index (`cached`) or the working tree; `reverse` to take it back. */
  gitApply: (patch: string, cached: boolean, reverse: boolean) => request<void>("POST", "/api/git/apply", { body: { patch, cached, reverse } }),
  gitPull: () => request<GitSynced>("POST", "/api/git/pull"),
  gitPush: () => request<GitSynced>("POST", "/api/git/push"),
  /** Per-page local snapshot + Git commit history list (core history.rs). */
  pageHistory: (path: RelPath) => request<import("./gen/PageHistoryList").PageHistoryList>("GET", "/api/history", { query: { path } }),
  /** One snapshot or Git commit version of `path`, with unified diff against current text. */
  pageHistoryEntry: async (path: RelPath, source: import("./gen/HistorySource").HistorySource, id: string) => {
    let tag = "";
    const detail = await request<import("./gen/PageHistoryDetail").PageHistoryDetail>("GET", "/api/history/entry", {
      query: { path, source, id }, onTag: value => { tag = value; },
    });
    return { ...detail, tag };
  },
  /** Save an explicit local snapshot of `path` now. */
  createPageSnapshot: (path: RelPath, label?: string) =>
    request<import("./gen/PageHistoryEntry").PageHistoryEntry>("POST", "/api/history/snapshot", { body: { path, ...(label ? { label } : {}) } }),
  /** Restore `path` to a snapshot or Git commit (snapshots current text first). */
  restorePageHistory: (path: RelPath, source: import("./gen/HistorySource").HistorySource, id: string, ifMatch: string) =>
    versioned(onTag => request<import("./gen/PageHistoryRestored").PageHistoryRestored>("POST", "/api/history/restore", { body: { path, source, id }, ifMatch, onTag })),
  restorePageChanges: (selection: import("./gen/PageHistorySelection").PageHistorySelection, ifMatch: string) =>
    versioned(onTag => request<import("./gen/PageHistoryRestored").PageHistoryRestored>("POST", "/api/history/restore-parts", { body: selection, ifMatch, onTag })),
  /** Import a `.zip` / `.one` / `.html` / `.md` / `.csv` archive or file by raw bytes. */
  importArchive: async (data: Blob, opts: { format?: import("./gen/ImportFormat").ImportFormat; target_dir?: string; filename?: string } = {}) => {
    const res = await fetch(url("/api/import/archive", {
      format: opts.format ?? "auto",
      target_dir: opts.target_dir || undefined,
      filename: opts.filename || undefined,
    }), { method: "POST", headers: { "x-kandinsky": "1" }, body: data });
    if (!res.ok) throw new ApiError(res.status, `POST /api/import/archive: ${res.status} ${await res.text()}`);
    return (await res.json()) as import("./gen/ImportReport").ImportReport;
  },
  /** Import multiple files picked from a folder (`webkitdirectory` / drag-drop). */
  importBundle: (req: import("./gen/ImportBundleRequest").ImportBundleRequest) =>
    request<import("./gen/ImportReport").ImportReport>("POST", "/api/import/bundle", { body: req }),
  /** Import from a local folder, `.zip`, or `.one` path on this machine. */
  importPath: (req: import("./gen/ImportPathRequest").ImportPathRequest) =>
    request<import("./gen/ImportReport").ImportReport>("POST", "/api/import/path", { body: req }),
  /** Native Calendar & Daily Notes (lazy: does not create missing day note on GET). */
  dayLog: (date: string) =>
    request<import("./gen/DayLogInfo").DayLogInfo>("GET", "/api/log/day", { query: { day: date } }),
  ensureDayLog: (date: string) =>
    request<import("./gen/DayLogInfo").DayLogInfo>("POST", "/api/log/day", { body: { day: date } }),
  calendar: (from: string, to: string, bases?: string[]) =>
    request<import("./gen/CalendarRangeResponse").CalendarRangeResponse>("GET", "/api/calendar", {
      query: { from, to, bases: bases !== undefined ? bases.join(",") : undefined },
    }),
  upsertCalendarEvent: (req: import("./gen/CalendarEventUpsert").CalendarEventUpsert) =>
    request<import("./gen/CalendarEvent").CalendarEvent>("POST", "/api/calendar/event", { body: req }),
  deleteCalendarEvent: (id: string) =>
    request<void>("DELETE", "/api/calendar/event", { query: { id } }),
  promoteCalendarEvent: (id: string) =>
    request<import("./gen/CalendarPromoteResult").CalendarPromoteResult>("POST", "/api/calendar/promote", { body: { id } }),
  importCalendarIcs: (req: import("./gen/IcsImportRequest").IcsImportRequest) =>
    request<import("./gen/IcsImportResult").IcsImportResult>("POST", "/api/calendar/ics/import", { body: req }),
  calendarIcsExportUrl: () => url("/api/calendar/ics/export"),
  exportCalendarIcs: async (): Promise<Blob> => {
    const res = await fetch(url("/api/calendar/ics/export"), { headers: { "x-kandinsky": "1" }, credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, `GET /api/calendar/ics/export: ${res.status} ${await res.text()}`);
    return res.blob();
  },
  /** Base guided formulas & recurring note templates. */
  formulaPreview: (req: import("./gen/FormulaPreviewRequest").FormulaPreviewRequest) =>
    request<import("./gen/FormulaPreviewResponse").FormulaPreviewResponse>("POST", "/api/base/formula-preview", { body: req }),
  runBaseRecurring: (path: string) =>
    request<string[]>("POST", "/api/base/run-recurring", { body: { path } }),
  runBaseAutomation: (body: import("./gen/BaseAutomationRequest").BaseAutomationRequest) =>
    request<import("./gen/BaseAutomationRun").BaseAutomationRun>("POST", "/api/base/automations/run", { body }),
  baseAutomationHistory: (path: string) =>
    request<import("./gen/BaseAutomationRun").BaseAutomationRun[]>("GET", "/api/base/automations/history", { query: { path } }),
  /** Synced block source edits. */
  updateSyncedBlock: (req: import("./gen/SyncedBlockWrite").SyncedBlockWrite, keepalive = false) =>
    request<import("./gen/SyncedBlockResult").SyncedBlockResult>("POST", "/api/note/synced-block", { body: req, keepalive }),
  /** Inline margin comments (sidecar `.kandinsky/comments`). */
  comments: (path: string) =>
    request<import("./gen/CommentThread").CommentThread[]>("GET", "/api/comments", { query: { path } }),
  mutateComments: (req: import("./gen/CommentMutation").CommentMutation) =>
    request<import("./gen/CommentThread").CommentThread[]>("POST", "/api/comments", { body: req }),
  /** Obsidian `.obsidian/themes` discovery & CSS payload. */
  obsidianThemes: () =>
    request<import("./gen/ObsidianThemeInfo").ObsidianThemeInfo[]>("GET", "/api/obsidian-themes"),
  obsidianThemeCss: async (id: string): Promise<string> => {
    const res = await fetch(url("/api/obsidian-themes/css", { id }), { headers: { "x-kandinsky": "1" }, credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, `GET /api/obsidian-themes/css: ${res.status} ${await res.text()}`);
    return res.text();
  },
  /** Plugin OS-binary execution trust decisions. */
  securityBinaries: () =>
    request<{ pending: import("./gen/PendingBinaryApproval").PendingBinaryApproval[]; trusted: import("./gen/TrustedBinary").TrustedBinary[] }>(
      "GET",
      "/api/security/binaries",
    ),
  decideBinary: (req: import("./gen/BinaryDecision").BinaryDecision) =>
    request<void>("POST", "/api/security/binaries/decide", { body: req }),
  revokeBinary: (command: string, sha256?: string) =>
    request<import("./gen/TrustedBinary").TrustedBinary[]>("DELETE", "/api/security/binaries", {
      query: { command, sha256 },
    }),
  notebookRun: (body: { path?: string; cells: Array<{ index: number; source: string }>; timeout?: number }) =>
    request<unknown>("POST", "/api/notebook/run", { body }),
};

// --- WebSockets ----------------------------------------------------------------------------

function wsUrl(path: string, query?: Query): string {
  // the base is the desktop core's own address, a vault's prefix on a server ("/v/phd"), or nothing
  const u = new URL(url(path, query), location.origin);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

/** Raw JSON-RPC relay to a language server (one message per frame). */
export const lspSocket = (lang: string): WebSocket => new WebSocket(wsUrl(`/api/lsp/${lang}`));
/** A file's live room (core live.rs; lib/live.ts). */
export const liveSocket = (path: string, name: string): WebSocket => new WebSocket(wsUrl("/api/live", { path, name }));

export type ConnState = "connecting" | "open" | "closed";

/**
 * Subscribe to /api/events with auto-reconnect (exponential backoff, capped at 5 s).
 * Malformed messages are logged and dropped, never thrown into the app.
 */
export function connectEvents(onEvent: (e: ServerEvent) => void, onState: (s: ConnState) => void): { close(): void } {
  let ws: WebSocket | null = null;
  let delay = 400;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // the core shows a notice as a system notification only when no page is looked at (core notify.rs): this page says
  // whether it is visible and focused, on connecting and on every change
  const looked = () => typeof document !== "undefined" && document.visibilityState === "visible" && document.hasFocus();
  const report = () => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ seen: looked() })); };
  const watching = typeof window !== "undefined";
  if (watching) {
    document.addEventListener("visibilitychange", report);
    window.addEventListener("focus", report);
    window.addEventListener("blur", report);
  }

  let opened = false;
  const open = () => {
    onState("connecting");
    ws = new WebSocket(wsUrl("/api/events"));
    // after the first time, whatever changed while the socket was down was never sent: an `fs` naming nothing makes
    // every listener look again (bus.ts `touches`)
    ws.onopen = () => { delay = 400; onState("open"); report(); if (opened) onEvent({ type: "fs", paths: [] }); opened = true; };
    ws.onmessage = (m) => {
      if (typeof m.data !== "string") return;
      try { onEvent(JSON.parse(m.data) as ServerEvent); }
      catch (err) { console.warn("[kandinsky] bad event frame", m.data, err); }
    };
    ws.onclose = () => {
      onState("closed");
      if (stopped) return;
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 5000);
    };
    ws.onerror = () => ws?.close();
  };
  open();
  return {
    close() {
      stopped = true; clearTimeout(timer); ws?.close();
      if (watching) {
        document.removeEventListener("visibilitychange", report);
        window.removeEventListener("focus", report);
        window.removeEventListener("blur", report);
      }
    },
  };
}

/** Open a PTY socket. Binary frames are pty bytes both ways; resize goes as a text frame. */
/** `key`: the tab's id — after a page reload the socket takes over that tab's running terminal. */
export function openPty(opts: { preset: PtyPreset; agent?: string; cols: number; rows: number; cwd?: string; command?: string; session?: string; key?: string }): WebSocket {
  const ws = new WebSocket(wsUrl("/api/pty", { preset: opts.preset, agent: opts.agent, cols: opts.cols, rows: opts.rows, cwd: opts.cwd, command: opts.command, session: opts.session, key: opts.key }));
  ws.binaryType = "arraybuffer";
  return ws;
}

export function ptyResize(ws: WebSocket, cols: number, rows: number): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ resize: [cols, rows] } satisfies PtyControl));
}

/** The tab is closed: its program ends (a socket that only drops leaves it running for a reload). */
export function ptyEnd(ws: WebSocket): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify("end" satisfies PtyControl));
  ws.close();
}

/** mpv.rs `State`. */
export interface MpvState { running: boolean; at: number; duration: number; playing: boolean; speed: number; ended: boolean; sub_text: string; error: string }
