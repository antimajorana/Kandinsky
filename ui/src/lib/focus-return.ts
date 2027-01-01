// Something that opens over the page (the command bar, the capture popup, a dialog) gives the focus back when it
// closes: without it the focus falls to <body> and the next keys go nowhere until a click.
import { getDock } from "./dock-instance";

/** Remembers what has the focus now; the returned function gives it back, unless something else took it since (a pane
 *  the closing thing opened, another overlay) or another tab became the active one (a note opened from the command bar
 *  that has not taken the focus yet). Use as an effect's cleanup: `$effect(() => { if (open) return holdFocus(); })`. */
export function holdFocus(): () => void {
  const a = document.activeElement;
  const was = a instanceof HTMLElement && a !== document.body ? a : null;
  const tab = getDock()?.activePanel?.id;
  return () => requestAnimationFrame(() => {
    const now = document.activeElement;
    if (getDock()?.activePanel?.id !== tab) return;
    if (was?.isConnected && (!now || now === document.body)) was.focus({ preventScroll: true });
  });
}

export const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), details > summary:first-of-type, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** A horizontal toolbar has one Tab stop. Arrows move between buttons without activating them. */
export function toolbarKeys(root: HTMLElement) {
  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>(":scope > button:enabled")];
  const sync = () => {
    const all = buttons();
    const active = all.find(b => b === document.activeElement) ?? all.find(b => b.tabIndex === 0) ?? all[0];
    for (const b of all) b.tabIndex = b === active ? 0 : -1;
  };
  function move(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const all = buttons(), index = all.indexOf(e.target as HTMLButtonElement);
    if (index < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const right = getComputedStyle(root).direction === "rtl" ? -1 : 1;
    const next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1
      : (index + (e.key === "ArrowRight" ? right : -right) + all.length) % all.length;
    all[next].focus();
  }
  sync();
  // Plugin commands and diagnostics can arrive after the code bar mounts.
  const observer = new MutationObserver(sync);
  observer.observe(root, { childList: true });
  root.addEventListener("focusin", sync);
  root.addEventListener("keydown", move);
  return { destroy() {
    observer.disconnect();
    root.removeEventListener("focusin", sync);
    root.removeEventListener("keydown", move);
  } };
}

/** Custom radio groups share one Tab stop. Arrows select a choice, Home and End go to either end. */
export function radioKeys(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || !(e.target instanceof HTMLButtonElement)) return;
  const buttons = Array.from((e.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button[role="radio"]:enabled'));
  const i = buttons.indexOf(e.target), n = buttons.length;
  if (i < 0) return;
  const index = {
    ArrowLeft: (i + n - 1) % n, ArrowUp: (i + n - 1) % n,
    ArrowRight: (i + 1) % n, ArrowDown: (i + 1) % n, Home: 0, End: n - 1,
  }[e.key];
  if (index === undefined) return;
  e.preventDefault();
  e.stopPropagation();
  buttons[index].focus();
  buttons[index].click();
}

// Chromium can report layout rectangles for controls inside closed details.
// Only their first summary can receive focus, including for nested disclosures.
function insideClosedSection(el: HTMLElement): boolean {
  for (let d = el.closest("details:not([open])"); d; d = d.parentElement?.closest("details:not([open])") ?? null) {
    if (!d.querySelector(":scope > summary")?.contains(el)) return true;
  }
  return false;
}

/** Tab and Shift+Tab kept inside `root` (a modal): from its last control to its first and back, never out into the page
 *  behind it. Call from the root's keydown; true when it moved the focus. */
export function trapTab(e: KeyboardEvent, root: HTMLElement): boolean {
  if (e.key !== "Tab" || e.defaultPrevented) return false;
  // A deliberately skipped radio, hidden control or inert panel cannot be a tab boundary.
  // Fixed-position controls have no offsetParent even when they are visible.
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) =>
    !el.matches(':disabled, [tabindex="-1"]') && !el.closest("[inert]") && !insideClosedSection(el) &&
    el.getClientRects().length && getComputedStyle(el).visibility === "visible");
  if (!all.length) { e.preventDefault(); root.focus(); return true; }
  const first = all[0], last = all[all.length - 1], at = document.activeElement;
  const out = e.shiftKey ? at === first || at === root || !root.contains(at) : at === last || at === root || !root.contains(at);
  if (!out) return false;
  e.preventDefault();
  (e.shiftKey ? last : first).focus();
  return true;
}
