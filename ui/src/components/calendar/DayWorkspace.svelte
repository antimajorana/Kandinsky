<script module lang="ts">
  // unsaved drafts by note path, kept across workspaces: one closed during a conflict comes back with it next time.
  // `owner`: the workspace that kept or took it up; only it drops the draft, so another one's save never loses it
  const savedDrafts = new Map<string, { text: string; mtime: number | undefined; conflict?: boolean; owner: symbol; writer:string }>();
</script>

<script lang="ts">
  // Unified Day Workspace: pairs chronological Day Events & Tasks with that day's lazy Daily Note editor (`@container` responsive).
  import { onDestroy, onMount } from "svelte";
  import Icon from "../Icon.svelte";
  import PrivateDraftNotice from "../PrivateDraftNotice.svelte";
  import { draftOwner, storeDraft, type Draft } from "../../lib/private-drafts";
  import ShelfArt from "../research/ShelfArt.svelte";
  import EventPopover, { type AnchorRect } from "./EventPopover.svelte";
  import { api, apiBase, ApiError } from "../../lib/api";
  import { diff } from "../../lib/frontmatter-edit";
  import { openPath } from "../../lib/dock";
  import { createEditor, type KandinskyEditor } from "../../lib/editor/create";
  import { phone } from "../../lib/phone.svelte";
  import { app, toast } from "../../lib/state.svelte";
  import { errText } from "../../lib/text";
  import { onVaultChange } from "../../lib/vault";
  import type { CalendarEvent, DayLogInfo, WeekStart } from "../../lib/types";
  import { addDays, colorSpec, formatDayHeading, isVideoMeetingUrl, monthGridDays, parseIso, todayIso, weekdayNames } from "./calendar-dates";

  let {
    date,
    events = [],
    weekStart = "monday",
    ondatechange,
    onrefresh,
    ontoggle,
  }: {
    date: string;
    events: CalendarEvent[];
    weekStart?: WeekStart;
    ondatechange: (iso: string) => void;
    onrefresh: () => void;
    ontoggle?: (ev: CalendarEvent) => void | Promise<void>;
  } = $props();

  const today = todayIso();
  let dayInfo = $state<DayLogInfo | null>(null);
  let loadingNote = $state(false);
  let saving = $state(false);
  let dirty = $state(false);
  // the note changed on disk under unsaved edits (a 409, or created elsewhere): autosave stops until the user chooses
  let conflict = $state(false);
  let noteError = $state("");
  let scheduleOpen = $state(true);
  let pickerOpen = $state(false);
  let editingEvent = $state<CalendarEvent | null | "new">(null);
  let anchorRect = $state<AnchorRect | null>(null);
  let editorHost = $state<HTMLElement>();

  let editor: KandinskyEditor | null = null;
  let loadedFor = "";
  let dirtyPath = "";
  let dirtyMtime: number | undefined;
  let dirtySeq = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let inFlightSave: Promise<void> | null = null;
  let draftSnapshot: { path: string; text: string; mtime: number | undefined } | null = null;
  const me = Symbol("day-workspace");
  const scope = (path:string) => "calendar:" + JSON.stringify([apiBase(), app.workspace?.root, path]);
  let writer = $state(draftOwner());
  let copyStatus = $state<"saved" | "failed" | "">("");
  function protectDraft(path:string, text:string) {
    const seq = dirtySeq;
    copyStatus = "";
    void storeDraft(scope(path), writer, {text,mtime:dirtyMtime,conflict}).then(
      () => { if (dirty && dirtySeq === seq && dirtyPath === path) copyStatus = "saved"; },
      () => { if (dirty && dirtySeq === seq && dirtyPath === path) copyStatus = "failed"; }
    );
  }
  function dropDraft(path:string, owner = writer) {
    const key = scope(path);
    const held = savedDrafts.get(key);
    if (held?.writer === owner && held.owner !== me) return;
    if (held?.owner === me && held.writer === owner) savedDrafts.delete(key);
    if (owner === writer) copyStatus = "";
    void storeDraft(key,owner).catch(() => toast("Draft cleanup failed", "An earlier Daily Note draft may still be on this device.", "error"));
  }
  function resumeDraft(copy:Draft) {
    if (!("text" in copy) || dirty || saving || loadingNote || !dayInfo || dayInfo.day !== date || dayInfo.path !== dirtyPath) return false;
    const info = dayInfo;
    dirty = true;
    dirtySeq++;
    dirtyMtime = copy.mtime;
    conflict = !!copy.conflict || (copy.mtime === undefined ? info.exists : !info.exists || copy.mtime !== info.mtime);
    draftSnapshot = {path:info.path,text:copy.text,mtime:copy.mtime};
    dayInfo = {...info,text:copy.text};
    mountEditor(dayInfo);
    protectDraft(info.path,copy.text);
    return true;
  }
  /** A draft this closing workspace could not save: kept for when the day is opened again (another's left alone). */
  const keepDraft = (path: string, text: string, mtime: number | undefined, conflicted: boolean, source = writer) => {
    const held = savedDrafts.get(scope(path));
    if (!held || held.owner === me) savedDrafts.set(scope(path), { text, mtime, conflict: conflicted, owner: me, writer: source });
  };

  // Mini-month picker state follows selected date when opened.
  let pickYear = $state(parseIso(today).getFullYear());
  let pickMonth0 = $state(parseIso(today).getMonth());

  const dayEvents = $derived(
    events
      .filter((e) => e.date <= date && e.end_date >= date)
      .sort((a, b) => Number(a.all_day) - Number(b.all_day) || (a.start ?? "").localeCompare(b.start ?? "") || a.title.localeCompare(b.title)),
  );

  async function flushSave(
    path = dirtyPath,
    text = editor?.view.state.doc.toString() ?? draftSnapshot?.text ?? "",
    keepalive = false,
  ): Promise<void> {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!dirty || !path || conflict) return;
    if (keepalive) {
      const seqAtStart = dirtySeq;
      const mtimeAtStart = dirtyMtime;
      const source = writer;
      const live = () => dirtyPath === path && dirtySeq === seqAtStart;
      void api.putFile(path, text, mtimeAtStart, false, true, mtimeAtStart === undefined).then((r) => {
        if (r.written === false) {
          keepDraft(path, text, mtimeAtStart, true, source); // created elsewhere: the typed text comes back with a conflict
          if (live()) conflict = true; // its mtime is not adopted, or the next save would overwrite it
        } else if (live()) {
          dirtyMtime = r.mtime;
          dirty = false;
          if (draftSnapshot?.path === path) draftSnapshot = null;
          dropDraft(path, source);
        }
      }).catch((err) => {
        // not saved: the text is kept, a 409 as a conflict (another write is not overwritten when it comes back)
        const clash = err instanceof ApiError && err.status === 409;
        keepDraft(path, text, mtimeAtStart, clash, source);
        if (clash && live()) conflict = true;
      });
      return;
    }
    while (inFlightSave) {
      await inFlightSave;
    }
    if (!dirty || !path || conflict) return;
    const run = (async () => {
      while (dirty && !conflict) {
        const seqAtStart = dirtySeq;
        const savePath = dirtyPath || path;
        // the editor holds the note: it takes a template's or an automation's edits itself (apply_here), as the Editor pane
        const held = !!editor && loadedFor.endsWith(`:${savePath}`);
        const saveText = held && editor
          ? editor.view.state.doc.toString()
          : (draftSnapshot?.path === savePath ? draftSnapshot.text : text);
        const saveMtime = dirtyMtime;
        saving = true;
        try {
          const r = await api.putFile(savePath, saveText, saveMtime, held, false, saveMtime === undefined);
          if (r.written === false) {
            conflict = true;
            toast("Daily Note not saved", `${savePath} was created elsewhere: load it, or keep your version.`, "error");
            break;
          }
          dirtyMtime = r.mtime;
          if (dirtySeq === seqAtStart) dropDraft(savePath);
          if (draftSnapshot && draftSnapshot.path === savePath && dirtySeq === seqAtStart) {
            draftSnapshot = null;
          }
          if (dayInfo && dayInfo.path === savePath) {
            dayInfo = { ...dayInfo, exists: true, mtime: r.mtime, text: saveText };
          }
          if (dirtySeq === seqAtStart) dirty = false;
          if (held && r.template?.text !== undefined) await applyTemplate(savePath, r.template.template, r.template.added, lf(r.template.text), saveText, r.template.automation ?? false);
          onrefresh();
        } catch (err) {
          // the disk's mtime is not adopted here: that would let the next save silently overwrite the other change
          if (err instanceof ApiError && err.status === 409) conflict = true;
          else toast("Could not save Daily Note", errText(err), "error");
          break;
        } finally {
          saving = false;
        }
      }
    })();
    inFlightSave = run;
    try {
      await run;
    } finally {
      if (inFlightSave === run) inFlightSave = null;
    }
  }

  const lf = (t: string) => t.replace(/\r\n/g, "\n");

  /** A template's or automation's edit this save brought (apply_here), merged in as one edit of the editor's own, as the
   *  Editor pane does: the next save writes it on the mtime just adopted, so the rewrite is no conflict. */
  async function applyTemplate(path: string, name: string, added: string[], merged: string, base: string, automation = false): Promise<void> {
    const now = () => (editor && loadedFor.endsWith(`:${path}`) ? editor.view.state.doc.toString() : null);
    const cur = now();
    if (cur === null) return;
    // an automation's property edits are named "<rule> (<file>.base)" (core automations.rs), a template by its stem
    const auto = name === "" || /\.base\)$/.test(name);
    if (cur !== base) {
      // an automation's edit is already on disk, also when a template ran with it: merging the template again would drop it
      if (auto || automation) {
        const typed = diff(base, cur), edit = diff(base, merged);
        if (!typed || !edit) return;
        const shift = typed.insert.length - (typed.to - typed.from);
        const at = edit.to <= typed.from ? edit : edit.from >= typed.to ? { from: edit.from + shift, to: edit.to + shift, insert: edit.insert } : null;
        // overlapping what was typed: the conflict bar, else the loop's next save drops the edit already on disk
        if (!at) { conflict = true; return; }
        merged = cur.slice(0, at.from) + at.insert + cur.slice(at.to);
      } else {
        const again = await api.mergeTemplate(path, name, cur).catch(() => null);
        if (!again?.text || now() !== cur) return;
        merged = lf(again.text);
      }
      base = cur;
    }
    const change = diff(base, merged);
    if (!change || !editor) return;
    editor.view.dispatch({ changes: change, userEvent: "input.template" });
    const rule = name.match(/^(.+?) \(.+\.base\)$/)?.[1] ?? name;
    toast(!auto ? `Template “${name}” applied` : rule ? `Automation “${rule}” updated this note` : "An automation updated this note", `${auto ? "Set" : "Added"} ${added.join(", ")}`, "info");
  }

  /** Drops the unsaved edits and shows the note as it is on disk. */
  async function loadDiskVersion(): Promise<void> {
    if (dirtyPath) dropDraft(dirtyPath);
    dirty = false;
    conflict = false;
    draftSnapshot = null;
    loadedFor = "";
    await loadDay(date);
  }

  /** Writes the unsaved edits over what is on disk now, as the user chose. */
  async function keepMine(): Promise<void> {
    const path = dirtyPath;
    if (!path) return;
    try {
      dirtyMtime = (await api.file(path)).mtime;
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) { toast("Could not save Daily Note", errText(err), "error"); return; }
      dirtyMtime = undefined; // gone meanwhile: written as a new file
    }
    conflict = false;
    await flushSave(path);
  }

  function scheduleSave(path: string): void {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void flushSave(path); }, 450);
  }

  async function refreshCurrentDayMetadata(): Promise<void> {
    const targetDate = date;
    try {
      const info = await api.dayLog(targetDate);
      if (targetDate !== date) return;
      if (dirty || inFlightSave) {
        // changed on disk under unsaved edits: say so now rather than at the next save
        // (only a newer mtime: an answer sent before our own last save carries an older one)
        if (dirty && !inFlightSave && info.path === dirtyPath && info.exists && (dirtyMtime === undefined || (info.mtime ?? 0) > dirtyMtime)) conflict = true;
        return;
      }
      dayInfo = info;
      dirtyPath = info.path;
      dirtyMtime = info.mtime;
      if (editor && info.text !== editor.view.state.doc.toString()) {
        editor.setDoc(info.text);
      }
    } catch { /* silent background sync */ }
  }

  async function loadDay(targetDate: string): Promise<void> {
    if (dirty && dirtyPath) await flushSave();
    while (inFlightSave) await inFlightSave;
    if (dirty && dirtyPath) {
      const unsaved = editor?.view.state.doc.toString() ?? draftSnapshot?.text;
      if (unsaved !== undefined) {
        keepDraft(dirtyPath, unsaved, dirtyMtime, conflict);
      }
      toast("Kept unsaved draft", `${dirtyPath} could not be saved yet.`, "error");
    }
    loadingNote = true;
    noteError = "";
    try {
      const info = await api.dayLog(targetDate);
      if (targetDate !== date) return;
      const pending = savedDrafts.get(scope(info.path));
      writer = pending?.writer ?? draftOwner();
      copyStatus = "";
      if (pending) {
        pending.owner = me; // taken up here: this workspace's save or "Load disk version" now drops it
        dayInfo = { ...info, text: pending.text };
        dirty = true;
        dirtySeq += 1;
        draftSnapshot = { path: info.path, text: pending.text, mtime: pending.mtime };
        dirtyPath = info.path;
        // the draft keeps the mtime it was based on: a note written (or created) meanwhile is a conflict, not overwritten
        dirtyMtime = pending.mtime;
        conflict = !!pending.conflict || (pending.mtime === undefined ? info.exists : pending.mtime !== info.mtime);
        loadedFor = `${info.day}:${info.path}`;
        mountEditor(dayInfo);
        protectDraft(info.path,pending.text);
      } else {
        dayInfo = info;
        dirty = false;
        conflict = false;
        draftSnapshot = null;
        dirtyPath = info.path;
        dirtyMtime = info.mtime;
        loadedFor = `${info.day}:${info.path}`;
        mountEditor(info);
      }
    } catch (err) {
      if (targetDate === date) noteError = errText(err);
    } finally {
      if (targetDate === date) loadingNote = false;
    }
  }

  function mountEditor(info: DayLogInfo): void {
    editor?.destroy();
    editor = null;
    if (!editorHost) return;
    editor = createEditor({
      parent: editorHost,
      doc: info.text,
      path: info.path,
      vim: app.vimEnabled && !phone.on,
      caretEnd: true,
      onChange: (typed) => {
        if (!typed) return;
        dirty = true;
        dirtySeq += 1;
        draftSnapshot = {
          path: info.path,
          text: editor?.view.state.doc.toString() ?? info.text,
          mtime: dirtyMtime,
        };
        protectDraft(info.path, draftSnapshot.text);
        scheduleSave(info.path);
      },
      onSave: () => {
        dirty = true;
        dirtySeq += 1;
        draftSnapshot = {
          path: info.path,
          text: editor?.view.state.doc.toString() ?? info.text,
          mtime: dirtyMtime,
        };
        protectDraft(info.path, draftSnapshot.text);
        void flushSave(info.path);
      },
      onOpenLink: (target, opts) => {
        openPath(target, undefined, { beside: opts?.beside });
      },
    });
  }

  $effect(() => {
    const key = `${date}`;
    if (loadedFor.startsWith(`${key}:`) && editor) return;
    void loadDay(date);
  });

  $effect(() => {
    if (editorHost && dayInfo && !editor && loadedFor === `${dayInfo.day}:${dayInfo.path}`) {
      mountEditor(dayInfo);
    }
  });

  let offVault: (() => void) | undefined;
  const onBeforeUnload = () => {
    if (dirty && dirtyPath) {
      const text = editor?.view.state.doc.toString() ?? draftSnapshot?.text ?? "";
      void flushSave(dirtyPath, text, true);
    }
  };
  onMount(() => {
    window.addEventListener("beforeunload", onBeforeUnload);
    offVault = onVaultChange(() => {
      if (dayInfo) void refreshCurrentDayMetadata();
    });
  });

  onDestroy(() => {
    window.removeEventListener("beforeunload", onBeforeUnload);
    offVault?.();
    clearTimeout(saveTimer);
    if (dirty && dirtyPath) {
      const text = editor?.view.state.doc.toString() ?? draftSnapshot?.text ?? "";
      // a conflict is not saved over: its draft is kept for when this day is opened again
      if (conflict) keepDraft(dirtyPath, text, dirtyMtime, true);
      else void flushSave(dirtyPath, text, true);
    }
    editor?.destroy();
    editor = null;
  });

  async function openInFullPane(): Promise<void> {
    if (!dayInfo) return;
    if (dirty) {
      await flushSave();
      while (inFlightSave) await inFlightSave;
      if (dirty) return;
    } else {
      while (inFlightSave) await inFlightSave;
      if (!dayInfo.exists) {
        const created = await api.ensureDayLog(date);
        dayInfo = created;
        dirtyMtime = created.mtime;
      }
    }
    openPath(dayInfo.path);
  }

  function rectOf(el: HTMLElement): AnchorRect {
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, bottom: r.bottom, right: r.right };
  }

  function openScheduleItem(ev: CalendarEvent, trigger?: HTMLElement): void {
    setEditing(ev, trigger ? rectOf(trigger) : null);
  }

  function setEditing(ev: CalendarEvent, rect: AnchorRect | null = null): void {
    if (ev.editable) {
      anchorRect = rect;
      editingEvent = ev;
    } else if (ev.path) {
      openPath(ev.path, ev.line ?? undefined);
    }
  }

  async function toggleDayTask(ev: CalendarEvent): Promise<void> {
    if (ev.completed) return;
    if (ontoggle) {
      await ontoggle(ev);
      await refreshCurrentDayMetadata();
      return;
    }
    if (!ev.path || !ev.line) return;
    try {
      await api.tickTask(ev.path, ev.line);
      onrefresh();
      await refreshCurrentDayMetadata();
    } catch (err) {
      toast("Could not complete task", errText(err), "error");
    }
  }

  const miniDays = $derived(monthGridDays(pickYear, pickMonth0, weekStart));
