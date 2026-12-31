<script lang="ts">
  // The `vaults` block: a way into one's own vault from a page — the first screen of a fresh Kandinsky (the desktop's
  // Welcome vault) carries it. Making, opening and switching go through lib/vaults.ts, as the vault switcher does.
  import { onMount } from "svelte";
  import Icon from "../Icon.svelte";
  import { api } from "../../lib/api";
  import { openPath } from "../../lib/dock";
  import { errText } from "../../lib/text";
  import { askFolder, askServer, chooseVault, folderNotice, vaultListing } from "../../lib/vaults";

  let { sample = false }: { sample?: boolean } = $props();
  /** null while asking; false: this core keeps no vault list (`kandinsky serve` of one folder) — nothing to switch to. */
  let manage = $state<boolean | null>(null);
  let others = $state(0);
  let current = $state("");
  let failed = $state(false);
  let busy = $state(false);
  let sampleError = $state("");

  async function load() {
    failed = false;
    try {
      const { manage: available, entries } = await vaultListing();
      manage = available;
      current = entries.find(e => e.current && e.kind === "folder")?.name ?? "";
      others = entries.filter(e => !e.current && !e.missing).length;
    } catch { failed = true; }
  }
  onMount(() => { void load(); });

  // Only the desktop Welcome template opts in. A second visit must preserve any edits to the sample.
  const samplePath = "Weekend walk.md";
  async function tryNote() {
    if (busy) return;
    busy = true;
    sampleError = "";
    try {
      await api.createFile(samplePath, `# Weekend walk

Meet by the river at ten. Take the path past the old mill and stop for a picnic.

- [x] Pick a route
- [ ] Pack lunch
- [ ] Bring a camera

## What I noticed

Write a few lines here. Try ticking a box above, then find this note again with #weekend.
`);
      openPath(samplePath);
    } catch (e) { sampleError = errText(e); }
    finally { busy = false; }
  }
</script>

<section class="vaults-block" data-testid="vaults-block" aria-label="Vaults">
  {#if failed}
    <div class="row"><span role="alert">Couldn’t load your vaults.</span><button class="btn" onclick={load}>Try again</button></div>
  {:else if manage === false}
    <p class="muted">Open the desktop app to choose a folder on your computer.</p>
  {:else}
    <p>A vault is a folder of notes. Start with an empty folder or open a copy of your existing notes.</p>
    <div class="row">
      <button class="btn primary" disabled={!manage || busy} onclick={() => void askFolder(true)}><Icon name="plus" size={14} /> New vault…</button>
      <button class="btn" disabled={!manage || busy} onclick={() => void askFolder(false)}><Icon name="folder-open" size={14} /> Open a folder…</button>
      {#if others}<button class="btn btn-ghost" onclick={() => void chooseVault()}><Icon name="folder" size={14} /> Your vaults ({others})…</button>{/if}
    </div>
    <p class="muted">{folderNotice}</p>
    {#if sample && current}
      <div class="row sample">
        <button class="btn btn-ghost" disabled={busy} onclick={tryNote}><Icon name="file-text" size={14} /> Try a sample note</button>
        <span class="muted">Saves “Weekend walk” in {current}.</span>
      </div>
      {#if sampleError}<p role="alert">Couldn’t open the sample note. {sampleError}</p>{/if}
    {/if}
    <details>
      <summary>More options</summary>
      <button class="btn btn-ghost" disabled={!manage || busy} onclick={askServer}><Icon name="server" size={14} /> Connect to a server…</button>
    </details>
  {/if}
</section>

<style>
  .vaults-block { display: flex; flex-direction: column; gap: 12px; line-height: 1.5; overflow-wrap: anywhere; }
  p { margin: 0; }
  .row { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .btn { display: inline-flex; align-items: center; gap: 6px; }
  .muted, summary { color: var(--text-muted); font-size: calc(13px * var(--ui-scale, 1)); }
  .sample { padding-top: 12px; border-top: 1px solid var(--border); }
  summary { cursor: pointer; min-height: 24px; width: fit-content; }
  summary:hover, summary:focus-visible { color: var(--text); }
  details .btn { margin-top: 6px; }
</style>
