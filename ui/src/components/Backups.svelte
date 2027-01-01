<script lang="ts">
  import { onMount } from "svelte";
  import { api, ApiError } from "../lib/api";
  import { formatFileSize } from "../lib/attach";
  import { errText } from "../lib/text";

  let status = $state.raw<Awaited<ReturnType<typeof api.backup>>>();
  let error = $state(""), notice = $state(""), busy = $state(false);
  async function run(action?: Parameters<typeof api.backup>[0]) {
    if (busy) return;
    busy = true;
    error = notice = "";
    try {
      const previous = status?.last?.name;
      status = await api.backup(action);
      if (action === "verify") notice = "Verified. The ZIP still matches the saved copy.";
      if ((action === "choose" || action === "run") && previous !== status.last?.name) notice = "Backup saved and verified.";
    } catch (e) {
      if (!action && e instanceof ApiError && [403, 404].includes(e.status)) return;
      error = errText(e);
    } finally { busy = false; }
  }
  onMount(() => { void run(); });
</script>

{#if status || error}
  <details>
    <summary>Vault backups
      {#if status?.failure || error}<span class="problem">Needs attention</span>
      {:else if status?.last}<span>{new Date(status.last.time * 1000).toLocaleDateString()}</span>{/if}
    </summary>
    {#if status}
      <p>Save an unencrypted ZIP outside this vault. It includes saved files and hidden files, excluding links, .git and Kandinsky’s internal folders.</p>
      {#if status.last}
        {@const copy = status.last}
        <p class="location">{status.folder}<br />{copy.name}</p>
        <p>{new Date(copy.time * 1000).toLocaleString()} · {copy.files} {copy.files === 1 ? "file" : "files"} · {formatFileSize(copy.bytes)}</p>
        <div class="actions">
          <button class="btn primary" disabled={busy} onclick={() => run("run")}>Back up now</button>
          <button class="btn" disabled={busy} onclick={() => run("verify")}>Verify ZIP</button>
          <button class="btn" disabled={busy} onclick={() => run("reveal")}>Show in folder</button>
          <button class="btn btn-ghost" disabled={busy} onclick={() => run("choose")}>Change folder…</button>
        </div>
        <label><input type="checkbox" checked={status.daily} disabled={busy} onclick={(e) => {
          e.preventDefault();
          void run(status?.daily ? "disable" : "enable");
        }} /> Back up daily while this vault is running</label>
        <p>Keep seven automatic copies and all manual copies. Choosing another folder starts a new manual backup with daily backups off.</p>
        <p>To restore, extract the ZIP into an empty folder and open it as a separate vault.</p>
      {:else}
        <button class="btn" disabled={busy} onclick={() => run("choose")}>Choose folder and back up…</button>
      {/if}
    {:else}
      <button class="btn" disabled={busy} onclick={() => run()}>Retry</button>
    {/if}
    {#if busy || notice}<p role="status">{busy ? "Checking backups…" : notice}</p>{/if}
    {#if error || status?.failure}<p class="problem" role="alert">{error || status?.failure}</p>{/if}
  </details>
{/if}

<style>
  details { margin-top: 16px; }
  summary { cursor: pointer; font-size: 13px; font-weight: 600; }
  span { font-size: 12px; color: var(--text-muted); font-weight: 400; margin-left: 8px; }
  p { color: var(--text-muted); margin: 7px 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
  .location { color: inherit; }
  .actions, label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; }
  label { font-size: 13px; cursor: pointer; }
  .problem { color: var(--red); }
</style>
