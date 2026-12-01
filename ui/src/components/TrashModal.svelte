<script lang="ts">
  // Notion-style Trash modal over `.kandinsky/trash/<stamp>/<origPath>`: inspect, open, or restore deleted notes & folders.
  import { onMount } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";
  import Dialog from "./Dialog.svelte";
  import Icon from "./Icon.svelte";
  import { api } from "../lib/api";
  import { open, openPath } from "../lib/dock";
  import { fileIcon } from "../lib/panes";
  import { toast } from "../lib/state.svelte";
  import { errText } from "../lib/text";
  import { originalPath, TRASH_STAMP_RE, trashSubtitle } from "../lib/trash-path";
  import type { TreeEntry } from "../lib/types";

  let { onclose }: { onclose: () => void } = $props();

  const TRASH_DIR = ".kandinsky/trash";

  interface TrashItem {
    entry: TreeEntry;
    stamp: string | null;
    origPath: string;
  }

  interface FlatTrashRow {
    entry: TreeEntry;
    depth: number;
    stamp: string | null;
    origPath: string;
  }

  let items = $state<TrashItem[]>([]);
  let loading = $state(true);
  let query = $state("");
  let busyPath = $state<string | null>(null);
  const expanded = new SvelteSet<string>();
  const subEntries = new SvelteMap<string, TreeEntry[]>();

  /** Unwraps directory wrappers created by `trash_slot` (single-child chains, and multi-child wrapper folders
   *  that still exist in the vault such as `-drawings-before-compact` or legacy same-second trashes) while
   *  keeping genuinely trashed multi-file folders as expandable folder rows. */
  async function collectItems(entry: TreeEntry, stamp: string | null, out: TrashItem[]): Promise<void> {
    if (entry.kind !== "dir") {
      const origPath = originalPath(entry.path);
      if (origPath) out.push({ entry, stamp, origPath });
      return;
    }
    const kids = await api.tree(entry.path, true).catch(() => []);
    if (kids.length === 1) {
      await collectItems(kids[0], stamp, out);
      return;
    }
    const origPath = originalPath(entry.path);
    if (kids.length > 1 && origPath && (await api.exists(origPath).catch(() => false))) {
      for (const kid of kids) await collectItems(kid, stamp, out);
      return;
    }
    if (origPath) out.push({ entry, stamp, origPath });
  }

  async function loadTrash(): Promise<void> {
    loading = true;
    try {
      const hasTrash = await api.exists(TRASH_DIR).catch(() => false);
      if (!hasTrash) {
        items = [];
        subEntries.clear();
        return;
      }
      const top = await api.tree(TRASH_DIR, true).catch(() => []);
      const found: TrashItem[] = [];
      for (const e of top) {
        if (e.kind === "dir" && TRASH_STAMP_RE.test(e.name)) {
          const kids = await api.tree(e.path, true).catch(() => []);
          for (const child of kids) await collectItems(child, e.name, found);
        } else {
          const origPath = originalPath(e.path);
          if (origPath) found.push({ entry: e, stamp: null, origPath });
        }
      }
      found.sort((a, b) => (b.stamp ?? "").localeCompare(a.stamp ?? "") || a.origPath.localeCompare(b.origPath));
      items = found;
      for (const dir of [...expanded]) {
        const kids = await api.tree(dir, true).catch(() => []);
        subEntries.set(dir, kids);
      }
    } finally {
      loading = false;
    }
  }

  async function toggleDir(entry: TreeEntry): Promise<void> {
    if (expanded.has(entry.path)) {
      expanded.delete(entry.path);
      return;
    }
    expanded.add(entry.path);
    if (!subEntries.has(entry.path)) {
      const kids = await api.tree(entry.path, true).catch(() => []);
      subEntries.set(entry.path, kids);
    }
  }

  const rows = $derived.by((): FlatTrashRow[] => {
    const out: FlatTrashRow[] = [];
    const q = query.trim().toLowerCase();
    const walkChildren = (list: TreeEntry[], depth: number, stamp: string | null) => {
      for (const e of list) {
        const origPath = originalPath(e.path);
        if (!q || e.name.toLowerCase().includes(q) || origPath.toLowerCase().includes(q)) {
          out.push({ entry: e, depth, stamp, origPath });
        }
        if (e.kind === "dir" && expanded.has(e.path)) {
          walkChildren(subEntries.get(e.path) ?? [], depth + 1, stamp);
        }
      }
    };
    for (const item of items) {
      if (!q || item.entry.name.toLowerCase().includes(q) || item.origPath.toLowerCase().includes(q)) {
        out.push({ entry: item.entry, depth: 0, stamp: item.stamp, origPath: item.origPath });
      }
      if (item.entry.kind === "dir" && expanded.has(item.entry.path)) {
        walkChildren(subEntries.get(item.entry.path) ?? [], 1, item.stamp);
      }
    }
    return out;
  });

  async function pickFreeTarget(entry: TreeEntry, origPath: string): Promise<string> {
    const base = origPath || entry.name;
    if (!(await api.exists(base).catch(() => false))) return base;
    const slash = base.lastIndexOf("/");
    const dot = base.lastIndexOf(".");
    const hasExt = entry.kind !== "dir" && dot > slash + 1;
    const stem = hasExt ? base.slice(0, dot) : base;
    const ext = hasExt ? base.slice(dot) : "";
    for (let n = 1; n < 100; n++) {
      const candidate = n === 1 ? `${stem} (restored)${ext}` : `${stem} (restored ${n})${ext}`;
      if (!(await api.exists(candidate).catch(() => false))) return candidate;
    }
    return `${stem}-${Date.now()}${ext}`;
  }

  async function restore(entry: TreeEntry, origPath: string): Promise<void> {
    if (busyPath) return;
    busyPath = entry.path;
    try {
      const target = await pickFreeTarget(entry, origPath);
      await api.move(entry.path, target);
      toast("Restored", `${entry.name} → ${target}`, "success");
      await loadTrash();
    } catch (err) {
      toast("Could not restore", errText(err), "error");
    } finally {
      busyPath = null;
    }
  }

  onMount(() => {
    void loadTrash();
  });
