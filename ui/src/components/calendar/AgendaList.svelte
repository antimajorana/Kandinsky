<script lang="ts">
  // Chronological upcoming Agenda view grouped by date, with Daily Note status, 1-click "Join meeting", & day jump.
  import Icon from "../Icon.svelte";
  import type { CalendarDaySummary, CalendarEvent } from "../../lib/types";
  import { addDays, colorSpec, formatDayHeading, isVideoMeetingUrl, todayIso } from "./calendar-dates";
  import type { AnchorRect } from "./EventPopover.svelte";

  let {
    days = [],
    events = [],
    onselectday,
    oneditevent,
    ontoggle,
  }: {
    days?: CalendarDaySummary[];
    events?: CalendarEvent[];
    onselectday: (iso: string) => void;
    oneditevent: (ev: CalendarEvent, anchorRect?: AnchorRect) => void;
    ontoggle?: (ev: CalendarEvent) => void;
  } = $props();

  const today = todayIso();
  const summaryByDate = $derived(new Map(days.map((d) => [d.day, d])));

  const grouped = $derived.by(() => {
    const map = new Map<string, CalendarEvent[]>();
    const minDay = days.length ? days[0].day : "";
    const maxDay = days.length ? days[days.length - 1].day : "";
    for (const ev of events) {
      const start = minDay && ev.date < minDay ? minDay : ev.date;
      const end = maxDay && ev.end_date > maxDay ? maxDay : ev.end_date;
      for (let d = start, guard = 0; d <= end && guard < 120; d = addDays(d, 1), guard++) {
        const list = map.get(d) ?? [];
        list.push(ev);
        map.set(d, list);
      }
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  });

  function rectOf(el: HTMLElement): AnchorRect {
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, bottom: r.bottom, right: r.right };
  }
</script>

<div class="agenda">
  {#if grouped.length === 0}
    <div class="empty">No scheduled events or tasks in this period. Open a date in Month or Week to write its Daily Note.</div>
  {:else}
    {#each grouped as [date, list] (date)}
      {@const info = summaryByDate.get(date)}
      <section class="day-group" class:is-today={date === today}>
        <header class="group-head">
          <button type="button" class="day-btn" onclick={() => onselectday(date)}>
            <span class="day-name">{formatDayHeading(date)}</span>
            {#if date === today}<span class="today-tag">Today</span>{/if}
            {#if info?.has_log}<span class="note-tag">Daily Note{info.log_has_content ? "" : " (empty)"}</span>{/if}
          </button>
        </header>
        <div class="list">
          {#each list as ev (ev.occurrence_id)}
            {@const c = colorSpec(ev.color)}
            <div class="row"
              style:--event-ink={c.dot} role="button" tabindex="0" onclick={(e) => oneditevent(ev, rectOf(e.currentTarget as HTMLElement))}
              onkeydown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  oneditevent(ev, rectOf(e.currentTarget as HTMLElement));
                }
              }}>
              {#if ev.source === "task" && ontoggle}
                <input
                  type="checkbox"
                  class="kandinsky-check row-tick"
                  checked={ev.completed}
                  disabled={ev.completed}
                  aria-label="Done: {ev.title}"
                  onclick={(e) => e.stopPropagation()}
                  onkeydown={(e) => e.stopPropagation()}
                  onchange={() => { if (!ev.completed) ontoggle(ev); }}
                />
              {/if}
              <span class="when">{ev.all_day ? "All day" : `${ev.start ?? ""}${ev.end ? ` – ${ev.end}` : ""}`}</span>
              <span class="title" class:done={ev.completed}>{ev.title}</span>
              {#if ev.location && isVideoMeetingUrl(ev.location)}
                <button type="button" class="join" onclick={(e) => { e.stopPropagation(); window.open(ev.location, "_blank", "noopener,noreferrer"); }}>
                  <Icon name="external-link" size={11} /> Join meeting
                </button>
              {:else if ev.location}
                <span class="loc">{ev.location}</span>
              {/if}
            </div>
          {/each}
        </div>
      </section>
    {/each}
  {/if}
</div>

<style>
  .agenda { flex: 1; min-height: 0; overflow-y: auto; padding: 0 var(--calendar-gutter, 16px) 28px; display: flex; flex-direction: column; gap: 24px; scrollbar-width: thin; }
  .empty { padding: 24px 0; border-top: 1px solid var(--border); color: var(--text-muted); line-height: 1.55; }
  .day-group { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--border); padding-top: 12px; }
  .day-btn { display: inline-flex; align-items: baseline; gap: 8px; flex-wrap: wrap; text-align: left; }
  .day-name { font: 500 calc(clamp(19px, 2.5cqw, 25px) * var(--ui-scale, 1))/1.25 var(--journal-serif); color: var(--journal-ink); letter-spacing: -.025em; }
  .day-btn:hover .day-name { color: var(--journal-green); text-decoration: underline; text-underline-offset: .15em; }
  .today-tag, .note-tag { font-size: calc(11px * var(--ui-scale, 1)); color: var(--journal-green); }
  .today-tag { font-weight: 650; }
  .list { margin-left: 4px; display: flex; flex-direction: column; }
  .row { position: relative; display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 10px; row-gap: 3px; padding: 8px 8px 8px 18px; border-radius: 0 var(--radius) var(--radius) 0; border-left: 1px solid var(--border-strong); cursor: pointer; font-size: calc(13px * var(--ui-scale, 1)); }
  .row::before { content: ""; position: absolute; left: -4px; top: 14px; width: 7px; height: 7px; border-radius: 50%; background: var(--event-ink); box-shadow: 0 0 0 3px var(--bg); }
  .row:hover, .row:focus-visible { background: var(--bg-hover); }
  .row-tick { flex: none; cursor: pointer; align-self: center; }
  .when { min-width: 7.5em; font-size: .92em; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .title { flex: 1; min-width: min(100%, 12ch); color: var(--text); font-weight: 600; overflow-wrap: anywhere; }
  .title.done { text-decoration: line-through; color: var(--text-muted); }
  .loc { font-size: .92em; color: var(--text-muted); max-width: 180px; overflow-wrap: anywhere; }
  .join { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: var(--radius-sm); background: var(--journal-wash); color: var(--journal-green); font-size: .92em; font-weight: 550; }
  .join:hover { text-decoration: underline; }

  @container calendar (max-width: 460px) {
    .when { min-width: 0; }
    .loc { max-width: 100%; }
  }
</style>
