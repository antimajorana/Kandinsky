import { api } from "../../lib/api";
import type { Paper } from "../../lib/gen/Paper";

export type Lookup = "revision" | "network";
export type Hit = {
  id: string;
  edge: "revision" | "reference" | "related" | "citing" | "seed";
  title: string;
  authors: string[];
  date?: string;
  doi?: string;
  arxiv?: string;
  version?: string;
  retracted?: boolean;
};

export function savedPaper(h: Hit, library: Paper[]) {
  return library.find(p => (h.doi && p.doi?.toLowerCase() === h.doi.toLowerCase()) ||
    (h.arxiv && p.arxiv?.replace(/v\d+$/,"") === h.arxiv) || (p.title && p.title.toLowerCase() === h.title.toLowerCase()));
}
export function suggestions(rows: Hit[], query:string, library:Paper[]) {
  const terms = (s:string) => new Set(s.toLowerCase().match(/[\p{L}\d]{4,}/gu)?.filter(w=> !/^(?:theory|using|from|with|that|this|into|some|their|between|study|analysis|through|about|paper)$/.test(w)));
  const interests = terms(library.map(p=>[p.title,...p.tags].join(" ")).join(" "));
  const ranked = new Map<string,{hit:Hit; score:number; reason:string}>();
  for (const h of rows) {
    if (h.retracted || h.edge === "seed" || h.edge === "revision" || savedPaper(h,library)) continue;
    const shared = [...terms(h.title)].filter(t=>interests.has(t));
    const score = shared.length + (h.edge === "related" ? 3 : h.edge === "citing" ? 2 : 1);
    const id = (h.doi || h.id).toLowerCase();
    const reason = ({related:"Related to",citing:"Cites",reference:"Referenced by"})[h.edge] + " " + query;
    if ((ranked.get(id)?.score ?? 0)<score) ranked.set(id,{hit:h,score,reason:reason + (shared.length ? " · in your library · "+shared.slice(0,4).join(", "):"")});
  }
  return [...ranked.values()].sort((a,b)=>b.score-a.score || (b.hit.date??"").localeCompare(a.hit.date??"")).slice(0,20);
}

const path = ".kandinsky/research/versions.json";
function isHit(row: Hit): boolean {
  return !!row && typeof row.title === "string" && Array.isArray(row.authors) &&
    typeof row.id === "string" && ["revision","reference","related","citing","seed"].includes(row.edge);
}

// Only the versions seen during explicit arXiv lookups are kept. No subscriptions or refresh jobs.
async function recordVersion(latest: Hit): Promise<Hit[]> {
  const doc = await api.exists(path) ? await api.file(path) : undefined;
  const versions: Hit[] = doc ? JSON.parse(doc.text) : [];
  if (!Array.isArray(versions) || !versions.every(row => isHit(row) && row.edge === "revision")) {
    throw Error("The saved arXiv version history is invalid. No changes were made.");
  }
  const next = [latest,...versions.filter(row => row.id !== latest.id || row.version !== latest.version)];
  const text = JSON.stringify(next,null,2);
  if (text !== doc?.text) {
    const written = doc ? await api.putFile(path,text,doc.mtime) : await api.createFile(path,text);
    if (!written.written) throw Error("Version history changed elsewhere. Try again.");
  }
  return next.filter(row => row.id === latest.id);
}

let lastArxiv = 0;
export async function lookup(kind: Lookup, query: string): Promise<Hit[]> {
  if (kind === "revision") {
    if (Date.now() - lastArxiv < 3100) throw Error("Wait a few seconds between arXiv requests.");
    lastArxiv = Date.now();
  }
  const rows = await api.pluginHelper("catalog-papers","citation_lookup",{kind,query},90) as Hit[];
  if (!Array.isArray(rows) || !rows.every(isHit)) throw Error("Check your version of Catalog · Science.");
  if (kind === "revision") {
    if (rows[0]?.edge !== "revision") throw Error("No matching arXiv version.");
    return recordVersion(rows[0]);
  }
  return rows;
}
