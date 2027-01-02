import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { openFile } from "./open";

const H = { "x-kandinsky": "1" };

const editorText = (page: Page) =>
  page.evaluate(() => (window as unknown as { __kandinsky: { editor(): { text: string } | null } }).__kandinsky.editor()?.text ?? "");

async function openFreshNote(
  page: Page,
  request: APIRequestContext,
  path: string,
  initialText: string,
  configPatch?: (cfg: Record<string, unknown>) => void,
) {
  await request.put("/api/file", { headers: H, data: { path, text: initialText } });
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    body.config.vim = false;
    configPatch?.(body.config);
    await route.fulfill({ response: res, json: body });
  });
  await page.goto("/");
  await page.getByText("Finish the GW notes.").waitFor();
  await openFile(page, path.split("/").pop()!);
  const content = page.locator(".dv-active-group .cm-content");
  await expect(content).toBeVisible();
  const firstNonEmpty = initialText.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("```"));
  if (firstNonEmpty) {
    await expect(content).toContainText(firstNonEmpty);
  }
  await content.click();
  return content;
}

async function selectRange(page: Page, target: string) {
  await expect.poll(async () => (await editorText(page)).includes(target)).toBe(true);
  const doc = await editorText(page);
  const idx = doc.indexOf(target);
  expect(idx).toBeGreaterThanOrEqual(0);
  const linesBefore = doc.slice(0, idx).split("\n");
  const lineIdx = linesBefore.length - 1;
  const colIdx = linesBefore[linesBefore.length - 1].length;

  await page.locator(".dv-active-group .cm-content").click();
  await page.keyboard.press("Control+Home");
  for (let i = 0; i < lineIdx; i++) await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Home");
  for (let i = 0; i < colIdx; i++) await page.keyboard.press("ArrowRight");
  for (let i = 0; i < target.length; i++) await page.keyboard.press("Shift+ArrowRight");
}

async function dispatchHtmlPaste(page: Page, html: string, plainText: string) {
  await page.evaluate(({ html: h, text }) => {
    const dt = new DataTransfer();
    dt.setData("text/html", h);
    dt.setData("text/plain", text);
    const el = document.querySelector(".dv-active-group .cm-content") ?? document.querySelector(".cm-content");
    el?.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  }, { html, text: plainText });
}

