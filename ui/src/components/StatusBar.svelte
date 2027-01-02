<script lang="ts">
  import { tipFor } from "../lib/keymap.svelte";
  import { app } from "../lib/state.svelte";
  import { settings, toggleVim } from "../lib/settings.svelte";
  import { showProblems } from "../lib/actions";
  import Icon from "./Icon.svelte";
  import { tabs } from "../lib/tabs.svelte";
  import { statusCells } from "../lib/plugin-status.svelte";
  import { zoomShown } from "../lib/zoom-status.svelte";
  import { zoomPane } from "../lib/pane-zoom";
  import Popover from "./Popover.svelte";
  import WritingProgress from "./WritingProgress.svelte";
  import type { StatusCell } from "../lib/plugin-status.svelte";
  import { context } from "../lib/context.svelte";
  import { editors } from "../lib/registry";
  import { activeEditorId, open, openPath } from "../lib/dock";
  import { isNotionShell } from "../lib/shell-mode.svelte";
  import { frontmatterOf } from "../lib/property-model";
  import { markdownWordCount } from "../lib/editor/word-count";
  import { elsewhere, openElsewhere, placeDetail } from "../lib/where.svelte";
  import { clockOf, nowPlaying, shellPlayer } from "../lib/player.svelte";
  import { plugins, pluginSpec } from "../lib/plugin-registry.svelte";

  /** A file's name as the tabs say it: no folders, a note without `.md`. */
  const short = (p: string) => p.split("/").pop()!.replace(/\.md$/i, "");

  const devMode = $derived(Boolean(settings.config?.developer_mode));
  const connLabel = $derived(app.conn === "open" ? "Connected" : app.conn === "connecting" ? "Connecting…" : "Offline — retrying");
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const dirtyCount = $derived(Object.keys(app.dirty).length);

  let docTick = $state(0);
  $effect(() => {
    // Taking a snapshot and counting words in a large note can cost more than the edit itself.
    // Only measure the active document, once typing has paused.
    let timer: ReturnType<typeof setTimeout>;
    const onDocChange = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== activeEditorId()) return;
      clearTimeout(timer);
      timer = setTimeout(() => { docTick++; }, 160);
    };
    window.addEventListener("kandinsky-doc-change", onDocChange);
    return () => { clearTimeout(timer); window.removeEventListener("kandinsky-doc-change", onDocChange); };
  });

  const activeMdInfo = $derived.by(() => {
    void docTick;
    void tabs.active;
    void context.active;
    const edHandle = editors.get(activeEditorId() ?? "");
    if (!edHandle || !/\.(md|markdown)$/i.test(edHandle.path)) return null;
    const text = edHandle.snapshot().text;
    const fm = frontmatterOf(text);
    const data = fm?.data ?? null;
    let rawVal: unknown = undefined;
    if (data) {
      for (const [k, v] of Object.entries(data)) {
        if (["verification","evidence"].includes(k.toLowerCase())) { rawVal = v; break; }
      }
    }
    const rawVerify =
      rawVal === undefined || rawVal === null
        ? ""
        : (Array.isArray(rawVal) ? rawVal.map(String).join(" ") : String(rawVal)).trim();
    const hasVerification = rawVerify.length > 0;
    const vLow = rawVerify.toLowerCase();
    const verifyClean =
      ["human-reviewed", "formal-proof", "numerically-checked", "lint-passed", "human review", "numerical check", "formal proof"].includes(vLow);
    const body = fm ? text.slice(fm.end) : text;
    const words = markdownWordCount(body);
    return { path: edHandle.path, words, hasVerification, verifyClean, rawVerify };
  });
  let showReadingTime = $state(true);

  /** The cell whose panel is open, and its button (the popover's anchor). */
  let opened = $state<{ cell: StatusCell; anchor: HTMLElement } | null>(null);
  const toggle = (cell: StatusCell, anchor: HTMLElement) => {
    opened = opened?.cell.key === cell.key ? null : { cell, anchor };
  };
  /** What the app's player plays (lib/player.svelte.ts): its pane opened again from the lower bar. */
  function showPlaying() {
    const s = nowPlaying.s, p = s && plugins.list.find((x) => x.id === s.plugin);
    // a film: its note, where its notes are written (mpv is its own window; a vault video's "note" is the file itself)
    if (s?.video) { if (s.note && /\.md$/i.test(s.note)) openPath(s.note); return; }
    if (!s || !p?.view) return;
    const spec = pluginSpec(p);
    if (spec.kind === "plugin") open({ ...spec, title: s.title, icon: "headphones", ...(s.open !== undefined ? { arg: s.open } : {}) });
  }
  /** The plugin draws its panel into the popover's body; its cleanup runs when the popover closes. */
  function drawn(host: HTMLElement, cell: StatusCell) {
    const done = cell.panel?.(host, () => { opened = null; });
    return { destroy: () => { if (typeof done === "function") done(); } };
  }
