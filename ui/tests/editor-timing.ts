import type { Page } from "@playwright/test";

// Driver timings include Playwright's visibility polling and round trips. Capture the
// input-to-editor frame in the renderer as well, including the first file response.
export async function timeEditor(page: Page, path: string, trigger: "click" | "keydown" | "open") {
  const clock = await page.evaluateHandle(({ path, trigger }) => {
    const selector = '.live-cm[data-note="' + CSS.escape(path) + '"] .cm-content';
    const ready = new Promise<{ frame: number; file?: number }>((resolve, reject) => {
      function start() {
        const begin = performance.now();
        if (trigger === "open") (window as unknown as {__kandinsky: {open(path: string): void}}).__kandinsky.open(path);
        function check() {
          const content = document.querySelector<HTMLElement>(selector);
          const elapsed = Math.round(performance.now() - begin);
          if (content?.getClientRects().length) {
            const file = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).find(e =>
              e.startTime >= begin && e.name.includes("/api/file?") && new URL(e.name).searchParams.get("path") === path);
            resolve({frame: elapsed, file: file && Math.round(file.responseEnd - begin)});
          } else if (elapsed < 60000) requestAnimationFrame(check);
          else reject(Error("No editor frame for " + path));
        }
        requestAnimationFrame(check);
      }
      if (trigger === "open") start();
      else document.addEventListener(trigger, start, {capture: true, once: true});
    });
    return {ready};
  }, {path, trigger});
  return async () => {
    try { return await clock.evaluate(c => c.ready); }
    finally { await clock.dispose(); }
  };
}

export function distribution(samples: number[]) {
  const sorted = [...samples].sort((a,b) => a - b);
  return { n: sorted.length, median: sorted[Math.floor(sorted.length / 2)], p90: sorted[Math.ceil(sorted.length * 0.9) - 1] };
}