test.describe("Notion-style editor UX", () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  });

  test("an equation renderer still loading does not prevent writing", async ({ page, request }) => {
    let resume!: () => void;
    const hold = new Promise<void>(resolve => { resume = resolve; });
    await page.route(/\/katex[^/]*\.js(\?.*)?$/, async route => {
      await hold;
      await route.continue();
    });
    const content = await openFreshNote(page, request, "notes/ux-math-opening.md", "Start here.\n\nSee $x+1$.\n");
    try {
      await page.keyboard.press("Control+Home");
      await page.keyboard.type("Now ");
      await expect.poll(() => editorText(page)).toBe("Now Start here.\n\nSee $x+1$.\n");
      await expect(content.locator(".math-pending")).toHaveCount(1);
    } finally { resume(); }
    await expect(content.locator(".katex")).toHaveCount(1);
    expect(await editorText(page)).toBe("Now Start here.\n\nSee $x+1$.\n");
  });

  test("formatting keeps the word boundary and a failed Cut cannot delete the selection", async ({ page, request }) => {
    const text = "Selected words here.\n";
    await openFreshNote(page, request, "notes/ux-cut.md", text);
    await selectRange(page, "Selected ");
    const toolbar = page.getByTestId("floating-toolbar");
    await toolbar.getByRole("button", { name: "Bold", exact: true }).click();
    await expect.poll(() => editorText(page)).toBe("**Selected** words here.\n");
    await page.keyboard.press("Control+z");
    await expect.poll(() => editorText(page)).toBe(text);

    await selectRange(page, "Selected");
    await page.evaluate(() => {
      Object.defineProperty(navigator.clipboard, "writeText", {
        value: async () => { throw new DOMException("Denied", "NotAllowedError"); },
      });
    });
    await page.locator(".cm-line", { hasText: "Selected words" }).click({ button: "right", position: { x: 24, y: 8 } });
    await page.getByRole("menu").locator('[data-label="Cut"]').click();
    await expect(page.getByText(/Couldn’t copy the selection/)).toBeVisible();
    expect(await editorText(page)).toBe(text);
  });

  test("inline code chooses a safe delimiter and plain paste replaces a selection literally", async ({ page, request }) => {
    const text = "Use a`b here.\n";
    await openFreshNote(page, request, "notes/ux-literal.md", text);
    await selectRange(page, "a`b ");
    await page.getByTestId("floating-toolbar").getByRole("button", { name: "Inline code", exact: true }).click();
    await expect.poll(() => editorText(page)).toBe("Use ``a`b`` here.\n");
    await page.keyboard.press("Control+z");
    await expect.poll(() => editorText(page)).toBe(text);
    await selectRange(page, "here");
    await page.evaluate(() => navigator.clipboard.writeText("https://example.org/"));
    await page.keyboard.press("Control+Shift+v");
    await expect.poll(() => editorText(page)).toBe("Use a`b https://example.org/.\n");
  });

  test("a delayed upload tracks its insertion point and leaves later edits and cursor intact", async ({ page, request }) => {
    const content = await openFreshNote(page, request, "notes/ux-upload.md", "Start here.\n");
    let resume!: () => void;
    const hold = new Promise<void>(resolve => { resume = resolve; });
    await page.route("**/api/attach**", async route => {
      await hold;
      await route.fulfill({ json: { path: "notes/memo.pdf", embed: "![[memo.pdf]]" } });
    });
    await page.keyboard.press("Control+End");
    const uploading = page.waitForRequest("**/api/attach**");
    await content.evaluate(el => {
      const dt = new DataTransfer();
      dt.items.add(new File(["memo"], "memo.pdf", { type: "application/pdf" }));
      el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
    });
    await uploading;
    await page.keyboard.press("Control+Home");
    await page.keyboard.type("New ");
    resume();
    await expect.poll(() => editorText(page)).toBe("New Start here.\n![[memo.pdf]]");
    await page.keyboard.type("draft ");
    await expect.poll(() => editorText(page)).toBe("New draft Start here.\n![[memo.pdf]]");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect.poll(() => editorText(page)).toBe("New Start here.\n");
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(() => editorText(page)).toBe("New Start here.\n![[memo.pdf]]");
  });

  test("paste preserves spreadsheet columns, code whitespace and link destinations", async ({ page, request }) => {
    await openFreshNote(page, request, "notes/ux-spreadsheet.md", "Link label.\n\n");
    await selectRange(page, "label");
    await dispatchHtmlPaste(page, "", "https://example.org/a)b");
    const before = "Link [label](https://example.org/a%29b).\n\n";
    await expect.poll(() => editorText(page)).toBe(before);
    await page.keyboard.press("Control+End");
    await dispatchHtmlPaste(page, [
      "<table><tr><th>Month</th><th>Day</th></tr>",
      '<tr><td rowspan="2">June</td><td>Monday</td></tr><tr><td>Tuesday</td></tr></table>',
      "<pre><code>left  \n\n\nright</code></pre>",
      '<p><a href="https://example.org/a b">Ref [1]</a></p>',
    ].join(""), "June");
    const after = await editorText(page);
    expect(after).toContain("| June | Monday |\n|  | Tuesday |");
    expect(after).toContain("```\nleft  \n\n\nright\n```");
    expect(after).toContain("[Ref \\[1\\]](https://example.org/a%20b)");
    await page.keyboard.press("Control+z");
    await expect.poll(() => editorText(page)).toBe(before);
  });

  test("floating toolbar formats selection, turns block into H2, hides in code fence, and dismisses on Escape", async ({ page, request }) => {
    await openFreshNote(
      page,
      request,
      "notes/ux-floating.md",
      "alpha beta gamma\n\n```python\ncodeWord = 1\n```\n",
    );

    await selectRange(page, "beta");
    const toolbar = page.getByTestId("floating-toolbar");
    await expect(toolbar).toBeVisible();
    await expect(toolbar).toHaveAttribute("role", "toolbar");

    const boldBtn = toolbar.getByRole("button", { name: "Bold", exact: true });
    await boldBtn.click();
    await expect.poll(() => editorText(page)).toContain("alpha **beta** gamma");
    await expect(boldBtn).toHaveAttribute("aria-pressed", "true");

    const highlightBtn = toolbar.getByRole("button", { name: "Highlight", exact: true });
    await highlightBtn.click();
    await expect.poll(() => editorText(page)).toContain("alpha **==beta==** gamma");
    await expect(highlightBtn).toHaveAttribute("aria-pressed", "true");

    await toolbar.getByTestId("ft-turn-into").click();
    const menu = toolbar.getByTestId("ft-turn-into-menu");
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitemradio", { name: /Heading 2/ }).click();
    await expect.poll(() => editorText(page)).toContain("## alpha **==beta==** gamma");

    // Dismiss on Escape
    await page.keyboard.press("Escape");
    await expect(toolbar).toBeHidden();

    // Link wrap and unwrap via empty link submission (no conflicting aria-expanded on Link toggle)
    await selectRange(page, "gamma");
    await expect(toolbar).toBeVisible();
    const linkBtn = toolbar.getByRole("button", { name: "Link", exact: true });
    await expect(linkBtn).not.toHaveAttribute("aria-expanded");
    await linkBtn.click();
    const linkInput = toolbar.getByLabel("Link URL or note");
    await linkInput.fill("https://example.org");
    await linkInput.press("Enter");
    await expect.poll(() => editorText(page)).toContain("[gamma](https://example.org)");

    // Inner-label selection (Live Preview case: only "gamma" selected inside [gamma](https://example.org))
    await selectRange(page, "gamma");
    await expect(toolbar).toBeVisible();
    await expect(linkBtn).toHaveAttribute("aria-pressed", "true");
    await linkBtn.click();
    await expect(linkInput).toHaveValue("https://example.org");
    await linkInput.fill("https://updated.example.org");
    await linkInput.press("Enter");
    await expect.poll(() => editorText(page)).toContain("[gamma](https://updated.example.org)");
    await expect.poll(() => editorText(page)).not.toContain("[[gamma]");

    await selectRange(page, "gamma");
    await expect(toolbar).toBeVisible();
    await linkBtn.click();
    await expect(linkInput).toHaveValue("https://updated.example.org");
    await linkInput.fill("");
    await linkInput.press("Enter");
    await expect.poll(() => editorText(page)).not.toContain("updated.example.org");
    await expect.poll(() => editorText(page)).toContain("gamma");

    // Suppress inside fenced code block
    await selectRange(page, "codeWord");
    await expect(toolbar).toBeHidden();
  });

  test("floating toolbar stays hidden when editor.floating_toolbar is false", async ({ page, request }) => {
    await openFreshNote(
      page,
      request,
      "notes/ux-floating-off.md",
      "selectable prose here\n",
      (cfg) => {
        (cfg.editor as Record<string, unknown>).floating_toolbar = false;
      },
    );

    await selectRange(page, "prose");
    await expect(page.getByTestId("floating-toolbar")).toHaveCount(0);
  });

  test("slash menu provides basic blocks, Setext-safe divider, quote deduplication, and developer_mode gating", async ({ page, request }) => {
    await openFreshNote(
      page,
      request,
      "notes/ux-slash-dev-off.md",
      "",
      (cfg) => {
        cfg.developer_mode = false;
      },
    );

    const menu = page.getByTestId("slash-menu");

    // Verify core blocks appear and developerOnly items are hidden
    await page.keyboard.type("/");
    await expect(menu).toBeVisible();
    await expect(menu).toContainText("Bulleted list");
    await expect(menu).toContainText("Numbered list");
    await expect(menu).toContainText("Quote");
    await expect(menu).toContainText("Divider");

    await page.keyboard.type("derivation");
    await expect(menu).not.toContainText("Aligned Equations");
    for (let i = 0; i < "derivation".length; i++) await page.keyboard.press("Backspace");
    await page.keyboard.type("pomodoro");
    await expect(menu).not.toContainText("Pomodoro");

    // Clear line and test Divider on line 1 (safe horizontal rule that cannot open YAML frontmatter)
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("/divider");
    await expect(menu).toContainText("Divider");
    await page.keyboard.press("Enter");
    await expect.poll(() => editorText(page)).toBe("***\n\n");

    // Divider right below a non-empty paragraph must prepend \n so paragraph is not a Setext H2
    await page.keyboard.type("Paragraph above\n/divider");
    await expect(menu).toContainText("Divider");
    await page.keyboard.press("Enter");
    await expect.poll(() => editorText(page)).toContain("Paragraph above\n\n---\n\n");

    // Quote typed on an existing `> ` line must not produce `> > `
    await page.keyboard.type("> /quote");
    await expect(menu).toContainText("Quote");
    await page.keyboard.press("Enter");
    await expect.poll(() => editorText(page)).not.toContain("> > ");
    await expect.poll(() => editorText(page)).toContain("> ");
  });

  test("rich HTML paste converts Google Docs & tables, undoes with Ctrl+z, and preserves plain URL paste-link", async ({ page, request }) => {
    await openFreshNote(
      page,
      request,
      "notes/ux-paste.md",
      "Select word here.\n\n",
    );

    // 1. Plain URL paste over selected text preserves [word](url)
    await selectRange(page, "word");
    await page.evaluate(() => navigator.clipboard.writeText("https://example.com"));
    await page.keyboard.press("Control+v");
    await expect.poll(() => editorText(page)).toContain("Select [word](https://example.com) here.");

    // Move to end for rich HTML paste (including Word <style>/file:// image noise, <svg>, code fences with ====/~~~~, and KaTeX \| in table)
    await page.keyboard.press("Control+End");
    const sampleHtml = [
      "<style>p.MsoNormal { font-weight: bold; color: red; }</style>",
      '<b style="font-weight:normal;" id="docs-internal-guid-1"><span style="font-weight:700">Bold</span> costs $100<svg><style>.ic{fill:blue}</style><title>CopyIcon</title></svg></b>',
      '<p class="MsoNormal">Card **** 1234 with <code>a ==== b</code> and <img src="file:///C:/Temp/msohtmlclip1/01/clip_image001.png"><img src="data:image/png;base64,AAAA"><img alt="Plot" src="https://example.org/plot.png"></p>',
      '<pre><code class="language-python">sep = "========"\nfence = "~~~~"</code></pre>',
      '<table><thead><tr><th>Name</th><th>Expr</th></tr></thead><tbody><tr><td>Row</td><td>a | b and <span class="katex"><math><semantics><annotation encoding="application/x-tex">\\|x\\|</annotation></semantics></math></span></td></tr></tbody></table>',
    ].join("");
    await dispatchHtmlPaste(page, sampleHtml, "Bold costs $100\nName\tExpr\nRow\ta | b");

    await expect.poll(() => editorText(page)).toContain("**Bold** costs \\$100");
    await expect.poll(() => editorText(page)).not.toContain("p.MsoNormal");
    await expect.poll(() => editorText(page)).not.toContain("CopyIcon");
    await expect.poll(() => editorText(page)).not.toContain("clip_image001");
    await expect.poll(() => editorText(page)).not.toContain("data:image");
    await expect.poll(() => editorText(page)).toContain("Card **** 1234 with `a ==== b`");
    await expect.poll(() => editorText(page)).toContain("![Plot](https://example.org/plot.png)");
    await expect.poll(() => editorText(page)).toContain('```python\nsep = "========"\nfence = "~~~~"\n```');
    await expect.poll(() => editorText(page)).toContain("| Name | Expr |\n| --- | --- |\n| Row | a \\| b and $\\|x\\|$ |");

    // Single Ctrl+Z undoes the entire rich paste cleanly
    await page.keyboard.press("Control+z");
    await expect.poll(() => editorText(page)).not.toContain("**Bold** costs \\$100");
  });
});
