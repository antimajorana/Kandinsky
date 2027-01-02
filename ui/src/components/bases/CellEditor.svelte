<script lang="ts">
  // A Bases cell being edited, by the property's kind and column format: text, number (incl. progress/%/currency), date,
  // floating Notion-style status picker with grouped To do / In progress / Done options + cycle + custom input, or a list as chips.
  import Icon from "../Icon.svelte";
  import RecordPicker from "./RecordPicker.svelte";
  import type { BaseColumn } from "../../lib/gen/BaseColumn";
  import type { PropertyKind } from "../../lib/gen/PropertyKind";
  import { closable, onScreen } from "../../lib/back";
  import { effectiveColumnFormat, groupStatusOptions, nextStatusValue } from "../../lib/base-format";
  import { dirOf } from "../../lib/paths";
  import { asLink, asNumber, asTag, fromInput, isListKind, linkLabel, linkTarget, listOf, scalarText, toInput } from "../../lib/property-model";
  import { propertySpec } from "../../lib/property-spec.svelte";
  import { toast } from "../../lib/state.svelte";
  import { resolveLink, vaultReady } from "../../lib/vault";

  let { kind, value, label, column, fromPath, oncommit, onclose }: {
    kind: PropertyKind;
    value: unknown;
    label: string;
    column?: BaseColumn;
    fromPath?: string;
    oncommit: (v: unknown) => void;
    onclose: (step?: number) => void;
  } = $props();

  const colSpec = $derived.by(() => {
    if (!column) return undefined;
    const key = column.key ?? (/^(file|formula)\./.test(column.id) ? null : column.id.replace(/^note\./, ""));
    return key ? propertySpec.spec?.properties[key] : undefined;
  });

  const list = $derived(isListKind(kind));
  const isLink = $derived(kind === "link" || kind === "links");
  const isDate = $derived(kind === "date" || kind === "datetime");
  const colFmt = $derived(effectiveColumnFormat(column, undefined, colSpec));
  const isStatus = $derived(!list && !isDate && (kind === "status" || colFmt === "status"));
  const isRating = $derived(!list && !isDate && kind === "rating");
  const isNum = $derived(kind === "number" || (!list && !isDate && !isRating && (colFmt === "progress" || colFmt === "percent" || colFmt === "currency")));

  // svelte-ignore state_referenced_locally -- the editor starts from the value it was opened on
  let items = $state(listOf(value));
  // svelte-ignore state_referenced_locally
  let text = $state(isDate ? toInput(value, kind as "date" | "datetime") : scalarText(value));
  let draft = $state("");
  let root = $state<HTMLElement>();
  let pickerOpen = $state(false);
  let picker = $state<HTMLDivElement>();
  let pickerBox = $state<{ left: number; top?: number; bottom?: number; width: number; height: number }>();
  let linkedPaths = $state<string[]>([]);
  let done = false;

  const statusSections = $derived(
    isStatus ? groupStatusOptions(colSpec?.values, colSpec?.groups, text.trim() || null) : [],
  );

  // The rating editor has no input, so its root takes focus: Escape and click-away then reach it.
  $effect(() => { (root?.querySelector<HTMLElement>("input") ?? (isRating ? root : null))?.focus(); });
  $effect(() => { if (pickerOpen) return closable(closePicker, () => onScreen(picker)); });
  $effect(() => {
    if (!picker) return;
    placePicker();
    // The top layer keeps the picker visible even in a scrolled or clipped grid.
    picker.showPopover?.();
    window.addEventListener("resize", placePicker);
    window.addEventListener("scroll", placePicker, true);
    window.visualViewport?.addEventListener("resize", placePicker);
    window.visualViewport?.addEventListener("scroll", placePicker);
    return () => {
      window.removeEventListener("resize", placePicker);
      window.removeEventListener("scroll", placePicker, true);
      window.visualViewport?.removeEventListener("resize", placePicker);
      window.visualViewport?.removeEventListener("scroll", placePicker);
    };
  });

  function placePicker(e?: Event) {
    if (e?.target instanceof Node && picker?.contains(e.target)) return;
    const anchor = root?.getBoundingClientRect();
    if (!anchor) return;
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft ?? 0) + 8;
    const top = (viewport?.offsetTop ?? 0) + 8;
    const right = left + (viewport?.width ?? window.innerWidth) - 16;
    const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
    const width = Math.min(320, right - left);
    const before = Math.min(anchor.top - 4, bottom);
    const after = Math.max(anchor.bottom + 4, top);
    const above = Math.max(0, before - top);
    const below = Math.max(0, bottom - after);
    const up = below < 300 && above > below;
    pickerBox = {
      left: Math.max(left, Math.min(anchor.left, right - width)),
      top: up ? undefined : after,
      bottom: up ? window.innerHeight - before : undefined,
      width,
      height: up ? above : below,
    };
  }

  const linkedPath = (s: string) => resolveLink(linkTarget(s), dirOf(fromPath ?? ""));
  function openPicker() {
    if (pickerOpen) return;
    linkedPaths = items.map(linkedPath).filter((path): path is string => path !== null);
    pickerOpen = true;
    void vaultReady().then(() => {
      if (pickerOpen) linkedPaths = items.map(linkedPath).filter((path): path is string => path !== null);
    });
  }
  function closePicker() {
    pickerOpen = false;
    root?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }
  function pickFile(path: string) {
    const link = `[[${path.replace(/[%|\[\]]/g, encodeURIComponent)}]]`;
    if (!list) {
      text = link;
      finish(true);
      return;
    }
    if (!items.some((item) => item === link || linkedPath(item) === path)) {
      items = [...items, link];
      oncommit(items);
    }
    closePicker();
  }

  const shape = (s: string) => (kind === "links" ? asLink(s) : kind === "tags" ? asTag(s) : s.trim());
  function scalar(): unknown {
    if (isNum) return asNumber(text);
    if (isDate) return text ? fromInput(text, kind as "date" | "datetime", "", value) : null;
    return text.trim() === "" ? null : text;
  }
  function finish(save: boolean, step = 0) {
    if (done) return;
    // Incomplete dates and numbers (e.g. "1e") look like an empty value to JS.
    // Never turn a typo into deletion of an existing property on blur.
    const field = (isNum || isDate) && root?.querySelector("input");
    if (save && field && field.validity.badInput) {
      if (field === document.activeElement) { field.reportValidity(); return; }
      toast(`Could not change ${label}`, field.validationMessage, "error");
      save = false;
    }
    done = true;
    if (save && !list) {
      const v = scalar();
      if (scalarText(v) !== scalarText(value)) oncommit(v);
    }
    if (save && list && draft.trim()) add();
    onclose(step);
  }
  function pickStatus(next: string) {
    if (done) return;
    done = true;
    const v = next.trim() === "" ? null : next;
    if (scalarText(v) !== scalarText(value)) oncommit(v);
    onclose();
  }
  function add() {
    const next = draft.split(",").map(shape).filter((s) => s && !items.includes(s));
    draft = "";
    if (!next.length) return;
    items = [...items, ...next];
    oncommit(items);
  }
  function remove(i: number) {
    items = items.filter((_, j) => j !== i);
    oncommit(items.length ? items : null);
    root?.querySelector<HTMLInputElement>("input")?.focus();
  }
  function onkeydown(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.isComposing) return;
    if (isLink && e.key === "ArrowDown" && (e.target as HTMLElement).tagName === "INPUT") {
      e.preventDefault();
      openPicker();
    }
    else if (e.key === "Escape") { e.preventDefault(); if (pickerOpen) closePicker(); else finish(false); }
    else if ((e.target as HTMLElement).classList.contains("browse-files")) return;
    else if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey && !isLink && !list && !isDate && !isStatus && !isRating) {
      e.preventDefault();
      finish(true, e.shiftKey ? -1 : 1);
    }
    else if (e.key === "Enter" && !(list && draft.trim())) { e.preventDefault(); finish(true); }
    else if (list && (e.key === "Enter" || e.key === ",")) { e.preventDefault(); add(); }
    else if (list && e.key === "Backspace" && !draft && items.length) { e.preventDefault(); remove(items.length - 1); }
  }
  function onfocusout(e: FocusEvent) {
    if (!root?.contains(e.relatedTarget as Node)) finish(true);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_no_noninteractive_tabindex -->
<div class="cell-editor" class:list class:link-pop={isLink} class:status-pop={isStatus} tabindex={isRating ? -1 : undefined} bind:this={root} {onkeydown} {onfocusout} onclick={(e) => e.stopPropagation()}>
  {#if list}
    {#each items as it, i (it)}
      <span class="chip"><span class="t">{linkLabel(it)}</span><button type="button" class="x" aria-label="Remove {it}" onmousedown={(e) => e.preventDefault()} onclick={() => remove(i)}><Icon name="close" size={10} /></button></span>
    {/each}
    <input class="cell-edit" aria-label="Add to {label}" placeholder={items.length ? "" : "Add…"} bind:value={draft} spellcheck="false" />
  {:else if isStatus}
    <div class="status-groups">
      {#each statusSections as sec (sec.key)}
        <div class="status-group">
          <div class="status-group-head">{sec.label}</div>
          <div class="status-presets">
            {#each sec.items as opt (opt.value)}
              <button
                type="button"
                class="preset tone-{opt.tone}"
                class:active={text.trim().toLowerCase() === opt.value.toLowerCase()}
                onmousedown={(e) => e.preventDefault()}
                onclick={() => pickStatus(opt.value)}
              >
                <span class="dot"></span>{opt.label}
              </button>
            {/each}
          </div>
        </div>
      {/each}
    </div>
    <div class="status-foot">
      <input class="cell-edit" placeholder="Custom status…" aria-label="Edit {label}" bind:value={text} spellcheck="false" />
      <button type="button" class="cycle-btn" title="Cycle status" onmousedown={(e) => e.preventDefault()} onclick={() => pickStatus(nextStatusValue(text, colSpec?.values, colSpec?.groups))}>
        <Icon name="refresh" size={11} /> Cycle
      </button>
    </div>
  {:else if isRating}
    {@const cur = Math.max(0, Math.min(5, Math.round(Number(text) || 0)))}
    <div class="rating-row" role="radiogroup" aria-label={label}>
      {#each [1, 2, 3, 4, 5] as star (star)}
        <button type="button" class="star-btn" class:lit={cur >= star} onmousedown={(e) => e.preventDefault()}
          onclick={() => { if (done) return; done = true; oncommit(cur === star ? null : star); onclose(); }}>★</button>
      {/each}
    </div>
  {:else if isDate}
    <input class="cell-edit" type={kind === "date" ? "date" : "datetime-local"} aria-label="Edit {label}" bind:value={text} />
  {:else if isNum}
    <!-- not bound: Svelte would hand a number input's value over as a number -->
    <input class="cell-edit num" type="number" step="any" aria-label="Edit {label}" value={text} oninput={(e) => (text = e.currentTarget.value)} />
  {:else}
    <input class="cell-edit" aria-label="Edit {label}" bind:value={text} spellcheck="false" />
  {/if}
  {#if isLink}
    <button type="button" class="browse-files" aria-label="Browse files for {label}" title="Browse files (↓)" aria-expanded={pickerOpen}
      onmousedown={(e) => e.preventDefault()} onclick={() => { if (pickerOpen) closePicker(); else openPicker(); }}><Icon name="link" size={14} /></button>
    {#if pickerOpen}
      <div class="record-pop" popover="manual" bind:this={picker}
        style:left={pickerBox && `${pickerBox.left}px`} style:width={pickerBox && `${pickerBox.width}px`}
        style:top={pickerBox?.top == null ? undefined : `${pickerBox.top}px`}
        style:bottom={pickerBox?.bottom == null ? undefined : `${pickerBox.bottom}px`}
        style:max-height={pickerBox && `${pickerBox.height}px`}>
        <RecordPicker exclude={list ? linkedPaths : []} onpick={pickFile} onclose={closePicker} />
      </div>
    {/if}
  {/if}
</div>

<style>
  .cell-editor { display: flex; align-items: center; gap: 4px; min-width: 0; width: 100%; }
  /* floating cards keep the 32px table row height intact */
  .cell-editor.list, .cell-editor.status-pop, .cell-editor.link-pop { position: absolute; top: 0; left: 0; z-index: 4; min-width: 100%; width: max-content; max-width: 340px; min-height: 100%;
    padding: 5px 6px; background: var(--bg-elev); border: 1px solid var(--accent); border-radius: var(--radius); box-shadow: var(--shadow-pop); }
  .cell-editor.list { flex-wrap: wrap; }
  .cell-editor.link-pop { min-width: max(100%, 130px); }
  .link-pop .cell-edit { flex: 1 1 60px; }
  .browse-files { display: grid; place-items: center; flex: none; width: 25px; height: 24px; color: var(--text-muted); border-radius: var(--radius-sm); }
  .browse-files:hover, .browse-files[aria-expanded="true"] { background: var(--accent-soft); color: var(--accent); }
  .record-pop { position: fixed; inset: auto; margin: 0; padding: 0; overflow: auto; border: 0; border-radius: var(--radius); background: transparent; box-shadow: var(--shadow-pop); z-index: 60; }
  .cell-editor.status-pop { flex-direction: column; align-items: stretch; gap: 6px; min-width: max(100%, 248px); }
  .status-groups { display: flex; flex-direction: column; gap: 5px; }
  .status-group { display: flex; flex-direction: column; gap: 3px; }
  .status-group-head { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .05em; color: var(--text-faint); padding: 0 2px; }
  .status-presets { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
  .status-foot { display: flex; align-items: center; gap: 4px; padding-top: 2px; border-top: 1px solid var(--border); }
  .preset { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px 0 6px; border-radius: 999px; font: inherit; font-size: .85em; font-weight: 500; border: 1px solid color-mix(in srgb, currentColor 22%, transparent); cursor: pointer; }
  .preset .dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .preset.active { box-shadow: 0 0 0 1.5px var(--accent); }
  .preset.tone-todo { background: var(--bg-hover); color: var(--text-muted); border-color: var(--border-strong); }
  .preset.tone-progress { background: var(--accent-soft); color: var(--accent); }
  .preset.tone-blocked { background: var(--red-soft, color-mix(in srgb, var(--red) 12%, transparent)); color: var(--red); }
  .preset.tone-done { background: var(--green-soft, color-mix(in srgb, var(--green) 12%, transparent)); color: var(--green); }
  .preset.tone-review { background: var(--yellow-soft, color-mix(in srgb, var(--yellow) 12%, transparent)); color: var(--yellow); }
  .preset.tone-other { background: var(--bg-side); color: var(--text); border-color: var(--border); }
  .preset.tone-other .dot { background: var(--accent); }
  .preset:hover { filter: brightness(1.08); }
  .cycle-btn { flex: none; display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 7px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg); color: var(--text-muted); font: inherit; font-size: .84em; cursor: pointer; }
  .cycle-btn:hover { background: var(--bg-hover); color: var(--text); border-color: var(--border-strong); }

  .cell-edit { flex: 1; min-width: 60px; width: 100%; height: 24px; font: inherit; color: var(--text); background: var(--bg); border: 1px solid var(--accent); border-radius: var(--radius-sm); padding: 0 6px; }
  .list .cell-edit { border: 0; background: transparent; padding: 0 2px; }
  .status-pop .cell-edit { border-color: var(--border-strong); }
  .status-pop .cell-edit:focus { border-color: var(--accent); }
  .cell-edit:focus, .cell-editor:focus { outline: none; }
  .num { font-variant-numeric: tabular-nums; text-align: right; }
  input[type="date"], input[type="datetime-local"] { color-scheme: light dark; font-variant-numeric: tabular-nums; }
  .chip { display: inline-flex; align-items: center; max-width: 200px; border-radius: 999px; background: var(--accent-soft); font-size: .92em; line-height: 20px; }
  .chip .t { padding: 0 2px 0 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .x { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; color: var(--text-faint); }
  .x:hover { color: var(--text); background: var(--bg-hover); }
  .rating-row { display: inline-flex; align-items: center; gap: 2px; padding: 0 4px; }
  .star-btn { padding: 1px 2px; font-size: 13px; color: var(--text-faint); }
  .star-btn.lit, .star-btn:hover { color: var(--yellow); }
</style>
