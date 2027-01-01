<script lang="ts">
  // Switch or create views on the left. Filter, configure the current view, or create a note on the right.
  import Icon from "../Icon.svelte";
  import ContextMenu from "../ContextMenu.svelte";
  import type { MenuItem } from "../../lib/menu";
  import InputDialog from "../InputDialog.svelte";
  import Popover from "../Popover.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import SortPanel from "./SortPanel.svelte";
  import PropertiesPanel from "./PropertiesPanel.svelte";
  import FormulaEditorPopover from "./FormulaEditorPopover.svelte";
  import AutomationsPopover from "./AutomationsPopover.svelte";
  import { menuButtonKey, type MenuAt } from "../../lib/menu";
  import { countConditions, type FieldType } from "../../lib/base-filter";
  import { propLabel, noteKey } from "../../lib/base-props";
  import type { BaseResult } from "../../lib/gen/BaseResult";
  import type { BaseView } from "../../lib/gen/BaseView";
  import type { Filter } from "../../lib/gen/Filter";
  import type { ViewEdit } from "../../lib/gen/ViewEdit";
  import type { IconName } from "../../lib/panes";

  let { basePath = "", thisPath, res, view, baseFilters, viewFilters, pinned, compact, props, typeOf, onpick, onedit, onnew, actions }: {
    basePath?: string;
    thisPath?: string;
    res: BaseResult;
    view: BaseView;
    baseFilters: Filter | null;
    viewFilters: Filter | null;
    /** an embed that names its view: no switching */
    pinned: boolean;
    /** a narrow embed: icons without words */
    compact: boolean;
    props: { id: string; label: string }[];
    typeOf: (id: string) => FieldType;
    onpick: (name: string) => void;
    /** writes a change to the `.base`; `then` runs once the view is redrawn */
    onedit: (e: ViewEdit, then?: () => void) => void;
    onnew: () => void;
    actions: MenuItem[];
  } = $props();

  type Pop = "sort" | "filter" | "props" | "formulas" | "automations";
  type Menu = MenuAt & { trigger: HTMLElement };
  let pop = $state<{ which: Pop; anchor: HTMLElement } | null>(null);
  const autoCount = $derived((res.automations?.filter((a) => a.enabled).length ?? 0) + (res.recurring?.filter((r) => r.enabled).length ?? 0));
  let menu = $state<Menu | null>(null);
  let viewButton = $state<HTMLButtonElement>();
  let optionsButton = $state<HTMLButtonElement>();
  let dialog = $state<{ title: string; value?: string; ok?: string; confirm?: string; submit: (v: string) => void } | null>(null);

  const KINDS: { kind: string; label: string; icon: IconName }[] = [
    { kind: "table", label: "Table", icon: "table" },
    { kind: "cards", label: "Cards", icon: "grid" },
    { kind: "list", label: "List", icon: "rows" },
    { kind: "board", label: "Board", icon: "panel-left" },
    { kind: "calendar", label: "Calendar", icon: "calendar" },
    { kind: "timeline", label: "Timeline", icon: "clock" },
  ];
  const iconOf = (kind: string): IconName => KINDS.find((k) => k.kind === kind)?.icon ?? "table";
  const unique = (base: string) => { let n = base, i = 2; while (res.views.some((v) => v.name === n)) n = `${base} ${i++}`; return n; };
  const filters = $derived(countConditions(baseFilters) + countConditions(viewFilters));
  const columnIds = $derived(new Set(view.columns.map((c) => c.id)));
  const relatedProps = $derived(props.filter((p) => noteKey(p.id) !== null));

  function showFilter(e: MouseEvent) {
    menu = null;
    pop = pop?.which === "filter" ? null : { which: "filter", anchor: e.currentTarget as HTMLElement };
  }
  function showMenu(trigger: HTMLElement, label: string, items: MenuItem[]) {
    const r = trigger.getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 2, trigger, label, items };
  }
  function optionsMenu(e: MouseEvent) {
    const anchor = e.currentTarget as HTMLElement;
    if (menu?.trigger === anchor || pop?.anchor === anchor) { menu = pop = null; return; }
    const show = (which: Pop) => () => { pop = { which, anchor }; };
    pop = null;
    const items: MenuItem[] = [
      { label: "Sort and group…", icon: "arrow-down", detail: view.group_by ? `Grouped by ${propLabel(view.group_by, view)}` : undefined, hint: view.sort.length ? String(view.sort.length) : undefined, run: show("sort") },
      { label: "Properties…", icon: "list", run: show("props") },
      "sep",
      { label: "Change layout…", icon: iconOf(view.kind), detail: KINDS.find((k) => k.kind === view.kind)?.label, run: () => layoutMenu(anchor) },
    ];
    if (view.kind === "cards") items.push({ label: "Card picture…", icon: "image", detail: view.image ? propLabel(view.image, view) : undefined, run: () => pictureMenu(anchor) });
    items.push(
      { label: "Rename view…", icon: "edit", run: () => { dialog = { title: "Name of the view", value: view.name, ok: "Rename", submit: (name) => onedit({ op: "rename", name }) }; } },
      { label: "Duplicate view", icon: "copy", run: () => onedit({ op: "duplicate", name: unique(`${view.name} copy`) }) },
      { label: "Remove view…", icon: "close", danger: true, disabled: res.views.length <= 1, run: () => { dialog = { title: `Remove the view “${view.name}”?`, confirm: "Remove view", submit: () => onedit({ op: "remove" }) }; } },
    );
    if (basePath || actions.length) {
      const tools: MenuItem[] = basePath ? [
        { label: "Formulas…", icon: "sigma", run: show("formulas") },
        { label: "Automations…", icon: "clock", hint: autoCount ? String(autoCount) : undefined, run: show("automations") },
      ] : [];
      if (tools.length && actions.length) tools.push("sep");
      tools.push(...actions);
      items.push("sep", { label: "Base tools…", icon: "sliders", run: () => showMenu(anchor, "Base tools", tools) });
    }
    showMenu(anchor, "View options", items);
  }

  function viewMenu(e: MouseEvent) {
    const anchor = e.currentTarget as HTMLElement;
    if (menu?.trigger === anchor) { menu = null; return; }
    pop = null;
    if (pinned) { newViewMenu(anchor); return; }
    const items: MenuItem[] = res.views.map((v) => ({ label: v.name, hint: String(v.count), icon: v === view ? "check" : iconOf(v.kind), run: () => onpick(v.name) }));
    items.push("sep", { label: "New view…", icon: "plus", run: () => newViewMenu(anchor) });
    showMenu(anchor, "Base views", items);
  }
  function newViewMenu(anchor: HTMLElement) {
    showMenu(anchor, "New view", KINDS.map((k) => ({
      label: k.kind === "board" ? "Board…" : k.label,
      icon: k.icon,
      run: () => k.kind === "board" ? boardMenu(anchor) : onedit({ op: "add", name: unique(k.label), kind: k.kind }),
    })));
  }
  function layoutMenu(anchor: HTMLElement) {
    showMenu(anchor, "Change layout", KINDS.map((k) => ({
      label: k.label,
      icon: k.kind === view.kind ? "check" : k.icon,
      disabled: k.kind === "board" && !view.group_by && view.kind !== "board",
      detail: k.kind === "board" && !view.group_by && view.kind !== "board" ? "Group by a property first" : undefined,
      run: () => { if (k.kind !== view.kind) onedit({ op: "kind", kind: k.kind }); },
    })));
  }
  function pictureMenu(anchor: HTMLElement) {
    const items: MenuItem[] = relatedProps.map((p) => ({ label: p.label, icon: view.image && noteKey(view.image) === noteKey(p.id) ? "check" as const : undefined, run: () => onedit({ op: "image", property: p.id }) }));
    if (view.image) items.push("sep", { label: "No picture", icon: "close", run: () => onedit({ op: "image", property: null }) });
    showMenu(anchor, "Card picture", items.length ? items : [{ info: "Add a note property to use it as the card picture" }]);
  }
  function boardMenu(anchor: HTMLElement) {
    showMenu(anchor, "Group the new board by", relatedProps.length
      ? relatedProps.map((p) => ({ label: p.label, run: () => onedit({ op: "board", name: unique(`By ${p.label}`), group_by: p.id }) }))
      : [{ info: "Add a note property to use it for the board’s lanes" }]);
  }
