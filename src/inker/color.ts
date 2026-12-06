import type { Hex, PaletteRole, ResolvedStyle } from './style-types.ts';
import { PALETTE_ROLES } from './style-types.ts';

export type RGB = [number, number, number];

export const isHex = (s: unknown): s is Hex => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

export function hexToRgb(h: string): RGB {
  const s = h.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

export function rgbToHex(c: readonly number[]): Hex {
  return `#${c
    .slice(0, 3)
    .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
    .join('')}`;
}

export const darken = (h: string, k: number): Hex => rgbToHex(hexToRgb(h).map((v) => v * (1 - k)));

export function mix(a: string, b: string, t: number): Hex {
  const p = hexToRgb(a);
  const q = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => p[i]! + (q[i]! - p[i]!) * t));
}

/** WCAG relative luminance. */
export function luminance(h: string): number {
  const [r, g, b] = hexToRgb(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** "Redmean" perceptual RGB distance: cheap and good enough to snap prop colours to a palette. */
export function redmean(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const rm = (r1 + r2) / 2;
  return (2 + rm / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - rm) / 256) * (b1 - b2) ** 2;
}

/** Snap a hex colour to the nearest of the style's snap roles; returns the role. */
export function nearestRole(h: string, style: ResolvedStyle): PaletteRole {
  let best: PaletteRole = style.color.snap[0] ?? 'ink';
  let bd = Infinity;
  for (const role of style.color.snap) {
    const d = redmean(h, style.color.palette[role]);
    if (d < bd) {
      bd = d;
      best = role;
    }
  }
  return best;
}

export const nearest = (h: string, style: ResolvedStyle): Hex => style.color.palette[nearestRole(h, style)];

/** Colour of a prim role in a style (undefined = ink). Unknown role names throw with the valid list. */
export function colorOf(role: string | undefined, style: ResolvedStyle): Hex {
  const pal = style.color.palette;
  let c: Hex;
  if (role === undefined) return pal.ink;
  if (role.startsWith('#')) {
    if (!isHex(role)) throw new Error(`Inker: colour '${role}' is not #rrggbb.`);
    c = nearest(role, style);
  } else if ((PALETTE_ROLES as readonly string[]).includes(role)) {
    c = pal[role as PaletteRole];
  } else {
    throw new Error(`Inker: unknown colour role '${role}'. Use a #rrggbb hex or one of: ${PALETTE_ROLES.join(', ')}.`);
  }
  if (style.color.mode === 'mono' && c !== pal.ink && c !== pal.paper) {
    return mix(pal.ink, pal.paper, Math.min(1, Math.sqrt(luminance(c)) * 1.1));
  }
  return c;
}
