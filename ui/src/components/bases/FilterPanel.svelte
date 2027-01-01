<script lang="ts">
  // The filter popover's content, Obsidian's two scopes: "All views" edits the base's own `filters` (every view applies
  // them), "This view" the open view's. Each change is written at once and the table redrawn.
  import FilterGroup from "./FilterGroup.svelte";
  import { asGroup, countConditions, topFilter, type FieldType } from "../../lib/base-filter";
  import type { Filter } from "../../lib/gen/Filter";
  import type { ViewEdit } from "../../lib/gen/ViewEdit";

  let { base, view, viewName, props, typeOf, onedit }: {
    base: Filter | null;
    view: Filter | null;
    viewName: string;
    props: { id: string; label: string }[];
    typeOf: (id: string) => FieldType;
    onedit: (e: ViewEdit) => void;
  } = $props();

  type Scope = "view" | "all";
  let scope = $state<Scope>("view");
  const id = $props.id();
  const tabNodes: Partial<Record<Scope, HTMLButtonElement>> = {};
  const tabs = $derived([
    { id: "all" as Scope, label: "All views", n: countConditions(base) },
    { id: "view" as Scope, label: "This view", n: countConditions(view) },
  ]);

  function tabKey(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === "Home") scope = "all";
    else if (e.key === "End") scope = "view";
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") scope = scope === "all" ? "view" : "all";
    else return;
    e.preventDefault();
    e.stopPropagation();
    tabNodes[scope]?.focus();
  }
</script>

<div class="scopes kandinsky-seg" role="tablist" aria-label="Which notes the filter applies to">
  {#each tabs as t (t.id)}
    <button type="button" role="tab" bind:this={tabNodes[t.id]} id={`${id}-${t.id}`} aria-controls={`${id}-filters`} class:on={scope === t.id} aria-selected={scope === t.id} tabindex={scope === t.id ? 0 : -1} onclick={() => (scope = t.id)} onkeydown={tabKey}>
      {t.label}{#if t.n}<span class="n">{t.n}</span>{/if}
    </button>
  {/each}
</div>
<div role="tabpanel" id={`${id}-filters`} aria-labelledby={`${id}-${scope}`}>
  <p class="hint">{scope === "all" ? "These filters apply to every view in this base." : `“${viewName}” uses these filters and the filters in All views.`}</p>
  {#key scope}
    {#if scope === "all"}
      <FilterGroup group={asGroup(base)} {props} {typeOf} onchange={(g) => onedit({ op: "base_filters", filters: topFilter(g) })} />
    {:else}
      <FilterGroup group={asGroup(view)} {props} {typeOf} onchange={(g) => onedit({ op: "filters", filters: topFilter(g) })}
        empty={countConditions(base) ? "This view uses the filters in All views." : "No filters applied."} />
    {/if}
  {/key}
</div>

<style>
  .scopes { width: auto; margin-bottom: 6px; }
  .scopes button { flex: 1; height: 26px; }
  .n { font-size: .85em; font-variant-numeric: tabular-nums; color: var(--accent); background: var(--accent-soft); padding: 0 6px; border-radius: 99px; }
  .hint { margin: 0 0 8px; color: var(--text-faint); font-size: .92em; }
</style>
