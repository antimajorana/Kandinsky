<script lang="ts">
  import { retryWindowsAlerts, setWindowsAlerts, supportsSchedule, windowsAlerts } from "../lib/personal-reminders.svelte";
</script>

{#if supportsSchedule}
  <div class="windows-alerts">
    <label>
      <input type="checkbox" checked={windowsAlerts.enabled}
        onchange={(e) => {
          setWindowsAlerts(e.currentTarget.checked);
          e.currentTarget.checked = windowsAlerts.enabled;
        }} />
      Windows alerts when Kandinsky is closed
    </label>
    <p>Send Windows up to 64 upcoming reminder times for this vault. Alerts hide titles. Mark a repeating reminder done to schedule the next one.</p>
    {#if windowsAlerts.error}
      <div role="alert">{windowsAlerts.error} Earlier alerts may still appear.
        <button type="button" class="btn" onclick={retryWindowsAlerts}>Retry</button>
      </div>
    {:else if windowsAlerts.enabled || windowsAlerts.pending}
      <p role="status">{windowsAlerts.pending ? "Updating Windows alerts…" : windowsAlerts.count + " scheduled in Windows"}</p>
    {/if}
  </div>
{/if}

<style>
  .windows-alerts { padding: 10px 0; border-top: 1px solid var(--border); font-size: 13px; }
  label { display: flex; align-items: center; gap: 7px; color: var(--heading); }
  p { color: var(--text-muted); line-height: 1.5; margin: 4px 0 0; }
  [role="alert"] { color: var(--red); }
</style>
