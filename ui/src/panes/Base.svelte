<script lang="ts">
  import BaseTable from "../components/BaseTable.svelte";
  import Icon from "../components/Icon.svelte";
  import ContextMenu from "../components/ContextMenu.svelte";
  import { buttonMenu, menuButtonKey, type MenuAt } from "../lib/menu";
  import { dirOf, shownName } from "../lib/paths";
  import { copyPath } from "../lib/tabs.svelte";
  import { isFileStarred, toggleFileStar } from "../lib/bookmarks.svelte";
  import { open, type PaneProps } from "../lib/dock";
  import { confirmDialog } from "../lib/confirm";
  import { setZenMode } from "../lib/zen.svelte";
  import { notifyTrashed, trashForUndo } from "../lib/trash";
  import { errText } from "../lib/text";
  import { printWithPictures } from "../lib/visible-images";
  import { toast } from "../lib/state.svelte";

  let { spec, panel }: PaneProps<"base"> = $props();
  const path = $derived(spec.path);
  const title = $derived(shownName(path));
  const folder = $derived(dirOf(path));
  const starred = $derived(isFileStarred(path));
  let inspecting = $state(false);
  let menu = $state<MenuAt | null>(null);

  async function copyWikilink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(`[[${title}]]`);
      toast("Wikilink copied", title);
    } catch {
      toast("Could not copy to clipboard", "", "error");
    }
  }

  function reveal(): void {
    open({ kind: "explorer", source: "vault", place: "", path: folder, select: path.split("/").at(-1) });
  }

  async function trash(): Promise<void> {
    if (!await confirmDialog(`Move “${title}” to Trash?`, "Restore it later from Vault Trash.", "Move to Trash")) return;
    try {
      notifyTrashed([await trashForUndo(path)], () => open({ kind: "base", path }));
    } catch (e) {
      toast("Could not move to Trash", errText(e), "error");
    }
  }

  function fileMenu(e: MouseEvent): void {
    if (menu) { menu = null; return; }
    menu = buttonMenu(e, "Base file actions", [
      { label: starred ? "Remove from Favorites" : "Add to Favorites", icon: "bookmark", run: () => toggleFileStar(path, title) },
      { label: "Copy [[wikilink]]", icon: "link", run: () => void copyWikilink() },
      { label: "Copy path", icon: "copy", run: () => void copyPath(path) },
      { label: "Export / Print…", icon: "external-link", run: () => printWithPictures(panel, toast) },
      "sep",
      { label: "Edit source", icon: "file-code", run: () => open({ kind: "editor", path }) },
      { label: "Reveal in Explorer", icon: "folder-open", run: reveal },
      { label: "Focus mode", icon: "maximize", run: () => void setZenMode(true) },
      "sep",
      { label: "Move to Trash…", icon: "trash", danger: true, run: () => void trash() },
    ]);
  }
</script>

<div class="base-pane">
  {#if !inspecting}
  <header class="masthead" aria-label="Database header">
    <div class="identity">
      {#if folder}
        <button class="folder" onclick={reveal} title="Show {folder} in the explorer"><Icon name="folder" size={13} /><span>{folder}</span></button>
      {/if}
      <h1 class="phone-duplicate" dir="auto" title={title}>{title}</h1>
    </div>
    <button type="button" class="file-actions" title="Base file actions" aria-label="Base file actions" aria-haspopup="menu" aria-expanded={!!menu} onclick={fileMenu} onkeydown={menuButtonKey}>
      <Icon name="file" size={15} /><span>File actions</span><Icon name="chevron-down" size={11} />
    </button>
  </header>
  {/if}
  <BaseTable {path} view={spec.view} bind:inspecting />
</div>

{#if menu}<ContextMenu {...menu} focusTriggerOnSelect onclose={() => (menu = null)} />{/if}

<style>
  .base-pane { height: 100%; display: flex; flex-direction: column; background: var(--bg); container-type: inline-size; }
  .masthead { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: clamp(14px, 2.4cqw, 28px) clamp(14px, 3.6cqw, 48px) 5px; }
  .identity { min-width: 0; }
  .folder { display: inline-flex; gap: 6px; align-items: center; max-width: 100%; min-height: 26px; border-radius: var(--radius); color: var(--text-muted); font: inherit; }
  .folder span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  h1 { margin: 0; overflow-wrap: anywhere; font: 500 calc(clamp(29px, 4.2cqw, 43px) * var(--ui-scale, 1))/1.12 var(--journal-serif); letter-spacing: -.025em; color: var(--journal-ink); }
  .file-actions { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-width: 34px; min-height: 34px; padding: 0 7px; flex: none; border-radius: var(--radius); color: var(--text-muted); }
  .file-actions:hover, .file-actions[aria-expanded="true"], .folder:hover { color: var(--journal-green); background: var(--journal-wash); }
  .base-pane > :global(.base) { flex: 1; }
  :global(html.phone) .masthead { padding-block: 0; align-items: center; }
  @container (max-width: 390px) { .file-actions span { display: none; } }
  @media (pointer: coarse) { .file-actions, .folder { min-height: 40px; } }
</style>
