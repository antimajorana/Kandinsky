<script module lang="ts">
  const draft = $state({title:"", question:"", notes:"", next:"", evidence:"Unreviewed", type:"Observation", source:"", date:""});
  // The draft can be reopened while the previous write is still in flight.
  let busy = $state(false);
</script>
<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "../Icon.svelte";
  import { writeEntry } from "../../lib/daybook";
  import { errText } from "../../lib/text";
  import { openPath } from "../../lib/dock";
  import { research,folders,day,slug,projectOf,nameOf,journalTitle } from "../../lib/research.svelte";
  let {files,refresh,start}:{files:string[]; refresh:()=>Promise<void>; start: {project:string; date:string}}=$props();
  onMount(() => {
    // A draft left in this editor keeps its destination when returning from another notebook.
    if (draft.title || draft.question || draft.notes || draft.next || draft.source) return;
    research.project = start.project;
    draft.date = start.date;
  });
  const id=$props.id();
  let browsing = $state(false);
  const dateOf = (path: string) => {
    const date = nameOf(path).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
    const d = new Date(date + "T12:00:00");
    return Number.isNaN(+d) ? "" : d.toLocaleDateString(undefined, {month:"short",day:"numeric",year:"numeric"});
  };
  let query=$state(""), error=$state(""), saved=$state(""), changedDuringSave=$state(false);
  const project=$derived(slug(research.project));
  const byProject = $derived(files.filter(p => p.startsWith(folders[0]) && p.endsWith(".md") && (!project || projectOf(p) === project))
    .sort((a,b) => nameOf(b).localeCompare(nameOf(a)))
    .map(path => ({ path, date: dateOf(path), title: journalTitle(path), project: projectOf(path) })));
  const entries = $derived.by(() => {
    const term = query.trim().toLowerCase();
    return term ? byProject.filter(e => (nameOf(e.path) + " " + e.project + " " + e.date).toLowerCase().includes(term)) : byProject;
  });
  async function save() {
    if (busy) return;
    const snapshot = { ...draft };
    const destination = project;
    busy=true; error=""; saved=""; changedDuringSave=false;
    try {
      saved = await writeEntry(destination || "General", snapshot, files);
      changedDuringSave = destination !== project || (Object.keys(snapshot) as (keyof typeof draft)[]).some(k => snapshot[k] !== draft[k]);
      if (!changedDuringSave) Object.assign(draft,{title:"",notes:"",question:"",next:"",source:"",evidence:"Unreviewed"});
      await refresh();
    } catch(e) { error=errText(e); }
    finally {busy=false;}
  }
</script>

<div class="journal-switch" role="group" aria-label="Journal view">
  <button aria-pressed={!browsing} onclick={() => (browsing = false)}>New entry</button>
  <button aria-pressed={browsing} onclick={() => (browsing = true)}>Entries ({entries.length})</button>
