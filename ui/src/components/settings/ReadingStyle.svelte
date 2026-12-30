<script lang="ts">
  import Dialog from "../Dialog.svelte";
  import { settings, updateSettings, proseFamily } from "../../lib/settings.svelte";
  import { app } from "../../lib/state.svelte";
  import { deviceKeeps, lookOf, setDeviceLook } from "../../lib/device-look.svelte";
  import type { Palette } from "../../lib/gen/Palette";
  import { errText } from "../../lib/text";

  let { onclose }: { onclose: () => void } = $props();
  const original = $state.snapshot(settings.config!);
  const look = lookOf(original.ui);
  const theme = app.theme;
  const initialPalette = (theme === "dark" && look.palette_dark) || look.palette;
  const canTint = !document.documentElement.matches(".eink, [data-contrast=high]") && !look.obsidian_theme;
  const palettes: [Palette, string][] = [["plain", "Plain"], ["ink", "Warm paper"], ["graphite", "Graphite"], ["sage", "Sage"]];
  if (!palettes.some(([id]) => id === initialPalette)) palettes.unshift([initialPalette, "Current"]);
  let palette = $state<Palette>(initialPalette);
  const defaults = settings.defaults?.editor;
  let font = $state(original.editor.prose_font);
  let size = $state(original.editor.prose_font_size);
  let width = $state(original.editor.prose_width);
  let spacing = $state(original.editor.prose_line_height);
  let busy = $state(false), error = $state("");
  const effective = $derived(size === defaults?.prose_font_size ? Math.max(16, size) : size);
  const fonts = [...new Set([original.editor.prose_font, defaults?.prose_font ?? "Inter", "Georgia", "Inter", "Courier New"])];
  function reset() {
    if (!defaults) return;
    font = defaults.prose_font;
    width = defaults.prose_width;
    size = defaults.prose_font_size;
    spacing = defaults.prose_line_height;
    palette = initialPalette;
  }
  async function apply() {
    busy = true;
    const dark = theme === "dark";
    const key = dark ? "ui.palette_dark" : "ui.palette";
    const tint = canTint && palette !== initialPalette;
    const local = deviceKeeps(key);
    try {
      await updateSettings(c => {
        if (font !== original.editor.prose_font) c.editor.prose_font = font;
        if (size !== original.editor.prose_font_size) c.editor.prose_font_size = size;
        if (spacing !== original.editor.prose_line_height) c.editor.prose_line_height = spacing;
        if (width !== original.editor.prose_width) c.editor.prose_width = width;
        if (tint && !local) c.ui[dark ? "palette_dark" : "palette"] = palette;
      });
      if (tint && local) setDeviceLook(key, palette);
      onclose();
    } catch (e) { error = errText(e); busy = false; }
  }
</script>

<Dialog label="Reading style" center onclose={() => { if (!busy) onclose(); }}>
  <section class="style-panel">
    <h2>Reading style</h2>
    <div class="paper" class:pal-sample={canTint && palette !== initialPalette} data-palette={palette} data-theme={theme}>
      <article style:font-family={proseFamily(font)} style:font-size={effective + "px"} style:line-height={spacing}
        style:max-width={width ? width + "ch" : "none"}>
        <h3>A walk by the river</h3>
        <p>Beyond the old bridge, the path follows a bend in the water. We stopped under the <span>willow trees</span> to draw the view.</p>
      </article>
    </div>
    <fieldset disabled={busy}>
      {#if canTint}
        <div class="choices" role="group" aria-label="Workspace palette">
          {#each palettes as [id, label]}
            <button type="button" class="pal-sample" data-theme={theme} data-palette={id}
              aria-pressed={palette === id} onclick={() => palette = id}><i></i>{label}</button>
          {/each}
        </div>
      {/if}
      <label>Typeface
        <select bind:value={font}>{#each fonts as name}<option value={name}>{name || "System"}</option>{/each}</select>
      </label>
      <label>Text size <span><input aria-label="Text size" type="range" min="10" max="28" bind:value={size}/><output>{effective} px</output></span></label>
      <label>Line spacing <span><input aria-label="Line spacing" type="range" min="1.2" max="2.2" step="0.05" bind:value={spacing}/><output>{spacing.toFixed(2)}</output></span></label>
      <label>Line width <span><input aria-label="Line width" type="range" min="0" max="200" bind:value={width}/><output>{width ? width + " ch" : "Full"}</output></span></label>
      <p class="hint">Text settings apply to all notes in this workspace.{#if canTint} The palette sets the {theme} colors {deviceKeeps("ui.palette") ? "on this device" : "for the workspace"}.{/if}</p>
      {#if error}<p role="alert">{error}</p>{/if}
      <footer>
        <button class="btn btn-ghost" onclick={reset} disabled={!defaults}>Reset text</button>
        <button class="btn btn-ghost" onclick={onclose}>Cancel</button>
        <button class="btn primary" onclick={apply}>{busy ? "Applying…" : "Apply"}</button>
      </footer>
    </fieldset>
  </section>
</Dialog>

<style>
  .style-panel { background:var(--bg-elev); border:1px solid var(--border); border-radius:var(--radius-xl); padding:clamp(14px,3vw,26px); width:min(660px,100%); max-height:calc(100dvh - 34px); overflow:auto; box-shadow:var(--shadow-pop); }
  h2 { font:var(--journal-section); color:var(--heading); margin:0 0 16px; }
  .paper { background:var(--bg); color:var(--text); border-radius:var(--radius); padding:20px; border:1px solid var(--border); height:clamp(132px,25vh,220px); overflow:auto; }
  article { margin:auto; overflow-wrap:anywhere; }
  h3 { margin:0 0 .45em; font:500 1.35em/1.2 var(--journal-serif); color:var(--heading); letter-spacing:-.02em; }
  p { margin:0; }
  article span { color:var(--link); text-decoration:underline; text-underline-offset:.2em; }
  fieldset { display:grid; border:0; min-width:0; padding:0; margin:14px 0 0; gap:12px; }
  label { display:grid; grid-template-columns: minmax(85px,1fr) minmax(0,2fr); align-items:center; gap:8px; }
  label span,.choices,footer { display:flex; align-items:center; gap:8px; }
  .choices { flex-wrap:wrap; gap:6px; margin-bottom:4px; }
  .choices button { display:flex; align-items:center; gap:6px; font:inherit; border:1px solid var(--border); background:var(--bg); color:var(--text); padding:6px 10px; border-radius:var(--radius); cursor:pointer; }
  .choices i { background:var(--accent); width:9px; height:9px; border-radius:50%; }
  .choices button[aria-pressed=true] { border-color:currentColor; box-shadow:inset 0 0 0 .5px currentColor; }
  select { min-width:0; background:var(--bg); color:var(--text); border:1px solid var(--border); padding:6px; border-radius:var(--radius); }
  output { min-width:6ch; text-align:right; font-variant-numeric:tabular-nums; color:var(--text-muted); }
  input { min-width:0; flex:1; accent-color:var(--accent); }
  .hint { color:var(--text-muted); font-size:.92em; line-height:1.55; }
  footer { margin-top:4px; flex-wrap:wrap; }
  footer button:first-child { margin-right:auto; }
</style>
