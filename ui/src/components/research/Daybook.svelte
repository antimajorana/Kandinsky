<script module lang="ts">
  // A thought follows its notebook and day across tab or Home view changes.
  import { draftOwner, storeDraft, type Thought } from "../../lib/private-drafts";
  const drafts = $state<Record<string,Thought>>({});
  const writer = draftOwner();
</script>
<script lang="ts">
  import { onMount } from "svelte";
  import { api, apiBase } from "../../lib/api";
  import { localDay as day } from "../../lib/local-day";
  import { folders, journalTitle } from "../../lib/research.svelte";
  import { volumes, dateAtNoon, journalDate, notebookFolder, readEntry, readNotebook, writeEntry, toggleStep, type Reading, type DayTask, type Volume, type NotebookNote } from "../../lib/daybook";
  import { coverFor, coverSamples } from "../../lib/notebook-cover";
  import { app } from "../../lib/state.svelte";
  import { errText } from "../../lib/text";
  import { dirOf, shownName } from "../../lib/paths";
  import { load, save } from "../../lib/prefs";
  import { open, openPath } from "../../lib/dock";
  import { materialsPane } from "../../lib/materials";
  import { reloadOnChange } from "../../lib/reload-on-change";
  import { resolveLink, vaultReady } from "../../lib/vault";
  import DaybookCalendar from "./DaybookCalendar.svelte";
  import RecurringPrompts from "./RecurringPrompts.svelte";
  import NotebookDialog from "./NotebookDialog.svelte";
  import NotebookCover from "./NotebookCover.svelte";
  import Icon from "../Icon.svelte";
  import PrivateDraftNotice from "../PrivateDraftNotice.svelte";

  let { researchEntry }: { researchEntry?: (project: string, date: string) => void } = $props();
  let host = $state<HTMLDivElement>();
  let today = $state(day());
  let files = $state.raw<string[]>([]);
  let pending = $state(true), loading = $state(false), busy = $state(false);
  let error = $state(""), indexError = $state(""), previewError = $state("");
  let dialog = $state.raw<{book?: Volume; note?: NotebookNote}>();
  const hintId = $props.id();
  let name = $state(""), chosen = $state(""), showCalendar = $state(false);
  let entries = $state.raw<Reading[]>([]);
  let bookNotes = $state.raw(new Map<string, PromiseSettledResult<NotebookNote | undefined>>());
  let previewKey = $state(""), revision = $state(0), limit = $state(12);
  let serial = 0;
  const preference = () => "kandinsky.daybook.v1:" + (app.workspace?.root || "");
  const shelf = $derived(volumes(files));
  const selected = $derived(shelf.find(b => b.name === name) ?? shelf[0]);
  const index = $derived(selected ? shelf.indexOf(selected) : 0);
  const start = $derived(Math.floor(index / 3) * 3);
  const visibleBooks = $derived(shelf.slice(start, start + 3));
  const date = $derived(chosen || today);
  const dateLabel = $derived(dateAtNoon(date).toLocaleDateString(undefined, { weekday:"long", day:"numeric", month:"short", ...(date.slice(0,4)!==today.slice(0,4) ? {year:"numeric"} : {}) }));
  const previous = $derived(selected?.days.filter(d => d < date).at(-1));
  const next = $derived(selected?.days.find(d => d > date));
  const rows = $derived(selected?.entries.filter(path => journalDate(path) === date) ?? []);
  const key = $derived(JSON.stringify([apiBase(),app.workspace?.root,selected?.name,date]));
  const shown = $derived(previewKey === key ? entries : []);
  const noteResult = $derived(bookNotes.get(selected?.name ?? ""));
  const bookNote = $derived(noteResult?.status === "fulfilled" ? noteResult.value : undefined);
  const notebook = $derived(bookNote?.reading);
  const journalQuestion = $derived([...shown].reverse().find(e => e.question)?.question);
  const question = $derived(notebook?.question || journalQuestion || notebook?.summary);
  const tasks = $derived([...(notebook?.tasks ?? []), ...shown.flatMap(r => r.tasks)]);
  const source = $derived(notebook?.source ? notebook : [...shown].reverse().find(e => e.source));
  const sourcePath = $derived.by(() => {
    if (!source) return null;
    const link = /^\[\[([^\]]+)\]\]$/.exec(source.source);
    return link ? resolveLink(link[1], dirOf(source.path)) : null;
  });

  function visitSource(path:string, text:string) {
    if (/^https?:\/\/\S+$/i.test(text)) {
      void import("../../lib/web-links").then(m => m.openWeb(text));
    } else openPath(path);
  }

  const draft = $derived(drafts[key]);
  $effect(() => {
    if (selected && !drafts[key]) drafts[key] = {notes:"",title:"",next:"",expanded:false};
  });
  const scope = $derived("daybook:" + key);
  const started = $derived(Boolean(draft && (draft.notes || draft.title || draft.next)));
  let copyStatus = $state<"saved" | "failed" | "">("");
  // Do not clear an older window's recovery copy merely by visiting a day.
  let previousScope = "";
  $effect(() => {
    copyStatus = "";
    const target = scope;
    const empty = previousScope === target && !started;
    previousScope = started ? target : "";
    if (!app.workspace || (!started && !empty)) return;
    let stale = false;
    const copy = started ? { ...draft } : undefined;
    void storeDraft(target, writer, copy).then(
      () => { if (!stale && copy) copyStatus = "saved"; },
      () => { if (!stale) copyStatus = "failed"; }
    );
    return () => { stale = true; };
  });
  function coverOf(book: Volume) {
    const note = bookNotes.get(book.name);
    return (note?.status === "fulfilled" && note.value?.cover) || coverFor(book.name);
  }
  function remember() {
    save(preference(), { name, date: chosen });
  }
  function selectBook(title: string, when = "") {
    name = title; chosen = when; showCalendar = false;
    limit = 12; error = "";
    remember();
  }
  function selectDate(value: string) {
    if (selected) selectBook(selected.name,value);
  }
  async function refresh() {
    const n = ++serial;
    try {
      const [paths] = await Promise.all([api.files({under:"research"}), vaultReady()]);
      if (serial !== n) return;
      files = paths;
      if (!shelf.some(b => b.name === name)) {
        const last = [...shelf].sort((a,b) => (b.days.at(-1)||"").localeCompare(a.days.at(-1)||""))[0];
        name = last?.name ?? "";
        chosen = "";
      }
      indexError = "";
      revision++;
    } catch (e) { if (serial === n) indexError=errText(e); }
    finally { if (serial === n) pending=false; }
  }

  onMount(() => {
    const last = load<{name?:string; date?:string}>(preference(), {});
    if (typeof last?.name === "string") name=last.name;
    if (typeof last?.date === "string" && /^\d{4}-\d\d-\d\d$/.test(last.date) && day(dateAtNoon(last.date))===last.date) chosen=last.date;
    void refresh();
    const cancel = reloadOnChange(refresh, {host: () => host, wait:350,
      wants: path => path.startsWith(folders[0]) || path.startsWith(notebookFolder) || path === "research" || path === "research/journal" || path === "research/notebooks"});
    const clock = setInterval(() => { today=day(); }, 30000);
    return () => { serial++; clearInterval(clock); cancel(); };
  });

  $effect(() => {
    void revision;
    const books = visibleBooks;
    let stale = false;
    void Promise.allSettled(books.map(readNotebook)).then(results => {
      if (!stale) bookNotes = new Map(books.map((book, i) => [book.name, results[i]]));
    });
    return () => { stale=true; };
  });

  $effect(() => {
    void revision;
    const current = key;
    const page = rows.slice(-limit);
    let stale = false;
    loading = true;
    const read = async (path:string) => readEntry(path,(await api.file(path)).text);
    void Promise.allSettled(page.map(read)).then(results => {
      if (stale) return;
      const failure = results.find(r => r.status === "rejected");
      previewError = failure?.status === "rejected" ? errText(failure.reason) : "";
      entries = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
      previewKey = current;
      loading = false;
    });
    return () => { stale=true; };
  });

  async function created(title: string) {
    const editing = Boolean(dialog?.book);
    dialog=undefined;
    await refresh();
    if (!editing) selectBook(title,today);
  }
  async function capture() {
    if (!draft?.notes.trim() || !selected || busy) return;
    const notes=draft.notes.trim(), dateKey=key, project=selected.name, target=date;
    const original = {...draft};
    // Keep an automatic title readable when the first line is a whole paragraph.
    const first = notes.split(/\r?\n/, 1)[0].trim();
    const title = draft.title.trim() || first.match(/^.{1,78}?[.!?](?=\s|$)/u)?.[0]
      || first.match(/^.{1,62}(?=\s|$)/u)?.[0] || first.match(/^.{1,62}/u)?.[0] || "Observation";
    busy=true; error="";
    try {
      await writeEntry(project,{title,notes,next:original.next,date:target},files);
      const held = drafts[dateKey];
      if (held && held.notes === original.notes && held.title === original.title && held.next === original.next) {
        delete drafts[dateKey];
        // The user can navigate to a different notebook while the write is in flight.
        void storeDraft("daybook:" + dateKey, writer).catch(() => {
          error="Entry saved. The local draft could not be removed.";
        });
      }
      if (key===dateKey) { chosen=target; name=project; remember(); }
      await refresh();
    } catch (e) { error=errText(e); }
    finally { busy=false; }
  }
  async function tick(task:DayTask) {
    if (busy) return;
    busy=true; error="";
    try { await toggleStep(task); }
    catch (e) { error=errText(e); }
    finally { revision++; busy=false; }
  }
