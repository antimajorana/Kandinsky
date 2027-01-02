<script lang="ts">
  // Keep the guide available without fetching a plugin catalogue each time Home opens.
  import { tick } from "svelte";
  import { onScreen } from "../../lib/back";
  import { openPalette } from "../../lib/palette.svelte";
  import { recentFiles } from "../../lib/recent";
  import { verticalKeys } from "../../lib/vertical-keys";
  import { parseDocument, isSeq, isScalar } from "yaml";
  import { askNewNote } from "../../lib/notes-system";
  import { openPath } from "../../lib/dock";
  import { folders, journalTitle } from "../../lib/research.svelte";
  import { basename, dirOf, shownName } from "../../lib/paths";
  import { lastLine } from "../../lib/editor/places";
  import { pdfPosition } from "../../lib/pdf-position";
  import { exists } from "../../lib/vault-files";
  import { openCaptures } from "../../lib/quick-capture.svelte";
  import { phone } from "../../lib/phone.svelte";
  import { fileIcon } from "../../lib/panes";
  import Icon from "../Icon.svelte";
  import type { IconName } from "../../lib/panes";
  import { allCommands, keysOf } from "../../lib/keymap.svelte";
  import { api } from "../../lib/api";
  import { errText } from "../../lib/text";
  import { toast } from "../../lib/state.svelte";
  import { installFrom } from "../../lib/plugin-manage";
  import { settings } from "../../lib/settings.svelte";
  import type { Available } from "../../lib/gen/Available";

  let { doc, recentLayout = false }: { doc?: string; recentLayout?: boolean } = $props();
  const devMode = $derived(Boolean(settings.config?.developer_mode));

  /** The tour: what each does, in a line, and the command it runs. A command missing here (a phone) is left out. */
  const tour = $derived.by(() => {
    const known = new Set(allCommands().map((c) => c.id));
    const items: { id: string; icon: IconName; title: string; what: string }[] = [
      { id: "ui.palette", icon: "command", title: "Commands", what: "Find an action by typing a few letters" },
      { id: "ui.quickOpen", icon: "file", title: "Open a file", what: "Any note, PDF or drawing, by a part of its name" },
      { id: "ui.search", icon: "search", title: "Search", what: "Find a phrase inside your notes" },
      { id: "ui.note.new", icon: "file-text", title: "Use a template", what: "Create a note from a saved template" },
      { id: "ui.capture", icon: "inbox", title: "Capture", what: "A thought, a task or a link into today's log, without leaving what you do" },
      { id: "ui.sidePanel", icon: "panel-left", title: "Side panel", what: devMode ? "Files, search, outline and git, beside the page" : "Toggle the workspace navigation sidebar" },
      { id: "ui.libraries", icon: "library", title: "Library", what: "Browse your collections of books, drawings and papers" },
      { id: "ui.terminal.new", icon: "terminal", title: "Terminal", what: "Open a shell in this folder" },
      { id: "ui.bases", icon: "table", title: "Bases", what: "Organize notes in a table or board" },
      { id: "ui.workspace.switch", icon: "columns", title: "Workspaces", what: "Save or reopen a group of tabs and splits" },
      { id: "ui.recovery", icon: "clock", title: "Recovery Center", what: "Recover drafts and compare saved versions" },
      { id: "ui.settings", icon: "settings", title: "Settings", what: "Change the theme, text size or shortcuts" },
    ];
    // Keep the full tour for a standalone welcome page. On Home, skip the
    // actions already visible alongside the guide and the specialist tools.
    const home = new Set(["ui.palette", "ui.search", "ui.bases", "ui.workspace.switch", "ui.recovery", "ui.settings"]);
    return items.filter(t => known.has(t.id) && (!recentLayout || home.has(t.id)) &&
      !(phone.on && t.id === "ui.workspace.switch"));
  });
  const run = (id: string) => void allCommands().find((c) => c.id === id)?.run();

  let offered = $state<Available[] | null>(null);
  let failed = $state("");
  let busy = $state<string | null>(null);
  let loading = $state(false);
  async function load() {
    if (loading) return;
    loading = true;
    failed = "";
    try {
      const available = await api.availablePlugins();
      offered = available.filter(p => p.installed === undefined && p.runs_here)
        .sort((x, y) => x.tier === y.tier ? x.title.localeCompare(y.title) : x.tier === "stable" ? -1 : 1);
    } catch (e) { failed = errText(e); }
    finally { loading = false; }
  }
  let expanded = $state(false);
  let moreRecent = $state(false);
  const sectionId = $props.id();
  let list = $state<HTMLUListElement>();
  let moreButton = $state<HTMLButtonElement>();
  const recent = $derived([...new Set(recentFiles())].filter(path =>
    path !== doc && path !== (settings.config?.home ?? "Home.page") && !path.startsWith(".")
  ).slice(0, recentLayout ? 10 : 3));
  const visibleRecent = $derived(moreRecent ? recent : recent.slice(0, 3));
  async function toggleRecent(e: MouseEvent) {
    moreRecent = !moreRecent;
    if (e.detail !== 0 || !moreRecent) return;
    // Expanded rows appear *before* the button in the tab order.
    await tick();
    list?.querySelector<HTMLButtonElement>("li:nth-child(4) .quick")?.focus();
  }
  function foldRecent(e: KeyboardEvent) {
    if (e.key !== "Escape" || !moreRecent || !moreButton || e.defaultPrevented || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    moreRecent = false;
    void tick().then(() => moreButton?.focus());
  }
  function displayName(path: string) {
    return path.startsWith(folders[0]) ? journalTitle(path) : shownName(path);
  }
  function location(path: string) {
    const folder = dirOf(path);
    const sameName = recent.some(other => other !== path && displayName(path) === displayName(other));
    if (sameName && recent.some(other => other !== path && dirOf(other) === folder && displayName(path) === displayName(other))) return path;
    return sameName ? folder || "Vault root" : folder && basename(folder);
  }
  function position(path: string) {
    const page = /\.pdf$/i.test(path) && pdfPosition(path)?.page;
    const line = !page && lastLine(path);
    return page ? `Page ${page}` : line ? `Line ${line}` : "";
  }
  let opening = $state("");
  let request = 0;
  async function resume(path: string, button: HTMLButtonElement) {
    if (opening === path) return;
    const current = ++request;
    opening = path;
    const found = await exists(path);
    // The user may already have chosen another file or left Home.
    if (request !== current) return;
    opening = "";
    if (!onScreen(button)) return;
    if (!found) {
      toast("Could not open recent file", `Check your connection or look for ${shownName(path)} in another folder.`, "error", 8000,
        { label: "Find file", run: () => openPalette("files", shownName(path)) });
      return;
    }
    // Let the viewer restore the exact caret and scroll position, including PDF zoom.
    openPath(path);
  }

  async function install(p: Available) {
    busy = p.id;
    try {
      if (await installFrom(p.url, { id: p.id, title: p.title, permissions: p.permissions, has_helper: p.has_helper })) await load();
    } catch (e) { toast("Could not install extension", errText(e), "error"); }
    finally { busy = null; }
  }

  /** The home page without this block: its `- [welcome]` row, or `welcome` in a row of several. */
  async function removeFromHome() {
    if (!doc) return;
    try {
      const f = await api.file(doc);
      // Only remove the block itself. Text, titles and comments may also say "welcome".
      const page = parseDocument(f.text);
      if (page.errors.length) throw page.errors[0];
      const rows = page.get("rows");
      const row = isSeq(rows) ? rows.items.find(r => isSeq(r) && r.items.some(b => isScalar(b) && b.value === "welcome")) : undefined;
      if (!isSeq(rows) || !isSeq(row)) {
        toast("Guide still on this page", `Use Edit page to remove this block from ${doc}.`, "info");
        return;
      }
      if (row.items.length === 1) rows.items.splice(rows.items.indexOf(row), 1);
      else row.items.splice(row.items.findIndex(b => isScalar(b) && b.value === "welcome"), 1);
      const text = page.toString({ lineWidth: 0, flowCollectionPadding: false });
      await api.putFile(doc, text, f.mtime);
    } catch (e) { toast("Not removed", errText(e), "error"); }
  }
</script>

{#snippet recentFile(path: string)}
  {@const folder = location(path)}
  {@const place = position(path)}
  <button class="quick" title={path} aria-busy={opening === path} onclick={e => void resume(path, e.currentTarget)} onkeydown={foldRecent}>
    <Icon name={fileIcon(path)} size={16}/><span>{displayName(path)}
      {#if folder}<small>{folder}</small>{/if}
      {#if !recentLayout && place}<small>{place}</small>{/if}
    </span>
    {#if recentLayout && place}<small class="place">{place}</small>{/if}
  </button>
{/snippet}

{#snippet tools()}
  <button class="guide" title="Inbox" aria-label="Inbox" onclick={openCaptures}><Icon name="inbox" size={15}/><span>Inbox</span></button>
  <button class="guide" title="Saved searches" aria-label="Saved searches" onclick={() => run("ui.search.saved")}><Icon name="bookmark" size={15}/><span>Saved searches</span></button>
{/snippet}

{#snippet startGuide()}
  <button class="guide" aria-expanded={expanded} aria-controls={expanded ? sectionId + "-guide" : undefined} onclick={() => expanded = !expanded}>
    Getting started <Icon name={expanded ? "chevron-down" : "chevron"} size={14}/>
  </button>
{/snippet}

<section class="welcome" class:recent-work={recentLayout}>
  {#if recentLayout}
    <div class="recent-head">
      <h2>Recent work</h2>
      <button class="guide" title="Open a file" aria-label="Open a file" onclick={() => run("ui.quickOpen")}>
        <Icon name="search" size={15}/><span>Open a file</span>
      </button>
    </div>
    {#if recent.length}
      <ul class="recent-files" id={sectionId + "-recent"} bind:this={list} {@attach verticalKeys(".quick")}>
        {#each visibleRecent as path (path)}<li>{@render recentFile(path)}</li>{/each}
      </ul>
      {#if recent.length > 3}
        <button class="guide recent-more" bind:this={moreButton} aria-controls={sectionId + "-recent"} aria-expanded={moreRecent} onclick={toggleRecent} onkeydown={foldRecent}>
          <Icon name="chevron" size={13}/>{moreRecent ? "Show fewer" : "More recent files"}
        </button>
      {/if}
    {:else}
      {#if phone.on}
        <button class="quick first" onclick={() => void askNewNote()}><Icon name="file-plus" size={16}/>New note</button>
      {:else}
        <p class="recent-empty">Start with <strong><Icon name="file-plus" size={15}/>New note</strong> in the sidebar. Files you open will appear here.</p>
      {/if}
    {/if}
    <div class="home-shortcuts">
      {#if phone.on && recent.length}<button class="guide" onclick={() => void askNewNote()}><Icon name="file-plus" size={15}/>New note</button>{/if}
      {@render tools()}
      {@render startGuide()}
    </div>
  {:else}
    <div class="strip">
      <div class="resume">
        {#if recent.length}
          <span class="caption">Continue</span>
          {#each recent as path (path)}{@render recentFile(path)}{/each}
        {:else}
          {#if phone.on}<button class="quick first" onclick={() => void askNewNote()}><Icon name="plus" size={15}/><span>New note</span></button>{/if}
          {#each tour.filter(t => ["ui.quickOpen", "ui.capture"].includes(t.id)) as t}
            <button class="quick" title={t.what} onclick={() => run(t.id)}><Icon name={t.icon} size={15}/><span>{t.title}</span></button>
          {/each}
        {/if}
      </div>
      {@render tools()}
      <h2>{@render startGuide()}</h2>
    </div>
  {/if}
  {#if expanded}
  <div class="tour" id={sectionId + "-guide"}>
    {#each tour as t (t.id)}
      <button class="stop" onclick={() => run(t.id)} data-command={t.id}>
        <Icon name={t.icon} size={18} />
        <span class="name">{t.title}</span>
        {#if keysOf(t.id)}<kbd class="keys-only">{keysOf(t.id)}</kbd>{/if}
        <span class="what">{t.what}</span>
      </button>
    {/each}
  </div>

  {#if !recentLayout}
  <details class="catalogue" ontoggle={e => { if (e.currentTarget.open && offered === null) void load(); }}>
  <summary>Optional extensions</summary>
  {#if failed}
    <p class="faint" role="status">Optional extensions are unavailable ({failed}). <button class="link" onclick={load}>Try again</button></p>
  {:else if offered === null}
    <p class="faint">Checking optional extensions…</p>
  {:else if offered.length === 0}
    <p class="faint">Everything you need is ready. Manage optional extensions anytime in Settings → Extensions.</p>
  {:else}
    <ul class="plugins">
      {#each offered as p (p.id)}
        <li>
          <span class="title" title={p.title}>{p.title}</span>
          {#if p.tier !== "stable"}<span class="tier">{p.tier}</span>{/if}
          <button class="install" disabled={busy !== null} onclick={() => install(p)}>{busy === p.id ? "Installing…" : "Install"}</button>
        </li>
      {/each}
    </ul>
  {/if}
  </details>
  {#if doc}<footer><button class="link" onclick={removeFromHome}>Remove this guide from {doc}</button></footer>{/if}
  {/if}
  {/if}
</section>

<style>
  .welcome { container-type: inline-size; display: flex; flex-direction: column; gap: 12px; }
  .strip, .resume, .quick, .guide { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .strip { padding: 6px 0; justify-content: space-between; border-block: 1px solid var(--border); }
  .resume { flex: 1; }
  h2 { flex: none; margin: 0; line-height: 1.4; font-weight: 500; font-size: 1em; }
  .caption, .guide { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale,1)); }
  .quick, .guide { padding: 7px 8px; border-radius: var(--radius); overflow-wrap: anywhere; }
  .quick[aria-busy="true"] { cursor: progress; background: var(--accent-soft); }
  .quick { color: var(--text); font-size: calc(13px * var(--ui-scale,1)); }
  .quick.first { background:var(--accent-soft); color:var(--accent-strong); font-weight:550; }
  .quick span, .quick small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .quick span { text-align: left; }
  .quick small { display: block; font-size: .86em; color: var(--text-muted); margin-top: 2px; }
  .quick :global(svg) { color: var(--accent-strong); }
  .guide:hover, .quick:hover { background: var(--bg-hover); color: var(--heading); }
  .recent-work { gap: calc(10px * var(--ui-scale, 1)); }
  .recent-head, .home-shortcuts { display: flex; align-items: center; gap: calc(4px * var(--ui-scale, 1)); flex-wrap: wrap; }
  .recent-head { justify-content: space-between; }
  .recent-head h2 { font: var(--journal-section); color: var(--heading); }
  .recent-files { list-style: none; padding: 0; margin: 0; }
  .recent-files li { border-top: 1px solid var(--border); }
  .recent-files li:last-child { border-bottom: 1px solid var(--border); }
  .recent-files .quick { width: 100%; min-height: calc(45px * var(--ui-scale, 1)); padding: 7px 8px; }
  .recent-files .quick span { white-space: normal; overflow-wrap: anywhere; font-weight: 500; }
  .recent-files .quick small { white-space: normal; overflow-wrap: anywhere; font-weight: 400; }
  .recent-files .quick .place { flex: none; max-width: 35%; margin: 0 0 0 auto; font-variant-numeric: tabular-nums; }
  .recent-more { align-self: flex-start; margin-block: -6px; color: var(--accent-strong); }
  .recent-more[aria-expanded="true"] :global(svg) { transform: rotate(90deg); }
  .recent-files .quick :global(svg) { flex: none; }
  .recent-empty { color: var(--text-muted); margin: 3px 0; font-size: calc(13px * var(--ui-scale, 1)); line-height: 1.6; }
  .recent-empty strong { display: inline-flex; align-items: center; gap: 3px; vertical-align: middle; color: var(--heading); font-weight: 600; }
  .home-shortcuts .guide { min-height: var(--control-h); }
  .home-shortcuts .guide:last-child { margin-inline-start: auto; }
  @container (max-width: 850px) {
    .strip .guide span { display: none; }
  }
  @container (max-width: 670px) {
    .quick:nth-of-type(n+3), .caption { display: none; }
    .resume { gap: 0; }
    .quick, .guide { min-height: 38px; padding: 5px 4px; gap: 4px; }
  }
  @container (max-width: 480px) { .quick:nth-of-type(n+2) { display: none; } .strip { gap: 4px; } }
  @container (max-width: 365px) { .strip { flex-wrap: wrap; } .resume { flex: 1 1 100%; } .strip .guide span { display: inline; } }
  @container (max-width: 315px) { .strip .guide span { display: none; } }
  .catalogue summary { padding-block: 8px; font-size: .9em; font-weight: 500; color: var(--text-muted); cursor: pointer; }
  .catalogue summary:hover { color: var(--text); }
  .tour { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: 2px 12px; border-top: 1px solid var(--border); padding-top: 6px; }
  .stop { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, auto); grid-template-areas: "icon name key" ". what what"; align-items: center; gap: 2px 10px;
    text-align: left; padding: 9px 8px; border-radius: var(--radius); color: var(--text); overflow-wrap: anywhere; }
  .stop:hover, .stop:focus-visible { background: var(--bg-hover); }
  .stop :global(svg) { grid-area: icon; color: var(--accent); }
  .name { grid-area: name; font-weight: 600; }
  kbd { grid-area: key; justify-self: end; height: auto; }
  @container (max-width: 250px) { .stop { grid-template-columns: auto minmax(0, 1fr); grid-template-areas: "icon name" ". what" ". key"; } kbd { justify-self: start; } }
  @media (any-pointer: coarse) { .guide, .home-shortcuts .guide, .quick { min-height: 44px; } }
  .what { grid-area: what; color: var(--text-muted); font-size: .9em; line-height: 1.35; }
  .plugins { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr)); gap: 6px; }
  .plugins li { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border: 1px solid var(--border); border-radius: var(--radius, 8px); }
  .plugins .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tier { font-size: .75em; color: var(--text-faint); border: 1px solid var(--border); border-radius: 8px; padding: 0 6px; }
  .install { padding: 2px 10px; border-radius: 6px; background: var(--accent); color: var(--accent-fg); border: none; cursor: pointer; }
  .install:disabled { opacity: .6; cursor: default; }
  .faint { margin: 0; color: var(--text-muted); overflow-wrap: anywhere; }
  footer { display: flex; justify-content: flex-end; }
  .link { background: none; border: none; color: var(--text-faint); cursor: pointer; font-size: .85em; text-decoration: underline; }
  .link:hover { color: var(--text); }
</style>
