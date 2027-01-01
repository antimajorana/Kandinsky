<script lang="ts">
  // Read-only rendered markdown (markdown-it + KaTeX) with local images and wikilinks wired up.
  import { hydrateRendered } from "../lib/hydrate";
  import { errText } from "../lib/text";
  import { renderMarkdown, stripFrontmatter } from "../lib/markdown";
  import { onHighlightLanguage } from "../lib/highlight";
  import { onRendererArrived } from "../lib/lazy-render";
  import { markLogEntries } from "../lib/log-entries";
  import { followRenderedLink } from "../lib/rendered-links";
  import { onVaultChange, vaultReady } from "../lib/vault";
  import { api } from "../lib/api";
  import { toast } from "../lib/state.svelte";

  // tickable: its to-dos can be ticked in `path` (a click, like the editor's checkbox); `hidden`:
  // how many lines of the file come before `text` (a header the view leaves out), to find the line
  /** `compact`: embeds as cards, not viewers (a card on Home). `log`: `HH:MM` items drawn as a day's log (log-entries.ts). */
  let { text, path = "", class: cls = "", tickable = false, hidden = 0, compact = false, log = false }: {
    text: string; path?: string; class?: string; tickable?: boolean | ((line: number) => Promise<void>); hidden?: number; compact?: boolean; log?: boolean;
  } = $props();
  const dir = $derived(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
  // re-render when the file list changes: embeds and unresolved-link styling depend on it
  let vaultTick = $state(0);
  // hydrate only once the file index is in: before it, embeds resolve to a guess beside the note (a 404)
  let listed = $state(false);
  $effect(() => { void vaultReady().then(() => (listed = true)); return onVaultChange(() => vaultTick++); });
  $effect(() => onHighlightLanguage(() => vaultTick++)); // a fence's language arrived: drawn highlighted
  $effect(() => onRendererArrived(() => vaultTick++)); // KaTeX arrived: redraw pending formulas
  const html = $derived((void vaultTick, renderMarkdown(stripFrontmatter(text), { dir })));
  let el: HTMLDivElement;

  $effect(() => {
    void html;
    if (el && tickable && path) el.querySelectorAll<HTMLInputElement>("input.task-checkbox:not(:checked)").forEach((b) => {
      b.disabled = false;
      b.title = "Tick it";
      const task = b.parentElement?.textContent?.trim().split("\n")[0];
      if (task) b.setAttribute("aria-label", `Mark done: ${task}`);
    });
    if (el && log) markLogEntries(el);
    if (!el || !listed) return;
    return hydrateRendered(el, path, { compact, exprText: text }); // undone on a re-render and when the view goes, not while its tab is hidden
  });

  function onclick(e: MouseEvent) {
    const box = (e.target as HTMLElement).closest<HTMLInputElement>("input.task-checkbox");
    if (box && tickable && path && !box.disabled) {
      e.preventDefault(); // the file says when it is done: the view redraws from it
      const front = text.split("\n").length - stripFrontmatter(text).split("\n").length;
      const line = Number(box.dataset.line) + 1 + hidden + front;
      box.disabled = true;
      const save = typeof tickable === "function" ? tickable(line) : api.tickTask(path, line);
      void save.catch((err) => { box.disabled = false; toast("Could not tick it", errText(err), "error"); });
      return;
    }
    const eqLink = (e.target as HTMLElement).closest<HTMLElement>("[data-eqref]");
    if (eqLink && el && !e.ctrlKey && !e.metaKey) {
      const id = eqLink.dataset.eqref ?? "";
      const targetEl = id ? el.querySelector<HTMLElement>(`[data-eq-id="${CSS.escape(id)}"]`) : null;
      if (targetEl) {
        e.preventDefault();
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    followLink(e, false);
  }
  const followLink = (e: MouseEvent, beside: boolean) => followRenderedLink(e, path, beside);
  const onauxclick = (e: MouseEvent) => { if (e.button === 1) followLink(e, true); };
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="markdown {cls}" data-note={path || undefined} bind:this={el} {onclick} {onauxclick}>{@html html}</div>
