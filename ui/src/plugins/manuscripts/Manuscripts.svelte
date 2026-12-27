<script lang="ts">
  import { stringify } from "yaml";
  import { api } from "../../lib/api";
  import { errText } from "../../lib/text";
  import { openPath } from "../../lib/dock";
  import { frontmatterOf, splitFrontmatter } from "../../lib/property-model";
  import { anchorLine, sectionOf, linkParts } from "../../lib/note-anchor";
  import { refreshVault, resolveLink } from "../../lib/vault";
  import { dirOf } from "../../lib/paths";
  import { research,folders,slug,projectOf,stem,download,nameOf } from "../../lib/research.svelte";
  import { inspect,linkIndex,type Issue } from "../../lib/research-audit";
  import { openPaperWorkflowModal } from "../../lib/paper-modals.svelte";
  import type { FileDoc } from "../../lib/types";
  let {files,refresh}:{files:string[];refresh:()=>Promise<void>}=$props();
  const id=$props.id();
  const start="<!-- kandinsky:sections -->", end="<!-- /kandinsky:sections -->";
  const project=$derived(slug(research.project));
  const drafts=$derived(files.filter(p=>p.startsWith(folders[1]) && p.endsWith(".md") && (!project||projectOf(p)===project)));
  let current=$state.raw<FileDoc>(), sections=$state<string[]>([]), title=$state(""), target=$state(""), anchor=$state("");
  let error=$state(""), busy=$state(false), message=$state("");
  let findings=$state.raw<Issue[]>([]), compiled=$state(""), words=$state(0), citationCount=$state(0);
  function reset() {error="";message="";compiled="";findings=[];}
  function parse(doc:FileDoc) {
    const body=doc.text.split(start)[1]?.split(end)[0];
    if(body===undefined || doc.text.split(start).length!==2 || doc.text.split(end).length!==2 || doc.text.indexOf(end)<doc.text.indexOf(start))
      throw Error("Section markers are missing or ambiguous. Open the draft to check its outline.");
    const lines=body.split("\n").map(l=>l.trim()).filter(Boolean);
    if(lines.some(l=>!/^!\[\[[^\[\]|]+\]\]$/.test(l))) throw Error("Keep only section embeds between the outline markers. Move other writing outside them before reordering.");
    current=doc;
    sections=lines.map(l=>l.slice(3,-2));
  }
  async function load(path:string) {
    reset(); busy=true;current=undefined;
    try {await refreshVault();parse(await api.file(path));}
    catch(e){error=errText(e);}
    finally {busy=false;}
  }
  async function create() {
    reset(); busy=true;
    try {
      const t=slug(title), folder=project||"General";
      if(!t) throw Error("Choose a manuscript title");
      const path=folders[1]+folder+"/"+t+".md";
      const text="---\n"+stringify({type:"manuscript",project:folder,status:"draft"})+"---\n\n# "+title.trim()+"\n\n"+start+"\n\n"+end+"\n";
      if(!(await api.createFile(path,text)).written) throw Error("A manuscript with this name exists");
      title="";await refresh();await load(path);
    } catch(e){error=errText(e);}
    finally {busy=false;}
  }
  async function reorder(next:string[]) {
    if(!current||busy) return;
    reset();busy=true;
    try {
      const {path,text,mtime}=current;
      if ((await api.file(path)).text!==text) throw Error("The draft changed. Reload the outline before editing.");
      const updated=text.slice(0,text.indexOf(start)+start.length)+"\n\n"+next.map(s=>"![["+s+"]]").join("\n\n")+"\n\n"+text.slice(text.indexOf(end));
      await api.putFile(path,updated,mtime);
      parse(await api.file(path));
      target="";anchor="";
    } catch(e){error=errText(e);}
    finally {busy=false;}
  }
  function move(i:number,by:number) {const next=[...sections];next.splice(i+by,0,next.splice(i,1)[0]);void reorder(next);}
  function dest(s:string) {return resolveLink(linkParts(s)[0],dirOf(current?.path??""));}
  async function add() {
    try {
      if(!files.includes(target)||!target.endsWith(".md")||target===current?.path||/[\[\]#|]/.test(target+anchor)) throw Error("Select another Markdown note");
      if(anchor && !anchorLine((await api.file(target)).text,anchor)) throw Error("Heading or block not found");
      await reorder([...sections,stem(target)+(anchor?"#"+anchor:"")]);
    } catch(e){error=errText(e);}
  }
  async function check() {
    if(!current) return;
    reset();busy=true;
    try {
      await Promise.all([refresh(),refreshVault()]);
      const doc=await api.file(current.path);
      parse(doc);
      const issues:Issue[]=[], names=linkIndex(files);
      const known=new Set((await api.refs().catch(()=>[])).map(p=>p.key)), cited=new Set<string>();
      for(const path of files.filter(p=>p.endsWith(".bib"))) {
        try {
          for(const m of (await api.file(path)).text.matchAll(/@\w+\s*\{\s*([^,\s]+)/g)) known.add(m[1]);
        } catch(e) {issues.push({path,line:1,kind:"Bibliography",detail:errText(e)});}
      }
      const read=async(p:string)=>(await api.file(p)).text;
      async function review(path:string,text:string,body:string) {
        issues.push(...(await inspect(path,text,names,read,known)).issues);
        const props=frontmatterOf(text)?.data;
        const warn=(kind:string,detail:string)=>issues.push({path,line:1,kind,detail});
        if(props?.private===true || props?.visibility==="private" || /%%|<!--\s*private/i.test(body)) warn("Privacy","Private note or annotation");
        if(/^\s*- \[ \]|\b(?:TODO|FIXME|TBD|XXX)\b/m.test(body)) warn("Incomplete","Unfinished tasks or placeholders");
        if(/```(?:dataview|tasks|base|query)|!\[\[.*?\]\]/.test(body)) warn("Embed","Check nested embeds and dynamic blocks before sending");
        for (const m of body.matchAll(/(?:^|[\s[;])@([\w.:/-]*[\w-])/gm)) {
          cited.add(m[1]);
          if(!known.has(m[1])) warn("Missing citation","@"+m[1]);
        }
        for (const m of body.matchAll(/\[\[([^\]|#]+)/g)) if(known.has(m[1])) cited.add(m[1]);
      }
      const body=splitFrontmatter(doc.text).body;
      const before=body.slice(0,body.indexOf(start)), after=body.slice(body.indexOf(end)+end.length);
      await review(doc.path,doc.text,before+after);
      const parts=[before.trim()];
      for(const section of sections) {
        const path=dest(section), [,fragment]=linkParts(section);
        if (!path || !path.endsWith(".md") || path===doc.path) {
          issues.push({path:doc.path,line:1,kind:"Missing section",detail:section});continue;
        }
        const text=await read(path);
        if(fragment&&!anchorLine(text,fragment)) {issues.push({path,line:1,kind:"Missing section",detail:section});continue;}
        const part=fragment?sectionOf(text,fragment):splitFrontmatter(text).body;
        await review(path,text,part);
        parts.push(part.trim());
      }
      if(after.trim()) parts.push(after.trim());
      if(parts.length===1&&!sections.length) issues.push({path:doc.path,line:1,kind:"Outline",detail:"No sections selected"});
      findings=issues;
      compiled=parts.join("\n\n")+"\n";
      words=compiled.match(/\S+/g)?.length??0;
      citationCount=cited.size;
    } catch(e){error=errText(e);}
    finally {busy=false;}
  }
  async function snapshot() {
    if(!current) return;
    try {
      const path="research/revisions/"+projectOf(current.path)+"/"+nameOf(current.path)+"/"+new Date().toISOString().replaceAll(":","-")+".md";
      if(!(await api.createFile(path,compiled)).written) throw Error("Revision name already exists");
      message="Revision saved";await refresh();
    } catch(e) {error=errText(e);}
  }
</script>

<div class="stack">
  <form class="row" onsubmit={e=>{e.preventDefault();void create();}}>
    <input class="grow" required aria-label="Manuscript title" placeholder="New manuscript title" bind:value={title}/>
    <button class="primary" disabled={busy}>Create manuscript</button>
  </form>
  <p>Add section notes in reading order. Your outline saves automatically.</p>
  <div class="row">{#each drafts as path}
    <button class:tag={current?.path===path} disabled={busy} onclick={()=>load(path)}>{nameOf(path)} · {projectOf(path)}</button>
  {/each}</div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if current}
    {@const doc=current}
    <section class="stack box">
      <div class="row"><h2 class="grow">{nameOf(doc.path)}</h2>
        <button onclick={()=>openPath(doc.path)}>Open draft</button>
        <button disabled={busy} onclick={()=>load(doc.path)}>Reload</button>
        <button onclick={()=>openPaperWorkflowModal("add")}>Add reference</button>
      </div>
      <div>{#each sections as s,i}
        {@const path=dest(s)}
        <div class="item"><small>{i+1}</small><button class="grow link" disabled={!path} onclick={()=>path&&openPath(path)}>{s}</button>
          <button aria-label="Move up" disabled={busy||i===0} onclick={()=>move(i,-1)}>↑</button>
          <button aria-label="Move down" disabled={busy||i===sections.length-1} onclick={()=>move(i,1)}>↓</button>
          <button disabled={busy} onclick={()=>reorder(sections.filter((_,j)=>i!==j))}>Unlink</button>
        </div>
      {:else}<p>Add your introduction or first section below.</p>{/each}</div>
      <div class="row">
        <input class="grow" list={id} aria-label="Section note" placeholder="Choose a Markdown note…" bind:value={target}/>
        <datalist {id}>{#each files.filter(f=>f.endsWith(".md")&&f!==doc.path&&f.toLowerCase().includes(target.toLowerCase())).slice(0,150) as f}<option value={f}></option>{/each}</datalist>
        <input aria-label="Section heading" placeholder="Heading or ^block" bind:value={anchor}/>
        <button disabled={busy||!target} onclick={add}>+ Add section</button>
      </div>
    </section>
    <div class="row">
      <button class="primary" disabled={busy} onclick={check}>Check draft</button>
      {#if compiled}<span>{words} words · {citationCount} cited works · {findings.length} findings</span>{/if}
    </div>
    {#if compiled}
      {#each findings as issue}
        <div class="item"><button class="link" onclick={()=>openPath(issue.path,issue.line)}>{nameOf(issue.path)}</button><strong>{issue.kind}</strong>{issue.detail}</div>
      {/each}
      <details><summary>Review compiled Markdown</summary><pre>{compiled}</pre></details>
      <p>Export uses the last checked text. Linked images and bibliography files stay in the vault.</p>
      <div class="row">
        <button class="primary" disabled={findings.some(x=>x.kind==="Missing section")} onclick={()=>download(nameOf(doc.path)+".md",compiled)}>Download Markdown</button>
        <button disabled={findings.some(x=>x.kind==="Missing section")} onclick={snapshot}>Save revision</button>
        <small>{message}</small>
      </div>
    {/if}
    <details><summary>Saved revisions</summary>
      {#each files.filter(f=>f.startsWith("research/revisions/"+projectOf(doc.path)+"/"+nameOf(doc.path)+"/")).sort().reverse() as file}
        <button class="link" onclick={()=>openPath(file)}>{nameOf(file)}</button>
      {:else}<p>No revisions yet.</p>{/each}
    </details>
  {/if}
</div>
<style>
  pre {white-space:pre-wrap;overflow-wrap:anywhere;max-height:400px;overflow:auto;background:var(--bg-elev);padding:16px}
</style>
