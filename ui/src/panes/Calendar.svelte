<script lang="ts">
  // First-class native Calendar pane: Month, Week, Agenda & Click-a-Day Unified Workspace over 100% local files.
  import { onMount } from "svelte";
  import Icon from "../components/Icon.svelte";
  import AgendaList from "../components/calendar/AgendaList.svelte";
  import DayWorkspace from "../components/calendar/DayWorkspace.svelte";
  import EventPopover, { type AnchorRect } from "../components/calendar/EventPopover.svelte";
  import MonthGrid from "../components/calendar/MonthGrid.svelte";
  import WeekGrid from "../components/calendar/WeekGrid.svelte";
  import { addDays, addMonths, daysBetween, formatMonthHeading, monthGridDays, parseIso, todayIso, weekDays } from "../components/calendar/calendar-dates";
  import { confirmMoveSeries } from "../components/calendar/series";
  import { api, apiBase } from "../lib/api";
  import type { PaneProps } from "../lib/dock";
  import { openPath } from "../lib/dock";
  import { calendarGo } from "../lib/registry";
  import { reloadOnChange } from "../lib/reload-on-change";
  import { settings } from "../lib/settings.svelte";
  import { below, popMenu } from "../lib/menu";
  import { toast } from "../lib/state.svelte";
  import { errText } from "../lib/text";
  import type { CalendarDefaultView, CalendarEvent, CalendarRangeResponse, WeekStart } from "../lib/types";

  let { spec, panel }: PaneProps<"calendar"> = $props();

  const calCfg = $derived(settings.config?.calendar);
  const weekStart: WeekStart = $derived(calCfg?.week_start ?? "monday");

  // svelte-ignore state_referenced_locally
  let mode = $state<CalendarDefaultView | "day">(spec.view ?? "month");
  // svelte-ignore state_referenced_locally
  let selectedDate = $state(spec.date ?? todayIso());
  let rangeData = $state<CalendarRangeResponse | null>(null);
  let loading = $state(false);
  let error = $state("");
  let host: HTMLElement;
  let paneWidth = $state(0);
  let editingEvent = $state<CalendarEvent | null | "new">(null);
  let anchorRect = $state<AnchorRect | null>(null);
  let baseChoices = $state<string[]>([]);
  // svelte-ignore state_referenced_locally
  let selectedBases = $state<string[]>(calCfg?.bases ? [...calCfg.bases] : []);
  let basesCustomized = $state(false);
  let baseMenuOpen = $state(false);
  let jumperOpen = $state(false);
  let exporting = $state(false);
  let icsInput: HTMLInputElement;

  $effect(() => {
    if (!basesCustomized && calCfg?.bases) {
      selectedBases = [...calCfg.bases];
    }
  });

  const anchorObj = $derived(parseIso(selectedDate));
  const viewYear = $derived(anchorObj.getFullYear());
  const viewMonth0 = $derived(anchorObj.getMonth());

  const queryWindow = $derived.by(() => {
    if (mode === "month") {
      const cells = monthGridDays(viewYear, viewMonth0, weekStart);
      return { from: cells[0].iso, to: cells[cells.length - 1].iso };
    }
    if (mode === "week") {
      const days = weekDays(selectedDate, weekStart);
      return { from: days[0], to: days[6] };
    }
    if (mode === "agenda") {
      return { from: selectedDate, to: addDays(selectedDate, 30) };
    }
    return { from: addDays(selectedDate, -7), to: addDays(selectedDate, 7) };
  });
  const queryFrom = $derived(queryWindow.from);
  const queryTo = $derived(queryWindow.to);
  const queryBases = $derived(basesCustomized || calCfg?.bases !== undefined ? selectedBases : undefined);

  const dateRange = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
  const periodHeading = $derived(mode === "month"
    ? formatMonthHeading(viewYear, viewMonth0)
    : dateRange.formatRange(parseIso(queryWindow.from), parseIso(queryWindow.to)));

  // only the latest request is shown: an older period's answer arriving late must not replace the current one
  let loadSeq = 0;
  let loadKey = "";
  async function loadCalendar(): Promise<void> {
    const seq = ++loadSeq;
    const key = JSON.stringify([queryFrom, queryTo, queryBases]);
    if (key !== loadKey) {
      // Keep results during a refresh of the same query only.
      loadKey = key;
      rangeData = null;
    }
    loading = true;
    error = "";
    try {
      const r = await api.calendar(queryFrom, queryTo, queryBases);
      if (seq === loadSeq) rangeData = r;
    } catch (err) {
      if (seq === loadSeq) error = errText(err);
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  async function loadBaseFiles(): Promise<void> {
    try {
      const files = await api.files({ index: true });
      baseChoices = files.filter((f) => /\.base$/i.test(f));
    } catch {
      baseChoices = [];
    }
  }

  $effect(() => {
    void loadCalendar();
  });

  onMount(() => {
    if (!spec.view && calCfg?.default_view) mode = calCfg.default_view;
    calendarGo.set(panel.id, (nextDate, nextView) => {
      if (nextDate) selectedDate = nextDate;
      if (nextView) mode = nextView;
    });
    void loadBaseFiles();
    const offChange = reloadOnChange(() => void loadCalendar(), {
      wait: 400,
      wants: (p) => /\.(md|base|ics)$/i.test(p),
      host: () => host,
    });
    return () => {
      loadSeq += 1; // drop an answer that arrives after the pane is gone
      offChange();
      calendarGo.delete(panel.id);
    };
  });

  function stepPeriod(dir: -1 | 1): void {
    if (mode === "month") selectedDate = addMonths(selectedDate, dir);
    else if (mode === "week") selectedDate = addDays(selectedDate, dir * 7);
    else if (mode === "agenda") selectedDate = addDays(selectedDate, dir * 14);
    else selectedDate = addDays(selectedDate, dir);
  }

  function selectDay(iso: string): void {
    selectedDate = iso;
    mode = "day";
  }

  function rectOf(el: HTMLElement): AnchorRect {
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, bottom: r.bottom, right: r.right };
  }

  function editEvent(ev: CalendarEvent, triggerRect?: AnchorRect): void {
    if (ev.editable) {
      anchorRect = triggerRect ?? null;
      editingEvent = ev;
    } else if (ev.path) {
      openPath(ev.path, ev.line ?? undefined);
    }
  }

  async function toggleTask(ev: CalendarEvent): Promise<void> {
    if (ev.source !== "task" || ev.completed || !ev.path || !ev.line) return;
    try {
      await api.tickTask(ev.path, ev.line);
      await loadCalendar();
    } catch (err) {
      toast("Could not complete task", errText(err), "error");
    }
  }

  async function reschedule(ev: CalendarEvent, date: string, start?: string, end?: string): Promise<void> {
    const repeats = ev.repeat !== "none";
    // there is no per-occurrence exception: moving one day of a repeating event moves the series, so ask first
    if (repeats && date !== ev.date && !(await confirmMoveSeries(ev))) return;
    try {
      await api.upsertCalendarEvent({
        // an occurrence id lets the core shift the series start by this occurrence's move (0 for a time change)
        id: repeats ? ev.occurrence_id : ev.id,
        title: ev.title,
        date,
        end_date: ev.end_date !== ev.date ? addDays(date, Math.max(0, daysBetween(ev.date, ev.end_date))) : undefined,
        start: start ?? ev.start ?? undefined,
        end: end ?? ev.end ?? undefined,
        all_day: start ? false : ev.all_day,
        color: ev.color,
        location: ev.location,
        repeat: ev.repeat,
        links: ev.links,
      });
      await loadCalendar();
    } catch (err) {
      toast("Could not move event", errText(err), "error");
    }
  }

  async function handleIcsFile(e: Event): Promise<void> {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    (e.currentTarget as HTMLInputElement).value = "";
    if (!file) return;
    try {
      const ics = await file.text();
      const r = await api.importCalendarIcs({ ics, as_pages: true });
      toast("Imported .ics events", `${r.imported} event${r.imported === 1 ? "" : "s"} added`);
      await loadCalendar();
    } catch (err) {
      toast("ICS import failed", errText(err), "error");
    }
  }

  function toggleBaseSource(b: string): void {
    basesCustomized = true;
    selectedBases = selectedBases.includes(b) ? selectedBases.filter((x) => x !== b) : [...selectedBases, b];
  }

  async function exportIcs(): Promise<void> {
    if (exporting) return;
    exporting = true;
    try {
      const bases = queryBases;
      let blob: Blob;
      if (bases !== undefined) {
        const qs = new URLSearchParams({ bases: bases.join(",") }).toString();
        const res = await fetch(`${apiBase()}/api/calendar/ics/export?${qs}`, {
          headers: { "x-kandinsky": "1" },
          credentials: "same-origin",
        });
        if (!res.ok) throw new Error(`GET /api/calendar/ics/export: ${res.status} ${await res.text()}`);
        blob = await res.blob();
      } else {
        blob = await api.exportCalendarIcs();
      }
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = "kandinsky-calendar.ics";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (err) {
      toast("ICS export failed", errText(err), "error");
    } finally {
      exporting = false;
    }
  }

  function onWindowPointerDown(e: PointerEvent): void {
    const t = e.target as HTMLElement | null;
    if (jumperOpen && !t?.closest(".jumper-wrap")) jumperOpen = false;
    if (baseMenuOpen && !t?.closest(".sources-wrap")) baseMenuOpen = false;
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key === "Escape" && (jumperOpen || baseMenuOpen)) {
      jumperOpen = false;
      baseMenuOpen = false;
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t.isContentEditable || t.closest(".cm-editor"))) return;
    if (e.key === "t" || e.key === "T") { e.preventDefault(); selectedDate = todayIso(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); stepPeriod(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stepPeriod(1); }
    else if (e.key === "m") mode = "month";
    else if (e.key === "w") mode = "week";
    else if (e.key === "a") mode = "agenda";
    else if (e.key === "d") mode = "day";
  }

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
</script>

<svelte:window onpointerdown={onWindowPointerDown} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="cal-pane" bind:this={host} bind:clientWidth={paneWidth} onkeydown={onKeydown} role="region" aria-label="Calendar" tabindex="-1" data-testid="calendar-pane">
  <header class="cal-bar">
    <div class="masthead">
      <h1 class="phone-duplicate">Calendar</h1>
      <div class="bar-right">
        {#if baseChoices.length > 0}
          <div class="sources-wrap">
            <button type="button" class="quiet-btn" aria-expanded={baseMenuOpen} onclick={() => (baseMenuOpen = !baseMenuOpen)}>
              <Icon name="table" size={14} /> Sources{selectedBases.length ? ` (${selectedBases.length})` : ""}
            </button>
            {#if baseMenuOpen}
              <div class="sources-pop">
                {#each baseChoices as b (b)}
                  <label class="src-item"><input type="checkbox" checked={selectedBases.includes(b)} onchange={() => toggleBaseSource(b)} /> <span>{b}</span></label>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
        <input type="file" accept=".ics,text/calendar" bind:this={icsInput} onchange={(e) => void handleIcsFile(e)} hidden />
        <button type="button" class="icon-btn" aria-label="Calendar actions" aria-haspopup="menu" title="Calendar actions"
          onclick={(e) => popMenu(below(e, [
            { label: "Import .ics", run: () => icsInput?.click() },
            { label: "Export .ics", disabled: exporting, run: () => void exportIcs() },
          ]))}><Icon name="more" size={17} /></button>
        {#if mode !== "day"}
          <button type="button" class="primary-btn" aria-label="Add event" data-testid="cal-new-event"
            onclick={(e) => { anchorRect = rectOf(e.currentTarget as HTMLElement); editingEvent = "new"; }}>
            <Icon name="plus" size={15} /> <span>Add event</span>
          </button>
        {/if}
      </div>
    </div>

    <div class="view-bar">
      <div class="seg" role="group" aria-label="Calendar view">
        {#each [["month", "Month"], ["week", "Week"], ["agenda", "Agenda"], ["day", "Day"]] as [id, label] (id)}
          <button type="button" aria-pressed={mode === id} onclick={() => (mode = id as CalendarDefaultView | "day")} data-testid="cal-mode-{id}">{label}</button>
        {/each}
      </div>
    </div>
  </header>

  {#if mode !== "day"}
    <div class="period">
      <div class="jumper-wrap">
        <h2>
          <button type="button" class="month-title" aria-expanded={jumperOpen} onclick={() => (jumperOpen = !jumperOpen)}>
            {periodHeading} <Icon name="chevron-down" size={13} />
          </button>
        </h2>
        {#if jumperOpen}
          <div class="jumper-pop">
            <div class="yr-row">
              <button type="button" class="icon-btn" aria-label="Previous year" onclick={() => (selectedDate = addMonths(selectedDate, -12))}><Icon name="arrow-left" size={13} /></button>
              <strong>{viewYear}</strong>
              <button type="button" class="icon-btn" aria-label="Next year" onclick={() => (selectedDate = addMonths(selectedDate, 12))}><Icon name="arrow-right" size={13} /></button>
            </div>
            <div class="mo-grid">
              {#each months as m, idx (m)}
                <button type="button" aria-pressed={idx === viewMonth0} onclick={() => {
                  selectedDate = `${viewYear}-${String(idx + 1).padStart(2, "0")}-01`;
                  jumperOpen = false;
                }}>{m}</button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
      <div class="nav-group">
        <button type="button" class="icon-btn" aria-label="Previous period" onclick={() => stepPeriod(-1)}><Icon name="arrow-left" size={14} /></button>
        <button type="button" class="quiet-btn" onclick={() => (selectedDate = todayIso())}>Today</button>
        <button type="button" class="icon-btn" aria-label="Next period" onclick={() => stepPeriod(1)}><Icon name="arrow-right" size={14} /></button>
      </div>
    </div>
  {/if}

  {#if error}<p class="err-bar">{error}</p>{/if}

  {#if mode === "month"}
    <MonthGrid
      year={viewYear}
      month0={viewMonth0}
      compact={paneWidth > 0 && paneWidth < 480}
      {selectedDate}
      {weekStart}
      days={rangeData?.days ?? []}
      events={rangeData?.events ?? []}
      onselectday={selectDay}
      oneditevent={editEvent}
      onmoveevent={(ev, d) => void reschedule(ev, d)}
      ontoggle={(ev) => void toggleTask(ev)}
    />
  {:else if mode === "week"}
    <WeekGrid
      anchorDate={selectedDate}
      {weekStart}
      days={rangeData?.days ?? []}
      events={rangeData?.events ?? []}
      onselectday={selectDay}
      oncreatetimed={(d, s, en, rect) => {
        selectedDate = d;
        anchorRect = rect ?? null;
        editingEvent = {
          id: "", occurrence_id: "", title: "", date: d, end_date: d, start: s, end: en, all_day: false,
          color: "blue", location: "", repeat: "none", links: [], source: "daily_frontmatter", completed: false, editable: true,
        };
      }}
      oneditevent={editEvent}
      onreschedule={(ev, d, s, en) => void reschedule(ev, d, s, en)}
      ontoggle={(ev) => void toggleTask(ev)}
    />
  {:else if mode === "agenda"}
    {#if rangeData}
      <AgendaList
        days={rangeData.days}
        events={rangeData.events}
        onselectday={selectDay}
        oneditevent={editEvent}
        ontoggle={(ev) => void toggleTask(ev)}
      />
    {/if}
  {:else}
    <DayWorkspace
      date={selectedDate}
      events={rangeData?.events ?? []}
      {weekStart}
      ondatechange={(d) => (selectedDate = d)}
      onrefresh={() => void loadCalendar()}
      ontoggle={(ev) => toggleTask(ev)}
    />
  {/if}

  {#if loading && !rangeData}<div class="loading-bar">Loading calendar…</div>{/if}
</div>

{#if editingEvent}
  <EventPopover
    initial={editingEvent === "new" ? null : editingEvent}
    defaultDate={selectedDate}
    {anchorRect}
    onclose={() => { editingEvent = null; anchorRect = null; }}
    onsaved={() => void loadCalendar()}
  />
{/if}

<style>
  .cal-pane {
    --calendar-gutter: clamp(14px, 3.6cqw, 48px);
    --calendar-bottom: clamp(10px, 2.6cqw, 30px);
    height: 100%; display: flex; flex-direction: column; min-height: 0; background: var(--bg); color: var(--text);
    container: calendar / inline-size; outline: none;
  }
  .cal-bar { flex: none; padding: clamp(14px, 3cqw, 30px) var(--calendar-gutter) 0; }
  .masthead, .period { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  h1, h2 { margin: 0; font-family: var(--journal-serif); font-weight: 500; color: var(--journal-ink); letter-spacing: -.025em; }
  h1 { font-size: calc(clamp(30px, 4.7cqw, 46px) * var(--ui-scale, 1)); line-height: 1.15; }
  h2 { font-size: calc(clamp(20px, 3.1cqw, 30px) * var(--ui-scale, 1)); line-height: 1.25; }
  .bar-right, .nav-group { display: flex; align-items: center; gap: 4px; flex: none; }
  .view-bar { display: flex; border-bottom: 1px solid var(--border); margin-top: clamp(8px, 2cqw, 19px); }
  .seg { display: inline-flex; gap: clamp(8px, 3cqw, 28px); }
  .seg button { padding: 8px 1px 9px; border-bottom: 2px solid transparent; color: var(--text-muted); font-weight: 550; font-size: calc(13px * var(--ui-scale, 1)); }
  .seg button[aria-pressed="true"] { border-color: var(--journal-green); color: var(--journal-green); }
  .seg button:hover { color: var(--journal-green); }
  .period { flex: none; margin: 0 var(--calendar-gutter); padding: clamp(8px, 1.7cqw, 16px) 0; }
  .icon-btn, .quiet-btn, .primary-btn {
    display: inline-flex; justify-content: center; align-items: center; gap: 6px; min-height: 34px;
    padding: 5px 9px; border-radius: var(--radius); font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text-muted);
  }
  .icon-btn { width: 34px; padding: 0; }
  .icon-btn:hover, .quiet-btn:hover, .quiet-btn[aria-expanded="true"] { background: var(--journal-wash); color: var(--journal-green); }
  .primary-btn { background: var(--journal-green); color: var(--bg); font-weight: 600; padding-inline: 12px; }
  .primary-btn:hover { box-shadow: inset 0 0 0 999px color-mix(in srgb, currentColor 12%, transparent); }
  .jumper-wrap, .sources-wrap { position: relative; }
  .jumper-wrap { min-width: 0; }
  .month-title { display: inline-flex; align-items: center; gap: 7px; color: inherit; font: inherit; letter-spacing: inherit; text-align: left; }
  .month-title:hover { color: var(--journal-green); }
  .month-title :global(svg) { flex: none; color: var(--text-muted); }
  .jumper-pop, .sources-pop { position: absolute; top: calc(100% + 6px); z-index: 40; padding: 10px; border-radius: var(--radius-lg); background: var(--bg-elev); border: 1px solid var(--border-strong); box-shadow: var(--shadow-pop); min-width: 210px; }
  .jumper-pop { left: 0; }
  .sources-pop { right: 0; max-width: min(340px, 85cqw); max-height: 45vh; overflow: auto; }
  .yr-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: calc(14px * var(--ui-scale, 1)); }
  .mo-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
  .mo-grid button { min-height: 32px; border-radius: var(--radius-sm); font-size: calc(12px * var(--ui-scale, 1)); color: var(--text-muted); }
  .mo-grid button:hover, .mo-grid button[aria-pressed="true"] { background: var(--journal-wash); color: var(--journal-green); }
  .mo-grid button[aria-pressed="true"] { font-weight: 600; }
  .src-item { display: flex; align-items: start; gap: 6px; padding: 6px 2px; font-size: calc(12px * var(--ui-scale, 1)); cursor: pointer; overflow-wrap: anywhere; }
  .src-item input { accent-color: var(--journal-green); }
  .err-bar { margin: 0; padding: 6px var(--calendar-gutter); color: var(--red); background: var(--red-soft); }
  .loading-bar { padding: 14px; text-align: center; color: var(--text-muted); }

  @container calendar (max-width: 560px) {
    .bar-right .icon-btn, .bar-right .quiet-btn, .primary-btn, .nav-group button { min-height: 40px; }
    .primary-btn { min-width: 40px; padding-inline: 8px; }
    .primary-btn span { display: none; }
  }
  @container calendar (max-width: 380px) {
    .sources-pop { right: auto; left: 50%; transform: translateX(-50%); }
  }
  :global(html.phone:has(.phone-top)) .bar-right { width: 100%; }
  :global(html.phone:has(.phone-top)) .sources-pop { inset-inline: 0 auto; transform: none; }
  :global(html.phone:has(.phone-top)) .primary-btn { margin-inline-start: auto; }
  @container calendar (min-width: 310px) {
    :global(html.phone:has(.phone-top)) .primary-btn span { display: inline; }
  }
  @container calendar (max-width: 290px) {
    .masthead { flex-wrap: wrap; }
    .sources-pop { left: 0; transform: none; }
  }
</style>
