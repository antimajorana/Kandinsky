<script lang="ts">
  // The four places keep the same marks when reordered or moved to the phone.
  import type { AppTile } from "../lib/apps.svelte";
  import Icon from "./Icon.svelte";
  let { place, size = 20 }: { place: AppTile; size?: number } = $props();
  const illustrated = $derived(["home", "research", "calendar", "library"].includes(place.key));
</script>

<span class="place-icon" class:illustrated style:width={size + "px"} style:height={size + "px"} aria-hidden="true">
  {#if illustrated}
    <svg class="print" viewBox="0 0 24 24" fill="none">
      {#if place.key === "home"}
        <path d="M3 11 12 3l9 8v9H3z" fill="var(--k-green)"/>
        <path d="M12 3 3 11h18z" fill="var(--k-red)"/>
        <path d="M10 20v-5a2 2 0 0 1 4 0v5" fill="var(--k-cloth)"/>
      {:else if place.key === "research"}
        <rect x="4" y="2" width="16" height="20" rx="2" fill="var(--k-sky)"/>
        <path d="M7.5 2v20" stroke="var(--k-cloth)"/>
        <circle cx="13.5" cy="9" r="3.5" fill="var(--k-orange)"/>
        <path d="M10 16h7" stroke="var(--k-cloth)" stroke-width="1.5"/>
      {:else if place.key === "calendar"}
        <rect x="3" y="5" width="18" height="16" rx="2" fill="var(--k-cloth)" stroke="var(--k-red)" stroke-width="1.5"/>
        <path d="M3 5h18v5H3z" fill="var(--k-red)"/>
        <path d="M7 3v4m10-4v4" stroke="var(--k-ink)" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M7 14h2m2 0h2m2 0h2M7 17h2m2 0h2" stroke="var(--k-green)" stroke-width="1.6"/>
      {:else}
        <path d="M3 4h5v17H3z" fill="var(--k-green)"/>
        <path d="M9 2h4v19H9z" fill="var(--k-orange)"/>
        <path d="m14 7 4-1 4 14-4 1z" fill="var(--k-red)"/>
        <path d="M4 8h3m-3 9h3m3-2h2m5-4 2-.6" stroke="var(--k-cloth)" stroke-width="1.5"/>
      {/if}
    </svg>
  {/if}
  <span class="line"><Icon name={place.icon} size={size - 2}/></span>
</span>

<style>
  .place-icon,.line {display:grid;place-items:center;flex:none}
  .print {width:100%;height:100%}
  .illustrated .line {display:none}
  :global(html:is(.eink,[data-contrast=high])) .illustrated .line {display:grid}
  :global(html:is(.eink,[data-contrast=high])) .print {display:none}
  @media (forced-colors: active) {
    .illustrated .line {display:grid}
    .print {display:none}
  }
</style>
