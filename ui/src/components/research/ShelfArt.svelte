<script lang="ts">
  let { index }: { index?: number } = $props();
</script>

{#if index === undefined}
  <svg class="landscape" viewBox="0 0 320 118" aria-hidden="true">
    <circle cx="221" cy="34" r="24" fill="var(--k-sun)"/>
    <g transform="scale(1 .67)">
    <path d="M0 81Q49 50 79 65T135 82Q196 43 245 68T320 54V180H0Z" fill="var(--k-mint)"/>
    <path d="M0 31Q43 48 78 79T165 87Q194 72 225 85Q271 92 320 49V181H0Z" fill="var(--k-sage)"/>
    <path d="M0 77Q35 76 81 108T178 102T284 94L320 90V180H0Z" fill="var(--k-spruce)"/>
    <path d="M0 121Q39 83 105 127C194 184 234 64 320 61V180H0Z" fill="var(--k-pine)"/>
    <g fill="none" stroke="var(--k-wash)" opacity=".51" stroke-width=".8">
      <path d="M-5 138Q43 96 111 139C194 191 251 84 328 79"/>
      <path d="M-5 144Q43 102 111 145C194 197 251 90 328 85"/>
      <path d="M-5 150Q43 108 111 151C194 203 251 96 328 91"/>
      <path d="M-5 156Q43 114 111 157C194 209 251 102 328 97"/>
      <path d="M-5 162Q43 120 111 163C194 215 251 108 328 103"/>
      <path d="M-5 168Q43 126 111 169C194 221 251 114 328 109"/>
    </g>
    </g>
    <path d="M84 17q6-2 10 3 2-6 10-7m8 17q5-2 8 2 3-4 9-5" fill="none" stroke="var(--k-ink)" stroke-width="1.5" stroke-linecap="round"/>
  </svg>
{:else if index % 3 === 0}
  <svg viewBox="0 0 240 144" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="240" height="144" fill="var(--k-red)"/>
    <circle cx="142" cy="73" r="63" fill="var(--k-cloth)"/>
    <circle cx="163" cy="47" r="22" fill="var(--k-black)"/>
    <circle cx="74" cy="117" r="39" fill="var(--k-orange)"/>
    <path d="M37 134 190 -5M58 144 211 5M19 132 154 -4" fill="none" stroke="var(--k-black)" stroke-width="1.5"/>
    <path d="M128 148 79 74h49z" fill="var(--k-sky)"/>
    <path d="M13 95h210" stroke="var(--k-black)" stroke-width="4"/>
    <path d="M184 84v54m6-54v54m6-54v54m6-54v54m6-54v54" stroke="var(--k-black)" stroke-width="1.5"/>
    <circle cx="142" cy="95" r="12" fill="var(--k-red)"/>
  </svg>
{:else if index % 3 === 1}
  <svg viewBox="0 0 240 144" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="240" height="144" fill="var(--k-sky)"/>
    <circle cx="108" cy="63" r="49" fill="var(--k-orange)"/>
    <path d="m51 144 72-114 68 114Z" fill="var(--k-black)"/>
    <circle cx="172" cy="44" r="17" fill="var(--k-red)"/>
    <g fill="none" stroke="var(--k-cloth)" stroke-width="1.65">
      {#each Array(13) as _, i}
        <path d="M-8 {34+i*6} C68 {-15+i*7},96 {155+i*4},158 {81+i*4} S232 {31+i*4},252 {54+i*4}"/>
      {/each}
    </g>
    <path d="M132 118 201 -10" stroke="var(--k-black)" stroke-width="2"/>
    <circle cx="151" cy="82" r="7" fill="var(--k-cloth)"/>
  </svg>
{:else}
  <svg viewBox="0 0 240 144" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="240" height="144" fill="var(--k-green)"/>
    <path fill="var(--k-lime)" d="M32 144 194 -8H32Z"/>
    <path fill="var(--k-orange)" d="M64 112a56 56 0 1 1 112 0Z"/>
    <path fill="var(--k-cloth)" d="M66 110h140v40H66z"/>
    <circle cx="120" cy="76" r="28" fill="var(--k-red)"/>
    <path d="M100 0V144M165 0V144M45 31H218" stroke="var(--k-black)" stroke-width="2"/>
    <path d="M177 12v120m7-120v120m7-120v120m7-120v120m7-120v120m7-120v120" stroke="var(--k-cloth)" stroke-width="2"/>
    <g fill="var(--k-black)"><circle cx="100" cy="31" r="13"/><path d="M65 110h18v18H65zm18 18h18v18H83zm18-18h18v18h-18zm18 18h18v18h-18zm18-18h18v18h-18zm18 18h18v18h-18z"/></g>
  </svg>
{/if}

<style>
  svg {display:block; width:100%; height:100%}
  .landscape {height:auto}
</style>
