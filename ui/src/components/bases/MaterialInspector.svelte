<script lang="ts">
  import Icon from "../Icon.svelte";
  import RecordPicker from "./RecordPicker.svelte";
  import MaterialMove from "./MaterialMove.svelte";
  import { api } from "../../lib/api";
  import { STATUS_PRESETS } from "../../lib/base-format";
  import { parseSheet } from "../../lib/csv/parse";
  import { openPath } from "../../lib/dock";
  import { propertyLink, propertyText } from "../../lib/material-comparison";
  import { readMaterial, projectsOf, type Material } from "../../lib/materials";
  import { fileIcon } from "../../lib/panes";
  import { basename, dirOf, IMAGE_RE } from "../../lib/paths";
  import { splitFrontmatter } from "../../lib/property-model";
  import { thumbUrl, pdfThumbUrl } from "../../lib/raw";
  import { bytes, errReason } from "../../lib/text";
  import { vaultReady } from "../../lib/vault";
  import type { BaseView } from "../../lib/types";

  let { path, busy, revision, statuses, project, onselect, onback, onmove, onedit }: {
    path: string; busy: boolean; revision?: BaseView; statuses: string[]; project?: string;
    onselect: (path: string) => void; onback: () => void;
    onmove: (from: string, to: string) => Promise<void>;
    onedit: (path: string, record: Material, key: string, value: unknown, remove?: boolean) => Promise<void>;
  } = $props();

  let record = $state.raw<Material>();
  let error = $state("");
  let panel = $state<"" | "move" | "source" | "status">("");
  let custom = $state("");
  let status = $derived(String(record?.properties.status ?? ""));
  let choices = $derived([...new Set([status, ...statuses, ...STATUS_PRESETS.map(s => s.value), "Review", "Reviewed"].filter(Boolean))]);
  let source = $derived(record?.properties.source);
  let link = $derived(propertyLink(source, record?.note ?? path, "source"));
  let other = $derived(Object.entries(record?.properties ?? {}).filter(([key]) => !["status","source","file","shown","projects","locked"].includes(key)));
  let projects = $derived(projectsOf(record?.properties.projects));
  let locked = $derived(!!record?.properties.locked);
  let blocked = $derived(busy || locked);
  let sourceError = $state("");
  const id = $props.id();

  // A change elsewhere in the vault can alter incoming links, even when this file hasn't changed.
  $effect(() => {
    const target = path;
    void revision;
    let live = true;
    void Promise.all([readMaterial(target), vaultReady()]).then(([r]) => {
      if (live) { record = r; error = ""; }
    }, (e) => { if (live) { record = undefined; error = errReason(e); } });
    return () => { live = false; };
  });

  async function preview(path: string) {
    if (IMAGE_RE.test(path)) return { image: await thumbUrl(path, 640) };
    if (/\.pdf$/i.test(path)) return { image: await pdfThumbUrl(path, 480) };
    if (!/\.(csv|tsv|tab|dat|md|txt|tex|json|yaml|yml|toml|log|py|r|jl|js|rs)$/i.test(path)) return {};
    const { text } = await api.rawHead(path, 8192);
    if (text.includes("\0")) return {};
    if (/\.(csv|tsv|tab|dat)$/i.test(path)) return { table: parseSheet(text, path) };
    return { text: (/\.md$/i.test(path) ? splitFrontmatter(text).body : text).trim().slice(0, 800) };
  }

  let image = $derived.by(() => {
    const mtime = record?.mtime;
    return mtime === undefined ? undefined : preview(path).catch(() => undefined);
  });

  function change(key: string, value: unknown, remove = false) {
    if (record && !blocked) void onedit(path, record, key, value, remove);
    panel = "";
  }

  function pick(p: string) {
    if (/[\[\]|#\r\n]/.test(p)) { sourceError = "Rename the file to remove link punctuation before linking it."; return; }
    change("source", "[[" + p + "]]");
  }
  let backButton = $state<HTMLButtonElement>();
  export function focusBack() { backButton?.focus({ preventScroll: true }); }
</script>

{#snippet reference(p: string)}
  <button class="reference" title={p} onclick={() => onselect(p)}>
    <Icon name={fileIcon(p)} size={15}/>
    <span>{basename(p)}<small>{dirOf(p) || "Vault"}</small></span>
    <Icon name="arrow-right" size={13}/>
  </button>
{/snippet}

<aside class="material-inspector" aria-label="File details">
  <button class="return" bind:this={backButton} onclick={onback}><Icon name="arrow-left" size={14}/> Back to files</button>
  <div class="crumb"><Icon name={fileIcon(path)} size={14}/>{dirOf(path) || "Vault"}</div>
  <h2>{basename(path)}</h2>
  {#if record}
    <small>{bytes(record.size)} · {new Date(record.mtime).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</small>
  {/if}
  <div class="actions">
    <button class="action primary" onclick={() => openPath(path)}>Open <Icon name="external-link" size={13}/></button>
    <button class="action" disabled={busy} onclick={() => panel = panel === "move" ? "" : "move"}>Move…</button>
  </div>
  {#if panel === "move"}
    <MaterialMove {path} {busy} {onmove} oncancel={() => panel = ""}/>
  {:else if error}
    <p role="alert">{error}</p>
  {:else if record}
    {#if image}
      {#await image then content}
        {#if content?.image}
          <button class="preview" title="Open preview" onclick={() => openPath(path)}><img src={content.image} alt={basename(path)}/></button>
        {:else if content?.text}
          <pre class:note={/\.md$/i.test(path)}>{content.text}</pre>
        {:else if content?.table}
          <div class="data">
            <table aria-label="Data preview">
              <thead><tr>{#each content.table.header.slice(0,8) as col}<th>{col}</th>{/each}</tr></thead>
              <tbody>{#each content.table.rows.slice(0,5) as row}
                <tr>{#each row.slice(0,8) as value}<td>{value}</td>{/each}</tr>
              {/each}</tbody>
            </table>
          </div>
        {/if}
      {/await}
    {/if}
    <div class="field">
      <label for={id + "-status"}>Status</label>
      {#if panel === "status"}
        <form onsubmit={e => { e.preventDefault(); if (custom.trim()) change("status", custom.trim()); }}>
          <input id={id + "-status"} placeholder="New status" bind:value={custom} required />
          <button disabled={blocked}>Save</button>
          <button type="button" aria-label="Cancel" onclick={() => panel = ""}><Icon name="close" size={14}/></button>
        </form>
      {:else}
        <select id={id + "-status"} disabled={blocked} value={status} onchange={e => {
          const value = e.currentTarget.value;
          e.currentTarget.value = status;
          if (value === id) { panel = "status"; custom = ""; }
          else change("status", value || null, !value);
        }}>
          <option value="">No status</option>
          {#each choices as choice}<option value={choice}>{choice}</option>{/each}
          <option value={id}>New status…</option>
        </select>
      {/if}
    </div>
    <div class="field">
      <span>Source</span>
      <button class="link" disabled={blocked} onclick={() => { sourceError = ""; panel = panel === "source" ? "" : "source"; }}>
        {source ? "Change source" : "Link source"}
      </button>
      {#if source}<button class="clear" aria-label="Clear source" disabled={blocked} onclick={() => change("source", null, true)}><Icon name="close" size={14}/></button>{/if}
    </div>
    {#if panel === "source"}
      {#if sourceError}<p role="alert">{sourceError}</p>{/if}
      <RecordPicker exclude={[path, record.note ?? ""]} onpick={pick} onclose={() => panel = ""}/>
    {:else if link}
      {@render reference(link)}
    {:else if source}
      <div class="value">{propertyText(source)}</div>
    {/if}
    {#if projects.length}
      <div class="field">
        <span>Projects</span>
        <span class="value">{projects.join(", ")}</span>
        {#if project && projects.includes(project) && Array.isArray(record.properties.projects) && projects.length === record.properties.projects.length}
          <button disabled={blocked} aria-label="Remove from project" title="Remove from project" onclick={() => change("projects", projects.filter(p => p !== project), projects.length === 1)}><Icon name="close" size={14}/></button>
        {/if}
      </div>
    {/if}
    {#if locked}<small>This note is locked.</small>
    {:else if record.note !== path}
      {#if record.note}
        {@const note = record.note}
        <button class="meta-note" title={note} onclick={() => openPath(note)}>Metadata · {basename(note)} <Icon name="external-link" size={12}/></button>
      {:else}
        <small class="explain">The first edit creates {basename(path)}.md for properties. The original file stays unchanged.</small>
      {/if}
    {/if}
    {#if other.length}
      <details>
        <summary>More properties ({other.length})</summary>
        {#each other as [key,value]}
          <div class="field"><span>{key}</span><span class="value">{propertyText(value)}</span></div>
        {/each}
      </details>
    {/if}
    {#each [["Links", record.outgoing.filter(p => p !== link)], ["Backlinks", record.incoming]] as [heading,paths]}
      {#if Array.isArray(paths) && paths.length}
        <h3>{heading} <small>{paths.length}</small></h3>
        {#each paths as p}{@render reference(p)}{/each}
      {/if}
    {/each}
  {:else}
    <small>Reading file details…</small>
  {/if}
</aside>

<style>
  .material-inspector {
    flex: 0 0 clamp(295px,30%,440px); min-width: 0; overflow: auto; overflow-wrap: anywhere;
    border-left: 1px solid var(--border); background: color-mix(in srgb,var(--bg-alt) 52%,var(--bg));
    padding: clamp(17px,2.1cqw,30px); box-sizing: border-box;
  }
  .crumb, button, .actions, .field, form { display: flex; align-items: center; gap: 7px; }
  button { color: inherit; background: transparent; padding: 5px 6px; border: 0; border-radius: var(--radius); cursor: pointer; font: inherit; text-align: left; }
  button:disabled { opacity: .46; cursor: default; }
  button:enabled:hover { background: var(--bg-hover); }
  button :global(svg), .crumb :global(svg) { flex-shrink: 0; }
  .crumb,small,.field,.meta-note { font-size: 12px; color: var(--text-muted); }
  h2,h3 { color: var(--journal-ink); margin: 8px 0 3px; letter-spacing: -.02em; }
  h2 { font: 500 25px/1.18 var(--journal-serif); }
  h3 { font: var(--journal-label); margin-top: 21px; }
  .actions { margin: 16px 0; }
  .action { font-weight: 500; border: 1px solid var(--border); padding: 6px 15px; }
  .primary { color: var(--accent-fg); background: var(--accent); border-color: transparent; }
  button.primary:hover { background: var(--accent); filter: brightness(.92); }
  .preview,pre,.data {
    display: block; width: 100%; max-height: 205px; overflow: auto; background: var(--bg);
    box-sizing: border-box; margin: 0 0 14px; border: 1px solid var(--border); border-radius: var(--radius-lg);
  }
  .preview img { display: block; width: 100%; height: auto; max-height: 185px; object-fit: contain; }
  pre { font-size: 12px; padding: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
  pre.note { font: 15px/1.55 var(--journal-serif); }
  table { width: 100%; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
  th,td { text-align: right; white-space: nowrap; padding: 5px 10px; }
  th { color: var(--text-muted); font-weight: 550; }
  tr + tr, th { border-top: 1px solid var(--border); }
  .field { min-height: 44px; border-top: 1px solid var(--border); justify-content: space-between; }
  .field > :first-child { flex: 1; }
  .field select, .field form { max-width: 71%; }
  .field input, .field select { min-width: 0; max-width: 70%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 5px 6px; font: inherit; }
  .field select, .link { color: var(--journal-green); font-weight: 550; }
  .value { color: var(--text); max-width: 66%; }
  .reference { width: 100%; gap: 11px; font-weight: 500; padding: 7px; }
  .reference span { flex: 1; }
  .reference small { display: block; font-weight: 400; }
  .meta-note, .explain, details { display: block; margin-top: 10px; }
  details { font-size: 12px; }
  summary { color: var(--text-muted); cursor: pointer; margin-bottom: 6px; }
  [role=alert] { color: var(--red); }
  .return { margin-bottom: 10px; color: var(--journal-green); }
  @container collection (max-width: 710px) {
    .material-inspector { flex: 1; border: 0; }
  }
</style>
