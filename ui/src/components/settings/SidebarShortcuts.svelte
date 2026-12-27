<script lang="ts">
  import SwitchList from "./SwitchList.svelte";
  import { shortcuts, hideShortcut, moveShortcut, resetShortcuts } from "../../lib/navigation.svelte";
  const nav = $derived(shortcuts());
</script>

<SwitchList title="Sidebar shortcuts" label="Sidebar shortcuts" items={nav.items}
  hidden={nav.hidden} setHidden={hideShortcut} move={moveShortcut}
  movable={key => !nav.hidden(key)}
  desc="The first two shortcuts also appear on your phone. Unchecked tools stay in More tools." />
<button class="restore" onclick={resetShortcuts}>Restore default shortcuts</button>

<style>
  .restore { margin: 10px 0 0; color: var(--accent-strong); font-size: calc(13px * var(--ui-scale, 1)); }
  .restore:hover { text-decoration: underline; }
</style>
