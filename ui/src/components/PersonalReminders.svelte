<script lang="ts">
  import { localMinute } from "../lib/local-day";
  import WindowsAlerts from "./WindowsAlerts.svelte";
  import { finish, reminders, saveReminder, snooze, type Reminder, type Repeat } from "../lib/personal-reminders.svelte";

  let title = $state("");
  let when = $state(localMinute(new Date(Date.now() + 3600000)));
  let repeat = $state<Repeat>("once");
  let editing = $state<Reminder>();
  let saving = $state(false);
  let field: HTMLInputElement;
  function edit(r?: Reminder) {
    editing = r && { ...r };
    reminders.error = "";
    title = r?.title ?? "";
    when = localMinute(new Date(r?.alert ?? Date.now() + 3600000));
    repeat = r?.repeat ?? "once";
    field?.focus();
  }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    try {
      if (await saveReminder(title, when, repeat, editing)) edit();
    } finally {
      saving = false;
    }
  }
</script>

<section aria-label="Personal reminders">
  <h3>{editing ? "Reschedule reminder" : "New reminder"}</h3>
  <p>Saved on this device for this vault. Alerts appear here while Kandinsky is open or when you return.</p>
  <form onsubmit={submit}>
    <input required readonly={saving} maxlength="200" bind:this={field} bind:value={title} aria-label="Reminder title" placeholder="What should I remember?" />
    <input required readonly={saving} type="datetime-local" bind:value={when} aria-label="Remind me at" />
    <select disabled={saving} aria-label="Repeat reminder" bind:value={repeat}>
      <option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
    </select>
    <button class="btn primary" disabled={saving}>{editing ? "Save changes" : "Add reminder"}</button>
    {#if editing}<button type="button" class="btn" disabled={saving} onclick={() => edit()}>Cancel</button>{/if}
  </form>
  {#if reminders.error}<p role="alert">{reminders.error}</p>{/if}
  {#each reminders.items as r (r.id)}
    <div class="item">
      <div><strong>{r.title}</strong><p>{r.notified ? "Due · " : ""}{new Date(r.alert).toLocaleString()} · {r.repeat}</p></div>
      {#if r.notified}
        <button class="btn" disabled={saving} onclick={() => finish(r)}>Done</button>
        <button class="btn" disabled={saving} onclick={() => snooze(r)}>Snooze 10 min</button>
      {/if}
      <button class="btn" disabled={saving} onclick={() => edit(r)}>Reschedule</button>
      <button class="btn" disabled={saving} onclick={async () => { if (await finish(r, true) && editing?.id === r.id) edit(); }}>Remove</button>
    </div>
  {/each}
  <WindowsAlerts />
</section>
<style>
  section { padding: 18px; font-size: 13px; }
  h3, p { margin: 0 0 6px; }
  p { color: var(--text-muted); line-height: 1.5; }
  form, .item { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding: 12px 0; }
  .item { border-top: 1px solid var(--border); }
  .item div, input:first-child { flex: 1 1 180px; min-width: 0; overflow-wrap: anywhere; }
  input, select { background:var(--bg); color:var(--text); padding: 7px; border: 1px solid var(--border); border-radius: var(--radius); max-width:100%; }
  [role="alert"] { color:var(--red); }
</style>
