// Notes found by their title or an alias (a paper by the words of its title), from the core's [[ list
// (link_targets.rs): what a search by file name misses. Ctrl+P and the Search pane both list them.
import { api } from "./api";
import { isAgentFile } from "./agent-files";
import { recentFiles } from "./recent";
import { similarNames, type Titled } from "./search-suggestions";
import { settings } from "./settings.svelte";
import { vaultReady, vaultFiles } from "./vault";

export type { Titled };

/** Notes whose title or alias matches the query, asked alongside filenames. */
export async function titledNotes(query: string, signal?: AbortSignal): Promise<Titled[]> {
  if (query.trim().length < 3 || /^[\p{L}\p{N}_-]+:/u.test(query.trim())) return [];
  const hits = await api.linkTargets(query, undefined, signal).catch(() => []);
  // a title as written in Zotero may carry <i>…</i>: shown as text
  return hits.flatMap((x) => (x.alias ? [{ path: x.path, title: x.alias.replace(/<[^>]+>/g, "") }] : []));
}

/** Only suggest names after normal filename and title searches came up empty. */
export async function suggestionsFor(query: string, still: () => boolean): Promise<string[]> {
  if (query.length < 4 || query.length > 100 || /[\\/:]/.test(query)) return [];
  await vaultReady();
  if (!still() || !settings.config) return [];
  return similarNames(query, vaultFiles(), isAgentFile, recentFiles(), still);
}
