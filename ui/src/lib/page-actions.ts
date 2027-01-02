import { below, popMenu, type MenuItem } from "./menu";
import type NoteHero from "../components/NoteHero.svelte";

/** Notes and dashboards keep the same navigation, dismissal and focus behavior. */
export function pageActions(e: MouseEvent, hero: ReturnType<typeof NoteHero> | null | undefined) {
  const anchor = below(e, [], 4);
  const trigger = e.currentTarget as HTMLButtonElement;
  const restore = () => trigger.focus({ preventScroll: true });
  const main = () => popMenu(anchor, restore);
  const submenu = (items: MenuItem[]) => popMenu({ ...anchor, items: [
    { label: "Back to page actions", icon: "arrow-left", run: main },
    "sep",
    ...items,
  ] }, restore);
  const appearance = () => submenu([
    { label: "Choose icon…", icon: "circle", run: () => hero?.openIconPicker(trigger) },
    { label: "Choose cover…", icon: "image", run: () => hero?.openCoverPicker(trigger) },
  ]);
  const show = (items: MenuItem[]) => {
    anchor.items = items;
    main();
  };
  return { trigger, submenu, appearance, show };
}
