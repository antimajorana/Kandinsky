import { expect, type APIRequestContext, type Page } from "@playwright/test";

const H = { "x-kandinsky": "1" };

/** The shared test vault's current log, restored even when an assertion fails. */
export async function homeLogFixture(request: APIRequestContext) {
  const today = await request.get("/api/today", { headers: H });
  expect(today.ok()).toBe(true);
  const { date, log: { path, text: before } } = await today.json() as { date: string; log: { path: string; text: string | null } };
  const query = `path=${encodeURIComponent(path)}`;
  const write = async (text: string) => {
    const saved = await request.put("/api/file", { headers: H, data: { path, text } });
    expect(saved.ok()).toBe(true);
  };
  return {
    path,
    write: (body: string) => write(`# ${date}\n\n## Log\n\n${body}`),
    async restore() {
      if (before !== null) await write(before);
      else {
        const trashed = await request.post(`/api/fs/trash?${query}`, { headers: H });
        if (!trashed.ok()) expect(trashed.status()).toBe(404);
      }
    },
  };
}

export async function openHomeLog(page: Page) {
  const disclosure = page.locator(".folded-row").filter({ has: page.getByText("More on Home", { exact: true }) });
  await disclosure.locator("summary").click();
  const log = disclosure.locator('[data-block="log"]');
  await expect(log.getByRole("heading", { name: "Today's log", exact: true })).toBeVisible();
  return log;
}
