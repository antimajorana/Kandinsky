<script lang="ts">
  // The PDF pane's Marks tab: the note's marks (lib/pdf-marks.ts) by page, filtered by kind or #tag; a post-it on a
  // highlight sits under it; a click goes to the mark's place and points it out.
  import { STAMPS, type Mark, type MarkKind } from "../lib/pdf-marks";
  import Icon from "./Icon.svelte";
  let { marks, current, onpick }: { marks: readonly Mark[]; current: number; onpick: (m: Mark, y: number | null) => void } = $props();

  const LABEL: Partial<Record<MarkKind, string>> = {
    highlight: "Highlights", underline: "Underlines", strike: "Struck", "text-box": "Text", postit: "Post-its", ink: "Pen",
    clip: "Clips", stamp: "Stamps", bookmark: "Bookmarks",
  };
  let kind = $state<MarkKind | null>(null), tag = $state<string | null>(null);
  let query = $state(""), selected = $state("");
  const normalize = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
  const terms = $derived(normalize(query).split(" ").filter(Boolean));

  const live = $derived(marks.filter((m) => m.kind !== "deleted"));
  const kinds = $derived([...new Set(live.map((m) => m.kind))]);
  const tags = $derived([...new Set(live.flatMap((m) => m.tags ?? []))].sort());
  // the last mark of a filtered kind or tag gone: its chip goes, and so does the filter (else an empty list, no way out)
  $effect(() => { if (kind && !kinds.some((k) => k === kind)) kind = null; if (tag && !tags.includes(tag)) tag = null; });
  /** A post-it on a passage is listed under it, not on its own (unless filtered for: it is what is asked). */
  const ownerOf = (m: Mark) => (m.kind === "postit" && m.on && live.some((o) => o.id === m.on) ? m.on : null);
  const shown = $derived(live.filter((m) => {
    if ((kind && m.kind !== kind) || (tag && !m.tags?.includes(tag))) return false;
    if (!terms.length) return kind === "postit" || !!tag || !ownerOf(m);
    const text = normalize(`${words(m)} ${(m.tags ?? []).map((tag) => `#${tag}`).join(" ")}`);
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => a.page - b.page));
  const selectedIndex = $derived(shown.findIndex((m) => m.id === selected));
  const pages = $derived([...new Set(shown.map((m) => m.page))].sort((a, b) => a - b));
  const notesOn = (id: string) => terms.length ? [] : live.filter((m) => m.kind === "postit" && m.on === id);

  function pick(mark: Mark): void {
    selected = mark.id;
    onpick(mark, topOf(mark));
  }

  function step(direction: number): void {
    const n = shown.length;
    if (!n) return;
    const i = selectedIndex < 0 ? (direction > 0 ? 0 : n - 1) : (selectedIndex + direction + n) % n;
    pick(shown[i]);
  }

  /** The words a mark shows in the list. */
  function words(m: Mark): string {
    switch (m.kind) {
      case "highlight": case "underline": case "strike": return m.quote?.exact || "(a passage)";
      case "text-box": case "postit": return m.text;
      case "clip": return m.title || "An area";
      case "bookmark": return m.title || `Page ${m.page}`;
      case "stamp": return STAMPS[m.stamp];
      case "ink": return `${m.strokes.length} stroke${m.strokes.length === 1 ? "" : "s"}`;
      default: return "";
    }
  }
  /** Its top in page space, to scroll it into view. */
  function topOf(m: Mark): number | null {
    switch (m.kind) {
      case "highlight": case "underline": case "strike": return m.quads.length ? Math.max(...m.quads.map((q) => q[3])) : null;
      case "text-box": case "clip": return m.rect[3];
      case "postit": case "stamp": return m.at[1];
      default: return null;
    }
  }
</script>

<nav class="marks scroll" aria-label="Marks">
  {#if !live.length}
    <p class="faint empty">Highlights, notes, and bookmarks will appear here as you read.</p>
  {:else}
    <div class="mark-search">
      <Icon name="search" size={14} />
      <input type="search" aria-label="Search marks" placeholder="Search marks" bind:value={query}
        oninput={() => { selected = ""; }}
        onkeydown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); step(e.shiftKey ? -1 : 1); }
          if (e.key === "Escape" && query) { e.preventDefault(); e.stopPropagation(); query = ""; selected = ""; }
        }} />
      {#if terms.length}
        <button type="button" aria-label="Previous matching mark" title="Previous matching mark (Shift+Enter)" disabled={!shown.length} onclick={() => step(-1)}>
          <Icon name="arrow-up" size={14} />
        </button>
        <button type="button" aria-label="Next matching mark" title="Next matching mark (Enter)" disabled={!shown.length} onclick={() => step(1)}>
          <Icon name="arrow-down" size={14} />
        </button>
      {/if}
    </div>
    <div class="filters">
      <button class="chip" class:on={!kind && !tag} aria-pressed={!kind && !tag} onclick={() => { kind = null; tag = null; }}>All {live.length}</button>
      {#each kinds as k (k)}
        <button class="chip" class:on={kind === k} aria-pressed={kind === k} onclick={() => (kind = kind === k ? null : k)}>{LABEL[k] ?? k}</button>
      {/each}
      {#each tags as t (t)}
        <button class="chip tag" class:on={tag === t} aria-pressed={tag === t} onclick={() => (tag = tag === t ? null : t)}>#{t}</button>
      {/each}
    </div>
    {#if terms.length}
      <p class="search-count" role="status">{shown.length ? `${selectedIndex >= 0 ? `${selectedIndex + 1} of ` : ""}${shown.length} ${shown.length === 1 ? "match" : "matches"}` : "No matching marks"}</p>
    {:else if !shown.length}
      <p class="faint empty">No marks match these filters.</p>
    {/if}
    {#each pages as p (p)}
      <div class="page-head" class:current={p === current}>Page {p}</div>
      {#each shown.filter((m) => m.page === p) as m (m.id)}
        <button class="mark" data-kind={m.kind} aria-current={selected === m.id ? "true" : undefined} onclick={() => pick(m)}>
          <span class="dot" style:background={m.color ?? "#FFE066"}></span>
          <span class="words" class:struck={m.kind === "strike"} class:under={m.kind === "underline"}>{words(m)}</span>
        </button>
        {#each notesOn(m.id) as n (n.id)}
          <button class="mark note" data-kind="postit" aria-current={selected === n.id ? "true" : undefined} onclick={() => pick(n)}><span class="words">{words(n)}</span></button>
        {/each}
      {/each}
    {/each}
  {/if}
</nav>

<style>
  .marks { min-height: 0; overflow: auto; padding: 4px 6px 8px; font-size: calc(12.5px * var(--ui-scale, 1)); }
  .empty { padding: 6px; line-height: 1.45; }
  .mark-search {
    display: flex; align-items: center; gap: 5px; padding: 0 4px 0 7px; margin: 0 3px 8px;
    min-height: 30px; border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-muted);
  }
  .mark-search:focus-within { border-color: var(--reader-green); }
  .mark-search input { flex: 1; min-width: 0; width: 0; border: 0; outline: 0; padding: 0; color: var(--text); background: transparent; font: inherit; }
  .mark-search button { display: grid; place-items: center; flex: none; width: 24px; height: 24px; border-radius: var(--radius-sm); color: var(--text-muted); }
  .mark-search button:hover { background: var(--bg-hover); }
  .mark-search button:disabled { opacity: .4; }
  .search-count { margin: 6px 8px; color: var(--text-muted); }
  .filters { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px 4px 8px; border-bottom: 1px solid var(--border); margin-bottom: 4px; }
  .chip { padding: 3px 8px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-muted); font-size: 0.92em; overflow-wrap: anywhere; }
  .chip.on { background: var(--reader-wash); color: var(--reader-green); border-color: transparent; }
  .chip.tag { color: var(--reader-green); }
  .page-head { padding: 10px 8px 4px; color: var(--text-muted); font: 500 1.23em var(--reader-serif); letter-spacing: -.02em; }
  .page-head.current { color: var(--reader-green); }
  .mark { display: flex; gap: 8px; align-items: baseline; width: 100%; text-align: left; padding: 6px 8px; color: var(--text); border-radius: var(--radius-sm); }
  .mark:hover, .mark[aria-current="true"] { background: var(--bg-hover); }
  .mark.note { padding-left: 30px; color: var(--text-muted); }
  .mark.note::before { content: "↳"; color: var(--text-faint); }
  .dot { width: 9px; height: 9px; border-radius: 2px; flex: none; transform: translateY(1px); }
  .words { overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; line-height: 1.4; }
  .struck { text-decoration: line-through; }
  .under { text-decoration: underline; }
</style>
