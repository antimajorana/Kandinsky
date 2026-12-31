<script lang="ts">
  import { mount, onDestroy, unmount } from "svelte";
  import { below, type MenuItem } from "../lib/menu";
  import { phone } from "../lib/phone.svelte";
  import { settings } from "../lib/settings.svelte";
  import ContextMenu from "./ContextMenu.svelte";
  import Icon from "./Icon.svelte";

  let { onnew, recent }: { onnew: () => void; recent: () => MenuItem[] } = $props();
  let menu = $state.raw<ReturnType<typeof mount> | null>(null);

  function closeMenu(): void {
    if (menu) void unmount(menu);
    menu = null;
  }

  function toggleMenu(e: MouseEvent): void {
    if (menu) return closeMenu();
    const trigger = e.currentTarget as HTMLButtonElement;
    const items = recent();
    // Closed history persists between sessions. Only a crowded strip needs the extra keyboard stop.
    const split = items.indexOf("sep");
    const long = items.slice(0, split < 0 ? items.length : split).filter(item => item !== "sep" && "label" in item).length > 8;
    menu = mount(ContextMenu, {
      target: document.body,
      props: { ...below(e, items), label: "Recent tabs", filter: long ? "Find a tab…" : undefined, trigger, onclose: closeMenu },
    });
  }

  $effect(() => { if (phone.on || settings.config?.ui.tabs === "vertical") closeMenu(); });
  onDestroy(closeMenu);
</script>

{#if !phone.on}
  <button type="button" class="icon-btn" title="New…" aria-label="New…" onclick={onnew}>
    <Icon name="plus" size={14} />
  </button>
  <button type="button" class="icon-btn" class:on={!!menu} data-testid="recent-tabs" title="Recent tabs" aria-label="Recent tabs"
    aria-haspopup="menu" aria-expanded={!!menu} onclick={toggleMenu}
    onkeydown={(e) => { if (e.key === "ArrowDown" && !menu) { e.preventDefault(); e.currentTarget.click(); } }}>
    <Icon name="clock" size={14} />
  </button>
{/if}
