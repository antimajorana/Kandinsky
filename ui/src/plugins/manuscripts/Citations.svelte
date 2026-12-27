<script lang="ts">
  import { onMount } from "svelte";
  import { api } from "../../lib/api";
  import type { Paper } from "../../lib/gen/Paper";
  import { openPaperWorkflowModal } from "../../lib/paper-modals.svelte";
  import { openReadingNote } from "../../lib/papers";
  import { plugins, pluginOn } from "../../lib/plugins.svelte";
  import { openSettingsAt } from "../../lib/settings-nav.svelte";
  import { errText } from "../../lib/text";
  import { lookup, savedPaper, suggestions, type Lookup, type Hit } from "./citations";

  let kind = $state<Lookup>("network"), query = $state(""), selected = $state("");
  let library = $state.raw<Paper[]>([]), libraryError = $state(""), error = $state(""), busy = $state(false);
  let result = $state.raw<{kind: Lookup; query: string; rows: Hit[]}>();
  const ready = $derived(plugins.list.some(p => p.id === "catalog-papers" && pluginOn(p)));
  const selectedPaper = $derived(library.find(p => p.key === selected));
  const picks = $derived(result ? suggestions(result.rows,result.query,library) : []);
  const labels = {reference:"References", related:"Related papers", seed:"Selected work", citing:"Cited by", revision:"Observed versions"};
  const groups = ["citing","reference","related"] as const;
  const link = (h:Hit) => h.arxiv ? "https://arxiv.org/abs/" + h.arxiv + (h.version || "") : "https://openalex.org/" + h.id;

  async function reload() {
    try { library = await api.refs(); libraryError = ""; }
    catch (e) { libraryError = errText(e); }
  }
  onMount(() => {
    if (ready) void reload();
    window.addEventListener("kandinsky:papers-changed",reload);
    return () => window.removeEventListener("kandinsky:papers-changed",reload);
  });
  function usePaper() {
    if (selectedPaper) query = kind === "revision" ? selectedPaper.arxiv || "" :
      selectedPaper.doi || (selectedPaper.arxiv ? "10.48550/arXiv." + selectedPaper.arxiv.replace(/v\d+$/,"") : "");
  }
  async function search(type: Lookup, id: string) {
    if (busy || !id.trim()) return;
    busy = true;
    error = "";
    query = id.trim();
    kind = type;
    try { result = {kind:type, query, rows:await lookup(type,query)}; }
    catch (e) { error = errText(e); }
    finally { busy = false; }
  }
</script>

{#snippet paper(h:Hit)}
  {@const existing = savedPaper(h,library)}
  <div class="item">
    <div class="grow">
      <small>{h.version || labels[h.edge]} · {h.date ?? "Undated"}{h.retracted ? " · Retracted" : ""}</small><br/>
      <a href={link(h)} rel="noopener noreferrer" target="_blank">{h.title}</a>
      <p>{h.authors.slice(0,3).join(" · ")}</p>
    </div>
    {#if existing}<button class="link" onclick={() => openReadingNote(existing.key)}>[[{existing.key}]]</button>
    {:else}<button onclick={() => openPaperWorkflowModal("add",h.arxiv ? h.arxiv + (h.version || "") : h.doi || h.title)}>Add to library</button>{/if}
    {#if h.edge !== "seed" && h.id.startsWith("W")}<button disabled={busy} onclick={() => { selected = ""; void search("network",h.id); }}>Explore citations</button>{/if}
  </div>
{/snippet}

<div class="stack">
  {#if !ready}
    <p>Enable Catalog · Science 0.8.0 or later for online lookups. <button class="link" onclick={() => openSettingsAt("plugins")}>Open Extensions</button></p>
  {:else}
    <form class="stack" onsubmit={e => { e.preventDefault(); void search(kind,query); }}>
      {#if library.length}
        <select aria-label="Library paper" disabled={busy} bind:value={selected} onchange={e => { selected = e.currentTarget.value; usePaper(); }}>
          <option value="">Choose a paper in your library…</option>
          {#each library as p}<option value={p.key}>{p.title}</option>{/each}
        </select>
      {/if}
      <div class="row">
        <select aria-label="Lookup type" disabled={busy} bind:value={kind} onchange={e => { kind = e.currentTarget.value as Lookup; query = ""; usePaper(); }}>
          <option value="network">Citation network</option><option value="revision">arXiv versions</option>
        </select>
        <input class="grow" aria-label="Paper identifier" required disabled={busy} maxlength="300" bind:value={query}
          placeholder={kind === "network" ? "DOI or OpenAlex work ID" : "arXiv ID or URL"} oninput={() => selected = ""}/>
        <button class="primary" disabled={busy || !query.trim()}>{busy ? "Looking up…" : "Look up"}</button>
      </div>
      <small>{kind === "network" ? "Look up this identifier on OpenAlex. Results stay in this tab." : "Check the latest version on arXiv. Versions you see are saved in this vault."}</small>
    </form>
    {#if libraryError || error}<p role="alert">{error || libraryError}</p>{/if}
    {#if result?.kind === "revision"}
      <h2>Observed versions · {result.rows.length}</h2>
      {#each result.rows as h}{@render paper(h)}{/each}
    {:else if result}
      {@const seed = result.rows.find(h => h.edge === "seed")}
      {#if seed}<div class="box">{@render paper(seed)}</div>{/if}
      <div class="network">
        {#each groups as edge}
          {@const group = result.rows.filter(h => h.edge === edge)}
          <div class="box">
            <h3>{labels[edge]} · {group.length}</h3>
            {#each group.slice(0,4) as h}<a target="_blank" rel="noopener noreferrer" href={link(h)}>{h.title}</a>{/each}
          </div>
        {/each}
      </div>
      <small>Sample of up to 25 citing works, 15 references and 10 related papers. Related papers may have no direct citation.</small>
      {#if picks.length}
        <h2>Suggested reading</h2>
        {#each picks.slice(0,5) as pick}<div><small class="tag">{pick.reason}</small>{@render paper(pick.hit)}</div>{/each}
      {/if}
      <details><summary>All connections</summary>
        {#each result.rows.filter(h => h.edge !== "seed") as h}{@render paper(h)}{/each}
      </details>
    {/if}
  {/if}
</div>

<style>
  a {color:var(--link);font-weight:550;overflow-wrap:anywhere}
  .network {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
  .network a {display:block;margin-top:8px;font-size:12px}
  @container(max-width:680px) {.network {grid-template-columns:1fr}}
</style>
