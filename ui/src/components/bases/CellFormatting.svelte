<script lang="ts">
  import { untrack } from "svelte";
  import Dialog from "../Dialog.svelte";
  import { conditions, tones, type CellRule, type Condition, type Tone } from "../../lib/base-grid-style";

  let { column, label, initial, save, close }: {
    column: string; label: string; initial?: CellRule; save: (rule: CellRule | null) => void; close: () => void;
  } = $props();
  let condition = $state<Condition>(untrack(() => initial?.condition ?? "equals"));
  let value = $state(untrack(() => initial?.value ?? ""));
  let tone = $state<Tone>(untrack(() => initial?.tone ?? "accent"));
  const numeric = $derived(condition === "greater" || condition === "less");
  const valid = $derived(condition === "empty" || Boolean(value.trim()) && (!numeric || Number.isFinite(Number(value))));
</script>

<Dialog label="Conditional formatting" onclose={close} center>
  <form onsubmit={e => { e.preventDefault(); if (valid) save({ column, condition, value: condition === "empty" ? "" : value.trim(), tone }); }}>
    <h2>Conditional formatting</h2>
    <p>{label}</p>
    <label>Condition
      <select bind:value={condition}>
        {#each Object.entries(conditions) as [id, name]}<option value={id}>{name}</option>{/each}
      </select>
    </label>
    {#if condition !== "empty"}
      <label>Value<input type="text" inputmode={numeric ? "decimal" : "text"} bind:value={value}/></label>
    {/if}
    <label>Highlight color
      <select bind:value={tone}>
        {#each Object.entries(tones) as [id, name]}<option value={id}>{name}</option>{/each}
      </select>
    </label>
    <div class="buttons">
      {#if initial}<button type="button" class="btn remove" onclick={() => save(null)}>Remove rule</button>{/if}
      <button type="button" class="btn" onclick={close}>Cancel</button>
      <button class="btn primary" disabled={!valid}>Save rule</button>
    </div>
  </form>
</Dialog>

<style>
  form {display:grid;gap:12px;width:min(410px,88vw);padding:20px;box-sizing:border-box;border:1px solid var(--border-strong);border-radius:var(--radius);background:var(--bg-elev);box-shadow:var(--shadow-pop);color:var(--text)}
  h2,p {margin:0}
  h2 {font:500 24px/1.2 var(--journal-serif);color:var(--journal-ink)}
  p {color:var(--text-muted);overflow-wrap:anywhere}
  label {display:grid;gap:5px;font-weight:550}
  input,select {min-width:0;padding:7px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);font:inherit}
  .buttons {display:flex;flex-wrap:wrap;justify-content:end;gap:8px;margin-top:3px}
  .remove {margin-right:auto}
</style>
