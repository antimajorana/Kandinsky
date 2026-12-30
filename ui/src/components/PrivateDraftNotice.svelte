<script lang="ts">
  import { recoverable, resolveDraft, type Copy, type Draft } from "../lib/private-drafts";
  let {scope, owner, resume, active}: {
    scope:string; owner:string; resume:(body:Draft) => boolean; active:boolean;
  } = $props();

  let copies = $state.raw<Copy[]>([]);
  let pending = $state(false), confirm = $state(false), error = $state(false);
  let generation = 0;
  $effect(() => {
    const current = ++generation;
    copies = [];
    error = false;
    confirm = false;
    pending = false;
    void recoverable(scope).then(list => {
      if (generation === current) copies = list;
    }, () => { if (generation === current) error = true; });
    return () => { ++generation; };
  });
  async function resolve(copy:Copy, keep:boolean) {
    if (pending || active) return;
    const current = generation;
    pending = true;
    try {
      await resolveDraft(copy, owner, keep ? () =>
        current === generation && !active && resume(copy.body) : undefined);
      if (generation === current) copies = copies.filter(r => r !== copy);
    } catch {
      if (generation === current) error = true;
    } finally {
      if (generation === current) { pending = false; confirm = false; }
    }
  }
</script>

{#if !active && error}
  <p role="status">Could not check earlier drafts on this device. Reopen this view to retry.</p>
{:else if !active && copies.length}
  {@const copy = copies[0]}
  <div class="notice" role="group" aria-label="Unsaved draft">
    <span>{confirm ? "Discard this unsaved draft?" : "Draft on this device"} · {new Date(copy.time).toLocaleString()}</span>
    {#if confirm}
      <button type="button" disabled={pending} onclick={() => confirm = false}>Cancel</button>
      <button type="button" disabled={pending} onclick={() => void resolve(copy,false)}>Discard draft</button>
    {:else}
      <button type="button" disabled={pending} onclick={() => void resolve(copy,true)}>Resume</button>
      <button type="button" disabled={pending} onclick={() => confirm = true}>Discard</button>
    {/if}
  </div>
{/if}

<style>
  .notice {display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px 12px;background:var(--bg-hover);border-radius:var(--radius);margin:4px 0}
  span,p {font:13px/1.5 var(--font-ui);color:var(--text-muted);margin-right:auto;overflow-wrap:anywhere}
  button {font:500 13px/1.4 var(--font-ui);color:var(--text);background:var(--bg);border:1px solid var(--border);border-radius:var(--radius);padding:5px 9px;cursor:pointer}
  button:hover {background:var(--bg-elev)}
</style>
