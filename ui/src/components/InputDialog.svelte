<script lang="ts">
  import Dialog from "./Dialog.svelte";
  // A small themed prompt (window.prompt is unthemed / unreliable in the desktop app).
  let { title, value = "", hint = "", ok = "OK", confirm = "", danger = true, options, onsubmit, oncancel }: {
    title: string; value?: string; hint?: string;
    /** A text question's button: the verb it does ("Create", "Rename"), never a bare OK when one is known. */
    ok?: string;
    /** Confirmation only (no text field): the OK button's label, e.g. "Move to Trash". */
    confirm?: string;
    /** The confirmation's button in red (deleting, discarding). */
    danger?: boolean;
    options?: { label: string; choices: string[]; initial?: string };
    onsubmit: (v: string, choice: string) => void; oncancel: () => void;
  } = $props();
  // svelte-ignore state_referenced_locally -- the initial value only seeds the field
  let v = $state(value);
  const hintId = $props.id();
  // svelte-ignore state_referenced_locally -- a starter picked before opening the dialog
  let choice = $state(options?.initial ?? "");
  let input = $state<HTMLInputElement>();
  let cancelButton = $state<HTMLButtonElement>();
  let submitButton = $state<HTMLButtonElement>();
  $effect(() => {
    if (confirm) {
      // Repeating the key that opened a destructive prompt should be harmless.
      (danger ? cancelButton : submitButton)?.focus();
      return;
    }
    input?.focus();
    // select the name without its extension, like a file manager
    const dot = value.lastIndexOf(".");
    input?.setSelectionRange(0, dot > 0 ? dot : value.length);
  });
</script>

<Dialog label={title} descriptionId={confirm && hint ? hintId : undefined} onclose={oncancel}>
  <form class="dialog" aria-label={title}
    onsubmit={(e) => { e.preventDefault(); if (confirm || v.trim()) onsubmit(v.trim(), choice); }}>
    {#if confirm}<p class="q">{title}</p>
    {:else}<label>{title}<input bind:this={input} bind:value={v} spellcheck="false" aria-describedby={hint ? hintId : undefined} /></label>{/if}
    {#if hint}<p class="hint" id={hintId}>{hint}</p>{/if}
    {#if options}
      <label class="choice">{options.label}
        <select bind:value={choice}>
          <option value="">Default</option>
          {#each options.choices as option}
            <option value={option}>{option}</option>
          {/each}
        </select>
      </label>
    {/if}
    <div class="btns">
      <button bind:this={cancelButton} type="button" class="btn btn-ghost" onclick={oncancel}>Cancel</button>
      <button bind:this={submitButton} class="btn primary" class:danger={!!confirm && danger} disabled={!confirm && !v.trim()}>{confirm || ok}</button>
    </div>
  </form>
</Dialog>

<style>
  .dialog { width: min(460px, 92vw); background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-xl); padding: 20px; box-shadow: var(--shadow-pop); display: flex; flex-direction: column; gap: 8px; }
  label { display: flex; flex-direction: column; gap: 12px; color: var(--heading); font: var(--journal-section); letter-spacing: -.02em; overflow-wrap: anywhere; }
  input { min-width: 0; font: 400 calc(14px * var(--ui-scale, 1))/1.5 var(--font-ui); color: var(--text); background: var(--bg); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); padding: 6px 9px; }
  .choice { flex-flow: row wrap; gap: 6px 12px; align-items: center; justify-content: space-between; font: 500 calc(13px * var(--ui-scale, 1))/1.4 var(--font-ui); letter-spacing: normal; color: var(--text-muted); margin: 4px 0; }
  select { max-width: 100%; min-width: 0; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); padding: 5px 8px; text-overflow: ellipsis; }
  @media (any-pointer: coarse) { input, select { font-size: max(16px, calc(14px * var(--ui-scale, 1))); min-height: 44px; } }
  .hint, .q { overflow-wrap:anywhere; white-space:pre-wrap; max-height:40vh; overflow:auto; }
  .hint { margin: 0; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); line-height: 1.45; }
  .btns { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 8px; }
  .btn { border: 1px solid var(--border-strong); padding: 4px 12px; border-radius: var(--radius-sm); }
  .btn.primary.danger, .btn.primary.danger:hover:not(:disabled) { background: var(--red-soft); border-color: var(--red); color: var(--heading); }
  .btn.primary.danger:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--red); }
  .q { margin: 0; color: var(--heading); font: var(--journal-section); letter-spacing: -.02em; }
</style>
