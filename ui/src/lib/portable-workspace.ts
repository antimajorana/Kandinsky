import { paneId,paneTitle,type PaneSpec } from "./panes";
import { foldedSections, sidebarWidth } from "./sidebar-layout";
import type { SavedWorkspaceRecord } from "./workspaces";

type TabGroup = {id:string;label:string;color:string;collapsed:boolean;panelIds:string[]};
type Node = {type:string;size:number;data:Node[]|{views:string[];id:string;activeView?:string;tabGroups?:TabGroup[]}};
type Panel = {params:PaneSpec;id:string;title:string;contentComponent:string;tabComponent:string};
type Layout = {grid:{root:Node;width:number;height:number;orientation:string}; panels:Record<string,Panel>;activeGroup?:string};
const size=(n:number)=>Number.isFinite(n)?Math.min(20000,Math.max(1,n)):500;
const safe=(path:string)=>typeof path==="string" && !/[\\:\u0000-\u001f]/.test(path) && !path.split("/").some(part=>!part||part.startsWith("."));
const fileKinds=new Set(["editor","page","pdf","image","base","notebook","canvas","excalidraw","table"]);
function specOf(raw:PaneSpec, from:string,to:string):PaneSpec|null {
  if(!raw) return null;
  if (raw.kind==="research" && raw.tool) {
    return raw.tool==="vault" || raw.tool==="workspaces" ? {kind:"research",tool:raw.tool} : null;
  }
  if (["research","graph","today","calendar","search","outline","files"].includes(raw.kind)) return {kind:raw.kind} as PaneSpec;
  if (!fileKinds.has(raw.kind) || !("path" in raw) || !raw.path || !safe(raw.path)) return null;
  let path=raw.path;
  if (from && path.startsWith(from+"/")) path=(to?to+"/":"")+path.slice(from.length+1);
  if (!safe(path)) throw Error("Use a vault-relative folder");
  const spec={kind:raw.kind,path} as PaneSpec;
  if (raw.kind==="pdf" && spec.kind==="pdf" && typeof raw.page==="number"&&raw.page>0) spec.page=raw.page;
  if (raw.kind==="editor" && spec.kind==="editor" && typeof raw.line==="number"&&raw.line>0) spec.line=raw.line;
  if (raw.kind==="base" && spec.kind==="base" && typeof raw.view==="string") spec.view=raw.view;
  return spec;
}

// Rebuild both directions. Never trust a saved component, panel ID, command, URL or plugin argument.
export function portable(record:SavedWorkspaceRecord|null,from="",to="") {
  if (!record || record.version!==2 || typeof record.name!=="string") throw Error("Choose a version 2 Kandinsky workspace");
  const layout=record.dock as Layout;
  if(!layout?.grid?.root || !layout.panels) throw Error("This file has no pane layout");
  const panels:Record<string,Panel>=Object.create(null), paths:string[]=[];
  let activeGroup:string|undefined, groups=0, count=0;
  function walk(node:Node,depth:number):Node|null {
    if(depth>32||++count>500) throw Error("Workspace layout is too large");
    if (Array.isArray(node.data)) {
      const data=node.data.map(n=>walk(n,depth+1)).filter((n):n is Node=>!!n);
      return data.length?{type:"branch",size:size(node.size),data}:null;
    }
    const views:string[]=[];
    const remap=new Map<string,string>();
    let activeView:string|undefined;
    for(const old of node.data.views) {
      const spec=specOf(layout.panels[old]?.params,from,to);
      if(!spec) continue;
      const id=paneId(spec);
      if(panels[id]) continue;
      remap.set(old,id);
      panels[id]={id,title:paneTitle(spec),tabComponent:"kandinsky",contentComponent:spec.kind,params:spec};
      if ("path" in spec && spec.path) paths.push(spec.path);
      if(node.data.activeView===old) activeView=id;
      views.push(id);
    }
    if(!views.length) return null;
    const id=String(++groups);
    if(layout.activeGroup===node.data.id) activeGroup=id;
    activeView ||= views[0];
    const tabGroups:TabGroup[]=[];
    if (Array.isArray(node.data.tabGroups)) {
      for (const group of node.data.tabGroups.slice(0,500)) {
        if (!Array.isArray(group?.panelIds) || typeof group.label !== "string") continue;
        const label=group.label.trim().replace(/\s+/g," ").slice(0,60);
        if (!label) continue;
        const panelIds:string[]=[];
        for (const key of group.panelIds) {
          const pane=remap.get(key);
          if (pane) { panelIds.push(pane); remap.delete(key); }
        }
        if (!panelIds.length) continue;
        const color=["blue","green","orange","purple"].includes(group.color)?group.color:"blue";
        tabGroups.push({id:`group-${id}-${tabGroups.length}`,label,color,panelIds,
          collapsed:group.collapsed===true && !panelIds.includes(activeView)});
      }
    }
    return {type:"leaf",size:size(node.size),data:{id,views,activeView,...(tabGroups.length?{tabGroups}:{})}};
  }
  const root=walk(layout.grid.root,0);
  if(!root || root.type!=="branch") throw Error("This layout contains no portable panes");
  const dock:Layout={panels,activeGroup,grid:{root,width:size(layout.grid.width),height:size(layout.grid.height),orientation:layout.grid.orientation==="VERTICAL"?"VERTICAL":"HORIZONTAL"}};
  const width = record.shell?.sidebarWidth;
  const result: SavedWorkspaceRecord = {
    version: 2, name: record.name, updatedAt: new Date().toISOString(), dock,
    shell: {
      sidebarWidth: typeof width === "number" ? sidebarWidth(width) : undefined,
      sidebarCollapsed: record.shell?.sidebarCollapsed === true,
      foldedSections: Array.isArray(record.shell?.foldedSections) ? foldedSections(record.shell.foldedSections) : undefined,
      terminalVisible: false,
    },
  };
  return {record:result,paths,count:Object.keys(panels).length,omitted:Object.keys(layout.panels).length-Object.keys(panels).length};
}
