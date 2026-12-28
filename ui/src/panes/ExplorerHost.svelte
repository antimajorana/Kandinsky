<script lang="ts">
  import { onMount } from "svelte";
  import Explorer from "./Explorer.svelte";
  import MaterialBrowser from "../components/bases/MaterialBrowser.svelte";
  import type { PaneProps } from "../lib/dock";
  import { explorerGo } from "../lib/registry";

  let { spec, panel }: PaneProps<"explorer"> = $props();
  let browser = $state<MaterialBrowser>();
  onMount(() => {
    if (!spec.materials || spec.source !== "vault") return;
    explorerGo.set(panel.id, (_, path) => { if (path) browser?.select(path); });
    return () => { explorerGo.delete(panel.id); };
  });
</script>

{#if spec.materials && spec.source === "vault"}
  <MaterialBrowser bind:this={browser} folder={spec.path ?? ""} project={spec.project} initialPath={spec.select} onback={() => panel.close()} />
{:else}
  <Explorer {spec} {panel} />
{/if}
