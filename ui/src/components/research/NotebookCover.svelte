<script lang="ts">
  import { coverColors, type NotebookCover } from "../../lib/notebook-cover";

  let { cover }: { cover: NotebookCover } = $props();
  const palette = $derived(coverColors[cover.color]);
</script>

<span class="cover" data-pattern={cover.pattern} data-color={cover.color} aria-hidden="true"
  style:--paper={palette.paper} style:--ink={palette.ink} style:--cover-accent={palette.accent}>
  <svg viewBox="0 0 240 144" preserveAspectRatio="xMidYMid slice">
    {#if cover.pattern === "orbit"}
      <circle cx="142" cy="73" r="63" fill="var(--cover-accent)"/>
      <circle cx="163" cy="47" r="22" fill="var(--k-black)"/>
      <circle cx="74" cy="117" r="39" fill="var(--k-orange)"/>
      <path d="M37 134 190 -5M58 144 211 5M19 132 154 -4" fill="none" stroke="var(--ink)" stroke-width="1.5"/>
      <path d="M128 148 79 74h49z" fill="var(--k-sky)"/>
      <path d="M13 95h210" stroke="var(--k-black)" stroke-width="4"/>
      <path d="M184 84v54m6-54v54m6-54v54m6-54v54m6-54v54" stroke="var(--ink)" stroke-width="1.5"/>
      <circle cx="142" cy="95" r="12" fill="var(--paper)"/>
    {:else if cover.pattern === "waves"}
      <circle cx="108" cy="63" r="49" fill="var(--cover-accent)"/>
      <path d="m51 144 72-114 68 114Z" fill="var(--k-black)"/>
      <circle cx="172" cy="44" r="17" fill="var(--k-red)"/>
      <g fill="none" stroke="var(--ink)" stroke-width="1.65">
        {#each Array(13) as _, i}
          <path d="M-8 {34+i*6} C68 {-15+i*7},96 {155+i*4},158 {81+i*4} S232 {31+i*4},252 {54+i*4}"/>
        {/each}
      </g>
      <path d="M132 118 201 -10" stroke="var(--k-black)" stroke-width="2"/>
      <circle cx="151" cy="82" r="7" fill="var(--k-cloth)"/>
    {:else}
      <path fill="var(--cover-accent)" d="M32 144 194 -8H32Z"/>
      <path fill="var(--k-orange)" d="M64 112a56 56 0 1 1 112 0Z"/>
      <path fill="var(--k-cloth)" d="M66 110h140v40H66z"/>
      <circle cx="120" cy="76" r="28" fill="var(--k-red)"/>
      <path d="M100 0V144M165 0V144M45 31H218" stroke="var(--k-black)" stroke-width="2"/>
      <path d="M177 12v120m7-120v120m7-120v120m7-120v120m7-120v120m7-120v120" stroke="var(--ink)" stroke-width="2"/>
      <g fill="var(--k-black)"><circle cx="100" cy="31" r="13"/><path d="M65 110h18v18H65zm18 18h18v18H83zm18-18h18v18h-18zm18 18h18v18h-18zm18-18h18v18h-18zm18 18h18v18h-18z"/></g>
    {/if}
  </svg>
</span>

<style>
  .cover {display:block;position:relative;width:100%;height:100%;overflow:hidden;background:var(--paper);border-radius:4px 10px 10px 4px;box-shadow:0 4px 9px color-mix(in srgb,var(--k-black) 14%,transparent)}
  .cover::after {content:"";position:absolute;inset:0;background:var(--journal-binding);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--k-black) 8%,transparent)}
  svg {display:block;width:100%;height:100%}
</style>
