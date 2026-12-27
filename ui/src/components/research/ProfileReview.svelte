<script lang="ts">
  import { readProfile, profileChanges } from "../../lib/workspace-profile";
  import { errText } from "../../lib/text";

  let { value }: { value: unknown } = $props();
  const profile = $derived(readProfile(value));
  const choices = $derived(profile ? profileChanges(profile) : []);
  let selected = $state<string[]>([]);
  let saving = $state(false), message = $state(""), error = $state("");
  const ready = $derived(choices.filter(c => selected.includes(c.id) && c.apply));

  async function applySelected() {
    if (!profile || saving) return;
    saving = true;
    message = error = "";
    let applied = 0;
    const pending = ready;
    try {
      for (const item of pending) {
        // Recheck shortcuts after each change. Two requested keys may conflict with each other.
        const current = profileChanges(profile).find(c => c.id === item.id);
        if (!current?.apply || current.detail !== item.detail) continue;
        await current.apply();
        if (!profileChanges(profile).some(c => c.id === item.id)) applied++;
      }
      message = `Applied ${applied} of ${pending.length} changes.`;
    } catch (e) { error = `Applied ${applied} changes. ${errText(e)}`; }
    finally { selected = []; saving = false; }
  }
</script>

<section class="stack review">
  <h3>Preferences for this vault</h3>
  {#if !profile}
    <p>Unrecognized preferences. The layout can still be imported.</p>
  {:else if !choices.length}
    <p>No changes to available shortcuts or extensions.</p>
  {:else}
    <p>Apply any changes you want here. Importing the layout alone keeps your preferences.</p>
    <div>
      {#each choices as item (item.id)}
        <label class="item">
          <input type="checkbox" value={item.id} bind:group={selected} disabled={!item.apply || saving}/>
          <span class="grow">{item.label}</span><small>{item.detail}</small>
        </label>
      {/each}
    </div>
    <button class="apply" disabled={!ready.length || saving} onclick={applySelected}>Apply selected preferences</button>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
</section>

<style>
  .review { border-block: 1px solid var(--border); padding-block: 18px; }
  .review small { max-width: 62%; }
  .review .apply { justify-self: start; border: 1px solid var(--border-strong); }
</style>
