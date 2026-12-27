<script lang="ts">
  import { onMount } from "svelte";
  import { createNotebook } from "../../lib/daybook";
  import { listVault } from "../../lib/vault";
  import { errText } from "../../lib/text";
  import Dialog from "../Dialog.svelte";

  let { existing, names, close, created }: {
    existing?: string; names: string[]; close: () => void; created: (name:string) => void;
  } = $props();
  const id = $props.id();
  let title = $state(""), question = $state(""), next = $state(""), source = $state("");
  let error = $state(""), saving = $state(false);
  let files = $state.raw<string[]>([]);
  let first = $state<HTMLInputElement>();
  const label = $derived(existing ? "Add a question" : "New notebook");
  onMount(() => {
    first?.focus();
    void listVault().then(paths => { files = paths.filter(p => p.endsWith(".md")); });
  });
  async function submit() {
    if (saving) return;
    saving = true;
    const name = existing || title.trim();
    try {
      if (!existing && names.some(n => n.toLowerCase()===name.toLowerCase())) throw Error("That notebook is already on the shelf.");
      await createNotebook(name, question, source, next, files);
      created(name);
    } catch (e) { error = errText(e); }
    finally { saving = false; }
  }
  function cancel() { if (!saving) close(); }
</script>

<Dialog {label} onclose={cancel} center>
  <form class="new-book" onsubmit={e => {e.preventDefault(); void submit();}}>
    <h2>{label}</h2>
    {#if existing}
      <p>{existing}</p>
    {:else}
      <label>Notebook name<input bind:this={first} required maxlength="100" bind:value={title} placeholder="Wave speed"/></label>
    {/if}
    <label>Research question<input required bind:value={question} placeholder="What are you trying to find out?"/></label>
    <label>Source (optional)<input list={id} bind:value={source} placeholder="Note, URL or citation"/></label>
    <datalist {id}>{#each files.filter(f=>f.toLowerCase().includes(source.toLowerCase())).slice(0,60) as f}<option value={f}></option>{/each}</datalist>
    <label>Next step (optional)<input bind:value={next} placeholder="One thing to do next"/></label>
    {#if error}<div role="alert">{error}</div>{/if}
    <div class="buttons">
      <button type="button" class="btn" disabled={saving} onclick={cancel}>Cancel</button>
      <button type="submit" class="btn primary" disabled={saving || !question.trim() || !(existing || title.trim())}>{existing ? "Save question" : "Create notebook"}</button>
    </div>
  </form>
</Dialog>

<style>
  .new-book {display:grid;gap:15px;min-width:0;width:min(410px,78vw);padding:22px;box-sizing:border-box;font:14px/1.45 var(--font-ui);color:var(--text);background:var(--bg-elev)}
  .new-book h2 {margin:0;color:var(--heading);font-size:21px;letter-spacing:-.4px}
  .new-book p {margin:0;color:var(--text-muted)}
  .new-book label {display:grid;gap:5px;font-size:13px;font-weight:550;min-width:0}
  .new-book input {padding:9px 10px;width:100%;min-width:0;box-sizing:border-box;border:1px solid var(--border-strong);background:var(--bg);color:var(--text);border-radius:var(--radius);font:400 14px/1.45 var(--font-ui)}
  .buttons {display:flex;flex-wrap:wrap;justify-content:end;gap:9px;margin-top:3px}
  [role="alert"] {color:var(--red)}
  @media(max-width:520px) {
    .new-book {width:min(360px,88vw);padding:16px;gap:12px}
    .new-book input {font-size:16px}
  }
</style>
