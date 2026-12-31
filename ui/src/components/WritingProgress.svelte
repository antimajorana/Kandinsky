<script lang="ts">
  import { api } from "../lib/api";
  import { app } from "../lib/state.svelte";
  import { drop, load, save } from "../lib/prefs";
  import { localDay } from "../lib/local-day";
  import { isNote, shownName } from "../lib/paths";
  import Icon from "./Icon.svelte";
  import Popover from "./Popover.svelte";

  let { path, words }: { path: string; words: number } = $props();
  let anchor = $state<HTMLButtonElement>();
  const key = $derived("kandinsky.word-goal:" + JSON.stringify([app.workspace?.root, path]));
  const valid = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 1_000_000;
  let goal = $derived.by(() => {
    const stored = load<number | null>(key, null);
    return valid(stored) ? stored : null;
  });
  let target = $state<number | undefined>();
  let error = $state("");
  let summary = $state("");
  const progress = $derived(goal ? Math.min(100, Math.floor(100 * words / goal)) : 0);

  function apply(value: number | null) {
    if (value === null) drop(key);
    else save(key, value);
    if (load<number | null>(key, null) !== value) {
      error = "Local storage is unavailable. The goal could not be updated.";
      return;
    }
    goal = value;
    anchor = undefined;
  }

  // Use the Activity card's existing data, only when opened. No new history of typed words.
  async function show(button: HTMLButtonElement) {
    if (anchor) { anchor = undefined; return; }
    anchor = button;
    target = goal ?? undefined;
    summary = "";
    error = "";
    try {
      const a = await api.activity(localDay());
      const notes = (f: { path: string }) => isNote(f.path) && /\.(md|markdown)$/i.test(f.path);
      summary = `${a.created.filter(notes).length} created · ${a.changed.filter(notes).length} edited`;
    } catch { summary = "Activity unavailable"; }
  }
</script>

<button type="button" class="stats" class:met={goal && words >= goal} aria-label="Writing progress" aria-haspopup="dialog"
  aria-expanded={!!anchor} title={goal ? `${words} of ${goal} words · Writing progress` : "Writing progress and word goal"}
  onclick={e => void show(e.currentTarget)}>
  <Icon name="chart" size={14}/>{#if goal}{progress}%{/if}
</button>
{#if anchor}
  <Popover {anchor} label="Writing progress" width={325} onclose={() => anchor = undefined}>
    <form onsubmit={e => { e.preventDefault(); if (valid(target)) apply(target); }}>
      <strong>{shownName(path)}</strong>
      <span>{words.toLocaleString()} {words === 1 ? "word" : "words"} · {words ? Math.ceil(words / 220) : 0} min read</span>
      {#if goal}
        <progress value={Math.min(words, goal)} max={goal} aria-label="Word goal"></progress>
        <span>{words >= goal ? "Goal reached" : goal - words === 1 ? "1 word to go" : (goal - words).toLocaleString() + " words to go"}</span>
      {/if}
      <label>Word goal for this note
        <input type="number" min="1" max="1000000" step="1" placeholder="500" required bind:value={target}/>
      </label>
      <small>Saved on this device for the current file path.</small>
      {#if error}<span role="alert">{error}</span>{/if}
      <div class="buttons">
        {#if goal}<button class="btn" type="button" onclick={() => apply(null)}>Clear goal</button>{/if}
        <button class="btn primary" disabled={!valid(target)}>Save goal</button>
      </div>
      <div class="today">Notes in this vault today <span>{summary || "Loading…"}</span></div>
    </form>
  </Popover>
{/if}

<style>
  .stats { display: inline-flex; gap: 4px; align-items: center; padding: 3px 6px; border-radius: var(--radius-sm); color: var(--text-muted); font-variant-numeric: tabular-nums; margin-left: -10px; }
  .stats:hover, .stats[aria-expanded=true] { color: var(--text); background: var(--bg-hover); }
  .stats.met { color: var(--accent-strong); }
  form { display: grid; gap: 8px; padding: 14px; color: var(--text); font: 13px/1.45 var(--font-ui); white-space: normal; text-align: left; }
  strong { overflow-wrap: anywhere; font-size: 15px; }
  progress { width: 100%; accent-color: var(--accent); height: 7px; }
  label { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  input { min-width: 0; width: 90px; padding: 6px; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); color: var(--text); background: var(--bg); }
  small, span { color: var(--text-muted); }
  .buttons { display: flex; justify-content: flex-end; gap: 6px; }
  .today { padding-top: 10px; border-top: 1px solid var(--border); }
  .today span { display: block; }
</style>
