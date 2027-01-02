<script lang="ts">
  // Show possible matches without modifying the source application's settings.
  import Icon from "../Icon.svelte";
  import PlatformChips from "./PlatformChips.svelte";
  import PluginStore from "./PluginStore.svelte";
  import { api } from "../../lib/api";
  import type { Available } from "../../lib/gen/Available";
  import { OBSIDIAN_BRIDGE } from "../../lib/obsidian-plugin-map";
  import { runPluginCommand } from "../../lib/plugin-commands";
  import { pluginLog } from "../../lib/plugin-log.svelte";
  import { openPluginSettings, openPluginSettingsText } from "../../lib/plugin-settings.svelte";
  import { open } from "../../lib/dock";
  import { BUILTINS } from "../../lib/builtin-plugins";
  import { openSettingsAt } from "../../lib/settings-nav.svelte";
  import { plugins, pluginOn, pluginBlocked, pluginSpec, loadPlugins, pluginUiPaused } from "../../lib/plugins.svelte";
  import { reloadPluginMode } from "../../lib/ui-reload";
  import { changedSettings, confirmPluginPermissions, hasSensitivePermissions, installFrom, installPlugin, isOff, mayOf, partsOf, removePlugin, switchPlugin, updatePlugin } from "../../lib/plugin-manage";
  import { settings } from "../../lib/settings.svelte";
  import { toast } from "../../lib/state.svelte";
  import { errText } from "../../lib/text";
  import { onMount } from "svelte";

  import type { TrustedBinary } from "../../lib/types";
  type ObsidianItem = { id: string; name: string; version?: string; description?: string; author?: string; enabled: boolean };
  type TabFilter = "installed" | "obsidian" | "catalog";

  let { onnew, onblock }: { onnew: () => void; onblock: () => void } = $props();
  const PROPS = 4;

  let query = $state("");
  let tab = $state<TabFilter>("installed");
  let catalog = $state<Available[]>([]);
  let obsidianList = $state<ObsidianItem[]>([]);
  let trustedBins = $state<TrustedBinary[]>([]);
  let busyIds = $state<Record<string, boolean>>({});
  let batchBusy = $state(false);
  const devMode = $derived(Boolean(settings.config?.developer_mode));

  async function refreshCatalog(): Promise<void> {
    const [avail, obs, bins] = await Promise.all([
      api.availablePlugins().catch(() => [] as Available[]),
      api.obsidianPlugins().catch(() => [] as ObsidianItem[]),
      api.securityBinaries().catch(() => ({ pending: [], trusted: [] as TrustedBinary[] })),
    ]);
    catalog = avail;
    obsidianList = obs;
    trustedBins = bins.trusted;
  }

  async function revokeTrustedBinary(command: string, sha256: string): Promise<void> {
    trustedBins = await api.revokeBinary(command, sha256).catch(() => trustedBins);
  }

  onMount(() => {
    if (!plugins.loaded) void loadPlugins();
    void refreshCatalog();
  });

  let prevDevMode: boolean | null = null;
  $effect(() => {
    const dm = devMode;
    if (prevDevMode !== null && prevDevMode !== dm) {
      void refreshCatalog();
    }
    prevDevMode = dm;
  });

  const q = $derived(query.trim().toLowerCase());
  const matches = (...parts: (string | undefined | null)[]) =>
    !q || parts.some((s) => s && s.toLowerCase().includes(q));

  const installedById = $derived(new Map(plugins.list.map((p) => [p.id, p])));
  const catalogById = $derived(new Map(catalog.map((a) => [a.id, a])));

  const adapterCandidates = $derived(obsidianList.filter((o) => OBSIDIAN_BRIDGE[o.id]?.kind !== "related"));
  const relatedObsidian = $derived(obsidianList.filter((o) => OBSIDIAN_BRIDGE[o.id]?.kind === "related"));
  const shownRelated = $derived(relatedObsidian.filter(o => matches(o.name,o.id,OBSIDIAN_BRIDGE[o.id]?.summary)));

  let issuesOnly = $state(false);
  let checking = $state(false);
  let helpers = $state<Record<string, "running" | "stopped" | "crashed" | "unknown">>({});
  const attention = (p: typeof plugins.list[number]) => !!(p.error || plugins.errors[p.id] ||
    (!isOff(p.id) && (pluginBlocked(p) || helpers[p.id] === "crashed" || helpers[p.id] === "unknown")) || pluginLog[p.id]?.length);
  const issueCount = $derived(plugins.list.filter(attention).length);
  const shownBuiltins = $derived(issuesOnly ? [] : BUILTINS.filter((b) => matches(b.title, b.id, b.description, b.parts)));
  const shownInstalled = $derived(plugins.list.filter((p) => (!issuesOnly || attention(p)) && matches(p.title, p.id, p.description)));

  async function checkHelpers() {
    checking = true;
    try {
      const entries = await Promise.all(plugins.list.filter(p => p.has_helper && pluginOn(p) && !isOff(p.id)).map(async p => {
        const state = await api.pluginHelperState(p.id).then(result => result.state, () => "unknown" as const);
        return [p.id, state] as const;
      }));
      helpers = Object.fromEntries(entries);
    } finally { checking = false; }
  }
  const shownObsidian = $derived(adapterCandidates.filter((o) => {
    const br = OBSIDIAN_BRIDGE[o.id];
    return matches(o.name, o.id, o.description, br?.summary, br?.kind === "plugin" ? br.targetId : "");
  }));

  const sortedCatalog = $derived([...catalog]
    .filter((a) => a.runs_here && matches(a.title, a.id, a.description, a.tier))
    .sort((a, b) => {
      const rank = (x: Available) => x.tier === "obsidian" ? 0 : x.tier === "stable" ? 1 : 2;
      return rank(a) - rank(b) || a.title.localeCompare(b.title);
    }));

  const missingRecommendedTargets = $derived((() => {
    const ids = new Set<string>();
    for (const o of adapterCandidates) {
      if (!o.enabled) continue;
      const br = OBSIDIAN_BRIDGE[o.id];
      if (br?.kind === "plugin" && br.recommended !== false) {
        const inst = installedById.get(br.targetId);
        if (!inst || isOff(br.targetId)) {
          if (inst ? !inst.error : catalogById.get(br.targetId)?.runs_here) ids.add(br.targetId);
        }
      }
    }
    return [...ids];
  })());

  async function enableByTargetId(targetId: string): Promise<void> {
    if (busyIds[targetId]) return;
    const existing = installedById.get(targetId);
    if (existing) {
      await switchPlugin(targetId, isOff(targetId));
      return;
    }
    const offer = catalogById.get(targetId);
    if (!offer) {
      toast("Plugin not in bundle", `Could not find ${targetId} in bundled plugins.`, "error");
      return;
    }
    busyIds = { ...busyIds, [targetId]: true };
    try {
      await installFrom(offer.url, {
        id: offer.id,
        title: offer.title,
        permissions: offer.permissions,
        has_helper: offer.has_helper,
      });
      await refreshCatalog();
    } finally {
      const next = { ...busyIds };
      delete next[targetId];
      busyIds = next;
    }
  }

  async function enableAllRecommended(): Promise<void> {
    if (batchBusy || !missingRecommendedTargets.length) return;
    batchBusy = true;
    let count = 0;
    try {
      for (const id of missingRecommendedTargets) {
        const existing = installedById.get(id);
        if (existing) {
          if (isOff(id)) {
            await switchPlugin(id, true);
            if (!isOff(id)) count++;
          }
          continue;
        }
        const offer = catalogById.get(id);
        if (!offer) continue;
        if (hasSensitivePermissions(offer.permissions, offer.has_helper)) {
          const ok = await confirmPluginPermissions(offer.title, offer.permissions, offer.has_helper, "Install");
          if (!ok) continue;
        }
        await api.installPlugin(offer.url, offer.id);
        count++;
      }
      await loadPlugins();
      await refreshCatalog();
      if (count) toast(`Enabled ${count} plugin${count === 1 ? "" : "s"}`, "Check your notes against the supported features listed here.", "success", 8000);
    } catch (e) {
      toast("Could not enable all plugins", errText(e), "error", 9000);
    } finally {
      batchBusy = false;
    }
  }

  async function handleRemove(id: string): Promise<void> {
    const p = installedById.get(id);
    if (!p) return;
    removePlugin(p);
  }
