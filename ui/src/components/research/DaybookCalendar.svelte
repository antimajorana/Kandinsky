<script lang="ts">
  import { tick } from "svelte";
  import { localDay } from "../../lib/local-day";
  import { dateAtNoon } from "../../lib/daybook";
  import Icon from "../Icon.svelte";
  import ShelfArt from "./ShelfArt.svelte";

  let { days, selected, today, choose }: {
    days: string[]; selected: string; today: string; choose: (date: string) => void;
  } = $props();

  let browsing = $state("");
  let anchor = $state("");
  const first = $derived(dateAtNoon((anchor === selected && browsing ? browsing : selected.slice(0,7)) + "-01"));
  const monday = $derived((first.getDay()+6)%7);
  const count = $derived(new Date(first.getFullYear(), first.getMonth()+1, 0).getDate());
  const marks = $derived(new Set(days));
  const month = $derived(first.toLocaleDateString(undefined, {month:"long"}));
  const dates = $derived(Array.from({length: count}, (_, i) => localDay(new Date(first.getFullYear(), first.getMonth(), i+1, 12))));
  const entries = $derived(dates.filter(d => marks.has(d)).length);
  let grid: HTMLDivElement;
  let cursor = $state("");
  const tabStop = $derived(dates.includes(cursor) ? cursor : dates.includes(selected) ? selected : dates[0]);
  // Moving focus only browses the month. Committing with Enter or Space is what changes the draft's date.
  async function move(e: KeyboardEvent, date: string) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    const next = dateAtNoon(date);
    const weekday = (next.getDay()+6)%7;
    const step: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6-weekday,
    };
    if (e.key === "PageUp" || e.key === "PageDown") {
      const last = new Date(next.getFullYear(), next.getMonth() + (e.key === "PageUp" ? 0 : 2), 0);
      next.setMonth(next.getMonth() + (e.key === "PageUp" ? -1 : 1), Math.min(next.getDate(), last.getDate()));
    } else if (Object.hasOwn(step, e.key)) next.setDate(next.getDate() + step[e.key]);
    else return;
    e.preventDefault();
    e.stopPropagation();
    cursor = localDay(next);
    anchor = selected;
    browsing = cursor.slice(0,7);
    await tick();
    grid.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus();
  }
  function shift(step: number) {
    cursor = "";
    const next = new Date(first);
    next.setMonth(next.getMonth()+step);
    anchor = selected;
    browsing = localDay(next).slice(0,7);
  }
  function pick(date: string) {
    cursor = "";
    browsing = "";
    choose(date);
  }
</script>

<section class="month" aria-label="Notebook calendar">
  <div class="picker">
    <div class="row">
      <h3 aria-live="polite">{month} <span>{first.getFullYear()}</span></h3>
      <button aria-label="Previous month" onclick={() => shift(-1)}><Icon name="arrow-left" size={15}/></button>
      <button aria-label="Next month" onclick={() => shift(1)}><Icon name="arrow-right" size={15}/></button>
    </div>
    <div class="days" bind:this={grid}>
      {#each ["M","T","W","T","F","S","S"] as label}<span aria-hidden="true">{label}</span>{/each}
      {#each Array(monday) as _}<span></span>{/each}
      {#each dates as date, i (date)}
        <button aria-label={date + (marks.has(date) ? ", with entries" : "")} data-date={date}
          class:marked={marks.has(date)} aria-pressed={date === selected} aria-current={date === today ? "date" : undefined}
          tabindex={date === tabStop ? 0 : -1} onkeydown={e => move(e,date)} onclick={() => pick(date)}>{i+1}</button>
      {/each}
    </div>
    <div class="foot">
      <span>{entries} {entries === 1 ? "day" : "days"} with entries</span>
      <button onclick={() => pick(today)}>Today</button>
    </div>
  </div>
  <div class="hills"><ShelfArt/></div>
</section>

<style>
  .month {background:var(--journal-wash); border-radius:14px; display:flex; flex-direction:column; overflow:hidden; min-width:0}
  .picker {padding:17px clamp(14px,2.1cqw,26px) 0}
  .row,.foot {display:flex;align-items:center;gap:3px}
  .month h3 {font:500 22px/1.2 var(--journal-serif);letter-spacing:-.7px;margin:0 auto 0 0;color:var(--journal-ink)}
  h3 span {font:400 12px var(--font-ui); color:var(--journal-faint); letter-spacing:0; margin-left:3px}
  .month button {display:grid;place-items:center;min-height:32px;min-width:0;padding:0;border:0;color:inherit;background:transparent;border-radius:20px;cursor:pointer;font:inherit}
  .row button {width:27px}
  .month button:hover {background:var(--bg-hover)}
  .month button:focus-visible {outline:2px solid var(--heading);outline-offset:1px}
  .days {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px 0;margin-top:12px;justify-items:center;font-size:13px;font-variant-numeric:tabular-nums}
  .days span {display:grid;place-items:center;min-height:23px;font-size:10px;font-weight:600; color:var(--journal-faint)}
  .days button {width:100%;max-width:36px;position:relative}
  .days button.marked {font-weight:650}
  .marked::after {content:"";position:absolute;bottom:2px;height:4px;width:4px;background:var(--journal-green);border-radius:50%}
  button[aria-current="date"] {box-shadow:inset 0 0 0 1px var(--journal-green)}
  .days button[aria-pressed="true"] {background:var(--journal-green); color:var(--accent-fg);font-weight:650}
  button[aria-pressed="true"]::after {background:currentColor}
  .foot {display:flex;justify-content:space-between;border-top:1px solid color-mix(in srgb,var(--journal-green) 16%, transparent);padding-top:7px;margin-top:13px;font-size:12px;color:var(--journal-faint)}
  .foot button {font-weight:600;color:var(--journal-green);padding:0 6px}
  .hills {margin-top:auto;aspect-ratio:320/118;display:flex;align-items:flex-end;overflow:hidden}
  .hills :global(svg) {flex:1}
  @container daybook (max-width:700px) {
    .picker {padding:12px 13px 10px}
    .days {margin-top:4px;gap:1px 0}
    .days button,.row button {min-height:40px;max-width:43px}
    .foot {margin-top:7px}
    .hills {display:none}
  }
</style>
