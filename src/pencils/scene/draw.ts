/**
 * Shared drawing helpers for backdrop pieces: a drawing context bound to a camera, prim emitters
 * in world units, line-weight tiers and the sky bands per time of day.
 */
import type { Pt } from '../../core/geom.ts';
import { ellipsePts, rectPts, tube } from '../../core/geom.ts';
import { prim } from '../../core/prim.ts';
import type { Prim, PrimKind } from '../../core/prim.ts';
import { seedOf } from '../../core/prng.ts';
import type { Camera } from './camera.ts';
import type { Setting } from './settings.ts';

/** Panel-space box (same shape as the Letterer's Box). */
export interface PanelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FAR = 0.55;
export const MID = 0.7;
export const NEAR = 0.8;

export interface Ctx {
  cam: Camera;
  out: Prim[];
  key: string;
  /** Panel boxes of the heads in this panel: detail prims that would sit behind them are dropped. */
  heads: readonly PanelBox[];
  /** Panel boxes balloons should keep clear of (lamp heads, clocks). */
  avoid: PanelBox[];
  /** Tops of set pieces props can stand on (desk, counter, bench ...), in panel coordinates. */
  surfaces?: Surface[];
}

/** A flat top a prop can stand on, in panel coordinates; `s` is the scale it was drawn at (panel px per world unit). */
export interface Surface {
  name: string;
  x0: number;
  x1: number;
  y: number;
  s: number;
}

/** Record a surface from world coordinates (its top edge at world y, from x0 to x1). */
export function surface(c: Ctx, name: string, x0: number, x1: number, y: number): void {
  const a = P(c, x0, y);
  const b = P(c, x1, y);
  (c.surfaces ??= []).push({ name, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y: a[1], s: c.cam.s });
}

export function bounds(pts: readonly Pt[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

export const boxesOverlap = (a: PanelBox, b: PanelBox, m = 0): boolean =>
  a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;

export function emit(c: Ctx, kind: PrimKind, pts: Pt[], role: string | undefined, part: string, o: Partial<Prim> = {}): void {
  if (pts.length < 2) return;
  const b = bounds(pts);
  const { w, h } = c.cam;
  if (b.x1 < -40 || b.x0 > w + 40 || b.y1 < -40 || b.y0 > h + 40) return; // off-panel: skip
  c.out.push(prim(kind, pts, { role, id: `scene.${part}`, seed: seedOf('scene', c.key, part), ...o }));
}

/** Like emit, for small busy marks (chalk scribbles, LEDs, book spines): skipped behind a head. */
export function detail(c: Ctx, kind: PrimKind, pts: Pt[], role: string | undefined, part: string, o: Partial<Prim> = {}): void {
  const b = bounds(pts);
  const box = { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
  if (c.heads.some((hd) => boxesOverlap(box, hd, 2))) return;
  emit(c, kind, pts, role, part, o);
}

/** Record a balloon keep-out box from world corners. */
export function avoidWorld(c: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  const [a, b] = [P(c, x0, y0), P(c, x1, y1)];
  const box = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
  if (box.x + box.w < 0 || box.x > c.cam.w || box.y + box.h < 0 || box.y > c.cam.h) return;
  c.avoid.push(box);
}

export const P = (c: Ctx, x: number, y: number): Pt => [x * c.cam.s + c.cam.tx, y * c.cam.s + c.cam.ty];
export const R = (c: Ctx, x0: number, y0: number, x1: number, y1: number): Pt[] =>
  rectPts(x0, y0, x1 - x0, y1 - y0).map(([x, y]) => P(c, x, y));
export const T = (c: Ctx, pts: readonly Pt[], w: number): Pt[] => tube(pts.map(([x, y]) => P(c, x, y)), w * c.cam.s);
export const E = (c: Ctx, cx: number, cy: number, rx: number, ry: number, n = 28): Pt[] =>
  ellipsePts(cx, cy, rx, ry, n).map(([x, y]) => P(c, x, y));

/** World x at the panel centre. */
export const camX = (cam: Camera): number => (cam.w / 2 - cam.tx) / cam.s;

export const SKIES: Record<Setting['time'], [string, number][]> = {
  // [role, top of band as a fraction of the distance from panel top to horizon]
  dusk: [['sky3', 0], ['sky2', 0.42], ['sky1', 0.7]],
  dawn: [['sky3', 0], ['sky1', 0.45], ['sun', 0.82]],
  morning: [['denim', 0], ['lamp', 0.72]],
  day: [['denim', 0], ['white', 0.62]],
  night: [['navy', 0], ['sky3', 0.68]],
};

/** Clip a convex-or-concave polygon to the half-plane y <= yMax (Sutherland-Hodgman). */
export function clipBelow(pts: readonly Pt[], yMax: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const pin = p[1] <= yMax;
    const qin = q[1] <= yMax;
    if (pin) out.push(p);
    if (pin !== qin) {
      const t = (yMax - p[1]) / (q[1] - p[1]);
      out.push([p[0] + (q[0] - p[0]) * t, yMax]);
    }
  }
  return out;
}
