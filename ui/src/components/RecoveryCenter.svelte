<script lang="ts">
  import { onMount, tick } from "svelte";
  import Dialog from "./Dialog.svelte";
  import { api, apiBase } from "../lib/api";
  import { desktopApp } from "../lib/web-links";
  import { guest } from "../lib/guest.svelte";
  import Backups from "./Backups.svelte";
  import { context } from "../lib/context.svelte";
  import { recentFiles } from "../lib/recent";
  import { isNote, resolveInVault } from "../lib/paths";
  import { Newest } from "../lib/newest";
  import { openPageHistory } from "../lib/page-history.svelte";
  import { drafts, saveDraftCopy } from "../lib/recovery-center";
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
  let preview = $state<HTMLTextAreaElement>();
  let reviewButton: HTMLButtonElement | undefined;
  let error = $state(""), busy = $state(false), loading = $state(true);
  let query = $state(""), finding = $state(false), lookupError = $state("");
  let matches = $state.raw<string[]>([]);
  const search = new Newest(140);
  const recent = $derived([...new Set([context.active?.path ?? "", ...recentFiles()])].filter(isNote));
  const candidates = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return recent.slice(0, 3);
    const known = [...recent, ...files.map(f => f.path)].filter(p => p.toLowerCase().includes(q));
    return [...new Set([...known, ...matches])].slice(0, 6);
  });
  $effect(() => {
    const q = query.trim();
    matches = [];
    lookupError = "";
    finding = !!q && !draft;
    if (!q || draft) return;
    search.run(async still => {
      try {
        const found = await api.search(q, { names:true });
        if (still()) matches = found.files.filter(isNote);
      } catch (e) {
        if (still()) lookupError = errText(e);
      } finally {
        if (still()) finding = false;
      }
    });
    return () => search.stop();
  });
  // A deleted note's last path can still have local snapshots.
  const exactPath = $derived.by(() => {
    const p = query.trim();
    return isNote(p) && resolveInVault(p) === p && !/[\\:\0]/.test(p) && !candidates.includes(p) ? p : "";
  });
  function history(path: string) {
    if (busy) return;
    onclose();
    openPageHistory(path);
  }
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
  const browse = ({path,file}: {path:string;file:string}, button: HTMLButtonElement) => run(async () => {
    const text = (await api.file(file)).text;
    if (!text) throw Error("This draft was cleared. Refresh to see the remaining drafts.");
    reviewButton = button;
    draft = {path, text};
    await tick();
    preview?.focus();
  });
  async function back() {
    draft = undefined;
    error = "";
    await tick();
    reviewButton?.focus();
  }
  const save = () => run(async () => {
    if (!draft) return;
    const dest = await saveDraftCopy(draft.path, draft.text);
    onclose();
    openPath(dest);
    toast("Saved a copy", dest);
  });
</script>

