<script lang="ts">
  // The library page every library is drawn with: a source (the plugin API's LibrarySource) gives the items and what
  // can be done with one; this page searches, sorts, narrows by tab, group or tag, and shows the selected one. The
  // app's own pieces it is built with — icons, the dropdown, the rectangle that picks — are the app's sources, bundled.
  import { onMount, untrack } from "svelte";
  import { errText } from "../../../../../ui/src/lib/text";
  import { superOf } from "../../../../../ui/src/lib/keys";
  import { marquee } from "../../../../../ui/src/lib/marquee";
  import Select from "../../../../../ui/src/components/Select.svelte";
  import type { LibraryAction, LibraryDetail, LibraryForm, LibraryItem, LibrarySource, PluginApi } from "../../../../../ui/src/lib/plugin-api";
  import { continueRow, counted, groupTree, inGroup, GROUP_SEP, matches, place, seen, sortItems, type LibraryItemExt, type LibrarySourceExt, type TableColumnSpec } from "./library";
  import Icon from "./Icon.svelte";
  import LibraryCover from "./LibraryCover.svelte";

  let { kandinsky, source }: { kandinsky: PluginApi; source: LibrarySource } = $props();
  const extSource = $derived(source as LibrarySourceExt);
  /** Items in the Continue row at most. */
  const CONTINUE = 8;
  const toast = (title: string, body?: string, kind: "info" | "error" = "info", timeout?: number) => kandinsky.toast(title, body, kind, { timeout });
  const richTitle = (t: string) => kandinsky.richTitle(t);
  // what the source gave last, shown at once when the page comes back to it (a tab switch, a pane reopened) while it
  // loads again behind: an Audiobookshelf or Suwayomi asked from scratch left the page blank for seconds
  let items = $state<LibraryItem[]>(untrack(() => seen.get(source.id) ?? []));
  let error = $state("");
  let q = $state(untrack(() => place.get(source.id)?.q ?? ""));
  // what the side narrows to: a group (collections, shelves) or a tag
  type Scope = { kind: "all" } | { kind: "group"; name: string } | { kind: "tag"; name: string };
  // where the page was, kept per source for the page's life: coming back (Back after opening a paper, a tab switch)
  // finds the same item picked, the same tab, search and scroll, not the list's top with nothing picked
  const was = untrack(() => place.get(source.id));
  let scope = $state<Scope>(was?.scope ?? { kind: "all" });
  let tab = $state<string | null>(was?.tab ?? null);
  let tagsOpen = $state(Boolean(was?.tagsOpen));
  let selId = $state<string | null>(untrack(() => place.get(source.id)?.selId ?? null));
  // a page's source never changes: its defaults are read once
  let sortId = $state(untrack(() => place.get(source.id)?.sortId ?? source.sorts[0]?.id ?? ""));
  let sortDesc = $state<boolean | null>(untrack(() => place.get(source.id)?.sortDesc ?? null));
  let sortStatus = $state("");
  let layout = $state(untrack(() => place.get(source.id)?.layout ?? source.layouts[0]));
  let tools = $state<LibraryAction[]>(untrack(() => extSource.initialTools ?? []));
  const libraryActions = $derived(tools.filter((a) => a.more));
  let list: HTMLDivElement;

  const GENERIC_TABLE_COLS: TableColumnSpec[] = [
    { id: "title", label: "Title" },
    { id: "subtitle", label: "Subtitle" },
    { id: "year", label: "Year" },
    { id: "type", label: "Type" },
    { id: "added", label: "Added" },
  ];
  const tableCols = $derived<TableColumnSpec[]>(
    extSource.tableColumns?.length ? extSource.tableColumns : GENERIC_TABLE_COLS,
  );

  function colValue(rawItem: LibraryItem, col: TableColumnSpec): string {
    const i = rawItem as LibraryItemExt;
    const c = i.columns;
    const k = col.key ?? col.id;
    switch (k) {
      case "title": return i.title;
      case "creators": case "author": return c?.creators ?? i.sub ?? "";
      case "subtitle": return c?.subtitle ?? i.sub ?? "";
      case "year": return c?.year ?? "";
      case "venue": return c?.venue ?? "";
      case "publisher": return c?.publisher ?? "";
      case "citekey": return c?.citekey ?? i.id;
      case "kind": case "type": return c?.kind ?? c?.type ?? "";
      case "added": return c?.added ?? "";
      default: {
        const v = c?.[k];
        return typeof v === "string" ? v : "";
      }
    }
  }

  function hasPdfOf(i: LibraryItem): boolean {
    if (i.columns?.hasPdf !== undefined) return i.columns.hasPdf;
    if (i.flags?.some((f) => f.label === "no PDF")) return false;
    return Boolean(i.flags?.some((f) => f.label === "PDF"));
  }

  async function load() {
    try {
      // an item that did not change keeps its object, so its card and cover are not drawn again: a sync rewriting notes
      // one by one redrew the whole library each time
      const before = new Map(items.map((i) => [i.id, i]));
      // only what is yours: a server's things (`from`) are its app's, reached by its button in the header — a thing
      // joins the library when it becomes yours (its note). A source that is wholly a service's keeps its items.
      const loaded = await source.load();
      items = (source.from ? loaded : loaded.filter((i) => !i.from)).map((i) => { const o = before.get(i.id); return o && JSON.stringify(o) === JSON.stringify(i) ? o : i; });
      seen.set(source.id, items);
      error = "";
    }
    catch (e) { error = errText(e); }
  }

  const groups = $derived(counted(items, (i) => i.groups, source.groupOrder));
  // groups named as paths (a server's folders) are a tree: the top ones open at first
  const isTree = $derived(groups.some(([g]) => g.includes(GROUP_SEP)));
  let opened = $state<string[]>([]), closed = $state<string[]>([]);
  const openSet = $derived(new Set([...opened, ...groups.map(([g]) => g.split(GROUP_SEP)[0])].filter((p) => !closed.includes(p))));
  const treeRows = $derived(isTree ? groupTree(groups, openSet) : []);
  function toggle(path: string) {
    if (openSet.has(path)) { opened = opened.filter((p) => p !== path); closed = [...closed, path]; }
    else { closed = closed.filter((p) => p !== path); opened = [...opened, path]; }
  }
  const tags = $derived(counted(items, (i) => i.tags));
  const tabCounts = $derived.by(() => {
    const all = items; // read first: a source's tabs may be empty until its first load, and the count must follow
    const tabs = typeof source.tabs === "function" ? source.tabs() : (source.tabs ?? []);
    return tabs.map((t) => ({ ...t, n: all.filter((i) => i.tab === t.id).length })).filter((t) => t.n || t.always);
  });
  const isScope = (kind: Scope["kind"], name?: string) => scope.kind === kind && (kind === "all" || (scope as { name: string }).name === name);
  const inScope = (i: LibraryItem) =>
    (!tab || i.tab === tab) && (scope.kind === "all" || (scope.kind === "group" ? inGroup(i.groups, scope.name) : (i.tags ?? []).includes(scope.name)));
  const shown = $derived(items.filter((i) => inScope(i) && matches(i, q)));
  const baseSort = $derived(source.sorts.find((s) => s.id === sortId));
  const effectiveDesc = $derived(sortDesc ?? Boolean(baseSort?.desc));
  // the vault's own things first; a service's (Suwayomi's series, Jellyfin's films) after, each under "From <service>"
  const fromOf = (i: LibraryItem | undefined) => (i ? i.from ?? source.from ?? "" : "");
  const sorted = $derived.by(() => {
    const all = sortItems(shown, { id: sortId, desc: effectiveDesc });
    const services = [...new Set(all.map(fromOf).filter(Boolean))];
    return [...all.filter((i) => !fromOf(i)), ...services.flatMap((f) => all.filter((i) => fromOf(i) === f))];
  });
  const ownCount = $derived(items.filter((i) => !fromOf(i)).length);
  const homeOf = (from: string) => source.homes?.find((h) => h.from === from);
  const sel = $derived(sorted.find((i) => i.id === selId) ?? sorted[0] ?? null);

  function toggleTableSort(colId: string) {
    let nextDesc: boolean;
    if (sortId === colId) {
      nextDesc = !effectiveDesc;
    } else {
      sortId = colId;
      const def = source.sorts.find((s) => s.id === colId);
      nextDesc = def?.desc ?? (colId === "year" || colId === "added" || colId === "pdf");
    }
    sortDesc = nextDesc;
    const label = tableCols.find((c) => c.id === colId)?.label ?? colId;
    sortStatus = `Sorted by ${label}, ${nextDesc ? "descending" : "ascending"}`;
  }
  // what you were reading or listening to: the tab's unfinished items by when they were last used (not while searching
  // or narrowed to a group, where it would hide what was asked for)
  // what you were in the middle of is the vault's (a service's own Continue is its app's), unless all is a service's
  const continuing = $derived(q || scope.kind !== "all" ? [] : continueRow(items.filter((i) => (!tab || i.tab === tab) && (!ownCount || !fromOf(i))), CONTINUE));
  /** An item opened as a double click does (the source's `open`), else picked. */
  function openItem(i: LibraryItem) {
    if (source.open) source.open(i);
    else { selId = i.id; picked = [i.id]; }
  }
  // narrow (a phone, a thin pane): one column, the groups a row of chips, the item's card a sheet opened by a tap —
  // never the first item's card by itself, which kept a third of a phone's width
  let width = $state(1000);
  const narrow = $derived(width < 700);
  const sheet = $derived(narrow ? (selId !== null && sel?.id === selId ? sel : null) : sel);
  let detail = $state<LibraryDetail | null>(null);
  $effect(() => {
    const s = sel;
    if (!s) { detail = null; return; }
    const d = untrack(() => source.detail(s));
    if (!(d instanceof Promise)) { detail = d; return; }
    let live = true;
    void d.then((x) => { if (live) detail = x; }, (e) => { if (live) error = errText(e); });
    return () => { live = false; };
  });

  // an action's form (Edit) and an action that asks first (Delete…)
  let form = $state<{ def: LibraryForm; values: Record<string, string> } | null>(null);
  async function act(a: LibraryAction) {
    if ("edit" in a) { form = { def: a.edit, values: Object.fromEntries(a.edit.fields.map((f) => [f.key, f.value])) }; return; }
    if ("confirm" in a && !(await kandinsky.confirm(a.confirm.title, { hint: a.confirm.hint, ok: a.confirm.button, danger: true }))) return;
    await run(a.run);
  }
  async function run(f: () => unknown) {
    let res: unknown;
    try { res = await f(); } catch (e) { toast("It did not work", errText(e), "error"); }
    await load();
    if (typeof res === "string" && res) {
      selId = res;
      picked = [res];
    }
  }
  async function save() {
    if (!form) return;
    try { await form.def.save(form.values); form = null; await load(); }
    catch (e) { toast("Could not save", errText(e), "error"); }
  }
  const selected = $derived(sel?.id);
  $effect(() => { void selected; form = null; }); // another item: its own form, not this one's (a reload keeps it)

  let adding = $state(false);
  let addText = $state("");
  async function add() {
    if (!source.add || !addText.trim() || adding) return;
    adding = true;
    try {
      const id = await source.add.run(addText.trim());
      await load();
      if (id) selId = id;
      addText = "";
    } catch (e) { toast("Could not add it", errText(e), "error", 9000); }
    finally { adding = false; }
  }

  let dragging = $state(false);
  async function drop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    if (!source.drop) return;
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => source.drop!.accept.test(f.name));
    if (!files.length) { toast("Nothing here can take these files"); return; }
    const id = await source.drop.run(files, scope.kind === "group" ? scope.name : undefined);
    await load();
    if (id) { selId = id; picked = [id]; }
  }

  // items dragged onto a group at the side go there (source.regroup): the picked ones when the dragged card is one of them
  const MOVE_TYPE = "text/x-kandinsky-library";
  let dropOn = $state<string | null>(null);
  function dragItem(e: DragEvent, i: LibraryItem) {
    const ids = picked.length > 1 && pickedSet.has(i.id) ? picked : [i.id];
    e.dataTransfer?.setData(MOVE_TYPE, JSON.stringify(ids));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  }
  const groupDrop = (name: string) => ({
    ondragover: (e: DragEvent) => { if (source.regroup && e.dataTransfer?.types.includes(MOVE_TYPE)) { e.preventDefault(); dropOn = name; } },
    ondragleave: () => { if (dropOn === name) dropOn = null; },
    ondrop: async (e: DragEvent) => {
      const ids: string[] = JSON.parse(e.dataTransfer?.getData(MOVE_TYPE) || "[]");
      if (!source.regroup || !ids.length) return;
      e.preventDefault();
      e.stopPropagation(); // not the page's file drop
      dropOn = null;
      try { await source.regroup(items.filter((i) => ids.includes(i.id)), name); }
      catch (err) { toast("Not moved", errText(err), "error"); }
      await load();
    },
  });

  // several picked, as in a file manager: a drag draws a rectangle (lib/marquee.ts), Ctrl-click adds or takes one,
  // Shift-click a run from the last one clicked, Ctrl+A all shown, Esc none
  let picked = $state<string[]>([]);
  let anchor: string | null = null;
  const pickedSet = $derived(new Set(picked));
  const pickedItems = $derived(sorted.filter((i) => pickedSet.has(i.id)));
  const isPicked = (i: LibraryItem) => (picked.length > 1 ? pickedSet.has(i.id) : sheet?.id === i.id);
  function click(e: MouseEvent, i: LibraryItem) {
    // on a phone a tap on the cover opens it (the most common thing, one tap); on its words, the card
    if (narrow && source.open && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.target as HTMLElement).closest(".wrap")) { source.open(i); return; }
    if (e.ctrlKey || e.metaKey) {
      const base = picked.length ? picked : sel ? [sel.id] : [];
      picked = base.includes(i.id) ? base.filter((x) => x !== i.id) : [...base, i.id];
    } else if (e.shiftKey && anchor) {
      const a = sorted.findIndex((x) => x.id === anchor), b = sorted.indexOf(i);
      picked = a < 0 ? [i.id] : sorted.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id);
    } else picked = [i.id];
    if (!e.shiftKey) anchor = i.id;
    selId = i.id;
  }
  /** A right-click on an item: what its panel offers (open, its shelf, its actions), then what any file has. The item
   *  is picked first, as a click picks it; an item among several picked keeps them, its menu is theirs (`many`). */
  async function menu(e: MouseEvent, i: LibraryItem) {
    if (typeof kandinsky.shell.popMenu !== "function") return; // an app before API v34: its own file menu
    if (picked.length > 1 && pickedSet.has(i.id)) {
      kandinsky.shell.popMenu(e, manyActions.map((a) => ({ label: a.label, icon: a.icon, danger: a.danger, disabled: a.disabled, run: () => act(a) })));
      return;
    }
    picked = [i.id]; anchor = i.id; selId = i.id;
    const d = source.detail(i);
    // the menu opens while the event is dispatched; a source that answers later gets the file's rows only
    const now = d instanceof Promise ? null : d;
    const rows: ({ label: string; icon?: string; danger?: boolean; disabled?: boolean; detail?: string; run: () => unknown } | null)[] = [];
    // the source's Open leads unless the panel has a first action of its own (References' Read)
    if (source.open && !now?.actions.some((a) => a.primary)) rows.push({ label: "Open", icon: "book-open", run: () => source.open!(i) });
    if (now) {
      const row = (a: LibraryAction) => ({ label: "confirm" in a ? `${a.label.replace(/…$/, "")}…` : a.label, icon: a.icon, danger: a.danger, disabled: a.disabled, run: () => act(a) });
      // the panel's buttons, its shelf, then the seldom-used ones, a delete last
      rows.push(...now.actions.filter((a) => !a.more && !a.danger).map(row));
      if (now.choice) {
        rows.push(null);
        for (const o of now.choice.options) rows.push({ label: `${o.on ? "✓ " : ""}${o.label}`, detail: now.choice.label, disabled: o.on, run: () => run(o.run) });
      }
      rows.push(null, ...now.actions.filter((a) => a.more && !a.danger).map(row));
      rows.push(null, ...now.actions.filter((a) => a.danger).map(row));
    }
    kandinsky.shell.popMenu(e, rows.map((r) => r && { ...r, run: async () => { await r.run(); } }), { path: i.note, openLabel: source.open ? "Open its note" : "Open" });
  }
  let before: string[] = [];
  function dragPick(ids: string[], add: boolean) {
    if (!add) before = [];
    else if (!before.length) before = picked;
    picked = [...new Set([...before, ...ids])];
    if (ids.length) selId = ids.at(-1)!;
  }
  const manyActions = $derived.by((): LibraryAction[] => {
    const its = pickedItems;
    if (its.length < 2) return [];
    const open = source.open;
    return [...(open ? [{ label: `Open ${its.length}`, icon: "folder-open" as const, primary: true, run: () => { for (const i of its.slice(0, 20)) open(i); } }] : []), ...(source.many?.(its) ?? [])];
  });

  function move(d: number) {
    if (!sorted.length) return;
    const i = Math.max(0, Math.min(sorted.length - 1, (sel ? sorted.indexOf(sel) : -1) + d));
    selId = sorted[i].id;
    picked = [selId];
    anchor = selId;
    // a row that held the focus hands it on: the ring and the selection stay one row
    const had = !!list?.contains(document.activeElement);
    requestAnimationFrame(() => {
      const el = list?.querySelector<HTMLElement>(".row.sel, .card.sel, .trow.sel");
      el?.scrollIntoView({ block: "nearest" });
      if (had) (el?.querySelector<HTMLElement>(".row-focus") ?? el)?.focus();
    });
  }
  function onKey(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || target.closest("input, select, textarea")) return;
    const disclosure = target.closest<HTMLDetailsElement>(".disclosure[open]");
    if (disclosure) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        disclosure.open = false;
        disclosure.querySelector("summary")?.focus();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); picked = sorted.map((i) => i.id); return; }
    if (e.key === "Escape" && picked.length > 1) { e.preventDefault(); picked = sel ? [sel.id] : []; return; }
    if (e.key === "Escape" && narrow && selId) { e.preventDefault(); selId = null; return; }
    if (e.ctrlKey || superOf(e) || e.altKey) return;
    const k = e.key;
    if (k === "ArrowDown" || k === "j" || (layout === "covers" && k === "ArrowRight")) move(1);
    else if (k === "ArrowUp" || k === "k" || (layout === "covers" && k === "ArrowLeft")) move(-1);
    else if (k === "Enter" && sel && source.open && !target.closest("button:not(.row, .card, .row-focus), a, summary")) source.open(sel);
    else if (sel && source.keys?.[k]) source.keys[k](sel);
    else return;
    e.preventDefault();
  }

  /** The app's "Linked mentions" of `path`, as under a note. */
  function backlinks(host: HTMLElement, path: string) {
    const off = kandinsky.mountBlock(host, { type: "backlinks", path, open: true });
    return { destroy: off };
  }

  $effect(() => { place.set(source.id, { scope, tab, q, selId, sortId, sortDesc, tagsOpen, layout, scroll: untrack(() => place.get(source.id)?.scroll ?? 0) }); });
  const keepScroll = () => { const p = place.get(source.id); if (p && list) p.scroll = list.scrollTop; };

  onMount(() => {
    // the list's scroll back where it was once the items are drawn (the seen ones are, at once)
    const at = place.get(source.id)?.scroll ?? 0;
    if (at && list) requestAnimationFrame(() => { list.scrollTop = at; });
    list?.addEventListener("scroll", keepScroll, { passive: true });
    void load();
    void source.tools?.().then((t) => (tools = t), () => {});
    let t: ReturnType<typeof setTimeout> | undefined;
    // a burst of changes (a sync filing notes) reloads once it pauses
    const off = source.watch?.(() => { clearTimeout(t); t = setTimeout(load, 1200); });
    return () => { off?.(); clearTimeout(t); list?.removeEventListener("scroll", keepScroll); };
  });
