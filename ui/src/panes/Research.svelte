<script lang="ts">
  import { api } from "../lib/api";
  import { builtinOn } from "../lib/builtin-plugins";
  import { open, type PaneProps } from "../lib/dock";
  import { paneIcon, paneTitle } from "../lib/panes";
  import { folders, nameOf, projectOf, research } from "../lib/research.svelte";
  import { notebookFolder } from "../lib/daybook";
  import Daybook from "../components/research/Daybook.svelte";
  import { reloadOnChange } from "../lib/reload-on-change";
  import { openSettingsAt } from "../lib/settings-nav.svelte";
  import { errText } from "../lib/text";
  import Icon from "../components/Icon.svelte";
  import Journal from "../components/research/Journal.svelte";

  let { spec }: PaneProps<"research"> = $props();
  const writing = $derived(spec.tool === "manuscripts" || spec.tool === "citations");
  const enabled = $derived(!writing || builtinOn("manuscripts"));
  let entry = $state<{ project: string; date: string } | null>(null);
  const shelf = $derived(!spec.tool && !entry);
  const projectFilter = $derived(!!entry || spec.tool === "manuscripts");
  let files = $state.raw<string[]>([]), error = $state("");
  let host = $state<HTMLDivElement>();
  const projects = $derived([...new Set(files.flatMap(f => f.startsWith(notebookFolder) && f.endsWith(".md")
    ? [nameOf(f)] : folders.some(root => f.startsWith(root)) ? [projectOf(f)] : []))].sort());
  const id = $props.id();

  async function refresh() {
    try { files = await api.files({index:true}); error = ""; }
    catch (e) { error = errText(e); }
  }
  // Daybook only needs the journal folders. Load the full source list on demand.
  $effect(() => {
    if (enabled && (projectFilter || spec.tool === "workspaces")) void refresh();
    if (enabled && projectFilter) return reloadOnChange(refresh, {
      host: () => host, wait:350, wants: path => path.startsWith("research/")
    });
  });
</script>

