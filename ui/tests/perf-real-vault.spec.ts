import { expect, test } from "@playwright/test";
import { distribution, timeEditor } from "./editor-timing";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// KANDINSKY_PERF=1 npm --prefix ui test -- tests/perf-real-vault.spec.ts
// Isolate the core, its user settings, and every cache. Timings depend on the build and filesystem.
test.skip(!process.env.KANDINSKY_PERF, "a measurement: KANDINSKY_PERF=1 runs it");
const binary = process.env.KANDINSKY_SERVER_CMD ?? fileURLToPath(new URL(process.platform === "win32" ? "../../target/debug/kandinsky.exe" : "../../target/debug/kandinsky", import.meta.url));
const target = "notes/section-99/record-9999.md";
const focus = "Review the shoreline measurements.";

function populate(vault: string) {
  // Calendar reminders issue a full-text date search at startup. Keep
  // indexing cold until the measured search, even on fast machines.
  mkdirSync(join(vault, ".kandinsky"), { recursive: true });
  writeFileSync(join(vault, ".kandinsky/config.toml"), "[notifications]\ncalendar_reminders = false\n");
  // A settled vault. Freshly generated mtimes would deliberately invalidate the walk on rapid edits.
  const modified = new Date(Date.now() - 60_000);
  for (let folder = 0; folder < 100; folder++) {
    const dir = join(vault, "notes", `section-${folder}`);
    mkdirSync(dir, { recursive: true });
    for (let n = folder * 100; n < folder * 100 + 100; n++) {
      if (n === 0) {
        const path = join(vault, "FOCUS.md");
        writeFileSync(path, `# Focus\n\n${focus}\n`);
        utimesSync(path, modified, modified);
        continue;
      }
      const file = join(dir, `record-${n}.md`);
      const next = n === 9999 ? "FOCUS" : `record-${n + 1}`;
      writeFileSync(file, `---\ntags: [fieldwork, group-${folder}]\n---\n# Record ${n}\n\nSee [[${next}]].\n\n` +
        "Walked the shoreline and recorded the temperature just before sunset.\n" +
        (n === 9999 ? "Only this note contains starlightchroma and harborwindow.\n" : ""));
      utimesSync(file, modified, modified);
    }
  }
}

async function unusedPort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  await new Promise<void>(resolve => probe.close(() => resolve()));
  if (!address || typeof address === "string") throw Error("No local TCP port");
  return address.port;
}

