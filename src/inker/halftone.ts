import type { Pt } from '../core/geom.ts';
import type { ShadeDir } from '../core/prim.ts';
import type { InkContext } from './context.ts';
import { fmt, pathD } from './stroke.ts';

/**
 * Ben-Day halftone without thousands of <circle>s. Dots live in tiled <pattern>s (one per
 * colour / pitch / dot size, shared across the whole sheet and aligned to one global lattice in
 * user space). A shaded shape is clipped to its outline and covered with a few straight bands,
 * each filled with the pattern whose dot size matches that band's position on the shade ramp.
 * Because every band uses the same lattice, the dots stay in register and only their size steps,
 * which reads as a printed Ben-Day ramp. Cost per shape: one clipPath + `levels` 4-point paths.
 */

const patternCache = new WeakMap<InkContext, Map<string, string>>();

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Triangular lattice tile: pitch `s`, rows 0.866 s apart, odd rows offset by s/2. */
function dotPattern(ctx: InkContext, color: string, s: number, r: number): string {
  let cache = patternCache.get(ctx);
  if (!cache) patternCache.set(ctx, (cache = new Map()));
  const w = r1(s);
  const h = r1(s * 1.732);
  const rr = Math.round(r * 20) / 20;
  const key = `${color}|${w}|${rr}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const id = ctx.nextId();
  const dots: string[] = [];
  // Two lattice points per tile; copies wrapped across tile edges so large dots tile seamlessly.
  for (const [cx, cy] of [[w / 4, h / 4], [(3 * w) / 4, (3 * h) / 4]] as const) {
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const x = cx + ox;
        const y = cy + oy;
        if (x + rr <= 0 || x - rr >= w || y + rr <= 0 || y - rr >= h) continue;
        dots.push(`<circle cx="${fmt2(x)}" cy="${fmt2(y)}" r="${fmt2(rr)}"/>`);
      }
    }
  }
  ctx.defs.push(`<pattern id="${id}" width="${fmt(w)}" height="${fmt(h)}" patternUnits="userSpaceOnUse"><g fill="${color}">${dots.join('')}</g></pattern>`);
  cache.set(key, id);
  return id;
}

const fmt2 = (v: number): string => String(Math.round(v * 100) / 100);

/**
 * Rain screen tile: short streaks slanting down to the left, two per tile on a staggered lattice
 * (like the dots), so a flat fill reads as falling rain and a shade ramp as hatching whose
 * strokes thicken toward the dark side. `r` is the dot radius it stands in for.
 */
function rainPattern(ctx: InkContext, color: string, s: number, r: number): string {
  let cache = patternCache.get(ctx);
  if (!cache) patternCache.set(ctx, (cache = new Map()));
  const w = r1(s);
  const h = r1(s * 2.6);
  const sw = Math.round(Math.min(w * 0.34, Math.max(0.35, r * 0.62)) * 20) / 20;
  const key = `rain|${color}|${w}|${sw}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const id = ctx.nextId();
  const len = h * 0.42;
  const dx = -len * 0.22;
  const lines = ([[w * 0.32, h * 0.06], [w * 0.82, h * 0.56]] as const).map(
    ([x, y]) => `<path d="M${fmt2(x)} ${fmt2(y)}l${fmt2(dx)} ${fmt2(len)}"/>`,
  );
  ctx.defs.push(`<pattern id="${id}" width="${fmt(w)}" height="${fmt(h)}" patternUnits="userSpaceOnUse"><g fill="none" stroke="${color}" stroke-width="${fmt2(sw)}" stroke-linecap="round">${lines.join('')}</g></pattern>`);
  cache.set(key, id);
  return id;
}

/** Pattern for a screen shape: dots or rain streaks. */
function screenPattern(ctx: InkContext, screen: 'dots' | 'rain', color: string, s: number, r: number): string {
  return screen === 'rain' ? rainPattern(ctx, color, s, r) : dotPattern(ctx, color, s, r);
}

/** Dot radius for ramp position v (0..1), as in the prototype. */
const radius = (s: number, v: number): number => s * 0.5 * Math.min(1, v) ** 0.85;

export function bbox(pts: readonly Pt[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export interface HalftoneOpts {
  color: string;
  spacing: number;
  /** Ramp position where dots start (style.shading.start). */
  start: number;
  levels: number;
  screen?: 'dots' | 'rain';
}

/** A flat screen (uniform dot size, or rain): the pattern id to fill a shape with. */
export function flatScreen(ctx: InkContext, color: string, spacing: number, screen: 'dots' | 'rain' = 'dots'): string {
  return screenPattern(ctx, screen, color, spacing, radius(spacing, 0.55));
}

/** Clip a polygon to the half-plane n . p >= c (Sutherland-Hodgman; fine for concave input under nonzero fill). */
function clipHalf(pts: readonly Pt[], n: Pt, c: number): Pt[] {
  const out: Pt[] = [];
  const m = pts.length;
  for (let i = 0; i < m; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % m]!;
    const dp = n[0] * p[0] + n[1] * p[1] - c;
    const dq = n[0] * q[0] + n[1] * q[1] - c;
    if (dp >= 0) out.push(p);
    if (dp >= 0 !== dq >= 0) {
      const t = dp / (dp - dq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/**
 * Ramped halftone over a shape outline (already wobbled). Returns markup to draw right after the
 * shape's fill, inside the same transform. No clipPaths: each band is the shape clipped to a strip
 * in JS, filled with the pattern for that band's dot size. (resvg 2.6 panics on clip groups that
 * fall entirely outside the canvas, and plain paths render the same everywhere.)
 */
export function rampHalftone(ctx: InkContext, pts: readonly Pt[], dir: ShadeDir, o: HalftoneOpts): string {
  if (dir === 'flat') {
    return `<path d="${pathD(pts, true)}" fill="url(#${screenPattern(ctx, o.screen ?? 'dots', o.color, o.spacing, radius(o.spacing, 0.55))})"/>`;
  }
  const { x0, y0, x1, y1 } = bbox(pts);
  const w = Math.max(x1 - x0, 1);
  const h = Math.max(y1 - y0, 1);
  // Ramp u = a . p + c, 0 at the lit side and 1 at the darkest corner of the bbox.
  const a: Pt = dir === 'top' ? [0, -1 / h] : [0.55 / w, 0.45 / h];
  const c = dir === 'top' ? 1 + y0 / h : -(0.55 * x0) / w - (0.45 * y0) / h;
  const span = 1 - o.start;
  const vMin = 0.04;
  const bands: string[] = [];
  const neg: Pt = [-a[0], -a[1]];
  for (let i = 0; i < o.levels; i++) {
    const va = vMin + ((1 - vMin) * i) / o.levels;
    const vb = vMin + ((1 - vMin) * (i + 1)) / o.levels;
    const r = radius(o.spacing, (va + vb) / 2);
    if (r < 0.15) continue;
    // a . p >= Ua - c   and   a . p < Ub - c (the last band is open-ended)
    let poly = clipHalf(pts, a, o.start + span * va - c);
    if (i < o.levels - 1 && poly.length) poly = clipHalf(poly, neg, -(o.start + span * vb - c));
    if (poly.length < 3) continue;
    bands.push(`<path d="${pathD(poly, true)}" fill="url(#${screenPattern(ctx, o.screen ?? 'dots', o.color, o.spacing, r)})"/>`);
  }
  return bands.join('');
}