</script>

<Dialog label="Trash" {onclose} testid="trash-modal">
  <div class="trash-modal">
    <header class="trash-head">
      <div class="trash-title">
        <Icon name="trash" size={16} />
        <span>Trash</span>
        {#if items.length > 0}<span class="count">{items.length}</span>{/if}
      </div>
      <div class="trash-head-actions">
        {#if items.length > 0}
          <button type="button" class="ghost-btn" onclick={() => { open({ kind: "explorer", source: "vault", place: "", path: TRASH_DIR }); onclose(); }}>
            Browse folder
          </button>
        {/if}
        <button type="button" class="icon-btn" aria-label="Close Trash" onclick={onclose}>
          <Icon name="close" size={15} />
        </button>
      </div>
    </header>

    {#if items.length > 3}
      <div class="trash-search">
        <Icon name="search" size={14} />
        <input type="search" placeholder="Filter trashed notes…" aria-label="Filter trashed items" bind:value={query} />
      </div>
    {/if}

    <div class="trash-body">
      {#if loading}
        <p class="empty-msg">Loading trash…</p>
      {:else if items.length === 0}
        <p class="empty-msg">Trash is empty — deleted notes appear here (.kandinsky/trash/)</p>
      {:else if rows.length === 0}
        <p class="empty-msg">No trashed items match “{query}”.</p>
      {:else}
        <ul class="trash-list">
          {#each rows as { entry, depth, stamp, origPath } (entry.path)}
            <li class="trash-row" style:padding-left="{12 + depth * 16}px">
              {#if entry.kind === "dir"}
                <button type="button" class="item-main dir-btn" onclick={() => void toggleDir(entry)} title={origPath}>
                  <span class="chev" class:open={expanded.has(entry.path)}><Icon name="chevron" size={12} /></span>
                  <Icon name={expanded.has(entry.path) ? "folder-open" : "folder"} size={15} />
                  <span class="item-meta">
                    <span class="item-name">{entry.name}</span>
                    <span class="item-path">{trashSubtitle(origPath, stamp)}</span>
                  </span>
                </button>
              {:else}
                <div class="item-main" title={origPath}>
                  <Icon name={fileIcon(entry.path)} size={15} />
                  <span class="item-meta">
                    <span class="item-name">{entry.name}</span>
                    <span class="item-path">{trashSubtitle(origPath, stamp)}</span>
                  </span>
                </div>
              {/if}
              <div class="row-actions">
                {#if entry.kind !== "dir"}
                  <button type="button" class="act-btn" onclick={() => { openPath(entry.path); onclose(); }}>Open</button>
                {/if}
                <button type="button" class="act-btn restore" disabled={busyPath === entry.path} onclick={() => void restore(entry, origPath)}>
                  {busyPath === entry.path ? "Restoring…" : "Restore"}
                </button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </div>
</Dialog>

<style>
  .trash-modal { width: min(560px, 94vw); max-height: 72vh; display: flex; flex-direction: column; background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: 10px; box-shadow: var(--shadow-pop); overflow: hidden; }
  .trash-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; border-bottom: 1px solid var(--border); }
  .trash-title { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; font-size: calc(14px * var(--ui-scale, 1)); color: var(--heading); }
  .count { font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: var(--bg-hover); color: var(--text-muted); }
  .trash-head-actions { display: inline-flex; align-items: center; gap: 6px; }
  .ghost-btn { font-size: 12px; color: var(--text-muted); padding: 4px 8px; border-radius: 5px; border: 1px solid var(--border); }
  .ghost-btn:hover { background: var(--bg-hover); color: var(--text); }
  .trash-search { display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-bottom: 1px solid var(--border); color: var(--text-faint); }
  .trash-search input { flex: 1; background: transparent; border: 0; outline: none; color: var(--text); font-size: 13px; }
  .trash-body { flex: 1; min-height: 0; overflow-y: auto; padding: 6px; }
  .empty-msg { margin: 0; padding: 28px 16px; text-align: center; color: var(--text-muted); font-size: 13px; }
  .trash-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .trash-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 10px 6px 12px; border-radius: 6px; }
  .trash-row:hover { background: var(--bg-hover); }
  .item-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; color: var(--text-muted); text-align: left; }
  .dir-btn { cursor: pointer; }
  .chev { display: inline-flex; color: var(--text-faint); transition: transform .12s ease; }
  .chev.open { transform: rotate(90deg); }
  .item-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .item-name { color: var(--text); font-size: 13px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .item-path { color: var(--text-faint); font-family: var(--font-mono); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row-actions { flex: none; display: inline-flex; align-items: center; gap: 6px; }
  .act-btn { padding: 3px 9px; border-radius: 5px; border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); font-size: 12px; font-weight: 500; }
  .act-btn:hover:not(:disabled) { background: var(--bg-hover); }
  .act-btn.restore { border-color: color-mix(in srgb, var(--accent) 45%, var(--border-strong)); background: var(--accent-soft); color: var(--accent); }
  .act-btn:disabled { opacity: .5; cursor: not-allowed; }
</style>
