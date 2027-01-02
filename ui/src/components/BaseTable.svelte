<script lang="ts">
  // An Obsidian Base (`.base`), as Obsidian's Bases draws it: a toolbar (views, Sort, Filter, Properties, New) over the
  // view — a table edited in place, cards, a list, a board, a calendar, or a timeline. Used by the Base pane, by notes
  // that embed `![[x.base]]` and by page blocks; every change goes through the core: view edits to the `.base`
  // (bases/edit.rs), cell edits to the note's frontmatter (/api/property).
  import { onMount } from "svelte";
  import Toolbar from "./bases/Toolbar.svelte";
  import BaseGrid from "./bases/BaseGrid.svelte";
  import BaseCards from "./bases/BaseCards.svelte";
  import BaseList from "./bases/BaseList.svelte";
  import BaseBoard from "./bases/BaseBoard.svelte";
  import BaseCalendar from "./bases/BaseCalendar.svelte";
  import BaseTimeline from "./bases/BaseTimeline.svelte";
  import BaseTools from "./bases/BaseTools.svelte";
  import MaterialBrowser from "./bases/MaterialBrowser.svelte";
  import { readMaterial, writeMaterial } from "../lib/materials";
  import type { MenuItem } from "../lib/menu";
  import type { JsonValue } from "../lib/gen/serde_json/JsonValue";
  import NewRowDialog from "./bases/NewRowDialog.svelte";
  import { errText } from "../lib/text";
  import { shownName, shownPath } from "../lib/paths";
  import { api } from "../lib/api";
  import { reloadOnChange } from "../lib/reload-on-change";
  import { openPath } from "../lib/dock";
  import { toast } from "../lib/state.svelte";
  import { propertySpec, watchPropertySpec } from "../lib/property-spec.svelte";
  import { allProps, fieldType, kindOf, propLabel } from "../lib/base-props";
  import { reconcileBase } from "../lib/base-refresh";
  import { editGridStyle, gridStyle, type GridStyleEdit } from "../lib/base-grid-style";
  import type { BaseResult } from "../lib/types";
  import type { Filter } from "../lib/gen/Filter";
  import type { ViewEdit } from "../lib/gen/ViewEdit";

  let { path, thisPath, view: initialView, embedded = false, inspecting = $bindable(false) }: {
    path: string;
    /** The note embedding the base (Obsidian's `this.file`). */
    thisPath?: string;
    /** `![[x.base#View]]` picks a view by name. */
    view?: string;
    embedded?: boolean;
    inspecting?: boolean;
  } = $props();

  let res = $state.raw<BaseResult | null>(null);
  let source = $state("");
  let error = $state("");
  // svelte-ignore state_referenced_locally -- the initial view only seeds the choice
  let viewName = $state(initialView ?? "");
  let pendingView: string | undefined;
  let viewChoice = 0;
  let host: HTMLElement;
  let width = $state(0);
  let tools = $state<BaseTools>();
  const extraActions: MenuItem[] = [
    { label: "Inspect files", icon: "columns", run: () => (inspecting = true) },
    { label: "Data tools…", icon: "sliders", run: () => tools?.show() },
  ];

  // loads overlap (an edit's reload and the file watcher's): only the latest one's answer is kept, or an older
  // answer arriving last would put back columns just changed
  let loadSeq = 0;
  async function load() {
    const seq = ++loadSeq;
    const active = pendingView ?? viewName;
    try {
      const [r, file] = await Promise.all([api.base(path, thisPath, active), api.file(path).catch(() => undefined)]);
      if (seq !== loadSeq) return;
      // Commit the selection with its rows. A slow reply must not briefly show an empty grid.
      viewName = active;
      pendingView = undefined;
      res = reconcileBase(res, r);
      source = file?.text ?? ""; error = r.error ?? "";
    }
    catch (e) {
      if (seq !== loadSeq) return;
      if (pendingView !== undefined && res) toast("Could not switch views", errText(e), "error");
      else error = errText(e);
      pendingView = undefined;
    }
  }

  function pickView(name: string) {
    viewChoice++;
    if (!error && name === (pendingView ?? view?.name)) return;
    pendingView = name;
    void load();
  }

  /** An embed that names its view (`![[x.base#View]]`, a page's `{view: base, table: …}`) shows that view alone. */
  const pinned = $derived(embedded && !!initialView);
  const view = $derived(res?.views.find((v) => v.name === viewName) ?? res?.views[0] ?? null);
  const gridDisplay = $derived(gridStyle(source, view?.name ?? ""));
  /** An embed too narrow for a table of its columns draws rows instead. */
  const narrow = $derived(embedded && width > 0 && width < 140 * (view?.columns.length ?? 1));
  const fields = $derived(view && res ? allProps(view, res).map((id) => ({ id, label: propLabel(id, view) })) : []);
  const typeOf = (id: string) => fieldType(id, res, propertySpec.spec);
  const kindFor = (id: string) => {
    const kind = kindOf(id, res, propertySpec.spec);
    if (res?.file_source && /^(note\.)?source$/.test(id) && kind === "text" && !propertySpec.spec?.properties.source) return "link";
    return kind;
  };

  const fail = (what: string) => (e: unknown) => toast(what, errText(e), "error");
  let filterDrafts = $state.raw(new Map<string | null, Filter | null>());
  let filterWrites = Promise.resolve();
  // Keep rapid edits to one file in input order. A failed operation must not
  // block the next one. Reload after the final queued edit, including on failure.
  const pendingWrites = new Map<string, Promise<void>>();
  async function writeInOrder(file: string, send: () => Promise<void>) {
    const writing = (pendingWrites.get(file) ?? Promise.resolve()).then(send);
    const settled = writing.catch(() => {});
    pendingWrites.set(file, settled);
    try { await writing; }
    finally {
      if (pendingWrites.get(file) === settled) {
        pendingWrites.delete(file);
        await load();
      }
    }
  }
  const filtersFor = (name: string | null, saved: Filter | null) => filterDrafts.has(name) ? filterDrafts.get(name) ?? null : saved;
  async function editView(edit: ViewEdit, then?: () => void) {
    if (!view) return;
    const choice = viewChoice;
    const change = { path, view: view.name, edit };
    try {
      if (edit.op === "base_filters" || edit.op === "filters") {
        // Each filter edit replaces its scope. Save in order and refresh after the last edit queued.
        const scope = edit.op === "base_filters" ? null : change.view;
        filterDrafts = new Map(filterDrafts).set(scope, edit.filters);
        const writing = filterWrites.then(() => api.baseView(change));
        const settled = writing.catch(() => {});
        filterWrites = settled;
        try { await writing; }
        finally {
          if (filterWrites === settled) {
            await load();
            if (filterWrites === settled) filterDrafts = new Map();
          }
        }
        return;
      }
      if (edit.op === "width") {
        await writeInOrder(change.path, () => api.baseView(change));
        return;
      }
      await api.baseView(change);
      // The view switcher remains usable while the edit is saving.
      if (choice === viewChoice) {
        if (edit.op === "add" || edit.op === "board" || edit.op === "duplicate" || edit.op === "rename") pendingView = edit.name;
        if (edit.op === "remove") pendingView = "";
      }
      await load();
      then?.();
    }
    catch (e) { fail("Could not change the base")(e); }
  }
  async function editGrid(edit: GridStyleEdit) {
    if (!view) return;
    const name = view.name;
    try {
      const file = await api.file(path);
      const text = editGridStyle(file.text, name, edit);
      if (text !== file.text && !(await api.putFile(path, text, file.mtime)).written) throw Error("Could not save the view.");
      await load();
    } catch (e) { fail("Could not change the view display")(e); }
  }
  async function write(note: string, key: string, value: unknown) {
    try {
      if (res?.file_source && !/\.md$/i.test(note)) {
        const index = view?.columns.findIndex(c => c.key === key) ?? -1;
        const row = view?.rows.find(r => r.path === note);
        const record = await readMaterial(note);
        if (row && index >= 0) record.properties[key] = row.values[index];
        await writeMaterial(note, record, key, value, path, value == null);
        await load();
      } else {
        const edit = { base: path, path: note, key, text: "", list: Array.isArray(value), value };
        await writeInOrder(note, () => api.setProperty(edit));
      }
    }
    catch (e) { fail(`Could not change ${key}`)(e); }
  }
  let newViewName = $state<string | null>(null);
  const newView = $derived(res?.views.find((v) => v.name === newViewName));

  function startNewRow() {
    if (view) newViewName = view.name;
  }

  async function newRow(title: string, template: string, values: Record<string, string>, fields:Record<string,JsonValue>) {
    if (!newView) return;
    const r = await api.baseRow({ path, view: newView.name, title, template, values, fields, this: thisPath });
    newViewName = null;
    openPath(r.path, r.line);
    if (!r.matches) toast("Created " + shownPath(r.path), "Fill in the view’s filter properties to show this row.");
  }

  async function setRowTemplate(template: string | null) {
    if (!newView) return;
    await api.baseView({ path, view: newView.name, edit: { op: "row_template", template } });
    await load();
  }

  onMount(() => {
    watchPropertySpec();
    void load();
    // out of the page (a background tab, a widget scrolled away): reloaded once it is seen again
    return reloadOnChange(() => void load(), { wait: 500, wants: (p) => !!res?.file_source || /\.(md|base)$/i.test(p), host: () => host });
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="base" class:embedded class:tall-embed={embedded && (view?.kind === "calendar" || view?.kind === "timeline")} bind:this={host} bind:clientWidth={width} onmousedown={(e) => embedded && e.stopPropagation()}>
  {#if res && view && !inspecting}
    <div class="top">
      <Toolbar basePath={path} {thisPath} {res} {view} {pinned} compact={embedded && width < 560} props={fields} {typeOf}
        baseFilters={filtersFor(null, res.filters)} viewFilters={filtersFor(view.name, view.filters)}
        actions={embedded ? [] : extraActions} onpick={pickView} onedit={(e, then) => void editView(e, then)} onnew={startNewRow} />
      {#if embedded}<button type="button" class="open" onclick={() => openPath(path)} title="Open {path}">{shownName(path)}</button>{/if}
    </div>
  {/if}
  {#if error}
    <p class="err">{error}</p>
  {:else if inspecting && view && !embedded}
    <MaterialBrowser basePath={path} {view} reload={load} onback={() => inspecting = false}/>
  {:else if view && view.kind === "board"}
    <BaseBoard {view} onwrite={(p, k, v) => void write(p, k, v)} />
  {:else if view && view.kind === "cards"}
    <BaseCards {view} />
  {:else if view && view.kind === "calendar" && (!embedded || width === 0 || width >= 420)}
    <BaseCalendar {view} onwrite={(p, k, v) => void write(p, k, v)} />
  {:else if view && view.kind === "timeline"}
    <BaseTimeline {view} props={fields} onedit={(e) => void editView(e)} onwrite={(p, k, v) => void write(p, k, v)} />
  {:else if view && (view.kind === "list" || view.kind === "calendar" || narrow)}
    <BaseList {view} />
  {:else if view}
    {#key view.name}
      <BaseGrid {view} display={gridDisplay} form={res?.form ?? []} kindOf={kindFor}
        others={fields.filter((p) => !view.columns.some((c) => c.id === p.id))}
        onedit={editView} ondisplay={(e) => void editGrid(e)}
        onwrite={(p, k, v) => void write(p, k, v)} onpaste={(rows) => void tools?.previewPaste(rows)} />
    {/key}
  {:else if res}
    <p class="err">This base has no views.</p>
  {:else}
    <p class="loading">Loading…</p>
  {/if}
</div>

{#if res && view}
  <BaseTools bind:this={tools} {path} rows={view.rows} fields={res.form ?? []} properties={fields.map(p => p.id)}
    onedit={(e, done) => void editView(e, done)} reload={load} />
{/if}
{#if newView}
  <NewRowDialog fields={res?.form ?? []} viewName={newView.name} defaultTemplate={newView.row_template} oncreate={newRow} ondefault={setRowTemplate} onclose={() => (newViewName = null)} />
{/if}

<style>
  .base { container: base / inline-size; position: relative; display: flex; flex-direction: column; min-height: 0; font-family: var(--font-ui); font-size: calc(13px * var(--ui-scale, 1)); color: var(--text); white-space: normal; }
  .base.embedded { border: 1px solid var(--border); border-radius: var(--radius, 8px); background: transparent; margin: 6px 0; max-height: 420px; overflow: hidden; }
  .base.embedded.tall-embed { max-height: 540px; }
  /* in a page's card the card is the frame: no box in a box */
  :global(.pb.card) .base.embedded { border: 0; margin: 0; }
  .top { display: flex; align-items: center; min-width: 0; }
  .base:not(.embedded) { --base-gutter: clamp(14px, 3.6cqw, 48px); }
  .base:not(.embedded) .top { padding: 0 var(--base-gutter); }
  .top > :global(.toolbar) { flex: 1; }
  .embedded .top { border-bottom: 1px solid var(--border); }
  .embedded .top > :global(.toolbar) { border-bottom: 0; }
  .open { flex: 0 1 auto; max-width: 28%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-right: 8px; color: var(--text-faint); font-size: .88em; padding: 2px 6px; border-radius: 4px; }
  .open:hover { color: var(--text); background: var(--bg-hover); }
  .loading, .err { color: var(--text-faint); padding: 10px; margin: 0; }
  .err { color: var(--red); }
</style>
