// A new interface reloads into the open window (no restart): the desktop app serves the UI from
// the installed folder (kandinsky-core ui_files.rs), and when its build changes the page saves every
// open editor and reloads. The layout is a file, so the tabs come back as they were — and so do the
// terminals: a core that keeps them across a reload says `terminals_survive` (pty.rs). An older core
// killed every shell and Claude session in them ("it reset"), so then the page does not reload by
// itself while a terminal is open: it says so once, and "Reload the interface" does it when wanted.
import { capture, parkAll, terminals } from "./registry";
import { quickCapture } from "./quick-capture.svelte";
import { app, toast } from "./state.svelte";
import { pendingSettings } from "./settings.svelte";
import { confirmDialog } from "./confirm";
import { errText } from "./text";
import { apiBase } from "./api";

const EVERY_MS = 15_000; // one tiny request; the window stays idle otherwise
// a hidden window (a second vault's, one in the tray) asks eight times less often: it still reloads unseen, before it
// is shown again, rather than in front of the person
const HIDDEN_EVERY_MS = 120_000;

type Build = { build: string; terminals_survive?: boolean };

async function build(): Promise<Build | null> {
  try {
    const r = await fetch(`${apiBase()}/api/ui/build`, { headers: { "x-kandinsky": "1" } });
    return r.ok ? ((await r.json()) as Build) : null;
  } catch { return null; }
}

/** Whether reloading now would end running terminals. */
export const reloadKillsTerminals = (b: Build) => !b.terminals_survive && terminals.size > 0;

function unfinished(): string {
  if (capture.hasDraft()) return "Send or clear your unfinished capture first.";
  if (quickCapture.text.trim()) return "Send or clear the draft in Quick capture first.";
  if (Object.values(app.dirty).some(Boolean)) return "Save your open tabs first.";
  return "";
}

type Reload = { kind: "manual" } | { kind: "update"; version: Build } | { kind: "plugins"; pause: boolean };
let reloading: "reload" | "install" | null = null;

/** Do not replace the interface while Windows is asking for consent. */
export const preparingInstall = () => reloading === "install";
export function holdForInstall(): () => void {
  if (reloading) throw Error("Another update or reload is in progress. Try again in a moment.");
  reloading = "install";
  return () => { reloading = null; };
}

/** Some editors resolve after preserving a recovery copy, even if the file
 *  could not be saved. Check the dirty flags after all saves finish too. */
export async function saveBeforeExit(): Promise<string> {
  const saved = await Promise.allSettled([...parkAll(), pendingSettings()]);
  const failed = saved.find(r => r.status === "rejected");
  if (failed) throw failed.reason;
  return unfinished();
}

async function saveAndReload(request: Reload): Promise<void> {
  if (reloading) return;
  reloading = "reload";
  const stop = (why: string, error = false) => toast("Reload paused", why, error ? "error" : "info", 12000,
    request.kind === "update" ? { label: "Retry reload", run: () => void saveAndReload(request) } : undefined);
  try {
    const reason = await saveBeforeExit();
    if (reason) return stop(reason);
    if (request.kind === "update" && reloadKillsTerminals(request.version)) return stop("Finish your terminal sessions before reloading this window.");
    if (request.kind === "plugins") {
      const target = new URL(location.href);
      if (request.pause) target.searchParams.set("safe", "1");
      else target.searchParams.delete("safe");
      location.replace(target.href);
    } else {
      location.reload();
    }
  } catch (e) {
    stop(`Could not save your changes. ${errText(e)}`, true);
  } finally { reloading = null; }
}

export const reloadInterface = () => saveAndReload({ kind: "manual" });

/** Ask before changing plugin mode, and guard against edits made during the prompt. */
export async function reloadPluginMode(pause: boolean): Promise<void> {
  const reason = unfinished();
  if (reason) return toast("Reload paused", reason, "info", 8000);
  const ok = await confirmDialog(
    pause ? "Pause UI plugins?" : "Resume UI plugins?",
    pause
      ? "Reload this window without vault plugin scripts or .kandinsky/init.js. Your plugin choices stay saved. Built-in features and server helpers can still run."
      : "Reload this window with your enabled plugins and .kandinsky/init.js.",
    "Reload window", false,
  );
  if (!ok) return;
  if (terminals.size && reloadKillsTerminals((await build()) ?? { build: "" })) {
    return toast("Reload paused", "Finish your terminal sessions before reloading this window.", "info", 8000);
  }
  await saveAndReload({ kind: "plugins", pause });
}

export async function watchUiBuild(): Promise<void> {
  const mine = (await build())?.build;
  if (!mine || mine === "built-in") return; // the UI inside the program changes only with the program
  let told = "", attempted = "";
  let last = Date.now();
  setInterval(async () => {
    if (document.hidden && Date.now() - last < HIDDEN_EVERY_MS) return;
    last = Date.now();
    const now = await build();
    if (!now || now.build === mine || now.build === attempted || reloading) return;
    if (reloadKillsTerminals(now)) {
      if (told !== now.build) toast("Kandinsky was updated", "Not reloaded: the terminals would end. Run “Reload the interface” when ready, or restart Kandinsky.", "info", 12_000);
      told = now.build;
      return;
    }
    // A blocked save should not retry every 15 seconds. The notice offers a
    // retry, and the manual command remains available after it disappears.
    attempted = now.build;
    await saveAndReload({ kind: "update", version: now });
  }, EVERY_MS);
}
