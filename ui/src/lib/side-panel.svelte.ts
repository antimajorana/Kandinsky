import { paneZone, type PaneKind } from "./panes";

export const SIDE_KINDS = ["files", "search", "outline", "git"] as const satisfies readonly PaneKind[];
export type SideKind = (typeof SIDE_KINDS)[number];
export const SIDE_COMMANDS: ReadonlySet<string> = new Set(SIDE_KINDS.map((k) => `ui.${k}`));
export const isSideKind = (k: PaneKind): k is SideKind => paneZone(k) === "side";

/** What the panel shows: one of the four built-in tools, or a plugin's (`tool:<block type>`). */
export type SideId = SideKind | `tool:${string}`;
