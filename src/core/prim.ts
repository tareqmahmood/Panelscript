import type { Pt } from './geom.ts';

/**
 * The contract between Pencils (and the SVG importer) and the Inker. Pencils emits
 * style-agnostic primitives; the Inker decides how they look.
 *
 * kind:
 *  - shape: filled with `role` colour and outlined in ink
 *  - line:  outline only (open or closed), no fill
 *  - fill:  fill only, no outline (blush, sky bands)
 *  - ink:   solid ink fill, no separate outline (dot eyes, pupils)
 *
 * role: a palette role name ('skin', 'teal', 'sky1', ...) resolved by the style,
 *       or a '#rrggbb' hex (from imported SVG) that the Inker snaps to the palette.
 * weight: multiplier on the style's base line weight.
 * shade: this shape may receive the style's shading (halftone etc.).
 * shadeDir: 'br' = light from top-left, darker toward bottom-right; 'top' = darker at top; 'flat' = uniform.
 * depth: optional draw-order key; higher draws later (nearer). Pencils sorts before handing over.
 * seed: per-primitive seed so wobble is identical every time this part is drawn.
 * presampled: points are already dense; don't smooth or resample.
 */
export type PrimKind = 'shape' | 'line' | 'fill' | 'ink';
export type ShadeDir = 'br' | 'top' | 'flat';

export interface Prim {
  kind: PrimKind;
  pts: Pt[];
  role?: string;
  closed: boolean;
  smooth: boolean;
  weight: number;
  shade: boolean;
  shadeDir: ShadeDir;
  opacity: number;
  seed: number;
  presampled: boolean;
  depth?: number;
  /** Human-readable id for debugging and warnings, e.g. 'mia.hair.cap'. */
  id?: string;
}

export function prim(kind: PrimKind, pts: Pt[], opts: Partial<Omit<Prim, 'kind' | 'pts'>> = {}): Prim {
  return {
    kind,
    pts,
    closed: true,
    smooth: true,
    weight: 1,
    shade: false,
    shadeDir: 'br',
    opacity: 1,
    seed: 0,
    presampled: false,
    ...opts,
  };
}

/** Scale and translate primitives (character space -> panel space). */
export function place(prims: readonly Prim[], x: number, y: number, k: number): Prim[] {
  return prims.map((p) => ({ ...p, pts: p.pts.map(([a, b]) => [x + a * k, y + b * k] as const) }));
}
