// The notebook note holds its cover and optional question separately from journal entries.
import { stringify } from "yaml";
import { api } from "./api";
import { frontmatterOf } from "./property-model";
import { localDay } from "./local-day";
import { coverFor, coverProperties, type NotebookCover } from "./notebook-cover";
import { folders, journalTitle, nameOf, projectOf, slug, stem } from "./research.svelte";
import type { FileDoc } from "./types";

export const notebookFolder = "research/notebooks/";
const notebookPath = (name: string) => notebookFolder + name + ".md";
export const dateAtNoon = (date: string) => new Date(date + "T12:00:00");
export function journalDate(path: string): string {
  const d = nameOf(path).slice(0, 10);
  return /^\d{4}-\d\d-\d\d$/.test(d) && localDay(dateAtNoon(d)) === d ? d : "";
}

export interface Volume {
  name: string;
  notePath?: string;
  entries: string[];
  days: string[];
}

export function volumes(files: readonly string[]): Volume[] {
  const books = new Map<string, Volume>();
  function book(name: string) {
    let v = books.get(name);
    if (!v) {
      v = { name, entries: [], days: [] };
      books.set(name, v);
    }
    return v;
  }
  for (const path of files) {
    if (!path.endsWith(".md")) continue;
    if (path.startsWith(notebookFolder) && !path.slice(notebookFolder.length).includes("/")) {
      book(nameOf(path)).notePath = path;
    } else if (path.startsWith(folders[0]) && path.split("/").length === 4 && journalDate(path)) {
      book(projectOf(path)).entries.push(path);
    }
  }
  for (const v of books.values()) {
    v.entries.sort();
    v.days = [...new Set(v.entries.map(journalDate))];
  }
  return [...books.values()].sort((a,b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export interface JournalInput {
  title: string; notes: string; date: string;
  type?: string; evidence?: string; question?: string; source?: string; next?: string;
}
const checks = (text: string) => text.split("\n").map(t => t.trim()).filter(Boolean).map(t => "- [ ] " + t).join("\n");
const sourceText = (source: string, files: readonly string[]) => files.includes(source) ? "[[" + stem(source) + "]]" : source;

export async function writeEntry(project: string, input: JournalInput, files: readonly string[]): Promise<string> {
  const now = new Date(), date = input.date || localDay(now);
  const title = input.title.trim(), head = slug(title);
  if (!head) throw Error("Give this entry a title.");
  if (!input.notes.trim()) throw Error("Write a note before saving.");
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || localDay(dateAtNoon(date)) !== date) throw Error("Choose a valid date.");
  const time = now.toTimeString().slice(0,8).replaceAll(":","-");
  const path = folders[0] + project + "/" + date + " " + time + " " + head + ".md";
  const entry = input.type || "Observation", evidence = input.evidence || "Unreviewed";
  const meta = stringify({type:"research-journal", project, date, created:now.toISOString(), entry, evidence});
  const tasks = checks(input.next || ""), source = input.source?.trim();
  const text = ["---\n" + meta + "---", "# " + title, input.question && "## Question\n" + input.question,
    "## " + entry + "\n" + input.notes, source && "## Source\n" + sourceText(source, files),
    tasks && "## Next steps\n" + tasks].filter(Boolean).join("\n\n") + "\n";
  if (!(await api.createFile(path, text)).written) throw Error("An entry with this name exists. Choose a different title.");
  return path;
}

export interface NotebookInput { question: string; source: string; next: string; cover: NotebookCover }
export interface NotebookNote extends FileDoc { cover: NotebookCover; reading: Reading }

export async function readNotebook(book: Volume): Promise<NotebookNote | undefined> {
  if (!book.notePath) return;
  const file = await api.file(book.notePath);
  return {
    ...file, cover: coverFor(book.name, frontmatterOf(file.text)?.data), reading: readEntry(file.path, file.text),
  };
}

async function writeNotebook(name: string, input: NotebookInput, files: readonly string[]) {
  const { question, source, next, cover } = input;
  const tasks = checks(next);
  const meta = {
    type: question.trim() ? "question" : "research-notebook", project: name,
    [coverProperties.pattern]: cover.pattern, [coverProperties.color]: cover.color,
  };
  const text = ["---\n" + stringify(meta) + "---", "# " + name,
    question.trim() && "## Question\n" + question.trim(), source.trim() && "## Source\n" + sourceText(source.trim(), files),
    tasks && "## Next steps\n" + tasks].filter(Boolean).join("\n\n") + "\n";
  if (!(await api.createFile(notebookPath(name), text)).written) {
    throw Error("A notebook note already exists. Reopen this dialog to edit it.");
  }
}

export async function createNotebook(name: string, input: NotebookInput, files: readonly string[]) {
  if (!name || name !== slug(name) || /[\u0000-\u001f]/.test(name)) throw Error("Use a short notebook name without path or link punctuation.");
  await writeNotebook(name, input, files);
}

export async function updateNotebook(book: Volume, note: NotebookNote | undefined, input: NotebookInput) {
  if (!note) {
    if (book.notePath) throw Error("Could not read the notebook note.");
    return writeNotebook(book.name, input, []);
  }

  let text = note.text;
  if (input.cover.pattern !== note.cover.pattern) {
    ({ text } = await api.editFrontmatter(text, { op: "set", key: coverProperties.pattern, value: input.cover.pattern }));
  }
  if (input.cover.color !== note.cover.color) {
    ({ text } = await api.editFrontmatter(text, { op: "set", key: coverProperties.color, value: input.cover.color }));
  }
  if (input.question.trim() && !note.reading.hasQuestion) {
    const newline = note.text.includes("\r\n") ? "\r\n" : "\n";
    const separator = text.endsWith(newline + newline) ? "" : text.endsWith(newline) ? newline : newline + newline;
    text += separator + "## Question" + newline + input.question.trim() + newline;
  }
  if (text !== note.text) await api.putFile(note.path, text, note.mtime);
}

export interface DayTask { path: string; line: number; raw: string; label: string; done: boolean }
export interface Reading {
  path: string; title: string; time: string; question: string; hasQuestion: boolean; summary: string; source: string;
  evidence: string; tasks: DayTask[];
}

const plain = (s: string) => s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, to, label) => label || to)
  .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*(.+?)\*\*/g, "$1").trim();

