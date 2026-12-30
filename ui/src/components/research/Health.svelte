<script lang="ts">
  import { onDestroy } from "svelte";
  import { api } from "../../lib/api";
  import { errText } from "../../lib/text";
  import { openPath } from "../../lib/dock";
  import { download } from "../../lib/research.svelte";
  import { scan,replacement,linksIn,type Issue } from "../../lib/research-audit";
  import { anchorLine } from "../../lib/note-anchor";
  import { app } from "../../lib/state.svelte";
  import { editors } from "../../lib/registry";
  import { drafts, showRecovery } from "../../lib/recovery-center";
  let recoverable = $state(0), recoveryError = $state("");
  function checkDraft(path:string) {
    if ([...editors].some(([id, ed]) => ed.path === path && app.dirty[id]))
      throw Error("Save or recover your open edits before repairing this link.");
  }
  const id=$props.id();
  let report=$state.raw<Awaited<ReturnType<typeof scan>>>(), active=$state(false), message=$state(""), error=$state("");
  let query=$state(""), kind=$state("All findings"), take=$state(80);
  let issues=$derived(report?.issues??[]);
  let kinds=$derived([...new Set(issues.map(x=>x.kind))].sort());
  let matches=$derived((kind==="Links"?report?.references??[]:issues).filter(x=>(kind==="All findings" || x.kind===kind) && (x.path+" "+x.detail).toLowerCase().includes(query.toLowerCase())));
  let current=$state.raw<Issue>(),target=$state(""),fragment=$state(""), pending=$state.raw<{path:string; text:string;mtime:number;next:string;count:number}>(),all=$state(false);
  let controller:AbortController;
  async function run() {
    active=true;error="";current=undefined;pending=undefined;controller=new AbortController();
    recoverable=0; recoveryError="";
    void drafts().then(files => { recoverable=files.length; }, e => { recoveryError=errText(e); });
    try {
      report=await scan((n,total)=>message=`Checked ${n} of ${total} documents`,controller.signal);
      message=`${report.files.length} files · ${report.issues.length} findings · ${report.references.length} links`;
      if (!["Links","All findings"].includes(kind) && !kinds.includes(kind)) kind="All findings";
    } catch(e) { message=controller.signal.aborted?"Scan stopped":errText(e); }
    finally {active=false;}
  }
  onDestroy(()=>controller?.abort());
  function select(issue:Issue) {
    current=issue;target=issue.ref?.dest||"";fragment=issue.ref?.anchor||"";pending=undefined;error="";all=false;
  }
  const result=$derived(current?.ref&&target?replacement(current.ref,current.path,target,fragment):"");
  async function preview() {
    if(!current?.ref) return;
    try {
      error="";
      const {path,ref}=current;
      checkDraft(path);
      if (!report?.files.includes(target) || /[\[\]#|\n]/.test(target) || /[\[\]|\n]/.test(fragment)) throw Error("Choose an existing, linkable destination");
      if (fragment&&target.endsWith(".md")&&!anchorLine((await api.file(target)).text,fragment)) throw Error("Heading or block not found");
      const doc=await api.file(path);
      const found=linksIn(doc.text,path).filter(r=>r.wiki===ref.wiki && r.raw===ref.raw);
      if(!found.some(r=>r.offset===ref.offset)) throw Error("Source changed. Scan again before replacing.");
      const replacements=found.filter(r=>all||r.offset===ref.offset);
      let next=doc.text;
      for(const r of replacements.reverse()) next=next.slice(0,r.offset)+result+next.slice(r.offset+r.raw.length);
      pending={...doc,next,count:replacements.length};
    } catch(e){error=errText(e);}
  }
  async function apply() {
    if (!pending) return;
    const edit=pending;pending=undefined;
    try { checkDraft(edit.path);await api.putFile(edit.path,edit.next,edit.mtime);await run(); }
    catch(e){error=errText(e);}
  }
</script>
<div class="stack">
  <div class="row"><h2 class="grow">Diagnostics</h2>
    {#if active}<button onclick={()=>controller.abort()}>Stop</button>
    {:else}<button class="primary" onclick={run}>Scan vault</button>{/if}
    {#if report}<button onclick={()=>download("vault-health.json",JSON.stringify(report,null,2))}>Export report</button>{/if}
  </div>
  <p>Checks indexed vault files, note links, headings, blocks, attachments, PDF marks, Canvas files, Base rules, properties, dependencies, conflicts and plugin syntax. Web links are left alone.</p>
  <p role="status">{message}</p>
  {#if recoverable || recoveryError}
    <div class="row">
      {#if recoveryError}Could not check recovery copies. {recoveryError}
      {:else}{recoverable} recovery {recoverable === 1 ? "copy" : "copies"} available.{/if}
      <button onclick={showRecovery}>Recovery Center…</button>
    </div>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if report&&!active}
    <div class="row">
      <select aria-label="Finding type" bind:value={kind}>
        <option>All findings</option><option value="Links">All links and backlinks</option>
        {#each kinds as k}<option value={k}>{k} ({issues.filter(x=>x.kind===k).length})</option>{/each}
      </select>
      <input class="grow" type="search" aria-label="Filter report" placeholder="Source, destination or issue…" bind:value={query}/>
      <span class="tag">{matches.length}</span>
    </div>
    {#if current?.ref}
      <div class="box stack">
        <h3>Retarget link · {current.path} · line {current.line}</h3>
        <div class="row">
          <label class="grow field">Destination file<input list={id} bind:value={target} oninput={()=>pending=undefined}/></label>
          <datalist {id}>{#each (current.candidates??[]).concat(report.files.filter(f=>f.toLowerCase().includes(target.toLowerCase())).slice(0,120)) as dest}<option value={dest}></option>{/each}</datalist>
          <label class="field">Heading or ^block<input bind:value={fragment} oninput={()=>pending=undefined}/></label>
        </div>
        <p>{current.ref.raw} → {result}</p>
        <label><input type="checkbox" bind:checked={all} onchange={()=>pending=undefined}/> Replace matching destinations of this type throughout this note</label>
        <div class="row">
          {#if pending}<button class="primary" onclick={apply}>Confirm {pending.count} {pending.count===1?"replacement":"replacements"}</button>
          {:else}<button class="primary" disabled={!result||result===current.ref.raw} onclick={preview}>Preview repair</button>{/if}
          <button onclick={()=>{current=undefined;pending=undefined;}}>Cancel</button>
        </div>
      </div>
    {/if}
    <div>{#each matches.slice(0,take) as x}
      <div class="item"><div class="grow"><small>{x.kind} · </small>
        {#if x.path}<button class="link" onclick={()=>openPath(x.path,x.line)}>{x.path} · {x.line}</button>{/if}
        <p>{x.detail}</p></div>
        {#if x.ref}<button onclick={()=>select(x)}>Retarget</button>{/if}
      </div>
    {:else}<p>No matching findings.</p>{/each}</div>
    {#if matches.length>take}<button onclick={()=>take+=80}>Show more</button>{/if}
  {/if}
</div>
