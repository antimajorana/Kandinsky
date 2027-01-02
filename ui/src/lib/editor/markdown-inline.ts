// One spelling for typed, formatted and pasted Markdown.
// Keep punctuation in URLs inside the Markdown destination, including
// unmatched closing parentheses copied from a browser address bar.
export function destination(url: string): string {
  return url.replace(/[\s()<>\\]/g, c => c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c));
}

export function linkWithLabel(label: string, url: string): string {
  return "[" + label.replace(/(?<!\\)([\[\]])/g, "\\$1") + "](" + destination(url) + ")";
}

export function backticks(raw: string, min: number): string {
  let length = min;
  for (const run of raw.matchAll(/`+/g)) length = Math.max(length, run[0].length + 1);
  return "`".repeat(length);
}
