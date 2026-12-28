<script lang="ts">
  import { tick } from "svelte";
  import Icon from "../Icon.svelte";
  import { isAgentFile } from "../../lib/agent-files";
  import { api } from "../../lib/api";
  import { isBookkeeping } from "../../lib/bus";
  import { fuzzy } from "../../lib/fuzzy";
  import type { LinkTarget } from "../../lib/gen/LinkTarget";
  import { fileIcon } from "../../lib/panes";
  import { basename, shownName } from "../../lib/paths";
  import { onVaultChange, vaultFiles, vaultReady } from "../../lib/vault";

  let { paths, exclude = [], onpick, onclose }: {
    paths?: string[];
    exclude?: string[];
    onpick: (path: string) => void;
    onclose: () => void;
  } = $props();

  const id = $props.id();
  const limit = 30;
  let files = $state<string[]>([]);
  let ready = $state(false);
  let search = $state("");
  let query = $derived(search.trim());
  let titles = $state<{ query: string; targets: LinkTarget[] }>({ query: "", targets: [] });
  let active = $state<string>();
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLUListElement>();

  $effect(() => {
    if (paths !== undefined) return;
    let live = true;
    const update = () => { files = [...vaultFiles()]; ready = true; };
    const off = onVaultChange(update);
    void vaultReady().then(() => { if (live) update(); });
    return () => { live = false; off(); };
  });

  $effect(() => { if (input) void tick().then(() => input?.focus({ preventScroll: true })); });

  // The vault index supplies filenames immediately. Search the core's note titles and aliases as well.
  $effect(() => {
    const q = query;
    if (!q) return;
    let live = true;
    const timer = setTimeout(() => {
      void api.linkTargets(q).then((targets) => { if (live) titles = { query: q, targets }; }, () => {});
    }, 140);
    return () => { live = false; clearTimeout(timer); };
  });

  const candidates = $derived.by(() => {
    const omitted = new Set(exclude);
    return [...new Set(paths ?? files)]
      .filter((path) => !omitted.has(path) && !isBookkeeping(path) && (paths !== undefined || !isAgentFile(path)))
      .map((path) => ({ path, name: shownName(path), filename: basename(path) }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
  });

  const results = $derived.by(() => {
    if (!query) return { rows: candidates.slice(0, limit), count: candidates.length };
    const found = new Map((titles.query === query ? titles.targets : []).map((t) => [t.path, t]));
    const ranked = candidates.flatMap((item) => {
      const target = found.get(item.path);
      const byName = fuzzy(query, item.filename);
      const byPath = fuzzy(query, item.path);
      const score = Math.max(byName ? byName.score + 50 : -Infinity, byPath?.score ?? -Infinity, target ? 900 : -Infinity);
      return Number.isFinite(score) ? [{ path: item.path, name: target?.title || target?.alias || item.name, score }] : [];
    });
    ranked.sort((a, b) => b.score - a.score);
    return { rows: ranked.slice(0, limit), count: ranked.length };
  });

  const activeIndex = $derived(results.rows.findIndex((r) => r.path === active));

  function onkey(e: KeyboardEvent) {
    if (e.isComposing) return;
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onclose();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = results.rows.length;
      if (!n) return;
      const next = e.key === "ArrowDown" ? (activeIndex + 1) % n : activeIndex < 0 ? n - 1 : (activeIndex - 1 + n) % n;
      active = results.rows[next].path;
      void tick().then(() => list?.children[activeIndex]?.scrollIntoView({ block: "nearest" }));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const row = results.rows[activeIndex >= 0 ? activeIndex : 0];
      if (row) onpick(row.path);
    }
  }
</script>

<div class="record-picker">
  <div class="search">
    <Icon name="search" size={14} />
    <input bind:this={input} bind:value={search} oninput={() => { active = undefined; if (list) list.scrollTop = 0; }}
      aria-label="Search files" placeholder="Search files…" autocomplete="off" spellcheck="false"
      role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-files`}
      aria-activedescendant={activeIndex < 0 ? undefined : `${id}-file-${activeIndex}`} onkeydown={onkey} />
    <button type="button" class="close" aria-label="Close file picker" onmousedown={(e) => e.preventDefault()} onclick={onclose}
      onkeydown={(e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); onclose(); } }}>
      <Icon name="close" size={14} />
    </button>
  </div>
  <ul id={`${id}-files`} role="listbox" aria-label="Files" bind:this={list}>
    {#each results.rows as row, i (row.path)}
      <li role="presentation">
        <button type="button" role="option" id={`${id}-file-${i}`} aria-selected={i === activeIndex} tabindex="-1"
          title={row.path} onmousedown={(e) => e.preventDefault()} onclick={() => onpick(row.path)}>
          <Icon name={fileIcon(row.path)} size={16} />
          <span class="identity"><span class="name">{row.name}</span><span class="path">{row.path}</span></span>
        </button>
      </li>
    {/each}
  </ul>
  {#if !results.count}
    <div class="info" role="status">{paths === undefined && !ready ? "Loading files…" : query ? "No matching files" : "No files available"}</div>
  {:else if results.count > limit}
    <div class="info" role="status">Showing {limit} of {results.count} files. Refine your search.</div>
  {/if}
</div>

<style>
  .record-picker { display: flex; flex-direction: column; min-width: 0; max-height: inherit; background: var(--bg-elev); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); }
  .search { display: flex; align-items: center; flex: none; gap: 7px; padding: 5px 7px; color: var(--text-muted); border-bottom: 1px solid var(--border); }
  input { flex: 1; min-width: 0; padding: 4px; background: transparent; color: var(--text); font: inherit; }
  input:focus-visible { outline-offset: -1px; border-radius: var(--radius-sm); }
  .close { display: grid; place-items: center; flex: none; width: 25px; height: 25px; color: var(--text-muted); border-radius: var(--radius-sm); }
  .close:hover { background: var(--bg-hover); color: var(--text); }
  ul { min-height: 0; max-height: min(250px, 42vh); margin: 0; padding: 3px; list-style: none; overflow: auto; overscroll-behavior: contain; }
  ul:empty { padding: 0; }
  [role="option"] { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 7px; text-align: left; color: var(--text); border-radius: var(--radius-sm); }
  [role="option"]:hover, [role="option"][aria-selected="true"] { background: var(--accent-soft); }
  [role="option"] :global(.icon) { color: var(--text-muted); flex: none; }
  .identity { display: grid; gap: 1px; min-width: 0; }
  .name, .path { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .path, .info { color: var(--text-muted); font-size: .88em; }
  .info { flex: none; padding: 5px 8px 7px; }
</style>
