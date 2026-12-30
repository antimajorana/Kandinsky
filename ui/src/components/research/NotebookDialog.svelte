<script lang="ts">
  import { onMount } from "svelte";
  import { createNotebook, updateNotebook, type NotebookNote, type Volume } from "../../lib/daybook";
  import { coverFor, coverPatterns, coverColors, patternOptions, colorOptions, type CoverPattern, type CoverColor } from "../../lib/notebook-cover";
  import { listVault } from "../../lib/vault";
  import { openPath } from "../../lib/dock";
  import { errText } from "../../lib/text";
  import Dialog from "../Dialog.svelte";
  import Icon from "../Icon.svelte";
  import NotebookCover from "./NotebookCover.svelte";

  let { existing, note, names, close, created }: {
    existing?: Volume; note?: NotebookNote; names: string[]; close: () => void; created: (name:string) => void;
  } = $props();
  const id = $props.id();
  let title = $state(""), question = $state(""), next = $state(""), source = $state("");
  let pattern = $state<CoverPattern>(), color = $state<CoverColor>();
  let error = $state(""), saving = $state(false), showDetails = $state(false), showCover = $state(false);
  let files = $state.raw<string[]>([]);
  let filesRequest: Promise<void> | undefined;
  let first = $state<HTMLInputElement>();
  const name = $derived(existing?.name ?? title.trim());
  const label = $derived(existing ? "Edit notebook" : "New notebook");
  const startingCover = $derived(note?.cover ?? coverFor(name));
  const cover = $derived({ pattern: pattern ?? startingCover.pattern, color: color ?? startingCover.color });
  const changed = $derived(cover.pattern !== startingCover.pattern || cover.color !== startingCover.color || Boolean(question.trim()));
  const valid = $derived(Boolean(name) && (!existing || changed));

  onMount(() => first?.focus());

  function toggleDetails() {
    showDetails = !showDetails;
    if (showDetails && !existing && !filesRequest) {
      filesRequest = listVault().then(paths => { files = paths.filter(p => p.endsWith(".md")); }, () => {});
    }
  }
  async function submit() {
    if (saving || !valid) return;
    saving = true;
    error = "";
    try {
      if (existing) {
        await updateNotebook(existing, note, { question, source, next, cover });
      } else {
        if (names.some(n => n.toLowerCase()===name.toLowerCase())) throw Error("That notebook is already on the shelf.");
        if (source.trim()) await filesRequest;
        await createNotebook(name, { question, source, next, cover }, files);
      }
      created(name);
    } catch (e) { error = errText(e); }
    finally { saving = false; }
  }
  function cancel() { if (!saving) close(); }
  function openNote() {
    if (!note || saving) return;
    close();
    openPath(note.path);
  }
</script>

