// Shared by the main window and the small standalone capture bundle.
export const resolvePalette = (pal: string | null | undefined): string => (!pal ? "plain" : pal === "atlas" ? "kandinsky" : pal);

// The accent family derives from one colour; the palette's accent stays when none is set. A chosen accent also tints
// what is selected or in front (rows, the open tab: --bg-active), so it shows beyond links and a 2 px bar, and the
// text on it is black or white, whichever reads (a yellow accent had white text on it).
const ACCENT_VARS = ["--accent", "--accent-strong", "--accent-soft", "--accent-sel", "--link", "--tag-bg", "--tag-color", "--bg-active", "--accent-fg"];
/** WCAG relative luminance of `#rrggbb`. */
const luminance = (hex: string): number => {
  const lin = (i: number) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
};
/** Black or white on `hex`, whichever reads (threshold where both contrasts meet). */
const onColour = (hex: string): string => (luminance(hex) > 0.179 ? "#0b0d12" : "#ffffff");
const toHex = (r: number, g: number, b: number) => "#" + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, "0")).join("");
/** A shared tint must still read when a system theme switches at night. The
 * bounds target 4.5:1 on the built-in page and sidebar backgrounds.
 * The original colour stays in the theme, so switching back is lossless. */
export function themeAccent(hex: string, light: boolean): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return "";
  // toHex and the interpolation both use normalized sRGB components.
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  for (let i = 0; i <= 100; i++) {
    const tint = (v: number) => v + ((light ? 0 : 1) - v) * i / 100;
    const colour = toHex(tint(r), tint(g), tint(b));
    if (light ? luminance(colour) <= 0.145 : luminance(colour) >= 0.31) return colour;
  }
  return "";
}
/** `#rrggbb` from hue (degrees), saturation and lightness (0–1). */
const hsl = (h: number, s: number, l: number): string => {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return toHex(f(0), f(8), f(4));
};
/** The hue and saturation of a CSS colour as the browser resolves it (any syntax a palette uses). */
const hueOf = (css: string): { h: number; s: number } | null => {
  const m = css.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/) ?? css.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return null;
  const [r, g, b] = m.slice(1, 4).map((x) => (css.startsWith("#") ? parseInt(x, 16) : Number(x)) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(max + min - 1)) };
};
/** High contrast's accent: the chosen one, else the scheme's, at full saturation and as bright (by night) or deep
 *  (by day) as it must be to stand at 8:1 on black or 7:1 on white — the hue kept, so each scheme stays itself.
 *  A grey accent (graphite) stays grey: pure white or black. */
export function phosphorAccent(root: HTMLElement, chosen: string, light: boolean): string {
  let base = chosen;
  if (!/^#[0-9a-f]{6}$/i.test(base)) {
    for (const v of ACCENT_VARS) root.style.removeProperty(v); // read the palette's own, not the last inline one
    accentSet = "";
    base = getComputedStyle(root).getPropertyValue("--accent").trim();
  }
  const hs = hueOf(base);
  if (!hs) return chosen;
  const s = hs.s < 0.12 ? 0 : 1;
  for (let i = 0; i <= 50; i++) {
    const l = light ? 0.5 - i * 0.01 : 0.5 + i * 0.01;
    const hex = hsl(hs.h, s, l), y = luminance(hex);
    if (light ? 1.05 / (y + 0.05) >= 7 : (y + 0.05) / 0.05 >= 8) return hex;
  }
  return light ? "#000000" : "#ffffff";
}
let accentSet = "";
export function applyAccent(root: HTMLElement, hex: string): void {
  const ok = /^#[0-9a-f]{6}$/i.test(hex);
  if (!ok) {
    if (accentSet) { for (const v of ACCENT_VARS) root.style.removeProperty(v); accentSet = ""; }
    return;
  }
  accentSet = hex;
  const mix = (pct: number) => `color-mix(in srgb, ${hex} ${pct}%, transparent)`;
  root.style.setProperty("--accent", hex);
  root.style.setProperty("--accent-strong", `color-mix(in srgb, ${hex} 80%, var(--heading))`);
  root.style.setProperty("--accent-soft", mix(12));
  root.style.setProperty("--accent-sel", mix(26));
  root.style.setProperty("--link", hex);
  root.style.setProperty("--tag-bg", mix(13));
  root.style.setProperty("--tag-color", `color-mix(in srgb, ${hex} 80%, var(--heading))`);
  root.style.setProperty("--bg-active", `color-mix(in srgb, ${hex} 16%, var(--bg))`);
  root.style.setProperty("--accent-fg", onColour(hex));
}
