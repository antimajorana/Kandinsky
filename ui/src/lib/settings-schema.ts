// Reading the config's JSON schema (schemars; Rust doc comments → descriptions) for Settings.
import { errText } from "./text";
import { settings, updateSettings } from "./settings.svelte";
import { toast } from "./state.svelte";
import { deviceChose, deviceKeeps, deviceLook, resetDeviceLook, setDeviceLook } from "./device-look.svelte";
import type { SettingsHost } from "./settings-pages";
import { einkOn, einkScreen } from "./eink";
import type { Eink } from "./gen/Eink";

export type Schema = {
  $ref?: string; type?: string | string[]; description?: string; properties?: Record<string, Schema>;
  enum?: string[]; oneOf?: Schema[]; const?: string; minimum?: number; maximum?: number; items?: Schema;
  format?: string;
  /** What Settings shows, from the core (settings_layout.rs): the label, the choices' labels, the clients it does
   *  something on (absent: all). */
  title?: string; "x-labels"?: Record<string, string>; "x-hosts"?: SettingsHost[];
};
export type Opt = { value: string; note?: string };

const defs = () => ((settings.schema as { $defs?: Record<string, Schema> } | null)?.$defs) ?? {};

export function resolve(s: Schema): Schema {
  if (!s.$ref) return s;
  const def = defs()[s.$ref.split("/").pop() ?? ""] ?? {};
  return { ...def, ...s, $ref: undefined, description: s.description ?? def.description };
}

export function options(s: Schema): Opt[] | null {
  if (s.enum) return s.enum.map((value) => ({ value }));
  if (!s.oneOf) return null;
  return s.oneOf.flatMap((o) => (o.enum ? o.enum.map((value) => ({ value })) : o.const !== undefined ? [{ value: o.const, note: o.description }] : []));
}

/** Every leaf setting as a dotted path → its resolved schema, in schema order. */
export function leaves(): Map<string, Schema> {
  const out = new Map<string, Schema>();
  const walk = (props: Record<string, Schema>, pre: string) => {
    for (const [k, raw] of Object.entries(props)) {
      const s = resolve(raw);
      if (s.properties) walk(s.properties, `${pre}${k}.`);
      else if (pre + k === "ui.tabs") out.set("ui.tabs", {
        ...s, title: "Tab position", description: "Show open tabs above each pane or in the sidebar.",
        "x-labels": { horizontal: "Top", vertical: "Sidebar" },
      });
      else out.set(`${pre}${k}`, s);
    }
  };
  walk(resolve((settings.schema as Schema | null) ?? {}).properties ?? {}, "");
  return out;
}

/** A setting's label (the core's), else its key. */
export const fieldTitle = (path: string): string => leaves().get(path)?.title ?? path.split(".").pop() ?? path;
/** A section's label (the core's), else its key. */
export function sectionTitle(sec: string): string {
  const raw = resolve((settings.schema as Schema | null) ?? {}).properties?.[sec];
  return raw?.title ?? sec;
}
/** A choice's label (the core's), else the value itself. */
export const choiceLabel = (s: Schema, value: string): string => s["x-labels"]?.[value] ?? value;
/** Whether a setting does something where Settings runs. */
export const shownOn = (s: Schema, host: SettingsHost): boolean => !s["x-hosts"] || s["x-hosts"].includes(host);

/** Fields that mean something only on some screens: shown there, and wherever they are in effect (so a mode set on
 *  elsewhere can still be turned off here). The e-ink ones: on an e-ink screen (a Boox), or with e-ink mode on. */
const einkHere = () => einkScreen() || einkOn((vaultValue("ui.eink") as Eink | undefined) ?? "auto");
const ONLY_ON: Record<string, () => boolean> = { "ui.eink": einkHere, "ui.eink_refresh": einkHere };

/** Whether Settings shows field `path` here: its host, then the screen it is for. */
export const fieldHere = (path: string, s: Schema, host: SettingsHost): boolean => shownOn(s, host) && (ONLY_ON[path]?.() ?? true);

/** A section's description (`ui` → "Appearance."), for search. */
export function sectionDescription(sec: string): string {
  const raw = resolve((settings.schema as Schema | null) ?? {}).properties?.[sec];
  return raw ? resolve(raw).description ?? "" : "";
}

