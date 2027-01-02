import { plainProse } from "./prose";
import { frontmatterSpan } from "../property-model";

/** The same document statistics in the desktop footer and on smaller screens. */
export function noteStatistics(text: string) {
  const fm = frontmatterSpan(text);
  const words = markdownWordCount(fm ? text.slice(fm.end) : text);
  return { words, minutes: Math.max(1, Math.ceil(words / 220)), yaml: fm?.yaml };
}

export function statisticsLabel({ words, minutes }: { words: number; minutes: number }, showTime = true): string {
  const count = `${words} ${words === 1 ? "word" : "words"}`;
  return words && showTime ? `${count} · ${minutes} min read` : count;
}

/** Count the reader-facing words. Keep link labels and wiki aliases, but skip
 * list numbers, task boxes, destinations and references. No token array per edit. */
export function markdownWordCount(body: string): number {
  const labels = body
    .replace(/^[ \t]*(?:>[ \t]*)*(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX-]\][ \t]+)?/gm, "")
    .replace(/^ {0,3}\[[^\]\n]+\]:[^\n]*$/gm, "")
    .replace(/!?\[\[([^\]\n]+)\]\]/g, (link, target: string) => {
      if (link.startsWith("!")) return " ";
      const bar = target.indexOf("|");
      if (bar >= 0) return target.slice(bar + 1);
      return target.slice(target.lastIndexOf("/") + 1).replace(/\.md$/i, "");
    })
    .replace(/\]\[[^\]\n]*\]/g, "]");
  const prose = plainProse(labels);
  const word = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’-][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;
  let count = 0;
  while (word.test(prose)) count++;
  return count;
}
