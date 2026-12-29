<script lang="ts">
  // Keep New in the header so the last line of a note or form is always reachable.
  import { onDestroy } from "svelte";
  import { canNavigate, navigate } from "../lib/dock";
  import { openPalette } from "../lib/palette.svelte";
  import { phone } from "../lib/phone.svelte";
  import { activate, tabOrder, tabs } from "../lib/tabs.svelte";
  import { allApps } from "../lib/apps.svelte";
  import Icon from "./Icon.svelte";

  // an open app (Home, Library…) is not among the groups' tabs: named as its tile in the bar is
  const tab = $derived([...tabs.groups.flatMap((g) => g.tabs), ...tabs.apps].find((t) => t.active) ?? null);
  // Daybook and Bases own their actions. Only panes with a hidden header need a reveal button.
  const tools = $derived(tab && tab.id !== phone.daybook && ["page", "editor"].includes(tab.kind));
  let toolsFor = $state("");
  $effect(() => { if (toolsFor !== tabs.active) toolsFor = ""; });
  const shown = $derived(tab && { title: allApps().find((a) => a.ids.includes(tab.id))?.title ?? tab.title });
  // read again when the active tab changes, so Back is shown only when it goes somewhere
  const back = $derived(shown ? canNavigate(-1) : false);

  // a sideways swipe on the bar shows the next / previous tab (the app's top bar does the same: KandinskyActivity)
  let from: { x: number; y: number } | null = null;
  function swiped(e: TouchEvent): void {
    const t = e.changedTouches[0];
    if (!from || !t) return;
    const dx = t.clientX - from.x, dy = t.clientY - from.y;
    from = null;
    if (Math.abs(dx) < 48 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    const ids = tabOrder(), at = tabs.active ? ids.indexOf(tabs.active) : -1;
    const next = ids[at + (dx < 0 ? 1 : -1)]; // no wrapping: the ends are ends
    if (next) activate(next);
  }

  // the "+", as the phone app's: a tap is New… (a note, a drawing…), a long press is capture
  let held = 0, long = false;
  const newThing = () => void import("../lib/new-thing").then((m) => m.newThing());
  function press(): void { long = false; held = window.setTimeout(() => { long = true; openPalette("capture"); }, 500); }
  function release(): void { clearTimeout(held); }
  onDestroy(release);
  function tap(): void { if (!long) newThing(); long = false; }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -- the swipe is a touch shortcut; the tabs sheet does the same -->
<header class="phone-top" class:quiet={tools && toolsFor !== tab?.id} ontouchstart={(e) => (from = { x: e.touches[0].clientX, y: e.touches[0].clientY })} ontouchend={swiped}>
  <button class="back" class:hidden={!back} aria-label="Back" onclick={() => navigate(-1)}><Icon name="chevron" size={20} /></button>
  <span class="title">{shown?.title ?? "Kandinsky"}</span>
  {#if tools && tab}
    <button class="tools" aria-label="Page tools" aria-expanded={toolsFor === tab.id}
      onclick={() => { toolsFor = toolsFor ? "" : tab?.id ?? ""; }}><Icon name="more" size={19}/></button>
  {/if}
  <button class="new" aria-label="New…" title="New… · hold: capture" onpointerdown={press} onpointerup={release} onpointerleave={release} onpointercancel={release}
  oncontextmenu={(e) => e.preventDefault()} onclick={tap}><Icon name="plus" size={21} /></button>
</header>

<style>
  .phone-top { flex: none; display: flex; align-items: center; gap: 4px; height: 52px; padding: 0 8px; background: var(--bg); border-bottom: 1px solid var(--border); }
  .back { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 22px; color: var(--text); transform: rotate(180deg); }
  .back:active { background: var(--bg-hover); }
  .hidden { display: none; }
  .hidden + .title { padding-left: 9px; }
  .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 500 calc(19px * var(--ui-scale, 1))/1.25 var(--journal-serif); letter-spacing: -.02em; color: var(--heading); }
  .new { width: 44px; height: 44px; display: grid; place-items: center; color: var(--accent-strong); background: var(--accent-soft); border-radius: var(--radius-lg); }
  .tools { display: grid; place-items: center; width: 44px; height: 44px; transform: rotate(90deg); }
  .tools[aria-expanded=true] { color: var(--accent-strong); }
  .quiet ~ :global(.main .kandinsky-pane-topbar), .quiet ~ :global(.main .note-hero .hero-row) { display: none; }
  .quiet ~ :global(.main .page-scroll .inner) { padding-top: 20px; }
  .new:active { background: var(--accent-sel); }
</style>
