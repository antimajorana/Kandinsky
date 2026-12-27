// Shared by the journal and the optional writing plugin. Each pane owns its own navigation.
export const research = $state({ project: "" });
export const slug = (s: string) => s.trim().replace(/[\\/:*?"<>|#\[\]\r\n^]+/g,"-").replace(/^[. ]+|[. ]+$/g,"").slice(0,100);
export const folders = ["research/journal/", "research/manuscripts/"];
export function projectOf(path: string) { return path.split("/")[2] ?? ""; }
export const stem = (p: string) => p.replace(/\.md$/i,"");
export const nameOf = (p: string) => stem(p).split("/").pop()!;
export const journalTitle = (path: string) => nameOf(path).replace(/^\d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2} /, "");
export const day = (d = new Date()) => new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);

export function download(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], {type:"text/plain;charset=utf-8"}));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