</script>

<section class="settings-panel plugins">
  <div class="hub-bar">
    <div class="search-box">
      <Icon name="search" size={14} />
      <input type="search" bind:value={query} placeholder="Find a plugin…" aria-label="Filter plugins" />
      {#if query}<button class="clear-btn" onclick={() => (query = "")} aria-label="Clear filter"><Icon name="close" size={12} /></button>{/if}
    </div>
    <div class="tabs" role="group" aria-label="Plugin lists">
      <button class="pill" class:active={tab === "installed"} aria-pressed={tab === "installed"} onclick={() => (tab = "installed")}>
        Installed <span class="cnt">{shownBuiltins.length + shownInstalled.length}</span>
      </button>
      {#if adapterCandidates.length || relatedObsidian.length}
        <button class="pill" class:active={tab === "obsidian"} aria-pressed={tab === "obsidian"} onclick={() => (tab = "obsidian")}>
          Your Obsidian Plugins <span class="cnt">{shownObsidian.length + shownRelated.length}</span>
        </button>
      {/if}
      <button class="pill" class:active={tab === "catalog"} aria-pressed={tab === "catalog"} onclick={() => (tab = "catalog")} data-testid="browse-extensions-tab">
        Browse Plugins <span class="cnt">{sortedCatalog.length}</span>
      </button>
    </div>
  </div>

  {#if tab === "installed"}
    <div class="group-head">
      <h3>Installed &amp; Core Plugins</h3>
      <button class="btn small" type="button" aria-haspopup="dialog" onclick={() => void reloadPluginMode(!pluginUiPaused)}>
        {pluginUiPaused ? "Resume UI plugins…" : "Pause UI plugins…"}
      </button>
      <button class="btn small" disabled={checking || !plugins.loaded} onclick={checkHelpers}>{checking ? "Checking…" : "Check health"}</button>
      {#if devMode}
        <span class="group-acts">
          <button class="btn small" onclick={installPlugin} title="Install from a folder, git repository, or archive"><Icon name="arrow-down" size={13} /> Install from path…</button>
          <button class="btn small" onclick={onnew}><Icon name="plus" size={13} /> New plugin</button>
          <button class="btn small" onclick={onblock} title="Create a note/page block from a template"><Icon name="plus" size={13} /> New block</button>
        </span>
      {/if}
    </div>
    {#if issueCount || issuesOnly || Object.keys(helpers).length}
      <div class="health" role="status">
        <button class="pill" class:active={issuesOnly} aria-pressed={issuesOnly} onclick={() => issuesOnly = !issuesOnly}>
          {issuesOnly ? "Show all" : "Needs attention (" + issueCount + ")"}
        </button>
        {#if !issueCount}No detected issues. {/if}Idle helpers start when needed.
      </div>
    {/if}
    <ul>
      {#each shownBuiltins as b (b.id)}
        <li class:off={isOff(b.id)}>
          <button class="switch" class:on={!isOff(b.id)} role="switch" aria-checked={!isOff(b.id)} aria-label="Plugin {b.title}" onclick={() => switchPlugin(b.id, isOff(b.id))}><span></span></button>
          <div class="main">
            {#if b.page}{@const at = b.page}<button class="name" aria-label="The page of {b.title}" title="Its settings" onclick={() => openSettingsAt(at)}><b>{b.title}</b></button>{:else}<b>{b.title}</b>{/if}
            <span class="badge core">{b.id === "manuscripts" ? "optional" : "core"}</span>
            <span class="d">{b.description}</span>
          </div>
          {#if b.button?.pane && !isOff(b.id)}
            {@const pane = b.button.pane()}
            {#if pane}<button class="btn small" aria-label="Open {b.title}" onclick={() => open(pane)}>Open</button>{/if}
          {/if}
        </li>
      {/each}
      {#each shownInstalled as p (p.id)}
        <li class:off={!pluginOn(p)}>
          <button class="switch" class:on={!isOff(p.id)} role="switch" aria-checked={!isOff(p.id)} aria-label="Plugin {p.title}" disabled={!!p.error} onclick={() => switchPlugin(p.id, isOff(p.id))}><span></span></button>
          <div class="main">
            <button class="name" aria-label="The page of {p.title}" title="Its settings, problems and actions" onclick={() => void openPluginSettings(p.id)}><b>{p.title}</b></button>
            {#if devMode}<code>{p.id}</code>{/if}
            {#if p.version}<code>v{p.version}</code>{/if}
            {#if helpers[p.id] && pluginOn(p) && !isOff(p.id)}
              <span class="d" class:err={helpers[p.id] === "crashed" || helpers[p.id] === "unknown"}>
                Helper · {helpers[p.id] === "stopped" ? "idle" : helpers[p.id] === "unknown" ? "status unavailable" : helpers[p.id]}
              </span>
            {/if}
            {#if p.description}<span class="d">{p.description}</span>{/if}
            {#if mayOf(p.permissions, p.has_helper)}<span class="d may" data-plugin-may={p.id}>May {mayOf(p.permissions, p.has_helper)}.</span>{/if}
            {#if p.error ?? plugins.errors[p.id]}<span class="err">{p.error ?? plugins.errors[p.id]}</span>
            {:else if !isOff(p.id) && pluginBlocked(p)}<span class="err">Not loaded — {pluginBlocked(p)}</span>{/if}
            {#if pluginLog[p.id]?.length}<button class="d problems" onclick={() => void openPluginSettings(p.id)}>{pluginLog[p.id].length} problem{pluginLog[p.id].length === 1 ? "" : "s"} since Kandinsky started</button>{/if}
            {#if devMode}<span class="d">{partsOf(p).join(" · ") || "active"}</span>{/if}
            <span class="d"><PlatformChips {p} /></span>
            {#if changedSettings(p).length}
              {@const changed = changedSettings(p)}
              <span class="props" title="Its settings changed from the defaults">{#each changed.slice(0, PROPS) as s (s.key)}<span><i>{s.label}</i> {s.value}</span>{/each}{#if changed.length > PROPS}<span class="more">{changed.length - PROPS} more</span>{/if}</span>
            {/if}
          </div>
          <span class="acts">
            {#if !pluginUiPaused && pluginOn(p) && p.view}<button class="icon-btn" title="Open" aria-label="Open {p.title}" onclick={() => open(pluginSpec(p))}><Icon name="panel-right" size={13} /></button>{/if}
            {#if p.fields.length}<button class="btn small" aria-label="Settings of {p.title}" onclick={() => void openPluginSettings(p.id)}>Settings…</button>{/if}
            {#if p.from}<button class="icon-btn" title="Update from {p.from}" aria-label="Update {p.title}" onclick={() => void updatePlugin(p).then(refreshCatalog)}><Icon name="refresh" size={13} /></button>{/if}
            {#if devMode && p.fields.length}<button class="icon-btn" title="Its settings file (.kandinsky/plugin-settings/{p.id}.toml)" aria-label="Edit {p.title} settings file" onclick={() => void openPluginSettingsText(p)}><Icon name="file-text" size={13} /></button>{/if}
            <button class="icon-btn" title="Remove from this vault (to .kandinsky/trash/)" aria-label="Remove {p.title}" onclick={() => void handleRemove(p.id)}><Icon name="close" size={13} /></button>
          </span>
        </li>
      {:else}
        {#if q && !shownBuiltins.length}<li class="muted">No installed plugins match your search.</li>{/if}
      {/each}
    </ul>
  {/if}

  {#if (adapterCandidates.length || relatedObsidian.length) && tab === "obsidian"}
    <div class="group-head spaced">
      <div>
        <h3>Your Obsidian Plugins <span class="n">{shownObsidian.length + shownRelated.length}</span></h3>
        <p class="desc">Choose adapters for your existing workflows.</p>
      </div>
      {#if missingRecommendedTargets.length}
        <button class="btn primary" disabled={batchBusy} onclick={() => void enableAllRecommended()}>
          <Icon name="check" size={13} />
          {batchBusy ? "Enabling…" : `Enable ${missingRecommendedTargets.length} Recommended`}
        </button>
      {/if}
    </div>
    <ul>
      {#each shownObsidian as o (o.id)}
        {@const bridge = OBSIDIAN_BRIDGE[o.id]}
        {@const targetId = bridge?.kind === "plugin" ? bridge.targetId : null}
        {@const inst = targetId ? installedById.get(targetId) : undefined}
        {@const active = !!(inst && pluginOn(inst) && !plugins.errors[inst.id] && !isOff(inst.id))}
        {@const available = targetId && catalogById.get(targetId)?.runs_here}
        <li class:off={!active}>
          {#if targetId}
            <button
              class="switch"
              class:on={active}
              role="switch"
              aria-checked={active}
              disabled={!!busyIds[targetId] || (inst ? !!inst.error : !available)}
              aria-label="Adapter for {o.name}"
              onclick={() => void enableByTargetId(targetId)}
            ><span></span></button>
          {:else}
            <span class="builtin-dot faint"><Icon name="plugin" size={14} /></span>
          {/if}
          <div class="main">
            <b>{o.name}</b>
            <code>{o.id}</code>
            {#if o.version}<code>v{o.version}</code>{/if}
            {#if !o.enabled}<span class="badge muted-badge">off in Obsidian</span>{/if}
            {#if bridge?.kind === "plugin"}
              {#if active && inst}
                <span class="badge ok">Active · {inst.title}</span>
              {:else if inst}
                <span class="badge muted-badge">{isOff(inst.id) ? "Off" : "Needs review"}</span>
                {#if pluginBlocked(inst) || plugins.errors[inst.id]}<span class="err">{pluginBlocked(inst) || plugins.errors[inst.id]}</span>{/if}
              {:else if available}
                <span class="badge obs">Available · {catalogById.get(bridge.targetId)?.title || bridge.targetId}</span>
              {:else}
                <span class="badge muted-badge">Adapter unavailable here</span>
              {/if}
              <span class="d">{bridge.summary}</span>
            {:else}
              <span class="badge muted-badge">No known adapter</span>
              {#if o.description}<span class="d">{o.description}</span>{/if}
            {/if}
          </div>
          <span class="acts">
            {#if targetId}
              {#if inst?.id === "quickadd" && active}
                <button class="btn small" onclick={() => void runPluginCommand(inst.id,"choices")}>Use QuickAdd</button>
              {:else if inst}
                <button class="btn small" onclick={() => void openPluginSettings(inst.id)}>Settings…</button>
              {:else if available}
                <button class="btn small accent-btn" disabled={!!busyIds[targetId]} onclick={() => void enableByTargetId(targetId)}>
                  {busyIds[targetId] ? "Installing…" : "Enable"}
                </button>
              {/if}
            {/if}
          </span>
        </li>
      {/each}
    </ul>
    {#if shownRelated.length}
      <div class="prune-bar" data-testid="obsidian-readonly-summary">
        <span>Related built-in features ({shownRelated.length}) — your <code>.obsidian/</code> folder is left untouched so Obsidian keeps working side-by-side.</span>
      </div>
      {#each shownRelated as plugin}
        {@const feature = OBSIDIAN_BRIDGE[plugin.id]}
        <p class="desc"><strong>{plugin.name}</strong> · {feature?.kind === "related" && feature.reason === "review" ? "Needs review · " : ""}{feature?.summary}</p>
      {/each}
    {/if}
  {/if}

  {#if tab === "catalog"}
    <div class="group-head spaced">
      <div>
        <h3>Plugin catalog <span class="n">{sortedCatalog.length}</span></h3>
        <p class="desc">Choose a plugin to add to this vault.</p>
      </div>
    </div>
    <ul>
      {#each sortedCatalog as a (a.id)}
        {@const inst = installedById.get(a.id)}
        {@const active = !!(inst && pluginOn(inst) && !plugins.errors[inst.id] && !isOff(inst.id))}
        <li class:off={!active && !!inst}>
          <button
            class="switch"
            class:on={active}
            role="switch"
            aria-checked={active}
            disabled={!!busyIds[a.id]}
            aria-label="{inst ? 'Toggle' : 'Install and enable'} {a.title}"
            onclick={() => void enableByTargetId(a.id)}
          ><span></span></button>
          <div class="main">
            {#if inst}
              <button class="name" onclick={() => void openPluginSettings(inst.id)}><b>{a.title}</b></button>
            {:else}
              <b>{a.title}</b>
            {/if}
            <code>{a.id}</code>
            {#if a.version}<code>v{a.version}</code>{/if}
            {#if a.tier === "obsidian"}
              <span class="badge obs">Obsidian adapter</span>
            {:else if a.tier === "stable"}
              <span class="badge core">official</span>
            {:else}
              <span class="badge muted-badge">{a.tier}</span>
            {/if}
            {#if inst && !isOff(inst.id)}<span class="badge ok">installed</span>{/if}
            {#if a.permissions?.net?.length}
              <span class="badge perm" title="Network access: {a.permissions.net.join(', ')}">Network</span>
            {/if}
            {#if a.permissions?.secrets}
              <span class="badge perm" title="May store and read passwords or API secrets">Passwords/Secrets</span>
            {/if}
            {#if a.has_helper}
              <span class="badge perm" title="Runs a local helper program">Runs helper</span>
            {/if}
            {#if a.permissions?.exec?.length}
              <span class="badge perm" title="Runs external programs: {a.permissions.exec.join(', ')}">External programs</span>
            {/if}
            {#if a.permissions && !a.permissions.net.length && !a.permissions.secrets && !a.permissions.exec.length && !a.has_helper}
              <span class="badge perm-safe" title="Only reads and edits notes inside this workspace">Local notes only</span>
            {/if}
            {#if a.description}<span class="d">{a.description}</span>{/if}
          </div>
          <span class="acts">
            {#if inst}
              {#if !pluginUiPaused && pluginOn(inst) && inst.view}<button class="icon-btn" title="Open" aria-label="Open {inst.title}" onclick={() => open(pluginSpec(inst))}><Icon name="panel-right" size={13} /></button>{/if}
              <button class="btn small" onclick={() => void openPluginSettings(inst.id)}>Settings…</button>
            {:else}
              <button class="btn small accent-btn" disabled={!!busyIds[a.id]} onclick={() => void enableByTargetId(a.id)}>
                {busyIds[a.id] ? "Installing…" : "Install"}
              </button>
            {/if}
          </span>
        </li>
      {:else}
        <li class="muted">No matching plugins in catalog.</li>
      {/each}
    </ul>
  {/if}

  {#if trustedBins.length > 0 && tab === "installed"}
    <div class="group-head spaced">
      <h3>Trusted External Binaries <span class="n">{trustedBins.length}</span></h3>
    </div>
    <ul>
      {#each trustedBins as tb (`${tb.command}\u0000${tb.sha256}`)}
        <li>
          <div class="main">
            <b>{tb.command}</b>
            <code>{tb.plugin}</code>
            <code>sha256:{tb.sha256.slice(0, 12)}…</code>
          </div>
          <span class="acts">
            <button class="btn small" onclick={() => void revokeTrustedBinary(tb.command, tb.sha256)}>Revoke</button>
          </span>
        </li>
      {/each}
    </ul>
  {/if}
</section>
{#if devMode}
  <PluginStore />
{:else}
  <details class="optional-ext-gallery" data-testid="browse-optional-extensions">
    <summary>Browse optional extensions</summary>
    <div class="optional-ext-body">
      <PluginStore />
    </div>
  </details>
{/if}

<style>
  .health { display:flex; flex-wrap:wrap; align-items:center; gap:8px; font-size:12px; color:var(--text-muted); margin: 8px 0; }
  .hub-bar { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 12px; }
  .search-box:focus-within { border-color: var(--accent); }
  .search-box { display: flex; align-items: center; gap: 8px; padding: 9px 12px; border: 1px solid var(--border); border-radius: var(--radius-lg); background: var(--card-bg); color: var(--text-muted); }
  .search-box input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--text); font-size: calc(13px * var(--ui-scale, 1)); outline: none; }
  .clear-btn { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 4px; color: var(--text-muted); }
  .clear-btn:hover { background: var(--bg-hover); color: var(--text); }
  .tabs { display: flex; flex-wrap: wrap; gap: 0 16px; border-bottom: 1px solid var(--border); }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 9px 2px; border-bottom: 2px solid transparent; font-size: calc(13px * var(--ui-scale, 1)); color: var(--text-muted); }
  .pill:hover { color: var(--heading); }
  .pill.active { border-bottom-color: var(--accent); color: var(--accent-strong); font-weight: 600; }
  .pill .cnt { font-variant-numeric: tabular-nums; color: var(--text-muted); font-weight: 400; }
  :global(html.phone) .pill { min-height: 44px; }
  .group-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin: 6px 0 4px; }
  .group-head.spaced { margin-top: 18px; }
  .group-acts { display: flex; flex-wrap: wrap; gap: 6px; }
  h3 { margin: 2px 0; }
  .n { color: var(--text-faint); font-weight: 400; }
  .desc, .muted { margin: 2px 0 6px; color: var(--text-faint); font-size: calc(12.5px * var(--ui-scale, 1)); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--border); }
  li.off .main { color: var(--text-muted); }
  li:has(> .switch) { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; padding: 14px 0; gap: 8px 14px; }
  li > .switch { margin-top: 2px; }
  li .main { overflow-wrap: anywhere; }
  @container (max-width: 560px) {
    li:has(> .switch) { grid-template-columns: auto minmax(0, 1fr); gap: 6px 10px; }
    li:has(> .switch) > :is(.acts, .btn) { grid-column: 2; justify-self: start; margin: 0; flex-wrap: wrap; }
  }
  .main { flex: 1 1 320px; min-width: 0; display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; }
  .acts { display: flex; gap: 4px; align-items: center; margin-left: auto; }
  .props .more { color: var(--text-faint); }
  code { color: var(--text-faint); font-size: calc(11px * var(--ui-scale, 1)); }
  .badge { font-size: calc(10.5px * var(--ui-scale, 1)); padding: 1px 7px; border-radius: 999px; font-weight: 600; border: 1px solid var(--border-strong); color: var(--text-muted); }
  .badge.ok { color: var(--accent); border-color: var(--accent); }
  .badge.obs { color: var(--text); background: var(--bg-hover); }
  .badge.core { color: var(--text-muted); }
  .badge.muted-badge { color: var(--text-faint); border-color: var(--border); font-weight: 400; }
  .badge.perm { color: var(--yellow); background: var(--yellow-soft); border-color: color-mix(in srgb, var(--yellow) 35%, transparent); }
  .badge.perm-safe { color: var(--green); background: var(--green-soft); border-color: color-mix(in srgb, var(--green) 35%, transparent); }
  .builtin-dot { width: 34px; height: 20px; display: grid; place-items: center; color: var(--accent); flex: none; }
  .builtin-dot.faint { color: var(--text-faint); }
  .d { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); flex-basis: 100%; }
  .err { color: var(--red); flex-basis: 100%; }
  .props { display: block; flex-basis: 100%; font-size: calc(12px * var(--ui-scale, 1)); line-height: 1.5; color: var(--text); }
  .props span + span::before { content: " · "; color: var(--text-faint); }
  .props i { font-style: normal; color: var(--text-faint); }
  .props i::after { content: ": "; }
  .icon-btn { display: grid; place-items: center; width: 26px; height: 26px; border-radius: var(--radius-sm); color: var(--text-muted); }
  .icon-btn:hover { background: var(--bg-active); color: var(--text); }
  .btn { display: inline-flex; gap: 6px; align-items: center; padding: 4px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); font-size: calc(12px * var(--ui-scale, 1)); }
  .btn.small { padding: 2px 9px; }
  .btn:hover { background: var(--bg-hover); }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }
  .btn.primary:hover { opacity: .92; }
  .btn.accent-btn { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  .btn:disabled { opacity: .5; pointer-events: none; }
  .name { font-weight: 700; color: var(--accent); padding: 0; }
  .name:hover { text-decoration: underline; }
  .problems { color: var(--red); text-align: left; padding: 0; }
  .problems:hover { text-decoration: underline; }
  .prune-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; padding: 8px 10px; border-radius: var(--radius-sm); background: var(--bg-hover); color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1)); }
  .optional-ext-gallery { border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-side); padding: 6px 12px; }
  .optional-ext-gallery > summary { cursor: pointer; font-size: calc(12.5px * var(--ui-scale, 1)); font-weight: 600; color: var(--text-muted); padding: 4px 0; }
  .optional-ext-body { margin-top: 10px; }
</style>
