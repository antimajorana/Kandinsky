// One set of shortcuts for the sidebar, the phone and Settings. A shortcut can open a
// document pane (Journal/Calendar) without making it an app for tab or layout purposes.
import { allApps, ordered, type AppTile } from "./apps.svelte";
import { allCommands } from "./keymap.svelte";
import { settings, change } from "./settings.svelte";

export const navigation = $state({ customizing: false });

const secondary = new Set(["graph", "bases", "finance", "weather", "jellyfin", "manga",
  "audiobookshelf", "catalog-youtube", "catalog-anime", "catalog-music", "catalog-tmdb",
  "catalog-letterboxd", "downloader"]);

export function shortcuts() {
  const commands = allCommands();
  const apps = allApps();
  const choices: AppTile[] = [];
  for (const key of ["home", "research", "calendar", "library"]) {
    const app = apps.find(a => a.key === key);
    const command = commands.find(c => c.id === `ui.${key}`);
    if (app) choices.push(app);
    else if (command?.label && command.icon) choices.push({
      key, title: command.label, icon: typeof command.icon === "function" ? command.icon() : command.icon, command: command.id, keys: command.keys,
      ids: key === "library" ? [] : [key], open: () => void command.run(),
    });
  }
  const extra = apps.filter(a => !choices.some(c => c.key === a.key));
  const primary = new Set([...choices, ...extra.filter(a => !secondary.has(a.key)).slice(0, 2)].map(a => a.key));
  const ui = settings.config?.ui;
  const items = ordered([...choices, ...extra]);
  const hidden = (key: string) => Boolean(ui?.apps_hidden.includes(key)) ||
    (!primary.has(key) && !ui?.apps_order.includes(key));
  const visible = items.filter(a => !hidden(a.key));
  const more = items.filter(a => hidden(a.key));
  return { visible, more, hidden, items: [...visible, ...more] };
}

export function hideShortcut(key: string, hide: boolean) {
  change("Sidebar", ({ ui }) => {
    const hidden = new Set(ui.apps_hidden);
    if (hide) hidden.add(key);
    else {
      hidden.delete(key);
      // Save the visible order, so promoting one tool never promotes the entire overflow.
      const keys = [...shortcuts().visible.map(a => a.key), key];
      ui.apps_order = [...new Set([...keys, ...ui.apps_order])];
    }
    ui.apps_hidden = [...hidden];
  });
}

export function moveShortcut(key: string, by: -1 | 1) {
  change("Sidebar", ({ ui }) => {
    const keys = shortcuts().visible.map(a => a.key);
    const i = keys.indexOf(key), j = i + by;
    if (i < 0 || !keys[j]) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    ui.apps_order = [...new Set([...keys, ...ui.apps_order])];
  });
}

export function resetShortcuts() {
  change("Sidebar", ({ ui }) => { ui.apps_order = []; ui.apps_hidden = []; });
}
