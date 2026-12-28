<script lang="ts">
  // An item's picture: an address as is, a vault picture (a path or a `[[name]]`, found as links are) as a thumbnail, a
  // PDF as its first page — asked only when it comes near the view (a shelf of hundreds asks for what is seen). Without
  // one, a cover with the title's first letter.
  import type { LibraryItem, PluginApi } from "../../../../../ui/src/lib/plugin-api";

  let { kandinsky, cover, title, big = false }: { kandinsky: PluginApi; cover: LibraryItem["cover"]; title: string; big?: boolean } = $props();
  let url = $state<string | null>(null);
  let box = $state<HTMLElement>();

  async function resolve(c: LibraryItem["cover"]): Promise<string | null> {
    const raw = typeof c === "function" ? await c() : c;
    if (!raw) return null;
    if (/^(https?:|data:|blob:)/i.test(raw)) return raw;
    // a link's alias is no part of its target; the target is found as a link is, a PDF drawn as its first page
    return kandinsky.thumbUrl(raw.replace(/^!?\[\[|\]\]$/g, "").split("|")[0], big ? 520 : 260);
  }

  $effect(() => {
    const c = cover, el = box;
    if (!el) return;
    let live = true;
    url = null;
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void resolve(c).then((u) => { if (live) url = u; }, () => {});
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => { live = false; io.disconnect(); };
  });
  const initial = $derived(title.replace(/[^\p{L}\p{N}]/gu, "").charAt(0).toUpperCase() || "?");
  const design = $derived([...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7) % 4);
</script>

<div class="wrap" class:big bind:this={box}>
  {#if url}
    <img class="cover" class:big src={url} alt="" />
  {:else}
    <div class="cover tile" class:big aria-hidden="true" data-design={design}>{initial}</div>
  {/if}
</div>

<style>
  .cover { display: block; width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 2px 6px 6px 2px; background: var(--bg-alt); box-shadow: var(--shadow-sm); }
  .cover.big { aspect-ratio: auto; max-height: 280px; width: auto; max-width: 100%; margin-bottom: 10px; }
  .tile {
    --cloth: #235d4c;
    --ring: #789d82;
    display: grid; place-items: center; color: #fffaf0;
    font: 500 2.4em var(--journal-serif, Georgia, serif);
    background: var(--journal-binding, linear-gradient(90deg, #0003, transparent 9%)),
      radial-gradient(circle at 54% 50%, transparent 28%, var(--ring) 29% 30%, transparent 31% 35%, var(--ring) 36% 37%, transparent 38%),
      var(--cloth);
  }
  .tile[data-design="1"] { --cloth: #304d80; --ring: #91a1c3; }
  .tile[data-design="2"] { --cloth: #913e2e; --ring: #dfab83; }
  .tile[data-design="3"] { --cloth: #4a5441; --ring: #aab082; }
  /* the panel's: a tile its column's width while the picture is missing or on its way, not a blank column */
  .tile.big { aspect-ratio: 2 / 3; width: 100%; max-height: 240px; font-size: 3em; }
  .wrap { width: 100%; min-height: 1px; }
  :global(html.eink) .cover { outline: 1px solid var(--border); outline-offset: -1px; box-shadow: none; }
  :global(html.eink) .tile { background: var(--accent-soft); color: var(--text); }
</style>
