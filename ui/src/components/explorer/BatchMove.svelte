<script lang="ts">
  import { tick } from "svelte";
  import Dialog from "../Dialog.svelte";
  import { api, ApiError } from "../../lib/api";
  import { checkSelection } from "../../lib/explorer/actions";
  import type { Move } from "../../lib/explorer/move-history.svelte";
  import { joinPath, parentPath, type Entry } from "../../lib/file-sources.svelte";
  import { basename } from "../../lib/paths";
  import { errText } from "../../lib/text";

  let { folder, entries, destination, apply, cancel }: {
    folder: string;
    entries: Entry[];
    destination?: string;
    apply: (moves: Move[]) => Promise<void>;
    cancel: () => void;
  } = $props();
  const moving = $derived(destination !== undefined);
  const action = $derived(moving ? "Move" : "Rename");
  let prefix = $state(""), suffix = $state("");
  const moves = $derived(entries.map(({ name, kind }) => {
    const from = joinPath(folder, name);
    if (destination !== undefined) return { from, to: joinPath(destination, name) };
    const file = basename(name), dot = kind === "file" ? file.lastIndexOf(".") : -1;
    const stem = dot > 0 ? file.slice(0, dot) : file, ext = dot > 0 ? file.slice(dot) : "";
    return { from, to: joinPath(parentPath(from), prefix + stem + suffix + ext) };
  }));
  const limitedUndo = $derived(!globalThis.crypto?.subtle || entries.some(e => e.kind !== "file" || (e.size ?? 0) > 10 * 1024 * 1024));
  let busy = $state(false);
  let cancelButton = $state<HTMLButtonElement>();
  let checked = $state.raw<Move[]>();
  let impact = $state.raw<string[]>([]);
  let error = $state("");

  // The actual move still checks for a collision atomically. This earlier
  // check lets us reject a known conflict before moving any of the rows.
  async function inspect(plan: Move[], cancelled: () => boolean) {
    const linked = new Set<string>();
    for (let i = 0; i < plan.length; i += 6) {
      if (cancelled()) return [];
      await Promise.all(plan.slice(i, i + 6).map(async ({ from, to }) => {
        try {
          // A link preview examines the whole vault. Keep larger batches
          // to inexpensive path checks and let the core handle their links.
          if (plan.length <= 8) {
            const preview = await api.movePreview(from, to);
            for (const note of preview.notes) linked.add(note);
          } else if (await api.exists(to)) throw Error(`${to} already exists`);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) throw Error(`${to} already exists`);
          throw e;
        }
      }));
    }
    return [...linked].sort();
  }
  $effect(() => {
    const plan = moves;
    checked = undefined;
    impact = [];
    error = "";
    if (plan.length > 500) { error = "Choose up to 500 items at a time."; return; }
    const paths = new Set(plan.map(m => m.from));
    if (/[\\/]/.test(prefix + suffix) || plan.some(m => paths.has(m.to)) || new Set(plan.map(m => m.to)).size !== plan.length) {
      error = moving ? "Choose a different destination." : "Choose a prefix or suffix that gives every item a new, distinct name.";
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void inspect(plan, () => cancelled).then(list => {
        if (!cancelled) { checked = plan; impact = list; }
      }, e => { if (!cancelled) error = errText(e); });
    }, moving ? 0 : 180);
    return () => { cancelled = true; clearTimeout(timer); };
  });
  async function commit() {
    if (!checked || checked !== moves || busy) return;
    busy = true;
    const plan = moves;
    try {
      await checkSelection(folder, entries);
      const current = await inspect(plan, () => false);
      if (JSON.stringify(impact) !== JSON.stringify(current)) {
        impact = current;
        error = "The linked notes changed. Review the updated preview before continuing.";
        return;
      }
      await apply(plan);
    } catch (e) {
      checked = undefined;
      error = errText(e);
    } finally {
      busy = false;
      // Disabling the focused action drops focus to the document. On a
      // conflict return it to the dialog so Escape and Tab still work.
      if (error) {
        await tick();
        cancelButton?.focus({ preventScroll: true });
      }
    }
  }
</script>

<Dialog label={action + " files"} center onclose={() => { if (!busy) cancel(); }}>
  <section class="dialog" aria-label={moving ? "Batch move" : "Batch rename"}>
    <h2>{action} {entries.length} items</h2>
    {#if !moving}
      <div class="fields">
        <label>Prefix <input bind:value={prefix} disabled={busy} /></label>
        <label>Suffix <input bind:value={suffix} disabled={busy} /></label>
      </div>
      <p>Extensions stay unchanged.</p>
    {/if}
    <ul aria-label={action + " preview"}>{#each moves as move}<li>{move.from} → <strong>{move.to}</strong></li>{/each}</ul>
    {#if impact.length}<details><summary>Linked notes to review · {impact.length}</summary>
      <ul>{#each impact as note}<li>{note}</li>{/each}</ul>
    </details>{:else if moves.length > 8}<p>Links are updated as each item moves.</p>{/if}
    {#if limitedUndo}<p>Undo is available only for files up to 10 MB whose contents can be verified.</p>{/if}
    {#if error}<p role="alert">{error}</p>{:else if !checked || busy}<p role="status">{busy ? "Applying changes…" : "Checking destinations…"}</p>{/if}
    <footer>
      <button class="btn" bind:this={cancelButton} disabled={busy} onclick={cancel}>Cancel</button>
      <button class="btn primary" disabled={!checked || busy} onclick={commit}>{action} items</button>
    </footer>
  </section>
</Dialog>

<style>
  .dialog { width: min(520px, 100%); background: var(--bg-elev); border: 1px solid var(--border); padding: 18px; box-shadow: var(--shadow-pop); overflow-wrap: anywhere; }
  h2 { font-size: 16px; margin: 0 0 14px; color: var(--heading); }
  .fields, footer { display: flex; flex-wrap: wrap; gap: 10px; }
  label { flex: 1; min-width: 120px; }
  input { display: block; width: 100%; margin-top: 4px; }
  p, summary { font-size: 13px; color: var(--text-muted); margin: 8px 0; }
  summary { cursor: pointer; }
  ul { list-style: none; padding: 0; max-height: min(240px, 32vh); overflow: auto; }
  li { border-bottom: 1px solid var(--border); padding: 6px 0; font-size: 13px; }
  p[role="alert"] { color: var(--red); }
  footer { margin-top: 16px; justify-content: flex-end; }
</style>