test("10k Markdown files on disk, cold Home, content search and reopening", async ({ page, browserName }, testInfo) => {
  test.setTimeout(240_000);
  const port = await unusedPort();
  const origin = `http://127.0.0.1:${port}`;
  const base = mkdtempSync(join(tmpdir(), "kandinsky-perf-"));
  const home = join(base, "home"), vault = join(home, "Notes");
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, USERPROFILE: home, LANG: "C.UTF-8",
    XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CACHE_HOME: join(home, ".cache"), XDG_STATE_HOME: join(home, ".local/state"),
    KANDINSKY_VAULTS: join(base, "vaults.toml"), KANDINSKY_SECRETS_DIR: join(base, "secrets"),
    KANDINSKY_SERVER_CONFIG: join(base, "server.toml"), KANDINSKY_SERVER_STATE: join(base, "server.json"),
    KANDINSKY_AGENTS_FILE: join(base, "agents.json"), KANDINSKY_NO_NOTIFY: "1",
    KANDINSKY_NO_BROWSER: "1", KANDINSKY_VAULT_TRASH: "1",
  };
  const now = () => performance.now();
  const frame = () => page.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const timings: Record<string, number> = {};
  const record = (key: string, start: number) => { timings[key] = Math.round(now() - start); };
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  let core: ChildProcess | undefined;
  const stop = async () => {
    if (!core?.pid || core.exitCode !== null || core.signalCode !== null) return;
    const exited = once(core, "exit");
    core.kill();
    await exited;
  };
  const start = async (label: string) => {
    const launch = now();
    core = spawn(binary, ["serve", vault, "--port", String(port)], { env, stdio: "ignore" });
    await once(core, "spawn");
    await expect.poll(async () => {
      const response = await fetch(`${origin}/api/workspace`, { headers: { "x-kandinsky": "1" } }).catch(() => undefined);
      await response?.arrayBuffer();
      return response?.ok;
    }, { timeout: 60_000, intervals: [25, 50, 100, 250] }).toBe(true);
    const navigation = now();
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Home", exact: true }).waitFor({ timeout: 60_000 });
    await page.getByRole("heading", { name: "Recent work" }).waitFor({ timeout: 60_000 });
    await frame();
    record(`${label}HomeMs`, navigation);
    record(`${label}LaunchToHomeMs`, launch);
    await page.locator(".card.focus").getByText(focus, { exact: true }).waitFor({ timeout: 60_000 });
    await frame();
    record(`${label}FocusMs`, navigation);
    await page.locator('.card.task-card[aria-busy="false"]').first().waitFor({ timeout: 60_000 });
    await frame();
    record(`${label}HomeDataMs`, navigation);
  };
  try {
    populate(vault);
    await start("cold");
    await page.keyboard.press("Control+Shift+F");
    const pane = page.locator(".search-pane");
    const input = pane.getByLabel("Search", { exact: true });
    await input.waitFor();
    const hit = pane.locator(`.line-hit[data-path="${target}"]`);
    const search = async (query: string, label: string) => {
      // Separate input-to-visible-result latency from the driver's locator polling.
      // Keep the full driver measurement as well, for comparison with older runs.
      const read = await input.evaluateHandle((field, { query, target }) => ({
        frame: new Promise<number>(resolve => {
          field.addEventListener("input", () => {
            const start = performance.now();
            const check = () => {
              const found = Array.from(document.querySelectorAll(".search-pane .line-hit mark"))
                .some(el => el.textContent === query && el.closest(".line-hit")?.getAttribute("data-path") === target && el.getClientRects().length);
              if (found) resolve(Math.round(performance.now() - start));
              else if (performance.now() - start < 60_000) requestAnimationFrame(check);
              else resolve(-1);
            };
            requestAnimationFrame(check);
          }, { once: true });
        }),
      }), { query, target });
      const before = now();
      await input.fill(query);
      await hit.locator("mark").filter({ hasText: query }).waitFor({ timeout: 60_000 });
      await frame();
      record(label, before);
      timings[label.replace("Ms", "ToFrameMs")] = await read.evaluate(o => o.frame);
      await read.dispose();
      expect(timings[label.replace("Ms", "ToFrameMs")]).toBeGreaterThanOrEqual(0);
      await expect(pane.locator(".line-hit")).toHaveCount(1);
    };
    const index = join(vault, ".kandinsky/cache/search.idx");
    expect(existsSync(index)).toBe(false);
    const first = now();
    await search("starlightchroma", "coldSearchMs");
    await expect.poll(() => existsSync(index), { timeout: 90_000, intervals: [100] }).toBe(true);
    record("firstSearchToIndexMs", first);
    await search("harborwindow", "indexedSearchMs");
    const editor = page.locator(`.live-cm[data-note="${target}"] .cm-content`);
    await page.evaluate(() => performance.setResourceTimingBufferSize(4096));
    const timeClick = await timeEditor(page, target, "click");
    const open = now();
    await hit.click();
    await editor.waitFor();
    await frame();
    record("openNoteMs", open);
    const click = await timeClick();
    timings.clickToEditorFrameMs = click.frame;
    if (click.file !== undefined) timings.clickToFileMs = click.file;
    await page.keyboard.press("Control+w");
    await editor.waitFor({ state: "hidden" });
    const reopen = now();
    await page.keyboard.press("Control+Shift+t");
    await editor.waitFor();
    await frame();
    record("reopenNoteMs", reopen);
    await expect(editor).toContainText("harborwindow");
    const opens = [], files = [];
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Control+w");
      await editor.waitFor({ state: "hidden" });
      const read = await timeEditor(page, target, "click");
      await hit.click();
      const result = await read();
      opens.push(result.frame);
      if (result.file !== undefined) files.push(result.file);
      await expect(editor).toContainText("harborwindow");
    }
    console.log("[perf] 10k repeated opens (ms)", JSON.stringify({
      clickToFrame: distribution(opens), clickToFile: files.length ? distribution(files) : null,
    }));
    // Alternate targets so every sample requires a fresh highlight.
    await page.keyboard.press("Control+Shift+F");
    await input.waitFor();
    const indexed = [], frames = [];
    for (let i = 0; i < 10; i++) {
      await search(i % 2 ? "harborwindow" : "starlightchroma", "repeatSearchMs");
      indexed.push(timings.repeatSearchMs);
      frames.push(timings.repeatSearchToFrameMs);
    }
    console.log("[perf] 10k repeated indexed search (ms)", JSON.stringify({
      driver: distribution(indexed), inputToFrame: distribution(frames),
    }));
    await hit.click();
    await editor.waitFor();
    // Sample main-thread activity separately from the CLI and the OS.
    if (browserName === "chromium") {
      const session = await page.context().newCDPSession(page);
      try {
        await session.send("Performance.enable");
        const tasks = async () => (await session.send("Performance.getMetrics")).metrics
          .find(m => m.name === "TaskDuration")!.value;
        await page.waitForTimeout(1000);
        const started = now(), baseline = await tasks();
        await page.waitForTimeout(4000);
        timings.idleRendererBusyPercent = Number(((await tasks() - baseline) * 100000 / (now() - started)).toFixed(2));
      } finally { await session.detach(); }
    }
    await editor.focus();
    await page.keyboard.press("Control+End");
    const sample = await editor.evaluateHandle(el => {
      const ms: number[] = [];
      el.addEventListener("keydown", event => {
        if ((event as KeyboardEvent).key.length !== 1) return;
        const t = performance.now();
        requestAnimationFrame(() => ms.push(performance.now() - t));
      }, {capture:true});
      return ms;
    });
    const sentence = "observations saved here";
    await page.keyboard.type(sentence, {delay: 35});
    await expect(editor).toContainText(sentence);
    await frame();
    const delays = (await sample.jsonValue()).sort((a,b) => a - b);
    expect(delays.length).toBeGreaterThanOrEqual(20);
    timings.keyToFrameMedianMs = Number(delays[Math.floor(delays.length / 2)].toFixed(1));
    timings.keyToFrameP95Ms = Number(delays[Math.floor(delays.length * 0.95)].toFixed(1));
    await expect.poll(() => readFileSync(join(vault, target), "utf8"), {timeout: 10000}).toContain(sentence);
    await page.getByTestId("nav-home").click();
    await page.getByRole("heading", { name: "Recent work" }).waitFor();
    await page.goto("about:blank");
    await stop();
    await start("reopen");
    expect(errors).toEqual([]);
    console.log(`[perf] 10k on disk (calendar scans off) ${JSON.stringify(timings)}`);
    const targets = {coldLaunchToHomeMs:2000, openNoteMs:100, indexedSearchMs:150, keyToFrameMedianMs:16, idleRendererBusyPercent:1};
    console.log("[perf] 10k above target", Object.entries(targets).filter(([k, limit]) => timings[k] > limit).map(([k]) => k).join(", ") || "none");
    await testInfo.attach("real-vault-timings", { body: JSON.stringify(timings, null, 2), contentType: "application/json" });
  } finally {
    await stop();
    rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
