<script lang="ts" module>
  import { listVault } from "../../lib/vault";
  // workspace paths for file / folder pickers: from the vault's live index, folders worked out once per Settings visit
  let paths: Promise<{ files: string[]; folders: string[] }> | null = null;
  export function workspacePaths(): Promise<{ files: string[]; folders: string[] }> {
    return (paths ??= listVault().then((files) => {
      const folders = new Set<string>();
      for (const f of files) { const parts = f.split("/"); for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/")); }
      return { files, folders: [...folders].sort() };
    }, () => ({ files: [], folders: [] })));
  }
  export const forgetPaths = () => { paths = null; };
</script>

<script lang="ts">
  // One setting: label + description on the left, a control chosen from the field's shape on the
  // right (switch, segmented choice, slider, colour, path picker, list), a "modified · reset" mark.
  import Select from "../Select.svelte";
  import Icon from "../Icon.svelte";
  import { settings } from "../../lib/settings.svelte";
  import { options, plain, valueOf, defaultOf, isModified, setValue, resetValue, resolve, choiceLabel, type Schema } from "../../lib/settings-schema";
  import { errText } from "../../lib/text";
  import { stringKind } from "../../lib/settings-pages";
  import PaletteSwatches from "./PaletteSwatches.svelte";
  import { radioKeys } from "../../lib/focus-return";

  import type { ObsidianThemeInfo } from "../../lib/types";

  let { path, schema: s, obsidianThemes = [] }: { path: string; schema: Schema; obsidianThemes?: ObsidianThemeInfo[] } = $props();

  const label = $derived(s.title ?? path.split(".").pop() ?? path);
  const opts = $derived(options(s));
  const v = $derived(valueOf(path));
  const modified = $derived(isModified(path));
  const kind = $derived(s.type === "string" ? stringKind(path) : "plain");
  const sug = $derived(settings.suggestions[path] ?? []);
  let custom = $state(false);
  let picks = $state<string[]>([]);
  let templatePicks = $state<string[]>([]);
  let listError = $state("");
  let newItem = $state("");
  type RuleDraft = { folder: string; title: string; linked_by: string; template: string };
  let ruleDrafts = $state<RuleDraft[]>([]);
  let lastSerializedRules = "";
  const listId = $derived(`dl-${path.replace(/\W/g, "-")}`);
  const tplListId = $derived(`dl-tpl-${path.replace(/\W/g, "-")}`);
  const isFolderList = $derived(path === "ignore" || path === "editor.index_exclude");

  function normRules(arr: Array<{ folder?: string | null; title?: string | null; linked_by?: string | null; template?: string | null }>): RuleDraft[] {
    return arr.map((r) => ({
      folder: (r.folder ?? "").trim(),
      title: (r.title ?? "").trim(),
      linked_by: (r.linked_by ?? "").trim(),
      template: (r.template ?? "").trim(),
    }));
  }

  $effect(() => {
    if (path !== "notes.template_rules") return;
    const arr = Array.isArray(v) ? (v as Array<{ folder?: string | null; title?: string | null; linked_by?: string | null; template?: string | null }>) : [];
    const cleaned = normRules(arr);
    const serialized = JSON.stringify(cleaned);
    if (serialized !== lastSerializedRules) {
      lastSerializedRules = serialized;
      const incomplete = ruleDrafts.filter((r) => !r.template.trim() && (r.folder.trim() || r.title.trim() || r.linked_by.trim()));
      ruleDrafts = [...cleaned, ...incomplete];
    }
  });

  function saveRules(next: RuleDraft[]): void {
    const complete = normRules(next).filter((r) => r.template.length > 0);
    const serialized = JSON.stringify(complete);
    if (serialized === lastSerializedRules) return;
    lastSerializedRules = serialized;
    const out = complete.map((r) => ({
      ...(r.folder ? { folder: r.folder } : {}),
      ...(r.title ? { title: r.title } : {}),
      ...(r.linked_by ? { linked_by: r.linked_by } : {}),
      template: r.template,
    }));
    void setValue(path, out);
  }

  function addRuleDraft(): void {
    ruleDrafts = [...ruleDrafts, { folder: "", title: "", linked_by: "", template: "" }];
  }

  function removeRuleDraft(idx: number): void {
    const next = ruleDrafts.filter((_, i) => i !== idx);
    ruleDrafts = next;
    saveRules(next);
  }

  function addListItem(): void {
    const item = newItem.trim();
    if (!item) return;
    newItem = "";
    const cur = Array.isArray(v) ? (v as string[]) : [];
    if (cur.includes(item)) return;
    void setValue(path, [...cur, item]);
  }

  function removeListItem(idx: number): void {
    const cur = Array.isArray(v) ? (v as string[]) : [];
    void setValue(path, cur.filter((_, i) => i !== idx));
  }

  $effect(() => {
    const wantFolders = kind === "folder" || isFolderList || path === "notes.template_rules";
    if (!wantFolders && kind !== "file") return;
    const tplPrefix = `${(settings.config?.notes.templates || "templates").replace(/\/+$/, "")}/`;
    void workspacePaths().then((p) => {
      picks = (wantFolders ? p.folders : p.files).slice(0, 4000);
      if (path === "notes.template_rules") {
        templatePicks = p.files
          .filter((f) => f.startsWith(tplPrefix) && f.endsWith(".md"))
          .map((f) => f.slice(tplPrefix.length, -3))
          .slice(0, 1000);
      }
    });
  });

  // dragging a slider saves at most every 150 ms (each save rewrites config.toml)
  let slideT: ReturnType<typeof setTimeout> | undefined;
  const slide = (n: number) => { clearTimeout(slideT); slideT = setTimeout(() => void setValue(path, n), 150); };
  const num = (x: string) => { const n = Number(x); return Number.isFinite(n) ? (s.type === "integer" ? Math.round(n) : n) : null; };
  const swatches = $derived(path === "ui.palette" || path === "ui.palette_dark");
  // an accent left empty is the scheme's: the colour picker shows that one, not a stand-in
  const schemeAccent = $derived.by(() => {
    void settings.config?.ui; // the scheme, the theme and the accent are all set on <html> from these
    if (kind !== "colour" || typeof document === "undefined") return "#8aa4ff";
    const probe = document.createElement("span");
    probe.style.color = "var(--accent)";
    document.body.append(probe);
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(probe).color);
    probe.remove();
    return m ? "#" + m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, "0")).join("") : "#8aa4ff";
  });
  const shownDefault = $derived.by(() => {
    const d = defaultOf(path);
    if (Array.isArray(d)) return d.length ? d.join(", ") : "empty";
    if (d === "" || d === null || d === undefined) return "empty";
    if (typeof d === "boolean") return d ? "on" : "off";
    return String(d);
  });
