<script lang="ts">
  import { indexProgress, refreshVault } from "../lib/vault";

  // Ordinary listings finish before the indicator is needed. A batch update
  // changes the counts but mustn't restart the delay.
  const busy = $derived(!!$indexProgress && $indexProgress !== "failed");
  let visible = $state(false);
  $effect(() => {
    if (!busy) { visible = false; return; }
    const timer = setTimeout(() => { visible = true; }, 650);
    return () => clearTimeout(timer);
  });
</script>

{#if $indexProgress === "failed"}
  <div class="index failed" data-testid="index-progress">
    <span role="status">Couldn’t update file links.</span>
    <button class="btn" onclick={() => void refreshVault()}>Retry</button>
  </div>
{:else if visible && $indexProgress}
  <div class="index" data-testid="index-progress">
    <span role="status">Indexing file links…</span>
    {#if $indexProgress.total}
      <progress aria-label="Files indexed" value={$indexProgress.done} max={$indexProgress.total}></progress>
      <span>{$indexProgress.done.toLocaleString()} / {$indexProgress.total.toLocaleString()}</span>
    {:else}
      <progress aria-label="Listing files"></progress>
    {/if}
  </div>
{/if}

<style>
  .index {
    position: fixed; bottom: calc(3rem + env(safe-area-inset-bottom)); right: 12px; z-index: 20;
    display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-width: calc(100vw - 24px);
    background: var(--bg-app); color: var(--text-muted); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 13px; font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .failed { pointer-events: auto; }
  progress { height: 6px; width: 60px; accent-color: var(--accent); }
</style>
