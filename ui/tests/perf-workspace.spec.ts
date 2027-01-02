import { expect, test, type Page } from "@playwright/test";
import { distribution, timeEditor } from "./editor-timing";
import { appendFileSync } from "node:fs";

// A client-side stress measurement: API routes synthesize 50,000 names and note bodies in memory.
// This measures the UI and fixture response handling, not filesystem scans or the core search engine.
// KANDINSKY_PERF=1 opts in. No synthetic files are written to the vault.
test.skip(!process.env.KANDINSKY_PERF, "a measurement: KANDINSKY_PERF=1 runs it");

const DIR = "perf-synthetic-50k";
const COUNT = 50_000;
const path = (i: number) => `${DIR}/record-${String(i).padStart(5, "0")}.md`;
const entry = (name: string, full: string, kind: "dir" | "file") => ({ name, path: full, kind, ignored: false, size: 40, modified: 1_700_000_000 });

async function syntheticVault(page: Page) {
  const paths = Array.from({ length: COUNT }, (_, i) => path(i));
  const listing = paths.map((p) => entry(p.slice(DIR.length + 1), p, "file"));
  // Keep the high-frequency note fixture in the browser. Routing every
  // background request through Playwright made the driver itself grow over
  // thousands of visits and masked the real time spent switching notes.
  await page.addInitScript(dir => {
    const fetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const request = input instanceof Request ? input : undefined;
      const url = new URL(request?.url ?? String(input), document.baseURI);
      if (url.origin === location.origin && (init?.method ?? request?.method ?? "GET") === "GET") {
        const path = url.searchParams.get("path") ?? "";
        if (path.startsWith(dir + "/")) {
          if (url.pathname === "/api/file") return Response.json({path, text: "# Synthetic " + path + "\n\nBenchmark note.\n", mtime: 1_700_000_000_000});
          if (url.pathname === "/api/raw") {
            const text = "# Synthetic " + path + "\n\nBenchmark note.\n";
            return new Response(text, {status:206, headers:{"Content-Range":"bytes 0-" + (text.length-1) + "/" + text.length}});
          }
          if (url.pathname === "/api/exists") return Response.json(true);
        }
        if (url.pathname === "/api/exists" && path === ".kandinsky/cache/layout.json") return Response.json(false);
      }
      return fetch(input, init);
    };
  }, DIR);
  await page.route(/\/api\/(tree|files|search)(?:\?|$)/, async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== "GET") return route.continue();
    if (url.pathname === "/api/tree") {
      const folder = url.searchParams.get("path") || "";
      if (folder === DIR) return route.fulfill({ json: listing });
      if (!folder) {
        const response = await route.fetch();
        const original = await response.json() as unknown[];
        return route.fulfill({ response, json: [...original, entry(DIR, DIR, "dir")] });
      }
    }
    if (url.pathname === "/api/files" && !url.searchParams.has("under")) {
      const response = await route.fetch();
      const original = await response.json() as string[];
      return route.fulfill({ response, json: [...original, ...paths] });
    }
    if (url.pathname === "/api/search") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      return route.fulfill({ json: { files: q ? paths.filter((p) => p.toLowerCase().includes(q)).slice(0, 100) : [], lines: [], counts: {} } });
    }
    return route.continue();
  });
}

const frame = (page: Page) => page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));

