<script lang="ts">
  import { onMount } from "svelte";
  import Dialog from "./Dialog.svelte";
  import { api } from "../lib/api";
  import { drafts, saveDraftCopy } from "../lib/recovery-center";
  import { recoveryPath } from "../lib/recovery";
  import { snapshots } from "../lib/layout-history";
  import { restoreSnapshot } from "../lib/workspaces";
  import { settings } from "../lib/settings.svelte";
  import { openPath } from "../lib/dock";
  import { errText } from "../lib/text";
  import { toast } from "../lib/state.svelte";

  let { onclose }: { onclose: () => void } = $props();
  let files = $state.raw<Awaited<ReturnType<typeof drafts>>>([]);
  let layouts = $state.raw<Awaited<ReturnType<typeof snapshots>>>([]);
  let draft = $state.raw<{path:string; text:string}>();
  let error = $state(""), busy = $state(false), loading = $state(true);
  async function load() {
    loading = true;
    error = "";
    const [a,b] = await Promise.allSettled([drafts(),snapshots()]);
    if (a.status === "fulfilled") files = a.value;
    else error = "Could not read drafts. " + errText(a.reason);
    if (b.status === "fulfilled") layouts = b.value;
    else error += " Could not read layout history. " + errText(b.reason);
    loading = false;
  }
  onMount(() => { void load(); });
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = "";
    try { await fn(); } catch(e) { error = errText(e); }
    finally { busy = false; }
  }
  const browse = (path:string) => run(async () => { draft = {path, text:(await api.file(recoveryPath(path))).text}; });
  const save = () => run(async () => {
    if (!draft) return;
    const dest = await saveDraftCopy(draft.path, draft.text);
    onclose();
    openPath(dest);
    toast("Saved a copy", dest);
  });
</script>

<Dialog center label="Recovery Center" onclose={() => { if (!busy) onclose(); }}>
  <section>
    <header>
      <h2>Recovery Center</h2>
      <button class="btn btn-ghost" disabled={busy} onclick={onclose}>Close</button>
    </header>
    {#if error}<div role="alert">{error} <button class="btn" disabled={busy} onclick={load}>Refresh</button></div>{/if}
    {#if loading}<p role="status">Looking for recovery copies…</p>
    {:else if draft}
      <h3>{draft.path}</h3>
      <textarea aria-label="Draft preview" readonly value={draft.text}></textarea>
      <p>Save a new file in Recovered. Both the original and the draft stay in place.</p>
      <footer>
        <button class="btn" disabled={busy} onclick={() => { draft = undefined; error = ""; }}>Back</button>
        <button class="btn" disabled={busy} onclick={() => run(async () => {
          await navigator.clipboard.writeText(draft!.text);
          toast("Draft copied");
        })}>Copy text</button>
        <button class="btn primary" disabled={busy} onclick={save}>Save a copy</button>
      </footer>
    {:else}
      <h3>Unsaved drafts</h3>
      {#each files as file}
        <div class="entry">
          <div>{file.path}{#if file.time}<small>{new Date(file.time).toLocaleString()}</small>{/if}</div>
          <button class="btn" disabled={busy} onclick={() => browse(file.path)}>Review</button>
        </div>
      {:else}{#if !error}
        <p>No unsaved drafts. For older edits, open a note and choose Version history.</p>{/if}
      {/each}
      <h3>Earlier layouts</h3>
      <p>Restore tabs, groups and splits. Your files stay as they are. Terminal and plugin tabs are excluded.</p>
      {#each layouts as item}
        <div class="entry">
          <div>{new Date(item.record.updatedAt).toLocaleString()} · {item.count} {item.count === 1 ? "tab" : "tabs"}
            <small>{item.paths.slice(0,3).join(" · ")}{item.paths.length>3 ? " …" : ""}</small>
          </div>
          <button class="btn" disabled={busy} onclick={() => run(async () => { await restoreSnapshot(item.record); onclose(); })}>Restore layout</button>
        </div>
      {:else}{#if !error}
        <p>{settings.config?.ui.restore_layout === false ? "Enable layout restoration to keep automatic snapshots." : "Your previous layouts will appear here as you open and close files."}</p>{/if}
      {/each}
    {/if}
  </section>
</Dialog>

<style>
  section { width:min(580px, 92vw); max-height:80dvh; padding:20px; overflow:auto; background:var(--bg-elev); color:var(--text); border-radius:var(--radius-xl); }
  header, footer, .entry { display:flex; gap:10px; align-items:center; justify-content:space-between; }
  footer { justify-content:flex-end; flex-wrap:wrap; }
  .entry { padding:10px 0; border-top:1px solid var(--border); }
  .entry > div, h3 { overflow-wrap:anywhere; }
  button { flex-shrink:0; }
  h2 { font-size:19px; margin:0; }
  h3 { font-size:14px; margin:22px 0 8px; }
  p, small { display:block; font-size:13px; color:var(--text-muted); line-height:1.55; }
  textarea { font:inherit; width:100%; min-height:32dvh; padding:10px; resize:vertical; }
  [role="alert"] { color:var(--red); }
</style>
