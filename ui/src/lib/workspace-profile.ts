// Portable preferences are suggestions attached to an export. Loading a named layout
// never changes the vault's shortcuts or enables extensions.
import { api } from "./api";
import { BUILTINS } from "./builtin-plugins";
import { allCommands, setKey, type Cmd } from "./keymap.svelte";
import { onThisSystem, parseChord, sameChord } from "./keys";
import { shortcuts } from "./navigation.svelte";
import { isOff, switchPlugin } from "./plugin-manage";
import { plugins } from "./plugin-registry.svelte";
import { updateSettings } from "./settings.svelte";

interface Profile {
  version: 1;
  sidebar: { visible: string[]; more: string[] };
  keys: Record<string, string>;
  extensions: Record<string, boolean>;
}

const available = () => [...BUILTINS, ...plugins.list];
const portableCommand = (c: Cmd) => c.source === "ui" && /^(ui|note|draw)\./.test(c.id);

export async function exportProfile(): Promise<Profile> {
  const { visible, more } = shortcuts();
  const ids = new Set(allCommands().filter(portableCommand).map(c => c.id));
  const { keys } = await api.keys();
  return {
    version: 1,
    sidebar: { visible: visible.map(a => a.key), more: more.map(a => a.key) },
    keys: Object.fromEntries(Object.entries(keys).filter(([id]) => ids.has(id))),
    extensions: Object.fromEntries(available().map(p => [p.id, !isOff(p.id)])),
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const validId = (id: unknown): id is string => typeof id === "string" && /^[\w.-]{1,128}$/.test(id);

// Only consume literal keys and booleans. No settings objects, arguments, or code.
export function readProfile(value: unknown): Profile | undefined {
  if (!object(value) || value.version !== 1 || !object(value.sidebar) || !object(value.keys) || !object(value.extensions)) return;
  const { visible, more } = value.sidebar;
  if (!Array.isArray(visible) || !Array.isArray(more)) return;
  const entries = [...visible, ...more];
  if (entries.length + Object.keys(value.keys).length + Object.keys(value.extensions).length > 1500 ||
      !entries.every(validId) || new Set(entries).size !== entries.length) return;
  const result: Profile = { version: 1, sidebar: { visible, more }, keys: Object.create(null), extensions: Object.create(null) };
  for (const [id, key] of Object.entries(value.keys)) {
    if (validId(id) && typeof key === "string" && key.length <= 64) result.keys[id] = key;
  }
  for (const [id, on] of Object.entries(value.extensions)) {
    if (validId(id) && typeof on === "boolean") result.extensions[id] = on;
  }
  return result;
}

export interface Choice {
  id: string;
  label: string;
  detail: string;
  apply?: () => Promise<void>;
}

function conflict(id: string, key: string, commands: Cmd[]) {
  if (!key) return "";
  const chord = parseChord(key);
  if (!chord || !(chord.ctrl || chord.meta || chord.alt || /^F\d+$/.test(chord.code))) return "Unsupported shortcut";
  const taken = commands.find(c => c.id !== id && [c.keys, ...c.alsoKeys ?? []].some(k => k && sameChord(key, k)));
  return taken ? "In use by " + taken.title : "";
}

export function profileChanges(profile: Profile): Choice[] {
  const changes: Choice[] = [];
  const nav = shortcuts();
  const titles = new Map(nav.items.map(a => [a.key, a.title]));
  const show = profile.sidebar.visible.filter(k => titles.has(k));
  const hide = profile.sidebar.more.filter(k => titles.has(k));
  const mentioned = new Set([...show, ...hide]);
  const keep = nav.visible.map(a => a.key).filter(k => !mentioned.has(k));
  const next = [...show, ...keep];
  if (mentioned.size && next.join("/") !== nav.visible.map(a => a.key).join("/")) {
    changes.push({
      id: "navigation", label: "Sidebar and phone", detail: next.map(k => titles.get(k)).join(" · ") || "Move all shortcuts to More tools",
      apply: () => updateSettings(({ui}) => {
        ui.apps_order = [...new Set([...next, ...ui.apps_order])];
        ui.apps_hidden = [...new Set([...hide, ...ui.apps_hidden.filter(k => !mentioned.has(k))])];
      }),
    });
  }
  const commands = allCommands();
  for (const [id, raw] of Object.entries(profile.keys)) {
    const cmd = commands.find(c => c.id === id && portableCommand(c));
    const key = onThisSystem(raw);
    if (!cmd || (cmd.keys ?? "") === key) continue;
    const problem = conflict(id, key, commands);
    changes.push({
      id: "key." + id, label: cmd.title,
      detail: (cmd.keys || "Unassigned") + " → " + (key || "Unassigned") + (problem ? " · " + problem : ""),
      apply: problem ? undefined : () => setKey(id, raw),
    });
  }
  const known = available();
  for (const [id, on] of Object.entries(profile.extensions)) {
    const p = known.find(p => p.id === id);
    if (!p) {
      if (on) changes.push({id: "extension." + id, label: id, detail: "Not installed here"});
      continue;
    }
    if (isOff(id) !== on) continue;
    const broken = "error" in p && p.error;
    changes.push({
      id: "extension." + id, label: p.title, detail: broken ? "Unavailable" : on ? "Enable extension" : "Disable extension",
      apply: broken ? undefined : () => switchPlugin(id, on),
    });
  }
  return changes;
}
