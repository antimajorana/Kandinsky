<script lang="ts">
  // One Settings page: what the area is for, the features you can try (with their shortcut), its
  // options, its custom panels, and the next rung up (docs/guides/SETTINGS.md). Drawn by the Settings pane
  // and, alone, as a `settings` block in a .page or a ```view (so options can live where you work).
  import Icon from "../Icon.svelte";
  import InputDialog from "../InputDialog.svelte";
  import ToolDrafts from "../ToolDrafts.svelte";
  import SettingField from "./SettingField.svelte";
  import OverviewPanel from "./OverviewPanel.svelte";
  import BuildInfo from "./BuildInfo.svelte";
  import PreviewPanel from "./PreviewPanel.svelte";
  import DeviceLookPanel from "./DeviceLookPanel.svelte";
  import SnippetsPanel from "./SnippetsPanel.svelte";
  import SidebarShortcuts from "./SidebarShortcuts.svelte";
  import LibrariesPanel from "./LibrariesPanel.svelte";
  import TemplatesPanel from "./TemplatesPanel.svelte";
  import KeysPanel from "./KeysPanel.svelte";
  import { renderInlineMarkdown } from "../../lib/markdown";
  import PluginsPanel from "./PluginsPanel.svelte";
  import ScriptsPanel from "./ScriptsPanel.svelte";
  import OpenWithPanel from "./OpenWithPanel.svelte";
  import CaptureKeyPanel from "./CaptureKeyPanel.svelte";
  import ServerPanel from "./ServerPanel.svelte";
  import AgentsPanel from "./AgentsPanel.svelte";
  import VaultsSyncPanel from "./VaultsSyncPanel.svelte";
  import SyncConflictsPanel from "./SyncConflictsPanel.svelte";
  import WebDataPanel from "./WebDataPanel.svelte";
  import SigninsPanel from "./SigninsPanel.svelte";
  import { allCommands, keysOf } from "../../lib/keymap.svelte";
  import { chordLabel } from "../../lib/keys";
  import { pageDef, isDevSettingField, isDevSettingPanel, isDevSettingFeature, type Placed, type NextRung } from "../../lib/settings-pages";
  import { settings, change } from "../../lib/settings.svelte";
  import { openPath } from "../../lib/dock";
  import { newSnippet, newPlugin, newBlock, editHome, copyViewExample } from "../../lib/settings-actions";
  import ShelfArt from "../research/ShelfArt.svelte";
  import { api } from "../../lib/api";
  import { onMount } from "svelte";
  import type { ObsidianThemeInfo } from "../../lib/types";
  import type { Schema } from "../../lib/settings-schema";

  let { page, fields, pages = [], go = () => {}, embedded = false }: {
    page: Placed; fields: Map<string, Schema>; pages?: Placed[]; go?: (id: string) => void; embedded?: boolean;
  } = $props();

  const def = $derived(pageDef(page.page));
  const devMode = $derived(Boolean(settings.config?.developer_mode));
  const features = $derived(
    (def?.features ?? [])
      .filter((id) => devMode || !isDevSettingFeature(id))
      .flatMap((id) => { const a = allCommands().find((x) => x.id === id); return a ? [a] : []; }),
  );
  let naming = $state<null | "snippet" | "plugin" | "block">(null);
  let obsidianThemes = $state<ObsidianThemeInfo[]>([]);
  onMount(() => { void api.obsidianThemes().then((t) => { obsidianThemes = t; }, () => {}); });
  const PRIMARY_PANELS = new Set(["preview", "device", "snippets", "templates", "keys", "plugins", "openwith", "capturekey", "overview", "libraries", "syncconflicts", "webdata"]);
  const showSnippets = $derived(devMode);
  const mainPanels = $derived(
    (def?.panels ?? []).filter(
      (p) => PRIMARY_PANELS.has(p) && (devMode || !isDevSettingPanel(p)) && (p !== "snippets" || showSnippets),
    ),
  );
  const advPanels = $derived((def?.panels ?? []).filter((p) => !PRIMARY_PANELS.has(p) && (devMode || !isDevSettingPanel(p))));
  const shownNext = $derived((def?.next ?? []).filter((n) => n.run !== "settings.newSnippet" || showSnippets));
  const shownFields = $derived(page.fields.filter((f) => devMode || !isDevSettingField(f)));
  const shownAdvFields = $derived(page.advancedFields.filter((f) => devMode || !isDevSettingField(f)));

  function next(n: NextRung) {
    if (n.run === "settings.newSnippet") naming = "snippet";
    else if (n.run === "settings.pluginHelp") naming = "plugin";
    else if (n.run === "settings.newBlock") naming = "block";
    else if (n.run === "settings.editHome") void editHome();
    else if (n.run === "settings.viewHelp") void copyViewExample();
    else void allCommands().find((a) => a.id === n.run)?.run();
  }