</script>

<div class="row" class:modified class:stacked={swatches || (s.type === "array" && !!s.items && resolve(s.items).type === "object")} data-path={path}>
  <div class="label">
    <label for={path}>{label}</label>
    {#if path === "ui.contrast"}
      <p>High strengthens text and borders. System follows your device’s contrast setting.</p>
    {:else if path === "ui.shape"}
      <p>Paper keeps panes flush. Cards adds rounded corners and space between panes.</p>
    {:else if path === "ui.tabs"}
      <p>Show open tabs across the top or in the sidebar.</p>
    {:else if path === "ui.obsidian_theme"}
      <p>Use an installed theme or return to your workspace colours.</p>
    {:else if path === "ui.font_size"}
      <p>Scale text and controls across the app. The default is 14 px.</p>
    {:else if s.description}<p>{plain(s.description)}</p>{/if}
    {#if modified}
      <button class="reset" onclick={() => void resetValue(path, label)} title="Default: {shownDefault}">modified · reset to {shownDefault}</button>
    {/if}
  </div>
  <div class="control">
    {#if path === "ui.obsidian_theme"}
      {@const current = String(v ?? "")}
      <select id={path} value={current} onchange={e => setValue(path, e.currentTarget.value)}>
        <option value="">Workspace palette</option>
        {#if current && !obsidianThemes.some(t => t.id === current)}<option value={current}>{current} (missing)</option>{/if}
        {#each obsidianThemes as t (t.id)}
          <option value={t.id} disabled={!t.valid && t.id !== current}>{t.name}{t.valid ? "" : ` — ${t.error ?? "invalid"}`}</option>
        {/each}
      </select>
    {:else if swatches}
      <PaletteSwatches {path} {label} />
    {:else if s.type === "boolean"}
      <button id={path} class="switch" class:on={v === true} role="switch" aria-checked={v === true} aria-label={label} onclick={() => setValue(path, !v)}><span></span></button>
    {:else if opts && opts.length <= 4}
      {@const selected = Math.max(0, opts.findIndex(o => v === o.value))}
      <div class="seg" role="radiogroup" id={path} aria-label={label} tabindex="-1" onkeydown={radioKeys}>
        {#each opts as o, i (o.value)}
          <button role="radio" aria-checked={v === o.value} tabindex={i === selected ? 0 : -1} class:on={v === o.value} title={o.note ? plain(o.note) : undefined} onclick={() => setValue(path, o.value)}>{choiceLabel(s, o.value)}</button>
        {/each}
      </div>
    {:else if opts}
      <Select id={path} value={String(v)} onchange={(x) => setValue(path, x)}
        options={opts.map((o) => ({ value: o.value, label: choiceLabel(s, o.value), note: o.note ? plain(o.note) : undefined }))} />
    {:else if s.type === "integer" || s.type === "number"}
      <div class="range">
        {#if s.minimum !== undefined && s.maximum !== undefined}
          <input type="range" min={s.minimum} max={s.maximum} step={s.type === "integer" ? 1 : 0.02} value={v as number} aria-label="{label} slider"
            oninput={(e) => { const n = num(e.currentTarget.value); if (n !== null) slide(n); }} />
        {/if}
        <input id={path} type="number" value={v as number} min={s.minimum} max={s.maximum} step={s.type === "integer" ? 1 : 0.02}
          onchange={(e) => { const n = num(e.currentTarget.value); if (n !== null) void setValue(path, n); }} />
      </div>
    {:else if path === "notes.template_rules"}
      <div class="rules-editor" data-testid="template-rules-editor">
        {#each ruleDrafts as rule, idx (idx)}
          <div class="rule-row">
            <input
              type="text"
              class="rule-in"
              placeholder="Folder (optional)"
              aria-label="Rule {idx + 1} folder"
              list={picks.length ? listId : undefined}
              bind:value={rule.folder}
              onchange={() => saveRules(ruleDrafts)}
            />
            <input
              type="text"
              class="rule-in"
              placeholder="Title match (optional)"
              aria-label="Rule {idx + 1} title match"
              bind:value={rule.title}
              onchange={() => saveRules(ruleDrafts)}
            />
            <input
              type="text"
              class="rule-in"
              placeholder="Linked by property (optional)"
              aria-label="Rule {idx + 1} linked by property"
              bind:value={rule.linked_by}
              onchange={() => saveRules(ruleDrafts)}
            />
            <input
              type="text"
              class="rule-in"
              placeholder="Template name"
              aria-label="Rule {idx + 1} template"
              list={templatePicks.length ? tplListId : undefined}
              bind:value={rule.template}
              onchange={() => saveRules(ruleDrafts)}
            />
            <button type="button" class="icon-btn" title="Remove rule" aria-label="Remove rule {idx + 1}" onclick={() => removeRuleDraft(idx)}>
              <Icon name="close" size={12} />
            </button>
          </div>
        {/each}
        {#if picks.length}<datalist id={listId}>{#each picks as p (p)}<option value={p}></option>{/each}</datalist>{/if}
        {#if templatePicks.length}<datalist id={tplListId}>{#each templatePicks as t (t)}<option value={t}></option>{/each}</datalist>{/if}
        <button type="button" class="add-rule-btn" onclick={addRuleDraft}>+ Add rule</button>
      </div>
    {:else if s.type === "array" && s.items && resolve(s.items).type === "object"}
      <!-- a list of records: one JSON object per line, checked before it is saved -->
      <textarea id={path} rows={Math.min(8, Math.max(3, ((v as unknown[]) ?? []).length + 1))} spellcheck="false" class="records"
        onchange={(e) => {
          try { void setValue(path, e.currentTarget.value.split("\n").map((x) => x.trim()).filter(Boolean).map((x) => JSON.parse(x))); listError = ""; }
          catch (err) { listError = `Not saved: ${errText(err)}`; }
        }}>{((v as unknown[]) ?? []).map((x) => JSON.stringify(x, (_k, val) => (val === null ? undefined : val))).join("\n")}</textarea>
      <span class="hint">{listError || `one per line, as {${Object.keys(resolve(s.items).properties ?? {}).map((k) => `"${k}": …`).join(", ")}}`}</span>
    {:else if s.type === "array"}
      {@const items = Array.isArray(v) ? (v as string[]) : []}
      <div class="list-editor" data-testid="list-editor-{path}">
        {#if items.length}
          <div class="chip-list">
            {#each items as item, idx (`${idx}:${item}`)}
              <span class="list-chip">
                <span>{item}</span>
                <button type="button" class="chip-rm" aria-label="Remove {item}" title="Remove {item}" onclick={() => removeListItem(idx)}>×</button>
              </span>
            {/each}
          </div>
        {/if}
        <div class="list-add-row">
          <input
            id={path}
            type="text"
            class="list-input"
            bind:value={newItem}
            list={isFolderList && picks.length ? listId : undefined}
            placeholder="Add item…"
            spellcheck="false"
            onkeydown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addListItem();
              } else if (e.key === "Backspace" && !newItem && items.length) {
                e.preventDefault();
                removeListItem(items.length - 1);
              }
            }}
          />
          <button type="button" class="add-item-btn" disabled={!newItem.trim()} onclick={addListItem}>Add</button>
        </div>
        {#if isFolderList && picks.length}<datalist id={listId}>{#each picks as p (p)}<option value={p}></option>{/each}</datalist>{/if}
      </div>
    {:else if kind === "colour"}
      <div class="colour">
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : schemeAccent} aria-label="{label} picker"
          onchange={(e) => setValue(path, e.currentTarget.value)} />
        <input id={path} type="text" class="short" value={(v as string) ?? ""} placeholder="the scheme's" spellcheck="false" onchange={(e) => setValue(path, e.currentTarget.value.trim())} />
        {#if v}<button class="icon-btn" title="Use the theme's colour" aria-label="Clear {label}" onclick={() => setValue(path, "")}><Icon name="close" size={12} /></button>{/if}
      </div>
    {:else if sug.length}
      <!-- detected choices, plus the current value even when undetected (bundled fonts), and Default for "" -->
      {@const choices = [
        ...(defaultOf(path) === "" || v === "" ? [{ value: "", label: "Default" }] : []),
        ...(v && !sug.some((o) => o.value === v) ? [{ value: String(v), label: `${v} (current)` }] : []),
        ...sug.map((o) => ({ value: o.value, label: o.label })),
      ].filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i)}<!-- a value detected twice (or "" both as Default and detected) broke the list -->
      <Select id={path} value={custom ? "\u0000custom" : String(v ?? "")}
        onchange={(x) => { if (x === "\u0000custom") custom = true; else { custom = false; void setValue(path, x); } }}
        options={[...choices, { value: "\u0000custom", label: "Type a value…" }]} />
      {#if custom}
        <input type="text" value={(v as string) ?? ""} spellcheck="false" placeholder="type a value" aria-label="{label} (custom)"
          onchange={(e) => { custom = false; void setValue(path, e.currentTarget.value.trim()); }} />
      {/if}
      <span class="hint">{sug.length} detected</span>
    {:else}
      <input id={path} type="text" value={(v as string) ?? ""} spellcheck="false" list={picks.length ? listId : undefined}
        placeholder={kind === "folder" ? "a folder in the workspace" : kind === "file" ? "a file in the workspace" : defaultOf(path) === "" ? "default" : ""}
        onchange={(e) => setValue(path, e.currentTarget.value)} />
      {#if picks.length}
        <datalist id={listId}>{#each picks as p (p)}<option value={p}></option>{/each}</datalist>
        <span class="hint">{kind === "folder" ? "pick or type a folder" : "pick or type a file"}</span>
      {/if}
    {/if}
  </div>
</div>

<style>
  .row { display: flex; gap: 24px; align-items: center; justify-content: space-between; padding: 12px 0; border-top: 1px solid var(--border); }
  /* a list of records needs the row's width: its control goes under the description */
  .row.stacked { flex-direction: column; align-items: stretch; gap: 8px; }
  .row.modified { box-shadow: inset 2px 0 0 var(--accent); padding-left: 10px; margin-left: -12px; }
  .label { min-width: 0; overflow-wrap: anywhere; }
  .label label { font-weight: 500; color: var(--text); }
  .label p { margin: 2px 0 0; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
  .reset { margin-top: 3px; padding: 0; color: var(--accent); font-size: calc(11.5px * var(--ui-scale, 1)); }
  .reset:hover { text-decoration: underline; }
  .control { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 3px; max-width: 62%; }
  select { width: min(240px, 100%); min-height: 32px; }
  input, textarea, select { font: inherit; font-size: calc(13px * var(--ui-scale, 1)); color: var(--text); background: var(--bg-elev); border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm); padding: 5px 9px; }
  input[type="text"] { width: 240px; }
  input.short { width: 100px; font-family: var(--font-mono); }
  .control :global(.select) { width: 240px; }
  input[type="number"] { width: 80px; text-align: right; }
  input[type="range"] { width: 150px; padding: 0; border: 0; background: none; accent-color: var(--accent); }
  input[type="color"] { width: 34px; height: 30px; padding: 2px; cursor: pointer; }
  .range, .colour { display: flex; gap: 8px; align-items: center; max-width: 100%; }
  .range input[type="range"], .colour input[type="text"] { min-width: 0; }
  textarea { width: 240px; font-family: var(--font-mono); resize: vertical; }
  /* a list of records: one per line, read whole (no wrapping), as wide as the row allows */
  textarea.records { width: 100%; box-sizing: border-box; white-space: pre; overflow-x: auto; font-size: calc(12px * var(--ui-scale, 1)); }
  input:focus, textarea:focus { outline: none; border-color: var(--accent); }
  .hint { color: var(--text-faint); font-size: calc(11px * var(--ui-scale, 1)); }
  .seg { display: inline-flex; flex-wrap: wrap; max-width: 100%; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); overflow: hidden; }
  .seg button { padding: 4px 12px; flex: auto; overflow-wrap: anywhere; min-height: 30px; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text-muted); border-right: 1px solid var(--border); }
  .seg button:last-child { border-right: 0; }
  .seg button:hover { background: var(--bg-hover); color: var(--text); }
  .seg button:focus-visible { outline-offset: -2px; }
  .seg button.on { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
  /* Let wide controls wrap below their labels when this page sits in a narrow pane. */
  @container (max-width: 470px) {
    .row { flex-wrap: wrap; gap: 10px 16px; }
    .label { flex: 1 1 58%; }
    .control { align-items: flex-start; max-width: 100%; }
    .control :global(.select), input:not([type="checkbox"]):not([type="color"]):not([type="range"]), textarea { max-width: 100%; }
    .range { flex-wrap: wrap; }
  }
  :global(html.phone) .seg button { padding: 8px 14px; }
  .icon-btn { display: grid; place-items: center; width: 24px; height: 24px; border-radius: var(--radius-sm); color: var(--text-muted); }
  .icon-btn:hover { background: var(--bg-active); color: var(--text); }
  .row.stacked .control { width: 100%; max-width: 100%; align-items: stretch; }
  .rules-editor { display: flex; flex-direction: column; gap: 6px; width: 100%; }
  .rule-row { display: grid; grid-template-columns: 1fr 1fr 1fr 1fr auto; gap: 6px; align-items: center; }
  input.rule-in { width: 100%; min-width: 0; box-sizing: border-box; }
  .add-rule-btn, .add-item-btn { align-self: flex-start; padding: 4px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-elev); color: var(--text); font-size: calc(12px * var(--ui-scale, 1)); font-weight: 500; cursor: pointer; }
  .add-rule-btn:hover, .add-item-btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
  .add-item-btn:disabled { opacity: .45; cursor: default; }
  .list-editor { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-width: min(320px, 100%); }
  .chip-list { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 5px; max-width: 100%; }
  .list-chip, .hint { max-width: 100%; overflow-wrap: anywhere; }
  .list-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px 2px 8px; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--bg-alt); color: var(--text); font-family: var(--font-mono); font-size: calc(11.5px * var(--ui-scale, 1)); }
  .chip-rm { flex: none; display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; color: var(--text-muted); cursor: pointer; }
  .chip-rm:hover { background: var(--bg-hover); color: var(--red); }
  .list-add-row { display: flex; align-items: center; gap: 6px; max-width: 100%; }
  input.list-input { width: 184px; min-width: 0; font-family: var(--font-mono); }
  @container (max-width: 640px) { .rule-row { grid-template-columns: 1fr; } }
</style>