</script>

<footer class="status" class:notion={isNotionShell()} class:quiet={!devMode && app.conn === "open" && !dirtyCount && !activeMdInfo && !nowPlaying.s && !elsewhere.length && !statusCells.length && zoomShown.percent === 100 && context.active?.kind !== "editor"}>
  {#if dirtyCount}<span class="saving">{dirtyCount} unsaved</span>{/if}
  <div class="items">
    {#if isNotionShell()}
      {#if activeMdInfo?.hasVerification}
        <span class="sb-verify">
          <span class="v-dot" class:clean={activeMdInfo.verifyClean}>●</span>
          Evidence · {activeMdInfo.rawVerify}
        </span>
      {/if}
    {:else if tabs.layout !== "vertical"}
      <!-- the tab sidebar names the workspace itself -->
      <span class="ws" title={app.workspace?.root ?? ""}>{app.workspace?.name ?? "—"}</span>
    {/if}
    {#if zoomShown.percent !== 100}
      <button class="cell zoom" data-cell="zoom" onclick={() => zoomPane(0)} title={tipFor(`This tab is shown at ${zoomShown.percent} % of the settings' sizes. Click for 100 %`, "ui.zoomReset")}>{zoomShown.percent} %</button>
    {/if}
    <!-- what the other devices show (lib/where.svelte.ts): a click opens it here -->
    {#each elsewhere.slice(0, 2) as d (d.peer)}
      <button class="cell elsewhere" data-testid="elsewhere" onclick={() => openElsewhere(d.peer)} title="{d.name} shows {placeDetail(d.at)}. Click to open it here, at that place">
        <Icon name="eye" size={12} />{d.name}: {short(d.at.path)}{d.at.page ? ` · p. ${d.at.page}` : ""}
      </button>
    {/each}
    {#if elsewhere.length > 2}<button class="cell elsewhere" onclick={() => openElsewhere()} title="Other devices: what they show">+{elsewhere.length - 2}</button>{/if}
    <span class="grow"></span>
    {#if nowPlaying.s}
      {@const s = nowPlaying.s}
      <span class="playing" data-testid="now-playing">
        <button class="cell" onclick={showPlaying} title="{s.title}{s.author ? ` — ${s.author}` : ''}{s.chapter >= 0 ? ` · ${s.chapters[s.chapter].title}` : ''}{s.error ? ` · ${s.error}` : ''}. Click to show the player">
          <Icon name={s.video ? "film" : "headphones"} size={12} />{s.title} · {clockOf(s.at)}</button>
        <button class="pp" onclick={() => shellPlayer.toggle()} aria-label={s.playing ? "Pause" : "Play"} title={s.playing ? "Pause" : "Play"}>{s.playing ? "❚❚" : "▶"}</button>
      </span>
    {/if}
    {#each statusCells as c (c.key)}
      {#if c.panel}<button class="cell" class:open={opened?.cell.key === c.key} title={c.title} data-cell={c.key} aria-haspopup="dialog" aria-expanded={opened?.cell.key === c.key} onclick={(e) => toggle(c, e.currentTarget)}>{c.text}</button>
      {:else if c.run}<button class="cell" title={c.title} data-cell={c.key} onclick={() => void c.run?.()}>{c.text}</button>
      {:else}<span class="cell" title={c.title} data-cell={c.key}>{c.text}</span>{/if}
    {/each}
    {#if isNotionShell() && activeMdInfo}
      {@const mins = Math.max(1, Math.ceil(activeMdInfo.words / 220))}
      <button
        type="button"
        class="sb-words"
        data-testid="sb-words"
        title={activeMdInfo.words > 0 ? `Estimated reading time (~${mins} min at 220 wpm) — click to toggle` : "Word count"}
        onclick={() => { showReadingTime = !showReadingTime; }}
      >{plural(activeMdInfo.words, "word")}{#if activeMdInfo.words > 0 && showReadingTime} · {mins} min read{/if}</button>
      {#key activeMdInfo.path}
        <WritingProgress path={activeMdInfo.path} words={activeMdInfo.words}/>
      {/key}
    {/if}
    {#if devMode && app.problems}
      <button class="problems" class:bad={app.problems.errors > 0} onclick={showProblems} title={tipFor("Problems in this file", "ui.problems")}
        aria-label="Problems: {plural(app.problems.errors, 'error')}, {plural(app.problems.warnings, 'warning')}">
        <Icon name="error" size={12} />{app.problems.errors}<Icon name="warning" size={12} />{app.problems.warnings}
      </button>
    {/if}
    {#if devMode || app.vimEnabled}
      <button class="vim" class:off={!app.vimEnabled} data-mode={app.vimMode} onclick={toggleVim} title="Toggle vim mode" data-testid="vim-mode">
        {#if app.vimEnabled}{app.vimMode || "VIM"}{:else}vim off{/if}
      </button>
    {/if}
  </div>
  <span class="conn" role="status" title={connLabel} data-state={app.conn} data-testid="conn">
    <span class="dot"></span><span class="conn-label">{connLabel}</span>
  </span>
</footer>

{#if opened}
  {#key opened.cell.key}
    <Popover anchor={opened.anchor} label={opened.cell.title ?? opened.cell.text} width={opened.cell.panelWidth ?? 380} onclose={() => (opened = null)}>
      <div class="cell-panel" data-panel={opened.cell.key} use:drawn={opened.cell}></div>
    </Popover>
  {/key}
{/if}

<style>
  .status { min-height: var(--status-h); min-width: 0; flex: none; display: flex; align-items: center; gap: 10px; padding: 0 12px 0 14px; background: var(--bg-alt, var(--bg-app)); border-top: 1px solid var(--border); color: var(--text-muted); font-size: calc(11.5px * var(--ui-scale, 1)); user-select: none; }
  .status.notion { --status-h: 24px; padding: 0 14px; font-size: calc(11px * var(--ui-scale, 1)); }
  .status.quiet { display: none; }
  /* Lots of plugin cells must never push a save or connection warning off screen. */
  .items { display: flex; flex: 1; align-items: center; gap: 14px; min-width: 0; overflow-x: auto; scrollbar-width: thin; white-space: nowrap; }
  .items > :global(:not(.grow)) { flex-shrink: 0; }
  .items :global(button) { min-height: 24px; }
  .items :global(button:focus-visible) { outline: 2px solid var(--accent); outline-offset: -2px; }
  .ws { color: var(--text-muted); font-weight: 500; }
  .sb-verify { display: inline-flex; align-items: center; gap: 5px; color: var(--text-muted); white-space: nowrap; }
  .sb-verify .v-dot { font-size: 9.5px; line-height: 1; color: var(--yellow); }
  .sb-verify .v-dot.clean { color: var(--green); }
  .sb-words { color: var(--text-muted); white-space: nowrap; font-variant-numeric: tabular-nums; padding: 1px 6px; border-radius: 5px; }
  .sb-words:hover { background: var(--bg-hover); color: var(--text); }
  .grow { flex: 1; }
  /* a plugin's cell: quiet text; a button only shows it on hover */
  .cell { max-width: 28ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button.cell { padding: 1px 6px; border-radius: 5px; color: inherit; }
  .elsewhere { display: inline-flex; align-items: center; gap: 4px; }
  button.cell:hover, button.cell.open { background: var(--bg-hover); color: var(--text); }
  .playing { display: inline-flex; align-items: center; gap: 2px; color: var(--text-muted); }
  .playing .cell { display: inline-flex; align-items: center; gap: 5px; font-variant-numeric: tabular-nums; }
  .pp { padding: 1px 6px; border-radius: 5px; color: var(--accent); font-size: .9em; }
  .pp:hover { background: var(--bg-hover); }
  .saving { color: var(--heading); font-weight: 500; white-space: nowrap; }
  .vim { font-family: var(--font-mono); font-size: calc(10.5px * var(--ui-scale, 1)); font-weight: 600; letter-spacing: .06em; padding: 1px 8px; border-radius: 5px; color: var(--text-muted); background: var(--bg-hover); min-width: 64px; text-align: center; }
  .vim[data-mode="INSERT"] { color: var(--bg); background: var(--green); }
  .vim[data-mode="VISUAL"], .vim[data-mode="V-LINE"], .vim[data-mode="V-BLOCK"] { color: var(--bg); background: var(--purple); }
  .vim[data-mode="REPLACE"] { color: var(--bg); background: var(--red); }
  .problems { display: inline-flex; align-items: center; gap: 4px; color: var(--text-muted); padding: 1px 6px; border-radius: 5px; font-variant-numeric: tabular-nums; }
  .problems:hover { background: var(--bg-hover); color: var(--text); }
  .problems.bad { color: var(--red); }
  .conn { display: inline-flex; align-items: center; gap: 6px; color: var(--heading); white-space: nowrap; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--text-faint); transition: background .2s; }
  .conn[data-state="open"] .dot { background: var(--green); }
  @media (forced-colors: none) {
    :global(html:not([data-contrast="high"])) .conn[data-state="open"] .conn-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  }
  .conn[data-state="connecting"] .dot { background: var(--yellow); animation: pulse 1.2s ease-in-out infinite; }
  .conn[data-state="closed"] .dot { background: var(--red); }
</style>