</script>

<div class="toolbar" class:compact>
  <div class="view">
    <button type="button" class="view-switch" bind:this={viewButton} onclick={viewMenu} onkeydown={menuButtonKey} aria-haspopup="menu" aria-expanded={!!menu && menu.trigger === viewButton} aria-label={pinned ? `New view (showing ${view.name})` : `Switch view (showing ${view.name})`} title={pinned ? "New view" : "Switch view"}>
      <Icon name={iconOf(view.kind)} size={14} /><span class="view-name">{view.name}</span><Icon name="chevron-down" size={11} />
    </button>
    <span class="count" title="Notes in this view">{view.count === view.rows.length ? view.count : `${view.rows.length} of ${view.count}`} {view.count === 1 ? "result" : "results"}</span>
  </div>
  <div class="actions">
    <button type="button" class="tool" class:on={pop?.which === "filter" || filters > 0} aria-haspopup="dialog" aria-expanded={pop?.which === "filter"} aria-label="Filter" title="Filter" onclick={showFilter}>
      <Icon name="sliders" size={14} />{#if !compact}<span class="label">Filter</span>{/if}{#if filters}<span class="badge">{filters}</span>{/if}
    </button>
    <button type="button" class="tool" bind:this={optionsButton} aria-label="View options" title="View options" aria-haspopup="menu" aria-expanded={!!menu && menu.trigger === optionsButton} class:on={!!pop && pop.anchor === optionsButton} onclick={optionsMenu} onkeydown={menuButtonKey}>
      <Icon name="settings" size={14} />{#if !compact}<span class="label">View options</span>{/if}
    </button>
    <button type="button" class="new" onclick={onnew} aria-label="New note" aria-haspopup="dialog" title="New note"><Icon name="plus" size={14} />{#if !compact}<span class="label">New note</span>{/if}</button>
  </div>
</div>

{#if pop}
  {@const p = pop}
  {#if p.which === "filter"}
    <Popover anchor={p.anchor} label="Filter" width={560} onclose={() => (pop = null)}>
      {#key view.name}<FilterPanel base={baseFilters} view={viewFilters} viewName={view.name} {props} {typeOf} {onedit} />{/key}
    </Popover>
  {:else if p.which === "sort"}
    <Popover anchor={p.anchor} label="Sort and group" width={420} onclose={() => (pop = null)}>
      <SortPanel sort={view.sort} {props} {typeOf} onsort={(sort) => onedit({ op: "sort", sort })}
        group={view.group_by} board={view.kind === "board"} subItemsBy={view.sub_items_by ?? null}
        ongroup={(property) => onedit({ op: "group", property })} onsubitems={(property) => onedit({ op: "sub_items", property })} />
    </Popover>
  {:else if p.which === "formulas"}
    <Popover anchor={p.anchor} label="Formulas" width={480} onclose={() => (pop = null)}>
      <FormulaEditorPopover {basePath} {res} {view} {props} {onedit} onclose={() => (pop = null)} />
    </Popover>
  {:else if p.which === "automations"}
    <Popover anchor={p.anchor} label="Automations" width={480} onclose={() => (pop = null)}>
      <AutomationsPopover {basePath} {thisPath} rows={view.rows} {res} {props} {onedit} onclose={() => (pop = null)} />
    </Popover>
  {:else}
    <Popover anchor={p.anchor} label="Properties" width={380} onclose={() => (pop = null)}>
      <PropertiesPanel columns={view.columns} formulas={res.formula_exprs} others={props.filter((x) => !columnIds.has(x.id))} onedit={(e, then) => onedit(e, then)} />
    </Popover>
  {/if}
{/if}
{#if menu}{#key menu}<ContextMenu {...menu} focusTriggerOnSelect onclose={() => (menu = null)} />{/key}{/if}
{#if dialog}
  <InputDialog title={dialog.title} value={dialog.value} ok={dialog.ok} confirm={dialog.confirm} onsubmit={(v) => { const d = dialog!; dialog = null; d.submit(v); }} oncancel={() => (dialog = null)} />
{/if}

<style>
  .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 0; border-bottom: 1px solid var(--border); min-width: 0; }
  .view, .actions { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .view { flex: 1; }
  .actions { flex: none; }
  .view-switch { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 7px; border-radius: var(--radius); color: var(--journal-ink); font: 600 1em var(--font-ui); min-width: 0; }
  .view-switch:hover, .view-switch[aria-expanded="true"] { background: var(--journal-wash); }
  .view-switch :global(.icon) { flex: none; color: var(--journal-green); }
  .view-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .count { color: var(--text-muted); font-size: .88em; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tool, .new { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 34px; min-width: 34px; padding: 0 7px; border-radius: var(--radius); }
  .tool { color: var(--text-muted); }
  .tool:hover, .tool.on { color: var(--journal-green); }
  .tool:hover, .tool[aria-expanded="true"] { background: var(--journal-wash); }
  .badge { font-size: .8em; font-variant-numeric: tabular-nums; color: var(--journal-green); max-width: 11ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .new { padding-inline: 9px; background: var(--journal-green); color: var(--bg); font-weight: 600; }
  .new:hover { box-shadow: inset 0 0 0 999px color-mix(in srgb, currentColor 12%, transparent); }
  .compact { padding: 5px 7px; gap: 3px; }

  @container base (max-width: 520px) {
    .label { display: none; }
  }
  @container base (max-width: 390px) {
    .count { display: none; }
    .actions { gap: 2px; }
  }
  @media (pointer: coarse) {
    .tool, .new, .view-switch { min-height: 40px; }
  }
</style>
