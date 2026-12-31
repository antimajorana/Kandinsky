<script lang="ts">
  // The `captures` block (docs/design/DESIGN-capture-triage.md): every capture — a line of a day's log, a note of the
  // inbox — by day, with what became of it, and the answers that triage it. Each answer is written into the capture's
  // own file by the core (`POST /api/captures/triage`); this only lists and asks.
  //   type: captures
  //   show: open        # open (default: still to triage) | tasks | all
  // By keyboard, from the moment it opens (the first row takes the keys unless a text has them): j/k (or ↑/↓) move,
  // g/G (Home/End) first and last, h/l (←/→) or 1 2 3 the tabs, t task, f file, c catalogue (when a plugin provides the
  // catalog: it files the capture as its note — a link, an ISBN, a DOI — and the capture links to it), w download (a
  // link to a PDF, an EPUB…: the file kept with its note, through the catalog), d dismiss, x done, u reopen, Delete
  // deletes (the line and its lines under it to `.kandinsky/trash/`), Enter opens; its pictures show under it (Ctrl: large);
  // the focus stays in place as triaged rows leave the list, so a run of keys clears it.
  import { onMount, tick } from "svelte";
  import { listVault, resolveLink } from "../../lib/vault";
  import { installImagePeek } from "../../lib/image-peek";
  import { thumbUrl } from "../../lib/raw";
  import { reloadOnChange } from "../../lib/reload-on-change";
  import { parse as parseYaml } from "yaml";
  import { api } from "../../lib/api";
  import { openPath } from "../../lib/dock";
  import { renderInlineMarkdown } from "../../lib/markdown";
  import { pick } from "../../lib/palette.svelte";
  import { openQuickCapture } from "../../lib/quick-capture.svelte";
  import EmptyState from "../EmptyState.svelte";
  import { dirOf, shownName, shownPath } from "../../lib/paths";
  import { followRenderedLink } from "../../lib/rendered-links";
  import { settings } from "../../lib/settings.svelte";
  import { pluginOn, plugins } from "../../lib/plugin-registry.svelte";
  import { toast } from "../../lib/state.svelte";
  import { errText } from "../../lib/text";
  import Icon from "../Icon.svelte";
  import LooseNotes from "./LooseNotes.svelte";
  import type { CaptureItem } from "../../lib/gen/CaptureItem";
  import type { CaptureState } from "../../lib/gen/CaptureState";
  import type { TriageAction } from "../../lib/gen/TriageAction";
  import type { IconName } from "../../lib/panes";

  type Show = "open" | "tasks" | "all" | "links";
  let { src = "" }: { src?: string } = $props();
  const options = $derived.by((): { inbox?: boolean; show?: string } => {
    try { return parseYaml(src) ?? {}; } catch { return {}; }
  });
  const inbox = $derived(options.inbox === true);
  const asked = $derived<Show>(options.show === "tasks" || options.show === "all" ? options.show : "open");
  let chosen = $state<Show | null>(null);
  const show = $derived(chosen ?? asked);

  let items = $state<CaptureItem[]>([]);
  let open = $state(0);
  let error = $state("");
  let loaded = $state(false);
  let busy = $state(new Set<string>());

  const SHOWN: Record<Show, (c: CaptureItem) => boolean> = {
    open: c => c.state === "open", tasks: c => c.state === "task", all: () => true,
    links: c => /https?:\/\/|\[\[[^\]]+\]\]|\]\([^)]*\)/i.test(c.text),
  };
  const shown = $derived(items.filter(SHOWN[show]));
  const tasks = $derived(items.filter(SHOWN.tasks).length);
  const byDay = $derived.by(() => {
    const out: { day: string; rows: CaptureItem[] }[] = [];
    for (const c of shown) (out.at(-1)?.day === c.day ? out.at(-1)! : (out.push({ day: c.day, rows: [] }), out.at(-1)!)).rows.push(c);
    return out;
  });

  const key = (c: CaptureItem) => `${c.path}:${c.line}`;
  const indexOf = $derived(new Map(shown.map((c, i) => [key(c), i])));
  let at = $state(0); // the row the keys act on (the one in the Tab order)
  let list = $state<HTMLElement>();
  const dayLabel = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Undated");
  const STATE: Record<CaptureState, { label: string; icon: IconName | null }> = {
    open: { label: "To review", icon: null }, task: { label: "Task", icon: null }, done: { label: "Done", icon: "check" },
    filed: { label: "Filed", icon: "arrow-right" }, dismissed: { label: "Dismissed", icon: "minus" },
  };

  let request = 0;
  async function load() {
    // A watcher refresh can finish after a later triage or retry.
    const id = ++request;
    try {
      const l = await api.captures();
      if (request !== id) return;
      items = l.items;
      open = l.open;
      error = "";
    } catch (e) {
      if (request !== id) return;
      error = errText(e);
    }
    const first = !loaded;
    loaded = true;
    if (first && !error) void takeKeys();
  }
  /** Opened: the first row has the keys at once — unless something is being typed elsewhere (a layout restored). */
  async function takeKeys() {
    const a = document.activeElement as HTMLElement | null;
    if (a && a !== document.body && a.closest("input, textarea, [contenteditable], .cm-editor") && !section?.contains(a)) return;
    await focusAt(at);
  }
  const tabs = $derived.by(() => {
    const filters: [Show, string, number][] = [["open", "To review", open], ["tasks", "Tasks", tasks], ["all", "All", items.length]];
    if (inbox) filters.push(["links", "Links", items.filter(SHOWN.links).length]);
    return filters;
  });
  /** Another tab of the list; the keys stay on its first row. */
  async function showTab(s: Show) {
    chosen = s;
    at = 0;
    await focusAt(0);
  }
  let section = $state<HTMLElement>();
  onMount(() => {
    installImagePeek();
    void load();
    return reloadOnChange(() => void load(), { wait: 400, wants: (p) => p.endsWith(".md") });
  });

  /** Moves the keys' row to `i` (clamped) and focuses it. */
  async function focusAt(i: number) {
    at = Math.max(0, Math.min(i, shown.length - 1));
    await tick();
    // On an empty tab, keep the keys on the selected filter so arrow navigation still works.
    (list?.querySelector<HTMLElement>(`[data-i="${at}"]`) ?? section?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? section)?.focus();
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, [contenteditable], [data-loose-notes]")) return;
    const k = e.key;
    if ((e.target as HTMLElement).matches('[role="tab"]')) {
      const active = tabs.findIndex(([s]) => s === show);
      const next = k === "Home" ? 0 : k === "End" ? tabs.length - 1 :
        k === "ArrowRight" ? (active + 1) % tabs.length : k === "ArrowLeft" ? (active + tabs.length - 1) % tabs.length : -1;
      if (next >= 0) {
        e.preventDefault();
        chosen = tabs[next][0];
        at = 0;
        section?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
        return;
      }
    }
    // the tabs work on an empty list too
    const tab = tabs.findIndex(([s]) => s === show), to = k === "h" || k === "ArrowLeft" ? tab - 1 : k === "l" || k === "ArrowRight" ? tab + 1 : "1234".indexOf(k);
    if (to >= 0 && to < tabs.length && (k === "h" || k === "l" || k.startsWith("Arrow") || "1234".includes(k))) { e.preventDefault(); void showTab(tabs[to][0]); return; }
    if ((e.target as HTMLElement).closest("button")) return;
    const c = shown[at];
    if (!c) return;
    // A held shortcut must not apply to the next capture when the current one leaves the list.
    if (e.repeat && ["t", "f", "c", "w", "d", "x", "u", "Delete"].includes(k)) { e.preventDefault(); return; }
    const can = { open: c.state === "open", live: c.state === "open" || c.state === "task" };
    if (k === "g" || k === "Home") void focusAt(0);
    else if (k === "G" || k === "End") void focusAt(shown.length - 1);
    else if (k === "j" || k === "ArrowDown") void focusAt(at + 1);
    else if (k === "k" || k === "ArrowUp") void focusAt(at - 1);
    else if (k === "Enter") openPath(c.path, c.line || undefined);
    else if (k === "t" && can.open) void triage(c, { kind: "task" }, true);
    else if (k === "f" && can.live) fileInto(c);
    else if (k === "c" && can.live && catalog) void catalogue(c);
    else if (k === "w" && can.live && catalog && isFileLink(c)) void download(c);
    else if (k === "d" && can.live) void triage(c, { kind: "dismiss" }, true);
    else if (k === "x" && c.state === "task") void triage(c, { kind: "done" }, true);
    else if (k === "u" && !can.live) void triage(c, { kind: "reopen" }, true);
    else if (k === "Delete") void triage(c, { kind: "delete" }, true);
    else return;
    e.preventDefault();
  }

  async function refreshAfterAction(c: CaptureItem) {
    // The old row stays interactive until its refreshed state arrives, even after the write succeeds.
    try { await load(); }
    finally {
      busy.delete(key(c));
      busy = new Set(busy);
    }
  }

  async function triage(c: CaptureItem, action: TriageAction, byKey = false) {
    if (busy.has(key(c))) return;
    busy = new Set(busy).add(key(c));
    try {
      await api.triageCapture({ path: c.path, line: c.line, source: c.source, action });
      if (action.kind === "delete") toast("Capture deleted", "Kept in the vault's .kandinsky/trash/.");
    }
    catch (e) { toast("Could not update this capture", /409/.test(String(e)) ? "The line changed since it was listed — shown again as it is now." : errText(e), "error"); }
    await refreshAfterAction(c);
    if (byKey) await focusAt(at); // the next capture has moved into this place
  }
  /** The plugin that files things as their notes (`provides = ["catalog"]`), asked by role, never by id. */
  const catalog = $derived(plugins.list.find((p) => p.provides.includes("catalog") && pluginOn(p)) ?? null);
  /** "Catalogue": the catalog's own `add` files the capture (what it is, its metadata, its note in its library), then
   *  the capture links to that note — the same filing a capture hook does, asked for here. */
  const catalogue = (c: CaptureItem) => byCatalog(c, "add", "Catalogued", "Could not catalogue the capture");
  /** "Download": the file a captured link points to (a PDF, an EPUB…) kept in the catalog's documents folder with its
   *  note (or a book's, by the ISBN in it), whichever plugin would otherwise claim the link — the path a link to a file
   *  takes in a vault no catalog plugin claims it in. */
  const download = (c: CaptureItem) => byCatalog(c, "download", "Downloaded", "Could not download the file");
  /** A link to a file a person reads, by its address's extension: the ones the catalog's `download` keeps, asked of it
   *  once (its `document_types`, the engine's own list) — this only says when to offer "Download". */
  let documentLink = $state<RegExp | null>(null);
  $effect(() => {
    const id = catalog?.id;
    if (!id) { documentLink = null; return; }
    let live = true, timer: ReturnType<typeof setTimeout> | undefined;
    // asked again a few times when it fails: the catalog's helper may still be starting (a vault just opened, the
    // plugin just updated); an older catalog without the tool keeps failing, and no Download is offered
    const ask = (tries: number) => void api.pluginTool(id, "document_types", {}).then((exts) => {
      if (!live) return;
      const list = Array.isArray(exts) ? exts.filter((e): e is string => typeof e === "string" && /^[a-z0-9]+$/i.test(e)) : [];
      // brackets may sit inside the address (`Group%20Theory%20(2010).pdf`); one after the extension ends it
      documentLink = list.length ? new RegExp(`https?://[^\\s<>"'\\]]+\\.(?:${list.join("|")})(?=[?#\\s)\\]>"]|$)`, "i") : null;
    }, () => {
      if (!live) return;
      documentLink = null;
      if (tries < 4) timer = setTimeout(() => ask(tries + 1), 1000 * 2 ** tries);
    });
    ask(0);
    return () => { live = false; clearTimeout(timer); };
  });
  const isFileLink = (c: CaptureItem) => !!documentLink?.test(c.text);
  /** One of the catalog's tools on the capture's text, then the capture linked to the note it made; the note (with
   *  Open) or the catalog's reason shown. */
  async function byCatalog(c: CaptureItem, tool: "add" | "download", done: string, failed: string) {
    if (!catalog || busy.has(key(c))) return;
    busy = new Set(busy).add(key(c));
    try {
      const r = (await api.pluginTool(catalog.id, tool, { text: c.text })) as { path?: string; file?: string; error?: string };
      if (!r?.path) throw new Error(r?.error ?? "the catalog found nothing to file in it");
      await api.triageCapture({ path: c.path, line: c.line, source: c.source, action: { kind: "link", note: r.path } });
      toast(done, r.file ? `${shownName(r.path)} · ${shownPath(r.file)}` : shownName(r.path), "success", 4500, { label: "Open", run: () => openPath(r.path!) });
    } catch (e) { toast(failed, /409/.test(String(e)) ? "The line changed since it was listed — shown again as it is now." : errText(e), "error"); }
    await refreshAfterAction(c);
  }
  /** "File into…": an existing note, or a new one named as typed (in the notes folder). */
  function fileInto(c: CaptureItem) {
    if (busy.has(key(c))) return;
    const dir = (settings.config?.notes.dir ?? "notes").replace(/\/+$/, "");
    pick({
      placeholder: `File “${c.text.slice(0, 60)}” into…`, tag: "Note", icon: "file-text",
      items: async () => (await listVault()).filter((p) => /\.md$/i.test(p) && p !== c.path).map((p) => ({ value: p, title: shownName(p), detail: shownPath(p) })),
      typed: (t) => `New note “${t}”`,
      onpick: (v, isNew) => triage(c, { kind: "file", note: isNew ? `${dir ? `${dir}/` : ""}${v.replace(/\.md$/i, "")}.md` : v }),
    });
  }
  /** A picture's vault path, from the capture's folder as its link is written; null when it names nothing (yet). */
  const pictureAt = (c: CaptureItem, target: string) => resolveLink(target, dirOf(c.path));
  const where = (c: CaptureItem) => (c.kind === "note" ? `Open ${c.path}` : `Open ${c.path} at line ${c.line}`);
  function onTextClick(e: MouseEvent, c: CaptureItem) {
    if (followRenderedLink(e, c.path, e.button === 1)) return;
    if ((e.target as HTMLElement).closest("a")) return;
    openPath(c.path, c.line || undefined);
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="captures" aria-label={inbox ? "Inbox" : "Captures"} data-testid="captures" tabindex="-1" {onkeydown} bind:this={section}>
  {#if inbox}<LooseNotes/>{/if}
  <header>
    <span class="label">Captures</span>
    {#if inbox && shown.length}<button class="link" onclick={() => openQuickCapture()}>+ Capture</button>{/if}
    <div class="tabs kandinsky-seg" role="tablist" aria-label="Which captures">
      {#each tabs as [s, label, n] (s)}
        <button role="tab" tabindex={show === s ? 0 : -1} class:on={show === s} aria-selected={show === s} onclick={() => void showTab(s)}>{label}<span class="n">{n}</span></button>
      {/each}
    </div>
  </header>
  {#if error}
    <div class="kandinsky-notice error" role="alert">
      <strong>Couldn’t load captures</strong>
      {error}
      <button type="button" class="kandinsky-btn" onclick={() => { error = ""; loaded = false; void load(); }}>Try again</button>
    </div>
  {:else if !loaded}
    <p class="kandinsky-loading" role="status">Loading captures…</p>
  {:else if !shown.length}
    <EmptyState compact icon="inbox"
      title={show === "tasks" ? "No open tasks" : show === "links" ? "No saved links" : show === "open" && items.length ? "All caught up" : "No captures yet"}
      reason={show === "links" ? "Capture a web address or a note link to see it here." : show === "tasks" ? "Turn a capture into a task to track it here." : "Save an idea, link or task now and organize it later."}
      actionLabel="Quick capture" onAction={() => openQuickCapture()} />
  {:else}
    <p class="keys" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> move · <kbd>h</kbd><kbd>l</kbd> tabs · <kbd>t</kbd> task · <kbd>f</kbd> file · {#if catalog}<kbd>c</kbd> catalogue · <kbd>w</kbd> download a file link · {/if}<kbd>d</kbd> dismiss · <kbd>x</kbd> done · <kbd>u</kbd> reopen · <kbd>Del</kbd> delete · <kbd>Enter</kbd> open</p>
    <div class="list" bind:this={list}>
    {#each byDay as g (g.day)}
      <h3 class="day">{dayLabel(g.day)}</h3>
      <ul>
        {#each g.rows as c (key(c))}
          {@const i = indexOf.get(key(c)) ?? 0}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (the row is the list's keys' target: j/k, t, f, d) -->
          <li class="row st-{c.state}" class:busy={busy.has(key(c))} aria-busy={busy.has(key(c))} data-state={c.state} data-i={i} tabindex={i === Math.min(at, shown.length - 1) ? 0 : -1}
            onfocus={(e) => { if (e.target === e.currentTarget) at = i; }}>
            <span class="time">{c.time ?? ""}</span>
            <span class="mark" title={STATE[c.state].label}>
              {#if c.state === "task"}<button class="box" aria-label="Mark done: {c.text}" title="Done" onclick={() => triage(c, { kind: "done" })}></button>
              {:else if STATE[c.state].icon}<Icon name={STATE[c.state].icon!} size={13} />
              {:else}<span class="dot"></span>{/if}
            </span>
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <span class="text" title={where(c)} onclick={(e) => onTextClick(e, c)}>
              {#if c.kind === "note"}<Icon name="inbox" size={12} />{/if}
              {@html renderInlineMarkdown(c.text)}
              {#if c.filed}<span class="filed">→ {c.filed}</span>{/if}
            </span>
            {#if c.pictures.length}
              <span class="pics">
                {#each c.pictures as t (t)}
                  {@const at = pictureAt(c, t)}
                  {#if at}<button class="pic" title="Open {t} (Ctrl over it: large)" onclick={() => openPath(at)}>{#await thumbUrl(at, 320) then src}<img {src} alt={t} data-peek={at} />{/await}</button>{/if}
                {/each}
              </span>
            {/if}
            <span class="acts">
              {#if c.state === "open"}
                <button class="act" onclick={() => triage(c, { kind: "task" })} title="Make it a to-do (- [ ])"><Icon name="list-todo" size={13} />Task</button>
              {/if}
              {#if c.state === "open" || c.state === "task"}
                {#if catalog}<button class="act" onclick={() => catalogue(c)} title="File it as its note in its library (a link, an ISBN, a DOI…), and link it from here (c)"><Icon name="grid" size={13} />Catalogue</button>{/if}
                {#if catalog && isFileLink(c)}<button class="act" onclick={() => download(c)} title="Download the file it links to into the documents folder, with its note, and link it from here (w)"><Icon name="download" size={13} />Download</button>{/if}
                <button class="act" onclick={() => fileInto(c)} title="Add it to a note, and link it from here"><Icon name="arrow-right" size={13} />File…</button>
                <button class="act" onclick={() => triage(c, { kind: "dismiss" })} title="Seen; nothing to do ([-])"><Icon name="close" size={13} />Dismiss</button>
              {:else}
                <button class="act" onclick={() => triage(c, { kind: "reopen" })} title="Return this capture to the review list"><Icon name="undo" size={13} />Reopen</button>
              {/if}
              <button class="act del" onclick={() => triage(c, { kind: "delete" })} title="Delete it: out of the log, kept in .kandinsky/trash/ (Delete)" aria-label="Delete: {c.text}"><Icon name="trash" size={13} /></button>
            </span>
          </li>
        {/each}
      </ul>
    {/each}
    </div>
  {/if}
</section>

<style>
  .captures { display: flex; flex-direction: column; gap: 2px; font-size: calc(14px * var(--ui-scale, 1)); container-type: inline-size; }
  header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
  .label { font-size: calc(11px * var(--ui-scale, 1)); font-weight: 600; letter-spacing: .07em; text-transform: uppercase; color: var(--text-muted); }
  .tabs { margin-left: auto; flex-wrap: wrap; }
  .n { font-variant-numeric: tabular-nums; color: var(--text-faint); font-size: .92em; }
  .day { margin: 10px 0 2px; font-size: calc(12px * var(--ui-scale, 1)); font-weight: 600; color: var(--text-muted); letter-spacing: .02em; }
  ul { list-style: none; margin: 0; padding: 0; }
  /* one grid for every capture: time | marker | text | answers — a task's box sits where a note's dot does */
  .row { display: grid; grid-template-columns: 3.4em 1.4em minmax(0, 1fr) auto; align-items: baseline; column-gap: 6px; padding: 4px 0; line-height: 1.45; border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
  .row:first-child { border-top: 0; }
  .row.busy { opacity: .5; pointer-events: none; }
  .time { text-align: right; font-size: .82em; font-variant-numeric: tabular-nums; color: var(--text-muted); font-weight: 500; }
  .mark { display: inline-flex; justify-content: center; align-self: center; color: var(--text-faint); }
  .dot { width: 8px; height: 8px; border-radius: 50%; border: 2px solid var(--accent); box-sizing: border-box; }
  .box { width: 14px; height: 14px; border: 1.5px solid var(--text-faint); border-radius: 4px; background: transparent; padding: 0; transform: translateY(2px); }
  .box:hover { border-color: var(--accent); }
  .text { cursor: pointer; overflow-wrap: anywhere; min-width: 0; }
  .text :global(.icon) { vertical-align: -1px; margin-right: 4px; color: var(--text-faint); }
  /* the pictures under the text, in its column: thumbnails in em, so the tab's zoom grows them too */
  .pics { grid-column: 3; display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  .pic { padding: 0; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--bg-alt); overflow: hidden; cursor: zoom-in; line-height: 0; }
  .pic img { max-height: 8em; max-width: 16em; object-fit: contain; display: block; }
  .act.del:hover { color: var(--red); border-color: var(--red); }
  .filed { margin-left: 6px; color: var(--text-faint); font-size: .88em; }
  .st-done .text, .st-dismissed .text { color: var(--text-muted); }
  .st-dismissed .text { text-decoration: line-through; text-decoration-color: var(--text-faint); }
  .acts { display: inline-flex; gap: 4px; opacity: .55; transition: opacity .12s; }
  .row:hover .acts, .row:focus-within .acts { opacity: 1; }
  .act { display: inline-flex; align-items: center; gap: 4px; min-height: 24px; padding: 0 8px; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: calc(12px * var(--ui-scale, 1)); }
  .act:hover { background: var(--bg-hover); border-color: var(--border-strong); }
  .captures:focus { outline: none; } /* holding the keys for an empty tab: the chosen tab says where they are */
  .row:focus-visible { outline: 2px solid color-mix(in srgb, var(--accent) 60%, transparent); outline-offset: 1px; border-radius: var(--radius-sm); }
  /* always laid out, shown while the list has the keys: appearing must not move the rows under a click */
  .keys { visibility: hidden; margin: 0 0 2px; color: var(--text-faint); font-size: calc(11.5px * var(--ui-scale, 1)); }
  .captures:focus-within .keys { visibility: visible; }
  .keys kbd { font-family: var(--font-mono); font-size: .9em; border: 1px solid var(--border); border-radius: 4px; padding: 0 4px; margin-right: 2px; background: var(--bg); }
  /* the block's own width, not the window's: a note's column or a page's card is narrow on a wide screen */
  @container (max-width: 560px) { .row { grid-template-columns: 3em 1.2em minmax(0, 1fr); } .acts { grid-column: 3; opacity: 1; } }
</style>
