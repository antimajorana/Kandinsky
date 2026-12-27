<script lang="ts">
  // Settings → Appearance: whose look this screen draws. Off (the default), each vault's own; on, the theme, the
  // colour schemes, the contrast, the shapes, the accent and the text size below are this device's own
  // (device-look.svelte.ts), the same in every vault here, and the vaults' files are left alone. And the theme following the system, as one switch.
  import { deviceChose, deviceLook, setOwnLook } from "../../lib/device-look.svelte";
  import { inPhoneApp } from "../../lib/eink";
  import { oracleExplorer, setHidePlumbing } from "../../lib/oracle-explorer.svelte";
  import { settings } from "../../lib/settings.svelte";
  import { setValue, valueOf } from "../../lib/settings-schema";
  import { app } from "../../lib/state.svelte";

  // (the phone app follows the phone until it chooses a theme itself: settings.svelte.ts)
  const follows = $derived(valueOf("ui.theme") === "system" || (inPhoneApp() && !deviceChose("ui.theme")));
  /** Off keeps what is on screen now, so nothing jumps. */
  const follow = (on: boolean) => void setValue("ui.theme", on ? "system" : app.theme);
</script>

<section class="settings-panel device-look">
  <h3>This device</h3>
  <div class="row">
    <div class="what">
      <label for="device-look-own">Use one look across vaults</label>
      <p class="desc">{deviceLook.own
        ? "Appearance changes apply to all vaults on this device. Other devices keep their settings."
        : "Each vault uses its own appearance settings."}</p>
    </div>
    <button id="device-look-own" class="switch" class:on={deviceLook.own} role="switch" aria-checked={deviceLook.own} aria-label="This device keeps its own look" onclick={() => setOwnLook(!deviceLook.own)}><span></span></button>
  </div>
  <div class="row">
    <div class="what">
      <label for="device-look-system">Follow the system's theme</label>
      <p class="desc">Switch between light and dark with your device.</p>
    </div>
    <button id="device-look-system" class="switch" class:on={follows} role="switch" aria-checked={follows} aria-label="Follow the system's theme" onclick={() => follow(!follows)}><span></span></button>
  </div>
  {#if settings.config?.developer_mode}
    <div class="row">
      <div class="what">
        <label for="oracle-hide-plumbing">Hide agent plumbing in Explorer</label>
        <p class="desc">Hide agent files and index folders from the file tree. Search and links still work.</p>
      </div>
      <button id="oracle-hide-plumbing" class="switch" class:on={oracleExplorer.hidePlumbing} role="switch" aria-checked={oracleExplorer.hidePlumbing} aria-label="Hide agent plumbing in Explorer" onclick={() => setHidePlumbing(!oracleExplorer.hidePlumbing)}><span></span></button>
    </div>
  {/if}
</section>

<style>
  h3 { margin: 10px 0 2px; } /* its look: SettingsPage */
  .row { display: flex; gap: 16px; align-items: center; justify-content: space-between; padding: 6px 0; }
  .what { min-width: 0; }
  label { font-weight: 500; }
  .desc { margin: 2px 0 0; color: var(--text-faint); font-size: calc(12.5px * var(--ui-scale, 1)); }
</style>
