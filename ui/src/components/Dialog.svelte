<script lang="ts">
  // Every modal dialog's frame: the scrim (`--scrim`, a click on it closes), one place on screen (near the top, or
  // centred for the big ones), Escape and a phone's Back close it, Tab stays inside, and the focus goes back where it
  // was when it closes (lib/focus-return.ts). The dialog's own look is its content's.
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import { closable } from "../lib/back";
  import { holdFocus, trapTab } from "../lib/focus-return";

  let { label, descriptionId, onclose, center = false, testid, children }: {
    label: string; descriptionId?: string; onclose: () => void;
    /** Centred, for the big ones (a comparison, a plugin's view); near the top otherwise. */
    center?: boolean; testid?: string; children: Snippet;
  } = $props();
  let frame = $state<HTMLDivElement>();
  // Releasing a selection or drag outside the dialog generates a click on
  // the common ancestor (the scrim). Only dismiss a deliberate outside tap.
  let pressedInside = false;

  $effect(() => closable(onclose));
  $effect(() => {
    const back = holdFocus();
    // the content focuses its first field itself; when it does not, the frame takes the keys
    void tick().then(() => { if (frame && !frame.contains(document.activeElement)) frame.focus(); });
    return back;
  });
  function onkeydown(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onclose(); }
    else if (frame) trapTab(e, frame);
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="scrim" class:center
  onpointerdowncapture={e => { pressedInside = e.target !== e.currentTarget; }}
  onclick={e => { if (!pressedInside && e.target === e.currentTarget) onclose(); }}>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="frame" role="dialog" aria-modal="true" aria-label={label} aria-describedby={descriptionId} data-testid={testid} tabindex="-1" bind:this={frame}
    onclick={(e) => e.stopPropagation()} {onkeydown}>
    {@render children()}
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 100; background: var(--scrim); display: grid; grid-template-columns: minmax(0, 1fr); place-items: start center; padding: clamp(16px, 12vh, 128px) 16px 16px; overflow: auto; overscroll-behavior: contain; }
  .scrim.center { align-items: safe center; padding-top: 16px; }
  /* as wide as the scrim, so a content sized in % (min(1100px, 100%)) has something to measure; only the content
     takes the pointer, the rest of the row is still the scrim */
  .frame { width: 100%; display: flex; justify-content: safe center; outline: none; pointer-events: none; }
  .frame > :global(*) { pointer-events: auto; }
  .frame > :global(.dialog) { max-width: 100%; border-radius: var(--radius-lg); }
  .frame > :global(.dialog .btn) { min-height: var(--action-h); height: auto; overflow-wrap: anywhere; }
  @media (any-pointer: coarse) { .frame > :global(.dialog .btn) { min-height: 44px; } }
  @media (max-width: 480px), (max-height: 480px) { .scrim, .scrim.center { padding: 10px; } }
</style>
