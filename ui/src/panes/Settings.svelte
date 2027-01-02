<script lang="ts">
  import { closable, onScreen } from "../lib/back";
  // Settings (docs/guides/SETTINGS.md): a sidebar of areas, one page each — features to try, options, panels,
  // the next rung. Options are generated from the config schema (Rust doc comments → descriptions) and
  // placed by lib/settings-pages.ts, so a new config field shows up with no UI work. Search spans all pages.
  import { onMount, tick } from "svelte";
  import { settings, loadSettings, loadSuggestions } from "../lib/settings.svelte";
  import { load, save } from "../lib/prefs";
  import { leaves, sectionDescription, isModified, fieldHere } from "../lib/settings-schema";
  import { placeFields, GROUPS, hostOf, pageDef, canonicalPage, isDevSettingField, isDevSettingFeature } from "../lib/settings-pages";
  import { nativeShell } from "../lib/native-shell.svelte";
  import { api, apiBase } from "../lib/api";
  import type { ObsidianThemeInfo } from "../lib/types";
  import { me, loadMe } from "../lib/me.svelte";
  import { phone } from "../lib/phone.svelte";
  import { verticalKeys } from "../lib/vertical-keys";
  import { allCommands } from "../lib/keymap.svelte";
  import Icon from "../components/Icon.svelte";
  import EmptyState from "../components/EmptyState.svelte";
  import SettingsPage from "../components/settings/SettingsPage.svelte";
  import PluginPage from "../components/settings/PluginPage.svelte";
  import AccountsPage from "../components/settings/AccountsPage.svelte";
  import { accountLists, recordName, refreshStatus, savedRecords, statusOf } from "../lib/accounts.svelte";
  import { isIconName } from "../lib/icons";
  import { pluginBlocked } from "../lib/plugins.svelte";
  import { plugins, loadPlugins } from "../lib/plugins.svelte";
  import { settingsNav, pluginPageId } from "../lib/settings-nav.svelte";
  import { sections } from "../lib/settings-sections.svelte";
  import { isOff } from "../lib/plugin-manage";
  import SettingField from "../components/settings/SettingField.svelte";
  import { forgetPaths } from "../components/settings/SettingField.svelte";
  import { open, type PaneProps } from "../lib/dock";
  let retrying = $state(false);
  async function retrySettings() {
    if (retrying) return;
    retrying = true;
    try {
      await loadSettings();
      await tick();
      if (narrow && reading) body?.querySelector<HTMLButtonElement>(".all")?.focus();
      else if (!phone.on) search?.focus();
    }
    catch { /* The same panel shows the current error. */ }
    finally { retrying = false; }
  }

  let { panel: _panel }: PaneProps<"settings"> = $props();

  const PAGE_KEY = "kandinsky.settings.page";
  const ACCOUNTS = "accounts";
  // the same old-id table as `.page` settings blocks (plugin:… and accounts pass through)
  const normalizePage = canonicalPage;
  let current = $state(normalizePage(load<string>(PAGE_KEY, "appearance")));
  let filter = $state("");
  let body = $state<HTMLElement>();
  let search = $state<HTMLInputElement>();
  let navEl = $state<HTMLElement>();
  let obsidianThemes = $state<ObsidianThemeInfo[]>([]);

  const fields = $derived.by(() => { void settings.schema; return leaves(); });
  const host = $derived(hostOf({ server: !!me.info?.server, phone: nativeShell.on, path: apiBase() }));
  // a setting that does nothing here (a terminal's on the phone) is not offered (its `x-hosts`)
  const pages = $derived(placeFields([...fields].filter(([p, s]) => fieldHere(p, s, host)).map(([p]) => p), host));
  // only show enabled extensions that actually have configurable fields or custom settings sections in the Settings nav
  const pluginPages = $derived(plugins.list.filter((p) => (p.fields.length || (sections[p.id]?.length ?? 0) > 0) && !isOff(p.id)).sort((a, b) => a.title.localeCompare(b.title)));
  const builtinPages = $derived(pages.filter((p) => p.plugin && !isOff(p.plugin)));
  // every plugin has a page (its problems, actions); the bar lists those with settings
  const plugin = $derived(current.startsWith("plugin:") ? plugins.list.find((p) => pluginPageId(p.id) === current) : undefined);
  const accounts = $derived(current === ACCOUNTS);
  // Wait for plugin pages before falling back to the first settings page.
  const page = $derived(plugin || accounts || (current.startsWith("plugin:") && !plugins.loaded) ? undefined : (pages.find((p) => p.page === current) ?? pages[0]));
  // the lit entry in sight: a page opened from elsewhere may sit below the fold (Plugins' list is long)
  // (and again once laid out, a frame after the pane's kept scroll is put back: lib/pane-scroll.ts)
  const showLit = () => requestAnimationFrame(() => requestAnimationFrame(() => navEl?.querySelector(".nav.on")?.scrollIntoView({ block: "nearest" })));
  $effect(() => { void [plugin, page, pluginPages]; showLit(); });
  $effect(() => { if (!navEl) return; const ro = new ResizeObserver(showLit); ro.observe(navEl); return () => ro.disconnect(); });
  // a plugin with no settings or when calm mode hides per-plugin sidebar rows: keep Extensions lit
  const navOn = (id: string): boolean => !words.length && (id === page?.page || (id === "plugins" && !!plugin && (!devMode || (!plugin.fields.length && !(sections[plugin.id]?.length)))));
  const lists = $derived(accountLists());
  const accountCount = $derived(lists.reduce((n, l) => n + savedRecords(l).length, 0));
  // an account in trouble shows on the Accounts entry: a red dot, without opening the page
  const accountTrouble = $derived(lists.some(l => savedRecords(l).some(r => statusOf(l, recordName(l, r))?.state === "error")));
  const pluginIcon = (p: { icon?: string | null }) => (isIconName(p.icon ?? "") ? p.icon : "plugin") as "plugin";
  const pluginTrouble = (p: (typeof plugins.list)[number]) => !!(p.error ?? plugins.errors[p.id] ?? (!isOff(p.id) && pluginBlocked(p)));
  // opened at a page from elsewhere (a plugin's openSettings(), the phone app): followed, and once
  $effect(() => { const want = settingsNav.want; if (want) { settingsNav.want = ""; go(want); } });

  // A narrow split on desktop needs the same single-column navigation as a phone.
  let paneWidth = $state(0);
  const narrow = $derived(phone.on || (paneWidth > 0 && paneWidth < 520));
  let reading = $state(false);
  $effect(() => { if (phone.on && reading) return closable(allSettings, () => onScreen(body)); });

  function allSettings() {
    reading = false;
    void tick().then(() => navEl?.querySelector<HTMLButtonElement>(".nav.on")?.focus());
  }

  function go(id: string) {
    current = normalizePage(id);
    reading = true;
    filter = "";
    save(PAGE_KEY, current);
    body?.scrollTo({ top: 0 });
    void tick().then(() => {
      if (narrow && reading) body?.querySelector<HTMLButtonElement>(".all")?.focus({ preventScroll: true });
    });
  }

  const devMode = $derived(Boolean(settings.config?.developer_mode));
  const fieldVisible = (path: string) => (devMode || !isDevSettingField(path)) &&
    (path !== "ui.obsidian_theme" || obsidianThemes.length > 0 || !!settings.config?.ui.obsidian_theme);
  // search: words must all appear in the label, path, description, section or page title
  const words = $derived(filter.toLowerCase().split(/\s+/).filter(Boolean));
  const changedOnly = $derived(words[0] === "modified" || words[0] === "changed");
  // Friendly names for schema fields whose implementation names are hard to guess.
  const aliases: Record<string, string> = {
    "ui.theme": "auto automatic light dark mode system follow the system",
    "ui.motion": "reduce reduced motion animations effects",
    "ui.contrast": "high contrast accessibility",
    "ui.tabs": "horizontal vertical top sidebar",
    "ui.shape": "pane style rounded flat cards paper borders",
    "ui.accent": "accent color colour",
    "ui.palette": "day color colour scheme",
    "ui.palette_dark": "night color colour scheme",
    "ui.font_size": "zoom interface text size",
    "ui.restore_layout": "reopen previous tabs session startup",
    "ui.recovery": "backups back up recover restore previous versions drafts history",
    "ui.import": "import migrate transfer vaults notebooks",
    "editor.prose_font_size": "note font text size",
    "editor.prose_line_height": "note line spacing",
  };
  const deviceOptions = $derived([
    ...(!phone.on ? [
      { title: "Workspace layout", terms: "workspace theme style layout appearance notion obsidian folio kandinsky design", target: ".workspace-themes input:checked" },
      { title: "Compact navigation", terms: "density compact sidebar tabs smaller navigation", target: "#compact-navigation" },
      { title: "Focus on one pane", terms: "focus on one pane split distraction free zen mode reading writing f11", target: "#focus-single-pane" },
    ] : []),
    ...(!settings.config?.ui.obsidian_theme ? [{ title: "My themes", terms: "my custom theme themes create save share import export appearance preset presets", target: ".my-themes" }] : []),
    { title: "Hide agent plumbing in Explorer", terms: "hide hidden show add remove agent plumbing explorer files folders sidebar index", target: "#oracle-hide-plumbing" },
    { title: "Colour presets", terms: "theme appearance colour color presets warm paper monochrome system light dark", target: ".presets button" },
    { title: "Use one look across vaults", terms: "use one device look across vaults appearance scope", target: "#device-look-own" },
    { title: "Preview reading style", terms: "preview reading style typography note font text spacing appearance", target: ".reading-style" },
  ]);
  async function goToAppearance(target: string) {
    go("appearance");
    await tick();
    const option = body?.querySelector<HTMLElement>(target) ?? body?.querySelector<HTMLElement>(".community, #device-look-own");
    const disclosure = option?.closest("details");
    if (disclosure) disclosure.open = true;
    option?.focus({ preventScroll: true });
    option?.scrollIntoView({ block: "nearest" });
  }
  function clearSearch() {
    filter = "";
    search?.focus();
  }
  // The pane itself scrolls. A new search could otherwise open halfway down
  // the results left by the last query or by a long settings page.
  $effect(() => { if (filter.trim() && body) body.scrollTop = 0; });
  // Use the same available actions as Quick actions, including plugin switches.
  const commands = $derived(new Map(allCommands().map(c => [c.id, c])));
  const hits = $derived.by(() => {
    if (!words.length) return [];
    const seen = new Set<string>();
    return pages.flatMap((p) => {
      if (changedOnly) {
        const opts = [...p.fields, ...p.advancedFields].filter((path) => {
          if (!fieldVisible(path) || !isModified(path) || seen.has(path)) return false;
          const text = `${p.title} ${fields.get(path)?.title ?? ""} ${path} ${aliases[path] ?? ""}`.toLowerCase();
          return words.slice(1).every(w => text.includes(w)) && seen.add(path);
        });
        return opts.length ? [{page: p, opts, feats: [], links: [], summary: false}] : [];
      }
      const feats = (pageDef(p.page)?.features ?? [])
        .filter((id) => devMode || !isDevSettingFeature(id))
        .flatMap((id) => { const a = commands.get(id); return a ? [a] : []; })
        .filter((a) => words.every((w) => (a.title.toLowerCase() + " " + (aliases[a.id] ?? "")).includes(w)))
        .filter((a) => !seen.has(a.id) && seen.add(a.id));
      const links = p.page === "appearance" ? deviceOptions.filter(d => words.every(w => d.terms.includes(w))) : [];
      const allPageFields = [...p.fields, ...p.advancedFields].filter(fieldVisible);
      const opts = allPageFields.filter((path) => {
        const s = fields.get(path);
        const hay = `${s?.title ?? ""} ${path} ${aliases[path] ?? ""} ${s?.description ?? ""} ${sectionDescription(path.split(".")[0])} ${p.title}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
      // Informational pages such as About have no searchable options.
      const summary = !allPageFields.length && !feats.length && words.every((w) => (p.title + " " + p.blurb).toLowerCase().includes(w));
      return opts.length || feats.length || links.length || summary ? [{ page: p, opts, feats, links, summary }] : [];
    });
  });
  // the search box by keyboard: Esc empties it (VS Code), ↓ or Enter goes to the first option found
  function searchKeys(e: KeyboardEvent) {
    if (e.isComposing || e.defaultPrevented) return;
    if (e.key === "Escape" && filter) { e.preventDefault(); e.stopPropagation(); filter = ""; }
    else if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    else if (!words.length && e.key === "ArrowDown") {
      e.preventDefault();
      navEl?.querySelector<HTMLButtonElement>(".nav")?.focus();
    }
    else if ((e.key === "ArrowDown" || e.key === "Enter") && words.length) {
      // Modified rows put Reset before the actual setting in reading order.
      // Pressing Enter twice must never reset a value.
      const first = body?.querySelector<HTMLElement>(".hit .control :is(input, select, textarea, button):enabled:not([tabindex='-1'], .chip-rm), .hit .feat, .hit .summary, .empty-btn");
      if (first) { e.preventDefault(); e.stopPropagation(); first.focus(); }
    }
  }
  const changedIn = (fs: string[]) => fs.filter((f) => fieldVisible(f) && isModified(f)).length;

  // Follow the published settings. A file watcher may supersede the save's reload before it publishes.
  let checkedAccounts = new Map<string, string>();
  $effect(() => {
    const checked = new Map<string, string>();
    for (const l of lists) {
      if (!l.spec.status) continue;
      const key = `${l.plugin.id}/${l.setting.key}`;
      const inputs = JSON.stringify([l.spec.status, l.plugin.settings]);
      checked.set(key, inputs);
      if (checkedAccounts.get(key) !== inputs) void refreshStatus(l);
    }
    checkedAccounts = checked;
  });

  onMount(() => {
    forgetPaths();
    void api.obsidianThemes().then(t => { obsidianThemes = t; }, () => {});
    if (settings.loadError) body?.querySelector<HTMLButtonElement>(".config-error button")?.focus({ preventScroll: true });
    else if (!phone.on) search?.focus({ preventScroll: true }); // typing right away searches (VS Code); on a phone that would raise the keyboard
    loadSuggestions().catch(() => {});
    void loadMe();
    if (!plugins.loaded) void loadPlugins();
  });
</script>

<div class="settings" bind:clientWidth={paneWidth} class:unavailable={!!settings.loadError} class:phone={narrow} class:reading={reading && !words.length} class:searching={words.length > 0}>
  <nav aria-label="Settings pages" bind:this={navEl} {@attach verticalKeys(".nav", () => search)}>
    <h1 class="phone-duplicate">Settings</h1>
    <div class="filter-line">
      <Icon name="search" size={15}/>
      <input class="filter" placeholder="Search settings…" bind:this={search} bind:value={filter} onkeydown={searchKeys} spellcheck="false" aria-label="Search settings"/>
      {#if filter}
        <button type="button" class="icon-btn" aria-label="Clear settings search" onclick={clearSearch}><Icon name="close" size={15}/></button>
      {:else if pages.some(p => changedIn([...p.fields, ...p.advancedFields]))}
        <button type="button" class="icon-btn" aria-label="Show changed settings" title="Show changed settings"
          onclick={() => { filter = "modified "; search?.focus(); }}><Icon name="sliders" size={15}/></button>
      {/if}
    </div>
    {#if devMode}
      <button class="nav accounts" class:on={!words.length && accounts} onclick={() => go(ACCOUNTS)} aria-current={!words.length && accounts ? "page" : undefined}>
        <span class="ico acc"><Icon name="user" size={14} /></span> <span>Accounts</span>{#if accountTrouble}<b class="bad" title="An account has a problem"></b>{:else if accountCount}<i>{accountCount}</i>{/if}
      </button>
    {/if}
    <!-- the groups in their order (settings-pages.ts GROUPS); under Extensions, the Extensions hub plus developer-mode per-plugin pages -->
    {#each GROUPS as g (g.id)}
      {@const own = pages.filter((p) => !p.plugin && p.group === g.id)}
      {#if own.length || (devMode && g.id === "extensions")}
      {#if devMode}<h2 class="group">{g.title}</h2>{/if}
      {#each own as p (p.page)}
        {@const n = changedIn([...p.fields, ...p.advancedFields])}
        <button class="nav" class:on={navOn(p.page)} onclick={() => go(p.page)} aria-current={navOn(p.page) ? "page" : undefined} data-testid="settings-nav-{p.page}">
          <span class="ico"><Icon name={p.icon} size={14} /></span> <span>{p.title}</span>{#if n}<i title="{n} changed">{n}</i>{/if}
        </button>
      {/each}
      {#if devMode && g.id === "extensions"}
      {#each builtinPages as p (p.page)}
        {@const n = changedIn(p.fields)}
        <button class="nav plugin" class:on={navOn(p.page)} onclick={() => go(p.page)} aria-current={navOn(p.page) ? "page" : undefined}>
          <span class="ico plug"><Icon name={p.icon} size={14} /></span> <span>{p.title}</span>{#if n}<i title="{n} changed">{n}</i>{/if}
        </button>
      {/each}
      {#each pluginPages as p (p.id)}
        <button class="nav plugin" class:on={!words.length && plugin?.id === p.id} onclick={() => go(pluginPageId(p.id))} aria-current={!words.length && plugin?.id === p.id ? "page" : undefined}>
          <span class="ico plug"><Icon name={pluginIcon(p)} size={14} /></span> <span>{p.title}</span>{#if pluginTrouble(p)}<b class="bad" title="It has a problem"></b>{/if}
        </button>
      {/each}
      {/if}
      {/if}
    {/each}
  </nav>

  <main bind:this={body}>
    {#if narrow && !words.length && !settings.loadError}<button class="all" onclick={allSettings}><span class="flip"><Icon name="chevron" size={16} /></span> All settings</button>{/if}
    {#if settings.loadError}
      <section class="config-error">
        <h2>Couldn’t load workspace settings</h2>
        <p role="alert">{settings.loadError}</p>
        <p>Check your connection or review <code>{settings.path}</code>. Your saved settings stay in place.</p>
        <button class="btn primary" disabled={retrying} onclick={retrySettings}>{retrying ? "Retrying…" : "Try again"}</button>
        <button class="btn btn-ghost" onclick={() => open({kind:"editor", path:settings.path})}>Open settings file</button>
      </section>
    {:else if !settings.config || !settings.schema}
      <p class="kandinsky-loading" role="status">Loading settings…</p>
    {:else if words.length}
      {@const n = hits.reduce((n, h) => n + h.opts.length, 0)}
      {@const actions = hits.reduce((n, h) => n + h.feats.length + h.links.length + Number(h.summary), 0)}
      {#if hits.length}<p class="match-count" role="status">{#if actions}{n + actions} {n + actions === 1 ? "result" : "results"} for “{filter}”{:else}{n} {n === 1 ? "option matches" : "options match"} “{filter}”{/if}</p>{/if}
      {#each hits as h (h.page.page)}
        <section class="hit">
          <button class="hit-h" class:summary={h.summary} onclick={() => go(h.page.page)}><Icon name={h.page.icon} size={14} /> {h.page.title} →</button>
          {#if h.summary}<div class="muted">{h.page.blurb}</div>{/if}
          {#each h.links as link (link.target)}<button class="feat" onclick={() => goToAppearance(link.target)}>{link.title} <span>Show</span></button>{/each}
          {#each h.feats as a (a.id)}<button class="feat" onclick={() => void a.run()}>{a.title} <span>Try</span></button>{/each}
          {#each h.opts as path (path)}{@const s = fields.get(path)}{#if s}<SettingField {path} schema={s} {obsidianThemes} />{/if}{/each}
        </section>
      {:else}
        <EmptyState compact icon="search" title={changedOnly ? "No changes found" : "No matching settings"} reason={changedOnly ? "No modified options match this search." : "Try a shorter name or search for what you want to change."} actionLabel="Show all settings" onAction={clearSearch} />
      {/each}
    {:else if accounts}
      {#if !devMode}
        <button type="button" class="back-ext" onclick={() => go("plugins")}><Icon name="arrow-left" size={14} /> Back to Extensions</button>
      {/if}
      <AccountsPage />
    {:else if plugin}
      {#if !devMode}
        <button type="button" class="back-ext" onclick={() => go("plugins")}><Icon name="arrow-left" size={14} /> Back to Extensions</button>
      {/if}
      {#key plugin.id}<PluginPage {plugin} />{/key}
    {:else if page}
      <SettingsPage {page} {fields} {obsidianThemes} />
    {/if}
  </main>
</div>

<style>
  .settings.unavailable nav { display: none; }
  .settings.unavailable main { display: block; }
  .config-error { max-width: 62ch; margin: 3rem auto; overflow-wrap: anywhere; }
  .config-error h2 { font: var(--journal-title); color: var(--heading); letter-spacing: -.025em; }
  .config-error button { margin: 4px 4px 0 0; }
  .config-error p { line-height: 1.5; color: var(--text-muted); }
  .config-error [role="alert"] { white-space: pre-wrap; max-height: 35vh; overflow: auto; }
  .settings { height: 100%; display: flex; background: var(--bg); container-type: inline-size; }
  nav { flex: none; width: clamp(196px, 26cqw, 250px); display: flex; flex-direction: column; gap: 2px; padding: 26px 14px; border-right: 1px solid var(--border); overflow-y: auto; scroll-padding-block: 74px 12px; }
  .filter-line { display: flex; align-items: center; flex: none; gap: 8px; margin: 0 0 12px; color: var(--text-muted); padding: 0 8px; border: 1px solid var(--border-strong); border-radius: var(--radius);
    position: sticky; top: 0; z-index: 1; background: var(--bg); box-shadow: 0 0 0 8px var(--bg); }
  .filter-line .icon-btn { flex: none; margin-inline-end: -4px; }
  .filter-line:focus-within { border-color: var(--accent); color: var(--accent-strong); }
  .filter { min-width: 0; width: 100%; padding: 8px 0; font: inherit; font-size: calc(13px * var(--ui-scale, 1)); color: var(--text); background: transparent; border: 0; outline: none; }
  .filter-line :global(svg) { flex-shrink: 0; }
  .match-count { font: var(--journal-section); color: var(--heading); overflow-wrap: anywhere; }
  .nav { display: flex; flex: none; gap: 8px; align-items: center; padding: 7px 8px; border-radius: var(--radius-sm); color: var(--text); text-align: left; overflow-wrap: anywhere; }
  /* each entry's icon on a small tile, as System Settings does: the eye finds an area by its colour and shape */
  .nav .ico { flex: none; display: grid; place-items: center; width: 22px; height: 22px; border-radius: 6px; color: var(--text-muted); }
  .ico.acc { color: var(--accent-fg); border-color: transparent; background: var(--accent); }
  .ico.plug { color: var(--accent); background: var(--accent-soft); border-color: transparent; }
  .nav.on .ico:not(.acc) { color: var(--accent); border-color: var(--accent); }
  .nav.accounts { margin-bottom: 4px; padding-block: 7px; font-weight: 600; }
  .bad { width: 8px; height: 8px; border-radius: 50%; background: var(--red); }
  .nav > span:not(.ico) { flex: 1; }
  .nav:hover { background: var(--bg-hover); color: var(--text); }
  .nav.on { background: var(--accent-soft); color: var(--accent-strong); font-weight: 600; }
  .group { margin: 14px 10px 4px; font-size: calc(10.5px * var(--ui-scale, 1)); letter-spacing: .07em; text-transform: uppercase; color: var(--text-faint); font-weight: 600; }
  .nav i { font-style: normal; font-size: calc(10.5px * var(--ui-scale, 1)); color: var(--accent); background: var(--accent-soft); border-radius: 999px; padding: 0 6px; }
  main { flex: 1; min-width: 0; overflow-y: auto; scroll-padding-block: 16px; padding: 32px clamp(18px, 4cqw, 64px) 80px; }
  main > :global(article), .hit, .match-count { max-width: 780px; margin-inline: auto; }
  @container (max-width: 680px) {
    .settings:not(.phone) nav { width: 168px; padding: 16px 8px; }
    .settings:not(.phone) main { padding-inline: 14px; }
  }
  .back-ext { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 12px; padding: 4px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg); color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); cursor: pointer; }
  .back-ext:hover { background: var(--bg-hover); color: var(--text); }
  h1 { margin: 0 6px 16px; font: 500 calc(26px * var(--ui-scale, 1))/1.2 var(--journal-serif); color: var(--heading); letter-spacing: -.025em; }
  .muted { color: var(--text-muted); }
  .hit { margin-top: 14px; padding: 6px 0 8px; container-type: inline-size; }
  .hit + .hit { border-top: 1px solid var(--border); }
  .hit-h { display: inline-flex; gap: 8px; align-items: center; margin: 8px 0 4px; font-size: calc(11px * var(--ui-scale, 1)); font-weight: 600; text-transform: uppercase; letter-spacing: .08em; color: var(--text-muted); }
  .hit-h:hover { color: var(--accent); }
  .feat { display: flex; align-items: baseline; gap: 8px; min-height: 28px; padding: 6px 0; color: var(--text); text-align: start; }
  .feat span { color: var(--accent); font-size: .85em; font-weight: 600; }
  @media (max-width: 640px) { nav { width: 150px; } }
  /* a phone (lib/phone.svelte.ts): the areas as a full-width list of finger-sized rows; one opens as its own page */
  .all { display: none; }
  .phone nav { width: 100%; border-right: 0; padding: 12px 12px 24px; }
  .phone .nav { min-height: 48px; padding: 0 12px; gap: 14px; font-size: calc(15px * var(--ui-scale, 1)); }
  .phone .filter { min-height: 44px; font-size: 16px; } /* 16 px: the phone's browser does not zoom in on focus */
  .phone h1 { font-size: calc(22px * var(--ui-scale, 1)); margin: 4px 4px 12px; }
  .phone main { display: none; padding: 8px 16px 96px; }
  .phone.reading nav { display: none; }
  .phone.reading main { display: block; }
  /* searching on a phone: the box stays above its results (hiding the list hid the box being typed in) */
  .phone.searching { flex-direction: column; }
  .phone.searching nav { flex: none; overflow: visible; padding-bottom: 0; }
  .phone.searching :is(.nav, .group) { display: none; }
  .phone.searching main { display: block; flex: 1; }
  .flip { display: grid; transform: rotate(180deg); }
  .phone .all { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; color: var(--accent); font-weight: 600; }
</style>
