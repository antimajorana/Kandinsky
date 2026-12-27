<script lang="ts">
  import Dialog from "../Dialog.svelte";
  import SidebarShortcuts from "../settings/SidebarShortcuts.svelte";
  import { navigation } from "../../lib/navigation.svelte";
  const close = () => { navigation.customizing = false; };
</script>

<Dialog label="Customize sidebar" center onclose={close}>
  <div class="customize">
    <div class="options"><SidebarShortcuts /></div>
    <footer><button onclick={close}>Done</button></footer>
  </div>
</Dialog>

<style>
  .customize { width: min(440px, 100%); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); }
  .options { padding: 12px 22px 18px; max-height: 65dvh; overflow-y: auto; }
  .options :global(h3) { color: var(--heading); font-size: calc(18px * var(--ui-scale,1)); }
  .options :global(.desc) { padding: 5px 0 8px; line-height: 1.5; color: var(--text-muted); }
  .options :global(.mv) { width: 34px; height: 34px; }
  .options :global(.row) { border-bottom: 1px solid var(--border); }
  .options :global(.on) { min-height: 36px; cursor: pointer; }
  footer { padding: 12px 20px; border-top: 1px solid var(--border); text-align: right; }
  footer button { background: var(--accent); color: var(--accent-fg); font-weight: 600; padding: 9px 22px; border-radius: var(--radius); }
  @media (pointer:coarse) {
    .options :global(.mv) { width: 42px; height: 44px; }
    .options :global(kbd) { display: none; }
  }
</style>
