<script lang="ts">
  import { closable } from "../lib/back";
  import { superOf } from "../lib/keys";
  // The one right-click menu (tabs, files, pins, blocks, tables). Rows may carry an icon and a
  // shortcut hint, and a faint second line (`detail`) that says what the row does. Keys: arrows / Home / End move, a letter jumps to the next row starting with
  // it, Enter runs, Esc or a click outside closes. Placed from its measured size, so it never
  // leaves the window (it flips above / left of the pointer when there is no room).
  import Icon from "./Icon.svelte";
  import type { MenuItem } from "../lib/menu";
  const menuId = $props.id();
  let { x, y, items, label, filter, trigger, focusTriggerOnSelect = false, onclose }: { x: number; y: number; items: MenuItem[]; label?: string; filter?: string; trigger?: HTMLElement; focusTriggerOnSelect?: boolean; onclose: () => void } = $props();
  // Long lists share the same search control. Only launchers that ask for it take typing focus on open.
  const prompt = $derived(filter ?? (label !== "Recent tabs" && items.filter(it => it !== "sep" && "label" in it).length >= 8 ? "Find a command" : undefined));
  let query = $state("");
  let input = $state<HTMLInputElement>();
  const words = $derived(query.trim().toLowerCase().split(/\s+/).filter(Boolean));
  const shown = $derived(!prompt || !words.length ? items : items.filter(it =>
    it !== "sep" && "label" in it && words.every(word => (it.label + " " + (it.detail ?? "")).toLowerCase().includes(word))));
  let menu = $state<HTMLDivElement>();
  let choices = $state<HTMLDivElement>();
  let at = $state<{ left: number; top: number } | null>(null); // null until measured: no flash at the wrong place
  const EDGE = 6;
  const icons = $derived(items.some((it) => it !== "sep" && it.icon));
  $effect(() => closable(onclose)); // a phone's Back closes it (lib/back.ts)
  const rows = () => Array.from(menu?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
  function followPointer(e: PointerEvent & {currentTarget: HTMLButtonElement}) {
    // Scrolling via the keyboard moves rows beneath a stationary pointer.
    // Mouseenter would steal the selection from the newly focused row.
    if (e.pointerType === "touch" || input === document.activeElement || e.currentTarget === document.activeElement) return;
    e.currentTarget.focus({ preventScroll: true });
  }
  function move(to: (i: number, n: number) => number): void {
    const r = rows();
    if (r.length) r[to(r.indexOf(document.activeElement as HTMLButtonElement), r.length)]?.focus();
  }
  function jump(letter: string): boolean {
    const r = rows(), from = r.indexOf(document.activeElement as HTMLButtonElement);
    const hit = [...r.slice(from + 1), ...r.slice(0, from + 1)].find((b) => b.dataset.label?.toLowerCase().startsWith(letter));
    hit?.focus();
    return !!hit;
  }
  $effect(() => {
    if (!menu) return;
    const place = () => {
      if (!menu) return;
      // On a touch screen the keyboard reduces the visual viewport without
      // resizing the window. Keep both the filter and the results reachable.
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? innerWidth, height = viewport?.height ?? innerHeight;
      menu.style.setProperty("--menu-width", `${width - 2 * EDGE}px`);
      menu.style.setProperty("--menu-height", `${height - 2 * EDGE}px`);
      const w = menu.offsetWidth, h = menu.offsetHeight;
      const limitX = left + width - w - EDGE, limitY = top + height - h - EDGE;
      at = {
        left: Math.max(left + EDGE, Math.min(limitX, x > limitX ? x - w : x)),
        top: Math.max(top + EDGE, Math.min(limitY, y > limitY ? y - h : y)),
      };
    };
    place();
    const previousFocus = document.activeElement;
    if (filter && input) input.focus({ preventScroll: true });
    else (rows()[0] ?? input ?? menu).focus({ preventScroll: true });
    // Keep the search box stationary as matches disappear. When the list
    // grows again it may need to move, especially after a keyboard resize.
    const fit = new ResizeObserver(() => {
      if (!menu || !at) return;
      const viewport = window.visualViewport;
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - EDGE;
      const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - EDGE;
      if (at.top + menu.offsetHeight > bottom || at.left + menu.offsetWidth > right) place();
      choices?.querySelector("button:focus")?.scrollIntoView({ block: "nearest" });
    });
    fit.observe(menu);
    const close = (e: Event) => {
      const target = e.target as Node;
      if (!menu?.contains(target) && !trigger?.contains(target)) onclose();
    };
    const key = (e: KeyboardEvent) => {
      const steps: Record<string, (i: number, n: number) => number> = { ArrowDown: (i, n) => (i + 1) % n, ArrowUp: (i, n) => (i - 1 + n) % n, Home: () => 0, End: (_, n) => n - 1 };
      if (e.isComposing || e.defaultPrevented || e.ctrlKey || superOf(e) || e.altKey) return;
      if (e.key === "Escape" || e.key === "Tab") {
        const restore = trigger ?? (previousFocus instanceof HTMLElement ? previousFocus : null);
        onclose();
        if (restore) queueMicrotask(() => {
          if (restore.isConnected && document.activeElement === document.body) restore.focus({ preventScroll: true });
        });
      }
      else if (input && e.target !== input && e.key === "/") {
        input.focus();
        input.select();
      }
      else if (input && e.target === input) {
        if (e.key === "ArrowDown") rows()[0]?.focus();
        else if (e.key === "ArrowUp") rows().at(-1)?.focus();
        else if (e.key === "Enter") {
          // A destructive result requires explicit selection, even if it is the only one.
          const first = rows()[0];
          if (first?.classList.contains("danger")) first.focus();
          else first?.click();
        }
        else return;
      }
      // Command menus retain their normal first/last wrapping until the user starts a search.
      else if (input && (filter || query) && ((e.key === "ArrowUp" && document.activeElement === rows()[0]) ||
        (e.key === "ArrowDown" && document.activeElement === rows().at(-1)))) input.focus();
      else if (steps[e.key]) move(steps[e.key]);
      else if (e.key.length === 1 && e.key !== " " && jump(e.key.toLowerCase())) { /* moved */ }
      else return; // Enter and Space reach the focused row
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("mousedown", close, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", onclose);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      fit.disconnect();
      window.removeEventListener("mousedown", close, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", onclose);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  });
</script>

<div class="menu" role="menu" tabindex="-1" aria-label={label ?? "Commands"} bind:this={menu} class:placed={at} class:filterable={!!prompt} class:launcher={!!filter} style:left="{at?.left ?? x}px" style:top="{at?.top ?? y}px">
  {#if prompt}
    <label class="filter">
      <Icon name="search" size={15}/>
      <input type="search" aria-label={prompt} aria-keyshortcuts="/" placeholder={prompt} bind:this={input} bind:value={query} spellcheck="false"
        oninput={() => { if (choices) choices.scrollTop = 0; }} />
      {#if !filter && !query}<kbd aria-hidden="true" class="keys-only">/</kbd>{/if}
    </label>
  {/if}
  <div class="choices scroll" role="presentation" bind:this={choices}>
  {#each shown as it, i}
    {#if it === "sep"}<div class="sep" role="separator"></div>
    {:else if "info" in it}
      <!-- a line that explains (what a chip means, a state), not a choice: readable, wrapping, never focused -->
      <div class="info">{#if icons}<span class="ic">{#if it.icon}<Icon name={it.icon} size={14} />{/if}</span>{/if}<span><b>{it.info}</b>{#if it.detail}<small>{it.detail}</small>{/if}</span></div>
    {:else}
      <button type="button" role="menuitem" class:danger={it.danger} disabled={it.disabled}
        aria-describedby={it.count ? `${menuId}-count-${i}` : undefined}
        data-label={it.label} onpointermove={followPointer} onclick={() => {
        // The parent can clear the spread menu props synchronously on close.
        const restore = focusTriggerOnSelect ? trigger : undefined;
        onclose();
        restore?.focus({ preventScroll: true });
        it.run();
      }}>
        {#if icons}<span class="ic">{#if it.icon}<Icon name={it.icon} size={14} />{/if}</span>{/if}
        <span class="label">{it.label}{#if it.detail}<small>{it.detail}</small>{/if}</span>{#if it.hint}<kbd>{it.hint}</kbd>{/if}
        {#if it.count}
          <span class="count" aria-hidden="true">{it.count > 99 ? "99+" : it.count}</span>
          <span hidden id="{menuId}-count-{i}">{it.count} {it.count === 1 ? "item" : "items"}</span>
        {/if}
      </button>
    {/if}
  {:else}
    {#if prompt}<div class="info" role="status">{label === "Recent tabs" ? "No matching tabs" : filter ? "No matching tools" : "No matching commands"}</div>{/if}
  {/each}
  </div>
</div>

<style>
  .menu { position: fixed; z-index: 110; display: flex; flex-direction: column; width: max-content; min-width: min(200px, var(--menu-width)); max-width: min(360px, var(--menu-width)); max-height: var(--menu-height); overflow: hidden; background: var(--bg-elev); border: 1px solid var(--border-strong); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); opacity: 0; }
  .choices { overflow-y: auto; overscroll-behavior: contain; min-height: 0; padding: 4px; }
  .menu.placed { opacity: 1; } /* opacity, not visibility: a hidden row cannot take the focus */
  .menu.filterable { width: min(295px, var(--menu-width)); max-height: min(530px, 75vh, var(--menu-height)); }
  .launcher button { min-height: 34px; }
  .filterable:has(input:focus) button:hover:not(:disabled) { background: var(--bg-hover); }
  .filter { flex: none; border-bottom: 1px solid var(--border); padding: 10px 14px; display: flex; align-items: center; gap: 8px; color: var(--text-muted); }
  .filter input { flex: 1; min-width: 0; border: 0; color: var(--text); background: transparent; padding: 3px 0; font: inherit; outline: none; }
  .filter:focus-within { border-color: var(--accent); box-shadow: inset 0 -1px var(--accent); color: var(--accent-strong); }
  .filter input::placeholder { color: var(--text-muted); }
  button { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 30px; padding: 5px 10px; border-radius: var(--radius-sm); text-align: left; color: var(--text); font-size: calc(13px * var(--ui-scale, 1)); }
  button:focus, button:focus-visible { background: var(--bg-active); box-shadow: inset 2px 0 var(--accent); outline: none; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  button:disabled { color: var(--text-faint); }
  .ic { width: 14px; height: 14px; flex: none; display: grid; place-items: center; color: var(--text-muted); }
  .label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .count { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  small { display: block; color: var(--text-muted); font-size: .9em; line-height: 1.35; }
  .danger, .danger .ic { color: var(--red); }
  kbd { color: var(--text-muted); font-family: var(--font-mono); font-size: .85em; max-width: 46%; height: auto; overflow-wrap: anywhere; }
  .info { display: flex; align-items: flex-start; gap: 9px; padding: 5px 10px; color: var(--text); font-size: calc(13px * var(--ui-scale, 1)); overflow-wrap: anywhere; }
  .info b { font-weight: 600; }
  .info small { white-space: normal; color: var(--text-muted); line-height: 1.35; margin-top: 1px; }
  .info .ic { margin-top: 2px; }
  .sep { height: 1px; background: var(--border); margin: 4px 6px; }
  .sep:first-child, .sep:last-child, .sep + .sep { display: none; }
  /* a finger, not a pointer */
  @media (any-pointer: coarse) { button, .launcher button, .filter { min-height: 44px; } }
  :global(html.phone) button { min-height: 44px; font-size: 15px; padding: 8px 12px; }
  :global(html.phone) .ic { width: 18px; height: 18px; }
</style>
