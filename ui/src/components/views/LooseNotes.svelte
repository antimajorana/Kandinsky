<script lang="ts">
  // Only list loose notes when asked. Reuse the live path index and the normal
  // move preview. An ordinary note is never treated as a disposable capture.
  import { settings } from "../../lib/settings.svelte";
  import { app, toast } from "../../lib/state.svelte";
  import { api } from "../../lib/api";
  import { dirOf, isNote, shownName } from "../../lib/paths";
  import { isAgentFile } from "../../lib/agent-files";
  import { vaultFiles, vaultReady, onVaultChange } from "../../lib/vault";
  import { editors } from "../../lib/registry";
  import { movedTabs } from "../../lib/gone-files";
  import { openPath } from "../../lib/dock";
  import { exists } from "../../lib/vault-files";
  import MaterialMove from "../bases/MaterialMove.svelte";
  import Icon from "../Icon.svelte";

  let expanded = $state(false);
  let revision = $state(0);
  let ready = $state(false);
  let query = $state("");
  let limit = $state(12);
  let moving = $state("");
  let busy = $state(false);
  $effect(() => {
    if (!expanded) return;
    void vaultReady().then(() => { ready = true; });
    return onVaultChange(() => { revision++; });
  });
  const tidy = (s: string) => s.trim().replace(/^\/+|\/+$/g, "");
  const folder = $derived(tidy(settings.config?.notes.dir ?? "notes"));
  const loose = $derived.by(() => {
    void revision;
    const cfg = settings.config;
    if (!expanded || !ready || !cfg) return [];
    const inbox = tidy(cfg.notes.inbox), templates = tidy(cfg.notes.templates);
    const files: string[] = [];
    for (const p of vaultFiles()) {
      if (p.startsWith(".") || !/\.(md|markdown)$/i.test(p) || !isNote(p)) continue;
      const dir = dirOf(p);
      if (dir && dir !== folder) continue;
      if ((inbox && dir === inbox) || (templates && dir === templates) || p === cfg.home || p === cfg.focus || isAgentFile(p)) continue;
      if (dir === tidy(cfg.log_dir) && /(?:^|\/)\d{4}-\d\d-\d\d\.md$/.test(p)) continue;
      files.push(p);
    }
    return files.sort();
  });
  const needle = $derived(query.trim().toLowerCase());
  const matches = $derived(needle ? loose.filter(p => p.toLowerCase().includes(needle)) : loose);
  async function visit(path: string) {
    if (await exists(path)) openPath(path);
    else toast("Could not open this note", path, "error");
  }
  async function move(from: string, to: string) {
    if (busy) return;
    if ([...editors].some(([id, ed]) => ed.path === from && app.dirty[id])) throw Error("Save this note before moving it.");
    busy = true;
    try {
      const follow = movedTabs(from, to);
      await api.move(from, to);
      moving = "";
      for (const p of follow) openPath(p);
      toast("Note moved", to, "success");
    } finally { busy = false; }
  }
</script>

<details data-loose-notes bind:open={expanded}>
  <summary>Loose notes{#if expanded && ready} · {loose.length}{/if}</summary>
  {#if expanded}
    <p>Markdown notes at the top of your vault{folder ? ` and directly in ${folder}/` : ""}. Move a note to a project folder to file it.</p>
    {#if loose.length || query}
      <input type="search" aria-label="Filter loose notes" placeholder="Find a note…" bind:value={query}
        oninput={() => { limit = 12; moving = ""; }} disabled={busy}/>
    {/if}
    {#each matches.slice(0, limit) as path (path)}
      <div class="loose">
        <button class="note" title={path} onclick={() => void visit(path)}>
          <Icon name="file-text" size={14}/><span>{shownName(path)}</span>
          <small>{dirOf(path) || "Vault root"}</small>
        </button>
        <button class="action" disabled={busy} aria-expanded={moving === path} aria-label={"Move " + path}
          onclick={() => moving = moving === path ? "" : path}>Move…</button>
      </div>
      {#if moving === path}
        <MaterialMove {path} {busy} onmove={move} oncancel={() => moving = ""}/>
      {/if}
    {:else}
      <p>{!ready ? "Looking for notes…" : needle ? "No matching notes." : "No loose notes here."}</p>
    {/each}
    {#if matches.length > limit}<button class="action" onclick={() => limit += 24}>Show more</button>{/if}
  {/if}
</details>

<style>
  details { margin-bottom: 12px; padding: 8px 0 12px; border-bottom: 1px solid var(--border); }
  summary { cursor: pointer; font-weight: 550; color: var(--heading); }
  p, small { color: var(--text-muted); overflow-wrap: anywhere; font-size: .9em; }
  input { width: 100%; margin-bottom: 6px; border: 1px solid var(--border-strong); border-radius: var(--radius); padding: 6px 9px; background: var(--bg); color: var(--text); }
  .loose, .note { display: flex; align-items: center; gap: 8px; }
  .note { min-width: 0; flex: 1; text-align: left; }
  .note span, small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  small { margin-left: auto; max-width: 35%; }
  button { padding: 7px; border-radius: var(--radius); }
  button:hover { background: var(--bg-hover); }
  .action { color: var(--accent-strong); }
</style>
