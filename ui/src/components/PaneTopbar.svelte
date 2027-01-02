<script lang="ts">
  import type { Snippet } from "svelte";
  import { open, navigate, canNavigate } from "../lib/dock";
  import { tipFor } from "../lib/keymap.svelte";
  import { setZenMode } from "../lib/zen.svelte";
  import { openHome } from "../lib/actions";
  import { fileIcon } from "../lib/panes";
  import { below, menuButtonKey, popMenu, type MenuItem } from "../lib/menu";
  import { app } from "../lib/state.svelte";
  import { settings } from "../lib/settings.svelte";
  import { isNotionShell } from "../lib/shell-mode.svelte";
  import { tabs, toggleSidebar } from "../lib/tabs.svelte";
  import Icon from "./Icon.svelte";

  let {
    path,
    title,
    ariaLabel = "Page header",
    onContents,
    onMore,
    moreTestId,
    moreLabel = "More actions",
    editedLabel = "",
    showFileIcon = false,
    showTitle = true,
    titleBadge,
    actions,
  }: {
    path: string;
    title: string;
    ariaLabel?: string;
    onContents?: (e: MouseEvent) => void;
    onMore?: (e: MouseEvent) => void;
    moreTestId?: string;
    moreLabel?: string;
    editedLabel?: string;
    showFileIcon?: boolean;
    showTitle?: boolean;
    titleBadge?: Snippet;
    actions?: Snippet;
  } = $props();

  const history = $derived.by(() => {
    void tabs.active;
    return { back: canNavigate(-1), forward: canNavigate(1) };
  });
  const workspace = $derived(app.workspace?.name ?? "Workspace");
  const pathSegments = $derived(path.split("/"));
  const folders = $derived(path.startsWith(".kandinsky/") ? [] : pathSegments.slice(0, -1));
  // Home can be a page or a Markdown note, including one in a subfolder.
  const atHome = $derived(path === (settings.config?.home ?? "Home.page"));
  const hasParent = $derived((settings.config?.editor.breadcrumbs ?? true) && (!atHome || folders.length > 0));
  const location = $derived(folders.at(-1) ?? workspace);
  const parentLabel = $derived(folders.length ? `Show ${folders.join("/")} in the explorer` : `Open ${workspace} home`);

  function revealFolder(index: number): void {
    open({ kind: "explorer", source: "vault", place: "", path: folders.slice(0, index + 1).join("/"), select: pathSegments[index + 1] });
  }

  function openParent(): void {
    if (folders.length) revealFolder(folders.length - 1);
    else void openHome();
  }

  function openLocation(e: MouseEvent): void {
    const trigger = e.currentTarget as HTMLButtonElement;
    const items: MenuItem[] = [
      { info: title, detail: editedLabel || undefined },
      ...(!atHome && folders.length ? [{ label: `Open ${workspace} home`, icon: "home" as const, run: () => void openHome() }] : []),
      ...folders.slice(0, -1).map((label, index): MenuItem => ({
        label: `Show ${label} in the explorer`,
        detail: folders.slice(0, index + 1).join("/"),
        icon: "folder",
        run: () => revealFolder(index),
      })),
      "sep",
      { label: "Go back", icon: "arrow-left", disabled: !history.back, run: () => navigate(-1) },
      { label: "Go forward", icon: "arrow-right", disabled: !history.forward, run: () => navigate(1) },
    ];
    popMenu(below(e, items), () => trigger.focus({ preventScroll: true }));
  }
</script>

