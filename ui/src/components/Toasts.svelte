<script lang="ts">
  // The notices (lib/state.svelte.ts `toast`): an icon for its kind, the title and what it says (selectable text, not a
  // button), its actions as buttons (Open, Undo), a × to close it, Copy for an error's text, and a thin line for the
  // time it has left — which stops while the pointer is on it, so a long one can be read. The same notice again shows
  // ×n. Errors are announced at once (role=alert), the rest politely.
  import { toasts, dismissToast, holdToast, type Toast, type ToastAction } from "../lib/state.svelte";
  import Icon from "./Icon.svelte";
  import type { IconName } from "../lib/panes";

  const ICON: Record<Toast["kind"], IconName> = { info: "circle", success: "check", error: "error" };
  let copied = $state<{ id: number; shown: number; manual: boolean }>();

  async function copyToast(t: Toast) {
    const text = t.rawDetails ?? (t.body ? `${t.title}\n${t.body}` : t.title);
    const { id, shown } = t;
    try {
      await navigator.clipboard.writeText(text);
      copied = { id, shown, manual: false };
      setTimeout(() => { if (copied?.id === id && !copied.manual) copied = undefined; }, 1500);
    } catch {
      // An insecure origin or denied clipboard access still allows a manual copy.
      copied = { id, shown, manual: true };
    }
  }
  // kept while the pointer is on it or the focus is in it (a keyboard user tabbing to Undo); let go once neither is
  const release = (t: Toast, el: HTMLElement, to: EventTarget | null = null) => {
    if (!el.matches(":hover") && !(to instanceof Node && el.contains(to)) && !el.contains(document.activeElement)) holdToast(t.id, false);
  };
  const act = (t: Toast, a: ToastAction) => { dismissToast(t.id); a.run(); };
</script>

