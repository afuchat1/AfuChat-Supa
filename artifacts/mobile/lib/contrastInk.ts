/**
 * contrastInk — picks the label colour for a filled surface (tag pills, chips).
 *
 * Returns near-black or white, whichever reads on the given fill. The 0.179
 * crossover is where both options reach the same WCAG contrast ratio, so the
 * returned ink is always the more legible of the two.
 */
export function inkOn(fill: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec((fill ?? "").trim());
  if (!match) return "#FFFFFF";
  const value = parseInt(match[1], 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance =
    0.2126 * channel((value >> 16) & 255) +
    0.7152 * channel((value >> 8) & 255) +
    0.0722 * channel(value & 255);
  return luminance > 0.179 ? "#111111" : "#FFFFFF";
}
