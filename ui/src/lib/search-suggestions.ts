// File search and quick open share a ranking. Keep filename order from the core
// within a tier, including its word boundaries and matches in parent folders.
import { basename, isNote, shownName, shownPath } from "./paths";

export type Titled = { path: string; title: string };

function fold(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").replace(/[\s._-]+/g, " ").trim();
}

export function rankNames(query: string, files: readonly string[], aliases: readonly Titled[], recent: readonly string[]) {
  const titles = new Map<string, string>();
  // A property or a tag has its own ordering. A note with the same title as
  // a filter is not a match for the filter.
  if (/^[\p{L}\p{N}_-]+:/u.test(query)) return { files: [...files], titles };
  const lower = query.toLowerCase();
  const want = fold(query);
  // The core already ranks the partial filename hits. Keep their order, even
  // when a result represents a companion whose name differs from the query.
  const hits = new Map<string, number>();
  for (const path of files) {
    if (lower.includes("/") && (path.toLowerCase() === lower || shownPath(path).toLowerCase() === lower)) {
      hits.set(path, 0);
      continue;
    }
    const name = shownName(path);
    const exact = name.toLowerCase() === lower || basename(path).toLowerCase() === lower;
    hits.set(path, exact ? 0 : want && fold(name) === want ? 1 : 4);
  }
  const named = new Set(hits.keys());
  for (const {path, title} of aliases) {
    if (!title) continue;
    const normalized = fold(title);
    const score = want && normalized === want ? 2 : want && normalized.startsWith(want) ? 3 : 5;
    if (score < (hits.get(path) ?? Infinity)) {
      hits.set(path, score);
      titles.set(path, title);
    }
  }
  const visits = new Map(recent.map((p, i) => [p, i]));
  const ordered = [...hits.keys()].sort((a, b) => {
    const rank = hits.get(a)! - hits.get(b)!;
    return rank || (hits.get(a)! < 3 ? (visits.get(a) ?? recent.length) - (visits.get(b) ?? recent.length) : 0);
  });
  let extra = 0;
  return { files: ordered.filter(p => named.has(p) || extra++ < 8), titles };
}

// A small edit budget bounds this walk. Equal prefixes cost no allocations,
// and one adjacent transposition counts as one mistake.
function distance(a: string, b: string, budget: number, i = 0, j = 0): number {
  if (Math.abs((a.length - i) - (b.length - j)) > budget) return Infinity;
  while (i < a.length && a[i] === b[j]) { i++; j++; }
  if (i === a.length || j === b.length) return a.length - i + b.length - j;
  if (!budget) return Infinity;
  const swap = a[i] === b[j + 1] && a[i + 1] === b[j];
  return 1 + Math.min(
    distance(a, b, budget - 1, i + 1, j + 1),
    distance(a, b, budget - 1, i + 1, j),
    distance(a, b, budget - 1, i, j + 1),
    swap ? distance(a, b, budget - 1, i + 2, j + 2) : Infinity,
  );
}

// These are navigation suggestions only. Never pass them to text replacement.
// Work from the live index, keep just the best few and yield on large vaults.
export async function similarNames(
  query: string, paths: ReadonlySet<string>, excluded: (path: string) => boolean,
  recent: readonly string[], still: () => boolean,
): Promise<string[]> {
  if (query.length > 100 || /[\\/:]/.test(query)) return [];
  const name = fold(shownName(query));
  const letters = name.replace(/\s/g, "").length;
  if (letters < 4 || !/\p{L}/u.test(name)) return [];
  const budget = letters >= 8 ? 2 : 1;
  const words = name.split(" ").length;
  const found: { path: string; score: number }[] = [];
  let batch = performance.now(), scanned = 0;
  for (const path of paths) {
    if (!still()) return [];
    if (++scanned % 256 === 0 && performance.now() - batch > 6) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      if (!still()) return [];
      batch = performance.now();
    }
    const label = fold(shownName(path));
    let cost = distance(name, label, budget) * 4;
    if (cost && label.includes(" ")) {
      const parts = label.split(" ");
      for (let i = 0; parts.length > words && i + words <= parts.length; i++) {
        const part = words === 1 ? parts[i] : parts.slice(i, i + words).join(" ");
        cost = Math.min(cost, distance(name, part, budget) * 4 + 2);
      }
    }
    if (!Number.isFinite(cost) || excluded(path)) continue;
    const recency = recent.indexOf(path);
    const score = cost + (isNote(path) ? 0 : 1) + (recency < 0 ? 1 : recency / recent.length);
    found.push({path, score});
    found.sort((a, b) => a.score - b.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
    if (found.length > 4) found.pop();
  }
  return still() ? found.map(x => x.path) : [];
}
