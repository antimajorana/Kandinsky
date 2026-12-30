<script lang="ts">
  import { onMount } from "svelte";
  import { ApiError } from "../../lib/api";
  import { errText } from "../../lib/text";
  import { matchesPrompt, readPrompts, validDate, writePrompts, type Prompt, type PromptFile } from "../../lib/daybook-prompts";
  let { notebook, date, usePrompt }: { notebook: string; date: string; usePrompt: (p: Prompt) => void } = $props();
  let file = $state.raw<PromptFile>();
  let manage = $state(false), busy = $state(false), error = $state("");
  let edit = $state<Prompt | null>(null);
  const own = $derived((file?.prompts ?? []).filter((p) => p.notebook === notebook));
  const due = $derived(own.filter((p) => matchesPrompt(p, date)));
  async function reload() {
    busy = true;
    try { file = await readPrompts(); error = ""; }
    catch (e) { error = errText(e); }
    finally { busy = false; }
  }
  onMount(() => { void reload(); });
  function add() {
    edit = { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`, notebook, title: "", text: "", frequency: "daily", start: date };
  }
  async function save(next: Prompt[]) {
    if (!file || busy) return;
    busy = true; error = "";
    try { file = await writePrompts(file, next); edit = null; }
    catch (e) { error = e instanceof ApiError && e.status === 409 ? "Recurring prompts changed on disk. Reload before editing." : errText(e); }
    finally { busy = false; }
  }
  function saveEdit() {
    if (!edit || !edit.title.trim() || !edit.text.trim() || !validDate(edit.start) || !file) return;
    const value = { ...edit, title: edit.title.trim(), text: edit.text.trim() };
    const found = file.prompts.some((p) => p.id === value.id);
    void save(found ? file.prompts.map((p) => p.id === value.id ? value : p) : [...file.prompts, value]);
  }
</script>

<div class="recurring">
  {#if due.length}
    <div class="due" aria-label="Prompts for this day">
      <span>For this day</span>
      {#each due as prompt (prompt.id)}<button class="prompt" onclick={() => usePrompt(prompt)} title="Add to draft">{prompt.title}</button>{/each}
    </div>
  {/if}
  <button class="manage" aria-expanded={manage} onclick={() => manage = !manage}>Recurring prompts</button>
  {#if error}<p role="alert">{error} <button onclick={() => void reload()} disabled={busy}>Reload prompts</button></p>{/if}
  {#if manage}
    <section aria-label="Manage recurring prompts">
      <p>Prompts fill a draft; save the entry when you are ready.</p>
      {#each own as prompt (prompt.id)}
        <div class="item"><span>{prompt.title} · {prompt.frequency} from {prompt.start}</span>
          <button onclick={() => edit = { ...prompt }} disabled={busy}>Edit {prompt.title}</button>
          <button onclick={() => file && void save(file.prompts.filter((p) => p.id !== prompt.id))} disabled={busy}>Remove {prompt.title}</button></div>
      {/each}
      {#if file}<button onclick={add} disabled={busy}>Add prompt</button>{/if}
      {#if edit}
        <form onsubmit={(e) => { e.preventDefault(); saveEdit(); }}>
          <label>Prompt title<input bind:value={edit.title} required /></label>
          <label>Template text<textarea bind:value={edit.text} required rows="3"></textarea></label>
          <label>Repeat<select bind:value={edit.frequency}><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
          <label>Start date<input type="date" bind:value={edit.start} required /></label>
          <div><button type="submit" disabled={busy || !validDate(edit.start) || !edit.title.trim() || !edit.text.trim()}>Save prompt</button><button type="button" onclick={() => edit = null}>Cancel</button></div>
        </form>
      {/if}
    </section>
  {/if}
</div>
<style>
  .recurring { margin: -8px 0 16px; font-size: 12px; color: var(--text-muted); }
  .due { display:flex; flex-wrap:wrap; align-items:center; gap:4px; }
  .recurring button { font:inherit; border:0; border-radius:var(--radius); background:transparent; color:var(--journal-green); cursor:pointer; padding:4px 6px; }
  .recurring button:hover { background:var(--bg-hover); }
  .recurring .prompt { background:var(--journal-wash); }
  .manage { text-decoration:underline; text-underline-offset:3px; }
  section { border:1px solid var(--border); border-radius:var(--radius); padding:10px; margin-top:5px; }
  p { margin:0 0 6px; }
  [role="alert"] { color:var(--red); }
  .item { display:flex; align-items:center; flex-wrap:wrap; gap:3px; }
  .item span { flex:1; min-width:8em; }
  form, label { display:grid; gap:5px; }
  form { margin-top:8px; }
  input, textarea, select { font:inherit; color:var(--text); background:var(--bg); border:1px solid var(--border-strong); border-radius:var(--radius-sm); padding:6px; max-width:100%; box-sizing:border-box; }
</style>
