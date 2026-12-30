export const coverPatterns = {
  orbit: "Orbit",
  waves: "Waves",
  mosaic: "Mosaic",
} as const;

export const coverColors = {
  vermilion: { label: "Vermilion", paper: "var(--k-red)", ink: "var(--k-black)", accent: "var(--k-cloth)" },
  cobalt: { label: "Cobalt", paper: "var(--k-sky)", ink: "var(--k-cloth)", accent: "var(--k-orange)" },
  forest: { label: "Forest", paper: "var(--k-green)", ink: "var(--k-cloth)", accent: "var(--k-lime)" },
  gold: { label: "Gold", paper: "var(--k-orange)", ink: "var(--k-black)", accent: "var(--k-cloth)" },
} as const;

export type CoverPattern = keyof typeof coverPatterns;
export type CoverColor = keyof typeof coverColors;
export interface NotebookCover { pattern: CoverPattern; color: CoverColor }
export const coverProperties = { pattern: "notebook-cover", color: "notebook-color" } as const;
export const patternOptions = Object.keys(coverPatterns) as CoverPattern[];
export const colorOptions = Object.keys(coverColors) as CoverColor[];
export const coverSamples: readonly NotebookCover[] = [
  { pattern: "orbit", color: "vermilion" },
  { pattern: "waves", color: "cobalt" },
  { pattern: "mosaic", color: "forest" },
];

export function coverFor(name: string, properties?: Record<string, unknown> | null): NotebookCover {
  // The name keeps the same cover when the order or number of notebooks changes.
  let hash = 0;
  for (const char of name) hash = (Math.imul(31, hash) + char.codePointAt(0)!) >>> 0;
  const fallback = coverSamples[hash % coverSamples.length];
  return {
    pattern: patternOptions.find(value => value === properties?.[coverProperties.pattern]) ?? fallback.pattern,
    color: colorOptions.find(value => value === properties?.[coverProperties.color]) ?? fallback.color,
  };
}