<header class="topbar kandinsky-pane-topbar" aria-label={ariaLabel}>
  <div class="location">
    {#if isNotionShell() && tabs.sidebar.collapsed}
      <button type="button" class="control expand" onclick={toggleSidebar} title={tipFor("Expand sidebar", "ui.sidebar")} aria-label="Expand sidebar">
        <Icon name="panel-left" size={15} />
      </button>
    {/if}
    {#if history.back}
      <button type="button" class="control back" title={tipFor("Back", "ui.back")} aria-label="Go back" onclick={() => navigate(-1)}><Icon name="arrow-left" size={16} /></button>
    {/if}
    {#if history.forward && !hasParent}
      <button type="button" class="control forward" title={tipFor("Forward", "ui.forward")} aria-label="Go forward" onclick={() => navigate(1)}><Icon name="arrow-right" size={16} /></button>
    {/if}
    {#if hasParent}
      <button type="button" class="control trail" title={parentLabel} aria-label={parentLabel} onclick={openParent}>
        <Icon name={folders.length ? "folder" : "home"} size={14} />
        <span dir="auto">{location}</span>
      </button>
      <button type="button" class="control details" title="Page location" aria-label="Page location: {location}" aria-haspopup="menu" onclick={openLocation} onkeydown={menuButtonKey}>
        <Icon name="chevron-down" size={12} />
      </button>
    {/if}
    {#if showTitle}
      <strong class="doc-crumb" aria-current="page" title={editedLabel ? title + " · " + editedLabel : title}>
        {#if showFileIcon}<Icon name={fileIcon(path)} size={13} />{/if}<span dir="auto">{title}</span>
      </strong>
    {/if}
    {#if titleBadge}{@render titleBadge()}{/if}
  </div>
  <div class="top-actions">
    {#if actions}{@render actions()}{/if}
    {#if onContents}
      <button type="button" class="control secondary" aria-label="Contents of {title}" title="Contents" aria-haspopup="menu" onclick={onContents} onkeydown={menuButtonKey}>
        <Icon name="contents" size={16} />
      </button>
    {/if}
    <button type="button" class="control secondary focus" title={tipFor("Focus", "ui.zen")} aria-label="Focus (Zen mode)" onclick={() => void setZenMode(true)}>
      <Icon name="maximize" size={15} /> <span>Focus</span>
    </button>
    {#if onMore}
      <button type="button" class="control" data-testid={moreTestId} aria-label={moreLabel} aria-haspopup="menu" title={moreLabel} onclick={onMore} onkeydown={menuButtonKey}><Icon name="more" size={17} /></button>
    {/if}
  </div>
</header>

<style>
  .topbar {
    display: flex; align-items: center; justify-content: space-between; flex: none;
    min-height: calc(32px * var(--ui-scale, 1)); padding: 0 12px; gap: 8px;
    background: var(--bg); color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1));
    white-space: nowrap; container-type: inline-size;
  }
  .location, .top-actions { display: flex; align-items: center; gap: 3px; }
  .location { min-width: 0; }
  .top-actions { flex: 0 1 auto; flex-wrap: wrap; justify-content: flex-end; margin-inline-start: auto; }
  .control {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    min-width: 28px; min-height: 28px; flex: none; padding: 0 5px; border-radius: var(--radius-sm);
    color: var(--text-muted); font: inherit;
  }
  .control:hover, .control:focus-visible { background: var(--bg-hover); color: var(--heading); }
  .control:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .control :global(.icon) { flex: none; }
  .trail { flex: 0 1 auto; max-width: 25ch; }
  .details { min-width: 24px; }
  .doc-crumb { display: inline-flex; align-items: center; gap: 5px; min-width: 0; color: var(--heading); font-weight: 550; }
  .doc-crumb > span, .trail > span { overflow: hidden; text-overflow: ellipsis; }
  @container (max-width: 480px) {
    .focus > span, .trail > span { display: none; }
    .location, .top-actions { gap: 1px; }
    .location { flex-wrap: wrap; }
    .top-actions { max-width: 100%; }
  }
  /* Keep the actions menu and warnings in view. Reserve the other buttons' space
     so revealing them by keyboard or pointer never shifts a click target. */
  @media (hover: hover) and (pointer: fine) and (not (any-pointer: coarse)) and (forced-colors: none) {
    :global(html:not(.phone):not([data-contrast="high"])) .topbar:not(:hover):not(:focus-within) .secondary { opacity: 0; }
  }
  @media (prefers-reduced-motion: no-preference) and (hover: hover) {
    .control { transition: background-color .12s, color .12s, opacity .1s; }
    .topbar:focus-within .control { transition: none; }
  }
  @media (any-pointer: coarse) {
    .control { min-width: 40px; min-height: 44px; }
  }
  :global(html.phone) .topbar { min-height: 46px; padding: 0 6px; overflow-x: auto; }
  :global(html.phone) .topbar :global(button) { min-width: 40px; min-height: 44px; }
  :global(html.phone) .expand, :global(html.phone) .back, :global(html.phone) .focus, :global(html.phone) .doc-crumb { display: none; }
</style>
