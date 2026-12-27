#!/usr/bin/env node
// The plugins the phone app carries (docs/guides/ANDROID.md, "Plugins bundled in the app"): every plugin of
// the published tiers and selected Obsidian adapters made for the phone, its run-time files only, packed by build-apk.sh as the APK's
// `plugins/<id>/…` assets. The app brings a folder vault's older copies up to them (plugin_install::sync_bundled).
//   node scripts/dev/bundle-plugins.mjs list           → the ids it would pack, one per line
//   node scripts/dev/bundle-plugins.mjs copy <dir>     → <dir>/plugins/<id>/… (the folder is emptied first)
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { plugins, shippedFiles } from "./plugin-files.mjs";

const log = (m) => console.error(`[bundle-plugins] ${m}`);

/** Not needed on the phone besides the sources every copy leaves out: the native side's Java (compiled into the app
 *  by native-plugins.sh), desktop engines, tests and TypeScript configs. */
const PHONE_SKIP = /^(android|bin|tests?)\/|(^|\/)[^/]*\.test\.[cm]?[jt]s$|(^|\/)tsconfig\.json$|(^|\/)node_modules\//;
const DESKTOP_SKIP = /^(android|bin|tests?)\/|(^|\/)[^/]*\.test\.[cm]?[jt]s$|(^|\/)tsconfig\.json$|(^|\/)node_modules\//;

function hostTarget() {
  const arch = { x64: "x86_64", arm64: "aarch64" }[process.arch];
  const os = { linux: "linux", darwin: "macos", win32: "windows" }[process.platform];
  if (!arch || !os) throw new Error(`no plugin target for ${process.arch}-${process.platform}`);
  return `${arch}-${os}`;
}

/** The tables of a plugin.toml: { "": top-level lines, "android": …, "platforms": …, "platforms.android": … }, each
 *  its lines without comments. Enough for the three keys read here; the core reads the manifest for real. */
function tables(text) {
  const out = { "": [] };
  let at = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    const t = line.match(/^\[([^\]]+)\]$/);
    if (t) out[(at = t[1].trim())] ??= [];
    else if (line && !line.startsWith("#")) out[at].push(line);
  }
  return out;
}

/** Whether a plugin runs on the phone, as plugins.rs `platforms_of` decides: `[platforms] android` says so unless it
 *  is "no"; unsaid, `phone = true` — or an `[android]` table (a native plugin is made for the phone). */
export function forPhone(text) {
  const t = tables(text);
  const said =
    t.platforms?.map((l) => l.match(/^android\s*=\s*(?:"([a-z]+)"|\{.*support\s*=\s*"([a-z]+)")/)).find(Boolean) ??
    t[""].map((l) => l.match(/^platforms\.android(?:\.support)?\s*=\s*"([a-z]+)"/)).find(Boolean);
  const level = said ? (said[1] ?? said[2]) : t["platforms.android"]?.map((l) => l.match(/^support\s*=\s*"([a-z]+)"/)).find(Boolean)?.[1];
  if (level) return level !== "no";
  return t[""].some((l) => /^phone\s*=\s*true$/.test(l)) || "android" in t;
}

/** The plugins the app carries, each with the files it carries. */
export function bundled() {
  return plugins()
    .filter((p) => forPhone(readFileSync(join(p.dir, "plugin.toml"), "utf8")))
    .map((p) => ({ ...p, files: shippedFiles(p, PHONE_SKIP) }));
}

function copy(dest) {
  const out = join(dest, "plugins");
  rmSync(out, { recursive: true, force: true });
  let n = 0;
  for (const p of bundled()) {
    for (const f of p.files) {
      mkdirSync(dirname(join(out, p.id, f)), { recursive: true });
      copyFileSync(join(p.dir, f), join(out, p.id, f));
      n++;
    }
    log(`${p.id} (${p.tier}): ${p.files.length} files`);
  }
  log(`${n} files of the phone's plugins in ${out}`);
}

/** Stages desktop `bundled-plugins/<id>/` folders: every non-engine plugin plus every compiled-engine plugin that
 *  already has its host binary under `bin/<target>/`. */
function copyDesktop(dest) {
  const target = hostTarget();
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const p of plugins()) {
    const hasEngine = existsSync(join(p.dir, "engine", "Cargo.toml"));
    const binSrc = join(p.dir, "bin", target);
    const binFiles = existsSync(binSrc) ? readdirSync(binSrc) : [];
    if (hasEngine && binFiles.length === 0) continue;
    const files = shippedFiles(p, DESKTOP_SKIP);
    const pOut = join(dest, p.id);
    mkdirSync(pOut, { recursive: true });
    writeFileSync(join(pOut, ".tier"), `${p.tier}\n`);
    for (const f of files) {
      mkdirSync(dirname(join(pOut, f)), { recursive: true });
      copyFileSync(join(p.dir, f), join(pOut, f));
    }
    for (const bf of binFiles) {
      const dst = join(pOut, "bin", target, bf);
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(join(binSrc, bf), dst);
      if (!target.endsWith("-windows")) chmodSync(dst, 0o755);
    }
    count++;
    log(`${p.id} (${p.tier}): ${files.length} files${binFiles.length ? ` + bin/${target}/${binFiles.join(",")}` : ""}`);
  }
  log(`${count} desktop bundled plugins staged in ${dest}`);
}

function walkFiles(dir, prefix = "") {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkFiles(join(dir, e.name), rel));
    else if (e.isFile()) out.push(rel);
  }
  return out;
}

/** Writes a Tauri `--config` JSON merging `externalBin` and `bundle.resources` (relative to `crates/kandinsky-app`). */
function writeTauriConfig(bundledDir, appDir, outJson, externalBins) {
  const absBundled = resolve(bundledDir);
  const absApp = resolve(appDir);
  const baseConf = JSON.parse(readFileSync(join(absApp, "tauri.conf.json"), "utf8"));
  const resources = { ...(baseConf.bundle?.resources ?? {}) };
  let bundledCount = 0;
  for (const rel of walkFiles(absBundled)) {
    const srcFromApp = relative(absApp, join(absBundled, rel)).replaceAll("\\", "/");
    resources[srcFromApp] = `bundled-plugins/${rel}`;
    bundledCount++;
  }
  const cfg = { bundle: { externalBin: externalBins, resources } };
  mkdirSync(dirname(resolve(outJson)), { recursive: true });
  writeFileSync(resolve(outJson), JSON.stringify(cfg, null, 2) + "\n");
  log(`wrote Tauri bundle config (${bundledCount} bundled-plugin files + base resources) to ${outJson}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, a1, a2, a3, ...rest] = process.argv.slice(2);
  if (cmd === "list") for (const p of bundled()) console.log(p.id);
  else if (cmd === "copy" && a1) copy(a1);
  else if (cmd === "desktop" && a1) copyDesktop(a1);
  else if (cmd === "tauri-config" && a1 && a2 && a3) writeTauriConfig(a1, a2, a3, rest);
  else {
    console.error("usage: bundle-plugins.mjs list | copy <dir> | desktop <dir> | tauri-config <bundledDir> <appDir> <outJson> [externalBin…]");
    process.exit(2);
  }
}
