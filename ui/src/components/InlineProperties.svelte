<script lang="ts">
  // The same editor, suggestions and undo path inline and in the optional side panel.
  import { tick } from "svelte";
  import type { EditorView } from "@codemirror/view";
  import Icon from "./Icon.svelte";
  import PropertyField from "./PropertyField.svelte";
  import { editFrontmatter } from "../lib/frontmatter-edit";
  import { editRawProperties } from "../lib/editor/live/live-preview.js";
  import { known, loadKnown, valuesOf } from "../lib/known-properties.svelte";
  import PropertyRow from "./PropertyRow.svelte";
  import { addable, emptyValue, frontmatterSpan, kindOf, parseYaml, rowsOf } from "../lib/property-model";
  import { propertySpec, watchPropertySpec } from "../lib/property-spec.svelte";
  import { toast } from "../lib/state.svelte";
  import { errText } from "../lib/text";
  import type { FrontmatterEdit } from "../lib/types";

  let {
    text,
    view,
    onopen,
    panel = false,
  }: {
    panel?: boolean;
    text: string;
    view: () => EditorView | null;
    onopen: (target: string) => void;
  } = $props();

  watchPropertySpec();

  const COLLAPSE_LIMIT = 5;
  let expanded = $state(false);
  let adding = $state(false);
  let newKey = $state("");
  let submitting = $state(false);
  const listId = $props.id();
  let root = $state<HTMLElement>();

  const spec = $derived(propertySpec.spec);
  const yaml = $derived(frontmatterSpan(text)?.yaml ?? "");
  const data = $derived(parseYaml(yaml));
  const rows = $derived(data ? rowsOf(data, spec) : []);
  const offered = $derived(
    data
      ? [...addable(data, spec), ...known.list.map((p) => p.key)]
          .filter((k, i, all) => !(k in data!) && all.indexOf(k) === i)
          .slice(0, 80)
      : [],
  );

  $effect(() => {
    if (panel || rows.length > 0 || adding) loadKnown();
  });

  $effect(() => {
    if (panel) return;
    const onRequestAdd = (ev: Event) => {
      const targetView = (ev as CustomEvent<{ view?: EditorView | null }>).detail?.view;
      if (targetView && targetView !== view()) return;
      adding = true;
      void tick().then(() => {
        root?.querySelector<HTMLInputElement>(".add-in")?.focus();
      });
    };
    window.addEventListener("kandinsky-inline-add-property", onRequestAdd);
    return () => window.removeEventListener("kandinsky-inline-add-property", onRequestAdd);
  });

  const shownRows = $derived(panel || expanded || rows.length <= COLLAPSE_LIMIT ? rows : rows.slice(0, COLLAPSE_LIMIT));
  const hiddenCount = $derived(Math.max(0, rows.length - shownRows.length));

  async function edit(e: FrontmatterEdit): Promise<boolean> {
    const v = view();
    if (!v) return false;
    try {
      if (await editFrontmatter(v, e)) return true;
      toast("Property unchanged", v.state.readOnly ? "Unlock the note to edit its properties." : "The note changed. Please try again.", "error");
    } catch (err) {
      toast("Could not change property", errText(err), "error");
    }
    return false;
  }

  async function remove(key: string) {
    if (await edit({ op: "remove", key })) toast(`Removed “${key}”`, "Undo in the note to bring it back.");
  }

  async function addProperty() {
    const key = newKey.trim();
    if (!key || !data || submitting) return;
    if (!(key in data)) {
      submitting = true;
      const added = await edit({ op: "set", key, value: emptyValue(kindOf(spec, key, null)) });
      submitting = false;
      if (!added) return;
    }
    newKey = "";
    adding = false;
    expanded = true;
    await tick();
    root?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"] .prop-val :is(input, button.select-btn, button.trigger, button)`)?.focus();
  }

  function rename(from: string, to: string) {
    if (data && to in data) {
      toast(`“${to}” is already a property`, "Pick another name, or remove that one first.");
      return;
    }
    void edit({ op: "rename", from, to });
  }
</script>

