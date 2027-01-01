// Device-only reminders. A snooze moves the next alert, never the recurring schedule.
import { vaultScoped } from "./api";
import { app, toast } from "./state.svelte";
import { untrack } from "svelte";
import { localMinute } from "./local-day";

export type Repeat = "once" | "daily" | "weekly";
export type Reminder = { id: string; title: string; due: number; alert: number; repeat: Repeat; notified: boolean };
// The desktop can reuse one origin for different folders across launches.
const key = () => vaultScoped("kandinsky.reminders.v1:" + app.workspace?.root);
export const reminders = $state<{ items: Reminder[]; error: string }>({ items: [], error: "" });
const readError = "Unable to read reminders on this device. Existing data was left untouched.";

type Desktop = {
  __kandinskyNativeWeb?: boolean;
  __TAURI_INTERNALS__?: { invoke(name: string, args: {scope: string; times: number[]}): Promise<number> };
};
const desktop = globalThis as Desktop;
export const supportsSchedule = !!desktop.__kandinskyNativeWeb && !!desktop.__TAURI_INTERNALS__;
export const windowsAlerts = $state({ enabled: false, pending: false, error: "", count: 0 });
const storageError = "Couldn’t save Windows alert preferences. Check storage permissions and available space.";
let unsaved: { scope: string; enabled: boolean } | undefined;
let pendingDelivery = Promise.resolve();
let requested: { id: string } | undefined;

function resetAlerts(error = "") {
  requested = undefined;
  windowsAlerts.pending = false;
  windowsAlerts.count = 0;
  windowsAlerts.error = error;
}

function upcoming() {
  const now = Date.now();
  return [...new Set(reminders.items.filter(r => !r.notified && r.alert > now)
    .map(r => r.alert))].sort((a,b) => a - b).slice(0, 64);
}

// Keep OS alerts anonymous. The same instant needs only one notification.
// Schedule the next occurrence only, as recurrence advances when marked done.
function syncAlerts(reason: "change" | "explicit" | "recover" = "change") {
  if (!supportsSchedule || !app.workspace) return;
  const force = reason === "explicit";
  const scope = key();
  const preference = scope + ":windows";
  let saved: string | null;
  try { saved = localStorage.getItem(preference); }
  catch { return resetAlerts(storageError); }
  const enabled = saved === "on";
  windowsAlerts.enabled = enabled;
  if (unsaved?.scope === scope && unsaved.enabled !== enabled) return resetAlerts(storageError);
  unsaved = undefined;
  if (!enabled && saved !== "clear") return resetAlerts();
  if (enabled && reminders.error === readError && !force) return resetAlerts(readError);
  const id = JSON.stringify([scope, enabled, enabled ? upcoming() : []]);
  if (!force && requested?.id === id) return;
  // The window that wrote "clear" owns the cancellation. A storage event
  // invalidates our older work, but must not queue a second cancellation.
  // Another renderer can still see "clear" just after the writer releases
  // the lock. Startup and the periodic check recover an abandoned request.
  if (!enabled && reason === "change") {
    resetAlerts();
    windowsAlerts.pending = true;
    return;
  }
  const task = { id };
  requested = task;
  const current = () => requested === task && scope === key();
  windowsAlerts.pending = true;
  windowsAlerts.error = "";

  // Another window may edit the list or turn alerts off while this request waits.
  // Hold a separate lock across IPC so a cancellation always follows older work.
  async function deliver() {
    if (!current()) return;
    if (localStorage.getItem(preference) !== saved) return syncAlerts();
    if (enabled && !read()) return resetAlerts(readError);
    const times = enabled ? upcoming() : [];
    task.id = JSON.stringify([scope, enabled, times]);
    const count = await desktop.__TAURI_INTERNALS__!.invoke("schedule_reminders", {scope, times});
    if (!current()) return;
    if (localStorage.getItem(preference) !== saved) return syncAlerts();
    windowsAlerts.count = count;
    if (!enabled) localStorage.removeItem(preference);
  }
  async function schedule() {
    if (!current()) return;
    try {
      if (!navigator.locks) await deliver();
      else if (!enabled && reason === "recover") {
        await navigator.locks.request(preference, { ifAvailable: true }, lock => {
          if (lock) return deliver();
          // A live writer already holds the lock. Let the next check retry
          // only if its cancellation is still pending.
          if (current()) requested = undefined;
        });
      } else await navigator.locks.request(preference, deliver);
    } catch {
      if (current()) windowsAlerts.error = "Windows couldn’t update alerts. Check notification permissions.";
    } finally {
      if (current()) windowsAlerts.pending = false;
    }
  }
  // A recovery probe must test the lock now, not after an older registration.
  if (navigator.locks) void schedule();
  else pendingDelivery = pendingDelivery.then(schedule);
}

export function setWindowsAlerts(enabled: boolean) {
  if (!supportsSchedule || !app.workspace) return;
  const scope = key();
  try {
    // Keep cancellation pending across a restart if Windows is unavailable.
    localStorage.setItem(scope + ":windows", enabled ? "on" : "clear");
  } catch {
    unsaved = { scope, enabled };
    return resetAlerts(storageError);
  }
  unsaved = undefined;
  syncAlerts("explicit");
}

