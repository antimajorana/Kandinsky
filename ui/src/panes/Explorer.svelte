<script lang="ts">
  // The file explorer, a tab like Dolphin: the vault, SSH hosts, copyparty servers… in one list (lib/file-sources.svelte.ts).
  // A folder's entries with size and date. Its parts (docs/refactor/REFACTOR-explorer.md): the folder
  // and its loading lib/explorer/browse, the places picker lib/explorer/places + components/explorer/Places, the keys
  // lib/explorer/keys, what is done to entries lib/explorer/actions, dragging lib/explorer/drag. This file wires them.
  // Like a file manager: a filter over the folder (Ctrl+F; "below" searches every folder under it, in the vault), a
  // preview of the selected file at the right — drawn as a note embeds it (lib/embeds.ts), so every kind of file
  // previews as its own view — and Split, a second explorer beside this one to drag between.
  import { onMount, tick, untrack } from "svelte";
  import { loadRaw, saveRaw } from "../lib/prefs";
  import { basename } from "../lib/paths";
  import { vaultReady, vaultFiles, onVaultChange } from "../lib/vault";
  import { pick } from "../lib/palette.svelte";
  import { createNote } from "../lib/notes-system";
  import { inputDialog } from "../lib/confirm";
  import { atPointer, buttonMenu, menuButtonKey, type MenuAt } from "../lib/menu";
  import type { PaneProps } from "../lib/dock";
  import { getDock, open, openPath } from "../lib/dock";
  import { resolveSpec } from "../lib/openers";
  import { materialsPane } from "../lib/materials";
  import { hydrateEmbeds } from "../lib/embeds";
  import { embedClass } from "../lib/markdown";
  import { fileIcon, type IconName } from "../lib/panes";
  import Icon from "../components/Icon.svelte";
  import ContextMenu from "../components/ContextMenu.svelte";
  import Popover from "../components/Popover.svelte";
  import type { MenuItem } from "../lib/menu";
  import Places from "../components/explorer/Places.svelte";
  import BatchMove from "../components/explorer/BatchMove.svelte";
  import { pluginMenu } from "../lib/plugin-menus";
  import { openWith } from "../lib/actions";
  import { on, touches } from "../lib/bus";
  import { api } from "../lib/api";
  import { explorerGo, paneFocus } from "../lib/registry";
  import { shownEntries, toggleShowAll, treeView } from "../lib/tree-view.svelte";
  import { hideAgentFolder, plumbingFolderItems } from "../lib/oracle-explorer.svelte";
  import { app, toast } from "../lib/state.svelte";
  import { MoveHistory, type Move } from "../lib/explorer/move-history.svelte";
  import { sources, sourceOf, joinPath, parentPath, vaultSource, type Entry } from "../lib/file-sources.svelte";
  import { Browse, type Loc } from "../lib/explorer/browse.svelte";
  import { PlaceGroups } from "../lib/explorer/places.svelte";
  import { explorerKey, TypeAhead } from "../lib/explorer/keys";
  import { dragRow, dropped, takesDrop } from "../lib/explorer/drag";
  import * as act from "../lib/explorer/actions";
  import type { Confirm, Editing, Here, SayKind } from "../lib/explorer/actions";
  import { thumb } from "../lib/explorer-thumbs";
  import "../lib/other-vaults"; // the other vaults as a source of places
  import { bytes } from "../lib/text";
  import { dateTip, showDate } from "../lib/dates";
  import { paneSteps } from "../lib/pane-nav";

  let { spec, panel }: PaneProps<"explorer"> = $props();

  const fileViews = new Set(["editor", "pdf", "image", "table", "base", "excalidraw", "page", "notebook", "canvas"]);
  async function moveFile(from: string, to: string): Promise<void> {
    const dock = getDock();
    const follow = (dock?.panels ?? []).flatMap((tab) => {
      const { kind, path } = tab.params ?? {};
      if (typeof path !== "string" || !fileViews.has(kind) || (path !== from && !path.startsWith(from + "/"))) return [];
      return [{ tab, path, next: to + path.slice(from.length) }];
    });
    if (follow.some(({tab}) => app.dirty[tab.id])) throw Error("Save open changes before moving this file or folder.");
    await api.move(from, to);
    // Close the old clean tab after following the move. The delayed missing-file check otherwise
    // opens the destination again and switches away from Explorer while its menu is in use.
    for (const { tab, path, next } of follow) {
      if (dock?.getPanel(tab.id) !== tab || tab.params?.path !== path) continue;
      open(resolveSpec(next), { activate: tab.api.isActive });
      if (!app.dirty[tab.id] && dock?.getPanel(tab.id) === tab) tab.api.close();
    }
  }
  const history = new MoveHistory((path) => api.exists(path), moveFile, async (path) => {
    // Do not read large files into memory or assume folder metadata identifies its contents.
    if (!globalThis.crypto?.subtle) return undefined;
    const stat = async () => (await api.tree(parentPath(path), true)).find((e) => e.path === path);
    const entry = await stat();
    if (!entry || entry.kind !== "file" || entry.size === undefined || entry.modified === undefined || entry.size > 10 * 1024 * 1024) return undefined;
    const blob = await api.raw(path);
    if (blob.size !== entry.size) return undefined;
    const digest = Array.from(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer())), (n) => n.toString(16).padStart(2, "0")).join("");
    const after = await stat();
    if (!after || after.kind !== entry.kind || after.size !== entry.size || after.modified !== entry.modified) return undefined;
    return { kind: "file" as const, size: entry.size, modified: entry.modified, digest };
  });
  $effect(() => { history.selectVault(app.workspace?.root ?? ""); });
  let batch = $state.raw<{ entries: Entry[]; folder: string; destination?: string } | null>(null);
  let duplicateReport = $state<string[] | null>(null);
  let checkingDuplicates = $state(false);
  let comparison = 0;
  function stopComparing() {
    comparison++;
    checkingDuplicates = false;
    duplicateReport = null;
  }
  async function findDuplicates() {
    if (!globalThis.crypto?.subtle) {
      duplicateReport = ["File comparison requires a secure browser context with Web Crypto. Open this vault over HTTPS or localhost."];
      return;
    }
    const mine = ++comparison;
    const folder = loc.path;
    const files = shown.filter((e) => e.kind === "file" && e.size !== undefined && e.size <= 10 * 1024 * 1024);
    const groups = new Map<number, Entry[]>();
    for (const file of files) {
      const bySize = groups.get(file.size!) ?? [];
      bySize.push(file);
      groups.set(file.size!, bySize);
    }
    const candidates = [...groups.values()].filter((group) => group.length > 1);
    if (candidates.reduce((n,g) => n + g.length,0) > 500 || candidates.reduce((n,g) => n + g[0].size! * g.length,0) > 200 * 1024 * 1024) {
      duplicateReport = ["Narrow the filter to compare up to 500 possible matches or 200 MB at a time."];
      return;
    }
    checkingDuplicates = true;
    duplicateReport = null;
    try {
      const matches: string[] = [];
      for (const group of candidates) {
        const sets = new Map<string, string[]>();
        for (const file of group) {
          if (mine !== comparison) return;
          const blob = await api.raw(joinPath(folder, file.name));
          if (blob.size !== file.size) throw Error("A file changed during the scan. Try again.");
          const hash = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", await blob.arrayBuffer())).join("-");
          const names = sets.get(hash) ?? [];
          names.push(file.name);
          sets.set(hash, names);
        }
        for (const names of sets.values()) if (names.length > 1) matches.push(names.join(" = "));
      }
      if (mine !== comparison) return;
      duplicateReport = matches.length ? matches : ["No identical files found among the visible files up to 10 MB."];
    } catch (e) { if (mine === comparison) duplicateReport = [`Could not compare files: ${e instanceof Error ? e.message : String(e)}`]; }
    finally { if (mine === comparison) checkingDuplicates = false; }
  }
  let editing = $state<Editing | null>(null);
  let confirm = $state<Confirm | null>(null);
  let settlingMove = $state(false);
  let msg = $state<{ text: string; kind: SayKind; open?: string } | null>(null);
  const say = (text: string, kind: SayKind = "ok", open?: string) => { msg = { text, kind, open }; };

  const places = new PlaceGroups();
  // svelte-ignore state_referenced_locally -- the tab starts where its parameters say; it keeps them up to date itself
  const b = new Browse({ source: spec.source, place: spec.place, path: spec.path ?? "" }, {
    file: (path) => { const h = here(); if (h) void act.openFile(h, path); },
    stale: (text) => say(text, "bad"),
    shown: (loc) => places.markUp(loc),
    left: () => { editing = null; confirm = null; batch = null; stopComparing(); },
  });
  // The watcher refreshes listings in the background. Disabling the trigger
  // between pointerdown and click would silently swallow an attempt to open it.
  const folderBusy = $derived(settlingMove || history.busy);

  async function finishMove(work: () => Promise<void>): Promise<void> {
    if (settlingMove || history.busy) return;
    settlingMove = true;
    try { await work(); }
    finally { settlingMove = false; }
  }

  // List or Thumbnails: remembered in this browser (one choice for every explorer tab)
  const VIEW = "kandinsky.explorer.view";
  let view = $state<"list" | "thumbs">(loadRaw(VIEW) === "thumbs" ? "thumbs" : "list");
  const setView = (v: typeof view) => { view = v; saveRaw(VIEW, v); };
  // the order: remembered in this browser, as the view is (one choice for every explorer tab)
  const SORT = "kandinsky.explorer.sort";
  const savedSort = (() => { try { const v = JSON.parse(loadRaw(SORT) ?? "null"); return v && ["name", "size", "modified"].includes(v.by) ? { by: v.by as "name" | "size" | "modified", desc: !!v.desc } : null; } catch { return null; } })();
  let sort = $state<{ by: "name" | "size" | "modified"; desc: boolean }>(savedSort ?? { by: "name", desc: false });
  $effect(() => saveRaw(SORT, JSON.stringify(sort)));
  // the filter: names containing it, here; with `deep` ("Below"), every file under this folder (the vault's own list)
  let filter = $state("");
  let filtering = $state(false);
  let deep = $state(false);
  let filterEl = $state<HTMLInputElement>();
  let underHere = $state<Entry[] | null>(null);
  // the preview at the right: remembered in this browser, as the view is
  const PREVIEW = "kandinsky.explorer.preview";
  let preview = $state(loadRaw(PREVIEW) === "1");
  const setPreview = (v: boolean) => { preview = v; saveRaw(PREVIEW, v ? "1" : "0"); };
  let typing = $state(false);
  let menu = $state<MenuAt | null>(null);
  let placesAnchor = $state<HTMLElement | null>(null);
  let dropDir = $state<string | null>(null);
  let listEl = $state<HTMLDivElement>();
  let fileInput = $state<HTMLInputElement>();
  // touch ("the file explorer … needs some tweaking for touchscreens"): a tap opens, as a phone's files app;
  // a long press is the row's menu (the browser's contextmenu); no drag, which a long press would start instead
  let tap: string = "mouse";
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  const loc = $derived(b.loc);
  const src = $derived(sourceOf(loc.source));
  const isVault = $derived(loc.source === vaultSource.id);
  const remote = $derived(!!src && !isVault);
  const placeTitle = $derived(places.place(loc)?.title ?? (loc.place || src?.title || loc.source));
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const shown = $derived.by(() => {
    const dir = (e: Entry) => (e.kind === "dir" ? 0 : 1);
    const key = sort.by === "name" ? (a: Entry, c: Entry) => collator.compare(a.name, c.name)
      : sort.by === "size" ? (a: Entry, c: Entry) => (a.size ?? 0) - (c.size ?? 0) : (a: Entry, c: Entry) => (a.modified ?? 0) - (c.modified ?? 0);
    const q = filter.trim().toLowerCase();
    const base = q && deep && underHere ? underHere : shownEntries(b.entries);
    const kept = q ? base.filter((e) => e.name.toLowerCase().includes(q))
      : isVault ? base.filter(e => e.kind !== "dir" || !hideAgentFolder(joinPath(loc.path, e.name))) : base;
    return [...kept].sort((a, c) => dir(a) - dir(c) || (sort.desc ? -1 : 1) * key(a, c) || collator.compare(a.name, c.name));
  });
  // every file under this folder while "below" is on: from the vault's file index (lib/vault), not asked per keystroke
  const wantBelow = $derived(deep && isVault && !!filter.trim());
  $effect(() => {
    const path = loc.path;
    if (!wantBelow) { underHere = null; return; }
    let gone = false;
    const fill = () => {
      if (gone) return;
      const pre = path ? `${path}/` : "";
      underHere = [...vaultFiles()].filter((p) => p.startsWith(pre)).map((p) => ({ name: p.slice(pre.length), kind: "file" as const }));
    };
    void vaultReady().then(fill);
    const off = onVaultChange(fill);
    return () => { gone = true; off(); };
  });
  /** The selected file drawn in `el` as a note embeds it; again when the selection moves. */
  function previewOf(el: HTMLElement, path: string | null) {
    let undo = () => {};
    const draw = (p: string | null) => {
      undo();
      el.replaceChildren();
      if (!p) return;
      const box = document.createElement("div");
      box.className = embedClass(p);
      box.dataset.target = p;
      el.append(box);
      undo = hydrateEmbeds(el, "", false);
    };
    draw(path);
    return { update: draw, destroy: () => undo() };
  }
  /** The quick look takes the keys as it opens. */
  function grabFocus(el: HTMLElement) {
    queueMicrotask(() => el.focus());
  }
  /** Split: another explorer beside this one, at the same folder, to drag between. */
  const split = () => open({ kind: "explorer", source: loc.source, place: loc.place, path: loc.path, n: (spec.n ?? 0) + 1 }, { beside: true });
  // the entry selected gone (deleted, moved): its neighbour takes the place, not the first row
  let lastSel = 0, lastSelIn = "";
  const sel = $derived.by(() => {
    // another folder: the old one's place means nothing here (the first row, not the 12th)
    const at = `${loc.source}:${loc.place}:${loc.path}`;
    if (at !== lastSelIn) { lastSelIn = at; lastSel = 0; }
    const i = shown.findIndex((e) => e.name === b.selName);
    if (i >= 0) lastSel = i;
    return i >= 0 ? i : Math.max(0, Math.min(lastSel, shown.length - 1));
  });
  const current = $derived(shown[sel] as Entry | undefined);
  const listId = $props.id();
  // Null follows focus. An explicit empty selection must never delete the focused row.
  let picked = $state.raw<Set<string> | null>(null);
  let rangeAnchor: string | null = null;
  const pickedEntries = $derived(picked?.size ? shown.filter((x) => picked!.has(x.name)) : []);
  function clearPicks() { picked = null; rangeAnchor = null; }
  function pickRange(i: number, append = false) {
    let a = rangeAnchor === null ? -1 : shown.findIndex((e) => e.name === rangeAnchor);
    if (a < 0) { a = sel; rangeAnchor = current?.name ?? null; }
    const next = new Set(append ? picked : null);
    for (let j = Math.min(a, i); j <= Math.max(a, i); ++j) next.add(shown[j].name);
    picked = next;
  }
  function togglePick(e: Entry) {
    const next = new Set(picked ?? (current ? [current.name] : []));
    if (next.has(e.name)) next.delete(e.name);
    else next.add(e.name);
    picked = next;
    rangeAnchor = e.name;
  }
  // another folder: nothing carried over. Keyed on the folder's string, not `loc` (a new object whenever the
  // browser's state changes, a click included, which would clear the picks it just made)
  const pickedIn = $derived(`${loc.source}:${loc.place}:${loc.path}`);
  $effect(() => { void pickedIn; clearPicks(); });
  // Filtering or a refresh must not silently restore previously hidden selections.
  $effect(() => {
    if (b.mode === "ready" && picked && picked.size !== pickedEntries.length) {
      picked = new Set(pickedEntries.map((e) => e.name));
      rangeAnchor = null;
    }
  });
  /** A row clicked with Ctrl / Shift: picked with the others; a plain click picks nothing more. */
  function pickClick(ev: MouseEvent, e: Entry, i: number): boolean {
    if (ev.shiftKey) {
      pickRange(i, ev.ctrlKey || ev.metaKey);
      return true;
    }
    if (ev.ctrlKey || ev.metaKey) {
      togglePick(e);
      return true;
    }
    clearPicks();
    return false;
  }
  /** The folder's README.md (any case) or its own note `<folder>.md`, in the vault: shown above the list. */
  const readme = $derived.by(() => {
    if (!isVault || b.mode !== "ready") return null;
    const own = `${(loc.path.split("/").pop() ?? "").toLowerCase()}.md`;
    const hit = b.entries.find((x) => x.kind !== "dir" && /^readme\.md$/i.test(x.name)) ?? (loc.path ? b.entries.find((x) => x.kind !== "dir" && x.name.toLowerCase() === own) : undefined);
    return hit ? joinPath(loc.path, hit.name) : null;
  });
  const crumbs = $derived.by(() => {
    const abs = loc.path.startsWith("/"), parts = loc.path.split("/").filter(Boolean);
    const root = { path: abs ? "/" : "", label: abs ? "/" : placeTitle };
    return [root, ...parts.map((p, i) => ({ path: `${abs ? "/" : ""}${parts.slice(0, i + 1).join("/")}`, label: p }))];
  });

  /** A file's extension for its tile's badge (`PDF`, `MD`); none for a dotfile or a long one. */
  const extOf = (name: string) => { const i = name.lastIndexOf("."); const x = i > 0 ? name.slice(i + 1) : ""; return x.length && x.length <= 5 ? x.toUpperCase() : ""; };
  const iconOf = (e: Entry): IconName => (e.kind === "dir" ? "folder" : e.kind === "link" ? "link" : fileIcon(e.name));
  const go = (to: Loc) => void b.go(to);
  const focusList = () => listEl?.focus();
  async function showFilter() {
    filtering = true;
    await tick();
    filterEl?.focus();
    filterEl?.select();
  }
  function closeFilter() {
    filtering = false;
    filter = "";
    focusList();
  }

  /** The tab as it is now, for an action (none while its source is not loaded). */
  function here(): Here | null {
    const s = src;
    if (!s) return null;
    return { history, src: s, loc: b.loc, isVault, title: placeTitle, say, focus: focusList, reload: (keep) => b.reload(keep),
      ask: (c) => { msg = null; confirm = c; } };
  }
  const run = <A extends unknown[]>(f: (h: Here, ...a: A) => unknown, ...a: A) => { const h = here(); if (h) void f(h, ...a); };
  const enter = (e: Entry) => (e.kind === "file" ? run(act.openFile, joinPath(loc.path, e.name)) : go({ ...loc, path: joinPath(loc.path, e.name) })); // a link: the source says when it is a file
  const rename = (e: Entry) => { b.selName = e.name; editing = { kind: "rename", name: e.name }; };
  function finishEdit(value: string, ok: boolean): void {
    const ed = editing;
    editing = null;
    const h = here();
    if (!ed || !h) { focusList(); return; }
    if (h.isVault && ed.kind === "rename" && ok) void finishMove(() => act.finishEdit(h, ed, value, ok));
    else void act.finishEdit(h, ed, value, ok);
  }

  /** Back / Forward over the explorer (lib/pane-nav.ts): its own folders first. */
  let rootEl = $state<HTMLDivElement>();
  // a long path in a narrow pane: the crumbs scrolled to their end, so the folder shown is the one in view
  let crumbsEl = $state<HTMLDivElement>();
  // the end of a long path in view; its start fades out instead of showing half a name
  let crumbsCut = $state(false);
  $effect(() => { void crumbs; const el = crumbsEl; if (el) queueMicrotask(() => { el.scrollLeft = el.scrollWidth; crumbsCut = el.scrollLeft > 0; }); });
  $effect(() => {
    const el = rootEl;
    if (!el) return;
    const way = (d: -1 | 1): "back" | "fwd" => (d < 0 ? "back" : "fwd");
    // nothing there that way: the app's own back / forward
    return paneSteps(el, (d) => { if (!b.history[way(d)].length) return false; b.travel(way(d)); return true; }, (d) => b.history[way(d)].length > 0);
  });

  // the tab keeps where it is (a restored layout opens there) and says it in its title
  $effect(() => {
    const { source, place, path } = loc, title = path ? `${basename(path)}${remote ? ` (${placeTitle})` : ""}` : placeTitle;
    untrack(() => {
      panel.updateParameters({ ...spec, source, place, path }); panel.setTitle(title);
      // in front, in the vault: the sidebar tree shows this folder as where you are
      if (source === vaultSource.id && panel.isActive) window.dispatchEvent(new CustomEvent("kandinsky-active-file", { detail: path }));
    });
  });
  // a plugin's source can arrive after the tab (a restored layout): load once it is there
  $effect(() => { if (src && b.mode === "nosource") untrack(() => void b.go(b.loc, { record: false })); });
  // again when a source arrives (a plugin loaded after the tab): its group appears
  $effect(() => { void sources.list.length; return untrack(() => places.watch([...sources.list])); });

  // ---- menus ----------------------------------------------------------------------------------------
  function newMenu(ev: MouseEvent): void {
    if (menu?.trigger === ev.currentTarget) { menu = null; return; }
    const items: MenuItem[] = [];
    if (isVault) items.push({ label: "New note here", icon: "file-text", run: newNoteHere });
    if (src?.mkdir) items.push({ label: "New folder", icon: "folder-plus", run: () => (editing = { kind: "new" }) });
    if (src && (src.upload || isVault)) {
      if (items.length) items.push("sep");
      items.push({ label: "Upload from this computer…", icon: "upload", run: () => fileInput?.click() });
      if (!isVault) items.push({ label: "Upload a file of this vault…", icon: "files", run: () => run(act.uploadVaultFile) });
    }
    menu = buttonMenu(ev, "New or upload", items);
  }

  const sortOptions = [["name", "Name"], ["size", "Size"], ["modified", "Modified"]] as const;
  function changeSort(by: typeof sort.by) {
    sort = { by, desc: sort.by === by ? !sort.desc : by !== "name" };
  }

  function moreMenu(ev: MouseEvent): void {
    if (menu?.trigger === ev.currentTarget) { menu = null; return; }
    if (folderBusy) return;
    const items: MenuItem[] = [
      { label: "List", icon: view === "list" ? "check" : "rows", run: () => setView("list") },
      { label: "Thumbnails", icon: view === "thumbs" ? "check" : "grid", run: () => setView("thumbs") },
      { label: preview ? "Hide preview" : "Show preview", icon: "panel-right", run: () => setPreview(!preview) },
    ];
    if (isVault) items.push(
      { label: "Find identical files…", icon: "search", disabled: checkingDuplicates, run: () => void findDuplicates() },
      { label: "Undo file move", detail: "Checks file content, size and modification time", icon: "arrow-up", disabled: !history.undo.length || history.busy, run: () => void travelMoves("undo") },
      { label: "Redo file move", detail: "Checks file content, size and modification time", icon: "arrow-down", disabled: !history.redo.length || history.busy, run: () => void travelMoves("redo") },
    );
    if (isVault) items.push({ label: "View as Base", icon: "table", run: () => open(materialsPane(loc.path)) });
    items.push("sep",
      { label: "Sort by…", icon: "arrow-down", run: () => {
        menu = { ...at, items: sortOptions.map(([by, label]) => ({
          label, icon: by === sort.by ? "check" : undefined, hint: by === sort.by ? (sort.desc ? "↓" : "↑") : undefined,
          run: () => changeSort(by),
        })) };
      } },
      { label: treeView.showAll ? "Hide hidden files" : "Show hidden files", icon: "eye", run: toggleShowAll },
      { label: "Go to a folder…", icon: "folder-open", run: () => (typing = true) },
      { label: "Forward", icon: "arrow-right", disabled: !b.history.fwd.length, run: () => b.travel("fwd") },
      { label: "Split: another explorer beside", icon: "columns", run: split },
      { label: "Refresh", hint: "F5", icon: "refresh", run: () => void b.reload() },
    );
    const at = buttonMenu(ev, "Folder actions", items);
    menu = at;
  }
  function rowMenu(ev: MouseEvent, e: Entry | null, anchored = false): void {
    ev.preventDefault();
    if (anchored && menu?.trigger === ev.currentTarget) { menu = null; return; }
    const s = src;
    if (!s) return;
    if (e && picked && !picked.has(e.name)) clearPicks();
    if (e) b.selName = e.name;
    const path = e ? joinPath(loc.path, e.name) : loc.path;
    const items: MenuItem[] = [];
    const offer = () => {
      const label = e ? "Actions for " + e.name : "Folder actions";
      menu = anchored ? buttonMenu(ev, label, items) : { ...atPointer(ev, items), label };
    };
    // several picked and the click on one of them: what can be done to all of them
    if (e && pickedEntries.length > 1 && picked?.has(e.name)) {
      const many = pickedEntries;
      if (s.rename && isVault) items.push({ label: `Rename ${many.length} items…`, icon: "edit", run: () => { batch = { entries: many, folder: loc.path }; } });
      if (s.rename && isVault) items.push({ label: `Move ${many.length} items to…`, icon: "folder-open", run: () => moveTo(many) });
      if (s.remove) items.push({ label: isVault ? `Move ${many.length} items to Trash…` : `Delete ${many.length} items…`, icon: "close", danger: true, run: () => run(act.askDeleteMany, many) });
      items.push({ label: "Clear selection", icon: "close", hint: "Esc", run: clearPicks });
      offer();
      return;
    }
    if (e) items.push({ label: "Open", icon: e.kind === "dir" ? "folder-open" : "file", hint: "Enter", run: () => void enter(e) });
    if (isVault && (!e || e.kind === "dir")) items.push({ label: "View as Base", icon: "table", run: () => open(materialsPane(path)) });
    if (isVault && e?.kind === "dir") items.push(...plumbingFolderItems(path));
    if (isVault && e?.kind === "file" && !path.endsWith(".base")) items.push({ label: "Inspect in Base", icon: "table", run: () => open(materialsPane(loc.path, undefined, path)) });
    if (e && isVault && e.kind !== "dir") items.push({ label: "Quick look", icon: "eye", hint: "Space", run: () => { looking = true; } });
    if (e && isVault && e.kind !== "dir") items.push({ label: "Open with…", icon: "plugin", run: () => openWith(path) });
    if (e && remote) items.push({ label: "Download into the vault…", icon: "arrow-down", run: () => run(act.download, e) });
    if (isVault) items.push("sep", { label: "New note here", icon: "file-text", run: newNoteHere });
    if (s.mkdir) { if (!isVault) items.push("sep"); items.push({ label: "New folder", icon: "folder", run: () => (editing = { kind: "new" }) }); }
    if (s.upload || isVault) items.push({ label: "Upload from this computer…", icon: "arrow-up", run: () => fileInput?.click() });
    if (e) {
      items.push("sep", { label: "Copy path", icon: "copy", run: () => void navigator.clipboard.writeText(isVault ? path : `${loc.place}:${path}`).then(() => toast("Copied", path)) });
      if (s.rename) items.push({ label: "Rename…", icon: "edit", hint: "F2", run: () => rename(e) });
      if (s.rename && isVault) items.push({ label: "Move to…", icon: "folder-open", hint: "a folder of the vault", run: () => moveTo([e]) });
      if (s.remove) items.push("sep", { label: isVault ? "Move to Trash…" : "Delete…", icon: "close", hint: "Del", danger: true, run: () => run(act.askDelete, e) });
      if (isVault) items.push(...pluginMenu("file", { path, dir: e.kind === "dir" }));
    }
    offer();
  }

  /** "Move to…": a folder of the vault chosen in the palette (the folders the vault has, this one's first), the entry
   *  moved there with the source's own rename (the vault's: links into it kept up to date by the core's move). */
  function moveTo(es: Entry[]): void {
    const folder = loc.path;
    const froms = es.map((e) => joinPath(folder, e.name));
    const dirs = new Set<string>([""]);
    for (const f of vaultFiles()) for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1)) dirs.add(f.slice(0, i));
    const options = [...dirs].filter((d) => d !== loc.path && !froms.some((f) => d === f || d.startsWith(`${f}/`))).sort((a, b) => a.localeCompare(b));
    const what = es.length === 1 ? es[0].name : `${es.length} items`;
    pick({
      placeholder: `Move ${what} into which folder?`, tag: "Move to", icon: "folder-open",
      items: options.map((d) => ({ value: d, title: d || "The vault's top", detail: d ? undefined : "/", icon: "folder" })),
      onpick: (dir) => {
        if (folder !== loc.path || !isVault || folderBusy) return;
        if (es.length > 1) {
          batch = { entries: es, folder, destination: dir };
          return;
        }
        void finishMove(async () => {
          const result = await history.apply([{ from: froms[0], to: joinPath(dir, es[0].name) }]);
          clearPicks();
          await b.reload();
          reportMoves(result, `Moved ${what} into ${dir || "the vault's top"}.`);
        });
      },
    });
  }
  function reportMoves(result: { completed: Move[]; failed: string[] }, success: string) {
    say(result.failed.length ? `${result.completed.length} completed; ${result.failed.join("; ")}` : success + (result.completed.some((m) => !m.identity) ? " Some items cannot be undone safely (file is too large, a folder, or content verification is unavailable)." : "") + (history.error ? ` ${history.error}` : ""), result.failed.length ? "bad" : "ok");
  }
  function travelMoves(direction: "undo" | "redo") {
    return finishMove(async () => {
      const result = await history.travel(direction);
      await b.reload();
      reportMoves(result, `${direction === "undo" ? "Undid" : "Redid"} ${result.completed.length} move(s).`);
    });
  }
  async function applyBatch(moves: Move[]) {
    if (!batch || batch.folder !== loc.path || !isVault || folderBusy) return;
    const action = batch.destination === undefined ? "Renamed" : "Moved";
    await finishMove(async () => {
      const result = await history.apply(moves);
      batch = null;
      clearPicks();
      await b.reload();
      reportMoves(result, `${action} ${result.completed.length} items.`);
      focusList();
    });
  }
  /** "New note here": a note in this folder, made the way every new note is (its template, the vault's rules). */
  async function newNoteHere(): Promise<void> {
    const title = await inputDialog(`New note in ${loc.path || "the vault's top"}`, "", "Its title").catch(() => null);
    if (title?.trim()) await createNote(title.trim(), undefined, loc.path);
  }

  // ---- quick look (Space): the selected file large over the list, as copyparty-ui's lightbox ---------
  let looking = $state(false);
  const lookFiles = $derived(shown.filter((x) => x.kind !== "dir"));
  /** ← → in the quick look: the folder's previous or next file (folders skipped), the list's selection with it. */
  function lookStep(by: number): void {
    const i = lookFiles.findIndex((x) => x.name === current?.name);
    const next = lookFiles[(i + by + lookFiles.length) % lookFiles.length];
    if (next) b.selName = next.name;
  }
  function lookKey(e: KeyboardEvent): void {
    const act = ({ ArrowRight: () => lookStep(1), ArrowDown: () => lookStep(1), ArrowLeft: () => lookStep(-1), ArrowUp: () => lookStep(-1),
      " ": () => { looking = false; }, Escape: () => { looking = false; }, Enter: () => { looking = false; if (current) enter(current); } } as Record<string, () => void>)[e.key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
    if (!looking) queueMicrotask(() => focusList());
  }

  // ---- keys -----------------------------------------------------------------------------------------
  const ahead = new TypeAhead();
  function onKey(e: KeyboardEvent): void {
    if (b.mode !== "ready" || editing || typing) return;
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      const row = picked && current && !picked.has(current.name) ? ".x-row.picked" : ".x-row.sel";
      const trigger = listEl?.querySelector<HTMLButtonElement>(row + " .entry-actions");
      if (trigger) {
        e.preventDefault();
        e.stopPropagation();
        trigger.click();
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") { e.preventDefault(); e.stopPropagation(); void showFilter(); return; }
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "a") { e.preventDefault(); e.stopPropagation(); picked = new Set(shown.map((x) => x.name)); rangeAnchor = null; return; }
    if (ctrl && e.key === " " && current) { e.preventDefault(); e.stopPropagation(); togglePick(current); return; }
    if (e.key === "Escape" && picked) { e.preventDefault(); e.stopPropagation(); clearPicks(); return; }
    if (picked && (e.key === "Delete" || e.key === "F2")) {
      e.preventDefault();
      e.stopPropagation();
      if (!pickedEntries.length) return;
      if (e.key === "Delete") run(act.askDeleteMany, pickedEntries);
      else if (src?.rename && pickedEntries.length === 1) rename(pickedEntries[0]);
      else if (src?.rename && isVault) batch = { entries: pickedEntries, folder: loc.path };
      return;
    }
    const n = shown.length, cur = current;
    const action = explorerKey(e, {
      travel: (w) => b.travel(w), up: () => b.up(), typePath: () => (typing = true), toggleHidden: toggleShowAll,
      move: (to) => {
        const i = Math.max(0, Math.min(n - 1, to));
        if (e.shiftKey && n) pickRange(i);
        else clearPicks();
        b.selName = shown[i]?.name ?? null;
      },
      enter: () => cur && enter(cur), reload: () => b.reload(),
      rename: () => { if (cur && src?.rename) rename(cur); }, remove: () => { if (cur) run(act.askDelete, cur); },
      typeAhead: (ch) => { const hit = ahead.next(ch, shown.map((x) => x.name), sel); if (hit) { clearPicks(); b.selName = hit; } },
      look: () => { if (cur && cur.kind !== "dir" && isVault) looking = true; },
    }, { sel, n, line: view === "thumbs" ? perLine() : 1, thumbs: view === "thumbs" });
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    void action();
  }
  /** Tiles on one line of the Thumbnails grid (what ↑ ↓ jump). */
  function perLine(): number {
    const tiles = [...(listEl?.querySelectorAll<HTMLElement>(".x-row[data-name]") ?? [])];
    const n = tiles.findIndex((t) => t.offsetTop !== tiles[0].offsetTop);
    return n > 0 ? n : Math.max(1, tiles.length);
  }
  $effect(() => { void b.selName; void shown; queueMicrotask(() => listEl?.querySelector(".x-row.sel")?.scrollIntoView({ block: "nearest" })); });

  // ---- dragging -------------------------------------------------------------------------------------
  function dragStart(ev: DragEvent, e: Entry): void {
    const path = joinPath(loc.path, e.name);
    if (ev.dataTransfer) dragRow(ev.dataTransfer, isVault ? { vault: true, path, dir: e.kind === "dir" } : { vault: false, source: loc.source, place: loc.place, path, dir: e.kind === "dir" });
  }
  const dirUnder = (ev: DragEvent) => {
    const row = (ev.target as HTMLElement).closest<HTMLElement>(".x-row[data-dir]");
    return row ? joinPath(loc.path, row.dataset.name!) : loc.path;
  };
  function dragOver(ev: DragEvent): void {
    if (!takesDrop(ev.dataTransfer)) return;
    ev.preventDefault();
    dropDir = dirUnder(ev);
  }
  function drop(ev: DragEvent): void {
    const dt = ev.dataTransfer, dir = dirUnder(ev);
    dropDir = null;
    if (!dt) return;
    ev.preventDefault();
    const d = dropped(dt);
    if (!d) return;
    if ("files" in d) run(act.putFiles, d.files, dir);
    else if ("vault" in d) run(act.putVaultFile, d.vault, dir);
    else run(act.dropRemote, d.remote, dir);
  }

  /** The nearest folder above `path` that is still there (the folder shown was moved or deleted elsewhere). */
  async function nearestThere(path: string): Promise<string> {
    for (let p = parentPath(path); ; p = parentPath(p)) if (!p || (await api.exists(p).catch(() => false))) return p;
  }

  onMount(() => {
    // svelte-ignore state_referenced_locally -- the entry asked for when the tab opened
    void b.go(b.loc, { record: false, keep: spec.select }).then(() => { if (!b.gone && !document.activeElement?.closest(".explorer")) focusList(); });
    // asked for again (Show in the explorer, a breadcrumb): there, the entry selected, the keyboard here
    // the source and place asked for: this tab may have wandered to another server since it opened
    explorerGo.set(panel.id, (to, select) => void b.go({ source: to.source, place: to.place, path: to.path }, { keep: select }).then(focusList));
    paneFocus.set(panel.id, focusList);
    // the vault's own folders follow the disk (another program, the sidebar): the folder shown is read again; the
    // folder itself (or one above it) renamed or deleted → the nearest one still there
    let t: ReturnType<typeof setTimeout> | undefined;
    let checking = false; // the folder itself was touched: a child's event within the wait must not drop that check
    const off = on("fs", (e) => {
      if (!isVault) return;
      const here = b.loc.path;
      if (here && touches(e.paths, (p) => p === here || here.startsWith(`${p}/`))) {
        clearTimeout(t);
        checking = true;
        t = setTimeout(async () => {
          checking = false;
          if (await api.exists(here).catch(() => true)) return void b.reload();
          const to = await nearestThere(here);
          await b.go({ ...b.loc, path: to }, { record: false });
          say(`“${basename(here)}” was moved or deleted; this is the folder above it.`, "bad");
        }, 300);
      } else if (!checking && touches(e.paths, (p) => parentPath(p) === here)) {
        clearTimeout(t); t = setTimeout(() => void b.reload(), 300);
      }
    });
    return () => { b.dispose(); clearTimeout(t); off(); explorerGo.delete(panel.id); paneFocus.delete(panel.id); };
  });

  const focusInput = (el: HTMLInputElement, select: [number, number] | null) => { queueMicrotask(() => { el.focus(); if (select) el.setSelectionRange(...select); else el.select(); }); };
  const baseOf = (name: string) => name.slice(name.lastIndexOf("/") + 1);
  const nameSel = (name: string, dir: boolean): [number, number] => { const dot = dir ? -1 : name.lastIndexOf("."); return [0, dot > 0 ? dot : name.length]; };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="explorer" bind:this={rootEl}>
  <section class="main">
    <header class="bar">
      <button class="icon-btn places-btn" title="Places" aria-label="Places" aria-haspopup="dialog" aria-expanded={!!placesAnchor} onclick={(e) => placesAnchor = placesAnchor ? null : e.currentTarget}><Icon name="folder-open" size={16} /></button>
      {#if b.history.back.length}<button class="icon-btn" title="Back (Alt+←)" aria-label="Back" onclick={() => b.travel("back")}><Icon name="arrow-left" size={15} /></button>{/if}
      {#if !b.atTop}<button class="icon-btn" title="The folder above (Backspace)" aria-label="The folder above" onclick={() => b.up()}><Icon name="arrow-up" size={15} /></button>{/if}
      {#if typing}
        <input class="path" value={loc.path} aria-label="Go to a folder" use:focusInput={null}
          onkeydown={(e) => { e.stopPropagation(); if (e.key === "Enter") { typing = false; const v = (e.currentTarget as HTMLInputElement).value.trim(); go({ ...loc, path: isVault ? v.replace(/^\/+|\/+$/g, "") : v }); } else if (e.key === "Escape") { typing = false; listEl?.focus(); } }}
          onblur={() => (typing = false)} />
      {:else}
        <!-- svelte-ignore a11y_click_events_have_key_events (Ctrl+L, from the list) -->
        <div class="crumbs" class:cut={crumbsCut} onscroll={(e) => (crumbsCut = e.currentTarget.scrollLeft > 0)} bind:this={crumbsEl} title="Click the current folder or empty space to type a path (Ctrl+L)" onclick={() => (typing = true)}>
          {#each crumbs as c, i (c.path)}
            {#if i > 1 || (i === 1 && crumbs[0].path !== "/")}<span class="sep"><Icon name="chevron" size={11} /></span>{/if}
            <button aria-current={i === crumbs.length - 1 ? "location" : undefined} onclick={(e) => {
              e.stopPropagation();
              if (i === crumbs.length - 1) typing = true;
              else go({ ...loc, path: c.path });
            }}>{c.label}</button>
          {/each}
        </div>
      {/if}
      <button class="icon-btn" class:active={filtering} aria-expanded={filtering} title="Filter files (Ctrl+F)" aria-label="Filter files" onclick={() => filtering ? closeFilter() : void showFilter()}><Icon name="search" size={16} /></button>
      {#if isVault || src?.mkdir || src?.upload}
        <button class="new" title="New or upload" aria-label="New or upload" aria-haspopup="menu" aria-expanded={menu?.label === "New or upload"} onclick={newMenu} onkeydown={menuButtonKey}><Icon name="plus" size={15} /><span>New</span></button>
      {/if}
      <button class="icon-btn more-btn" title="Folder actions" aria-label="Folder actions" aria-haspopup="menu" disabled={folderBusy} aria-expanded={menu?.label === "Folder actions"} onclick={moreMenu} onkeydown={menuButtonKey}><Icon name="more" size={16} /></button>
    </header>
    {#if filtering}
      <div class="filter-box">
        <Icon name="search" size={14} />
        <input class="filter" bind:this={filterEl} bind:value={filter} placeholder="Filter this folder…" aria-label="Filter this folder" spellcheck="false"
          onkeydown={(e) => { e.stopPropagation(); if (e.key === "Escape") closeFilter(); else if (e.key === "Enter" || e.key === "ArrowDown") { e.preventDefault(); focusList(); } }} />
        {#if isVault}<button class="in-filter" class:on={deep} aria-pressed={deep} aria-label="Below" title="Include subfolders" onclick={() => (deep = !deep)}><Icon name="folder-tree" size={14} /><span>Include subfolders</span></button>{/if}
        <button class="icon-btn" aria-label="Close filter" onclick={closeFilter}><Icon name="close" size={15} /></button>
      </div>
    {/if}
    {#if checkingDuplicates}<div class="batch" role="status">Comparing files… <button class="btn" onclick={stopComparing}>Cancel</button></div>{/if}
    {#if duplicateReport}<div class="batch" role="region" aria-label="Identical files"><strong>Identical files</strong><ul>{#each duplicateReport as line}<li>{line}</li>{/each}</ul><button class="btn" onclick={() => { duplicateReport = null; }}>Close</button></div>{/if}
    {#if batch}
      <BatchMove {...batch} apply={applyBatch} cancel={() => { batch = null; focusList(); }} />
    {/if}
    {#if confirm}
      {@const c = confirm}
      <div class="confirm" role="alertdialog" aria-label={c.text} tabindex="-1" onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); confirm = null; listEl?.focus(); } }}>
        <div class="confirm-targets">
          {c.text}
          {#if c.names}
            <details>
              <summary>Review selection</summary>
              <ul>{#each c.names as name}<li>{name}</li>{/each}</ul>
            </details>
          {/if}
        </div>
        <!-- svelte-ignore a11y_autofocus -->
        <button class="btn" class:danger={c.danger} class:primary={!c.danger} autofocus onclick={() => { const run = c.run; confirm = null; void run(); }}>{c.yes}</button>
        <button class="btn" onclick={() => { confirm = null; listEl?.focus(); }}>Cancel</button>
      </div>
    {/if}
    <!-- the folder's README, or its own note (<folder>/<folder>.md), above its files: what the folder is for, as copyparty shows
         a prologue -->
    {#if readme}
      <details class="x-readme"><summary>{readme.split("/").pop()}</summary><div class="x-readme-body" use:previewOf={readme}></div></details>
    {/if}
    <div class="list" class:thumbs={view === "thumbs"} bind:this={listEl} tabindex="0" role="listbox" aria-label="Files in {loc.path || placeTitle}" class:drop-here={dropDir === loc.path}
      aria-multiselectable="true" aria-activedescendant={b.mode === "ready" && current ? `${listId}-entry-${sel}` : undefined}
      onkeydown={onKey} oncontextmenu={(e) => rowMenu(e, null)} ondragover={dragOver} ondragleave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) dropDir = null; }} ondrop={drop}>
      {#if b.mode === "loading"}
        <div class="kandinsky-loading" role="status">Opening {loc.path || placeTitle}…</div>
      {:else if b.mode === "nosource"}
        <div class="note"><strong>Waiting for “{loc.source}”</strong><div>Its plugin is not loaded (yet). Is it switched on in Settings → Plugins?</div></div>
      {:else if b.mode === "waiting"}
        <div class="note"><strong>Waiting for the login to {placeTitle}</strong><div>{b.note} The list opens by itself once you are connected.</div><button class="btn" onclick={() => void b.go(loc, { record: false })}>Try again</button></div>
      {:else if b.mode === "error"}
        <div class="note error" role="alert"><strong>Could not open {loc.path || placeTitle}</strong><div>{b.note}</div>
          <button class="btn" onclick={() => void b.go(loc, { record: false })}>Try again</button>
          {#if !b.atTop}<button class="btn" onclick={() => b.up()}>The folder above</button>{/if}
        </div>
      {:else}
        <div class="head">
          {#each sortOptions as [by, label] (by)}
            <button class="col {by}" onclick={() => changeSort(by)}>
              {label}{#if sort.by === by}<span class="arrow">{sort.desc ? "↓" : "↑"}</span>{/if}
            </button>
          {/each}
        </div>
        <div class="rows">
        {#if editing?.kind === "new"}
          <div class="x-row sel">
            <span class="name"><Icon name="folder" size={15} /><input class="rename" placeholder="Folder name" aria-label="New folder name" use:focusInput={null}
              onkeydown={(e) => { e.stopPropagation(); if (e.key === "Enter") finishEdit((e.currentTarget as HTMLInputElement).value, true); else if (e.key === "Escape") finishEdit("", false); }}
              onblur={(e) => { if (editing) finishEdit(e.currentTarget.value, false); }} /></span>
          </div>
        {/if}
        {#each shown as e, i (e.name)}
          {@const renaming = editing?.kind === "rename" && editing.name === e.name}
          <!-- svelte-ignore a11y_click_events_have_key_events (the list takes the keys) -->
          <div class="x-row {e.kind}" tabindex="-1" class:sel={i === sel} class:picked={picked?.has(e.name)} class:drop-into={dropDir !== null && dropDir !== loc.path && dropDir === joinPath(loc.path, e.name)}
            role="option" id="{listId}-entry-{i}" aria-selected={picked ? picked.has(e.name) : i === sel} data-name={e.name} data-dir={e.kind === "dir" ? "" : undefined} draggable={!renaming && !coarse}
            onpointerdown={(ev) => (tap = ev.pointerType)}
            onclick={(ev) => { const many = pickClick(ev, e, i); b.selName = e.name; focusList(); if (!many && tap !== "mouse" && !renaming) void enter(e); }} ondblclick={() => void enter(e)} oncontextmenu={(ev) => { ev.stopPropagation(); rowMenu(ev, e); }} ondragstart={(ev) => dragStart(ev, e)}>
            <span class="name">
              {#if view === "thumbs"}
                <span class="pic"><Icon name={iconOf(e)} size={e.kind === "dir" ? 44 : 34} />
                  {#if src?.thumb && e.kind === "file"}<img alt="" use:thumb={{ src, place: loc.place, path: joinPath(loc.path, e.name), entry: e }} />{/if}
                  {#if e.kind === "file" && extOf(e.name)}<span class="ext">{extOf(e.name)}</span>{/if}
                </span>
              {:else}<Icon name={iconOf(e)} size={15} />{/if}
              {#if renaming}
                <!-- its clicks stay in it: the row's would take the focus (and end the rename) or open the file -->
                <input class="rename" value={baseOf(e.name)} aria-label="New name for {e.name}" use:focusInput={nameSel(baseOf(e.name), e.kind === "dir")}
                  onclick={(ev) => ev.stopPropagation()} ondblclick={(ev) => ev.stopPropagation()} onpointerdown={(ev) => ev.stopPropagation()}
                  onkeydown={(ev) => { ev.stopPropagation(); if (ev.key === "Enter") finishEdit((ev.currentTarget as HTMLInputElement).value, true); else if (ev.key === "Escape") finishEdit("", false); }}
                  onblur={(ev) => { if (editing) finishEdit(ev.currentTarget.value, false); }} />
              {:else}<span class="label" title={view === "thumbs" ? e.name : undefined}>{e.name}</span>{/if}
            </span>
            <span class="num">{e.kind === "dir" ? "" : bytes(e.size)}</span>
            <span class="when" title={e.modified ? dateTip(e.modified * 1000) : undefined}>{e.modified ? showDate(e.modified * 1000) : ""}</span>
            {#if !renaming}
              <button class="entry-actions" title="File actions" aria-label="Actions for {e.name}" aria-haspopup="menu" aria-expanded={menu?.label === "Actions for " + e.name}
                onclick={(ev) => { ev.stopPropagation(); rowMenu(ev, e, true); }}
                ondblclick={(ev) => ev.stopPropagation()} onkeydown={(ev) => { ev.stopPropagation(); menuButtonKey(ev); }}>
                <Icon name="more" size={15} />
              </button>
            {/if}
          </div>
        {/each}
        </div>
        {#if !shown.length && editing?.kind !== "new"}
          <div class="note" role="status">{filter.trim() ? `Nothing here matches “${filter.trim()}”${isVault && !deep ? ": “Below” looks in the folders under this one too" : ""}.` : b.entries.length ? "Use Folder actions to show hidden files." : "This folder is empty. Drop files here, or make a folder."}
            {#if filter.trim()}<div><button class="btn" onclick={closeFilter}>Clear filter</button></div>
            {:else if isVault && !b.entries.length}<div><button class="btn" onclick={newNoteHere}>New note here</button></div>{/if}
          </div>
        {/if}
      {/if}
    </div>
    <div class="status">
      <span class="msg {msg?.kind ?? ''}" role="status">{msg?.text ?? history.error}</span>
      {#if msg?.open}{@const o = msg.open}<button onclick={() => openPath(o)}>Open</button>{/if}
      {#if b.mode === "ready"}
        {#if picked}
          <span role="status">{pickedEntries.length} of {shown.length} selected</span>
        {:else}
          {@const dirs = shown.filter((e) => e.kind === "dir").length}
          <span>{b.refreshing ? "updating… · " : ""}{shown.length} item{shown.length === 1 ? "" : "s"}{dirs ? ` · ${dirs} folder${dirs === 1 ? "" : "s"}` : ""}</span>
        {/if}
      {/if}
    </div>
  </section>
  {#if preview}
    {@const cur = current}
    <aside class="preview" aria-label="Preview">
      <button class="icon-btn close-preview" aria-label="Close preview" title="Close preview" onclick={() => { setPreview(false); focusList(); }}><Icon name="close" size={15} /></button>
      {#if !cur}<div class="note">Nothing selected.</div>
      {:else if cur.kind === "dir"}<div class="note"><strong>{cur.name}</strong>A folder: Enter opens it.</div>
      {:else if isVault}
        <div class="pv-head"><b>{cur.name.split("/").pop()}</b><span>{bytes(cur.size)}{cur.modified ? ` · ${showDate(cur.modified * 1000)}` : ""}</span></div>
        <div class="pv-body" use:previewOf={joinPath(loc.path, cur.name)}></div>
      {:else}
        <div class="pv-head"><b>{cur.name}</b><span>{bytes(cur.size)}{cur.modified ? ` · ${showDate(cur.modified * 1000)}` : ""}</span></div>
        {#if src?.thumb}<span class="pic big"><Icon name={iconOf(cur)} size={48} /><img alt="" use:thumb={{ src, place: loc.place, path: joinPath(loc.path, cur.name), entry: cur }} /></span>{/if}
        <div class="note">On {placeTitle}: Open (Enter) to see all of it.</div>
      {/if}
    </aside>
  {/if}
  {#if looking && current && current.kind !== "dir"}
    {@const cur = current}
    {@const at = lookFiles.findIndex((x) => x.name === cur.name)}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="quicklook" role="dialog" aria-modal="true" aria-label="Quick look: {cur.name}" tabindex="-1" onkeydown={lookKey} use:grabFocus>
      <header class="ql-head">
        <button class="icon-btn" aria-label="Previous file" title="Previous (←)" onclick={() => lookStep(-1)}><span class="flip"><Icon name="chevron" size={16} /></span></button>
        <b>{cur.name.split("/").pop()}</b>
        <span class="ql-meta">{at + 1} of {lookFiles.length} · {bytes(cur.size)}{cur.modified ? ` · ${showDate(cur.modified * 1000)}` : ""}</span>
        <button class="icon-btn" aria-label="Next file" title="Next (→)" onclick={() => lookStep(1)}><Icon name="chevron" size={16} /></button>
        <span class="grow"></span>
        <button class="btn" onclick={() => { looking = false; enter(cur); }} title="Open it in a tab (Enter)">Open</button>
        <button class="icon-btn" aria-label="Close" title="Close (Space, Esc)" onclick={() => { looking = false; focusList(); }}><Icon name="close" size={16} /></button>
      </header>
      {#key cur.name}<div class="ql-body" use:previewOf={joinPath(loc.path, cur.name)}></div>{/key}
    </div>
  {/if}
  <input type="file" multiple hidden bind:this={fileInput} onchange={(e) => { const f = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ""; run(act.putFiles, f); }} />
</div>
{#if placesAnchor}
  <Popover anchor={placesAnchor} label="Places" width={240} onclose={() => (placesAnchor = null)}>
    <Places groups={places.groups} {loc} onpick={(to) => { placesAnchor = null; go(to); }} />
  </Popover>
{/if}
{#if menu}{#key menu}<ContextMenu {...menu} onclose={() => (menu = null)} />{/key}{/if}

<style>
  .explorer { position: relative; display: flex; height: 100%; min-height: 0; container: files / size; font-size: calc(13px * var(--ui-scale, 1)); color: var(--text); background: var(--bg); }
  button { font: inherit; color: inherit; background: transparent; border: 0; cursor: pointer; }
  /* the bar measures the room it has (the preview takes its part of the pane) */
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; }
  .bar { display: flex; align-items: center; gap: 5px; padding: 10px clamp(8px, 2cqw, 28px); border-bottom: 1px solid var(--border); flex: none; min-width: 0; }
  .icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 34px; border-radius: var(--radius); color: var(--text-muted); flex: none; }
  .icon-btn:hover, .icon-btn.active { color: var(--journal-green); background: var(--journal-wash); }
  .new { display: inline-flex; align-items: center; justify-content: center; gap: 5px; border-radius: var(--radius); padding: 0 9px; min-height: 34px; color: var(--journal-green); background: var(--journal-wash); font-weight: 600; }
  .new:hover { background: var(--accent-soft); }
  .flip { display: inline-flex; transform: scaleX(-1); }
  /* Show the current folder at the end of the path, with room for it on narrow panes. */
  .crumbs { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; overflow-x: auto; scrollbar-width: none; white-space: nowrap; border-radius: var(--radius-sm); padding: 0 4px; min-height: 28px; cursor: text; margin-left: 2px; }
  .crumbs:hover { background: var(--bg-hover); }
  .crumbs button { padding: 2px 3px; border-radius: var(--radius-sm); color: var(--text-muted); flex: none; }
  .crumbs button:hover { color: var(--text); background: var(--bg-active); }
  .crumbs button:last-child { color: var(--journal-ink); font: 500 calc(clamp(20px, 3cqw, 29px) * var(--ui-scale, 1))/1.18 var(--journal-serif); letter-spacing: -.025em; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .crumbs .sep { display: inline-flex; color: var(--text-faint); padding: 0 1px; }
  .crumbs.cut { mask-image: linear-gradient(to right, transparent, var(--text) 28px); }
  .path { flex: 1; min-width: 0; font: inherit; font-family: var(--font-mono); color: var(--text); background: var(--bg-elev); border: 1px solid var(--accent); border-radius: var(--radius-sm); padding: 3px 6px; outline: none; }
  .btn { display: inline-flex; align-items: center; min-height: 26px; padding: 0 9px; border-radius: var(--radius-sm); border: 1px solid var(--border); color: var(--text-muted); flex: none; white-space: nowrap; }
  .btn:hover { color: var(--text); background: var(--bg-hover); border-color: var(--border-strong); }
  .btn.danger { color: var(--accent-fg); background: var(--red); border-color: var(--red); }
  .btn:focus-visible, .icon-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .batch { padding: 10px 12px; border-bottom: 1px solid var(--border); background: var(--bg-elev); }
  .batch ul { max-height: 120px; overflow: auto; margin: 6px 0; padding-left: 20px; overflow-wrap: anywhere; }
  .confirm { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: var(--bg-elev); border-bottom: 1px solid var(--border); flex: none; }
  .confirm-targets { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .confirm-targets summary { cursor: pointer; color: var(--text-muted); }
  .confirm-targets ul { max-height: 20vh; overflow-y: auto; margin: 4px 0; padding-left: 1.4em; }
  .list { flex: 1; min-height: 0; overflow: auto; padding: 6px clamp(6px, 2cqw, 28px) 16px; outline: none; }
  .list.drop-here { box-shadow: inset 0 0 0 1px var(--accent); }
  .head, .x-row { display: grid; grid-template-columns: minmax(0, 1fr) 6.5em 8.5em 30px; align-items: center; gap: 10px; padding: 0 8px; }
  .head { position: sticky; top: 0; z-index: 1; background: var(--bg); padding-block: 6px; border-bottom: 1px solid var(--border); }
  .col { text-align: left; color: var(--text-muted); font-weight: 550; font-size: calc(12px * var(--ui-scale, 1)); padding: 2px 0; }
  .col:hover { color: var(--text); }
  .col.size { text-align: right; }
  .arrow { margin-left: 4px; }
  .x-row { position: relative; min-height: 33px; border-radius: var(--radius-sm); cursor: default; user-select: none; }
  /* a folder of thousands: rows out of view are not laid out or painted (still in the page, for keys and find) */
  .x-row { content-visibility: auto; contain-intrinsic-size: auto 33px; }
  /* not in the grid: WebKit kept the row height it remembered from the list (`auto`) and cut every tile to it */
  .list.thumbs .x-row { content-visibility: visible; }
  .x-row:hover { background: var(--bg-hover); }
  .x-row.sel { background: var(--accent-soft); }
  /* the keys' place is the selected row, not a frame round the whole list (base.css's focus ring) */
  .list.list:focus-visible { outline: none; }
  .list:focus-visible .x-row.sel { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 60%, transparent); }
  .x-row.drop-into { box-shadow: inset 0 0 0 1px var(--accent); }
  .name { display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--text-faint); }
  .x-row.dir .name { color: var(--accent); }
  .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
  .num { text-align: right; font-variant-numeric: tabular-nums; color: var(--text-muted); white-space: nowrap; }
  .when { color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
  .entry-actions { display: grid; place-items: center; min-height: 28px; color: var(--text-muted); border-radius: var(--radius-sm); opacity: 0; }
  .x-row:is(:hover, :focus-within, .sel) .entry-actions { opacity: 1; }
  .entry-actions:hover { color: var(--text); background: var(--bg-active); }
  .rename { font: inherit; color: var(--text); background: var(--bg-elev); border: 1px solid var(--accent); border-radius: var(--radius-sm); padding: 2px 6px; min-width: 0; flex: 1; outline: none; }
  .note { padding: 28px 18px; color: var(--text-muted); max-width: 60ch; line-height: 1.45; }
  .note strong { color: var(--text); display: block; }
  .note.error strong { color: var(--red); }
  .note .btn { margin-top: 10px; margin-right: 6px; }
  .status { display: flex; align-items: center; gap: 8px; padding: 5px 12px; border-top: 1px solid var(--border); color: var(--text-faint); font-size: calc(12px * var(--ui-scale, 1)); flex: none; min-height: 28px; }
  .status .msg { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status .msg.ok { color: var(--text-muted); }
  .status .msg.bad { color: var(--red); }
  .status button { color: var(--accent); padding: 0 4px; }
  /* Thumbnails: the same rows as tiles */
  .list.thumbs .head { display: none; }
  .list.thumbs { padding: 10px 12px 20px; }
  .list.thumbs .rows { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 10px 8px; }
  .list.thumbs .x-row { display: flex; flex-direction: column; align-items: stretch; padding: 6px 6px 8px; gap: 0; border-radius: 10px; }
  .list.thumbs .x-row.sel { background: var(--accent-soft); }
  .list.thumbs .x-row.sel[aria-selected="true"] .pic { box-shadow: 0 0 0 2px var(--accent); }
  .list .x-row.sel[aria-selected="false"] { background: transparent; }
  .list.thumbs .num, .list.thumbs .when { display: none; }
  .list.thumbs .name { flex-direction: column; gap: 7px; }
  /* a long name on two lines, then cut */
  .list.thumbs .label { max-width: 100%; text-align: center; font-size: .95em; line-height: 1.3; white-space: normal; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .list.thumbs .entry-actions { position: absolute; z-index: 1; top: 8px; right: 8px; width: 30px; background: var(--bg-elev); }
  .pic { position: relative; display: flex; align-items: center; justify-content: center; width: 100%; aspect-ratio: 4 / 3; border-radius: 8px; background: var(--bg-elev);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--border) 70%, transparent); overflow: hidden; color: var(--text-faint); transition: box-shadow .12s; }
  .x-row:hover .pic { box-shadow: inset 0 0 0 1px var(--border-strong); }
  /* a folder: its colour, no frame */
  .x-row.dir .pic { background: color-mix(in srgb, var(--accent) 9%, var(--bg)); box-shadow: none; color: var(--accent); }
  .ext { position: absolute; left: 6px; bottom: 6px; z-index: 1; padding: 1px 5px; border-radius: 4px; font-size: 9.5px; font-weight: 600; letter-spacing: .04em;
    color: var(--text-muted); background: color-mix(in srgb, var(--bg) 85%, transparent); box-shadow: 0 0 0 1px var(--border); }
  .pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: 0; }
  :global(.x-row.has-thumb) .pic img { opacity: 1; background: var(--bg-elev); }
  /* a text file's first lines (explorer-thumbs.ts): a page in miniature, fading out at the bottom */
  .pic :global(.excerpt) { position: absolute; inset: 0; padding: 7px 8px; background: var(--bg-elev); color: var(--text-muted); font-size: 8.5px; line-height: 1.35;
    white-space: pre-wrap; overflow-wrap: anywhere; text-align: left; overflow: hidden; mask-image: linear-gradient(to bottom, var(--text) 70%, transparent); }
  .filter-box { display: flex; align-items: center; gap: 8px; margin: 8px clamp(8px, 2cqw, 28px) 0; min-height: 36px; padding: 0 4px 0 10px; color: var(--text-muted); border: 1px solid var(--border); border-radius: var(--radius); }
  .filter-box:focus-within { border-color: var(--accent); }
  .filter { flex: 1; min-width: 0; font: inherit; color: var(--text); background: none; border: 0; padding: 0; outline: none; }
  .in-filter { display: flex; align-items: center; gap: 5px; padding: 4px 6px; min-height: 28px; border-radius: 4px; color: var(--text-muted); flex: none; }
  .in-filter:hover, .in-filter.on { color: var(--journal-green); background: var(--journal-wash); }
  .preview { position: relative; width: min(38%, 520px); min-width: 240px; flex: none; border-left: 1px solid var(--border); display: flex; flex-direction: column; min-height: 0; background: var(--bg); overflow: auto; }
  .close-preview { position: absolute; top: 3px; right: 5px; z-index: 1; }
  .pv-head { display: flex; align-items: baseline; gap: 8px; padding: 10px 46px 8px 12px; min-height: 38px; border-bottom: 1px solid var(--border); flex: none; min-width: 0; }
  .pv-head b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pv-head span { color: var(--text-faint); white-space: nowrap; font-size: .92em; }
  .pv-body { flex: 1; min-height: 0; overflow: auto; padding: 8px 12px; }
  .pic.big { margin: 12px; width: auto; }
  @container (max-width: 790px) {
    .head, .x-row { grid-template-columns: minmax(0, 1fr) 6em 30px; }
    .when, .head .modified { display: none; }
  }
  @container files (max-width: 730px) {
    .main { flex: 1 1 62%; }
    .preview { position: absolute; inset: auto 0 0; width: 100%; height: 38%; border-left: 0; border-top: 1px solid var(--border); }
    .main:has(+ .preview) { max-height: 62%; }
  }
  @container (max-width: 480px) {
    .bar { gap: 2px; padding-block: 5px; }
    .new span { display: none; }
    .new { min-width: 34px; }
    .head, .x-row { grid-template-columns: minmax(0, 1fr) 30px; }
    .num, .head .size { display: none; }
    .in-filter span { display: none; }
  }
  @media (pointer: coarse) {
    .x-row { min-height: 44px; contain-intrinsic-size: auto 44px; }
    .icon-btn, .new, .entry-actions { min-width: 40px; min-height: 40px; }
    .head, .x-row { grid-template-columns: minmax(0, 1fr) 40px; }
    .num, .when, .head .size, .head .modified { display: none; }
    .entry-actions { opacity: 1; }
    .list.thumbs .entry-actions { inset: 8px 8px auto auto; }
  }
  /* rows picked together (Ctrl / Shift): marked apart from the keyboard's selection */
  .x-row.picked { background: color-mix(in srgb, var(--accent) 16%, transparent); }
  /* a folder's README above its files: a few lines, the rest a scroll away */
  .x-readme { margin: 6px 10px 4px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-alt); }
  .x-readme summary { cursor: pointer; padding: 4px 10px; color: var(--text-muted); font-size: .9em; }
  .x-readme-body { max-height: 180px; overflow: auto; padding: 0 12px 8px; }
  /* quick look: over the whole pane, the file as large as it fits */
  .quicklook { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; background: var(--bg); outline: none; }
  .ql-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); min-width: 0; }
  .ql-head b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ql-meta { color: var(--text-faint); font-size: .86em; white-space: nowrap; }
  .ql-head .grow { flex: 1; }
  .ql-body { flex: 1; overflow: auto; padding: 12px; display: flex; justify-content: center; }
  .ql-body :global(img), .ql-body :global(video) { max-width: 100%; max-height: 100%; object-fit: contain; }
</style>
