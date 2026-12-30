<script lang="ts">
  import Icon from "./Icon.svelte";
  import Markdown from "./Markdown.svelte";
  import type { HoverPreviewCard } from "./Popover.svelte";
  import { closable, onScreen } from "../lib/back";
  import { renderMathInto } from "../lib/math";

  let { title, fragment, card, failed, sheet, onclose, onopen }: {
    title: string;
    fragment?: string;
    card: HoverPreviewCard | null;
    failed: boolean;
    sheet: boolean;
    onclose: () => void;
    onopen: () => void;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let closeButton = $state<HTMLButtonElement>();

  export function focus(): void {
    closeButton?.focus({ preventScroll: true });
  }

  $effect(() => {
    const node = dialog;
    if (!node) return;
    node.showModal();
    const unregister = closable(onclose, () => onScreen(node));
    return () => { unregister(); node.close(); };
  });

  function drawEquation(node: HTMLElement, tex: string) {
    renderMathInto(node, tex, true);
    return { update: (next: string) => renderMathInto(node, next, true) };
  }
</script>

{#snippet contents()}
  <header>
    <span><Icon name="link" size={14} /> Linked note</span>
    <button type="button" class="margin-close" bind:this={closeButton} aria-label="Close reading margin" title="Close reading margin (Esc)" onclick={onclose}>
      <Icon name="close" size={17} />
    </button>
  </header>
  <div class="margin-content">
    <h2>{card?.title ?? title}</h2>
    {#if fragment}<p class="fragment">{card?.badge ?? `#${fragment}`}</p>{/if}
    {#if card?.equationTex}
      <div class="math-display" use:drawEquation={card.equationTex}></div>
    {:else if card?.markdown !== undefined}
      <Markdown text={card.markdown} path={card.notePath} compact />
    {:else}
      <p class="message" role="status">{failed ? "Could not read the linked note." : "Reading linked note…"}</p>
    {/if}
  </div>
  <footer>
    <button type="button" class="margin-open" onclick={onopen}>Open note <Icon name="arrow-right" size={14} /></button>
  </footer>
{/snippet}

{#if sheet}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <dialog class="reading-margin margin-sheet" aria-label="Reading margin" data-testid="reading-margin" bind:this={dialog}
    onclick={(e) => { if (e.target === e.currentTarget) onclose(); }}
    oncancel={(e) => { e.preventDefault(); onclose(); }}>
    {@render contents()}
  </dialog>
{:else}
  <aside class="reading-margin margin-column" aria-label="Reading margin" data-testid="reading-margin">
    {@render contents()}
  </aside>
{/if}

<style>
  .reading-margin {
    min-width: 0;
    color: var(--text);
    background: var(--bg);
    font-family: var(--font-ui);
  }
  .margin-column {
    display: flex;
    flex-direction: column;
    flex: 0 0 clamp(235px, 24%, 320px);
    border-left: 1px solid var(--border);
  }
  .margin-sheet {
    position: fixed;
    inset: auto 0 0;
    width: min(100%, 38rem);
    max-width: none;
    max-height: min(65dvh, 32rem);
    margin: 0 auto;
    padding: 0 0 env(safe-area-inset-bottom, 0px);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    overflow: hidden;
  }
  .margin-sheet[open] { display: flex; flex-direction: column; }
  .margin-sheet::backdrop { background: var(--scrim); }
  header, footer {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 14px;
    font-size: calc(12px * var(--ui-scale, 1));
  }
  header { color: var(--text-muted); border-top: 1px solid var(--accent); }
  .margin-sheet header { border-top: 0; }
  header span, .margin-open { display: inline-flex; gap: 7px; align-items: center; }
  .margin-close, .margin-open {
    border-radius: var(--radius-sm);
    min-height: 28px;
    padding: 3px 6px;
    color: var(--text-muted);
  }
  .margin-sheet :is(.margin-close, .margin-open) { min-width: 44px; min-height: 44px; }
  .margin-close:hover, .margin-open:hover { background: var(--bg-hover); color: var(--text); }
  .margin-content {
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 7px 16px 12px;
    overflow-wrap: anywhere;
  }
  .margin-content > h2 {
    margin: 0;
    color: var(--heading, var(--text));
    font-size: calc(20px * var(--ui-scale, 1));
    font-weight: 550;
    line-height: 1.24;
  }
  .fragment, .message { color: var(--text-muted); font-size: calc(13px * var(--ui-scale, 1)); }
  .margin-content :global(.markdown) {
    padding: 0;
    font-size: calc(13.5px * var(--ui-scale, 1));
    line-height: 1.6;
  }
  .math-display { overflow-x: auto; }
  footer { border-top: 1px solid var(--border); }
  .margin-open { color: var(--accent); }
</style>
