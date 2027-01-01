<script lang="ts">
  import { navigation, setWorkspaceTheme, workspaceThemes } from "../../lib/device-look.svelte";
  const group = $props.id();
</script>

<fieldset class="workspace-themes">
  <legend>Workspace layout</legend>
  <div class="choices">
    {#each workspaceThemes as t (t.id)}
      <label>
        <input type="radio" name={group} checked={navigation.theme === t.id} aria-describedby={group + "-hint"}
          onchange={() => setWorkspaceTheme(t.id)} />
        {t.name}
      </label>
    {/each}
  </div>
  <p id={group + "-hint"}>{workspaceThemes.find(t => t.id === navigation.theme)?.hint} Applies on this device.</p>
</fieldset>

<style>
  fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
  legend { color: var(--heading); font-weight: 600; margin-bottom: 6px; padding: 0; }
  .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(100px * var(--ui-scale, 1))), 1fr)); gap: 6px; }
  label { display: flex; align-items: center; gap: 6px; min-height: 32px; min-width: 0; padding: 4px 8px; border-radius: var(--radius-sm); cursor: pointer; overflow-wrap: anywhere; }
  label:hover { background: var(--bg-hover); }
  label:has(input:checked) { background: var(--accent-soft); color: var(--heading); font-weight: 600; }
  label:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  input { flex: none; accent-color: var(--accent); margin: 0; }
  p { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); line-height: 1.4; margin: 6px 0 0; }
</style>
