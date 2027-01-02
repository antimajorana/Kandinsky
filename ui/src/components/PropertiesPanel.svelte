<script lang="ts">
  import type { EditorView } from "@codemirror/view";
  import { editRawProperties } from "../lib/editor/live/live-preview.js";
  import InlineProperties from "./InlineProperties.svelte";
  import Icon from "./Icon.svelte";
  import { toggleProperties } from "../lib/properties-panel.svelte";
  import { phone } from "../lib/phone.svelte";
  import { closable as onBack } from "../lib/back";

  let { text, view, onopen, closable = false }: { text: string; view: () => EditorView | null; onopen: (target: string) => void; closable?: boolean } = $props();
  // on a phone the panel covers the note (a third of the width cut every value off): Back closes it, as a sheet
  $effect(() => (phone.on && closable ? onBack(() => toggleProperties(false)) : undefined));
  // the YAML itself, for what the controls do not cover: the caret at the start of the frontmatter
  function asText() {
    const v = view();
    if (phone.on && closable) toggleProperties(false);
    if (v) editRawProperties(v); // the deliberate way into the YAML (live-preview.js rawProperties)
  }
  let panel = $state<HTMLElement>();
  export function focusAdd(): void {
    // Invalid YAML needs to be repaired in the source first.
    (panel?.querySelector<HTMLInputElement>(".add-in") ?? panel?.querySelector<HTMLButtonElement>(".edit-source"))?.focus();
  }
</script>

<aside class="props-panel" bind:this={panel} data-testid="properties-panel" aria-label="Properties">
  <div class="side-head">
    <span class="side-title">Properties</span>
    <span class="grow"></span>
    <button class="icon-btn edit-source" onclick={asText} title="Edit properties as plain text" aria-label="Edit as text"><Icon name="file-code" size={13} /></button>
    {#if closable}<button class="icon-btn" onclick={() => toggleProperties(false)} title="Hide properties" aria-label="Hide properties"><Icon name="close" size={13} /></button>{/if}
  </div>
  <div class="body">
    <InlineProperties {text} {view} {onopen} panel />
  </div>
</aside>

<style>
  .props-panel { flex: none; width: min(calc(300px * var(--ui-scale, 1)), 42%); min-width: 0; display: flex; flex-direction: column; border-left: 1px solid var(--border); background: var(--bg-alt); }
  /* beside the note it sits in the editor's grid (Editor.svelte .editor-row): its heading shares the format bar's row */
  :global(html:not(.phone)) .props-panel { grid-column: 2; grid-row: 1 / -1; display: grid; grid-template-rows: subgrid; width: min(calc(300px * var(--ui-scale, 1)), 42cqi); }
  :global(html.phone) .props-panel { position: absolute; inset: 0; width: auto; z-index: 5; border-left: 0; }
  .grow { flex: 1; }
  .side-head { flex: none; display: flex; align-items: center; gap: 8px; height: auto; min-height: calc(36px * var(--ui-scale, 1)); box-sizing: border-box; padding: 0 10px 0 14px; border-bottom: 1px solid var(--border); }
  .side-title { font-size: calc(13px * var(--ui-scale, 1)); font-weight: 600; color: var(--text-muted); }
  .body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 2px; padding: 6px 8px 16px; }
  .props-panel :global(input[type="number"]) { appearance: textfield; -moz-appearance: textfield; }
  .props-panel :global(input[type="number"]::-webkit-inner-spin-button), .props-panel :global(input[type="number"]::-webkit-outer-spin-button) { -webkit-appearance: none; margin: 0; }
  /* a choice looks like the other fields: no box until pointed at or focused */
  .props-panel :global(.prop-val .trigger) { height: calc(26px * var(--ui-scale, 1)); padding: 0 7px; border-color: transparent; background: transparent; font-size: calc(12.5px * var(--ui-scale, 1)); }
  .props-panel :global(.prop-val .trigger:hover) { border-color: var(--border); }
  .props-panel :global(.prop-val .trigger:focus-visible), .props-panel :global(.prop-val .trigger[aria-expanded="true"]) { border-color: var(--accent); background: var(--bg); }
</style>
