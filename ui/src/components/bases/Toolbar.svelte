<script lang="ts">
  // A base's toolbar, as Obsidian's: the view switcher (its menu adds, renames, copies, retypes and deletes views), the
  // results count, and Sort / Filter / Properties, each a popover under its button; "New" makes a note in the view.
  import Icon from "../Icon.svelte";
  import ContextMenu from "../ContextMenu.svelte";
  import type { MenuItem } from "../../lib/menu";
  import InputDialog from "../InputDialog.svelte";
  import Popover from "../Popover.svelte";
  import FilterPanel from "./FilterPanel.svelte";
  import GroupPanel from "./GroupPanel.svelte";
  import SortPanel from "./SortPanel.svelte";
  import PropertiesPanel from "./PropertiesPanel.svelte";
  import FormulaEditorPopover from "./FormulaEditorPopover.svelte";
  import AutomationsPopover from "./AutomationsPopover.svelte";
  import { buttonMenu, menuButtonKey, type MenuAt } from "../../lib/menu";
  import { countConditions, type FieldType } from "../../lib/base-filter";
  import type { BaseResult } from "../../lib/gen/BaseResult";
  import type { BaseView } from "../../lib/gen/BaseView";
  import type { ViewEdit } from "../../lib/gen/ViewEdit";
  import type { IconName } from "../../lib/panes";

  let { basePath = "", thisPath, res, view, pinned, compact, props, typeOf, onpick, onedit, onnew, actions }: {
    basePath?: string;
    thisPath?: string;
    res: BaseResult;
    view: BaseView;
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

  type Pop = "group" | "sort" | "filter" | "props" | "formulas" | "automations";
  let pop = $state<{ which: Pop; anchor: HTMLElement } | null>(null);
  const autoCount = $derived((res.automations?.filter((a) => a.enabled).length ?? 0) + (res.recurring?.filter((r) => r.enabled).length ?? 0));
  let menu = $state<MenuAt | null>(null);
  let dialog = $state<{ title: string; value?: string; confirm?: string; submit: (v: string) => void } | null>(null);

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
  const filters = $derived(countConditions(res.filters) + countConditions(view.filters));
  const columnIds = $derived(view.columns.map((c) => c.id));
  const groupLabel = $derived.by(() => {
    if (!view.group_by) return null;
    const g = view.group_by;
    const norm = g.replace(/^note\./, "");
    return (
      view.columns.find((c) => c.id === g || c.id.replace(/^note\./, "") === norm)?.label ??
      props.find((p) => p.id === g || p.id.replace(/^note\./, "") === norm)?.label ??
      norm
    );
  });

  function toggle(which: Pop, e: MouseEvent) {
    pop = pop?.which === which ? null : { which, anchor: e.currentTarget as HTMLElement };
  }
  function optionsMenu(e: MouseEvent) {
    const anchor = e.currentTarget as HTMLElement;
    if (menu?.trigger === anchor) { menu = null; return; }
    const show = (which: Pop) => () => { pop = { which, anchor }; };
    pop = null;
    const items: MenuItem[] = [
      { label: "Sort", icon: "arrow-down", hint: view.sort.length ? String(view.sort.length) : undefined, run: show("sort") },
      { label: "Group", icon: "folder-tree", detail: groupLabel ?? undefined, run: show("group") },
      { label: "Properties", icon: "list", run: show("props") },
    ];
    if (basePath) items.push("sep",
      { label: "Formulas", icon: "sigma", run: show("formulas") },
      { label: "Automations", icon: "clock", hint: autoCount ? String(autoCount) : undefined, run: show("automations") },
    );
    if (actions.length) items.push("sep", ...actions);
    menu = buttonMenu(e, "View options", items);
  }

  function viewMenu(e: MouseEvent) {
    const anchor = e.currentTarget as HTMLElement;
    if (menu?.trigger === anchor) { menu = null; return; }
    const items: MenuItem[] = pinned ? [] : res.views.map((v) => ({ label: v.name, hint: String(v.count), icon: v === view ? "check" as const : iconOf(v.kind), run: () => onpick(v.name) }));
    if (!pinned) items.push("sep");
    for (const k of KINDS.filter((k) => k.kind !== "board")) {
      items.push({ label: `New ${k.label.toLowerCase()} view`, icon: "plus", run: () => onedit({ op: "add", name: unique(k.label), kind: k.kind }) });
    }
    items.push({ label: "New board view…", icon: "plus", detail: "grouped by a property", run: () => boardMenu(anchor) },
      "sep",
      { label: "Rename view…", icon: "edit", run: () => (dialog = { title: "Name of the view", value: view.name, submit: (n) => onedit({ op: "rename", name: n }) }) },
      { label: "Duplicate view", icon: "copy", run: () => onedit({ op: "duplicate", name: unique(`${view.name} copy`) }) });
    for (const k of KINDS) {
      if (k.kind !== view.kind && (k.kind !== "board" || view.group_by)) items.push({ label: `Show as ${k.label.toLowerCase()}`, icon: k.icon, run: () => onedit({ op: "kind", kind: k.kind }) });
    }
    if (view.kind === "cards") items.push("sep", { label: "Card picture…", icon: "image", detail: view.image ?? "none", run: () => pictureMenu(anchor) });
    items.push("sep", { label: "Delete view…", icon: "close", danger: true, disabled: res.views.length <= 1, run: () => (dialog = { title: `Delete the view “${view.name}”? Its notes stay.`, confirm: "Delete view", submit: () => onedit({ op: "remove" }) }) });
    menu = buttonMenu(e, "Base views", items);
  }
  function pictureMenu(anchor: HTMLElement) {
    const keys = props.filter((p) => !/^(file|formula)\./.test(p.id));
    const r = anchor.getBoundingClientRect();
    const items: MenuItem[] = keys.map((p) => ({ label: p.label, icon: view.image && view.image.replace(/^note\./, "") === p.id.replace(/^note\./, "") ? "check" as const : undefined, run: () => onedit({ op: "image", property: p.id }) }));
    if (view.image) items.push("sep", { label: "No picture", icon: "close", run: () => onedit({ op: "image", property: null }) });
    menu = { x: r.left, y: r.bottom + 2, trigger: anchor, label: "Base views", items: items.length ? items : [{ label: "No property to take the picture from", disabled: true, run: () => {} }] };
  }
  function boardMenu(anchor: HTMLElement) {
    const keys = props.filter((p) => !/^(file|formula)\./.test(p.id));
    const r = anchor.getBoundingClientRect();
    menu = { x: r.left, y: r.bottom + 2, trigger: anchor, label: "Base views", items: keys.length
      ? keys.map((p) => ({ label: `Board grouped by ${p.label}`, run: () => onedit({ op: "board", name: unique(`By ${p.label}`), group_by: p.id }) }))
      : [{ label: "No property to group by", disabled: true, run: () => {} }] };
  }
</script>

<div class="toolbar" class:compact>
  <div class="view">
  <button type="button" class="view-switch" onclick={viewMenu} onkeydown={menuButtonKey} aria-haspopup="menu" aria-expanded={menu?.label === "Base views"} title={pinned ? "This view's menu" : "Switch, add or change views"}>
    <Icon name={iconOf(view.kind)} size={13} /><span class="view-name">{view.name}</span>
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
  </button>
  <span class="count" title="Notes in this view">{view.count === view.rows.length ? view.count : `${view.rows.length} of ${view.count}`} {view.count === 1 ? "result" : "results"}</span>
  </div>
  <div class="actions">
    <button type="button" class="tool" class:on={pop?.which === "filter" || filters > 0} aria-expanded={pop?.which === "filter"} aria-label="Filter" title="Filter" onclick={(e) => toggle("filter", e)}>
      <Icon name="sliders" size={14} />{#if !compact}<span class="label">Filter</span>{/if}{#if filters}<span class="badge">{filters}</span>{/if}
    </button>
    <button type="button" class="tool options" aria-label="View options" title="View options" aria-haspopup="menu" aria-expanded={menu?.label === "View options"} onclick={optionsMenu} onkeydown={menuButtonKey}><Icon name="more" size={16} /></button>
    <button type="button" class="new" onclick={onnew} aria-label="New" aria-haspopup="dialog" title="Create a row in this view"><Icon name="plus" size={13} />{#if !compact}<span class="new-label">New</span>{/if}</button>
  </div>
</div>

{#if pop}
  {@const p = pop}
  {#if p.which === "group"}
    <Popover anchor={p.anchor} label="Group" width={300} onclose={() => (pop = null)}>
      <GroupPanel group={view.group_by} board={view.kind === "board"} subItemsBy={view.sub_items_by ?? null} {props} ongroup={(property) => onedit({ op: "group", property })} onsubitems={(property) => onedit({ op: "sub_items", property })} />
    </Popover>
  {:else if p.which === "filter"}
    <Popover anchor={p.anchor} label="Filter" width={560} onclose={() => (pop = null)}>
      <FilterPanel base={res.filters} view={view.filters} viewName={view.name} {props} {typeOf} onedit={(e) => onedit(e)} />
    </Popover>
  {:else if p.which === "sort"}
    <Popover anchor={p.anchor} label="Sort" width={420} onclose={() => (pop = null)}>
      <SortPanel sort={view.sort} {props} {typeOf} onsort={(sort) => onedit({ op: "sort", sort })}
        group={view.group_by} board={view.kind === "board"} ongroup={(property) => onedit({ op: "group", property })} />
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
      <PropertiesPanel columns={view.columns} formulas={res.formula_exprs} others={props.filter((x) => !columnIds.includes(x.id))} onedit={(e, then) => onedit(e, then)} />
    </Popover>
  {/if}
{/if}
{#if menu}{#key menu}<ContextMenu {...menu} onclose={() => (menu = null)} />{/key}{/if}
{#if dialog}
  <InputDialog title={dialog.title} value={dialog.value ?? ""} confirm={dialog.confirm ?? ""} onsubmit={(v) => { const d = dialog!; dialog = null; d.submit(v); }} oncancel={() => (dialog = null)} />
{/if}

<style>
  .toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 0; border-bottom: 1px solid var(--border); min-width: 0; }
  .view, .actions { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .view { flex: 1; }
  .actions { flex: none; }
  .view-switch { display: inline-flex; align-items: center; gap: 7px; min-height: 34px; padding: 0 7px; border-radius: var(--radius); color: var(--journal-ink); font: 500 1.36em/1.2 var(--journal-serif); letter-spacing: -.025em; min-width: 0; }
  .view-switch:hover, .view-switch:focus-visible { background: var(--journal-wash); }
  .view-switch :global(.icon), .view-switch svg { flex: none; color: var(--journal-green); }
  .view-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .count { color: var(--text-muted); font-size: .88em; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tool { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 34px; padding: 0 7px; border-radius: var(--radius); color: var(--text-muted); }
  .tool:hover, .tool.on { color: var(--journal-green); }
  .tool:hover, .tool[aria-expanded="true"] { background: var(--journal-wash); }
  .badge { font-size: .8em; font-variant-numeric: tabular-nums; color: var(--journal-green); max-width: 11ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .new { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 34px; padding: 0 11px; margin-left: 3px; border-radius: var(--radius); background: var(--journal-green); color: var(--bg); font-weight: 600; }
  .new:hover { box-shadow: inset 0 0 0 999px color-mix(in srgb, currentColor 12%, transparent); }
  .compact { padding: 5px 7px; gap: 3px; }
  .compact .view-switch { font: 600 1em var(--font-ui); }
  .compact .new { padding-inline: 8px; }

  .options { min-width: 34px; }
  @container base (max-width: 520px) {
    .label { display: none; }
    .tool { min-width: 34px; }
  }
  @container base (max-width: 390px) {
    .count { display: none; }
    .actions { gap: 2px; }
  }
  @media (pointer: coarse) {
    .tool, .new, .view-switch { min-height: 40px; }
  }
</style>
