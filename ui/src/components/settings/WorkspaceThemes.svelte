<script lang="ts">
  import { navigation, setWorkspaceTheme, workspaceThemes } from "../../lib/device-look.svelte";
  const group = $props.id();
</script>

<fieldset class="workspace-themes">
  <legend><h3>Workspace layout</h3></legend>
  <div class="choices">
    {#each workspaceThemes as t (t.id)}
      <label>
        <input type="radio" name={group} checked={navigation.theme === t.id} aria-describedby={group + "-hint"}
          onchange={() => setWorkspaceTheme(t.id)} />
        {t.name}
      </label>
    {/each}
  </div>
  <p id={group + "-hint"}>{workspaceThemes.find(t => t.id === navigation.theme)?.hint} Layout stays on this device.</p>
</fieldset>

<style>
  fieldset { margin: 8px 0 0; padding: 0; border: 0; min-width: 0; }
  legend { margin-bottom: 8px; padding: 0; }
  h3 { margin: 0; }
  .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(120px * var(--ui-scale, 1))), 1fr)); gap: 8px; }
  label { display: flex; align-items: center; gap: 8px; min-height: 36px; min-width: 0; padding: 4px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius); cursor: pointer; overflow-wrap: anywhere; }
  label:hover { background: var(--bg-hover); }
  label:has(input:checked) { border-color: var(--accent); background: var(--accent-soft); color: var(--heading); font-weight: 600; }
  label:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  input { flex: none; accent-color: var(--accent); margin: 0; cursor: pointer; }
  @media (any-pointer: coarse) { label { min-height: 44px; } }
  p { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); line-height: 1.4; margin: 6px 0 0; }
</style>