export const plain = (d?: string) => (d ?? "").replace(/`([^`]+)`/g, "$1").replace(/\.$/, "");

function at(root: unknown, path: string): unknown {
  let v = root;
  for (const k of path.split(".")) v = (v as Record<string, unknown> | null)?.[k];
  return v;
}
// A setting of the look that this device keeps for itself (device-look.svelte.ts) is read and written there: its
// default is the vault's value, and reset gives it back to the vault.
const vaultValue = (path: string) => at(settings.config, path);
export const valueOf = (path: string) => (deviceChose(path) ? at({ ui: deviceLook.ui }, path) : vaultValue(path));
export const defaultOf = (path: string) => (deviceKeeps(path) ? vaultValue(path) : at(settings.defaults, path));
export const isModified = (path: string) => (deviceKeeps(path) ? deviceChose(path) : settings.defaults !== null && JSON.stringify(valueOf(path)) !== JSON.stringify(defaultOf(path)));

function put(root: unknown, path: string, value: unknown): void {
  const keys = path.split(".");
  let o = root as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]] = value;
}

async function save(label: string, mut: Parameters<typeof updateSettings>[0]): Promise<void> {
  try {
    await updateSettings(mut);
  } catch (err) {
    toast(`${label} not saved`, errText(err), "error");
  }
}

export const setValue = (path: string, value: unknown) => (deviceKeeps(path) ? setDeviceLook(path, value) : save("Setting", (c) => put(c, path, value)));
/** A reset can replace an entire list. Undo changes only that field and
 * leaves a more recent edit, or a switch of settings scope, untouched. */
export async function resetValue(path: string, label: string): Promise<void> {
  const local = deviceKeeps(path);
  const clone = (v: unknown) => JSON.parse(JSON.stringify(v ?? null));
  const before = clone(valueOf(path)), initial = clone(defaultOf(path));
  async function replace(undo: boolean): Promise<boolean> {
    try {
      const check = (v: unknown) => {
        if (deviceKeeps(path) !== local || JSON.stringify(v ?? null) !== JSON.stringify(undo ? initial : before)) {
          throw Error("This setting changed again. Review its current value in Settings.");
        }
      };
      if (local) {
        check(valueOf(path));
        if (undo) setDeviceLook(path, before);
        else resetDeviceLook(path);
      } else {
        await updateSettings((config) => {
          check(at(config, path));
          put(config, path, undo ? before : initial);
        }, { fresh: true });
      }
      return true;
    } catch (e) {
      toast(undo ? "Could not undo reset" : "Setting not reset", errText(e), "error");
      return false;
    }
  }
  if (await replace(false)) {
    toast(`${label} reset`, undefined, "info", 8000, { label: "Undo", run: () => void replace(true) });
  }
}

// Zoom: the four text sizes move together, each inside its schema range (config.rs `#[schemars(range)]`). The
// interface's size is a screen's look (device-look.svelte.ts): moved where it is kept, the device's or the vault's.
const SIZES = ["ui.font_size", "editor.code_font_size", "editor.prose_font_size", "terminal.font_size"];
/** `step` px larger or smaller; 0 = back to the default sizes. */
export const zoom = (step: -1 | 0 | 1) => {
  const ranges = leaves();
  const next = (p: string, now: unknown) => {
    const { minimum = -Infinity, maximum = Infinity } = ranges.get(p) ?? {};
    // the default prose size is drawn as 16 (settings.svelte.ts apply): the first step goes from what is shown, not from the stored 15
    const shown = p === "editor.prose_font_size" && now === at(settings.defaults, p) && (now as number) < 16 ? 16 : now;
    const n = step === 0 ? at(settings.defaults, p) : Math.min(maximum, Math.max(minimum, (shown as number) + step));
    return typeof n === "number" && !Number.isNaN(n) ? n : null;
  };
  for (const p of SIZES.filter(deviceKeeps)) {
    const n = next(p, valueOf(p));
    if (n !== null) setDeviceLook(p, n);
  }
  return save("Zoom", (c) => {
    for (const p of SIZES.filter((p) => !deviceKeeps(p))) {
      const n = next(p, at(c, p));
      if (n !== null) put(c, p, n);
    }
  });
};