<div class="research-host" class:research-pane={!shelf} bind:this={host} data-testid="research-pane" data-tool={spec.tool || "journal"}>
  {#if shelf}
    <Daybook researchEntry={(project, date) => { entry = { project, date }; host?.scrollTo(0, 0); }}/>
  {:else}
  <div class="content">
    {#if !enabled}
      <p>Manuscripts &amp; citations is off in this vault. Your drafts are still available in Pages.</p>
      <button class="link" onclick={() => openSettingsAt("plugins")}>Open Extensions</button>
    {:else}
      <header>
        {#if entry}
          <button class="link" onclick={() => { entry = null; host?.scrollTo(0, 0); }}><Icon name="arrow-left" size={15}/> Notebooks</button>
        {/if}
        <h1><Icon name={paneIcon(spec)} size={21}/>{entry ? "Research entry" : paneTitle(spec)}</h1>
        {#if writing}
          <button class="link" onclick={() => open({kind:"research", tool:spec.tool === "citations" ? "manuscripts" : "citations"})}>
            {spec.tool === "citations" ? "Manuscripts" : "Citations"} →
          </button>
        {/if}
        {#if projectFilter}
          <label class="project">Project <input type="search" list={id} placeholder="All projects" bind:value={research.project}/></label>
          <datalist {id}>{#each projects as p}<option value={p}></option>{/each}</datalist>
          <button title="Refresh files" aria-label="Refresh files" onclick={refresh}><Icon name="refresh" size={14}/></button>
        {/if}
      </header>
      {#if error}<p role="alert">{error}</p>{/if}
      {#if spec.tool === "vault"}
        {#await import("../components/research/Health.svelte") then page}<page.default/>{/await}
      {:else if spec.tool === "workspaces"}
        {#await import("../components/research/Workspaces.svelte") then page}<page.default {files} {refresh}/>{/await}
      {:else if spec.tool === "manuscripts"}
        {#await import("../plugins/manuscripts/Manuscripts.svelte") then page}<page.default {files} {refresh}/>{/await}
      {:else if spec.tool === "citations"}
        {#await import("../plugins/manuscripts/Citations.svelte") then page}<page.default/>{/await}
      {:else if entry}
        <Journal {files} {refresh} start={entry}/>
      {/if}
    {/if}
  </div>
  {/if}
</div>

<style>
  .research-host {height:100%;overflow:auto;container-type:inline-size;color:var(--text);background:var(--bg);font:calc(13px * var(--ui-scale,1))/1.55 var(--font-ui)}
  .content {max-width:1080px;padding:clamp(16px,4cqw,42px);margin:0 auto}
  header,h1,.project,.research-pane :global(.row) {display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  h1 {margin:0 auto 0 0;font:var(--journal-title);letter-spacing:-.03em;color:var(--heading)}
  h1 :global(.icon) {padding: 7px; width: 34px!important; height: 34px!important; border-radius: var(--radius-lg); background: var(--accent-soft); color: var(--accent-strong)}
  .project {color:var(--text-muted);font-size:12px}
  .project input {width:210px}
  header {margin-bottom:18px;padding-bottom:12px;border-bottom:1px solid var(--border)}
  :global(.shell.phone:has(.phone-top)) h1 {position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  :global(.shell.phone) .project {flex:1}
  :global(.shell.phone) .project input {flex:1}
  .research-pane :global(h2) {margin:0;color:var(--heading);font:var(--journal-section);letter-spacing:-.02em}
  .research-pane :global(h3) {font-size:14px;color:var(--heading);margin:0}
  .research-pane :global(p) {margin:0;color:var(--text-muted);overflow-wrap:anywhere}
  .research-pane :global(small) {font-size:12px;color:var(--text-muted);overflow-wrap:anywhere}
  .research-pane :global(.stack) {display:grid;align-content:start;gap:14px;min-width:0}
  .research-pane :global(.split) {display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:30px}
  .research-pane :global(:where(.box)) {border:1px solid var(--border);border-radius:var(--radius);padding:16px;background:var(--bg-elev)}
  .research-pane :global(.item) {display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 0;overflow-wrap:anywhere;border-bottom:1px solid var(--border)}
  .research-pane :global(.grow) {flex:1;min-width:min(100%,140px)}
  .research-pane :global(.field) {display:grid;gap:5px;color:var(--text-muted);font-size:12px;min-width:0}
  .research-pane :global(:where(input:not([type=checkbox]), select, textarea)) {min-width:0;max-width:100%;box-sizing:border-box;font:inherit;font-size:13px;border:1px solid var(--border-strong);color:var(--text);background:var(--bg);padding:7px 10px;border-radius:var(--radius-sm)}
  .research-pane :global(textarea) {resize:vertical;min-height:58px;line-height:1.55}
  .research-pane :global(:where(button)) {padding:6px 10px;border-radius:var(--radius-sm);font-size:13px;overflow-wrap:anywhere;white-space:normal}
  .research-pane :global(button:hover:not(:disabled)) {background:var(--bg-hover)}
  .research-pane :global(button:disabled) {opacity:.5;cursor:default}
  .research-pane :global(:where(button.primary)) {background:var(--accent);color:var(--accent-fg);font-weight:600}
  .research-pane :global(button.primary:hover:not(:disabled)) {background:var(--accent);filter:brightness(.92)}
  .research-pane :global(.link) {text-align:left;color:var(--link);padding:0}
  .research-pane :global(.tag) {color:var(--accent);background:var(--accent-soft);font-size:12px;padding:3px 7px;border-radius:var(--radius-sm)}
  .research-pane :global([role=alert]) {color:var(--red)}
  .research-pane :global(summary) {cursor:pointer;font-weight:550}
  @container (max-width:700px) {
    .research-pane :global(.split) {grid-template-columns:1fr;gap:20px}
    .project {gap:6px}
    .project input {width:clamp(90px,31cqw,150px)}
    header {gap:6px; margin-bottom:10px}
    .project input { min-height: 42px; font-size: 16px; }
    header button {padding:6px}
  }
</style>
