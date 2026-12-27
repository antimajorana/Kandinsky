// Device preferences, named layouts and imported layouts use the same limits.
const sections = ["pages", "open", "favorites"] as const;
export type SidebarSection = typeof sections[number];

export function foldedSections(value: unknown): SidebarSection[] {
  return Array.isArray(value) ? sections.filter(key => value.includes(key)) : [];
}

export function sidebarWidth(value: number): number {
  return Number.isFinite(value) ? Math.min(440, Math.max(180, Math.round(value))) : 252;
}
