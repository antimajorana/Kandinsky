import { isAgentFile } from "./agent-files";
import { shownName } from "./paths";
import { vaultFiles } from "./vault";

// Names suggested after an empty search never participate in a replacement.
function oneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.length > b.length
    ? a.slice(i + 1) === b.slice(i)
    : a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export function similarNames(query: string): string[] {
  const name = query.toLowerCase();
  if (name.length < 4 || name.length > 100 || name.includes("/")) return [];
  const found: string[] = [];
  for (const path of vaultFiles()) {
    if (oneEdit(name, shownName(path).toLowerCase()) && !isAgentFile(path)) found.push(path);
    if (found.length === 4) break;
  }
  return found;
}
