<script lang="ts">
  import { navigation, setWorkspaceTheme, workspaceThemes } from "../../lib/device-look.svelte";
  const group = $props.id();
</script>

<fieldset class="workspace-themes">
  <legend>Workspace theme</legend>
  <div class="choices">
    {#each workspaceThemes as t}
      <label class={t.id} title={t.hint}>
        <input type="radio" name={group} checked={navigation.theme === t.id} aria-label={t.name}
          onchange={() => setWorkspaceTheme(t.id)} />
        <span class="sample" aria-hidden="true">
          <span class="index"><i></i><i></i><i></i><i></i></span>
          <span class="page"><b></b><i></i><i></i><i></i></span>
        </span>
        <span class="name">{t.name}</span>
      </label>
    {/each}
  </div>
  <p>{workspaceThemes.find(t => t.id === navigation.theme)?.hint} Applies on this device.</p>
</fieldset>

<style>
  fieldset { margin: 0 0 14px; padding: 0; border: 0; min-width: 0; }
  legend { color: var(--heading); font-size: 15px; font-weight: 600; margin-bottom: 10px; padding: 0; }
  .choices { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,108px),1fr)); gap: 8px; }
  label { position: relative; display: grid; gap: 5px; padding: 5px; border: 1px solid var(--border-strong); border-radius: var(--radius-lg); cursor: pointer; min-width: 0; }
  label:hover { background: var(--bg-hover); }
  input { position: absolute; width: 100%; height: 100%; opacity: 0; cursor: pointer; margin: 0; }
  label:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); }
  label:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .name { text-align: center; font-size: 12.5px; font-weight: 500; color: var(--text); }
  label:has(input:checked) .name { font-weight: 650; color: var(--heading); }
  .sample { display: flex; height: 70px; border: 1px solid var(--border); background: var(--bg); overflow: hidden; border-radius: var(--radius); }
  .index { width: 28%; padding: 9px 5px; display: flex; flex-direction: column; gap: 5px; background: var(--bg-alt); }
  i, b { height: 3px; border-radius: 2px; background: var(--border-strong); display: block; }
  .index i:first-child { background: var(--accent); }
  .page { padding: 12px 10%; flex: 1; border-top: 6px solid var(--bg-hover); }
  b { background: var(--heading); opacity: .8; width: 65%; height: 5px; margin-bottom: 7px; }
  .page i { margin-bottom: 4px; }
  .page i:last-child { width: 45%; }
  .kandinsky .index { display: grid; grid-template-columns: 1fr 1fr; align-content: start; gap: 4px; }
  .kandinsky .index i { height: 7px; }
  .notion .page { border-top: none; padding-top: 17px; }
  .obsidian .index { border-left: 9px solid var(--accent-soft); width: 39%; }
  .obsidian .page { border-top: 8px solid var(--bg-alt); padding-inline: 6%; }
  .folio .index { width: 20%; background: transparent; }
  .folio .sample { background: var(--bg-alt); }
  .folio .page { margin: 4px 12% 4px 0; background: var(--bg); border: 1px solid var(--border); }
  p { color: var(--text-muted); font-size: 12.5px; line-height: 1.5; margin: 7px 0 0; }
  @media (forced-colors: active) { input { opacity: 1; width: 16px; height: 16px; } }
</style>
