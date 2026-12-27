<script lang="ts">
  import { onMount } from "svelte";
  import { portable } from "../../lib/portable-workspace";
  import ProfileReview from "./ProfileReview.svelte";
  import { exportProfile } from "../../lib/workspace-profile";
  import Icon from "../Icon.svelte";
  import { download } from "../../lib/research.svelte";
  import { errText } from "../../lib/text";
  import { currentLayout } from "../../lib/dock";
  import { captureShellState,listWorkspaces,readNamedWorkspace,importWorkspace,switchWorkspace,applyWorkspacePreset,visiblePresets,type SavedWorkspaceRecord } from "../../lib/workspaces";
  let {files,refresh}:{files:string[];refresh:()=>Promise<void>}=$props();
  let names=$state<string[]>([]), name=$state(""), from=$state(""),to=$state(""),message=$state(""),error=$state("");
  let includeProfile = $state(false);
  let input=$state.raw<SavedWorkspaceRecord & {profile?: unknown}>(), preview=$state.raw<ReturnType<typeof portable>>();
  const missing=$derived(preview?.paths.filter(p=>!files.includes(p))??[]);
  async function reload() {names=await listWorkspaces();}
  onMount(()=>{void reload();});
  async function exportLayout(source?:string) {
    try {
      error="";
      const result=portable(source? await readNamedWorkspace(source):{name:"Current workspace",version:2,updatedAt:"",dock:currentLayout(),shell:captureShellState()});
      const profile = includeProfile ? await exportProfile() : undefined;
      download(result.record.name+".json", JSON.stringify({...result.record, profile}, null, 2));
      message=`Exported ${result.count} panes · ${result.omitted} omitted`;
    } catch(e) {error=errText(e);}
  }
  async function review() {
    if(!input) return;
    try {error="";await refresh();preview=portable(input,from.trim().replace(/\/$/,""),to.trim().replace(/\/$/,""));}
    catch(e){preview=undefined;error=errText(e);}
  }
  async function choose(file?:File) {
    preview=undefined;input=undefined;from="";to="";message="";error="";
    if(!file) return;
    try {
      if(file.size>2_000_000) throw Error("Choose a workspace JSON file smaller than 2 MB");
      const data=JSON.parse(await file.text());
      if (!data || typeof data.name !== "string") throw Error("Choose a Kandinsky workspace");
      input=data;name=data.name;await review();
    } catch(e){error=errText(e);}
  }
  async function save() {
    if(!preview) return;
    try {
      await importWorkspace({...preview.record,name});
      message="Workspace added";preview=undefined;input=undefined;error="";await reload();
    } catch(e){error=errText(e);}
  }
</script>

<div class="stack">
  <div class="presets">
    {#each visiblePresets(false) as preset}
      <button onclick={()=>applyWorkspacePreset(preset.id)}>
        <Icon name={preset.icon} size={19}/><strong>{preset.label.replace(/^[●◎] /,"")}</strong><small>{preset.detail}</small>
      </button>
    {/each}
  </div>
  <div class="row"><h2 class="grow">Export</h2><button class="primary" onclick={()=>exportLayout()}>Export current layout</button></div>
  <p>Copy your files separately. Layouts include relative paths and sidebar size. They skip terminals, extension panes, web links, hidden files and floating windows.</p>
  <div>
    <label class="row"><input type="checkbox" bind:checked={includeProfile}/>Include my sidebar, keyboard shortcuts and extension choices</label>
    {#if includeProfile}<small>Includes this vault’s current preferences for any layout you export. Extension code, settings and accounts stay here.</small>{/if}
  </div>
  {#each names as n}<div class="item"><button class="grow link" onclick={()=>switchWorkspace(n)}>{n}</button><button onclick={()=>exportLayout(n)}>Export layout</button></div>{/each}
  <section class="stack box">
    <label class="field">Import a workspace<input type="file" accept=".json" onchange={e=>choose(e.currentTarget.files?.[0])}/></label>
    {#if input}
      <label class="field">Save as<input bind:value={name}/></label>
      <div class="row"><label class="field grow">Original folder<input bind:value={from} oninput={()=>preview=undefined}/></label>
        <label class="field grow">New folder<input bind:value={to} oninput={()=>preview=undefined}/></label><button onclick={review}>Preview layout</button></div>
    {/if}
    {#if preview}
      <p>{preview.count} panes · {preview.omitted} omitted · {missing.length} {missing.length===1?"missing file":"missing files"}</p>
      {#each preview.paths as f}<div>{f} {missing.includes(f)?"· Missing":""}</div>{/each}
      {#if input?.profile !== undefined}
        {#key input}<ProfileReview value={input.profile}/>{/key}
      {/if}
      <button class="primary" disabled={!name.trim()||!!missing.length} onclick={save}>Import workspace</button>
    {/if}
  </section>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
</div>


<style>
  .presets { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 12px; margin-bottom: 14px; }
  .presets button { border: 1px solid var(--border); padding: 14px; display: grid; grid-template-columns: auto 1fr; align-content: start; align-items: center; gap: 6px 12px; text-align: left; }
  .presets button :global(.icon) { color: var(--accent-strong); }
  .presets small { grid-column: 2; }
</style>
