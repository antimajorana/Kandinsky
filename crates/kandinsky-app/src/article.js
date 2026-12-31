// Read visible prose only. No page HTML, event handlers or form values enter the editor.
(() => {
  const clean = s => (s || "").replace(/\s+/g, " ").trim();
  const root = document.querySelector("article, [role=article]") || document.querySelector("main, [role=main]") || document.body;
  const title = clean(root?.querySelector("h1")?.innerText || document.title).slice(0, 240);
  const selected = String(getSelection() || "").trim();
  const blocks = [];
  let length = 0, truncated = false;
  for (const el of root?.querySelectorAll("h1,h2,h3,h4,p,li,blockquote,pre,figcaption") || []) {
    if (el.closest("nav,aside,footer,form,dialog,[hidden],[aria-hidden=true],[contenteditable=true]") ||
        el.parentElement?.closest("li,blockquote,pre") || !el.getClientRects().length) continue;
    const text = clean(el.innerText);
    if (!text || text === title) continue;
    if (length + text.length > 300000 || blocks.length >= 2500) { truncated = true; break; }
    length += text.length;
    blocks.push({ text, heading: /^H[1-4]$/.test(el.tagName) });
  }
  return { title, blocks, selected: selected.slice(0, 300000), truncated, selectionTruncated: selected.length > 300000 };
})()
