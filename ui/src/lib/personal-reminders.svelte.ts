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

function read(): boolean {
  if (!app.workspace) { reminders.error = "Wait for the vault to finish loading."; return false; }
  try {
    const raw = JSON.parse(localStorage.getItem(key()) ?? "[]");
    if (!Array.isArray(raw) || !raw.every(r => r && typeof r.id === "string" && typeof r.title === "string"
      && Number.isFinite(new Date(r.due).getTime()) && typeof r.due === "number"
      && Number.isFinite(r.alert) && ["once", "daily", "weekly"].includes(r.repeat) && typeof r.notified === "boolean")) throw Error();
    reminders.items = raw;
    reminders.error = "";
    return true;
  } catch {
    reminders.error = "Unable to read reminders on this device. Existing data was left untouched.";
    return false;
  }
}

function update(edit: (items: Reminder[]) => Reminder[]): boolean {
  if (!read()) return false;
  try {
    const next = edit(reminders.items).sort((a,b) => a.alert - b.alert);
    localStorage.setItem(key(), JSON.stringify(next));
    reminders.items = next;
    return true;
  } catch {
    reminders.error = "Unable to save reminders. Check the available space and local storage permissions.";
    return false;
  }
}

export function saveReminder(title: string, value: string, repeat: Repeat, id = ""): boolean {
  const d = new Date(value);
  if (!title.trim() || !(d.getTime() > Date.now()) || localMinute(d) !== value) {
    reminders.error = "Enter a title and a valid future time.";
    return false;
  }
  const task = { id: id || crypto.getRandomValues(new Uint32Array(4)).join("-"), title: title.trim(), due: +d, alert: +d, repeat, notified: false };
  if (id && (!read() || !reminders.items.some(r => r.id === id))) {
    reminders.error ||= "This reminder was removed in another window.";
    return false;
  }
  return update(list => [...list.filter(r => r.id !== id), task]);
}

export function snooze(id: string) {
  return update(list => list.map(r => r.id === id && r.notified ? { ...r, alert: Date.now() + 600000, notified: false } : r));
}

export function finish(id: string, remove = false) {
  return update(list => list.flatMap(r => {
    if (r.id !== id || (!remove && !r.notified)) return [r];
    if (remove || r.repeat === "once") return [];
    const next = new Date(r.due);
    const step = r.repeat === "weekly" ? 7 : 1;
    // Advance by calendar days so a change of clocks keeps the local hour.
    do { next.setDate(next.getDate() + step); } while (+next <= Date.now());
    return [{ ...r, due: +next, alert: +next, notified: false }];
  }));
}

export function startPersonalReminders(): () => void {
  let last: string | null | undefined;
  function tick() {
    if (!app.workspace) return;
    try {
      const current = localStorage.getItem(key());
      if (current !== last && read()) last = current;
    } catch { read(); return; }
    if (!reminders.items.some(r => !r.notified && r.alert <= Date.now())) return;
    const due: Reminder[] = [];
    if (!update(list => list.map(r => {
      if (r.notified || r.alert > Date.now()) return r;
      due.push(r);
      return { ...r, notified: true };
    }))) return;
    for (const r of due) {
      toast(r.title, "Reminder", "info", 30000, [
        { label: "Snooze 10 min", run: () => { if (!snooze(r.id)) toast("Could not snooze", reminders.error, "error"); } },
        { label: "Done", run: () => { if (!finish(r.id)) toast("Could not save", reminders.error, "error"); } },
      ]);
    }
  }
  const stop = $effect.root(() => {
    $effect(() => {
      if (app.workspace?.root) untrack(() => { last = undefined; tick(); });
    });
  });
  const timer = setInterval(tick, 15000);
  window.addEventListener("focus", tick);
  window.addEventListener("storage", tick);
  return () => {
    stop();
    clearInterval(timer);
    window.removeEventListener("focus", tick);
    window.removeEventListener("storage", tick);
  };
}