{#if data === null}
  <div class="invalid" data-testid="inline-properties-error">
    <span>Properties syntax needs attention.</span>
    {#if !panel}
      <button type="button" class="fix-btn" onclick={() => { const v = view(); if (v) editRawProperties(v); }}>Edit properties text</button>
    {/if}
  </div>
{:else if panel || rows.length > 0 || adding}
  <div class="properties" class:inline-props={!panel} bind:this={root} data-testid={panel ? undefined : "inline-properties"}>
    {#each shownRows as r (r.key)}
      <PropertyRow name={r.key} kind={r.kind} description={spec?.properties[r.key]?.description}
        requiredBy={r.missing ? String(data.type ?? "") : undefined}
        onrename={(next) => rename(r.key, next)} onremove={() => void remove(r.key)}>
        <PropertyField name={r.key} kind={r.kind} value={r.value} spec={spec?.properties[r.key]} values={valuesOf(r.key)}
          onset={(value) => void edit({ op: "set", key: r.key, value })} {onopen} />
      </PropertyRow>
    {/each}
    <div class="prop-actions">
      {#if panel || adding}
        <form class="add-form" onsubmit={(e) => { e.preventDefault(); void addProperty(); }}>
          {#if panel}<Icon name="plus" size={13} />{/if}
          <!-- svelte-ignore a11y_autofocus -->
          <input class="add-in" placeholder={panel ? "Add a property" : "Property name"}
            aria-label="Add a property" list={offered.length ? listId : undefined} bind:value={newKey}
            readonly={submitting} autofocus={!panel}
            onkeydown={(e) => {
              if (e.key === "Escape" && !submitting && (adding || newKey)) {
                e.stopPropagation();
                adding = false;
                newKey = "";
              }
            }} />
          {#if offered.length}
            <datalist id={listId}>
              {#each offered as k (k)}<option value={k}>{spec?.properties[k]?.description ?? ""}</option>{/each}
            </datalist>
          {/if}
          {#if !panel || newKey.trim()}<button type="submit" class="add-go" disabled={submitting || !newKey.trim()}>Add</button>{/if}
          {#if !panel}<button type="button" class="add-cancel" disabled={submitting} onclick={() => { adding = false; newKey = ""; }}>Cancel</button>{/if}
        </form>
      {:else}
        <button type="button" class="act-btn" data-testid="inline-add-property" onclick={() => (adding = true)}>
          <Icon name="plus" size={12} /> <span>Add property</span>
        </button>
        {#if hiddenCount > 0}
          <button type="button" class="act-btn" data-testid="inline-show-more-props" onclick={() => (expanded = true)}>
            Show {hiddenCount} more propert{hiddenCount === 1 ? "y" : "ies"}
          </button>
        {:else if expanded && rows.length > COLLAPSE_LIMIT}
          <button type="button" class="act-btn" onclick={() => (expanded = false)}>Show fewer</button>
        {/if}
      {/if}
    </div>
    {#if panel && spec}<p class="src" title="[editor] properties_spec">Kinds from {spec.path}</p>{/if}
  </div>
{/if}

<style>
  .properties { display: flex; flex-direction: column; gap: 2px; }
  .inline-props { max-width: var(--measure, 740px); margin: 0 auto; padding: 6px 0 10px; border-bottom: 1px solid var(--border); }
  :global(.cm-notion-inline-props) .inline-props { max-width: none; margin-inline: 0; }
  .invalid { display: flex; flex-wrap: wrap; margin: 0 auto; flex-direction: row; align-items: center; gap: 10px; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--red); padding: 8px 10px; border-radius: var(--radius); background: var(--red-soft); }
  .fix-btn { padding: 2px 8px; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); color: var(--text); font-size: calc(12px * var(--ui-scale, 1)); }
  .src { margin: 8px 0 0; color: var(--text-faint); font-size: calc(11px * var(--ui-scale, 1)); overflow-wrap: anywhere; }
  .prop-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 2px; padding-left: 0; }
  .act-btn { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px 3px 2px; border-radius: var(--radius-sm); font-size: calc(12px * var(--ui-scale, 1)); color: var(--text-faint); }
  .act-btn:hover { background: var(--bg-hover); color: var(--text); }
  .add-form { width: 100%; color: var(--text-muted); display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .add-in { padding: 3px 8px; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); font-size: calc(12px * var(--ui-scale, 1)); flex: 0 1 170px; min-width: 0; max-width: 100%; }
  .add-in:focus { outline: none; border-color: var(--accent); }
  .add-go { padding: 3px 9px; border-radius: var(--radius-sm); background: var(--accent); color: var(--accent-fg); font-size: calc(11.5px * var(--ui-scale, 1)); font-weight: 600; }
  .add-cancel { font-size: calc(11.5px * var(--ui-scale, 1)); color: var(--text-muted); }
</style>