</script>

<div class="daybook" bind:this={host} data-testid="daybook">
  <div class="top">
    <h1>{researchEntry ? "Journal" : "Daybook"}</h1>
    <div class="tools">
      {#if researchEntry && !pending}
        <button class="quiet" aria-label="Research entry" title="Research entry and archive"
          onclick={() => researchEntry?.(selected?.name ?? "", date)}><Icon name="edit" size={16}/><span>Research entry</span></button>
      {/if}
      {#if shelf.length}
        <button class="primary" aria-label="New notebook" onclick={() => dialog={}}>
          <Icon name="plus" size={16}/><span>New notebook</span>
        </button>
      {/if}
    </div>
  </div>
  {#if indexError}
    <p role="alert">{indexError} <button onclick={() => void refresh()}>Retry</button></p>
  {:else if pending}
    <p class="muted" role="status">Opening notebooks…</p>
  {:else if selected}
    <div class="shelf" class:solo={shelf.length===1} role="group" aria-label="Notebooks">
      {#each visibleBooks as book (book.name)}
        <button class="volume" aria-label={book.name} title={book.name} aria-pressed={selected===book} onclick={() => selectBook(book.name)}>
          <span class="cover"><NotebookCover cover={coverOf(book)}/></span>
          <span class="spine"><span>{book.name}</span>
            {#if selected===book}<Icon name="bookmark" size={15}/>{/if}
          </span>
        </button>
      {/each}
      {#if shelf.length===1}
        <div class="single-info">
          <h2>{selected.name}</h2>
          <span class="muted">{selected.entries.length} {selected.entries.length===1 ? "entry" : "entries"}</span>
        </div>
      {/if}
    </div>
    {#if shelf.length > 3}
      <div class="pagination">
        <button aria-label="Previous notebooks" disabled={start===0} onclick={() => selectBook(shelf[start-3].name)}><Icon name="arrow-left" size={15}/></button>
        <select aria-label="Choose notebook" value={selected.name} onchange={e => selectBook(e.currentTarget.value)}>
          {#each shelf as book}<option value={book.name}>{book.name}</option>{/each}
        </select>
        <span>{start+1}–{Math.min(shelf.length,start+3)} of {shelf.length}</span>
        <button aria-label="Next notebooks" disabled={start+3>=shelf.length} onclick={() => selectBook(shelf[start+3].name)}><Icon name="arrow-right" size={15}/></button>
      </div>
    {/if}

    <div class="spread">
      <aside class:expanded={showCalendar}>
        {#key key}
          <DaybookCalendar days={selected.days} selected={date} {today} choose={selectDate}/>
        {/key}
      </aside>
      <section class="log" aria-label="Journal timeline">
        <div class="day-head">
          <h2>{dateLabel}</h2>
          <div class="tools">
            <button class="mobile-date" class:current={showCalendar} aria-expanded={showCalendar} aria-label="Choose date" onclick={() => showCalendar=!showCalendar}><Icon name="calendar" size={17}/></button>
            <button aria-label="Previous day with entries" disabled={!previous} onclick={() => previous && selectDate(previous)}><Icon name="arrow-left" size={16}/></button>
            <button aria-label="Next day with entries" disabled={!next} onclick={() => next && selectDate(next)}><Icon name="arrow-right" size={16}/></button>
          </div>
        </div>
        <div class="byline">
          <span>{selected.name}</span><span>·</span><span>{rows.length} {rows.length===1 ? "entry" : "entries"}</span>
          <button onclick={() => selected && open(materialsPane("", selected.name))} title="Open project files and notes">Project files</button>
          <button aria-label="Edit notebook" title="Edit notebook" disabled={Boolean(selected.notePath && !bookNote)}
            onclick={() => dialog={book:selected, note:bookNote}}><Icon name="edit" size={14}/></button>
          {#if date!==today}<button onclick={() => selectDate(today)}>Today</button>{/if}
        </div>
        {#if error}<p role="alert">{error}</p>{/if}
        {#if draft}
          <PrivateDraftNotice {scope} owner={writer} active={started || busy} resume={copy => {
            if ("text" in copy || started || busy || !draft) return false;
            drafts[key] = {...copy};
            return true;
          }}/>
          <form class="capture" onsubmit={e=>{e.preventDefault(); void capture();}}>
            {#if draft.expanded}
              <input aria-label="Entry title" placeholder="Entry title (optional)" bind:value={draft.title} disabled={busy}/>
            {/if}
            <div class="composer">
              <textarea rows="3" aria-label="Add a thought" placeholder={date===today ? "Add a thought…" : "Add a thought for "+date+"…"}
                aria-describedby={hintId}
                bind:value={draft.notes} disabled={busy}
                onkeydown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&!draft.fromPrompt){e.preventDefault();void capture();}}}></textarea>
              <button type="button" class:current={draft.expanded} aria-expanded={draft.expanded} aria-label="Entry details" title="Title and next steps" onclick={() => { if (draft) draft.expanded=!draft.expanded; }}><Icon name="edit" size={17}/></button>
              <button type="submit" class="primary" aria-label="Save thought" title={"Save to "+selected.name+" · "+date} disabled={busy || !draft.notes.trim()}>
                <Icon name="arrow-up" size={18}/>
              </button>
            </div>
            <p class="capture-hint" id={hintId}>{#if draft.fromPrompt}Use Save thought to save this draft.{:else}<kbd>Enter</kbd> saves · <kbd>Shift</kbd> + <kbd>Enter</kbd> adds a line{/if}</p>
            {#if draft.expanded}
              <textarea rows="2" placeholder="Next steps (one per line)" aria-label="Next steps" disabled={busy} bind:value={draft.next}></textarea>
            {/if}
          </form>
          {#if copyStatus === "failed"}
            <p role="alert">{started ? "Draft recovery is unavailable. Save before closing." : "An older draft may still be on this device."}</p>
          {:else if started}
            <span class="draft-kept">{copyStatus === "saved" ? "Draft saved on this device" : "Saving draft…"}</span>
          {/if}
        {/if}
        {#key selected.name}
          <RecurringPrompts notebook={selected.name} {date} usePrompt={(prompt) => {
            if (!draft) return;
            draft.notes = draft.notes.trim() ? `${draft.notes.trimEnd()}\n\n${prompt.text}` : prompt.text;
            if (!draft.title.trim()) draft.title = prompt.title;
            draft.fromPrompt = true;
          }}/>
        {/key}
        {#if question || source}
          <div class="question">
            {#if notebook && (notebook.question || (!journalQuestion && notebook.summary))}
              <button onclick={() => openPath(notebook.path)} title="Open notebook note">
                {question}<Icon name="external-link" size={14}/>
              </button>
            {:else if question}<p>{question}</p>{/if}
            {#if source}
              {@const ref = sourcePath || source.path}
              <button class="source" title={source.source} onclick={() => source && visitSource(ref,source.source)}><Icon name="link" size={13}/>
                <span>Source · {sourcePath ? shownName(sourcePath) : source.source}</span>
              </button>
            {/if}
          </div>
        {/if}

        {#if noteResult?.status === "rejected" || previewError}
          <p role="alert">{noteResult?.status === "rejected" ? errText(noteResult.reason) : previewError}
            <button onclick={() => revision++}>Retry</button>
          </p>
        {/if}
        <div class="timeline" aria-live="polite">
          {#if rows.length > limit}
            <button class="link" onclick={() => limit+=12}>Show earlier entries ({rows.length-limit})</button>
          {/if}
          {#each shown as item (item.path)}
            {@const preview = item.summary.startsWith(item.title+" ") ? item.summary.slice(item.title.length+1) : item.summary}
            <div class="moment">
              <time>{item.time}</time>
              <div>
                <button class="entry" title={item.path} onclick={() => openPath(item.path)}>
                  <span>{item.title || journalTitle(item.path)}</span><Icon name="external-link" size={13}/>
                </button>
                {#if preview && preview!==item.title}<p>{preview}</p>{/if}
                {#if item.evidence}<small>{item.evidence}</small>{/if}
              </div>
            </div>
          {:else}
            {#if !loading && !rows.length}
              <p class="muted">{selected.entries.length ? "No entries on this date." : "Your entries will appear here."}</p>
              {#if selected.days.length}
                <button class="link" onclick={() => selectDate(selected.days.at(-1)!)}>View latest entry</button>
              {/if}
            {/if}
          {/each}
          {#if tasks.length}
            <div class="moment steps">
              <div>
                <h3>Next steps</h3>
                {#each tasks as task (task.path+":"+task.line)}
                  <label>
                    <input type="checkbox" checked={task.done} disabled={busy || loading}
                      onchange={e=>{ e.currentTarget.checked=task.done; void tick(task); }}/>
                    <span>{task.label}</span>
                  </label>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      </section>
    </div>
  {:else}
    <div class="blank">
      <div class="books" aria-hidden="true">{#each coverSamples as cover}<span class="cover"><NotebookCover {cover}/></span>{/each}</div>
      <h2>Start your first notebook</h2>
      <p>Keep thoughts and plans together, one day at a time.</p>
      <button class="primary" onclick={() => dialog={}}><Icon name="plus" size={16}/>New notebook</button>
    </div>
  {/if}
</div>
{#if dialog}
  <NotebookDialog existing={dialog.book} note={dialog.note} names={shelf.map(b=>b.name)} close={() => dialog=undefined} {created}/>
{/if}
<style>
  .daybook {
    container: daybook / inline-size;
    width:100%; min-width:0; max-width:1100px; margin:0 auto;
    padding:clamp(18px,3.2%,36px) clamp(16px,5%,54px) 64px; box-sizing:border-box;
    font:14px/1.5 var(--font-ui); color:var(--text); overflow-wrap:anywhere;
  }
  .daybook :is(h1,h2,h3,p) {margin:0;padding:0;border:0;color:inherit}
  .daybook :is(h1,h2) {font:500 clamp(26px,3.1cqw,35px)/1.16 var(--journal-serif);letter-spacing:-.032em;color:var(--journal-ink)}
  .daybook h1 {font-size:clamp(32px,4.6cqw,46px);overflow-wrap:normal}
  .daybook button {
    display:inline-flex; gap:7px; align-items:center; justify-content:center;
    padding:7px; border:0; border-radius:var(--radius-lg); background:transparent;
    font:500 13px/1.4 var(--font-ui); color:inherit; cursor:pointer; white-space:normal;
    text-align:left; overflow-wrap:anywhere; min-width:0;
  }
  .daybook button :global(svg) {flex-shrink:0}
  .daybook button:disabled {opacity:.38; cursor:default}
  .daybook button:enabled:hover {background:var(--bg-hover)}
  .daybook button.primary {padding:10px 15px; background:var(--journal-green); color:var(--accent-fg); font-weight:600}
  .daybook button.primary:enabled:hover {background:var(--journal-green); filter:brightness(.91)}
  .daybook button.current {background:var(--journal-wash);color:var(--journal-green)}
  .daybook :is(.quiet,.muted,.tools,.pagination) {color:var(--text-muted)}
  .daybook [role="alert"] {color:var(--red);margin:10px 0}
  .top,.tools,.day-head,.byline,.pagination,.composer {display:flex;align-items:center;gap:8px}
  .top,.day-head {justify-content:space-between}
  .top {margin-bottom:clamp(16px,2.4cqw,26px)}
  .top .tools {gap:14px}
  .shelf {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(10px,2.3cqw,24px)}
  .shelf .volume {display:flex;flex-direction:column;justify-content:start;align-items:stretch;gap:0;padding:0 0 10px;border-radius:4px;position:relative}
  .shelf .volume:enabled:hover {background:transparent;color:var(--journal-green)}
  .shelf .volume[aria-pressed="true"]::after {content:"";position:absolute;inset:auto 0 0;height:3px;border-radius:4px;background:var(--journal-green)}
  .cover {display:block;transition:transform .12s var(--ease);border-radius:var(--radius);box-shadow:var(--shadow-sm)}
  .volume .cover {height:clamp(70px,10cqw,112px)}
  @media (hover:hover) and (prefers-reduced-motion:no-preference) {
    :global(html:not([data-motion="instant"])) .volume:hover .cover {transform:translateY(-2px)}
  }
  .spine {display:flex;align-items:center;justify-content:space-between;gap:5px;padding:12px 2px 0;font:500 clamp(17px,2.2cqw,22px)/1.2 var(--journal-serif);letter-spacing:-.025em}
  .spine span {display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
  [aria-pressed="true"] .spine {color:var(--journal-green)}
  .spine :global(svg) {fill:currentColor}
  .solo .spine {display:none}
  .single-info {align-self:center;grid-column:span 2}
  .single-info h2 {margin:7px 0}
  .pagination {justify-content:center;flex-wrap:wrap;margin-top:12px;font-size:12px}
  .pagination select {max-width:48%;min-width:0;border:1px solid var(--border);border-radius:var(--radius);background:var(--bg);color:var(--text);padding:6px}
  .spread {display:grid;grid-template-columns:clamp(238px,30%,304px) minmax(0,1fr);gap:clamp(22px,4.3cqw,50px);margin-top:clamp(20px,3cqw,32px);align-items:start}
  .log {min-width:0}
  .draft-kept {display:block;font:12px/1.5 var(--font-ui);color:var(--text-muted);margin-top:5px}
  .day-head .tools {gap:1px}
  .day-head button.mobile-date {display:none}
  .byline {color:var(--text-muted);font-size:13px;margin:5px 0 15px;gap:7px;flex-wrap:wrap}
  .byline span:first-child {color:var(--journal-green);font-weight:550}
  .byline button {font-size:calc(12px * var(--ui-scale, 1));color:var(--journal-green);padding:0 5px;min-height:24px;min-width:24px}
  .question {display:grid;gap:5px;border-top:1px solid var(--border);padding-top:14px;justify-items:start}
  .question p,.question button:not(.source) {font:500 clamp(19px,2.3cqw,24px)/1.25 var(--journal-serif);letter-spacing:-.02em;color:var(--journal-ink)}
  .daybook :is(.question button,.entry,.link) {padding:0;justify-content:flex-start;border-radius:2px;max-width:100%}
  .daybook :is(.question button,.entry,.link):hover {color:var(--journal-green);background:none;text-decoration:underline;text-underline-offset:3px}
  .daybook :is(.question button:not(.source),.entry) :global(svg) {opacity:.5}
  .daybook :is(.source,.link) {font-size:12px;color:var(--journal-green)}
  .timeline {margin-top:20px}
  .timeline .link {margin-bottom:12px}
  .moment {display:grid;grid-template-columns:58px minmax(0,1fr);position:relative;padding-left:22px}
  .moment + .moment {padding-top:17px}
  .moment::before {content:"";position:absolute;left:4px;top:11px;bottom:-27px;width:1px;background:var(--border-strong)}
  .moment:last-child::before {display:none}
  .moment::after {content:"";position:absolute;left:0;top:6px;width:9px;height:9px;border-radius:50%;box-shadow:0 0 0 4px var(--bg);background:var(--journal-green)}
  .moment + .moment::after {top:23px}
  .moment.steps::after {background:var(--k-sun)}
  .moment time {color:var(--text-muted);font:500 12px/21px var(--font-ui);font-variant-numeric:tabular-nums}
  .moment > div {grid-column:2;min-width:0}
  .moment .entry,.moment h3 {font:600 calc(15px * var(--ui-scale, 1))/1.5 var(--font-ui);letter-spacing:-.012em;min-height:24px}
  .moment p {font-size:calc(14px * var(--ui-scale, 1));line-height:1.6;margin-top:3px;color:var(--text-muted);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden}
  .moment small {font-size:12px;color:var(--journal-green)}
  .steps label {display:flex;gap:8px;align-items:first baseline;margin:5px 0;cursor:pointer}
  .steps input {margin:0;accent-color:var(--journal-green);cursor:pointer}
  .steps input:checked + span {color:var(--text-muted);text-decoration:line-through}
  .capture {display:grid;gap:10px;margin:12px 0 20px;border:1px solid var(--border-strong);border-radius:12px;padding:9px;background:var(--bg);color:var(--text-muted)}
  .capture:focus-within {border-color:var(--journal-green);box-shadow:0 0 0 3px var(--accent-soft)}
  .capture textarea,.capture input {
    min-width:0;width:100%;background:transparent;color:var(--text);
    font:400 14px/1.5 var(--font-ui);border:0;outline:none;padding:4px 6px;resize:vertical;box-sizing:border-box;
  }
  .composer textarea {resize:vertical;padding:5px 0;flex:1;field-sizing:content;max-height:240px;min-height:72px}
  .composer button.primary {padding:7px}
  .daybook .capture-hint {display:none;color:var(--text-muted);font-size:12px}
  .capture:has(.composer textarea:focus) .capture-hint {display:block}
  .capture-hint kbd {font:inherit;font-weight:600}
  .blank {text-align:center;max-width:420px;padding-top:clamp(28px,10cqw,120px);margin:auto}
  .blank p {margin:10px auto 22px;max-width:340px;color:var(--text-muted)}
  .books {display:flex;justify-content:center;margin:0 auto 38px}
  .books .cover {width:35%;aspect-ratio:1.4;margin:0 -4%;transform:rotate(-12deg)}
  .books .cover:nth-child(2) {z-index:1;transform:translateY(-14%)}
  .books .cover:nth-child(3) {transform:rotate(12deg)}
  @container daybook (max-width:700px) {
    .spread {display:flex;flex-direction:column;align-items:stretch;gap:18px}
    .spread aside:not(.expanded) {display:none}
    .day-head button.mobile-date {display:inline-flex}
    .daybook .tools button {min-width:36px;min-height:38px}
    .day-head h2 {font-size:clamp(22px,6cqw,28px)}
    .top .tools {gap:6px}
    .shelf .cover {height:clamp(62px,13cqw,90px)}
    .spine {padding-top:9px;font-size:16px}
    .capture :is(input,textarea) {font-size:16px}
    .byline {font-size:12px;margin:3px 0 10px}
    .moment {grid-template-columns:47px minmax(0,1fr);padding-left:17px}
    .moment p {font-size:13px}
    .moment time {font-size:11px}
    .steps label {min-height:28px}
    .steps input {width:16px;height:16px}
  }
  @container daybook (max-width:460px) {
    .top .quiet span,.top .primary :global(.icon),.spine :global(.icon) {display:none}
    .top button.primary {padding:10px; white-space:nowrap}
    .shelf {gap:8px}
    .shelf .volume {padding-bottom:8px}
    .spine {font-size:15px;line-height:1.15;padding-inline:0}
    .single-info {padding-left:8px}
    .single-info h2 {font-size:22px}
    .pagination {gap:2px}
    .day-head .tools {gap:0}
    .day-head button {padding:5px}
    .daybook h1 {font-size:30px}
  }
  @container daybook (max-width:310px) {
    .top,.day-head {flex-wrap:wrap}
    .top .primary span {display:none}
    .top .primary :global(.icon) {display:block}
    .shelf:not(.solo) {display:flex;overflow-x:auto;padding-bottom:4px}
    .shelf:not(.solo) .volume {flex:0 0 74px}
    .composer {flex-wrap:wrap}
    .composer textarea {flex:1 0 100%;min-height:72px}
    .composer button.primary {margin-left:auto}
    .moment {grid-template-columns:minmax(0,1fr);gap:2px}
    .moment > div {grid-column:1}
    .shelf .cover {height:62px}
    .spine {font-size:13px}
    .pagination select {max-width:42%}
  }
</style>
