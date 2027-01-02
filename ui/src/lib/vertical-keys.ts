/** Move focus only. A page, file or command opens on Enter or Space. */
export function verticalKeys(selector: string, beforeFirst?: () => HTMLElement | undefined) {
  return (list: HTMLElement) => {
    function move(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      if (!(e.target instanceof HTMLElement) || !e.target.matches(selector)) return;
      // The menu button itself owns Down (menuButtonKey).
      if (e.key === "ArrowDown" && e.target.getAttribute("aria-haspopup") === "menu") return;
      const buttons = Array.from(list.querySelectorAll<HTMLElement>(selector))
        .filter(el => !el.matches(":disabled") && el.getClientRects().length);
      const i = buttons.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      e.stopPropagation();
      const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1
        : i + (e.key === "ArrowDown" ? 1 : -1);
      (next < 0 ? beforeFirst?.() : buttons[next])?.focus();
    }
    list.addEventListener("keydown", move);
    return () => list.removeEventListener("keydown", move);
  };
}
