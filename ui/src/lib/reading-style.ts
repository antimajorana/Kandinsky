import { mount, unmount } from "svelte";
import { settings } from "./settings.svelte";

export async function showReadingStyle() {
  const { default: ReadingStyle } = await import("../components/settings/ReadingStyle.svelte");
  if (!settings.config) return;
  const dialog = mount(ReadingStyle, {
    target: document.body,
    props: { onclose: () => { void unmount(dialog); } },
  });
}
