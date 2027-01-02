// The core's notices on the page (`Event::Notify` / `Event::Withdraw`, notify.rs): a toast each, its buttons pressed
// through the core's router (POST /api/notices/action → notice_actions.rs) — the same answer as a press on the system's
// notification — and taken away again when the core withdraws it by its id or its subject (a task done, an event
// deleted).
import { api } from "./api";
import { dismissToast, noticeToast, toast, toasts, withdrawToasts, type ToastKind } from "./state.svelte";
import { notificationsInbox, type LiveNotice } from "./notifications-inbox.svelte";
import { SvelteSet } from "svelte/reactivity";
import { errText } from "./text";
import type { Notice } from "./gen/Notice";
import type { NoticeAction } from "./gen/NoticeAction";

const KIND: Record<NonNullable<Notice["level"]>, ToastKind> = { info: "info", success: "success", warning: "info", failure: "error" };

const MAX_LIVE_NOTICES = 30;
let sequence = 0;
export const pendingNotices = new SvelteSet<number>();

export function showNotice(n: Notice): void {
  const live = notificationsInbox.live;
  const repeated = !n.id && !n.actions?.length ? live.find(x =>
    !x.id && !x.actions?.length && x.title === n.title && x.body === n.body && x.level === n.level &&
    x.source === n.source && x.open === n.open && x.subject === n.subject) : undefined;
  // Distinguish a replacement from an identical repeat. A slow action on an earlier
  // version of a notice must never dismiss its replacement, even with the same id.
  const entry: LiveNotice = { ...n, delivery: repeated?.delivery ?? ++sequence, count: (repeated?.count ?? 0) + 1 };
  notificationsInbox.live = [entry, ...live.filter(x => n.id ? x.id !== n.id : x !== repeated)].slice(0, MAX_LIVE_NOTICES);
  const actions = (n.actions ?? []).map((a) => ({
    label: a.label,
    run: () => void runNoticeAction(entry, a),
  }));
  noticeToast(n.title, n.body, n.level ? KIND[n.level] : "info", actions, { notice: n.id, subject: n.subject, delivery: entry.delivery });
}

export function withdrawNotice(id: string): void {
  if (!id) return;
  withdrawToasts(id);
  notificationsInbox.live = notificationsInbox.live.filter(x => x.id !== id && x.subject !== id);
}

function closeToast(n: LiveNotice) {
  const shown = toasts.find(t => t.delivery === n.delivery);
  if (shown) dismissToast(shown.id);
}

export function dismissLiveNotice(n: LiveNotice): void {
  closeToast(n);
  notificationsInbox.live = notificationsInbox.live.filter(x => x !== n);
}

export async function runNoticeAction(n: LiveNotice, a: NoticeAction): Promise<void> {
  if (pendingNotices.has(n.delivery)) return;
  pendingNotices.add(n.delivery);
  closeToast(n);
  try {
    await api.noticeAction({ action: a.id, source: n.source, notice: n.id, open: n.open });
    dismissLiveNotice(n);
  } catch (err) {
    toast(`“${a.label}” failed`, errText(err), "error");
  } finally {
    pendingNotices.delete(n.delivery);
  }
}
