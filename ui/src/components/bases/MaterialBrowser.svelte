<script lang="ts">
  import { onMount, tick } from "svelte";
  import Icon from "../Icon.svelte";
  import RecordPicker from "./RecordPicker.svelte";
  import RecordComparison from "./RecordComparison.svelte";
  import MaterialInspector from "./MaterialInspector.svelte";
  import { below, popMenu, type MenuItem } from "../../lib/menu";
  import { api } from "../../lib/api";
  import { openPath } from "../../lib/dock";
  import { movedTabs } from "../../lib/gone-files";
  import { fileIcon } from "../../lib/panes";
  import { basename, dirOf, shownName } from "../../lib/paths";
  import { classifyStatus } from "../../lib/base-format";
  import { reloadOnChange } from "../../lib/reload-on-change";
  import { errText } from "../../lib/text";
  import { materialBase, projectsOf, readMaterial, writeMaterial, type Material } from "../../lib/materials";
  import type { BaseView } from "../../lib/types";
  import type { BaseCell } from "../../lib/gen/BaseCell";
  import type { BaseRow } from "../../lib/gen/BaseRow";

  let { folder = "", project, initialPath, basePath, view, reload, onback }: {
    folder?: string; project?: string; initialPath?: string;
    basePath?: string; view?: BaseView; reload?: () => Promise<void>; onback: () => void;
  } = $props();

  let host: HTMLElement;
  let list = $state<HTMLElement>();
  let inspector = $state<MaterialInspector>();
  let local = $state.raw<BaseView>();
  let current = $derived(view ?? local);
  let title = $derived(project || (basePath && shownName(basePath).replace(/\.base$/i, "")) || basename(folder) || "Vault");
  let scope = $derived(project ? "Daybook" : basePath ? view?.name : folder ? dirOf(folder) || "Vault" : "");
  let search = $state("");
  let query = $derived(search.trim().toLowerCase());
  // svelte-ignore state_referenced_locally -- initial state, local to this tab
  let recursive = $state(!!folder || !!project);
  // svelte-ignore state_referenced_locally -- the requested file seeds selection
  let choice = $state(initialPath);
  let detail = $state(false);
  let mode = $state<"Files" | "Base">("Base");
  let limit = $state(100);
  let loading = $state(false);
  let loadError = $state("");
  let issue = $state("");
  let busy = $state(false);
  let panel = $state<"save" | "add" | "">("");
  let dest = $state("");
  let comparison = $state<string[]>([]);
  let undo = $state<{ title: string; run: () => Promise<void> }>();
  let rows = $derived((current?.rows ?? []).filter(r => !query || (folder && r.path.startsWith(folder + "/") ? r.path.slice(folder.length + 1) : r.path).toLowerCase().includes(query)));
  let selected = $derived(rows.find(r => r.path === choice)?.path);
  let shown = $derived(rows.slice(0, limit));
  let folders = $derived(new Set(rows.map(r => dirOf(r.path))).size);
  let indices = $derived({
    status: current?.columns.findIndex(c => c.key === "status") ?? -1,
    source: current?.columns.findIndex(c => c.key === "source") ?? -1,
    date: current?.columns.findIndex(c => c.id === "file.mtime") ?? -1,
  });
  // Keep the useful columns of a custom Base even when it has no status or source.
  let secondary = $derived.by(() => {
    const choices = current?.columns.flatMap((col, i) => ["file.name", "file.folder", "file.path"].includes(col.id) ? [] : [i]) ?? [];
    return [...new Set([indices.status, indices.source, ...choices].filter(i => i >= 0))].slice(0, 2);
  });
  function heading(i: number) {
    if (i === indices.status) return "Status";
    if (i === indices.source) return "Source";
    return current?.columns[i]?.label ?? "";
  }

  function cell(c?: BaseCell): string {
    if (!c || c.t === "null") return "";
    if (c.t === "list") return c.items.map(cell).join(", ");
    return "text" in c ? c.text : String(c.value);
  }
  function statusOf(r: BaseRow) { return cell(r.cells[indices.status]); }
  let statuses = $derived([...new Set((current?.rows ?? []).map(statusOf).filter(Boolean))]);

  let seq = 0;
  async function load() {
    if (reload) return reload();
    const id = ++seq;
    loading = true;
    try {
      const result = await api.baseQuery(materialBase(folder, recursive, project));
      if (id !== seq) return;
      if (result.error) throw new Error(result.error);
      local = result.views[0];
      loadError = "";
    } catch (e) { if (id === seq) loadError = errText(e); }
    finally { if (id === seq) loading = false; }
  }

  onMount(() => {
    if (view) return;
    void load().then(() => { if (initialPath && rows.some(r => r.path === initialPath)) select(initialPath); });
    return reloadOnChange(() => void load(), { wait: 450, host: () => host });
  });

  export function select(path: string) {
    if (!rows.some(r => r.path === path)) {
      if (!current?.rows.some(r => r.path === path)) return;
      search = "";
    }
    choice = path;
    detail = true;
    comparison = [];
    panel = "";
    limit = Math.max(limit, rows.findIndex(r => r.path === path) + 1);
    void tick().then(() => {
      if (host.clientWidth <= 710) inspector?.focusBack();
      else list?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
    });
  }

  function closeInspector() {
    detail = false;
    void tick().then(() => {
      const row = Array.from(list?.querySelectorAll<HTMLButtonElement>(".entry") ?? []).find(r => r.title === choice);
      row?.focus();
    });
  }

  function compare() {
    const first = selected ?? rows[0]?.path;
    if (!first) return;
    const ext = (p: string) => p.split(".").at(-1)?.toLowerCase();
    const rank = (p: string) => basename(p) === basename(first) ? 0 : ext(p) === ext(first) ? 1 : 2;
    comparison = [first, ...rows.map(r => r.path).filter(p => p !== first).sort((a,b) => rank(a) - rank(b))];
  }

  function openSave() {
    dest = (folder ? folder + "/" : "") + title + ".base";
    panel = panel === "save" ? "" : "save";
  }

  function collectionMenu(e: MouseEvent) {
    const items: MenuItem[] = [
      { label: "Show files", icon: mode === "Files" ? "check" : "folder-open", run: () => (mode = "Files") },
      { label: "Show Base columns", icon: mode === "Base" ? "check" : "table", run: () => (mode = "Base") },
      { label: "Compare files", icon: "columns", disabled: rows.length < 2, run: compare },
    ];
    if (!project && !view) items.push({ label: recursive ? "Exclude subfolders" : "Include subfolders", icon: "folder-tree", run: () => { recursive = !recursive; void load(); } });
    if (project) items.push({ label: "Save as Base", icon: "table", disabled: !current || busy, run: openSave });
    popMenu(below(e, items));
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    issue = "";
    try { await action(); }
    catch (e) { issue = errText(e); }
    finally { busy = false; }
  }

  function save() {
    return run(async () => {
      const path = dest.trim().replace(/\.base$/i, "") + ".base";
      if (!path.slice(0,-5) || path.endsWith("/.base")) throw new Error("Choose a name for the Base.");
      const result = await api.createFile(path, materialBase(folder, recursive, project, search.trim()));
      if (!result.written) throw new Error(path + " already exists. Choose another name.");
      panel = "";
      openPath(path);
    });
  }

  async function edit(path: string, before: Material, key: string, value: unknown, remove = false) {
    await writeMaterial(path, before, key, value, basePath, remove);
    const previous = before.properties[key];
    const note = before.note ?? path + ".md";
    undo = {
      title: (remove ? "Cleared " : "Updated ") + key + " · " + basename(path),
      run: async () => {
        await api.editMaterial({ path, note, key, base: basePath, expected: remove ? null : value,
          value: previous ?? null, remove: previous === undefined });
      },
    };
    await load();
  }

  function addToProject(path: string) {
    return run(async () => {
      const before = await readMaterial(path);
      const old = before.properties.projects;
      const projects = projectsOf(old);
      if (old != null && (!Array.isArray(old) ? typeof old !== "string" : projects.length !== old.length)) {
        throw new Error("This file has a structured projects property. Edit its note to add a project.");
      }
      if (!projects.includes(project!)) await edit(path, before, "projects", [...projects, project]);
      panel = "";
      search = "";
      select(path);
    });
  }

  async function relocate(from: string, to: string) {
    const follow = movedTabs(from, to);
    await api.move(from, to);
    for (const p of follow) openPath(p);
    choice = to;
    await load();
    if (selected !== to) detail = false;
  }

  function move(from: string, to: string) {
    return run(async () => {
      await relocate(from, to);
      undo = undefined;
      const snapshot = await readMaterial(to);
      undo = { title: "Moved to " + to, run: async () => {
        const now = await readMaterial(to);
        if (now.mtime !== snapshot.mtime || now.size !== snapshot.size || now.note !== snapshot.note) {
          throw new Error("The moved file has changed. Check the file before moving it back.");
        }
        await relocate(to, from);
      }};
    });
  }