test("50k synthetic entries: startup, navigation, search and tree scrolling", async ({ page, context, browserName }, info) => {
  test.setTimeout(180_000);
  await syntheticVault(page);
  // Match perf-start's throttling in Chromium; other engines run at their normal CPU speed.
  const cdp = browserName === "chromium" ? await context.newCDPSession(page) : null;
  if (cdp) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const indexReady = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/api/files" && !url.searchParams.has("under") && response.ok();
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").first().waitFor();
  await indexReady;
  const startup = await frame(page);
  const startupHeap = cdp ? Math.round((await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576) : null;
  const tree = page.getByRole("tree", { name: "Vault files" });
  const folder = tree.locator(`[data-path="${DIR}"]`);
  await expect(folder).toBeVisible();
  await folder.focus();
  await page.keyboard.press("ArrowRight");
  const first = tree.locator(`[data-path="${path(0)}"]`);
  await expect(first).toBeVisible({ timeout: 60_000 });
  await folder.press("ArrowRight");
  await expect(first).toBeFocused();
  const keyboard = await timeEditor(page, path(0), "keydown");
  const beforeOpen = await page.evaluate(() => performance.now());
  await page.keyboard.press("Enter");
  await expect(page.locator(`.live-cm[data-note="${path(0)}"] .cm-content`)).toBeVisible({ timeout: 60_000 });
  const open = (await frame(page)) - beforeOpen;
  // The next tree item is selected and opened by keyboard, rather than only testing pointer activation.
  await first.focus();
  await page.keyboard.press("ArrowDown");
  const second = tree.locator(`[data-path="${path(1)}"]`);
  await expect(second).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(`.live-cm[data-note="${path(1)}"] .cm-content`)).toBeVisible();
  const beforeSwitch = await page.evaluate(() => performance.now());
  await page.evaluate((p) => (window as unknown as { __kandinsky: { open(path: string): void } }).__kandinsky.open(p), path(0));
  await expect(page.locator(`.live-cm[data-note="${path(0)}"] .cm-content`)).toBeVisible();
  const switching = (await frame(page)) - beforeSwitch;
  const switches = [];
  for (let i = 0; i < 10; i++) {
    const measure = await timeEditor(page, path(1 - i % 2), "open");
    switches.push((await measure()).frame);
  }
  console.log("[perf] 50k renderer (ms)", JSON.stringify({
    keyboardOpen: await keyboard(), switchToFrame: distribution(switches),
  }));

  await first.focus();
  const scroll = await page.locator(".tree-scroll").evaluate(async (el) => {
    const gaps: number[] = [];
    const previous = new WeakMap<Element, string>();
    let reused = 0, maxRows = 0, last = performance.now();
    const focused = document.activeElement as HTMLElement;
    const selected = focused.dataset.path;
    const start = last;
    for (let i = 1; i <= 120; i++) {
      el.scrollTop = (el.scrollHeight - el.clientHeight) * i / 120;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const now = performance.now();
      gaps.push(now - last); last = now;
      const rows = el.querySelectorAll<HTMLElement>(".tree-rows .row");
      maxRows = Math.max(maxRows, rows.length);
      if (focused === document.activeElement && focused.dataset.path !== selected) throw Error("focus moved to a different file during scroll");
      for (const row of rows) {
        const path = row.dataset.path;
        if (!path) continue;
        if (previous.has(row) && previous.get(row) !== path) reused++;
        if (row.title !== path || row.dataset.key !== path) throw Error("stale file identity after scroll");
        previous.set(row, path);
      }
    }
    return { elapsed: last - start, reused, maxRows, longFrames: gaps.filter((x) => x > 50).length, worst: Math.max(...gaps), scrollHeight: el.scrollHeight };
  });
  expect(scroll.scrollHeight).toBeGreaterThan(500_000); // the whole synthetic folder participates
  expect(scroll.maxRows).toBeGreaterThan(0);
  expect(scroll.maxRows).toBeLessThan(150); // a viewport and its overscan, even with 50,000 files
  expect(scroll.reused).toBeGreaterThan(120); // large jumps recycle buttons instead of remounting every row

  const searchStart = await page.evaluate(() => performance.now());
  await page.keyboard.press("Control+Shift+F");
  const search = page.locator(".search-pane");
  // Loading the search bundle under 4x throttling is separate from typing
  // a query. Measure both, with the same deadline as opening the editor.
  await expect(search).toBeVisible({ timeout: 60_000 });
  const beforeSearch = await page.evaluate(() => performance.now());
  await search.getByLabel("Search", { exact: true }).fill("record-00001");
  await expect(search.locator(".file-hit").filter({ hasText: "record-00001" }).first()).toBeVisible({ timeout: 60_000 });
  const searchTime = (await frame(page)) - beforeSearch;
  await search.getByLabel("Search", {exact:true}).fill("recrod-49999");
  await expect(search.locator(".suggestion.sel")).toHaveAttribute("data-path", path(49_999), {timeout: 60_000});
  console.log(`[perf] ${browserName} synthetic 50k (API fixture; ${cdp ? "CPU 4×" : "unthrottled"}; single run): ` +
    `Home ${startup.toFixed(0)} ms (JS heap ${startupHeap ?? "unavailable"} MiB); keyboard open ${open.toFixed(0)} ms; switch ${switching.toFixed(0)} ms; ` +
    `open search ${(beforeSearch - searchStart).toFixed(0)} ms; search UI ${searchTime.toFixed(0)} ms; 120 scroll frames ${scroll.elapsed.toFixed(0)} ms, ` +
    `${scroll.longFrames} gaps >50 ms (worst ${scroll.worst.toFixed(0)} ms), max ${scroll.maxRows} tree rows, ${scroll.reused} reused`);
  await cdp?.detach();
  const ms = (value: number) => Number(value.toFixed(1));
  await info.attach("workspace-timings", { body: JSON.stringify({
    switchMs: distribution(switches).median, fps: ms(120000 / scroll.elapsed),
  }), contentType: "application/json" });
  console.log("[perf] synthetic 50k vs targets", JSON.stringify({
    openMs: {measured:ms(open), target:100},
    switchMs: {measured:ms(switching), target:50},
    scrollingFps: {measured:ms(120000 / scroll.elapsed), target:60},
  }));
});

