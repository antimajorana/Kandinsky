<script lang="ts">
  // Settings → Appearance: whose look this screen draws. Off (the default), each vault's own; on, the theme, the
  // colour schemes, the contrast, the shapes, the accent and the text size below are this device's own
  // (device-look.svelte.ts), the same in every vault here, and the vaults' files are left alone.
  import { MediaQuery } from "svelte/reactivity";
  import { mount, unmount } from "svelte";
  import WorkspaceThemes from "./WorkspaceThemes.svelte";
  import { deviceChose, deviceLook, navigation, setCompactNavigation, setSinglePaneFocus, setDeviceColours, setOwnLook } from "../../lib/device-look.svelte";
  import { inPhoneApp } from "../../lib/eink";
  import { oracleExplorer, setHidePlumbing } from "../../lib/oracle-explorer.svelte";
  import { phone } from "../../lib/phone.svelte";
  import { change, settings } from "../../lib/settings.svelte";
  import { setValue, valueOf } from "../../lib/settings-schema";
  import { app, toast } from "../../lib/state.svelte";

  let { hasThemeField }: { hasThemeField: boolean } = $props();
  // Hosts that omit the three-way theme field still get a system-theme switch.
  const follows = $derived(valueOf("ui.theme") === "system" || (inPhoneApp() && !deviceChose("ui.theme")));
  /** Off keeps what is on screen now, so nothing jumps. */
  const follow = (on: boolean) => void setValue("ui.theme", on ? "system" : app.theme);

  const systemDark = new MediaQuery("prefers-color-scheme: dark");
  const presets = [
    { name: "Light", theme: "light", palette: "plain" },
    { name: "Dark", theme: "dark", palette: "plain" },
    { name: "Warm paper", theme: "light", palette: "ink" },
    { name: "Monochrome", theme: "system", palette: "graphite" },
  ] as const;
  type Preset = typeof presets[number];
  const selected = (p: Preset) => valueOf("ui.theme") === p.theme && valueOf("ui.palette") === p.palette &&
    !valueOf("ui.palette_dark") && !valueOf("ui.accent");
  function choose(p: Preset) {
    const colours = { theme: p.theme, palette: p.palette, palette_dark: null, accent: "" };
    if (deviceLook.own) setDeviceColours(colours);
    else change("Colour preset", c => Object.assign(c.ui, colours));
  }
  let loading = $state(false);
  async function openThemes() {
    if (loading) return;
    loading = true;
    try {
      const { default: CustomThemes } = await import("./CustomThemes.svelte");
      if (!settings.config) return;
      const dialog = mount(CustomThemes, {
        target: document.body,
        props: { onclose: () => { void unmount(dialog); } },
      });
    } catch { toast("Couldn’t open My themes", "Try reopening Appearance.", "error"); }
    finally { loading = false; }
  }
</script>

<section class="settings-panel device-look">
  {#if !phone.on}<WorkspaceThemes />{/if}
  <div class="presets-heading">
    <h3>Colour presets</h3>
    {#if !phone.on && !settings.config?.ui.obsidian_theme}
      <button type="button" class="btn btn-ghost my-themes" aria-haspopup="dialog" aria-busy={loading} onclick={openThemes}>My themes</button>
    {/if}
  </div>
  {#if settings.config?.ui.obsidian_theme}
    <p class="desc">Choose the default workspace palette above to use presets.</p>
  {:else if inPhoneApp() && !deviceLook.own}
    <p class="desc">Turn on “Use one look across vaults” below to choose a preset on this phone.</p>
  {:else}
    <div role="group" aria-label="Colour presets" class="presets">
      {#each presets as p}
        <button type="button" class="preset" aria-pressed={selected(p)} onclick={() => choose(p)}>
          <span class="pal-sample" data-theme={p.theme === "system" ? (systemDark.current ? "dark" : "light") : p.theme} data-palette={p.palette} aria-hidden="true">
            <i></i><b>Aa</b>
          </span>
          <span>{p.name}</span>
        </button>
      {/each}
    </div>
    <p class="desc">Sets the theme, day and night colours and accent {deviceLook.own ? "on this device" : "for this vault"}. Monochrome follows the system.</p>
  {/if}
  <h3>This device</h3>
  {#if !phone.on}
    <div class="row">
      <div class="what">
        <label for="compact-navigation">Compact navigation</label>
        <p class="desc">Fit more files and tabs on this screen without shrinking the text.</p>
      </div>
      <button id="compact-navigation" aria-label="Compact navigation" class="switch" class:on={navigation.compact} role="switch" aria-checked={navigation.compact}
        onclick={() => setCompactNavigation(!navigation.compact)}><span></span></button>
    </div>
    <div class="row">
      <div class="what">
        <label for="focus-single-pane">Focus on one pane</label>
        <p class="desc" id="focus-single-pane-hint">Hide other split panes when you enter Focus. Exit to restore the layout.</p>
      </div>
      <button id="focus-single-pane" aria-label="Focus on one pane" aria-describedby="focus-single-pane-hint"
        class="switch" class:on={navigation.singlePane} role="switch" aria-checked={navigation.singlePane}
        onclick={() => setSinglePaneFocus(!navigation.singlePane)}><span></span></button>
    </div>
  {/if}
  <div class="row">
    <div class="what">
      <label for="device-look-own">Use one look across vaults</label>
      <p class="desc">{deviceLook.own
        ? "Appearance changes apply to all vaults on this device. Other devices keep their settings."
        : "Each vault uses its own appearance settings."}</p>
    </div>
    <button id="device-look-own" class="switch" class:on={deviceLook.own} role="switch" aria-checked={deviceLook.own} aria-label="This device keeps its own look" onclick={() => setOwnLook(!deviceLook.own)}><span></span></button>
  </div>
  {#if !hasThemeField}
    <div class="row">
      <div class="what">
        <label for="device-look-system">Follow the system's theme</label>
        <p class="desc">Switch between light and dark with your device.</p>
      </div>
      <button id="device-look-system" class="switch" class:on={follows} role="switch" aria-checked={follows} aria-label="Follow the system's theme" onclick={() => follow(!follows)}><span></span></button>
    </div>
  {/if}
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
  .presets-heading { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 6px; }
  .row { display: flex; gap: 16px; align-items: center; justify-content: space-between; padding: 6px 0; }
  .what { min-width: 0; }
  label { font-weight: 500; }
  .desc { margin: 2px 0 0; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
  .presets { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 100px), 1fr)); gap: 8px; padding: 6px 0; }
  .preset { display: grid; gap: 6px; justify-items: stretch; padding: 4px; color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1)); border: 1px solid var(--border); border-radius: var(--radius); }
  .preset:hover { color: var(--heading); border-color: var(--border-strong); }
  .preset[aria-pressed=true] { border-color: var(--accent); background: var(--accent-soft); color: var(--heading); font-weight: 600; }
  .pal-sample { position: relative; display: grid; justify-items: start; align-items: center; padding-inline-start: 31%; color: var(--heading); background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-sm); }
  .pal-sample i { position: absolute; inset: 0 78% 0 0; border-right: 1px solid var(--border); background: var(--bg-alt); }
  .pal-sample i::before { content: ""; position: absolute; top: 28%; height: 12%; inset-inline: 16%; background: var(--accent); border-radius: var(--radius-sm); }
  .pal-sample b { font: 500 calc(22px * var(--ui-scale, 1))/1.85 var(--journal-serif); }
</style>