</script>

<article class="page" class:embedded data-page={page.page}>
  <header>
    {#if page.page === "appearance" && !embedded}
      <div class="landscape" aria-hidden="true"><ShelfArt/></div>
    {/if}
    <h2>{page.title}</h2>
    {#if page.blurb}<p class="blurb">{@html renderInlineMarkdown(page.blurb)}</p>{/if}
  </header>

  {#if page.page === "appearance" && obsidianThemes.length > 0}
    <section class="panel shell-panel" aria-label="Workspace display">
        <label class="obs-theme-row">
          <span>Obsidian community theme</span>
          <select
            value={settings.config?.ui.obsidian_theme ?? ""}
            onchange={(e) => {
              const v = e.currentTarget.value;
              change("Obsidian theme", (c) => { c.ui.obsidian_theme = v; });
            }}
          >
            <option value="">Default (workspace palette)</option>
            {#each obsidianThemes as t (t.id)}
              <option value={t.id} disabled={!t.valid}>{t.name}{t.valid ? "" : ` — ${t.error ?? "invalid"}`}</option>
            {/each}
          </select>
        </label>
    </section>
  {/if}

  {#if features.length}
    {#key page.page}
      <details class="quick-actions">
        <summary><Icon name="chevron" size={14}/> Quick actions <span class="number">{features.length}</span></summary>
        <div class="features">
          {#each features as a (a.id)}
            {@const k = keysOf(a.id)}
            <button type="button" class="feature" onclick={() => void a.run()} title={a.title}>
              <span class="t">{a.title}</span>
              {#if k}<span class="k keys-only">{#each chordLabel(k) as c}<kbd>{c}</kbd>{/each}</span>{/if}
            </button>
          {/each}
        </div>
      </details>
    {/key}
  {/if}

  {#each mainPanels as panel (panel)}
    {#if panel === "overview"}<OverviewPanel {pages} {go} />
    {:else if panel === "preview"}<PreviewPanel />
    {:else if panel === "device"}<DeviceLookPanel />
    {:else if panel === "snippets"}<SnippetsPanel onnew={() => (naming = "snippet")} />
    {:else if panel === "templates"}<TemplatesPanel />
    {:else if panel === "keys"}<KeysPanel />
    {:else if panel === "plugins"}<PluginsPanel onnew={() => (naming = "plugin")} onblock={() => (naming = "block")} />
    {:else if panel === "openwith"}<OpenWithPanel />
    {:else if panel === "capturekey"}<CaptureKeyPanel />
    {:else if panel === "libraries"}<LibrariesPanel />
    {:else if panel === "syncconflicts"}<SyncConflictsPanel />
    {:else if panel === "webdata"}<WebDataPanel />
    {/if}
  {/each}

  {#if shownFields.length}
    <section class="fields" aria-label="{page.title} options">
      {#if mainPanels.length || features.length}<h3>Options</h3>{/if}
      {#each shownFields as path (path)}
        {@const s = fields.get(path)}
        {#if s}<SettingField {path} schema={s} />{/if}
      {/each}
    </section>
  {/if}

  {#if shownAdvFields.length || advPanels.length}
    <details class="adv-box" data-testid="settings-advanced">
      <summary>{devMode ? "Advanced & Server settings" : "Additional workspace options"}</summary>
      <div class="adv-inner">
        {#each advPanels as panel (panel)}
          {#if panel === "apps"}
            <SidebarShortcuts />
          {:else if panel === "scripts"}<ScriptsPanel />
          {:else if panel === "server"}<ServerPanel />
          {:else if panel === "agents"}<AgentsPanel />
          {:else if panel === "vaults" || panel === "vaultssync"}<VaultsSyncPanel />
          {:else if panel === "signins"}<SigninsPanel />
          {:else if panel === "file"}
            <section class="panel"><h3>Configuration file</h3>
              <p class="what">Every setting writes <code>{settings.path}</code>.</p>
              <button class="btn" onclick={() => openPath(settings.path)}><Icon name="edit" size={13} /> Open settings file</button></section>
          {:else if panel === "drafts"}
            <section class="panel"><h3>Suggested tools</h3>
              <p class="what">Nothing is created until you press Keep.</p>
              <ToolDrafts /></section>
          {/if}
        {/each}
        {#if shownAdvFields.length}
          <section class="fields" aria-label="Advanced options">
            {#each shownAdvFields as path (path)}
              {@const s = fields.get(path)}
              {#if s}<SettingField {path} schema={s} />{/if}
            {/each}
          </section>
        {/if}
      </div>
    </details>
  {/if}

  {#if shownNext.length && !embedded}
    <section class="next" aria-label="Go further">
      <h3>Go further</h3>
      {#each shownNext as n (n.label)}
        <button class="rung" onclick={() => next(n)}><b>{n.label} →</b><span>{n.why}</span></button>
      {/each}
    </section>
  {/if}
  {#if page.page === "appearance"}<BuildInfo />{/if}
</article>

{#if naming === "snippet"}<InputDialog title="New CSS snippet" hint="A name, e.g. wide-notes" onsubmit={(n) => { naming = null; void newSnippet(n); }} oncancel={() => (naming = null)} />{/if}
{#if naming === "block"}<InputDialog title="New block" hint="A name, e.g. Reading streak — a plugin folder with one block, ready to edit" onsubmit={(n) => { naming = null; void newBlock(n); }} oncancel={() => (naming = null)} />{/if}
{#if naming === "plugin"}<InputDialog title="New plugin" hint="A name, e.g. Reading list" onsubmit={(n) => { naming = null; void newPlugin(n); }} oncancel={() => (naming = null)} />{/if}

<style>
  .page { display: flex; flex-direction: column; gap: 18px; min-width: 0; container-type: inline-size; }
  header { overflow-wrap: anywhere; }
  header h2 { margin: 0; font: var(--journal-title); color: var(--journal-ink); letter-spacing: -.03em; }
  .embedded header h2 { font: var(--journal-section); }
  .landscape { float: right; width: min(30%, 172px); margin-inline-start: 18px; overflow: hidden; border-radius: var(--radius-lg); }
  @container (max-width: 490px) { .landscape { display: none; } }
  .blurb { margin: 4px 0 0; color: var(--text-muted); }
  .what { margin: 0 0 8px; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); line-height: 1.45; }
  /* A section heading in any panel on the page: one look (a panel keeps only its margin). */
  .page :global(h3) { font: 500 calc(19px * var(--ui-scale, 1))/1.25 var(--journal-serif); letter-spacing: -.018em; color: var(--journal-ink); }
  h3 { margin: 6px 0; }
  .quick-actions { border-block: 1px solid var(--border); }
  .quick-actions summary { display: flex; gap: 8px; align-items: center; min-height: 40px; font-size: .94em; font-weight: 550; color: var(--text-muted); cursor: pointer; list-style: none; }
  .quick-actions summary::-webkit-details-marker { display: none; }
  .quick-actions summary:hover { color: var(--accent-strong); }
  .quick-actions[open] summary :global(svg) { transform: rotate(90deg); }
  .number { color: var(--text-faint); font-weight: 400; font-variant-numeric: tabular-nums; }
  .features { padding-bottom: 8px; }
  .feature { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; padding: 8px 10px; text-align: left; font-size: .94em; border-radius: var(--radius-sm); }
  .feature:hover { background: var(--bg-hover); color: var(--accent-strong); }
  .feature .t { min-width: 0; overflow-wrap: anywhere; }
  .feature .k { flex: none; }
  kbd { font-family: var(--font-mono); font-size: calc(10.5px * var(--ui-scale, 1)); padding: 0 4px; border-radius: 4px; border: 1px solid var(--border-strong); background: var(--bg-elev); color: var(--text-muted); margin-left: 2px; }
  .fields, :global(:where(.settings-panel)), .panel { padding: 4px 0 8px; min-width: 0; }
  .fields h3 + :global(.row) { border-top: 0; }
  .next { display: flex; flex-direction: column; gap: 6px; }
  .rung { display: flex; flex-direction: column; gap: 3px; padding: 10px 0; text-align: left; border-block-start: 1px solid var(--border); }
  .rung:hover { border-color: var(--accent); background: var(--accent-soft); }
  .rung b { color: var(--accent); }
  .rung span { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
  .shell-panel { display: flex; flex-direction: column; gap: 10px; padding: 12px 18px 14px; }
  .obs-theme-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text); }
  .obs-theme-row select { padding: 4px 8px; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); font: inherit; }
  .adv-box { border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--card-bg); padding: 10px 16px; }
  .adv-box summary { cursor: pointer; font-size: calc(12.5px * var(--ui-scale, 1)); font-weight: 600; color: var(--text-muted); padding: 4px 0; }
  .adv-inner { display: flex; flex-direction: column; gap: 12px; margin-top: 10px; }
</style>
