// Recurring journal prompts are templates, not calendar events or tasks.
import { api, ApiError } from "./api";
import { dateAtNoon } from "./daybook";
import { localDay } from "./local-day";

export const PROMPTS_FILE = "research/daybook-prompts.json";
export type Frequency = "daily" | "weekdays" | "weekly" | "monthly";
export type Prompt = { id: string; notebook: string; title: string; text: string; frequency: Frequency; start: string };
export type PromptFile = { prompts: Prompt[]; mtime: number | null };
const frequencies: Frequency[] = ["daily", "weekdays", "weekly", "monthly"];
export function validDate(s: string): boolean {
  return /^\d{4}-\d\d-\d\d$/.test(s) && localDay(dateAtNoon(s)) === s;
}
export function matchesPrompt(p: Prompt, date: string): boolean {
  if (!validDate(date) || !validDate(p.start) || date < p.start) return false;
  const d = dateAtNoon(date), start = dateAtNoon(p.start);
  switch (p.frequency) {
    case "daily": return true;
    case "weekdays": return d.getDay() !== 0 && d.getDay() !== 6;
    case "weekly": return d.getDay() === start.getDay();
    case "monthly": return d.getDate() === start.getDate();
  }
}
function valid(p: unknown): p is Prompt {
  if (!p || typeof p !== "object") return false;
  const x = p as Record<string, unknown>;
  return [x.id, x.notebook, x.title, x.text, x.start].every((v) => typeof v === "string" && !!v.trim()) &&
    frequencies.includes(x.frequency as Frequency) && validDate(x.start as string);
}
export async function readPrompts(): Promise<PromptFile> {
  try {
    const file = await api.file(PROMPTS_FILE);
    const data: unknown = JSON.parse(file.text);
    if (!Array.isArray(data) || !data.every(valid) || new Set(data.map((p: Prompt) => p.id)).size !== data.length)
      throw Error("The recurring prompts file has an invalid format. Open it to fix it before editing.");
    return { prompts: data, mtime: file.mtime };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { prompts: [], mtime: null };
    throw e;
  }
}
export async function writePrompts(file: PromptFile, prompts: Prompt[]): Promise<PromptFile> {
  const text = JSON.stringify(prompts, null, 2) + "\n";
  if (file.mtime === null) {
    const result = await api.createFile(PROMPTS_FILE, text);
    if (!result.written) throw Error("Recurring prompts changed on disk. Reload before editing.");
  } else {
    await api.putFile(PROMPTS_FILE, text, file.mtime);
  }
  return readPrompts();
}