<Dialog center label="Recovery Center" onclose={() => { if (!busy) onclose(); }}>
  <section class="dialog">
    <header>
      <h2>Recovery Center</h2>
      <button class="btn btn-ghost" disabled={busy} onclick={onclose}>Close</button>
    </header>
    <div class="body scroll">
      {#if error}<div role="alert">{error} <button class="btn" disabled={busy} onclick={load}>Refresh</button></div>{/if}
      {#if loading}<p role="status">Looking for recovery copies…</p>
      {:else}
        {#if draft}
          <h3>{draft.path}</h3>
          <textarea aria-label="Draft preview" bind:this={preview} readonly value={draft.text}></textarea>
          <p>Save a new file in Recovered. Both the original and the draft stay in place.</p>
          <footer>
            <button class="btn" disabled={busy} onclick={back}>Back</button>
            <button class="btn" disabled={busy} onclick={() => run(async () => {
              await navigator.clipboard.writeText(draft!.text);
              toast("Draft copied");
            })}>Copy text</button>
            <button class="btn primary" disabled={busy} onclick={save}>Save a copy</button>
          </footer>
        {/if}
        <!-- Preserve the disclosure states and the reviewed row while previewing a draft. -->
        <div hidden={!!draft}>
          <div class="drafts">
            <h3>Unsaved drafts</h3>
            {#if !error || files.length}<small>{files.length || "None"}</small>{/if}
          </div>
          {#each files as file (file.file)}
            <div class="entry">
              <div>{file.path}{#if file.slot > 1} · Draft {file.slot}{/if}{#if file.time}<small>{new Date(file.time).toLocaleString()}</small>{/if}</div>
              <button class="btn btn-ghost" disabled={busy} onclick={(e) => browse(file, e.currentTarget)}>Review</button>
            </div>
          {/each}
          <h3 class="versions">File versions</h3>
          <p>Find a note or page to compare versions. For a deleted file, use its previous path.</p>
          <input type="search" bind:value={query} aria-label="Find file versions" placeholder="Find a note or page…" />
          {#each candidates as path (path)}
            <button type="button" class="file" disabled={busy} onclick={() => history(path)}>
              <span>{path}</span><span>Versions</span>
            </button>
          {/each}
          {#if finding}
            <small role="status">Finding files…</small>
          {:else if exactPath}
            <button type="button" class="file" disabled={busy} onclick={() => history(exactPath)}>
              <span>{exactPath}</span><span>Check history</span>
            </button>
          {:else if query.trim() && !candidates.length && !lookupError}
            <small role="status">No matching notes or pages.</small>
          {/if}
          {#if lookupError}<small role="alert">{lookupError}</small>{/if}
          {#if desktopApp && !guest.info && !/^(?:https?:|\/remote\/)/.test(apiBase())}
            <Backups />
          {/if}
          <details>
            <summary>Earlier layouts{#if layouts.length}<span>{layouts.length}</span>{/if}</summary>
            {#if layouts.length}
              <p>Restore tabs, groups and splits. Files stay unchanged. Terminal and plugin tabs are excluded.</p>
            {/if}
            {#each layouts as item}
              <div class="entry">
                <div>{new Date(item.record.updatedAt).toLocaleString()} · {item.count} {item.count === 1 ? "tab" : "tabs"}
                  <small>{item.paths.slice(0,3).join(" · ")}{item.paths.length>3 ? " …" : ""}</small>
                </div>
                <button class="btn btn-ghost" disabled={busy} onclick={() => run(async () => { await restoreSnapshot(item.record); onclose(); })}>Restore layout</button>
              </div>
            {:else}
              {#if !error}
                <p>{settings.config?.ui.restore_layout === false ? "Enable layout restoration to keep automatic snapshots." : "Your previous layouts will appear here as you open and close files."}</p>
              {/if}
            {/each}
          </details>
        </div>
      {/if}
    </div>
  </section>
</Dialog>

<style>
  section {
    display:flex; flex-direction:column; width:min(560px, 100%); max-height:min(85dvh, 760px);
    background:var(--bg-elev); color:var(--text); border:1px solid var(--border);
    border-radius:var(--radius-lg); box-shadow:var(--shadow-pop); overflow:hidden;
    font-size:calc(13px * var(--ui-scale, 1));
  }
  .body { padding:0 20px 10px; overflow:auto; overscroll-behavior:contain; }
  input, textarea { font:inherit; width:100%; margin:6px 0; border-radius:var(--radius); background:var(--bg); border:1px solid var(--border-strong); color:var(--text); padding:8px 10px; }
  .file { display:flex; text-align:start; gap:12px; align-items:center; justify-content:space-between; width:100%; padding:8px; border-radius:var(--radius); }
  .file:hover, .file:focus-visible { background:var(--bg-hover); }
  .file span:first-child { overflow-wrap:anywhere; min-width:0; }
  .file span:last-child { color:var(--accent-strong); flex-shrink:0; }
  header, footer, .drafts, .entry { display:flex; gap:10px; align-items:center; justify-content:space-between; }
  header { padding:14px 20px 10px; }
  .drafts { padding:8px 0; }
  .versions { border-top:1px solid var(--border); padding-top:14px; }
  footer { justify-content:flex-end; flex-wrap:wrap; margin:14px 0 6px; }
  .entry { padding:10px 0; border-top:1px solid var(--border); }
  .entry > div, h2, h3 { min-width:0; overflow-wrap:anywhere; }
  button { flex-shrink:0; max-width:100%; }
  h2 { font-size:1.42em; letter-spacing:-.02em; margin:0; color:var(--heading); }
  h3 { font-size:1.04em; font-weight:600; margin:0; color:var(--heading); }
  p, small { display:block; font-size:1em; color:var(--text-muted); line-height:1.5; }
  p { margin:5px 0; }
  textarea { min-height:32dvh; resize:vertical; }
  section :global(details) { border-top:1px solid var(--border); margin-top:10px; }
  section :global(details + details) { margin-top:0; }
  section :global(details[open]) { padding-bottom:12px; }
  section :global(summary) { cursor:pointer; padding:12px 0; font-weight:600; color:var(--heading); }
  section :global(summary:hover) { color:var(--accent-strong); }
  summary span { color:var(--text-muted); font-weight:400; margin-inline-start:8px; }
  [role="alert"] { color:var(--red); }
  @media (max-width:480px) {
    section { max-height:calc(100dvh - 26px); }
    header { padding:10px 14px; }
    .body { padding:0 14px 8px; }
    .file, .entry { flex-wrap:wrap; }
  }
  @media (any-pointer:coarse) {
    .file, input { min-height:44px; }
  }
</style>