export function retryWindowsAlerts() {
  if (unsaved?.scope === key()) setWindowsAlerts(unsaved.enabled);
  else syncAlerts("explicit");
}

function read(): boolean {
  if (!app.workspace) { reminders.error = "Wait for the vault to finish loading."; return false; }
  try {
    const raw = JSON.parse(localStorage.getItem(key()) ?? "[]");
    if (!Array.isArray(raw) || !raw.every(r => r && typeof r.id === "string" && typeof r.title === "string"
      && Number.isFinite(new Date(r.due).getTime()) && typeof r.due === "number"
      && Number.isFinite(r.alert) && ["once", "daily", "weekly"].includes(r.repeat) && typeof r.notified === "boolean")) throw Error();
    reminders.items = raw;
    if (reminders.error === readError) reminders.error = "";
    return true;
  } catch {
    reminders.error = readError;
    return false;
  }
}

// Serialize writers where Web Locks are available. Always compare the original fields
// against fresh storage so an older form or toast cannot replace a newer schedule.
async function update(edit: (items: Reminder[]) => Reminder[] | null, original?: Reminder): Promise<boolean> {
  const scope = key();
  function commit(): boolean {
    if (scope !== key() || !read()) return false;
    if (original) {
      const current = reminders.items.find(r => r.id === original.id);
      if (!current) {
        reminders.error = "This reminder was removed in another window.";
        return false;
      }
      if (current.title !== original.title || current.repeat !== original.repeat
        || current.due !== original.due || current.alert !== original.alert) {
        reminders.error = "This reminder changed. Review the latest details and choose Reschedule again.";
        return false;
      }
    }
    const next = edit(reminders.items);
    if (!next) return false;
    next.sort((a,b) => a.alert - b.alert);
    localStorage.setItem(scope, JSON.stringify(next));
    reminders.items = next;
    syncAlerts();
    reminders.error = "";
    return true;
  }
  try {
    return navigator.locks ? await navigator.locks.request(scope, commit) : commit();
  } catch {
    reminders.error = "Unable to save reminders. Check the available space and local storage permissions.";
    return false;
  }
}

export async function saveReminder(title: string, value: string, repeat: Repeat, original?: Reminder): Promise<boolean> {
  const d = new Date(value);
  if (!title.trim() || !(d.getTime() > Date.now()) || localMinute(d) !== value) {
    reminders.error = "Enter a title and a valid future time.";
    return false;
  }
  const id = original?.id ?? crypto.getRandomValues(new Uint32Array(4)).join("-");
  const task = { id, title: title.trim(), due: +d, alert: +d, repeat, notified: false };
  return update(list => [...list.filter(r => r.id !== id), task], original);
}

export function snooze(original: Reminder) {
  return update(list => list.map(r => r.id === original.id && r.notified
    ? { ...r, alert: Date.now() + 600000, notified: false } : r), original);
}

export function finish(original: Reminder, remove = false) {
  return update(list => list.flatMap(r => {
    if (r.id !== original.id || (!remove && !r.notified)) return [r];
    if (remove || r.repeat === "once") return [];
    const next = new Date(r.due);
    const step = r.repeat === "weekly" ? 7 : 1;
    // Advance by calendar days so a change of clocks keeps the local hour.
    do { next.setDate(next.getDate() + step); } while (+next <= Date.now());
    return [{ ...r, due: +next, alert: +next, notified: false }];
  }), original);
}

export function startPersonalReminders(): () => void {
  let last: string | null | undefined;
  async function tick(reason: "change" | "recover" = "change") {
    if (!app.workspace) return;
    try {
      const current = localStorage.getItem(key());
      if (current !== last || reminders.error === readError) {
        // A pending opt-out must survive damaged reminder data.
        if (!read()) { syncAlerts(reason); return; }
        last = current;
      }
      syncAlerts(reason);
    } catch { read(); syncAlerts(reason); return; }
    if (document.hidden || !reminders.items.some(r => !r.notified && r.alert <= Date.now())) return;
    const due: Reminder[] = [];
    if (!await update(list => {
      // Another tab may have delivered the alert while this one waited for the lock.
      if (document.hidden) return null;
      const next = list.map(r => {
        if (r.notified || r.alert > Date.now()) return r;
        const delivered = { ...r, notified: true };
        due.push(delivered);
        return delivered;
      });
      return due.length ? next : null;
    })) return;
    for (const r of due) {
      toast(r.title, "Reminder", "info", 30000, [
        { label: "Snooze 10 min", run: async () => { if (!await snooze(r)) toast("Could not snooze", reminders.error, "error"); } },
        { label: "Done", run: async () => { if (!await finish(r)) toast("Could not save", reminders.error, "error"); } },
      ]);
    }
  }
  const stop = $effect.root(() => {
    $effect(() => {
      if (app.workspace?.root) untrack(() => { last = undefined; tick("recover"); });
    });
  });
  const refresh = () => void tick();
  const timer = setInterval(() => void tick("recover"), 15000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("storage", refresh);
  return () => {
    stop();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("storage", refresh);
  };
}
