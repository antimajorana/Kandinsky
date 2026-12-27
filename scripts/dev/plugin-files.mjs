// What the repository's plugins are and which of their files a copy of them carries: one rule for the release
// archives (plugin-pack.mjs) and the plugins the phone app carries (bundle-plugins.mjs).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

// Only adapters with a corresponding entry in Kandinsky's Obsidian compatibility panel.
// Other experiments in plugins/obsidian are not published as adapters.
const adapters = new Set(["dataview", "external-files", "folder-notes", "footnotes", "paste-image-rename", "pseudocode", "quickadd", "tag-wrangler", "templater"]);

/** Every published plugin: stable, beta and the selected Obsidian adapters. */
export function plugins() {
  return ["stable", "beta", "obsidian"].flatMap((tier) =>
    readdirSync(join(root, "plugins", tier))
      .filter((id) => (tier !== "obsidian" || adapters.has(id)) && existsSync(join(root, "plugins", tier, id, "plugin.toml")))
      .map((id) => ({ id, tier, dir: join(root, "plugins", tier, id) })),
  );
}

/** Build inputs, never needed where the plugin runs: its engine's crate, its pane's and helper's TypeScript. */
const SOURCES = /^(engine|ui|helper)\//;

/** The files plugin `p` ships: tracked by git, without its sources and without what `also` matches. */
export function shippedFiles(p, also = null) {
  const rel = relative(root, p.dir).replaceAll("\\", "/");
  return execFileSync("git", ["-C", root, "ls-files", "-z", "--", rel], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .map((f) => relative(rel, f).replaceAll("\\", "/"))
    .filter((f) => !SOURCES.test(f) && !(also && also.test(f)));
}
