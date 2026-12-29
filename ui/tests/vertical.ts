import type { test as base } from "@playwright/test";

// The sidebar's Open section is specific to vertical tabs. The config is shared by
// every spec of the run, so it is put back after each test.
const H = { "x-kandinsky": "1" };
export function verticalTabs(test: typeof base): void {
  let saved: unknown = null;
  test.beforeEach(async ({ request }) => {
    const cfg = (await (await request.get("/api/config", { headers: H })).json()).config;
    saved = cfg;
    await request.put("/api/config", { headers: H, data: { ...cfg, ui: { ...cfg.ui, tabs: "vertical" } } });
  });
  test.afterEach(async ({ request }) => {
    if (saved) await request.put("/api/config", { headers: H, data: saved });
    saved = null;
  });
}