<div class="toasts">
  {#each toasts as t (t.id)}
    {@const result = copied?.id === t.id && copied.shown === t.shown ? copied : undefined}
    <div class="toast" data-kind={t.kind} role={t.kind === "error" ? "alert" : "status"}
      onmouseenter={() => holdToast(t.id, true)} onmouseleave={(e) => release(t, e.currentTarget)}
      onfocusin={() => holdToast(t.id, true)} onfocusout={(e) => release(t, e.currentTarget, e.relatedTarget)}>
      <span class="icon"><Icon name={ICON[t.kind]} size={15} /></span>
      <div class="body">
        <strong>{t.title}{#if t.count > 1}<span class="count">×{t.count}</span>{/if}</strong>
        {#if t.body}<span class="msg">{t.body}</span>{/if}
        {#if t.actions.length || t.kind === "error"}
          <span class="acts">
            {#each t.actions as a}<button type="button" class="act" onclick={() => act(t, a)}>{a.label}</button>{/each}
            {#if t.kind === "error"}
              <button type="button" class="toast-copy" onclick={() => void copyToast(t)}>{result && !result.manual ? "Copied" : "Copy details"}</button>
            {/if}
          </span>
          {#if result?.manual}
            <label class="manual">Clipboard unavailable. Select and copy the details below.
              <textarea readonly value={t.rawDetails ?? t.title} onfocus={e => e.currentTarget.select()}></textarea>
            </label>
          {/if}
        {/if}
      </div>
      <span class="tools">
        <button type="button" class="tool" title="Close" aria-label="Close" onclick={() => dismissToast(t.id)}><Icon name="close" size={13} /></button>
      </span>
      {#key t.shown}<span class="left" style="animation-duration:{t.life}ms"></span>{/key}
    </div>
  {/each}
</div>

<style>
  .toasts { position: fixed; right: 16px; bottom: calc(var(--status-h) + 14px); z-index: 1100; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; pointer-events: none; max-height: calc(100dvh - 100px - var(--keyboard, 0px)); }
  /* Settings → Appearance → notices: the corner (html[data-notices], settings.svelte.ts); the newest nearest the edge */
  :global(html[data-notices$="-left"]) .toasts { right: auto; left: 16px; align-items: flex-start; }
  :global(html[data-notices^="top-"]) .toasts { bottom: auto; top: 14px; flex-direction: column-reverse; }
  /* a phone: over the bottom bar, across the screen (or under the status bar, for a top corner) */
  :global(html.phone) .toasts { left: 12px; right: 12px; bottom: calc(56px + env(safe-area-inset-bottom, 0px) + 10px + var(--keyboard, 0px)); align-items: stretch; }
  :global(html.phone[data-notices^="top-"]) .toasts { bottom: auto; top: calc(env(safe-area-inset-top, 0px) + 10px); }
  :global(html.phone) .toast { max-width: none; }
  .toast { position: relative; overflow: hidden; pointer-events: auto; display: flex; gap: 10px; align-items: flex-start; max-width: 400px; min-width: 240px;
    padding: 10px 8px 12px 12px; background: var(--bg-elev); color: var(--text); border: 1px solid var(--border-strong); border-radius: var(--radius-lg);
    box-shadow: var(--shadow-pop); animation: slide-in .18s ease-out; --kind: var(--accent); }
  .toast[data-kind="success"] { --kind: var(--green); }
  .toast[data-kind="error"] { --kind: var(--red); }
  .icon { flex: none; display: grid; place-items: center; width: 22px; height: 22px; margin-top: -1px; border-radius: 50%; color: var(--kind);
    background: color-mix(in srgb, var(--kind) 14%, transparent); }
  .body { flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0; font-size: calc(13px * var(--ui-scale, 1)); user-select: text; overflow-wrap: anywhere; overflow-y: auto; max-height: 100%; }
  .body > * { flex: none; }
  .manual { display: grid; gap: 4px; padding-top: 6px; color: var(--text-muted); }
  .manual textarea { width: 100%; min-width: 0; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); font: inherit; }
  .act, .toast-copy { min-height: 26px; }
  .acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .act { padding: 2px 10px; border: 1px solid color-mix(in srgb, var(--kind) 45%, var(--border)); border-radius: var(--radius-sm); background: var(--bg);
    color: var(--kind); font: inherit; font-size: calc(12.5px * var(--ui-scale, 1)); font-weight: 600; cursor: pointer; }
  .act:hover { background: color-mix(in srgb, var(--kind) 12%, var(--bg)); }
  .toast-copy { padding: 2px 9px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg);
    color: var(--text-muted); font: inherit; font-size: calc(11.5px * var(--ui-scale, 1)); font-weight: 500; cursor: pointer; }
  .toast-copy:hover { color: var(--text); background: var(--bg-hover); border-color: var(--border-strong); }
  .count { margin-left: 6px; padding: 0 6px; border-radius: 999px; background: var(--bg-alt); color: var(--text-muted); font-weight: 500; font-size: .85em; }
  .msg { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 12em; overflow-y: auto; }
  .tools { flex: none; display: flex; gap: 2px; margin-top: -3px; }
  .tool { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 5px; color: var(--text-muted); }
  .toast:is(:hover, :focus-within) .tool { opacity: 1; }
  .tool:hover { color: var(--text); background: var(--bg-hover); }
  /* the time it has left: runs out to the left, stops while the pointer is on the notice (as its timer does) */
  .left { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--kind); opacity: .55; transform-origin: left;
    animation-name: run-out; animation-timing-function: linear; animation-fill-mode: forwards; }
  .toast:is(:hover, :focus-within) .left { animation-play-state: paused; }
  @media (pointer: coarse) { .tool { width: 36px; height: 36px; } .act, .toast-copy { min-height: 36px; } }
  @media (prefers-reduced-motion: reduce) { .left { display: none; } }
  :global(html[data-motion="instant"]) .left { display: none; }
  @keyframes run-out { from { transform: scaleX(1); } to { transform: scaleX(0); } }
</style>
