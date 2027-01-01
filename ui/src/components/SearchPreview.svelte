<script lang="ts">
  import { api } from "../lib/api";
  import { isAgentFile } from "../lib/agent-files";
  import { excerptOf } from "../lib/excerpt";
  import { isNote, shownName } from "../lib/paths";
  import { settings } from "../lib/settings.svelte";

  // Plain text only. Previewing a result never follows an embed or renders
  // a note's scripts, and an unavailable preview never blocks opening it.
  let { path }: { path: string } = $props();
  let text = $state("");
  $effect(() => {
    const file = path;
    text = "";
    if (!settings.config || !isNote(file) || /\.page$/i.test(file) || isAgentFile(file)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { text: head, whole } = await api.rawHead(file, 4096, controller.signal);
        if (controller.signal.aborted || head.includes("\0")) return;
        const lines = excerptOf(head, whole).split("\n").map(line => line.replace(/^#{1,6}\s+/, "").trim());
        if (lines[0]?.toLowerCase() === shownName(file).toLowerCase()) lines.shift();
        text = lines.filter(Boolean).join(" ").slice(0, 320);
      } catch { /* Missing, empty or a newer selection. */ }
    }, 90);
    return () => { clearTimeout(timer); controller.abort(); };
  });
</script>

{#if text}
  <aside class="excerpt" aria-label="Note preview" data-testid="search-preview">
    <p>{text}</p>
  </aside>
{/if}

<style>
  .excerpt { border-top: 1px solid var(--border); padding: 10px 18px; flex: none; }
  p {
    margin: 0; color: var(--text-muted); overflow: hidden; overflow-wrap: anywhere;
    font: 400 calc(13px * var(--ui-scale, 1))/1.5 var(--font-ui);
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical;
  }
  @media (max-height: 480px) { .excerpt { display: none; } }
  :global(html.phone) p { -webkit-line-clamp: 1; line-clamp: 1; }
</style>
