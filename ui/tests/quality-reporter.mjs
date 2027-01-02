import { appendFileSync } from "node:fs";
import { basename } from "node:path";

// Allow for variance on shared hosted runners. Record all three measurements.
const budgets = [
  ["coldLaunchToHomeMs", "Cold launch to Home", 500, 650],
  ["clickToEditorFrameMs", "First note", 100, 160],
  ["repeatOpenMedianMs", "Repeated opens, median", 50, 75],
  ["indexedSearchToFrameMs", "First indexed result", 100, 175],
  ["repeatSearchMedianMs", "Repeated indexed results, median", 100, 100],
  ["keyToFrameP95Ms", "Typing, p95", 16, 24],
  ["idleRendererBusyPercent", "Idle renderer busy (%)", 1, 1],
  ["switchMs", "Tab switch, median (4× CPU slowdown)", 30, 45],
  ["fps", "Scrolling (fps, 4× CPU slowdown)", 60, 50],
];

export function score(samples) {
  let failed = false;
  const rows = ["### Kandinsky performance", "", "Milliseconds to a visible frame unless labelled. The final column uses the median of three runs.", "",
    "| Task | Runs | Goal | Regression limit | Result |", "| --- | --- | ---: | ---: | --- |"];
  for (const [key, name, goal, limit] of budgets) {
    const values = samples.map(s => s[key]).filter(n => n !== undefined);
    const valid = values.length === 3 && values.every(n => Number.isFinite(n) && n >= 0);
    const median = valid && [...values].sort((a,b) => a - b)[1];
    const over = threshold => key === "fps" ? median < threshold : median >= threshold;
    const status = !valid ? "Missing data" : over(limit) ? "Regression" : over(goal) ? "Outside goal" : "Met";
    if (!valid || over(limit)) failed = true;
    const sign = key === "fps" ? "≥" : "<";
    rows.push(`| ${name} | ${values.join(", ")} | ${sign}${goal} | ${sign}${limit} | ${status} |`);
  }
  return {failed, rows};
}

export default class QualityReporter {
  printsToStdio() { return false; }
  onBegin(_config, suite) { this.suite = suite; }
  async onEnd(result) {
    if (result.status !== "passed") return;
    const rows = [], samples = [], skips = new Set();
    let failed = false;
    for (const test of this.suite.allTests()) {
      const last = test.results.at(-1);
      const location = basename(test.location.file) + "#" + test.location.line;
      if (test.outcome() === "skipped") {
        const reason = [...test.annotations, ...(last?.annotations ?? [])]
          .find(a => ["skip", "fixme"].includes(a.type) && a.description?.trim())?.description;
        if (!reason) failed = true;
        skips.add(location + " — " + (reason || "Missing skip reason"));
      }
      if (test.outcome() === "flaky") rows.push("- Passed on retry at " + location);
      for (const item of last?.attachments ?? []) {
        if (["real-vault-timings", "workspace-timings"].includes(item.name)) {
          samples.push(JSON.parse(item.body.toString("utf8")));
        }
      }
    }
    if (skips.size) rows.push("", "<details><summary>Skipped checks and reasons</summary>", "",
      ...[...skips].sort().map(s => "- " + s), "", "</details>", "");
    if (process.env.KANDINSKY_PERF_GATE === "1") {
      const report = score(samples);
      rows.push(...report.rows);
      failed ||= report.failed;
    }
    if (rows.length) {
      const text = "\n" + rows.join("\n") + "\n";
      console.log(text);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    }
    if (failed) return { status: "failed" };
  }
}