// tickTask handles recurring tasks and their reminders. To reopen a task, use the
// editor's task writer with both a line check and a file revision check.
export async function toggleStep(task: DayTask) {
  if (!task.done) return api.tickTask(task.path, task.line, task.raw);
  const file = await api.file(task.path);
  const lines = file.text.split("\n"), i = task.line - 1;
  if (lines[i]?.replace(/\r$/, "") !== task.raw) throw Error("The task changed on disk. Check the updated entry.");
  const updated = await api.taskLine(task.raw, false, task.path);
  if (updated.lines.length !== 1) throw Error("Open this entry to change the task.");
  lines[i] = updated.lines[0] + (lines[i].endsWith("\r") ? "\r" : "");
  await api.putFile(task.path, lines.join("\n"), file.mtime);
}

// Keep links, source lines and task numbers tied to the exact file we read. Fenced
// examples aren't tasks. The core compares the displayed line before checking it.
export function readEntry(path: string, raw: string): Reading {
  const meta = frontmatterOf(raw);
  const evidence = meta?.data?.evidence;
  const r: Reading = { path, title:journalTitle(path), time:nameOf(path).slice(11,16).replace("-",":"),
    question:"", hasQuestion:false, summary:"", source:"", tasks:[], evidence: typeof evidence === "string" && evidence !== "Unreviewed" ? evidence : "" };
  const body = raw.slice(meta?.end ?? 0);
  const offset = (raw.slice(0,meta?.end ?? 0).match(/\n/g) || []).length;
  let section = "", fence = "", heading = false;
  const summary: string[] = [];
  for (const [i,line] of body.split(/\r?\n/).entries()) {
    if (fence) {
      if (line.trim().startsWith(fence) && !line.trim().slice(fence.length).replaceAll(fence[0],"")) fence = "";
      continue;
    }
    const start = /^ {0,3}(\x60{3,}|~{3,})/.exec(line);
    if (start) { fence=start[1]; continue; }
    if (!heading && /^#\s+/.test(line)) { r.title = plain(line.slice(1)); heading = true; continue; }
    const h = /^#{2,6}\s+(.+)/.exec(line);
    if (h) {
      section=h[1].trim().toLowerCase();
      if (section==="question") r.hasQuestion=true;
      continue;
    }
    if (!line.trim()) continue;
    const task = /^\s*[-+*]\s+\[([ xX])\]\s+(.+)/.exec(line);
    if (task) {
      r.tasks.push({path, line:offset+i+1, raw:line, label:plain(task[2]), done:task[1]!==" "});
    } else if (section==="question") r.question ||= plain(line);
    else if (section==="source") r.source ||= line.trim();
    else if (section!=="next steps" && summary.length<3) summary.push(line.trim());
  }
  r.summary = plain(summary.join(" ")).slice(0,360);
  return r;
}