</script>

<section class="materials" aria-label="Files and Bases" bind:this={host}>
  {#if comparison.length}
    <RecordComparison paths={comparison} onclose={() => comparison = []} onselect={p => current?.rows.some(r => r.path === p) ? select(p) : openPath(p)} />
  {:else}
    <header>
      <button class="back" aria-label={basePath ? "Return to full view" : "Close collection"} title={basePath ? "Return to full view" : "Close collection"} onclick={onback}>
        <Icon name="arrow-left" size={17} />
      </button>
      <div class="identity">
        {#if scope}<div class="scope" title={scope}>{scope}</div>{/if}
        <h1 title={title}>{title}</h1>
      </div>
      <div class="actions">
        {#if project}
          <button class="action primary" disabled={busy} onclick={() => panel = panel === "add" ? "" : "add"}><Icon name="plus" size={15}/>Add file</button>
        {:else if !basePath}
          <button class="action primary" disabled={!current || busy} onclick={openSave}>Save as Base</button>
        {/if}
        <button class="action collection-menu" title="Collection actions" aria-label="Collection actions" aria-haspopup="menu" onclick={collectionMenu}><Icon name="more" size={17} /></button>
      </div>
    </header>
    {#if panel === "save"}
      <form class="save" onsubmit={e => { e.preventDefault(); void save(); }}>
        <label>Base path<input bind:value={dest} required spellcheck="false" /></label>
        <button class="action primary" disabled={busy}>Save</button>
        <button type="button" class="action" onclick={() => panel = ""}>Cancel</button>
        <small>Updates as files change{search.trim() ? " · Matches “" + search.trim() + "”" : ""}</small>
      </form>
    {:else if panel === "add"}
      <div class="add">
        <p>Link an existing file to {project}. Its location stays the same.</p>
        <RecordPicker exclude={current?.rows.map(r => r.path)} onpick={addToProject} onclose={() => panel = ""}/>
      </div>
    {/if}
    {#if loadError || issue}
      <div class="notice error" role="alert"><span>{loadError || issue}</span>
        {#if loadError}<button onclick={() => void load()}>Retry</button>{:else}<button onclick={() => issue = ""}>Dismiss</button>{/if}
      </div>
    {:else if undo}
      {@const last = undo}
      <div class="notice" role="status"><span>{last.title}</span>
        <button disabled={busy} onclick={() => void run(async () => { await last.run(); undo = undefined; await load(); })}>Undo</button>
        <button aria-label="Dismiss undo" onclick={() => undo = undefined}><Icon name="close" size={14}/></button>
      </div>
    {/if}
    <div class="split" class:detail={detail && !!selected}>
      <div class="main">
        <div class="bar">
          <div class="meta">{rows.length} {rows.length === 1 ? "file" : "files"}{folders > 1 ? " in " + folders + " folders" : ""}</div>
          <input type="search" placeholder="Find a file…" aria-label="Find a file" bind:value={search} oninput={() => { limit = 100; if (list) list.scrollTop = 0; }} />
        </div>
        <div class="list" bind:this={list} aria-busy={loading}>
          <div class="labels">
            <span>{mode === "Base" ? "Name" : "File"}</span>
            {#if mode === "Base"}
              {#each secondary as i, n}<span class:extra={n === 1}>{heading(i)}</span>{/each}
            {:else}<span>Folder</span><span class="extra">{indices.date >= 0 ? "Modified" : "Type"}</span>{/if}
          </div>
          {#each shown as row (row.path)}
            {@const dir = dirOf(row.path)}
            <button class="entry" aria-pressed={detail && row.path === selected} title={row.path} onclick={() => select(row.path)} ondblclick={() => openPath(row.path)}>
              <span class="file">
                <span class="glyph" class:note={/\.md$/i.test(row.path)} class:sheet={/\.(csv|tsv|dat)$/i.test(row.path)}><Icon name={fileIcon(row.path)} size={18}/></span>
                <span class="name">{basename(row.path)}{#if mode === "Base" && folders > 1}<small>{dir || "Vault"}</small>{/if}</span>
              </span>
              {#if mode === "Base"}
                {#each secondary as i, n}
                  {@const value = cell(row.cells[i])}
                  <span class:extra={n === 1} title={value}>
                    {#if i === indices.status && value}
                      <span class="record-status" data-tone={classifyStatus(value).tone}>{value}</span>
                    {:else}{value || "—"}{/if}
                  </span>
                {/each}
              {:else}
                <span title={dir}>{dir || "Vault"}</span>
                <span class="extra">{indices.date >= 0 ? cell(row.cells[indices.date]).slice(0,10) || "—" : basename(row.path).split(".").at(-1)?.toUpperCase()}</span>
              {/if}
            </button>
          {:else}
            <p class="empty">{loading ? "Reading files…" : query ? "No files match your search." : "No files in this collection."}</p>
          {/each}
          {#if shown.length < rows.length}<button class="action more" onclick={() => limit += 100}>Show more ({rows.length - shown.length} left)</button>{/if}
        </div>
      </div>
      {#if detail && selected}
        {#key selected}
          <MaterialInspector bind:this={inspector} path={selected} {busy} {statuses} revision={current} {project}
            onselect={p => current?.rows.some(r => r.path === p) ? select(p) : openPath(p)}
            onback={closeInspector} onmove={move}
            onedit={(p, before, key, value, remove) => run(() => edit(p, before, key, value, remove))} />
        {/key}
      {/if}
    </div>
  {/if}
</section>

<style>
  .materials {
    container: collection / inline-size;
    width: 100%; height: 100%; min-width: 0; min-height: 0;
    display: flex; flex-direction: column; flex: 1;
    color: var(--text); background: var(--bg); font: 13px/1.45 var(--font-ui);
    --collection-gap: clamp(14px, 3cqw, 40px);
  }
  header, .actions, button, .save, .notice, .bar, .meta, .file, .glyph {
    display: flex; align-items: center; gap: 7px;
  }
  button { border: 0; color: inherit; background: transparent; padding: 6px; border-radius: var(--radius); font: inherit; font-weight: 500; cursor: pointer; }
  button:enabled:hover { background: var(--bg-hover); }
  button:disabled { opacity: .46; cursor: default; }
  header { gap: 13px; padding: clamp(15px,2.4cqw,34px) var(--collection-gap); border-bottom: 1px solid var(--border); }
  .identity { flex: 1; min-width: 0; }
  .scope, h1, .entry span, small, .notice span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .scope { font-size: 12px; color: var(--text-muted); }
  h1 { margin: 0; font: var(--journal-title); color: var(--journal-ink); letter-spacing: -.025em; }
  .action { padding: 7px 12px; border: 1px solid var(--border); }
  .primary { color: var(--accent-fg); background: var(--accent); border-color: transparent; }
  button.primary:enabled:hover { background: var(--accent); filter: brightness(.92); }
  .back, .collection-menu { color: var(--text-muted); min-width: 34px; min-height: 34px; justify-content: center; border: 0; padding: 5px; }
  .save, .add, .notice { padding: 12px var(--collection-gap); background: var(--journal-wash); }
  .save { flex-wrap: wrap; }
  .save label, .notice span { flex: 1; }
  .save input { width: min(45cqw,380px); margin-left: 10px; }
  .add { overflow: auto; max-height: 50%; }
  .add p { margin: 0 0 8px; }
  .notice { padding-block: 4px; color: var(--journal-green); }
  .notice.error { color: var(--red); }
  .error span { white-space: normal; overflow-wrap: anywhere; }
  .split { display: flex; flex: 1; min-height: 0; }
  .main { display: flex; flex-direction: column; flex: 1; min-width: 0; padding: 0 var(--collection-gap); }
  .bar { justify-content: space-between; margin-block: 9px; gap: 12px; }
  input:not([type=checkbox]) { min-width: 0; color: var(--text); border: 1px solid var(--border); padding: 7px 10px; border-radius: var(--radius); background: var(--bg); font: inherit; }
  .bar input { width: min(52%, 260px); }
  .meta { flex: 1; }
  .list { overflow: auto; flex: 1; min-height: 0; scroll-padding-top: 37px; padding-bottom: 25px; }
  .entry,.labels { display: grid; grid-template-columns: minmax(0,1.65fr) minmax(0,.82fr) minmax(0,1.05fr); width: 100%; gap: 12px; padding: 11px 12px; border-bottom: 1px solid var(--border); text-align: left; }
  .labels,.meta,.entry > span:not(.file),.empty,small { color: var(--text-muted); font-weight: 400; font-size: 12px; }
  .labels { position: sticky; top: 0; z-index: 1; background: var(--bg); padding-block: 8px; font-weight: 550; }
  .entry { min-height: 54px; border-radius: 0; }
  .entry[aria-pressed=true] { background: var(--journal-wash); box-shadow: inset 3px 0 var(--accent); color: var(--journal-green); }
  .file { gap: 10px; }
  .glyph { flex-shrink: 0; justify-content: center; width: 30px; height: 33px; border-radius: var(--radius); color: var(--red); background: color-mix(in srgb,currentColor 8%,transparent); }
  .glyph.note { color: var(--cyan); }
  .glyph.sheet { color: var(--journal-green); }
  small { display: block; margin-top: 2px; }
  .record-status { display: block; width: fit-content; max-width: 100%; padding: 3px 9px; font-weight: 500; border-radius: 20px; color: var(--journal-green); background: color-mix(in srgb,currentColor 10%,var(--bg)); }
  .record-status[data-tone=blocked] { color: var(--red); }
  .record-status[data-tone=progress], .record-status[data-tone=review] { color: var(--cyan); }
  .record-status[data-tone=todo] { color: var(--text-muted); }
  .empty { text-align: center; margin: 40px auto; }
  .more { margin: 14px auto; }
  @container collection (max-width: 930px) {
    .entry, .labels { grid-template-columns: minmax(0,1.8fr) minmax(0,1fr); gap: 8px; }
    .extra { display: none; }
    h1 { font-size: 27px; }
  }
  @container collection (max-width: 710px) {
    .detail .main { display: none; }
    header { gap: 5px; padding-block: 9px; }
    .action { padding-inline: 8px; }
  }
  @container collection (max-width: 530px) {
    h1 { font-size: 24px; }
    .entry, .labels { padding-inline: 8px; }
    .save label { flex-basis: 100%; }
  }
  @media (pointer: coarse) {
    .back, .collection-menu, .action, .bar input { min-height: 40px; }
  }
</style>
