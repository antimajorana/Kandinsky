import { api } from "./api";
import { anchorLine, linkParts } from "./note-anchor";
import { fences } from "./fence-walk";
import { basename, dirOf, resolveInVault } from "./paths";
import { wikilinksIn } from "./wikilink-syntax";
import { resolveLink, refreshVault } from "./vault";
import { stem } from "./research.svelte";
import { errText } from "./text";

export type Ref = {line:number; offset:number; raw:string; wiki:boolean; target:string; anchor?:string; dest?:string};
export type Issue = {path:string; line:number; kind:string; detail:string; ref?:Ref; candidates?:string[]};
export function linksIn(text:string, path:string) {
  const links:Ref[] = [];
  let pos=0;
  const code=fences();
  for (const [i,line] of text.split("\n").entries()) {
    const start=pos;
    pos+=line.length+1;
    if (code.code(line) || /^(?: {4}|\t)/.test(line)) continue;
    const visible=line.replace(/(`+).*?\1/g,s=>" ".repeat(s.length));
    function record(raw:string,offset:number,wiki:boolean) {
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(raw)) return;
      const [target,anchor]=linkParts(raw);
      const dest=target?resolveLink(target,dirOf(path),wiki)??undefined:path;
      links.push({line:i+1,offset:start+offset,raw,wiki,target,anchor,dest});
    }
    for (const m of wikilinksIn(visible)) {
      if (m.start && visible[m.start-1]==="\\") continue;
      record(m.target,visible.indexOf(m.target,m.start+(m.embed?3:2)),true);
    }
    for(const m of visible.matchAll(/!?\[[^\]\n]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\s*\)/g)) {
      const raw=m[1]||m[2];
      if(!raw) continue;
      record(raw,m.index!+m[0].indexOf(raw,m[0].indexOf("](")+2),false);
    }
  }
  return links;
}

export function linkIndex(files:string[]) {
  const names=new Map<string,string[]>();
  for (const file of files) {
    const key=basename(file).toLowerCase();
    const group=names.get(key)??[];
    group.push(file);
    names.set(key,group);
  }
  return names;
}
export async function inspect(path:string, text:string, names:Map<string,string[]>, getText:(p:string)=>Promise<string>, known:Set<string>) {
  const issues:Issue[]=[], links=linksIn(text,path);
  const add=(line:number,kind:string,detail:string,ref?:Ref,candidates?:string[])=>issues.push({path,line,kind,detail,ref,candidates});
  for (const ref of links) {
    const {target,dest,anchor,line,raw}=ref;
    const key=basename(target).toLowerCase();
    const candidates=names.get(key+".md")??names.get(key)??[];
    if (ref.wiki && target && !target.includes("/") && candidates.length>1) add(line,"Ambiguous link",raw,ref,candidates);
    if (!dest) {
      if (known.has(target)) continue;
      if (target.startsWith("@ext/") || target.startsWith("../") && resolveInVault(target,dirOf(path))===null) {
        try { await api.rawHead(target,1); } catch {add(line,"External file",raw,ref);}
      } else add(line,/\.\w{2,8}$/.test(target)&&!target.endsWith(".md")?"Missing attachment":"Broken link",raw,ref);
    } else if (anchor && /\.md$/i.test(dest) && !/\.excalidraw\.md$/i.test(dest)) {
      let name=anchor;
      try { name=decodeURIComponent(name); } catch { /* malformed escapes remain searchable */ }
      try {
        if (!anchorLine(await getText(dest),name)) add(line,"Missing anchor",raw,ref);
      } catch(e) { add(line,"Unreadable target",errText(e),ref); }
    }
  }
  if (/^\s*(?:depends_on|conventions|up)\s*:/im.test(text)) {
    const health = await api.noteUpstream(path);
    if (health.state!=="ok") add(1,"Dependency",health.label+" · "+health.reasons.map(r=>r.detail).join(", "));
  }
  return {issues,links};
}

export async function scan(progress:(n:number,total:number)=>void, signal:AbortSignal) {
  await refreshVault();
  const files=await api.files({index:true}), names=linkIndex(files);
  const issues:Issue[]=[], references:Issue[]=[], connected=new Set<string>();
  const cache=new Map<string,Promise<string>>();
  const read=(p:string)=>{
    const hit=cache.get(p);
    if (hit) return hit;
    if (cache.size>=80) cache.delete(cache.keys().next().value!);
    const fetch=api.file(p).then(d=>d.text);
    cache.set(p,fetch);
    return fetch;
  };
  const error=(path:string,e:unknown)=>issues.push({path,line:1,kind:"Check failed",detail:errText(e)});
  const audit=await api.propertiesAudit(true).catch(e=>{error("",e);return null;});
  for (const row of audit?.issues??[]) issues.push({path:row.path,line:row.line,kind:"Property",detail:row.key+" · "+row.message});
  for (const detail of audit?.spec_problems??[]) issues.push({path:audit!.spec_path,line:1,kind:"Schema",detail});
  const papers=await api.refs().catch(e=>{error("",e);return [];});
  const known=new Set(papers.map(p=>p.key));
  const checkedPdfs = new Set<string>();
  for (const paper of papers) {
    signal.throwIfAborted();
    if (!paper.pdf || checkedPdfs.has(paper.pdf)) continue;
    checkedPdfs.add(paper.pdf);
    if (!files.includes(paper.pdf)) {
      try { await api.rawHead(paper.pdf, 1); }
      catch { issues.push({path:paper.dir+"/"+paper.key+".md",line:1,kind:"Library PDF",detail:"Cannot read "+paper.pdf}); }
    }
  }
  for (const [name,paths] of names) if (paths.length>1 && /\.md$/i.test(name)) {
    for(const path of paths) issues.push({path,line:1,kind:"Duplicate name",detail:paths.filter(p=>p!==path).join(", ")});
  }
  for(const path of files) {
    if (/sync-conflict|conflicted copy|conflict[-_ ]\d{4}/i.test(path)) issues.push({path,line:1,kind:"Conflict copy",detail:"Compare this file with the original."});
  }
  const docs=files.filter(f=>/\.(md|canvas|base)$/i.test(f) && !/\.excalidraw\.md$/i.test(f));
  progress(0,docs.length);
  for (let i=0;i<docs.length;i+=6) {
    signal.throwIfAborted();
    await Promise.all(docs.slice(i,i+6).map(async path=>{
      try {
        const text=await read(path);
        if (path.endsWith(".canvas")) {
          for (const node of JSON.parse(text).nodes??[]) if (node.file && !files.includes(node.file)) issues.push({path,line:1,kind:"Canvas",detail:"Missing file · "+node.file});
          return;
        }
        if (path.endsWith(".base")) {
          // Opening a Base runs due templates. A diagnostic must only evaluate the text.
          const base=await api.baseQuery(text);
          if (base.error) issues.push({path,line:1,kind:"Base",detail:base.error});
          if (base.form?.length) {
            const paths=[...new Set(base.views.flatMap(v=>v.rows.map(r=>r.path)).filter(p=>/\.md$/i.test(p)))];
            for(let j=0;j<paths.length;j+=100) for(const r of await api.basePreview(path,paths.slice(j,j+100).map(p=>({path:p})))) {
              for (const detail of r.issues) issues.push({path:r.path,line:1,kind:"Base rule",detail:path+" · "+detail});
            }
          }
          return;
        }
        const note=await inspect(path,text,names,read,known);
        issues.push(...note.issues);
        for(const ref of note.links) {
          if(ref.dest && ref.dest!==path) {connected.add(path);connected.add(ref.dest);}
          references.push({path,line:ref.line,kind:"Links",detail:ref.raw+(ref.dest?" → "+ref.dest:""),ref});
        }
        if(!text.trim()) issues.push({path,line:1,kind:"Empty note",detail:"No content"});
        if (/^```pdf-marks\b/m.test(text)) {
          const {pdf}=await api.pdfOfNote(path);
          if (!pdf || !pdf.startsWith("@ext/")&&!pdf.startsWith("../")&&!files.includes(pdf)) issues.push({path,line:1,kind:"PDF marks",detail:pdf||"Missing PDF association"});
          else await api.pdfMarks(pdf);
        }
        const syntax=/^\s*```(dataviewjs|dataview|tasks|templater|quickadd)\b|<%\*?\s*tp\./gim;
        for(const m of text.matchAll(syntax)) issues.push({path,line:text.slice(0,m.index).split("\n").length,kind:"Plugin review",detail:(m[1]||"Templater")+" · verify this block before switching."});
      } catch(e) {error(path,e);}
    }));
    progress(Math.min(i+6,docs.length),docs.length);
  }
  for (const path of docs) if (path.endsWith(".md") && !connected.has(path)) issues.push({path,line:1,kind:"Isolated note",detail:"No resolved links to or from another scanned file."});
  return {issues,references,files};
}

export function replacement(ref:Ref,path:string,dest:string,fragment:string) {
  if (ref.wiki) return stem(dest)+(fragment?"#"+fragment:"");
  const parts=dirOf(path).split("/").filter(Boolean), target=dest.split("/");
  while (parts.length && parts[0]===target[0]) { parts.shift(); target.shift(); }
  return "../".repeat(parts.length)+target.map(s=>encodeURIComponent(s).replaceAll("(","%28").replaceAll(")","%29")).join("/")+(fragment?"#"+encodeURIComponent(fragment):"");
}
