<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { propertyIcon } from "../lib/properties";
  import type { PropertyKind } from "../lib/types";
  import Icon from "./Icon.svelte";

  let { name, kind, description, requiredBy, onrename, onremove, children }: {
    name: string;
    kind: PropertyKind;
    description?: string;
    requiredBy?: string;
    onrename?: (next: string) => void;
    onremove: () => void;
    children: Snippet;
  } = $props();

  let draft = $state<string | null>(null);
  let trigger = $state<HTMLButtonElement>();
  const focusSelect = (el: HTMLInputElement) => { el.focus(); el.select(); };
  function finish(commit: boolean, returnFocus = false) {
    const next = draft?.trim();
    draft = null;
    if (commit && next && next !== name) onrename?.(next);
    if (returnFocus) void tick().then(() => trigger?.focus({ preventScroll: true }));
  }
</script>

<div class="prop-row row" class:missing={requiredBy !== undefined} data-key={name} data-prop-key={name}>
  <div class="prop-key" title={description || name}>
    <span class="icon" aria-hidden="true">{@html propertyIcon(kind, name)}</span>
    {#if requiredBy !== undefined}
      <span class="name">{name}<small>required by {requiredBy}</small></span>
    {:else if draft !== null}
      <input class="rename" aria-label="New name for {name}" bind:value={draft} use:focusSelect spellcheck="false"
        onkeydown={(e) => {
          e.stopPropagation();
          if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
          e.preventDefault();
          finish(e.key === "Enter", true);
        }} onblur={() => finish(true)} />
    {:else if onrename}
      <button type="button" class="name k-name" aria-label="Rename {name}" title={description || "Rename property"}
        bind:this={trigger} onclick={() => (draft = name)}
        oncontextmenu={(e) => { e.preventDefault(); e.stopPropagation(); draft = name; }}>{name}</button>
    {:else}
      <span class="name">{name}</span>
    {/if}
  </div>
  <div class="prop-val">{@render children()}</div>
  {#if requiredBy === undefined}
    <button type="button" class="rm-btn" aria-label="Remove {name}" title="Remove property" onclick={onremove}>
      <Icon name="close" size={12} />
    </button>
  {/if}
</div>

<style>
  .prop-row { display: grid; grid-template-columns: min(37%, 148px) minmax(0, 1fr) 24px; align-items: start; gap: 6px; padding: 1px 0; border-radius: var(--radius-sm); }
  .prop-key { display: flex; align-items: center; gap: 5px; min-height: calc(28px * var(--ui-scale, 1)); min-width: 0; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
  .icon { display: inline-flex; color: var(--text-faint); flex: none; }
  .name { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font: inherit; color: inherit; text-align: start; }
  button.name { padding: 3px; border-radius: var(--radius-sm); }
  small { display: block; color: var(--text-faint); white-space: normal; overflow-wrap: anywhere; }
  .rename { min-width: 0; height: calc(24px * var(--ui-scale, 1)); padding: 0 3px; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--accent); border-radius: var(--radius-sm); }
  .prop-val { min-width: 0; }
  .rm-btn { width: 24px; height: 26px; border-radius: var(--radius-sm); display: grid; place-items: center; color: var(--text-faint); }
  button:hover, button:focus-visible { background: var(--bg-hover); color: var(--text); }
  @media (hover: hover) and (pointer: fine) and (not (any-pointer: coarse)) and (forced-colors: none) {
    :global(html:not(.phone):not([data-contrast="high"])) .prop-row:not(:hover):not(:focus-within) .rm-btn { opacity: 0; }
  }
  @media (any-pointer: coarse) {
    .prop-row { grid-template-columns: min(34%, 128px) minmax(0, 1fr) 36px; }
    .rm-btn, button.name { min-height: 36px; }
    .rm-btn { width: 36px; }
  }
</style>
