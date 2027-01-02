<script lang="ts">
  import { deviceChose, navigation, setCompactNavigation, setSinglePaneFocus } from "../../lib/device-look.svelte";
  import { inPhoneApp } from "../../lib/eink";
  import { oracleExplorer, setAgentFolder, setHidePlumbing } from "../../lib/oracle-explorer.svelte";
  import { phone } from "../../lib/phone.svelte";
  import { settings } from "../../lib/settings.svelte";
  import { setValue, valueOf } from "../../lib/settings-schema";
  import { app } from "../../lib/state.svelte";
  import { errText } from "../../lib/text";
  import { treeView } from "../../lib/tree-view.svelte";
  import { vaultFiles, vaultReady } from "../../lib/vault";

  let { hasThemeField }: { hasThemeField: boolean } = $props();
  const labels = $props.id();
  const follows = $derived(valueOf("ui.theme") === "system" || (inPhoneApp() && !deviceChose("ui.theme")));
  let folder = $state("");
  let folderInput = $state<HTMLInputElement>();
  let problem = $state("");
  let suggestions = $state.raw<string[]>([]);
  const choices = $derived.by(() => {
    const q = folder.trim().toLowerCase();
    const matches: string[] = [];
    for (const path of suggestions) {
      if (path.toLowerCase().includes(q) && !oracleExplorer.folders.includes(path)) matches.push(path);
      if (matches.length === 30) break;
    }
    return matches;
  });
  async function suggestFolders() {
    await vaultReady();
    const paths = new Set<string>();
    for (const p of vaultFiles()) {
      for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) paths.add(p.slice(0, i));
    }
    suggestions = [...paths].sort();
  }
  async function changeFolder(path: string, add: boolean) {
    problem = "";
    try {
      await setAgentFolder(path, add);
      if (add) folder = "";
    } catch (e) { problem = errText(e); }
    folderInput?.focus();
  }
</script>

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
<section aria-labelledby={labels + "-plumbing"}>
  <div class="row">
    <div>
      <label for="oracle-hide-plumbing" id={labels + "-plumbing"}>Hide agent plumbing in Explorer</label>
      <p id={labels + "-hint"}>Hide selected folders in this vault{settings.config?.developer_mode ? " and standard agent files in the tree" : ""}. Search and links still work.</p>
      {#if treeView.showAll && oracleExplorer.hidePlumbing}<p>Show hidden files is on. Turn it off in File options to hide these folders.</p>{/if}
    </div>
    <button type="button" id="oracle-hide-plumbing" class="switch" class:on={oracleExplorer.hidePlumbing} role="switch" aria-checked={oracleExplorer.hidePlumbing} aria-labelledby={labels + "-plumbing"}
      aria-describedby={labels + "-hint"}
      onclick={() => setHidePlumbing(!oracleExplorer.hidePlumbing)}><span></span></button>
  </div>
  <form onsubmit={e => { e.preventDefault(); void changeFolder(folder.trim(), true); }}>
    <input bind:this={folderInput} bind:value={folder} list={labels + "-choices"} placeholder="Projects/Agents" aria-label="Agent folder path"
      spellcheck="false" onfocus={suggestFolders} oninput={() => { problem = ""; }} readonly={oracleExplorer.saving} />
    <datalist id={labels + "-choices"}>{#each choices as path (path)}<option value={path}></option>{/each}</datalist>
    <button class="btn btn-ghost" disabled={!folder.trim() || oracleExplorer.saving}>Add folder</button>
  </form>
  {#if problem || oracleExplorer.error}<p class="problem" role="alert">{problem || oracleExplorer.error}</p>{/if}
  {#if oracleExplorer.folders.length}
    <ul aria-label="Agent folders">
      {#each oracleExplorer.folders as path (path)}
        <li><span>{path}</span>
          <button type="button" class="btn" aria-label="Remove {path} from agent plumbing" disabled={oracleExplorer.saving}
            onclick={() => void changeFolder(path, false)}>Remove</button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .row { display: flex; gap: 12px; align-items: center; justify-content: space-between; padding: 6px 0; }
  .row div { min-width: 0; }
  .switch { flex-shrink: 0; }
  label { font-weight: 500; }
  p { margin: 2px 0 0; color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); }
  form, li { display: flex; align-items: center; gap: 8px; }
  input { flex: 1; min-width: 0; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); padding: 5px 8px; background: var(--bg); color: var(--text); font: inherit; }
  ul { list-style: none; padding: 0; margin: 6px 0 0; }
  li span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  li button { color: var(--text-muted); }
  li button:hover { color: var(--text); background: var(--bg-hover); }
  .problem { color: var(--red); }
</style>
