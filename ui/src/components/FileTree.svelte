<script module lang="ts">
  import { confirmDialog } from "../lib/confirm";
  import { revealPath } from "../lib/file-tree.svelte";
  import { isAgentPlumbing, oracleExplorer, setHidePlumbing, toggleHidePlumbing } from "../lib/oracle-explorer.svelte";
  import { shownEntries, treeView } from "../lib/tree-view.svelte";

  // Only an explicit Reveal can offer to change visibility. Following a link still leaves the tree filtered.
  export async function revealCurrentPath(path: string, directory: boolean) {
    if (!treeView.showAll && oracleExplorer.hidePlumbing && isAgentPlumbing(path, directory)) {
      if (!await confirmDialog("Show agent plumbing?", `“${path}” is hidden. You can hide agent plumbing again below Files.`, "Show agent plumbing", false)) return;
      setHidePlumbing(false);
    }
    revealPath(path);
  }
</script>

<script lang="ts">
  // The file tree as one flat, windowed list: the open folders flattened into rows, and only the rows in view
  // drawn. The recursive tree drew every row of every open folder (2 258 rows, 21 000 elements kept in the page
  // after a day of tabs); this draws ~40 whatever the vault. Folders are fetched on first open and
  // re-fetched when the tree's `version` bumps (files appeared or went).
  import { tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import { api } from "../lib/api";
  import { openPath } from "../lib/dock";
  import { fileIcon } from "../lib/panes";
  import type { TreeEntry } from "../lib/types";
  import Icon from "./Icon.svelte";
  import ContextMenu from "./ContextMenu.svelte";
  import type { MenuItem } from "../lib/menu";
  import { LETTER } from "../lib/gitstatus.svelte";
  import { settings } from "../lib/settings.svelte";
  import { navigation } from "../lib/device-look.svelte";
  import { hideAgentFolder } from "../lib/oracle-explorer.svelte";
  import { getNoteIcon, resolveFolderTint } from "../lib/folder-colors.svelte";
  import { isNotionShell } from "../lib/shell-mode.svelte";
  import { activeRow, changeOf, openDirs, revealed, setOpen, sortTreeEntries, type TreeSort } from "../lib/file-tree.svelte";
  import { joinPath, openExplorer, sources, type FileSource } from "../lib/file-sources.svelte";
  import { busy, listFolder, listed, openRemote, placesOf, remoteKey, remoteOpen, servers, setRemoteOpen, sortEntries, wantPlaces } from "../lib/remote-tree.svelte";
  import { dirOf } from "../lib/paths";
  import { RowWindow } from "../lib/windowed.svelte";

  let { roots, version, scroller, highlight = true, sort, visible = true }: {
    visible?: boolean;
    highlight?: boolean; roots: TreeEntry[]; version: number; scroller: HTMLElement | undefined; sort?: TreeSort;
  } = $props();
  const explorer = $derived(sort !== undefined);

  /** A folder's entries, once fetched (the key: its path). */
  const kids = new SvelteMap<string, TreeEntry[]>();
  const loading = new SvelteMap<string, symbol>();

  async function fetchDir(dir: string): Promise<void> {
    const token = Symbol();
    loading.set(dir, token);
    const entries = await api.tree(dir, treeView.showAll).catch(() => []);
    // A folder refresh can overtake its first read during a rename.
    if (loading.get(dir) !== token) return;
    loading.delete(dir);
    kids.set(dir, entries);
  }
  // an open folder is fetched once it is reachable — its parent drawn open (a folder named only by a remembered or
  // revealed path that is gone was asked for and 404'd; the old tree asked only for what it drew)
  $effect(() => {
    if (!visible) return;
    const { want, expanded } = walked;
    untrack(() => {
      // Discard a collapsed branch immediately, including any late responses.
      // Browsing several large folders shouldn't keep all their contents alive.
      for (const d of kids.keys()) if (!expanded.has(d)) kids.delete(d);
      for (const d of loading.keys()) if (!expanded.has(d)) loading.delete(d);
      for (const d of want) if (!kids.has(d) && !loading.has(d)) void fetchDir(d);
    });
  });
  // files appeared or went: every folder fetched so far again (the open ones; a closed one is dropped, fetched on opening)
  let seen = untrack(() => version);
  $effect(() => {
    if (!visible || version === seen) return;
    seen = version;
    // the open folders still drawn (the roots were just re-read: a folder gone is not asked for); the rest forgotten
    untrack(() => {
      for (const d of walked.expanded) if (kids.has(d) || loading.has(d)) void fetchDir(d);
    });
  });

  // a server's row (lib/remote-tree): its source's group, a place, or a folder or file in it
  type Remote = { kind: "remote"; key: string; src: FileSource; place: string; dir: string; name: string; folder: boolean; depth: number; open: boolean; group?: boolean; title?: string };
  type Row = { kind: "entry"; e: TreeEntry; depth: number; open: boolean } | { kind: "empty"; depth: number; key: string; text?: string } | Remote;
  const keyOf = (r: Row) => (r.kind === "entry" ? r.e.path : r.key);

  /** Every row of the tree as it unfolds now, top to bottom; and the open folders drawn whose entries are not here yet. */
  const walked = $derived.by(() => {
    const out: Row[] = [];
    const want: string[] = [];
    const expanded = new Set<string>();
    // A nested folder can be the only hidden entry. Keep its switch reachable even with its parent folded.
    let hasPlumbing = !treeView.showAll && oracleExplorer.folders.length > 0;
    const check = !treeView.showAll && (hasPlumbing || settings.config?.developer_mode);
    function filterEntries(entries: TreeEntry[], dirNote?: string): TreeEntry[] {
      const base = shownEntries(entries, dirNote);
      const shown = check ? base.filter(e => {
        if (!isAgentPlumbing(e.path, e.kind === "dir")) return true;
        hasPlumbing = true;
        return !oracleExplorer.hidePlumbing;
      }) : base;
      return sort ? sortTreeEntries(shown, sort) : shown;
    }
    const walk = (entries: TreeEntry[], depth: number) => {
      for (const e of entries) {
        const open = e.kind === "dir" && openDirs.has(e.path);
        out.push({ kind: "entry", e, depth, open });
        if (!open) continue;
        expanded.add(e.path);
        const c = kids.get(e.path);
        if (!c) { want.push(e.path); continue; }
        const shown = filterEntries(c, e.note);
        if (shown.length) walk(shown, depth + 1);
        else out.push({ kind: "empty", depth: depth + 1, key: `${e.path}/` });
      }
    };
    walk(filterEntries(roots), 0);
    const remote: RemoteWant = [];
    for (const src of servers()) walkServer(src, out, remote);
    return { rows: out, want, remote, expanded, hasPlumbing };
  });
  /** Folders of servers drawn open and not listed yet. */
  type RemoteWant = [FileSource, string, string][];
  function walkServer(src: FileSource, out: Row[], want: RemoteWant) {
    const places = placesOf.get(src.id) ?? [];
    if (!places.length) return; // nothing set up: no group (Settings adds a server)
    const gk = remoteKey(src.id), gOpen = remoteOpen.has(gk);
    out.push({ kind: "remote", key: gk, src, place: "", dir: "", name: src.title, folder: true, depth: 0, open: gOpen, group: true });
    if (!gOpen) return;
    for (const p of places) {
      const pk = remoteKey(src.id, p.id), pOpen = remoteOpen.has(pk);
      out.push({ kind: "remote", key: pk, src, place: p.id, dir: "", name: p.title, folder: true, depth: 1, open: pOpen, title: p.detail });
      if (pOpen) walkFolder(src, p.id, "", 2, out, want);
    }
  }
  function walkFolder(src: FileSource, place: string, path: string, depth: number, out: Row[], want: RemoteWant) {
    const l = listed.get(remoteKey(src.id, place, path));
    if (!l) { want.push([src, place, path]); return; }
    if ("error" in l) { out.push({ kind: "empty", depth, key: `${remoteKey(src.id, place, path)}
!`, text: l.error }); return; }
    const visible = l.entries.filter((e) => treeView.showAll || !e.name.startsWith("."));
    const shown = sort ? sortTreeEntries(visible, sort) : sortEntries(visible);
    if (!shown.length) out.push({ kind: "empty", depth, key: `${remoteKey(src.id, place, path)}
.` });
    for (const e of shown) {
      const sub = joinPath(l.path || path, e.name);
      const folder = e.kind === "dir", k = remoteKey(src.id, place, sub), open = folder && remoteOpen.has(k);
      out.push({ kind: "remote", key: k, src, place, dir: l.path || path, name: e.name, folder, depth, open });
      if (open) walkFolder(src, place, sub, depth + 1, out, want);
    }
  }
  $effect(() => { if (visible) { void sources.list.length; wantPlaces(); } });
  $effect(() => { if (visible) for (const [src, place, path] of walked.remote) void listFolder(src, place, path); });
  // a server row's own menu (the vault's, Files.svelte, acts on data-path rows): open it, or go there in the explorer,
  // where a server's files are renamed, uploaded and deleted
  let menu = $state<{ x: number; y: number; items: MenuItem[] } | null>(null);
  function remoteMenu(e: MouseEvent, r: Remote) {
    e.preventDefault();
    e.stopPropagation();
    const at = r.group ? undefined : r.depth === 1 ? "" : r.folder ? joinPath(r.dir, r.name) : r.dir;
    const items: MenuItem[] = [];
    if (!r.folder) items.push({ label: "Open", icon: "file", run: () => toggleRemote(r) });
    items.push({ label: "Show in the explorer", icon: "folder-open", run: () => openExplorer(r.src.id, r.place, at || undefined) });
    menu = { x: e.clientX, y: e.clientY, items };
  }
  function toggleRemote(r: Remote) {
    if (explorer) focusPath = r.key;
    if (!r.folder) { void openRemote(r.src, r.place, r.dir, r.name); return; }
    setRemoteOpen(r.key, !r.open);
  }
  const rows = $derived(walked.rows);

  // --- the window: rows of one height, those in view (and a screen around) drawn ---
  // rows drawn beyond the screen on each side: scrolling stays drawn, and a folder of a usual size opened at the top is
  // there whole (±20 left rows a click away out of the page — the tree specs' rows, and find-in-page); ~200 rows at
  // most whatever the vault, against 2 258 for the whole tree after a day
  const win = new RowWindow(100);
  $effect(() => win.follow(scroller));
  // Defer off-screen rows and new icon requests until scrolling settles.
  const large = $derived(rows.length > 2000);
  // With many files, index the expanded rows once per tree change. Opening
  // different notes should not scan the whole folder on every visit.
  const locations = $derived.by(() => {
    if (!large) return null;
    const index = new Map<string, number>();
    rows.forEach((row, i) => {
      if (row.kind !== "entry") return;
      if (row.e.note && !index.has(row.e.note)) index.set(row.e.note, i);
      index.set(row.e.path, i);
    });
    return index;
  });
  // Keep cached icons while scrolling. Reading Markdown for every passing
  // row would issue thousands of file requests during a scrollbar drag.
  let stationaryAt = $state<number>();
  $effect(() => {
    const top = win.top;
    // A folder expansion can replace every visible row without scrolling.
    // Let navigation settle before fetching their Markdown headers.
    void rows;
    stationaryAt = undefined;
    const timer = setTimeout(() => { stationaryAt = top; }, large ? 700 : 180);
    return () => clearTimeout(timer);
  });
  const margin = $derived(!large ? win.margin : stationaryAt === win.top ? Math.max(10, Math.ceil(win.height / win.rowH / 2)) : 3);
  const { first, last } = $derived(win.range(rows.length, margin));
  const rendered = $derived(rows.slice(first, last));
  let focusPath = $state("");
  // Reuse buttons and SVGs on large jumps. A file that stays in the window keeps
  // its button, and the focused button must unmount, never become another file.
  let nextSlot = 0;
  let slots = new Map<string, number>();
  const rowKeys = $derived.by(() => {
    const keys = rendered.map(keyOf);
    if (!large) { slots.clear(); return keys; }
    const focused = document.activeElement?.getAttribute("data-key");
    const remembered = untrack(() => focusPath); // a menu may return focus to its trigger
    const needed = new Set(keys);
    const free: number[] = [];
    for (const [key, id] of slots) if (key !== focused && key !== remembered && !needed.has(key)) free.push(id);
    const next = new Map<string, number>();
    let spare = 0;
    for (const key of keys) next.set(key, slots.get(key) ?? free[spare++] ?? nextSlot++);
    slots = next;
    return [...next.values()];
  });
  const iconStart = $derived(Math.floor(win.top / win.rowH));
  const iconEnd = $derived(Math.ceil((win.top + win.height) / win.rowH));
  // Subscribe once per window. A per-row subscription to the shared icon
  // map can keep recycled list items alive after they leave the tree.
  const visibleIcons = $derived(rendered.map((r, offset) => {
    if (r.kind !== "entry" || r.e.kind === "dir") return null;
    const load = stationaryAt === win.top && first + offset >= iconStart && first + offset < iconEnd;
    return getNoteIcon(r.e.path, load, r.e.size);
  }));
  let listEl = $state<HTMLElement>();
  const rowCount = $derived(rows.length);
  $effect(() => {
    void rowCount;
    void navigation.compact;
    const row = listEl?.querySelector<HTMLElement>(".row");
    if (!row) return;
    // A folder opens when its note gets a tab. Measuring offsetHeight at that
    // point forces a second layout while the editor is still mounting.
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize?.[0]?.blockSize ?? row.offsetHeight;
      if (height) win.rowH = height;
    });
    observer.observe(row, { box: "border-box" });
    return () => observer.disconnect();
  });

  // follow the active file: once its row exists, scroll it to the middle — only while the tree is shown; a tree shown
  // later (its height comes) and the same file asked for again (revealed.n) scroll to it then
  let centred = "";
  $effect(() => {
    const p = revealed.path, ask = `${p}#${revealed.n}`;
    if (!p || ask === centred || !win.visible || !scroller) return;
    // A click or keyboard selection usually names a row we already drew.
    // Avoid allocating an index of the whole folder on that first open.
    const offset = rendered.findIndex(r => r.kind === "entry" && r.e.path === p);
    let i = offset >= 0 ? first + offset : locations ? (locations.get(p) ?? -1) : rows.findIndex((r) => r.kind === "entry" && r.e.path === p);
    if (i < 0 && !large) i = rows.findIndex((r) => r.kind === "entry" && r.e.note === p);
    if (i < 0) return;
    const tree = scroller, rowH = win.rowH, y = i * rowH;
    // Scroll events precede animation callbacks. Use the viewport already
    // tracked by RowWindow so a visible file needs no synchronous reflow.
    const frame = requestAnimationFrame(() => {
      const top = win.top, height = win.height;
      if (!win.visible) return;
      centred = ask;
      if (y < top || y > top + height - rowH) tree.scrollTop = Math.max(0, y - height / 2);
    });
    return () => cancelAnimationFrame(frame);
  });

  const showGit = $derived(settings.config?.files.git_status ?? true);

  // --- the keyboard: ↑ ↓ move, → opens a folder (then goes in), ← closes it (then goes up), Home / End ---------------
  // The row with the focus is remembered by path: the window may drop its button when scrolled away, and the focus
  // comes back to it when it is drawn again (it had nowhere else to go).
  const tabStop = $derived.by(() => {
    if (!explorer) return undefined;
    if (rendered.some((r) => r.kind !== "empty" && keyOf(r) === focusPath)) return focusPath;
    const visibleFrom = Math.max(0, Math.floor(win.top / win.rowH) - first);
    const target = rendered.slice(visibleFrom).find((r) => r.kind !== "empty") ?? rendered.find((r) => r.kind !== "empty");
    return target && keyOf(target);
  });
  let kept = false; // the tree had the focus and lost it only because its row left the window
  const rowEl = (key: string) => listEl?.querySelector<HTMLElement>(`.row[data-key="${CSS.escape(key)}"]`) ?? null;
  // Adding a folder to agent plumbing removes the menu's focused row.
  $effect.pre(() => {
    const path = focusPath;
    if (!path || !hideAgentFolder(path) || rowEl(path) !== document.activeElement) return;
    void tick().then(() => {
      if (document.activeElement !== document.body) return;
      (rowEl(dirOf(path)) ?? rowEl(tabStop ?? "") ?? scroller?.querySelector<HTMLElement>(".plumbing-toggle"))?.focus();
    });
  });
  function focusRow(i: number) {
    const index = Math.max(0, Math.min(rows.length - 1, i));
    const r = rows[index];
    if (!r || r.kind === "empty" || !scroller) return;
    const y = index * win.rowH;
    if (y < scroller.scrollTop) scroller.scrollTop = y;
    else if (y + win.rowH > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + win.rowH - scroller.clientHeight;
    win.top = scroller.scrollTop;
    focusPath = keyOf(r);
    requestAnimationFrame(() => rowEl(keyOf(r))?.focus({ preventScroll: true }));
  }
  function onKey(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const key = (e.target as HTMLElement).closest<HTMLElement>(".row")?.dataset.key;
    // The target is a mounted button. Search its window, not the entire vault.
    const offset = rendered.findIndex((r) => r.kind !== "empty" && keyOf(r) === key);
    if (offset < 0) return;
    const i = first + offset;
    const r = rows[i] as Exclude<Row, { kind: "empty" }>, step = (d: number) => { let k = i + d; while (rows[k]?.kind === "empty") k += d; return k; };
    const folder = r.kind === "entry" ? r.e.kind === "dir" : r.folder;
    const fold = (open: boolean) => (r.kind === "entry" ? setOpen(r.e.path, open) : setRemoteOpen(r.key, open));
    let to: number | null = null;
    if (e.key === "ArrowDown") to = step(1);
    else if (e.key === "ArrowUp") to = step(-1);
    else if (e.key === "Home") to = rows.findIndex((row) => row.kind !== "empty");
    else if (e.key === "End") to = rows.findLastIndex((row) => row.kind !== "empty");
    else if (e.key === "ArrowRight" && folder) {
      const child = rows[i + 1];
      if (!r.open) fold(true);
      else if (child && child.depth > r.depth && child.kind !== "empty") to = i + 1;
    }
    else if (e.key === "ArrowLeft") {
      if (folder && r.open) fold(false);
      else { // up: the nearest row above that is shallower
        let k = i - 1;
        while (k >= 0 && (rows[k].kind === "empty" || rows[k].depth >= r.depth)) k--;
        to = r.depth > 0 && k >= 0 ? k : null;
      }
    } else return;
    e.preventDefault();
    if (to !== null && to >= 0 && to < rows.length) focusRow(to);
  }
  $effect(() => {
    void first; void last;
    if (!kept || !focusPath) return;
    const el = rowEl(focusPath);
    if (el && (document.activeElement === document.body || !document.activeElement)) { el.focus({ preventScroll: true }); kept = false; }
  });
  function focusIn(e: FocusEvent) { focusPath = (e.target as HTMLElement).closest<HTMLElement>(".row")?.dataset.key ?? focusPath; kept = false; }
  // leaving for nothing (the row unmounted) keeps the claim; leaving for something else gives it up
  function focusOut(e: FocusEvent) { kept = !e.relatedTarget; }
  /** The row of `path` given the focus again (after a dialog about it closed). */
  export function refocus(path: string) { focusPath = path; const i = rows.findIndex((r) => r.kind === "entry" && r.e.path === path); if (i >= 0) focusRow(i); }
  /** The toolbar creates a folder inside the selected folder, beside the selected file, or at the vault root. */
  export function creationDir(): string {
    const selected = rows.find((r) => r.kind === "entry" && r.e.path === focusPath);
    if (!selected || selected.kind !== "entry") return "";
    return selected.e.kind === "dir" ? selected.e.path : dirOf(selected.e.path);
  }

  function toggle(e: MouseEvent, entry: TreeEntry, open: boolean) {
    if (explorer) focusPath = entry.path;
    if (entry.kind === "file") { openPath(entry.path); return; }
    if (entry.note && !(e.target as HTMLElement).closest(".chev")) {
      // a folder with its own note (`<folder>/<folder>.md`) is that note: its name opens it, the chevron folds it
      openPath(entry.note);
      if (!open) setOpen(entry.path, true);
      return;
    }
    setOpen(entry.path, !open);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the keys belong to the row buttons inside) -->
<ul class="tree-rows" class:guided={explorer} role={explorer ? "tree" : undefined} aria-label={explorer ? "Vault files" : undefined}
  bind:this={listEl} onkeydown={onKey} onfocusin={focusIn} onfocusout={focusOut} style:padding-top="{first * win.rowH}px" style:padding-bottom="{(rows.length - last) * win.rowH}px">
  {#each rendered as r, offset (rowKeys[offset])}
    {#if r.kind === "empty"}
      <li class="empty" class:why={!!r.text} style:padding-left="{22 + r.depth * 14}px" title={r.text} aria-hidden={explorer || undefined}>{r.text ?? "empty"}</li>
    {:else if r.kind === "remote"}
      <!-- a server's row: no data-path (the vault's menus and drops act on data-path rows only) -->
      <li role={explorer ? "none" : undefined}>
        <button class="row" class:is-dir={r.folder} class:group={r.group} class:target={explorer && focusPath === r.key}
          style:padding-left="{8 + r.depth * 14}px" style:--guide-width="{r.depth * 14}px" onclick={() => toggleRemote(r)} oncontextmenu={(e) => remoteMenu(e, r)}
          title={r.title ?? (r.group ? `${r.name}: your servers (Settings → ${r.name})` : r.folder ? r.name : `${r.name} — fetched from ${r.src.title} when opened`)} data-key={r.key}
          role={explorer ? "treeitem" : undefined} aria-level={explorer ? r.depth + 1 : undefined} aria-expanded={r.folder ? r.open : undefined}
          aria-selected={explorer ? focusPath === r.key : undefined} tabindex={explorer ? (tabStop === r.key ? 0 : -1) : undefined}>
          {#if r.folder}
            <span class="chev" class:open={r.open}><Icon name="chevron" size={12} /></span>
            <span class="ico dir" class:server={r.group || r.depth === 1}><Icon name={r.group ? r.src.icon : r.depth === 1 ? "server" : r.open ? "folder-open" : "folder"} size={15} /></span>
          {:else}
            <span class="chev"></span>
            <span class="ico"><Icon name={fileIcon(r.name)} size={15} /></span>
          {/if}
          <span class="name">{r.name}</span>
          {#if busy.has(r.key) || (r.depth === 1 && busy.has(remoteKey(r.src.id, r.place, "")))}<span class="spin"></span>{/if}
        </button>
      </li>
    {:else}
      {@const entry = r.e}
      {@const change = showGit ? changeOf(entry.path, entry.kind === "dir") : undefined}
      {@const opensNote = entry.kind === "dir" && !!entry.note}
      {@const isActive = highlight && (activeRow.has(entry.path) || (opensNote && activeRow.has(entry.note!)))}
      {@const tint = resolveFolderTint(entry.path)}
      {@const customIcon = visibleIcons[offset]}
      {@const displayName = entry.kind !== "dir" && isNotionShell() && /\.md$/i.test(entry.name) ? entry.name.slice(0, -3) : entry.name}
      <li role={explorer ? "none" : undefined}>
        <button class="row git-{change ?? 'clean'}" class:active={isActive} class:is-dir={entry.kind === "dir"} class:ignored={entry.ignored} class:target={explorer && focusPath === entry.path}
          style:padding-left="{8 + r.depth * 14}px" style:--guide-width="{r.depth * 14}px"
          onclick={(e) => toggle(e, entry, r.open)} title={entry.path} data-path={entry.path} data-key={entry.path} draggable="true"
          data-preview-path={entry.kind === "file" ? entry.path : undefined} aria-keyshortcuts={entry.kind === "file" ? "Alt+P" : undefined}
          role={explorer ? "treeitem" : undefined} aria-level={explorer ? r.depth + 1 : undefined} aria-expanded={entry.kind === "dir" ? r.open : undefined}
          aria-current={isActive ? "true" : undefined} aria-selected={explorer ? focusPath === entry.path : undefined} tabindex={explorer ? (tabStop === entry.path ? 0 : -1) : undefined}>
          {#if entry.kind === "dir"}
            <span class="chev" class:open={r.open}><Icon name="chevron" size={12} /></span>
            <span class="ico dir" class:note={opensNote} style:color={tint?.color}><Icon name={opensNote ? "file-text" : r.open ? "folder-open" : "folder"} size={15} /></span>
            {#if tint?.dot}<span class="bauhaus-dot" style:background={tint.dot}></span>{/if}
          {:else}
            <span class="chev"></span>
            {#if customIcon}
              <span class="ico custom-glyph" style:color={tint?.dot ? tint.color : undefined}>{customIcon}</span>
            {:else}
              <span class="ico" style:color={tint?.dot ? tint.color : undefined} class:tinted-file={!!tint?.dot}><Icon name={fileIcon(entry.path)} size={15} /></span>
            {/if}
            {#if isActive}<span class="bauhaus-dot" style:background={tint?.dot ?? "var(--accent)"}></span>{/if}
          {/if}
          <span class="name" class:tinted-dir={entry.kind === "dir" && !!tint?.dot} style:color={entry.kind === "dir" && tint?.dot && !change ? tint.color : undefined}>{displayName}</span>
          {#if change}
            {#if entry.kind === "dir"}<span class="gdot" title="Contains {change} files"></span>
            {:else}<span class="glet" title={change}>{LETTER[change]}</span>{/if}
          {/if}
          {#if entry.kind === "dir" && loading.has(entry.path)}<span class="spin"></span>{/if}
        </button>
      </li>
    {/if}
  {/each}
</ul>
{#if walked.hasPlumbing}
  <div class="plumbing-bar">
    <button class="plumbing-toggle" onclick={toggleHidePlumbing} aria-pressed={!oracleExplorer.hidePlumbing}
      title={oracleExplorer.hidePlumbing ? "Show agent plumbing in Explorer" : "Hide agent plumbing in Explorer"}>
      <Icon name="eye" size={12} />
      <span>{oracleExplorer.hidePlumbing ? "Agent plumbing hidden" : "Showing agent plumbing"}</span>
    </button>
  </div>
{/if}
{#if menu}<ContextMenu x={menu.x} y={menu.y} items={menu.items} onclose={() => (menu = null)} />{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: 5px; width: 100%; height: 27px; padding-right: 8px; border-radius: var(--radius-sm);
    color: var(--text-muted); font-size: calc(13.2px * var(--ui-scale, 1)); text-align: left; white-space: nowrap; transition: background .1s, color .1s; }
  /* a phone: rows a finger can hit (lib/phone.svelte.ts) */
  :global(html.phone) .row { height: 40px; }
  .row:hover { background: var(--bg-hover); color: var(--text); }
  .row.target { background: var(--bg-hover); }
  .row.active { background: var(--bg-active); color: var(--heading); font-weight: 500; }
  .row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; background: var(--bg-active); color: var(--heading); }
  .guided .row { position: relative; }
  .guided .row::before {
    position: absolute; inset: 0 auto 0 8px; width: var(--guide-width); content: ""; pointer-events: none;
    background: linear-gradient(to right, transparent 6px, var(--border) 6px 7px, transparent 7px) 0 0 / 14px 100% repeat-x;
  }
  :global(html.compact-navigation:not(.phone)) :is(.row, .empty) { height: max(24px, calc(18px * var(--ui-scale, 1))); line-height: 1.25; }
  .chev { width: 14px; display: inline-flex; justify-content: center; color: var(--text-faint); transition: transform .12s ease; }
  .chev.open { transform: rotate(90deg); }
  /* fixed widths: a long name must not shrink the chevron slot (rows lost their alignment) */
  .chev, .ico { flex: none; }
  .ico { display: inline-flex; color: var(--text-faint); margin-right: 2px; }
  .ico.custom-glyph { width: 15px; height: 15px; align-items: center; justify-content: center; font-size: calc(13px * var(--ui-scale, 1)); line-height: 1; color: var(--text-muted); }
  .ico.tinted-file { opacity: .78; }
  .ico.dir { color: var(--text-muted); opacity: .9; }
  .ico.dir.note { color: var(--text-faint); opacity: 1; }
  .bauhaus-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; margin-right: 1px; }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
  .is-dir .name { color: var(--text); font-weight: 500; }
  .row.active .name { font-weight: 600; }
  .name.tinted-dir { font-weight: 500; }
  /* the same height as a row: the window counts rows of one height */
  .empty { font-size: calc(12px * var(--ui-scale, 1)); color: var(--text-faint); height: 27px; line-height: 27px; font-style: italic; }
  :global(html.phone) .empty { height: 40px; line-height: 40px; }
  .plumbing-bar { padding: 6px 0 2px; border-top: 1px solid var(--border); margin-top: 6px; }
  .plumbing-toggle { display: inline-flex; align-items: center; gap: 5px; text-align: left; min-height: 24px; font-size: calc(11.5px * var(--ui-scale, 1)); color: var(--text-muted); padding: 3px 6px; border-radius: var(--radius-sm); transition: color .12s, background .12s; }
  .plumbing-toggle:hover { color: var(--text); background: var(--bg-hover); }
  .spin { width: 10px; height: 10px; border: 1.5px solid var(--text-faint); border-top-color: transparent; border-radius: 50%; animation: spin .7s linear infinite; margin-left: auto; }
  /* git status: the name takes the colour, a letter (files) or a dot (folders) says what changed */
  .glet { margin-left: auto; font-family: var(--font-mono); font-size: calc(11px * var(--ui-scale, 1)); font-weight: 600; padding-left: 6px; }
  .gdot { margin-left: auto; width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
  .row.git-modified .name, .row.git-modified .glet, .row.git-modified .gdot, .row.git-renamed .name, .row.git-renamed .glet, .row.git-renamed .gdot { color: var(--yellow); }
  .row.git-added .name, .row.git-added .glet, .row.git-added .gdot, .row.git-untracked .name, .row.git-untracked .glet, .row.git-untracked .gdot { color: var(--green); }
  .row.git-deleted .name, .row.git-deleted .glet, .row.git-deleted .gdot, .row.git-conflicted .name, .row.git-conflicted .glet, .row.git-conflicted .gdot { color: var(--red); }
  /* the servers' group: set apart from the vault's rows above it by a line (no margin: the window counts rows of one height) */
  .row.group { border-radius: 0; box-shadow: inset 0 1px 0 var(--border); }
  .row.group .name { color: var(--text-muted); font-weight: 600; font-size: calc(11.5px * var(--ui-scale, 1)); text-transform: uppercase; letter-spacing: .04em; }
  .ico.dir.server { color: var(--text-faint); opacity: 1; }
  .empty.why { font-style: normal; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 8px; }
  .row.ignored { opacity: .68; } /* dimmed, still legible (UX audit: icons at .5 fell below 2.5:1) */
  .row.ignored:hover { opacity: .85; }
</style>