<Dialog {label} onclose={cancel} center>
  <form class="new-book" onsubmit={e => {e.preventDefault(); void submit();}}>
    <h2>{label}</h2>
    {#if existing}
      <p>{name}</p>
    {:else}
      <label>Notebook name<input bind:this={first} required maxlength="100" bind:value={title} placeholder="Wave speed" disabled={saving}/></label>
    {/if}

    <section class="cover-picker">
      {#if !existing}
        <button type="button" class="disclosure" aria-expanded={showCover} aria-controls={id + "-cover"}
          onclick={() => showCover=!showCover} disabled={saving}>
          <span class="mini-cover"><NotebookCover {cover}/></span>
          <span>Customize cover</span>
          <Icon name="chevron-down" size={14}/>
        </button>
      {/if}
      <div id={id + "-cover"} class="cover-fields" hidden={!existing && !showCover}>
        <div class="cover-preview"><NotebookCover {cover}/></div>
        <div class="cover-options">
          <label>Cover design
            <select value={cover.pattern} onchange={e => pattern=e.currentTarget.value as CoverPattern} disabled={saving}>
              {#each patternOptions as value}<option {value}>{coverPatterns[value]}</option>{/each}
            </select>
          </label>
          <label>Cover color
            <select value={cover.color} onchange={e => color=e.currentTarget.value as CoverColor} disabled={saving}>
              {#each colorOptions as value}<option {value}>{coverColors[value].label}</option>{/each}
            </select>
          </label>
        </div>
      </div>
    </section>

    {#if !note?.reading.hasQuestion}
      <section>
        <button type="button" class="disclosure" aria-expanded={showDetails} aria-controls={id + "-details"}
          onclick={toggleDetails} disabled={saving}>
          <span>{existing ? "Add a research question" : "Research details (optional)"}</span>
          <Icon name="chevron-down" size={14}/>
        </button>
        <div id={id + "-details"} class="details" hidden={!showDetails}>
          <label>Research question<input bind:value={question} placeholder="What are you trying to find out?" disabled={saving}/></label>
          {#if !existing}
            <label>Source<input list={id + "-sources"} bind:value={source} placeholder="Note, URL or citation" disabled={saving}/></label>
            <datalist id={id + "-sources"}>{#each files.filter(f=>f.toLowerCase().includes(source.toLowerCase())).slice(0,60) as f}<option value={f}></option>{/each}</datalist>
            <label>Next step<input bind:value={next} placeholder="One thing to do next" disabled={saving}/></label>
          {/if}
        </div>
      </section>
    {/if}
    {#if error}<div role="alert">{error}</div>{/if}
    <div class="buttons">
      {#if note}<button type="button" class="btn note" disabled={saving} onclick={openNote}>Open note</button>{/if}
      <button type="button" class="btn" disabled={saving} onclick={cancel}>Cancel</button>
      <button type="submit" class="btn primary" disabled={saving || !valid}>{existing ? "Save changes" : "Create notebook"}</button>
    </div>
  </form>
</Dialog>

<style>
  .new-book {display:grid;gap:14px;min-width:0;width:min(410px,88vw);padding:22px;box-sizing:border-box;font:14px/1.45 var(--font-ui);color:var(--text);background:var(--bg-elev)}
  .new-book h2 {margin:0;color:var(--heading);font-size:21px;letter-spacing:-.4px}
  .new-book p {margin:0;color:var(--text-muted);overflow-wrap:anywhere}
  .new-book label {display:grid;gap:5px;font-size:13px;font-weight:550;min-width:0}
  .new-book :is(input,select) {padding:8px 10px;width:100%;min-width:0;box-sizing:border-box;border:1px solid var(--border-strong);background:var(--bg);color:var(--text);border-radius:var(--radius);font:400 14px/1.45 var(--font-ui)}
  .disclosure {display:flex;align-items:center;gap:9px;width:100%;padding:7px 8px;border:1px solid var(--border);border-radius:var(--radius);background:transparent;color:var(--text);font:500 13px/1.45 var(--font-ui);text-align:left;cursor:pointer}
  .disclosure:hover {background:var(--bg-hover)}
  .disclosure :global(.icon) {margin-left:auto;color:var(--text-muted)}
  .disclosure[aria-expanded="false"] :global(.icon) {transform:rotate(-90deg)}
  .mini-cover {width:40px;height:24px;flex:none}
  .cover-fields:not([hidden]) {display:grid;align-items:center;grid-template-columns: minmax(0,1fr) minmax(0,1fr);gap:14px}
  .cover-picker .disclosure + .cover-fields:not([hidden]),.details:not([hidden]) {margin-top:11px}
  .cover-preview {aspect-ratio:1.55;min-width:0}
  .cover-options,.details:not([hidden]) {display:grid;gap:10px}
  .buttons {display:flex;flex-wrap:wrap;justify-content:end;gap:8px;margin-top:3px}
  .note {margin-right:auto}
  [role="alert"] {color:var(--red)}
  @media(max-width:520px) {
    .new-book {padding:16px;gap:11px}
    .new-book :is(input,select) {font-size:16px}
  }
</style>
