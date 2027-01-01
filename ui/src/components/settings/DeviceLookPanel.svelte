<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";
  import { mount, unmount } from "svelte";
  import Icon from "../Icon.svelte";
  import WorkspaceThemes from "./WorkspaceThemes.svelte";
  import { phone } from "../../lib/phone.svelte";
  import { deviceChose, deviceLook, setDeviceColours, setOwnLook } from "../../lib/device-look.svelte";
  import { inPhoneApp } from "../../lib/eink";
  import { change, settings } from "../../lib/settings.svelte";
  import { valueOf } from "../../lib/settings-schema";
  import { toast } from "../../lib/state.svelte";

  let { revealDisplay }: { revealDisplay: () => void } = $props();
  const scopeLabel = $props.id();
  const presetLabel = scopeLabel + "-presets";
  const systemDark = new MediaQuery("prefers-color-scheme: dark");
  const presets = [
    { name: "System", theme: "system", palette: "plain" },
    { name: "Light", theme: "light", palette: "plain" },
    { name: "Dark", theme: "dark", palette: "plain" },
    { name: "Warm paper", theme: "light", palette: "ink" },
    { name: "Monochrome", theme: "system", palette: "graphite" },
  ] as const;
  type Preset = typeof presets[number];
  const mode = $derived(inPhoneApp() && !deviceChose("ui.theme") ? "system" : valueOf("ui.theme"));
  const selected = (p: Preset) => mode === p.theme && valueOf("ui.palette") === p.palette &&
    !valueOf("ui.palette_dark") && !valueOf("ui.accent");
  function choose(p: Preset) {
    const colours = { theme: p.theme, palette: p.palette, palette_dark: null, accent: "" };
    if (deviceLook.own) setDeviceColours(colours);
    else change("Theme preset", c => Object.assign(c.ui, colours));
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
  <div class="themes-heading">
    <h3 id={presetLabel}>Colour presets</h3>
    {#if !settings.config?.ui.obsidian_theme}
      <button type="button" class="btn btn-ghost my-themes" aria-haspopup="dialog" aria-busy={loading} onclick={openThemes}>My themes</button>
    {/if}
  </div>
  {#if settings.config?.ui.obsidian_theme}
    <p class="desc">An Obsidian community theme is active.</p>
    <button class="btn btn-ghost community" type="button" onclick={revealDisplay}>Choose a community theme</button>
  {:else if inPhoneApp() && !deviceLook.own}
    <p class="desc">Turn on “Use one look across vaults” to choose a preset on this phone.</p>
  {:else}
    <div role="group" aria-labelledby={presetLabel} class="presets">
      {#each presets as p (p.name)}
        <button type="button" class="preset" aria-pressed={selected(p)} onclick={() => choose(p)}>
          <span class="pal-sample" data-theme={p.theme === "system" ? (systemDark.current ? "dark" : "light") : p.theme} data-palette={p.palette} aria-hidden="true">
            <i></i><b>Aa</b>
          </span>
          <span class="name">{p.name}{#if selected(p)} <Icon name="check" size={12}/>{/if}</span>
        </button>
      {/each}
    </div>
    <p class="desc">Presets change colours and reset the accent {deviceLook.own ? "on this device" : "for this vault"}.</p>
  {/if}
  <div class="scope">
    <label for="device-look-own" id={scopeLabel}>Use one look across vaults</label>
    <button type="button" id="device-look-own" class="switch" class:on={deviceLook.own} role="switch" aria-checked={deviceLook.own} aria-labelledby={scopeLabel}
      onclick={() => setOwnLook(!deviceLook.own)}><span></span></button>
  </div>
  {#if !phone.on}<WorkspaceThemes />{/if}
</section>

<style>
  .device-look { display: grid; gap: 8px; }
  h3, .desc { margin: 0; }
  .themes-heading, .scope { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .themes-heading { flex-wrap: wrap; }
  .my-themes, .community { color: var(--accent-strong); min-height: 32px; }
  .community { justify-self: start; text-align: start; white-space: normal; }
  .scope { margin-block-start: 4px; min-height: 32px; }
  .scope label { font-weight: 500; }
  .scope button { flex-shrink: 0; }
  .desc { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); line-height: 1.4; }
  .presets { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(94px * var(--ui-scale, 1))), 1fr)); gap: 8px; }
  .preset { display: grid; grid-template-rows: auto 1fr; gap: 3px; min-width: 0; padding: 4px; text-align: center;
    color: var(--text); font-size: calc(12px * var(--ui-scale, 1)); border: 1px solid var(--border-strong); border-radius: var(--radius); }
  .preset:hover { color: var(--heading); background: var(--bg-hover); }
  .preset:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .preset[aria-pressed=true] { border-color: var(--accent); background: var(--accent-soft); color: var(--heading); font-weight: 600; }
  .name { align-content: center; min-height: 26px; overflow-wrap: anywhere; }
  .name :global(svg) { vertical-align: middle; }
  .pal-sample { position: relative; display: grid; justify-items: start; align-items: center; padding-inline-start: 31%;
    color: var(--heading); background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-sm); }
  .pal-sample i { position: absolute; inset: 0 78% 0 0; border-right: 1px solid var(--border); background: var(--bg-alt); }
  .pal-sample i::before { content: ""; position: absolute; top: 28%; height: 12%; inset-inline: 16%; background: var(--accent); border-radius: var(--radius-sm); }
  .pal-sample b { font: 500 calc(22px * var(--ui-scale, 1))/1.85 var(--journal-serif); }
</style>
