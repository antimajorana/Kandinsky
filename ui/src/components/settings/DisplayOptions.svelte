<script lang="ts">
  import WorkspaceThemes from "./WorkspaceThemes.svelte";
  import { deviceChose, navigation, setCompactNavigation, setSinglePaneFocus } from "../../lib/device-look.svelte";
  import { inPhoneApp } from "../../lib/eink";
  import { oracleExplorer, setHidePlumbing } from "../../lib/oracle-explorer.svelte";
  import { phone } from "../../lib/phone.svelte";
  import { settings } from "../../lib/settings.svelte";
  import { setValue, valueOf } from "../../lib/settings-schema";
  import { app } from "../../lib/state.svelte";

  let { hasThemeField }: { hasThemeField: boolean } = $props();
  const labels = $props.id();
  const follows = $derived(valueOf("ui.theme") === "system" || (inPhoneApp() && !deviceChose("ui.theme")));
</script>

{#if !phone.on}<WorkspaceThemes />{/if}
{#if !phone.on}
  <div class="row">
    <div>
      <label for="compact-navigation" id={labels + "-compact"}>Compact navigation</label>
      <p>Fit more files and tabs on this screen without shrinking the text.</p>
    </div>
    <button type="button" id="compact-navigation" class="switch" class:on={navigation.compact} role="switch" aria-checked={navigation.compact} aria-labelledby={labels + "-compact"}
      onclick={() => setCompactNavigation(!navigation.compact)}><span></span></button>
  </div>
  <div class="row">
    <div>
      <label for="focus-single-pane" id={labels + "-focus"}>Focus on one pane</label>
      <p id={labels + "-focus-hint"}>Hide other split panes when you enter Focus. Exit to restore the layout.</p>
    </div>
    <button type="button" id="focus-single-pane" aria-labelledby={labels + "-focus"} aria-describedby={labels + "-focus-hint"}
      class="switch" class:on={navigation.singlePane} role="switch" aria-checked={navigation.singlePane}
      onclick={() => setSinglePaneFocus(!navigation.singlePane)}><span></span></button>
  </div>
{/if}
{#if !hasThemeField}
  <div class="row">
    <div>
      <label for="device-look-system" id={labels + "-system"}>Follow the system’s theme</label>
      <p>Switch between light and dark with your device.</p>
    </div>
    <button type="button" id="device-look-system" class="switch" class:on={follows} role="switch" aria-checked={follows} aria-labelledby={labels + "-system"}
      onclick={() => void setValue("ui.theme", follows ? app.theme : "system")}><span></span></button>
  </div>
{/if}
{#if settings.config?.developer_mode}
  <div class="row">
    <div>
      <label for="oracle-hide-plumbing" id={labels + "-plumbing"}>Hide agent plumbing in Explorer</label>
      <p>Hide agent files and index folders from the file tree. Search and links still work.</p>
    </div>
    <button type="button" id="oracle-hide-plumbing" class="switch" class:on={oracleExplorer.hidePlumbing} role="switch" aria-checked={oracleExplorer.hidePlumbing} aria-labelledby={labels + "-plumbing"}
      onclick={() => setHidePlumbing(!oracleExplorer.hidePlumbing)}><span></span></button>
  </div>
{/if}

<style>
  .row { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 6px 0; }
  .row div { min-width: 0; }
  .switch { flex-shrink: 0; }
  label { font-weight: 500; }
  p { margin: 2px 0 0; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
</style>
