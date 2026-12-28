<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../../lib/api";
  import type { MovePreview } from "../../lib/materials";
  import { basename, dirOf } from "../../lib/paths";
  import { errReason } from "../../lib/text";
  import { vaultFiles, vaultReady } from "../../lib/vault";

  let { path, busy, onmove, oncancel }: {
    path: string; busy: boolean; onmove: (from: string, to: string) => Promise<void>; oncancel: () => void;
  } = $props();

  let dest = $state("");
  let folders = $state<string[]>([]);
  let preview = $state<MovePreview>();
  let error = $state("");
  let dir = $derived(dest.trim().replace(/^\/+|\/+$/g, ""));
  let target = $derived((dir ? dir + "/" : "") + basename(path));
  let same = $derived(target === path);
  const id = $props.id();

  // Include empty sibling folders along with the live index. A typed folder can be new.
  onMount(async () => {
    await vaultReady();
    const found = new Set<string>(["/"]);
    for (const file of vaultFiles()) {
      if (file.startsWith(".")) continue;
      for (let folder = dirOf(file); folder && !found.has(folder); folder = dirOf(folder)) found.add(folder);
    }
    for (const parent of new Set(["", dirOf(path), dirOf(dirOf(path))])) {
      for (const entry of await api.tree(parent).catch(() => [])) if (entry.kind === "dir" && !entry.ignored) found.add(entry.path);
    }
    folders = [...found].filter(p => p !== (dirOf(path) || "/")).sort();
  });

  function reason(e: unknown) {
    return e instanceof ApiError && e.status === 409
      ? "This folder already contains " + basename(path) + ". Choose a different folder."
      : errReason(e);
  }

  $effect(() => {
    const from = path, to = target;
    error = "";
    preview = undefined;
    if (same || !dest.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      void api.movePreview(from, to).then(p => { if (active) preview = p; }, e => { if (active) error = reason(e); });
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  });

  let checking = $state(false);
  async function commit() {
    if (!preview || checking || busy) return;
    checking = true;
    try {
      const current = await api.movePreview(path, target);
      if (JSON.stringify(current) !== JSON.stringify(preview)) {
        preview = current;
        error = "Links have changed. Check the updated preview before moving.";
        return;
      }
      await onmove(path, target);
    } catch (e) { error = reason(e); }
    finally { checking = false; }
  }
</script>

<form onsubmit={e => { e.preventDefault(); void commit(); }}>
  <label for={id}>Destination folder</label>
  <input {id} list={id + "-folders"} placeholder="Folder path or / for vault root" spellcheck="false" disabled={busy || checking} bind:value={dest}/>
  <datalist id={id + "-folders"}>{#each folders as folder}<option value={folder}></option>{/each}</datalist>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if dest.trim() && same}
    <p>Already in this folder.</p>
  {:else if preview}
    <p>Move to <strong>{target}</strong></p>
    {#if preview.links}
      <p>{preview.links} {preview.links === 1 ? "link" : "links"} in {preview.notes.length} {preview.notes.length === 1 ? "note" : "notes"} will be updated to keep the same targets.</p>
      {#each preview.samples as sample}
        <div class="sample"><small>{sample.note}</small><code>{sample.from} → {sample.to}</code></div>
      {/each}
      {#if preview.links > preview.samples.length}<small>Showing the first {preview.samples.length} changes.</small>{/if}
    {:else}
      <p>No indexed links need updating.</p>
    {/if}
  {:else if dest && !error}
    <p>Checking links…</p>
  {/if}
  <div class="actions">
    <button class="btn primary" disabled={!preview || busy || checking}>Move file</button>
    <button class="btn" type="button" disabled={busy || checking} onclick={oncancel}>Cancel</button>
  </div>
</form>

<style>
  form { border-top: 1px solid var(--border); padding-top: 12px; }
  label, strong { font-weight: 550; }
  input { display: block; width: 100%; box-sizing: border-box; padding: 8px; border-radius: var(--radius); margin-top: 6px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font: inherit; }
  .sample { padding: 7px 0; border-top: 1px solid var(--border); }
  small { font-size: 12px; color: var(--text-muted); }
  code { display: block; color: var(--journal-green); white-space: normal; font-size: 12px; }
  .actions { display: flex; align-items: center; gap: 7px; margin-top: 16px; }
  [role=alert] { color: var(--red); }
</style>