</div>
<div class="split journal" class:browsing>
  <form class="stack" onsubmit={e=>{e.preventDefault();void save();}}>
    <div class="stack box journal-editor">
      <div class="writing">
        <input aria-label="Entry title" class="entry-title" required placeholder="Entry title" bind:value={draft.title}/>
        <textarea aria-label="Notes" rows="8" required bind:value={draft.notes} placeholder="What changed today? Add findings or link a [[note]]…"></textarea>
      </div>
      <label class="field tasks"><span><Icon name="check" size={14}/>Next steps</span>
        <textarea rows="2" placeholder="One task per line" bind:value={draft.next}></textarea>
      </label>
      <details open><summary>Details · {draft.date||day()} · {draft.type}</summary>
      <div class="stack">
      <div class="row">
        <label class="field grow">Date<input type="date" value={draft.date||day()} onchange={e=>draft.date=e.currentTarget.value}/></label>
        <label class="field grow">Entry type<select bind:value={draft.type}>{#each ["Observation","Derivation","Reading","Experiment","Decision","Failed approach","Open problem"] as t}<option>{t}</option>{/each}</select></label>
      </div>
      <label class="field">Research question<input bind:value={draft.question} placeholder="Which assumption are you testing?"/></label>
      <div class="row">
        <label class="field grow">Source<input list={id} placeholder="Note, URL or citation" bind:value={draft.source}/></label>
        <datalist {id}>{#each files.filter(f=>f.endsWith(".md")&&f.toLowerCase().includes(draft.source.toLowerCase())).slice(0,100) as f}<option value={f}></option>{/each}</datalist>
        <label class="field grow">Evidence status<select bind:value={draft.evidence}>{#each ["Unreviewed","Model review","Numerical check","Human review","Formal proof"] as t}<option>{t}</option>{/each}</select></label>
      </div>
      </div></details>
      <div class="row submit">
        <small><Icon name="folder" size={14}/>{project || "General"}</small>
        <button class="primary" disabled={busy}>{busy ? "Saving…" : "Save entry"}</button>
      </div>
      {#if error}<p role="alert">{error}</p>{/if}
      {#if saved}<div role="status">{changedDuringSave ? "Earlier entry saved. Newer edits are still in the form." : "Saved"} · <button type="button" class="link" onclick={()=>openPath(saved)}>Open entry</button></div>{/if}
    </div>
  </form>
  <section class="stack archive">
    <div class="row"><h2 class="grow">Entries</h2><span class="tag">{entries.length}</span></div>
    <label class="find"><Icon name="search" size={15}/><input type="search" aria-label="Search journal" bind:value={query} placeholder="Search entries…"/></label>
    <div>{#each entries as entry (entry.path)}
      <button class="entry" title={entry.path} onclick={()=>openPath(entry.path)}>
        <span>{entry.title}</span>
        <small>{[entry.date, entry.project].filter(Boolean).join(" · ")}</small>
      </button>
    {:else}
      <p>{query ? "No entries match this search." : project ? "No entries for this project yet." : "Your saved entries will appear here."}</p>
    {/each}</div>
  </section>
</div>

<style>
  .journal-switch { display: none; }
  .journal .journal-editor { padding: 8px 0 16px; gap: 12px; border: 0; background: transparent; }
  .journal-editor:focus-within { border-color: color-mix(in srgb, var(--accent) 38%, var(--border)); }
  .journal-editor .writing .entry-title, .journal-editor .writing textarea, .journal-editor .tasks textarea {
    padding: 6px 0; width: 100%; background: transparent; border: 0; border-radius: 0; box-shadow: none; outline: none;
  }
  .journal-editor .writing .entry-title { font: 500 calc(26px * var(--ui-scale,1))/1.3 var(--journal-serif); letter-spacing: -.025em; color: var(--heading); }
  .journal-editor .writing textarea, .journal-editor .tasks textarea { font-size: calc(15px * var(--ui-scale,1)); line-height: 1.65; }
  .journal-editor .writing :is(input,textarea):focus, .journal-editor .tasks textarea:focus { box-shadow: 0 1px var(--accent); }
  @supports (field-sizing: content) {
    .journal .journal-editor .writing textarea { field-sizing: content; min-height: clamp(155px,26dvh,200px); height: auto; max-height: 60dvh; }
    .journal .journal-editor .tasks textarea { field-sizing: content; min-height: 60px; max-height: 32dvh; }
  }
  .journal-editor .tasks { gap: 0; border-block: 1px solid var(--border); padding-block: 12px 4px; }
  .tasks span, .submit small { display: flex; align-items: center; gap: 7px; }
  .tasks span { color: var(--text); font-size: 13px; font-weight: 550; }
  .submit { justify-content: space-between; }
  .journal-editor .submit button { padding: 8px 18px; }
  summary { color: var(--text-muted); font-size: 12px; padding: 4px 0; }
  details > div { margin-block: 12px; }
  .find { position: relative; display: flex; align-items: center; color: var(--text-muted); }
  .find :global(.icon) { position: absolute; left: 10px; }
  .journal .archive .find input { width: 100%; padding-left: 32px; }
  .archive .entry { display: grid; position: relative; width: 100%; text-align: left; padding: 12px 8px 14px 22px; gap: 3px; }
  .archive .entry::before { content: ""; position: absolute; inset: 0 auto 0 7px; width: 1px; background: var(--border-strong); }
  .archive .entry:first-of-type::before { top: 20px; }
  .archive .entry:last-of-type::before { bottom: calc(100% - 20px); }
  .archive .entry::after { content: ""; position: absolute; left: 3px; top: 18px; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px var(--bg); }
  .entry span { font-weight: 560; font-size: calc(14px * var(--ui-scale,1)); color: var(--heading); }
  @container (max-width: 700px) {
    .journal-switch { display: flex; border-bottom: 1px solid var(--border); margin-bottom: 16px; }
    .journal-switch button { flex: 1; min-height: 44px; color: var(--text-muted); border-radius: 0; border-bottom: 2px solid transparent; }
    .journal-switch button[aria-pressed=true] { border-color: currentColor; color: var(--accent-strong); font-weight: 600; }
    .journal:not(.browsing) .archive, .journal.browsing form, .archive > .row { display: none; }
    .journal .journal-editor { padding: 6px 0; border: 0; background: transparent; }
    .journal-editor .writing textarea, .journal-editor .tasks textarea, .archive .find input { font-size: 16px; }
    .journal-editor .writing textarea { height: clamp(155px, 26dvh, 300px); }
    .journal-editor .submit button, summary { min-height: 44px; }
    summary { line-height: 36px; }
  }
</style>
