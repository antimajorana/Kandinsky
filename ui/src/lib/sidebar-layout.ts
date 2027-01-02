// Device preferences, named layouts and imported layouts use the same limits.
const sections = ["pages", "open", "favorites"] as const;
export type SidebarSection = typeof sections[number];

export function foldedSections(value: unknown): SidebarSection[] {
  return Array.isArray(value) ? sections.filter(key => value.includes(key)) : [];
}

export const sidebarSize = { min: 180, max: 440, initial: 252 } as const;
export function sidebarWidth(value: number): number {
  return Number.isFinite(value) ? Math.min(sidebarSize.max, Math.max(sidebarSize.min, Math.round(value))) : sidebarSize.initial;
}
