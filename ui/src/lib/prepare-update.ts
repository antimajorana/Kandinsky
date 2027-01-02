import { getDock } from "./dock-instance";
import { terminals } from "./registry";
import { pendingSettings } from "./settings.svelte";
import { holdForInstall, saveBeforeExit } from "./ui-reload";
import { voiceRecorder } from "./voice-recorder.svelte";

/** A desktop restart ends the core and its terminals, even when a plain
 * interface reload would preserve them. Include tabs still starting up. */
function checkSessions() {
  if (terminals.size || getDock()?.panels.some(panel => panel.params?.kind === "terminal")) {
    throw Error("Finish your terminal sessions and close their tabs before installing.");
  }
  if (voiceRecorder.open) throw Error("Finish your voice recording before installing.");
}

/** Keep the document inert from the final save until native consent resolves.
 * The caller releases this guard on cancellation or any failed handoff. */
export async function prepareUpdate(): Promise<(started: boolean) => void> {
  checkSessions();
  const release = holdForInstall();
  const dialog = document.createElement("dialog");
  dialog.className = "update-handoff";
  dialog.setAttribute("aria-label", "Preparing update");
  dialog.textContent = "Preparing update…";
  dialog.addEventListener("cancel", e => e.preventDefault());
  const cleanup = () => {
    dialog.close();
    dialog.remove();
    release();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    document.body.append(dialog);
    dialog.showModal();
    // A stalled save must never block the window indefinitely. The timer
    // applies only to saving, never to an outstanding native request.
    const timeout = new Promise<string>(resolve => {
      timer = setTimeout(() => resolve("Saving is taking longer than expected. Finish saving your work and try again."), 15000);
    });
    const reason = await Promise.race([saveBeforeExit().catch(() => "Couldn’t save your changes. Save your work and try again."), timeout]);
    if (reason) throw Error(reason);
    if (pendingSettings()) throw Error("Wait for Settings to finish saving and try again.");
    checkSessions();
    return (started) => {
      if (!started) return cleanup();
      // The window can survive the native command response briefly. Keep it
      // inert during shutdown, with a way out if the OS delays exit.
      dialog.textContent = "Closing Kandinsky to start Windows setup…";
      setTimeout(cleanup, 10000);
    };
  } catch (e) {
    cleanup();
    throw e;
  } finally { clearTimeout(timer); }
}