// Opt in locally with both KANDINSKY_PERF and KANDINSKY_SOAK_MINUTES.
// Cycle through distinct notes and close them again to catch retained editors or broken tab focus.
test("long session in a 50k-note workspace", async ({page,context,browserName}, info) => {
  const minutes = Number(process.env.KANDINSKY_SOAK_MINUTES);
  test.skip(!Number.isFinite(minutes) || minutes <= 0, "opt-in endurance measurement");
  test.setTimeout((minutes + 3) * 60_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await syntheticVault(page);
  await page.goto("/");
  await page.getByText("Finish the GW notes.").first().waitFor();
  const cdp = browserName === "chromium" ? await context.newCDPSession(page) : null;
  const tree = page.getByRole("tree", {name: "Vault files"});
  await tree.locator(`[data-path="${DIR}"]`).press("ArrowRight");
  await expect(tree.locator(`[data-path="${path(0)}"]`)).toBeVisible({timeout:60_000});
  const started = Date.now(), stop = started + minutes * 60_000;
  const report = info.outputPath("endurance.jsonl");
  let rounds = 0, lastSample = 0, samples = 0;
  const interval = Math.min(60_000, Math.max(1000, minutes * 6000));
  const initial: number[] = [], recent: number[] = [];
  const initialNodes: number[] = [], recentNodes: number[] = [];
  const latency: number[] = [];
  try {
    do {
      // Batch repeated actions in the browser so a multi-hour run does not
      // accumulate dozens of Playwright assertion steps per opened note.
      // Exercise both hot files near the top and new paths across the index.
      const batch = Array.from({length: 10}, (_, i) => {
        const n = rounds + i;
        return { name: path(n % 2 ? (n * 7919) % COUNT : n % 5), click: n % 2 === 0 };
      });
      const times = await page.evaluate(async ({batch, remaining}) => {
        const api = (window as unknown as {__kandinsky: {
          open(path: string): void; close(id: string): void; panes(): {id: string; active: boolean}[];
        }}).__kandinsky;
        const until = async (ok: () => boolean, why: string) => {
          const end = performance.now() + 15_000;
          while (!ok()) {
            if (performance.now() > end) throw new Error(why);
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          }
        };
        const deadline = performance.now() + remaining;
        const times: number[] = [];
        for (const {name, click} of batch) {
          const begin = performance.now();
          const before = new Set(api.panes().map(p => p.id));
          if (click) {
            const row = () => document.querySelector<HTMLElement>(`.tree-scroll [data-path="${name}"]`);
            document.querySelector(".tree-scroll")!.scrollTop = 0;
            await until(() => !!row(), "Missing tree row " + name);
            row()!.click();
          } else api.open(name);
          const editor = () => document.querySelector<HTMLElement>(`.live-cm[data-note="${name}"] .cm-content`);
          await until(() => !!editor()?.offsetHeight, "Editor never appeared for " + name);
          editor()!.focus();
          const panel = api.panes().find(p => p.active && !before.has(p.id));
          if (!panel) throw new Error("Missing active editor tab for " + name);
          api.close(panel.id);
          await until(() => !editor() && api.panes().length === before.size, "Editor not released for " + name);
          times.push(Math.round(performance.now() - begin));
          if (performance.now() >= deadline) break;
        }
        return times;
      }, {batch, remaining: stop - Date.now()});
      rounds += times.length;
      latency.push(...times);
      await expect(page.getByText("Finish the GW notes.").first()).toBeVisible();
      const rows = await tree.locator("[data-path]").count();
      expect(rows).toBeLessThan(150);
      expect(errors).toEqual([]);
      if (Date.now() - lastSample < interval && Date.now() < stop) continue;
      lastSample = Date.now();
      await cdp?.send("HeapProfiler.collectGarbage");
      const heapMiB = cdp ? Math.round((await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576) : null;
      const dom = await cdp?.send("Memory.getDOMCounters");
      latency.sort((a,b) => a-b);
      const sample = { elapsedMs: lastSample - started, rounds, rows, heapMiB, ...dom,
        cycleMedianMs: latency[Math.floor(latency.length * .5)], cycleP95Ms: latency[Math.floor(latency.length * .95)],
        driverMiB: Math.round(process.memoryUsage().rss / 1048576) };
      latency.length = 0;
      appendFileSync(report, JSON.stringify(sample) + "\n");
      console.log("[perf] endurance", sample);
      if (dom) {
        if (initialNodes.length < 3) initialNodes.push(dom.nodes);
        recentNodes.push(dom.nodes);
        if (recentNodes.length > 3) recentNodes.shift();
      }
      if (heapMiB !== null) {
        if (samples < 3) initial.push(heapMiB);
        recent.push(heapMiB);
        if (recent.length > 3) recent.shift();
        samples++;
      }
    } while (Date.now() < stop);
    if (samples >= 6) expect([...recent].sort((a,b) => a-b)[1]).toBeLessThan(Math.max(...initial) + 96);
    // The heap can look almost flat even when an icon subscription holds
    // detached file rows. Leave room for transient UI and late lazy imports.
    if (samples >= 6 && recentNodes.length === 3) {
      expect(recentNodes.sort((a,b) => a-b)[1]).toBeLessThan(Math.max(...initialNodes) + 3000);
    }
  } finally {
    if (lastSample) await info.attach("Endurance samples", { path: report, contentType: "application/x-ndjson" });
    await cdp?.detach();
  }
});
