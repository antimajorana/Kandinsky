<script lang="ts">
  import Icon from "../Icon.svelte";
  import Dialog from "../Dialog.svelte";
  import { api } from "../../lib/api";
  import { openPath } from "../../lib/dock";
  import { errText } from "../../lib/text";
  import type { BaseField } from "../../lib/gen/BaseField";
  import type { BaseRow } from "../../lib/gen/BaseRow";
  import type { ViewEdit } from "../../lib/gen/ViewEdit";
  import { typed, type PreviewRow } from "../../lib/base-forms";

  let {path, rows, fields, properties, onedit, reload}: {
    path:string; rows:BaseRow[]; fields:BaseField[]; properties:string[];
    onedit:(e:ViewEdit, done:()=>void)=>void; reload:()=>Promise<void>
  } = $props();
  const id = $props.id();
  let active = $state(false);
  let tab = $state("Bulk edit");
  let draft = $state<BaseField[]>([]);
  let search = $state("");
  let filter = $derived(rows.map(r=>r.path).filter(p=>/\.md$/i.test(p) && p.toLowerCase().includes(search.toLowerCase())));
  let selected = $state<string[]>([]);
  let targets = $derived(rows.map(r=>r.path).filter(p=>selected.includes(p)));
  let headers = $state(""), data = $state(""), bulkMode = $state("set");
  let error = $state(""), info = $state(""), busy = $state(false);
  let schema = $state<number>();
  let preview = $state.raw<PreviewRow[]>([]), undo = $state.raw<PreviewRow[]>([]);
  const choices = $derived([...new Set([...fields.map(f=>f.key),...properties.filter(p=>!/^(file|formula)\./.test(p)).map(p=>p.replace(/^note\./,""))])]);
  const issues = $derived(preview.filter(r=>r.issues.length));
  const edits = $derived(preview.filter(r=>r.edit));
  function reset() { preview = []; info = ""; error = ""; }
  function show() {
    draft = structuredClone($state.snapshot(fields));
    selected = [];
    active = true;
    reset();
  }
  function move(i:number,by:number) { const field=draft.splice(i,1)[0]; draft.splice(i+by,0,field); }
  async function review(validate=false) {
    busy = true;
    reset();
    try {
      const paths = validate ? rows.map(r=>r.path).filter(p=>/\.md$/i.test(p)) : targets;
      if (!paths.length) throw Error("Select at least one Markdown row");
      const keys = headers.split(/[\t,]/).map(s=>s.trim());
      const rect = data.replace(/\r/g,"").replace(/\n$/,"").split("\n").map(line=>line.split("\t"));
      if (!validate) {
        if (keys.some(k=>!k) || new Set(keys).size !== keys.length) throw Error("List each property once");
        if (bulkMode==="set" && keys.length!==1) throw Error("Select one property or switch to paste");
        if (bulkMode==="paste" && (rect.length!==paths.length || rect.some(row=>row.length!==keys.length))) throw Error(`Paste ${paths.length} rows and ${keys.length} columns, separated by tabs`);
      }
      const requests = paths.map((p,i)=>validate? {path:p} : {path:p,values:Object.fromEntries(keys.map((k,j)=>[k,typed(bulkMode==="set"?data:rect[i][j],fields.find(f=>f.key===k))]))});
      schema = (await api.file(path)).mtime;
      const all: PreviewRow[]=[];
      for(let i=0;i<requests.length;i+=40) all.push(...await api.basePreview(path,requests.slice(i,i+40)));
      preview=all;
      info=`${paths.length} rows checked · ${issues.length} with issues` + (validate?"":` · ${edits.length} changes`);
    } catch(e) { error=errText(e); }
    finally { busy=false; }
  }
  async function apply(revert=false) {
    busy=true;
    const pending = revert?undo:edits;
    if (!revert && (await api.file(path).catch(()=>null))?.mtime!==schema) {
      preview=[]; error="This Base changed. Review the current rules and preview again."; busy=false; return;
    }
    const failed:PreviewRow[] = [], changed:PreviewRow[] = [];
    const problems:string[]=[];
    for (const row of pending) {
      const edit=row.edit!;
      try {
        const current = await api.file(row.path);
        if (current.text !== (revert?edit.next:edit.original) || (!revert && current.mtime!==edit.mtime)) throw Error("Changed since preview");
        const saved = await api.putFile(row.path, revert?edit.original:edit.next,current.mtime);
        if (!saved.written) throw Error("Could not save");
        changed.push(row);
      } catch(e) { failed.push(row); problems.push(row.path+" · "+errText(e)); }
    }
    reset();
    undo=revert?failed:changed;
    info=`${changed.length} rows ${revert?"restored":"updated"}.`;
    error=problems.join("\n");
    busy=false;
    await reload();
  }