</script>

{#snippet button(a: LibraryAction)}
  <button class="btn" class:primary={a.primary} class:danger={a.danger} disabled={a.disabled} title={a.title} onclick={() => void act(a)}>
    {#if a.icon}<Icon name={a.icon} size={14} />{/if} {a.label}
  </button>
{/snippet}

{#snippet overflow(label: string, actions: LibraryAction[], showLabel = false)}
  <details class="disclosure" onfocusout={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false;
  }}>
    <summary class="btn" aria-label={label} title={label}>
      <Icon name="more" size={15} />{#if showLabel}<span>{label}</span>{/if}
    </summary>
    <div class="action-list" role="group" aria-label={label}>
      {#each actions as a (a.label)}
        <button class="btn" class:danger={a.danger} disabled={a.disabled} title={a.title} onclick={(e) => {
          const disclosure = e.currentTarget.closest("details");
          if (disclosure) {
            disclosure.open = false;
            disclosure.querySelector("summary")?.focus();
          }
          void act(a);
        }}>
          {#if a.icon}<Icon name={a.icon} size={14} />{/if}<span>{a.label}</span>
        </button>
      {/each}
    </div>
  </details>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="library" class:dragging class:narrow bind:clientWidth={width} tabindex="0" onkeydown={onKey} role="application" aria-label={source.title} data-source={source.id}
  ondragover={(e) => { if (source.drop && e.dataTransfer?.types.includes("Files")) { e.preventDefault(); dragging = true; } }}
  ondragleave={(e) => { if (e.currentTarget === e.target) dragging = false; }} ondrop={drop}>
  {#if dragging && source.drop}<div class="drop-hint">{source.drop.hint}</div>{/if}
  <header>
    <div class="masthead">
      <div>
        <h1>{source.title}</h1>
        <span class="count">{shown.length === items.length ? items.length : `${shown.length} / ${items.length}`} {source.noun}</span>
      </div>
      <div class="source-actions">
        {#each source.homes ?? [] as h (h.from)}
          <button class="btn home" title="Open {h.from} in its own tab" onclick={() => void run(h.run)}>{h.label} <Icon name="external-link" size={12} /></button>
        {/each}
        {#each tools.filter((a) => !a.more) as a (a.label)}{@render button(a)}{/each}
        {#if libraryActions.length}{@render overflow("Library actions", libraryActions, true)}{/if}
      </div>
    </div>
    <div class="browse">
      <label class="search">
        <Icon name="search" size={15} />
        <input aria-label={source.search} placeholder={source.search} bind:value={q} spellcheck="false" />
      </label>
      {#if source.sorts.length > 1 || source.layouts.length > 1}
        <div class="view-controls">
          {#if source.sorts.length > 1}
            <Select value={sortId} label="Sort by" onchange={(v) => { sortId = v; sortDesc = null; }} options={source.sorts.map((s) => ({ value: s.id, label: `Sort: ${s.label}` }))} />
          {/if}
          {#if source.layouts.length > 1}
            <div class="seg" role="radiogroup" aria-label="Layout">
              {#each source.layouts as l (l)}<button role="radio" aria-checked={layout === l} class:on={layout === l} onclick={() => (layout = l)}>{l === "covers" ? "Covers" : l === "table" ? "Table" : "List"}</button>{/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>
    {#if source.add}
      <form class="add" onsubmit={(e) => { e.preventDefault(); void add(); }}>
        <input aria-label={source.add.placeholder} placeholder={source.add.placeholder} bind:value={addText} spellcheck="false" disabled={adding} />
        <button class="btn primary" disabled={!addText.trim() || adding}>{adding ? source.add.busy : "Add"}</button>
      </form>
    {/if}
  </header>
  {#if tabCounts.length > 1}
    <div class="types" role="toolbar" aria-label="Type">
      <button class="chip" class:on={!tab} aria-pressed={!tab} onclick={() => (tab = null)}>All <span class="c">{items.length}</span></button>
      {#each tabCounts as t (t.id)}<button class="chip" class:on={tab === t.id} aria-pressed={tab === t.id} onclick={() => (tab = tab === t.id ? null : t.id)}>{t.title} <span class="c">{t.n}</span></button>{/each}
    </div>
  {/if}
  {#if error}<p class="muted pad">{source.setup ? source.empty : error}{#if source.setup} <button class="btn primary" onclick={() => void run(async () => { await source.setup?.run(); await load(); })}>{source.setup.label}</button>{/if}</p>{/if}
  {#if continuing.length}
    <section class="continue" aria-label="Continue">
      <h2>Continue</h2>
      <div class="strip">
        {#each continuing as i (i.id)}
          <button class="go" onclick={() => openItem(i)} title={source.open ? `Open ${i.title}` : i.title}>
            <LibraryCover {kandinsky} cover={i.cover} title={i.title} />
            <span class="reading">
              <span class="t">{@html richTitle(i.title)}</span>
              {#if i.progress}<span class="bar" style:--p={i.progress} aria-label="{Math.round(i.progress * 100)} %"></span>{/if}
            </span>
          </button>
        {/each}
      </div>
    </section>
  {/if}
  <div class="body" class:bare={!groups.length && !tags.length}>
    {#if groups.length || tags.length}
      <nav class="side" aria-label={source.groupsTitle ?? "Groups"}>
        <button class="item" class:on={isScope("all")} onclick={() => (scope = { kind: "all" })}><Icon name={source.icon} size={14} /><span class="n">All {source.noun}</span><span class="c">{items.length}</span></button>
        {#if groups.length}
          <h4>{source.groupsTitle ?? "Groups"}</h4>
          {#if isTree}
            {#each treeRows as r (r.path)}
              <div class="tree-row" style:padding-left="{r.depth * 12}px">
                {#if r.kids}<button class="twisty" aria-label={openSet.has(r.path) ? `Close ${r.name}` : `Open ${r.name}`} aria-expanded={openSet.has(r.path)} onclick={() => toggle(r.path)}><Icon name={openSet.has(r.path) ? "chevron-down" : "chevron"} size={12} /></button>{:else}<span class="twisty"></span>{/if}
                <button class="item" class:on={isScope("group", r.path)} class:drop={dropOn === r.path} onclick={() => (scope = { kind: "group", name: r.path })} ondblclick={() => r.kids && toggle(r.path)} title={r.path} {...groupDrop(r.path)}><Icon name={openSet.has(r.path) && r.kids ? "folder-open" : "folder"} size={14} /><span class="n">{r.name}</span><span class="c">{r.count}</span></button>
              </div>
            {/each}
          {:else}
            {#each groups as [name, c] (name)}
              <button class="item" class:on={isScope("group", name)} class:drop={dropOn === name} onclick={() => (scope = { kind: "group", name })} title={name} {...groupDrop(name)}><Icon name="folder" size={14} /><span class="n">{name}</span><span class="c">{c}</span></button>
            {/each}
          {/if}
        {/if}
        {#if tags.length}
          <button class="h4" onclick={() => (tagsOpen = !tagsOpen)} aria-expanded={tagsOpen}><Icon name={tagsOpen ? "chevron-down" : "chevron"} size={12} />Tags <span class="c">{tags.length}</span></button>
          {#if tagsOpen || scope.kind === "tag"}
            {#each tags as [name, c] (name)}
              {#if tagsOpen || isScope("tag", name)}
                <button class="item tagitem" class:on={isScope("tag", name)} onclick={() => (scope = { kind: "tag", name })} title={name}><span class="hash">#</span><span class="n">{name}</span><span class="c">{c}</span></button>
              {/if}
            {/each}
          {/if}
        {/if}
      </nav>
    {/if}
    <div class="list" class:covers={layout === "covers"} class:table-mode={layout === "table"} class:empty-list={!items.length} bind:this={list} use:marquee={{ pick: dragPick }}>
      {#if layout === "table" && sorted.length}
        <div class="sr-only" role="status">{sortStatus}</div>
        <table class="zot-table">
          <caption class="sr-only">{source.title}</caption>
          <thead>
            <tr>
              {#each tableCols as col (col.id)}
                <th scope="col" class="col-{col.id}" aria-sort={sortId === col.id ? (effectiveDesc ? "descending" : "ascending") : undefined}>
                  <button type="button" class="th-btn" onclick={() => toggleTableSort(col.id)}>
                    <span>{col.label}</span><span class="sort-ind" aria-hidden="true">{sortId === col.id ? (effectiveDesc ? " ↓" : " ↑") : ""}</span>
                  </button>
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each sorted as i (i.id)}
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
              <tr class="trow" class:sel={isPicked(i)} data-pick={i.id} draggable={source.regroup ? "true" : undefined} ondragstart={(e) => dragItem(e, i)} onclick={(e) => click(e, i)} ondblclick={() => source.open?.(i)} oncontextmenu={(e) => void menu(e, i)}>
                {#each tableCols as col (col.id)}
                  {#if col.id === "title"}
                    <td class="c-title" title={i.title}>
                      <button type="button" class="row-focus" onclick={(e) => { e.stopPropagation(); click(e, i); }} ondblclick={(e) => { e.stopPropagation(); source.open?.(i); }}>
                        <span class="t">{@html richTitle(i.title)}</span>
                      </button>
                    </td>
                  {:else if col.id === "pdf"}
                    <td class="c-pdf">
                      {#if hasPdfOf(i)}
                        <span class="flag green">PDF</span>
                      {:else if i.flags?.some((f) => f.label === "no PDF")}
                        <span class="flag red">no PDF</span>
                      {:else}
                        <span class="muted">—</span>
                      {/if}
                    </td>
                  {:else}
                    {@const val = colValue(i, col)}
                    <td class="c-{col.id}" title={val || undefined}>{val}</td>
                  {/if}
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        {#each sorted as i, n (i.id)}
          {#if fromOf(i) && fromOf(i) !== fromOf(sorted[n - 1])}
            {@const home = homeOf(fromOf(i))}
            <div class="from-head" role="heading" aria-level="3">
              <Icon name="server" size={14} /><span class="fh">From {fromOf(i)}</span>
              <span class="fc">{sorted.filter((x) => fromOf(x) === fromOf(i)).length}</span>
              {#if home}<button class="btn from-home" onclick={() => void run(home.run)}>{home.label} <Icon name="external-link" size={12} /></button>{/if}
            </div>
          {/if}
          {#if layout === "covers"}
            <button class="card" class:sel={isPicked(i)} data-pick={i.id} draggable={source.regroup ? "true" : undefined} ondragstart={(e) => dragItem(e, i)} onclick={(e) => click(e, i)} ondblclick={() => source.open?.(i)} oncontextmenu={(e) => void menu(e, i)} title={i.sub}>
              <LibraryCover {kandinsky} cover={i.cover} title={i.title} />
              {#if i.progress}<span class="bar" style:--p={i.progress} aria-label="{Math.round(i.progress * 100)} %"></span>{/if}
              <span class="t">{@html richTitle(i.title)}</span>
              {#if i.sub}<span class="m">{i.sub}</span>{/if}
            </button>
          {:else}
            <button class="row" class:sel={isPicked(i)} data-pick={i.id} draggable={source.regroup ? "true" : undefined} ondragstart={(e) => dragItem(e, i)} onclick={(e) => click(e, i)} ondblclick={() => source.open?.(i)} oncontextmenu={(e) => void menu(e, i)}>
              <span class="t">{@html richTitle(i.title)}</span>
              {#if i.sub}<span class="m">{i.sub}</span>{/if}
              {#if i.flags?.length}<span class="flags">{#each i.flags as f (f.label)}<span class="flag" class:red={f.tone === "red"}>{f.label}</span>{/each}</span>{/if}
              {#if i.progress}<span class="bar" style:--p={i.progress} aria-label="{Math.round(i.progress * 100)} %"></span>{/if}
            </button>
          {/if}
        {:else}
          <div class="empty-state pad none">
            <p class="muted">{items.length ? "Nothing matches." : source.homes?.length ? `Nothing of yours yet. What is on ${source.homes.map((h) => h.from).join(" or ")} is in its own tab (the button above); a thing comes here once you read it or write about it.` : source.empty}</p>
            {#if !items.length && (source.setup || extSource.emptyActions?.length)}
              <div class="empty-actions">
                {#if source.setup}<button class="btn primary" onclick={() => void run(async () => { await source.setup?.run(); await load(); })}>{source.setup.label}</button>{/if}
                {#each extSource.emptyActions ?? [] as a (a.label)}{@render button(a)}{/each}
              </div>
            {/if}
          </div>
        {/each}
      {/if}
    </div>
    {#if pickedItems.length > 1}
      <aside class="detail many" aria-label="Picked">
        <div class="kind">{pickedItems.length} {source.noun} picked</div>
        <ul class="picked">{#each pickedItems.slice(0, 12) as i (i.id)}<li>{@html richTitle(i.title)}</li>{/each}{#if pickedItems.length > 12}<li class="muted">and {pickedItems.length - 12} more</li>{/if}</ul>
        <div class="actions">{#each manyActions as a (a.label)}{@render button(a)}{/each}<button class="btn" onclick={() => (picked = sel ? [sel.id] : [])}>Clear</button></div>
      </aside>
    {:else if sheet && detail}
      {#if narrow}<button class="scrim" aria-label="Close" onclick={() => (selId = null)}></button>{/if}
      <aside class="detail">
        {#if narrow}<button class="close icon-btn" aria-label="Close" title="Close" onclick={() => (selId = null)}><Icon name="close" size={16} /></button>{/if}
        {#if form}
          <form class="edit" onsubmit={(e) => { e.preventDefault(); void save(); }} onkeydown={(e) => { if (e.key === "Escape") { e.stopPropagation(); form = null; } }}>
            {#each form.def.fields as f (f.key)}
              <label class:half={f.half}>{f.label}{#if f.hint} <span class="hint">{f.hint}</span>{/if}
                {#if f.rows}<textarea rows={f.rows} bind:value={form.values[f.key]}></textarea>{:else}<input bind:value={form.values[f.key]} />{/if}
              </label>
            {/each}
            <div class="actions"><button class="btn primary">Save</button><button type="button" class="btn" onclick={() => (form = null)}>Cancel</button></div>
          </form>
        {/if}
        {#if detail.kind}<div class="kind">{detail.kind}</div>{/if}
        <h2>{@html richTitle(detail.title)}</h2>
        {#each detail.lines ?? [] as l, n (n)}<p class={l.muted ? "venue" : "authors"}>{l.text}</p>{/each}
        <div class="actions">
          {#each detail.actions.filter((a) => !a.more) as a (a.label)}{@render button(a)}{/each}
          {#if detail.actions.some((a) => a.more)}
            {@render overflow("More", detail.actions.filter((a) => a.more))}
          {/if}
        </div>
        <!-- under the buttons: its picture (a paper's first page, a book's cover) beside its fields, whatever the layout -->
        {#if sel.cover || detail.fields?.length}
          <div class="facts" class:pic={!!sel.cover}>
            {#if sel.cover}<div class="facts-pic">{#key sel.id}<LibraryCover {kandinsky} cover={sel.cover} title={sel.title} big />{/key}</div>{/if}
            {#if detail.fields?.length}<dl>{#each detail.fields as [k, v] (k)}<dt>{k}</dt><dd>{v}</dd>{/each}</dl>{/if}
          </div>
        {/if}
        {#if detail.choice}
          <div class="choice" role="radiogroup" aria-label={detail.choice.label}>
            <span>{detail.choice.label}</span>
            {#each detail.choice.options as o (o.label)}<button class="chip" role="radio" aria-checked={o.on} class:on={o.on} onclick={() => void run(o.run)}>{o.label}</button>{/each}
          </div>
        {/if}
        {#if detail.links?.length}
          <div class="links">{#each detail.links as l (l.url)}<a href={l.url} target="_blank" rel="noreferrer"><Icon name="link" size={13} /> {l.label}</a>{/each}</div>
        {/if}
        {#if sel.groups?.length || sel.tags?.length}
          <div class="tags">
            {#each sel.groups ?? [] as name (name)}<button class="tag coll" onclick={() => (scope = { kind: "group", name })}><Icon name="folder" size={12} />{name}</button>{/each}
            {#each sel.tags ?? [] as name (name)}<button class="tag" onclick={() => (scope = { kind: "tag", name })}>#{name}</button>{/each}
          </div>
        {/if}
        {#if detail.body}<h3>{detail.body.title}</h3><p class="abstract">{detail.body.text}</p>{/if}
        <!-- what the person wrote about it: the first lines of its note, the way to the rest -->
        {#if detail.notes}<h3>Your notes</h3><p class="abstract own">{detail.notes.text}</p><button class="kandinsky-btn more-notes" onclick={() => detail?.notes?.open()}>Open the notes</button>{/if}
        <!-- the links to it, as under a note (the app's backlinks block) -->
        {#if sel.note}<div class="links-bar">{#key sel.note}<div use:backlinks={sel.note}></div>{/key}</div>{/if}
      </aside>
    {:else if !narrow && items.length}
      <!-- the detail's column says what goes there, rather than standing blank -->
      <aside class="detail none" aria-label="Details"><p>Pick one of the {source.noun} to see it here.<span class="keys-only"><br />↑ ↓ move, Enter opens.</span></p></aside>
    {/if}
  </div>
</div>

<style>
  .library {
    --library-green: var(--journal-green, var(--accent));
    --library-ink: var(--journal-ink, var(--heading, var(--text)));
    --library-wash: var(--journal-wash, var(--accent-soft, var(--bg-hover)));
    --library-serif: var(--journal-serif, Georgia, serif);
    --library-gutter: clamp(14px, 3.5%, 44px);
    height: 100%; display: flex; flex-direction: column; background: var(--bg); outline: none; position: relative; min-width: 0;
  }
  .library.dragging { box-shadow: inset 0 0 0 2px var(--library-green); }
  .drop-hint { position: absolute; inset: 0; z-index: 5; display: grid; place-items: center; pointer-events: none;
    background: color-mix(in srgb, var(--bg) 70%, transparent); color: var(--library-green); font-size: calc(16px * var(--ui-scale, 1)); font-weight: 600; }
  header { display: grid; gap: 14px; padding: 20px var(--library-gutter) 16px; }
  .masthead, .browse, .view-controls, .source-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .masthead { align-items: flex-start; justify-content: space-between; gap: 8px 18px; }
  .masthead > div:first-child { min-width: 0; }
  .source-actions { justify-content: flex-end; align-self: center; }
  h1 { margin: 0; font: 500 calc(39px * var(--ui-scale, 1))/1.12 var(--library-serif); letter-spacing: -.035em; color: var(--library-ink); overflow-wrap: anywhere; }
  .count { display: block; margin-top: 3px; font-size: calc(12px * var(--ui-scale, 1)); color: var(--text-muted); }
  input { font: inherit; font-size: calc(13px * var(--ui-scale, 1)); color: var(--text); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); padding: 6px 9px; }
  input:focus { outline: none; border-color: var(--library-green); }
  .search { flex: 1 1 180px; display: flex; align-items: center; gap: 8px; min-width: 0; padding-inline: 10px 4px; background: var(--bg); border: 1px solid var(--border-strong); border-radius: var(--radius-lg, 8px); color: var(--text-muted); }
  .search:focus-within { border-color: var(--library-green); }
  .search input { flex: 1; min-width: 0; border: 0; background: transparent; padding-left: 0; }
  .view-controls { justify-content: flex-end; }
  .view-controls :global(.select) { min-width: 0; }
  .view-controls :global(.trigger) { background: transparent; border-color: transparent; }
  .add { display: flex; max-width: 440px; gap: 6px; }
  .add input { flex: 1; min-width: 0; }
  .seg { display: inline-flex; gap: 1px; border-radius: var(--radius-lg, 8px); padding: 2px; background: var(--bg-alt); }
  .seg button { padding: 4px 9px; border-radius: var(--radius-sm, 4px); color: var(--text-muted); }
  .seg button:hover { color: var(--text); }
  .seg button.on { background: var(--library-wash); color: var(--library-green); font-weight: 600; }
  .btn { display: inline-flex; gap: 6px; align-items: center; flex-shrink: 0; border: 1px solid transparent; }
  .btn:hover:enabled { background: var(--bg-hover); }
  .btn.primary { color: var(--bg); background: var(--library-green); }
  .btn.primary:hover:enabled { background: var(--library-green); filter: brightness(.92); }
  .btn:disabled { opacity: .45; cursor: default; }
  .btn.danger { color: var(--red); }
  .disclosure { position: relative; }
  .disclosure summary { list-style: none; cursor: pointer; }
  .disclosure summary::-webkit-details-marker { display: none; }
  .disclosure summary:hover, .disclosure[open] summary { background: var(--library-wash); color: var(--library-green); }
  .action-list { position: absolute; z-index: 4; inset: calc(100% + 3px) 0 auto auto; width: max-content; max-width: min(250px, 80vw); max-height: min(320px, 48vh);
    overflow: auto; display: grid; gap: 2px; padding: 5px; background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-lg, 8px); box-shadow: var(--shadow-pop); }
  .disclosure:not([open]) .action-list { display: none; }
  .action-list button { width: 100%; height: auto; min-height: calc(30px * var(--ui-scale, 1)); white-space: normal; text-align: left; padding: 5px 8px; }
  .detail .actions { position: relative; }
  .detail .disclosure { position: static; }
  .detail .action-list { inset-inline: 0 auto; max-width: min(235px, 100%); }
  :global(html.phone) .disclosure summary, :global(html.phone) .action-list button { min-height: 40px; }
  .types { display: flex; gap: 6px; flex-wrap: wrap; padding: 0 var(--library-gutter) 12px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; min-height: calc(28px * var(--ui-scale, 1)); padding: 3px 10px; border-radius: 999px; border: 1px solid transparent; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
  .chip:hover { background: var(--bg-hover); color: var(--text); }
  .chip.on { background: var(--library-wash); color: var(--library-green); }
  .chip .c { font-variant-numeric: tabular-nums; }
  .chip.on .c { color: inherit; }
  .edit { display: grid; grid-template-columns: 1fr 2fr; gap: 8px; margin: 0 0 14px; padding: 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-alt); }
  .edit label { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 3px; color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1)); }
  .edit label.half { grid-column: auto; }
  .edit .actions { grid-column: 1 / -1; }
  .edit textarea { font: inherit; font-size: calc(13px * var(--ui-scale, 1)); color: var(--text); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); padding: 5px 9px; resize: vertical; }
  .hint { color: var(--text-faint); font-weight: 400; }
  .body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(132px, 18%) minmax(0, 1fr) clamp(238px, 34%, 400px); border-top: 1px solid var(--border); }
  .body.bare { grid-template-columns: minmax(0, 1fr) clamp(238px, 36%, 420px); }
  .list.empty-list { grid-column: span 2; } /* nothing to list: its words get the detail's column too */
  .detail.none { display: grid; place-content: center; text-align: center; color: var(--text-faint); }
  .side { overflow: auto; padding: 14px 10px 18px; background: color-mix(in srgb, var(--library-wash) 48%, var(--bg)); display: flex; flex-direction: column; gap: 1px; }
  .side h4, .side .h4 { display: flex; align-items: center; gap: 4px; margin: 12px 8px 4px; padding: 0; font-size: calc(10.5px * var(--ui-scale, 1)); font-weight: 600; text-transform: uppercase; letter-spacing: .07em; color: var(--text-muted); text-align: left; }
  .side .h4:hover { color: var(--text); }
  .item { display: flex; align-items: center; gap: 7px; width: 100%; padding: 8px; border-radius: var(--radius-lg, 8px); color: var(--text); text-align: left; font-size: calc(12.5px * var(--ui-scale, 1)); }
  .item:hover { background: var(--bg-hover); }
  .item.on { background: var(--library-wash); color: var(--library-green); }
  .item.drop { outline: 2px dashed var(--library-green); outline-offset: -2px; background: var(--library-wash); }
  .item .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .c { color: var(--text-faint); font-size: .85em; font-variant-numeric: tabular-nums; }
  .hash { color: var(--text-faint); width: 14px; text-align: center; }
  .tagitem { color: var(--text-muted); }
  .tag.coll { display: inline-flex; gap: 4px; align-items: center; color: var(--text); }
  .list { overflow: hidden auto; /* the grid wraps: a horizontal offset only ever hid the first column */ padding: 6px clamp(8px, 2%, 22px); position: relative; min-width: 0; user-select: none; -webkit-user-select: none; }
  .list :global(.marquee) { position: absolute; z-index: 2; pointer-events: none; border: 1px solid var(--library-green); background: color-mix(in srgb, var(--library-green) 12%, transparent); border-radius: 2px; }
  .tree-row { display: flex; align-items: center; min-width: 0; }
  .tree-row .item { flex: 1; min-width: 0; }
  .twisty { flex: none; width: 16px; height: 22px; display: grid; place-items: center; color: var(--text-faint); padding: 0; }
  .twisty:hover { color: var(--text); }
  .picked { margin: 8px 0 12px; padding-left: 18px; font-size: .9em; color: var(--text-muted); }
  .picked li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .list.covers { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(126px, 100%), 1fr)); gap: 16px 14px; align-content: start; padding: 14px; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
  .list.table-mode { padding: 0; overflow: auto; }
  .zot-table { width: 100%; min-width: 570px; border-collapse: collapse; table-layout: fixed; font-size: calc(12.5px * var(--ui-scale, 1)); }
  .zot-table thead th { position: sticky; top: 0; z-index: 1; background: var(--bg); border-bottom: 1px solid var(--border-strong); padding: 0; text-align: left; font-weight: 600; color: var(--text-muted); }
  .th-btn { width: 100%; display: flex; align-items: center; gap: 4px; padding: 7px 8px; text-align: left; font: inherit; font-size: calc(11.5px * var(--ui-scale, 1)); color: inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .th-btn:hover { background: var(--bg-hover); color: var(--text); }
  .sort-ind { color: var(--library-green); flex: none; }
  .col-title { width: 28%; }
  .col-author { width: 17%; }
  .col-subtitle { width: 24%; }
  .col-year { width: 56px; }
  .col-venue { width: 16%; }
  .col-publisher { width: 14%; }
  .col-citekey { width: 12%; font-family: var(--font-mono); }
  .col-kind, .col-type { width: 10%; }
  .col-added { width: 88px; }
  .col-pdf { width: 54px; }
  .trow { cursor: pointer; }
  .trow td { padding: 6px 8px; border-bottom: 1px solid var(--border); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-muted); vertical-align: middle; }
  .trow:hover td { background: var(--bg-hover); }
  .trow.sel td { background: var(--library-wash); }
  .trow.sel td:first-child { box-shadow: inset 2px 0 0 var(--library-green); }
  .row-focus { display: block; width: 100%; text-align: left; padding: 0; font: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row-focus .t { display: block; }
  .c-year, .c-added { font-variant-numeric: tabular-nums; }
  .c-citekey { font-family: var(--font-mono); font-size: calc(11.5px * var(--ui-scale, 1)); }
  .c-pdf { text-align: center; }
  /* a service's things, apart from the vault's: a band across the list with the way into the service's own app */
  .from-head { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; margin: 14px 0 2px; padding: 8px 10px; border-radius: var(--radius-sm);
    background: var(--bg-alt); border: 1px solid var(--border); color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1)); }
  .from-head:first-child { margin-top: 0; }
  .from-head .fh { font-weight: 600; letter-spacing: .02em; color: var(--heading); }
  .from-head .fc { color: var(--text-faint); font-variant-numeric: tabular-nums; }
  .home { display: inline-flex; align-items: center; gap: 6px; }
  .from-home { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; }
  .row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; width: 100%; text-align: left; padding: 11px 9px; border-radius: 0; border-bottom: 1px solid var(--border); }
  .row:hover { background: var(--bg-hover); }
  .row.sel { background: var(--library-wash); box-shadow: inset 2px 0 0 var(--library-green); }
  .card { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 4px; border-radius: var(--radius-sm); min-width: 0; }
  /* a library of thousands: items out of view are not laid out or painted (still in the page, for the marquee and keys) */
  .row { content-visibility: auto; contain-intrinsic-size: auto 52px; }
  /* never a card: its height (a cover's 2:3 at the column's width, then two lines) is not one number, and WebKit kept
     the guessed one for cards laid out again after the pane came back (titles drawn over the covers); covers already
     load only near the view (LibraryCover) */
  .card:hover { background: var(--bg-hover); }
  .card.sel { background: var(--library-wash); box-shadow: inset 0 -3px 0 var(--library-green); }
  .card .t { font: 500 calc(16px * var(--ui-scale, 1))/1.25 var(--library-serif); letter-spacing: -.02em; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .card .m { font-size: .8em; }
  .t { grid-column: 1; color: var(--library-ink); font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .m { grid-column: 1; color: var(--text-muted); font-size: .9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* how far along: a thin bar, the done part in the accent */
  .bar { display: block; height: 3px; border-radius: 2px; background: linear-gradient(to right, var(--library-green) calc(var(--p) * 100%), var(--border) 0); }
  .row .bar { grid-column: 1 / -1; margin-top: 3px; }
  .continue { flex: none; padding: 0 var(--library-gutter) 12px; }
  .continue h2 { margin: 0 0 7px; font-size: calc(20px * var(--ui-scale, 1)); }
  .strip { display: flex; gap: 10px; overflow-x: auto; scrollbar-width: thin; padding: 2px 2px 4px; }
  .go { flex: 0 0 160px; max-width: 73%; display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: center; gap: 9px;
    padding: 6px 8px 6px 6px; border-radius: var(--radius-lg, 8px); background: var(--library-wash); text-align: left; }
  .go:hover { background: var(--bg-hover); }
  .reading { min-width: 0; display: grid; gap: 5px; }
  .go .t { font: 500 calc(15px * var(--ui-scale, 1))/1.2 var(--library-serif); white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
  .go :global(.tile) { font-size: 1em; }
  .flags { grid-column: 2; grid-row: 1 / span 2; display: flex; gap: 4px; align-items: center; }
  .flag { font-size: calc(11px * var(--ui-scale, 1)); padding: 1px 6px; border-radius: 999px; background: var(--bg-hover); color: var(--text-muted); }
  .flag.red { color: var(--red); background: color-mix(in srgb, var(--red) 14%, transparent); }
  .flag.green { color: var(--green); background: color-mix(in srgb, var(--green) 14%, transparent); }
  .empty-state { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
  .empty-state p { margin: 0; }
  .empty-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  /* a column; the linked mentions follow the item (at the bottom of a short card they stood apart, the column blank) */
  .detail { overflow: auto; min-width: 0; padding: 22px clamp(14px, 2.4%, 27px) 40px; border-left: 1px solid var(--border); background: color-mix(in srgb, var(--library-wash) 26%, var(--bg)); display: flex; flex-direction: column; container-type: inline-size; }
  .detail > :global(*) { flex-shrink: 0; }
  .facts { display: grid; gap: 14px; margin: 8px 0 4px; }
  /* the picture a fixed, modest width: the fields get the rest (beside a 42 % picture they broke letter by letter) */
  .facts.pic { grid-template-columns: 120px minmax(0, 1fr); align-items: start; }
  .facts-pic :global(.cover.big) { width: 120px; }
  .facts-pic :global(.cover.big) { max-height: 240px; margin: 0; }
  .facts dl { margin: 0; }
  .narrow .facts.pic { grid-template-columns: 96px minmax(0, 1fr); }
  /* a narrow panel (the usual ~300 px column): the picture on its own line, the fields the panel's whole width —
     beside it the values broke inside words */
  @container (max-width: 460px) {
    .facts.pic { grid-template-columns: minmax(0, 1fr); }
    .facts-pic :global(.cover.big) { width: auto; max-width: 140px; max-height: 190px; }
  }
  /* the mentions follow the item, open (an item's panel is where they matter), never pinned under an empty column */
  .links-bar { margin: 22px 0 0; padding-top: 4px; display: flex; flex-direction: column; }
  .abstract.own { white-space: pre-line; }
  .more-notes { align-self: flex-start; margin-top: 4px; }
  .kind { text-transform: uppercase; letter-spacing: .08em; font-size: calc(11px * var(--ui-scale, 1)); font-weight: 600; color: var(--library-green); }
  h2 { margin: 6px 0 8px; font: 500 calc(26px * var(--ui-scale, 1))/1.13 var(--library-serif); letter-spacing: -.026em; color: var(--library-ink); overflow-wrap: anywhere; }
  .authors { margin: 0; color: var(--text); }
  .venue { margin: 2px 0 0; color: var(--text-muted); font-style: italic; }
  dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 12px; font-size: .9em; margin: 10px 0; }
  dt { color: var(--text-faint); }
  dd { margin: 0; overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 8px; }
  .choice { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 10px; }
  .choice span { color: var(--text-faint); font-size: .85em; margin-right: 2px; }
  .links { display: flex; flex-wrap: wrap; gap: 14px; margin: 6px 0; }
  .links a { display: inline-flex; gap: 5px; align-items: center; color: var(--link, var(--library-green)); text-decoration: none; font-size: .92em; }
  .links a:hover { text-decoration: underline; }
  .tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
  .tag { font-size: calc(11.5px * var(--ui-scale, 1)); padding: 2px 9px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-muted); }
  .tag:hover { color: var(--text); border-color: var(--library-green); }
  h3 { margin: 18px 0 6px; font-size: calc(11px * var(--ui-scale, 1)); text-transform: uppercase; letter-spacing: .07em; color: var(--text-muted); }
  .abstract { margin: 0; line-height: 1.6; color: var(--text); }
  .pad { padding: 12px 16px; }
  /* the covers are a grid: the "nothing here" line spans all its columns (on a phone it sat in one, a word a line) */
  .list .none { grid-column: 1 / -1; } /* only the list's: the detail's empty column must stay in its own column */

  /* narrow: one column; groups as a row of chips; the card as a sheet over the list */
  .narrow header { padding: 14px var(--library-gutter) 10px; gap: 9px; }
  .narrow h1 { font-size: calc(30px * var(--ui-scale, 1)); }
  .narrow .view-controls { justify-content: flex-start; }
  .narrow .search input { font-size: max(16px, calc(13px * var(--ui-scale, 1))); }
  .narrow .types { padding: 0 var(--library-gutter) 8px; flex-wrap: nowrap; overflow-x: auto; }
  .narrow .body, .narrow .body.bare { display: flex; flex-direction: column; }
  .narrow .side { flex: none; flex-direction: row; align-items: center; gap: 6px; overflow-x: auto; overflow-y: hidden; border-right: 0; border-bottom: 1px solid var(--border); padding: 6px 12px; }
  .narrow .side h4, .narrow .side .h4 { margin: 0 2px 0 6px; flex: none; }
  .narrow .side .item { width: auto; flex: none; max-width: 70vw; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--border); }
  .narrow .side .item.on { box-shadow: none; border-color: var(--library-green); }
  .narrow .list { flex: 1; border-right: 0; }
  .narrow .zot-table { min-width: 640px; }
  .narrow .list.covers { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 12px 10px; padding: 10px 12px; }
  .scrim { position: absolute; inset: 0; z-index: 6; background: var(--scrim); border: 0; padding: 0; cursor: default; }
  .narrow .detail { position: absolute; left: 0; right: 0; bottom: 0; z-index: 7; max-height: 80%; padding: 18px 16px calc(24px + env(safe-area-inset-bottom, 0px));
    background: var(--bg-elev); border-top: 1px solid var(--border-strong); border-radius: 14px 14px 0 0; box-shadow: var(--shadow-pop); }
  .narrow .detail :global(.cover.big) { max-height: 180px; }
  /* stays at the sheet's top right while its card scrolls */
  .close { position: sticky; top: 0; align-self: flex-end; z-index: 1; margin: -8px -6px 0 8px; width: 36px; height: 36px; display: grid; place-items: center; border-radius: 50%; background: var(--bg-hover); }
</style>
