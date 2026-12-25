import { parse, wcagLuminance } from "culori";

const WHITE = "#ffffff";
const BLACK = "#000000";

/**
 * Picks black or white text for readability against `backgroundColor` — any
 * valid CSS color string (hex, `rgb()`, `hsl()`, a named color, etc.), since
 * event category colors are admin-entered free text (see `CategoryInfoForm`),
 * not restricted to a single format. Uses the ~0.179 WCAG relative-luminance
 * threshold where black and white text have equal contrast ratios. Falls
 * back to white if `backgroundColor` isn't a parseable CSS color.
 */
export function contrastingTextColor(backgroundColor: string): string {
  const parsed = parse(backgroundColor);
  if (!parsed) return WHITE;
  return wcagLuminance(parsed) > 0.179 ? BLACK : WHITE;
}

/**
 * Whether `color` is too faint to stand out on its own against a white page:
 * under the 3:1 contrast ratio WCAG asks of non-text elements, which works
 * out to a relative luminance above 0.3. False if `color` isn't a parseable
 * CSS color.
 */
export function isLightColor(color: string): boolean {
  const parsed = parse(color);
  if (!parsed) return false;
  return wcagLuminance(parsed) > 0.3;
}