</script>

<div class="day-workspace" data-testid="day-workspace">
  <header class="day-head">
    <div class="day-nav">
      <div class="picker-wrap">
        <button type="button" class="day-title-btn" aria-expanded={pickerOpen} onclick={() => {
          const d = parseIso(date);
          pickYear = d.getFullYear();
          pickMonth0 = d.getMonth();
          pickerOpen = !pickerOpen;
        }}>
          <span>{formatDayHeading(date)}</span>
          <Icon name="chevron-down" size={13} />
        </button>
        {#if pickerOpen}
          <div class="mini-pop">
            <div class="mini-head">
              <button type="button" onclick={() => {
                const m = new Date(pickYear, pickMonth0 - 1, 1);
                pickYear = m.getFullYear(); pickMonth0 = m.getMonth();
              }}><Icon name="arrow-left" size={12} /></button>
              <span>{new Date(pickYear, pickMonth0, 1).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</span>
              <button type="button" onclick={() => {
                const m = new Date(pickYear, pickMonth0 + 1, 1);
                pickYear = m.getFullYear(); pickMonth0 = m.getMonth();
              }}><Icon name="arrow-right" size={12} /></button>
            </div>
            <div class="mini-grid">
              {#each weekdayNames(weekStart) as dn (dn)}<span class="mini-dow">{dn.slice(0, 2)}</span>{/each}
              {#each miniDays as md (md.iso)}
                <button type="button" class="mini-cell" class:out={!md.inMonth} class:sel={md.iso === date} class:today={md.iso === today}
                  onclick={() => { pickerOpen = false; ondatechange(md.iso); }}>{md.day}</button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
      <div class="nav-steps">
        <button type="button" class="nav-btn" aria-label="Previous day" onclick={() => ondatechange(addDays(date, -1))}><Icon name="arrow-left" size={14} /></button>
        <button type="button" class="today-btn" class:is-today={date === today} onclick={() => ondatechange(today)}>Today</button>
        <button type="button" class="nav-btn" aria-label="Next day" onclick={() => ondatechange(addDays(date, 1))}><Icon name="arrow-right" size={14} /></button>
      </div>
    </div>
    <div class="day-actions">
      <button type="button" class="schedule-toggle" aria-expanded={scheduleOpen} onclick={() => (scheduleOpen = !scheduleOpen)}>
        {scheduleOpen ? "Hide schedule" : `Schedule (${dayEvents.length})`}
      </button>
      <button type="button" class="new-ev-btn" data-testid="day-new-event" onclick={(e) => { anchorRect = rectOf(e.currentTarget as HTMLElement); editingEvent = "new"; }}>
        <Icon name="plus" size={13} /> Add event
      </button>
      <button type="button" class="ghost-btn" onclick={() => void openInFullPane()} title="Open Daily Note tab">
        <Icon name="external-link" size={13} /> Open note
      </button>
    </div>
  </header>

  <div class="workspace-body" class:no-sched={!scheduleOpen}>
    {#if scheduleOpen}
      <aside class="sched-col">
        <div class="sched-head">
          <h3>Schedule & due items</h3>
          <span class="count">{dayEvents.length}</span>
        </div>
        {#if dayEvents.length === 0}
          <p class="empty-sched">Nothing scheduled.</p>
          <div class="landscape"><ShelfArt /></div>
        {:else}
          <ul class="sched-list">
            {#each dayEvents as ev (ev.occurrence_id)}
              {@const c = colorSpec(ev.color)}
              <li class="ev-item">
                {#if ev.source === "task"}
                  <input
                    type="checkbox"
                    class="kandinsky-check ev-tick"
                    checked={ev.completed}
                    disabled={ev.completed}
                    aria-label="Done: {ev.title}"
                    onchange={() => void toggleDayTask(ev)}
                  />
                {:else}
                  <span class="ev-dot" style:background={c.dot}></span>
                {/if}
                <button type="button" class="ev-main" onclick={(e) => openScheduleItem(ev, e.currentTarget as HTMLElement)}>
                  <span class="ev-time">{ev.all_day ? "All day" : `${ev.start ?? ""}${ev.end ? `–${ev.end}` : ""}`}</span>
                  <span class="ev-title" class:done={ev.completed}>{ev.title}</span>
                  {#if ev.location && !isVideoMeetingUrl(ev.location)}<span class="ev-loc">{ev.location}</span>{/if}
                </button>
                {#if ev.location && isVideoMeetingUrl(ev.location)}
                  <a class="join-link" href={ev.location} target="_blank" rel="noopener noreferrer">Join</a>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </aside>
    {/if}

    <section class="note-col">
      <div class="note-status">
        <span class="note-path">{dayInfo?.path ?? `Daily Note · ${date}`}</span>
        <span class="draft-pill" class:saved={dayInfo?.exists && !dirty}>
          {#if saving}Saving…{:else if dirty && copyStatus === "saved"}Draft saved on this device{:else if conflict}Not saved{:else if dirty}Unsaved changes{:else if dayInfo?.exists}Saved{:else}Draft — created when you start writing{/if}
        </span>
      </div>
      {#if dayInfo && dayInfo.day === date && !loadingNote}
        <PrivateDraftNotice scope={scope(dayInfo.path)} owner={writer} active={dirty || saving} resume={resumeDraft}/>
      {/if}
      {#if dirty && copyStatus === "failed"}
        <p class="err" role="alert">Draft recovery is unavailable. Save before closing.</p>
      {/if}
      {#if conflict}
        <div class="conflict-bar" role="alert" data-testid="day-note-conflict">
          <span>The Daily Note changed on disk while you were editing.</span>
          <span class="conflict-actions">
            <button type="button" class="ghost-btn" onclick={() => void loadDiskVersion()}>Load disk version</button>
            <button type="button" class="new-ev-btn" onclick={() => void keepMine()}>Keep mine (overwrite)</button>
          </span>
        </div>
      {/if}
      {#if noteError}
        <p class="err">{noteError}</p>
      {:else if loadingNote && !dayInfo}
        <p class="loading">Loading note…</p>
      {/if}
      <div class="editor-host" bind:this={editorHost} data-testid="day-note-editor"></div>
    </section>
  </div>
</div>

{#if editingEvent}
  <EventPopover
    initial={editingEvent === "new" ? null : editingEvent}
    defaultDate={date}
    {anchorRect}
    onclose={() => { editingEvent = null; anchorRect = null; }}
    onsaved={() => { onrefresh(); void refreshCurrentDayMetadata(); }}
  />
{/if}

<style>
  .day-workspace { container-type: inline-size; display: flex; flex-direction: column; flex: 1; min-height: 0; background: var(--bg); }
  .day-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px var(--calendar-gutter, 16px); flex-wrap: wrap; }
  .day-nav, .nav-steps { display: flex; align-items: center; gap: 6px; }
  .day-nav { flex-wrap: wrap; min-width: 0; }
  .nav-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-sm); color: var(--text-muted); }
  .nav-btn:hover, .today-btn:hover, .ghost-btn:hover, .schedule-toggle:hover { background: var(--bg-hover); color: var(--text); }
  .today-btn, .ghost-btn, .schedule-toggle { padding: 5px 8px; border-radius: var(--radius-sm); font-size: calc(12px * var(--ui-scale, 1)); color: var(--text-muted); display: inline-flex; align-items: center; gap: 5px; }
  .today-btn.is-today { color: var(--journal-green); background: var(--journal-wash); }
  .picker-wrap { position: relative; }
  .day-title-btn { display: inline-flex; align-items: center; gap: 6px; font: 500 calc(clamp(20px, 3cqw, 30px) * var(--ui-scale, 1))/1.2 var(--journal-serif); letter-spacing: -.025em; color: var(--journal-ink); padding: 4px 0; text-align: left; }
  .day-title-btn:hover { color: var(--journal-green); }
  .day-title-btn :global(svg) { flex: none; }
  .mini-pop { position: absolute; top: calc(100% + 6px); left: 0; z-index: 40; width: 236px; padding: 10px; border-radius: var(--radius-lg); background: var(--bg-elev); border: 1px solid var(--border-strong); box-shadow: var(--shadow-pop); }
  .mini-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: calc(12px * var(--ui-scale, 1)); font-weight: 600; color: var(--heading); }
  .mini-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; text-align: center; }
  .mini-dow { font-size: calc(10px * var(--ui-scale, 1)); color: var(--text-faint); padding: 2px 0; }
  .mini-cell { height: 26px; border-radius: 5px; font-size: calc(11.5px * var(--ui-scale, 1)); color: var(--text); font-variant-numeric: tabular-nums; }
  .mini-cell.out { color: var(--text-faint); opacity: .5; }
  .mini-cell:hover { background: var(--bg-hover); }
  .mini-cell.today { border: 1px solid var(--journal-green); color: var(--journal-green); }
  .mini-cell.sel { background: var(--journal-green); color: var(--bg); font-weight: 600; }
  .day-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .new-ev-btn { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 5px 11px; border-radius: var(--radius); background: var(--journal-green); color: var(--bg); font-size: calc(12px * var(--ui-scale, 1)); font-weight: 600; }
  .new-ev-btn:hover { box-shadow: inset 0 0 0 999px color-mix(in srgb, currentColor 12%, transparent); }
  .workspace-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(210px, 28%) minmax(0, 1fr); gap: clamp(14px, 3cqw, 34px); margin-inline: var(--calendar-gutter, 16px); }
  .workspace-body.no-sched { grid-template-columns: minmax(0, 1fr); }
  .sched-col { align-self: start; max-height: 100%; box-sizing: border-box; padding: 16px; overflow: auto; display: flex; flex-direction: column; gap: 8px; background: var(--journal-wash); border: 1px solid var(--border); border-radius: 12px; }
  .sched-head { display: flex; align-items: center; justify-content: space-between; }
  .sched-head h3 { margin: 0; font: 500 calc(19px * var(--ui-scale, 1))/1.2 var(--journal-serif); letter-spacing: -.025em; color: var(--journal-ink); }
  .landscape { margin: 0 -16px -16px; }
  :global(html.eink) .landscape { display: none; }
  .count { font-size: calc(11px * var(--ui-scale, 1)); padding: 1px 7px; border-radius: 999px; color: var(--journal-green); font-variant-numeric: tabular-nums; }
  .empty-sched { margin: 8px 0; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text-faint); }
  .sched-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
  .ev-item { display: flex; align-items: center; gap: 8px; padding: 7px 0; border-top: 1px solid var(--border); }
  .ev-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .ev-tick { flex: none; cursor: pointer; }
  .ev-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; text-align: left; }
  .ev-time { font-size: calc(11px * var(--ui-scale, 1)); color: var(--text-faint); font-variant-numeric: tabular-nums; }
  .ev-title { font-size: calc(13px * var(--ui-scale, 1)); font-weight: 500; color: var(--heading); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
  .ev-main:hover .ev-title { color: var(--journal-green); text-decoration: underline; }
  .ev-title.done { text-decoration: line-through; opacity: .6; }
  .ev-loc { font-size: calc(11px * var(--ui-scale, 1)); color: var(--text-muted); }
  .join-link { padding: 3px 8px; border-radius: var(--radius-sm); background: var(--journal-green); color: var(--bg); font-size: calc(11px * var(--ui-scale, 1)); font-weight: 600; text-decoration: none; flex: none; }
  .note-col { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
  .note-status { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border); font-size: calc(11.5px * var(--ui-scale, 1)); color: var(--text-faint); }
  .note-path { font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .draft-pill { color: var(--text-muted); text-align: right; }
  .draft-pill.saved { color: var(--journal-green); }
  .conflict-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 8px 18px; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text); background: color-mix(in srgb, var(--yellow) 14%, var(--bg)); border-bottom: 1px solid var(--border); }
  .conflict-actions { display: inline-flex; gap: 8px; }
  .editor-host { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 0 24px; }
  .loading, .err { padding: 14px 18px; margin: 0; font-size: calc(12.5px * var(--ui-scale, 1)); color: var(--text-faint); }
  .err { color: var(--red); }

  @container (max-width: 759px) {
    .workspace-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); }
    .sched-col { max-height: 150px; padding: 12px; }
    .landscape { display: none; }
    .day-actions button, .nav-steps button { min-height: 36px; }
  }
</style>
