import type { PageHistoryDetail } from "./gen/PageHistoryDetail";

// Match the core's line tokens, including lone CR and a missing final newline.
// The display patch can drop this information, so never use it for recovery.
export function historyLines(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|[\r\n])|[^\r\n]+$/g) ?? [];
}

/** Preview only. The core independently checks every range and reads both versions again. */
export function previewSelection(saved: string[], current: string[], parts: PageHistoryDetail["parts"]): string {
  const result: string[] = [];
  let pos = 0;
  for (const [a,b,c,d] of parts) {
    result.push(current.slice(pos,c).join(""), saved.slice(a,b).join(""));
    pos = d;
  }
  result.push(current.slice(pos).join(""));
  return result.join("");
}

export function describeLines(lines: string[], start: number, end: number): string {
  if (start === end) return "No lines";
  const where = end === start + 1 ? `Line ${end}` : `Lines ${start + 1}–${end}`;
  const suffix = lines[end - 1];
  if (suffix.endsWith("\r\n")) return where + " · CRLF";
  if (suffix.endsWith("\r")) return where + " · CR";
  if (suffix.endsWith("\n")) return where + " · LF";
  return where + " · No final newline";
}