</script>

<button type="button" class="tools" aria-label="Data tools" title="Data tools · Bulk edit, forms and validation" aria-haspopup="dialog" onclick={show}><Icon name="sliders" size={13} /><span>Data tools</span></button>
{#if active}
  <Dialog label="Data tools" onclose={()=>{if(!busy) active=false;}}>
    <div class="tools-body">
      <header><h2>Data tools</h2><button class="btn" disabled={busy} onclick={()=>active=false}>Close</button></header>
      <div class="row">{#each ["Bulk edit","Form","Validation"] as t}<button class="btn" class:primary={tab===t} disabled={busy} onclick={()=>{tab=t;reset();}}>{t}</button>{/each}</div>
      {#if tab !== "Form" && rows.some(r => !/\.md$/i.test(r.path))}
        <p>Bulk edits and validation apply to Markdown rows only. Edit other files individually in the table or inspector.</p>
      {/if}
      {#if tab==="Form"}
        <p>Set the order and rules for New row across this Base. Existing notes keep their values.</p>
        {#each draft as f,i}
          <div class="field">
            <div class="row">
              <input aria-label="Property key" list={id} placeholder="Property" bind:value={f.key}/>
              <input aria-label="Field label" placeholder="Label" bind:value={f.label}/>
              <select aria-label="Field type" bind:value={f.kind} onchange={()=>f.choices=[]}>
                {#each ["text","number","bool","date","datetime","list","tags","link","links","enum","status","rating"] as kind}<option>{kind}</option>{/each}
              </select>
              <label><input type="checkbox" bind:checked={f.required}/> Required</label>
              <button class="btn" aria-label="Move up" disabled={!i} onclick={()=>move(i,-1)}>↑</button>
              <button class="btn" aria-label="Move down" disabled={i===draft.length-1} onclick={()=>move(i,1)}>↓</button>
              <button class="btn" aria-label="Remove field" onclick={()=>draft.splice(i,1)}>×</button>
            </div>
            {#if f.kind==="enum" || f.kind==="status"}
              <input aria-label="Choices" placeholder="Draft, Review, Done" value={f.choices.join(",")} oninput={e=>f.choices=e.currentTarget.value.split(",")}/>
            {/if}
          </div>
        {/each}
        <div class="row">
          <button class="btn" onclick={()=>draft.push({key:"",label:"",kind:"text",required:false,choices:[]})}>+ Add field</button>
          <button class="btn primary" onclick={()=>onedit({op:"form",fields:draft.map(f=>({...f,key:f.key.trim(),choices:f.choices.map(s=>s.trim())}))},()=>active=false)}>Save form</button>
        </div>
      {:else if tab==="Validation"}
        <p>Check all Markdown rows in this view against the {fields.length} saved form fields.</p>
        <button class="btn" disabled={busy||!fields.length} onclick={()=>review(true)}>Validate view</button>
      {:else}
        {#if undo.length}<button class="btn" disabled={busy} onclick={()=>apply(true)}>Undo last edit · {undo.length} rows</button>{/if}
        {#if !preview.length}
          <fieldset disabled={busy}>
            <div class="row"><input type="search" placeholder="Filter rows" bind:value={search}/><button class="btn" onclick={()=>selected=[...new Set([...selected,...filter])]}>Select visible</button><button class="btn" onclick={()=>selected=[]}>Clear</button><span>{targets.length} selected</span></div>
            <div class="paths">{#each filter as p}<label><input type="checkbox" value={p} bind:group={selected}/> {p}</label>{/each}</div>
            <div class="row"><select aria-label="Mode" bind:value={bulkMode}><option value="set">Set one property</option><option value="paste">Paste cells</option></select>
            <input aria-label="Properties" list={id} placeholder={bulkMode==="set"?"Property":"Column keys, separated by commas"} bind:value={headers}/></div>
            <textarea rows="3" placeholder={bulkMode==="set"?"New value":"Paste tab-separated cells in view order"} bind:value={data}></textarea>
            <p>Empty cells clear values. Unconfigured properties use text. Undo covers the last batch of unchanged notes while this Base is open. Automations and related notes may change separately.</p>
            <button class="btn primary" disabled={!targets.length} onclick={()=>review()}>Preview changes</button>
          </fieldset>
        {:else}
          <div class="row"><button class="btn" disabled={busy} onclick={reset}>Back</button><button class="btn primary" disabled={busy||!!issues.length||!edits.length} onclick={()=>apply()}>Apply {edits.length} changes</button></div>
        {/if}
      {/if}
      <datalist {id}>{#each choices as c}<option value={c}></option>{/each}</datalist>
      {#if busy}<p role="status">Working…</p>{/if}
      {#if info}<p role="status">{info}</p>{/if}
      {#if error}<p role="alert">{error}</p>{/if}
      {#each preview as row}
        {#if row.issues.length || row.edit}
          <div class="field"><button class="file" onclick={()=>openPath(row.path)}>{row.path}</button>
            {#each row.issues as message}<p role="alert">{message}</p>{/each}
            {#if row.edit}{#each Object.entries(row.edit.after) as [key,v]}<div>{key} · {JSON.stringify(row.edit.before[key])} → {JSON.stringify(v)}</div>{/each}{/if}
          </div>
        {/if}
      {/each}
    </div>
  </Dialog>
{/if}
<style>
  .tools { flex:none; min-height: 34px; display: inline-flex; align-items: center; gap: 5px; padding: 0 7px; color: var(--text-muted); border-radius: var(--radius); }
  .tools:hover { color: var(--journal-green); background: var(--journal-wash); }
  @container base (max-width: 550px) {
    .tools { min-height: 38px; }
  }
  @container base (max-width: 350px) {
    .tools span { display: none; }
    .tools { min-width: 34px; justify-content: center; }
  }
  .tools-body { width:min(720px,94vw); max-height:85vh; overflow:auto; background:var(--bg-elev); padding:20px; border:1px solid var(--border-strong); border-radius:var(--radius); display:flex; flex-direction:column; gap:12px; box-shadow:var(--shadow-pop); font-size:calc(13px * var(--ui-scale, 1)); }
  header,.row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  header {justify-content:space-between}
  h2,p {margin:0} p {color:var(--text-muted);line-height:1.55}
  h2 { font: 500 calc(26px * var(--ui-scale, 1))/1.2 var(--journal-serif); letter-spacing: -.025em; color: var(--journal-ink); }
  [role="alert"] {white-space:pre-wrap;color:var(--red)}
  .file {color:var(--link)}
  fieldset,.field {display:grid;gap:10px;border:none;padding:0;min-width:0;margin:0}
  .field {border-top:1px solid var(--border);padding:10px 0;overflow-wrap:anywhere}
  input:not([type="checkbox"]),select,textarea {background:var(--bg);color:var(--text);border:1px solid var(--border-strong);padding:7px;min-width:0;flex:1;border-radius:var(--radius-sm);font:inherit}
  .paths {max-height:160px;overflow:auto;display:grid;gap:5px}
</style>
