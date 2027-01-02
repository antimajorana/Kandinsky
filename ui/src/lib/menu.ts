// Where a context menu opens: the one shape every owner of a <ContextMenu> keeps (null while closed).
import { mount, unmount } from "svelte";
import ContextMenu from "../components/ContextMenu.svelte";
import type { IconName } from "./panes";

/** One row of the context menu: a command, an info line, or a separator. */
export type MenuItem = { label: string; detail?: string; hint?: string; count?: number; icon?: IconName; danger?: boolean; disabled?: boolean; run: () => void } | { info: string; detail?: string; icon?: IconName } | "sep";

export type MenuAt = { x: number; y: number; items: MenuItem[]; label?: string; trigger?: HTMLElement };

/** At the pointer — a right-click. */
export const atPointer = (e: MouseEvent, items: MenuItem[]): MenuAt => ({ x: e.clientX, y: e.clientY, items });

/** Under the element the event is on (a button's menu), `gap` px below it. Call it while the event is dispatched. */
export function below(e: MouseEvent, items: MenuItem[], gap = 2): MenuAt {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: r.left, y: r.bottom + gap, items };
}

/** A menu button returns focus to itself when dismissed, including after a submenu. */
export function buttonMenu(e: MouseEvent, label: string, items: MenuItem[]): MenuAt {
  return { ...below(e, items), label, trigger: e.currentTarget as HTMLElement };
}

/** Enter and Space activate a button natively. Down opens it without moving the surrounding list. */
export function menuButtonKey(e: KeyboardEvent): void {
  if (e.key !== "ArrowDown" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  e.stopPropagation();
  (e.currentTarget as HTMLButtonElement).click();
}

/** Opens the menu at `at` from code outside a component (the editor's widgets); `onclose` after it is gone. */
export function popMenu(at: MenuAt, onclose?: () => void): void {
  const m = mount(ContextMenu, { target: document.body, props: { ...at, onclose: () => { void unmount(m); onclose?.(); } } });
}

/** What last pressed the page: a long press by a finger or a pen is the phone's own (it selects a word, with the
 *  system's toolbar), not an app menu — Android's WebView sends a contextmenu event on every long press, and on the Boox
 *  it opened a menu instead of selecting. */
let lastPointer = "mouse";
if (typeof addEventListener === "function") addEventListener("pointerdown", (e: PointerEvent) => { lastPointer = e.pointerType; }, { capture: true, passive: true });
export const pressedByHand = (): boolean => lastPointer === "touch" || lastPointer === "pen";
