/**
 * Organic outlines from 2D signed-distance fields: smooth unions of projected convex pieces (a cat's
 * body, legs, tail), and intersections (tabby stripes and calico patches clipped to the body). A
 * field is sampled on a grid and traced with marching squares, so outlines follow bends and
 * concavities (an arched back) that a convex hull would fill in. Pure and deterministic.
 */
import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import { hull } from './space.ts';

/** Signed distance (negative inside) at a screen point. */
export type Field = (x: number, y: number) => number;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Piece {
  f: Field;
  box: Box;
}

/** Signed distance to a convex polygon (either winding). */
export function convex(poly: readonly Pt[]): Piece {
  const pts = poly.length >= 3 ? hull(poly) : poly.slice();
  const n = pts.length;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const f: Field = (x, y) => {
    let best = Infinity;
    let inside = n >= 3;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const px = x - a[0];
      const py = y - a[1];
      const l2 = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, (px * ex + py * ey) / l2));
      const dx = px - ex * t;
      const dy = py - ey * t;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
      // hull() is counter-clockwise in a y-up sense: inside is to the left of every edge
      if (ex * py - ey * px < 0) inside = false;
    }
    const d = Math.sqrt(best);
    return inside ? -d : d;
  };
  return { f, box: { x0, y0, x1, y1 } };
}

/** A capsule with a radius at each end (projected limb or tail segment). */
export function capsule(a: Pt, b: Pt, ra: number, rb: number): Piece {
  return convex([...ellipsePts(a[0], a[1], ra, ra, 16), ...ellipsePts(b[0], b[1], rb, rb, 16)]);
}

export const circle = (c: Pt, r: number): Piece => ({
  f: (x, y) => Math.hypot(x - c[0], y - c[1]) - r,
  box: { x0: c[0] - r, y0: c[1] - r, x1: c[0] + r, y1: c[1] + r },
});

const smin = (a: number, b: number, k: number): number => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

const grow = (b: Box, m: number): Box => ({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m });
const outside = (b: Box, x: number, y: number): number => Math.max(b.x0 - x, x - b.x1, b.y0 - y, y - b.y1, 0);

/** Smooth union: pieces melt together within `k` px of each other. */
export function union(pieces: readonly Piece[], k = 0): Piece {
  const box = pieces.reduce<Box>(
    (acc, p) => ({ x0: Math.min(acc.x0, p.box.x0), y0: Math.min(acc.y0, p.box.y0), x1: Math.max(acc.x1, p.box.x1), y1: Math.max(acc.y1, p.box.y1) }),
    { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
  );
  const f: Field = (x, y) => {
    let v = Infinity;
    for (const p of pieces) {
      // far outside a piece's box its distance can't matter to the outline (beyond the blend width)
      const lb = outside(p.box, x, y);
      if (lb > 2 * k + 1 && lb > v) continue;
      v = v === Infinity ? p.f(x, y) : smin(v, p.f(x, y), k);
    }
    return v;
  };
  return { f, box };
}

/** Intersection: the part of `a` inside `b` (stripes and patches clipped to the body). */
export const intersect = (a: Piece, b: Piece): Piece => ({
  f: (x, y) => Math.max(a.f(x, y), b.f(x, y)),
  box: { x0: Math.max(a.box.x0, b.box.x0), y0: Math.max(a.box.y0, b.box.y0), x1: Math.min(a.box.x1, b.box.x1), y1: Math.min(a.box.y1, b.box.y1) },
});

/** Grow (r > 0) or shrink (r < 0) a piece. */
export const offset = (a: Piece, r: number): Piece => ({ f: (x, y) => a.f(x, y) - r, box: grow(a.box, Math.max(0, r)) });

/** A thick stroke along a polyline, as a union of capsules (tapered from w0 to w1). */
export function stroke(pts: readonly Pt[], w0: number, w1 = w0): Piece | undefined {
  if (pts.length < 2) return undefined;
  const parts: Piece[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const t0 = i / (pts.length - 1);
    const t1 = (i + 1) / (pts.length - 1);
    parts.push(capsule(pts[i]!, pts[i + 1]!, (w0 + (w1 - w0) * t0) / 2, (w0 + (w1 - w0) * t1) / 2));
  }
  return union(parts, 0);
}

const area = (loop: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i]!;
    const q = loop[(i + 1) % loop.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

/**
 * Trace the zero contour of a piece. Returns closed loops (largest first), each with points about
 * `cell` apart; loops smaller than `minArea` are dropped.
 */
export function trace(piece: Piece, cell = 0.8, minArea = 1): Pt[][] {
  const b = grow(piece.box, cell * 2);
  if (!(b.x1 > b.x0 && b.y1 > b.y0) || !Number.isFinite(b.x0)) return [];
  const nx = Math.max(2, Math.ceil((b.x1 - b.x0) / cell) + 1);
  const ny = Math.max(2, Math.ceil((b.y1 - b.y0) / cell) + 1);
  if (nx * ny > 400_000) return trace(piece, cell * 1.5, minArea);
  const v = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      // the outermost ring is outside, so every loop closes
      v[j * nx + i] = i === 0 || j === 0 || i === nx - 1 || j === ny - 1 ? 1 : piece.f(b.x0 + i * cell, b.y0 + j * cell);
    }
  const val = (i: number, j: number) => v[j * nx + i]!;
  const H = nx * ny;
  // edge ids: horizontal (i,j)-(i+1,j) = j*nx+i; vertical (i,j)-(i,j+1) = H + j*nx+i
  const point = new Map<number, Pt>();
  const edgePt = (id: number): Pt => {
    let p = point.get(id);
    if (p) return p;
    let i: number, j: number, i2: number, j2: number;
    if (id < H) {
      j = Math.floor(id / nx);
      i = id % nx;
      i2 = i + 1;
      j2 = j;
    } else {
      const k = id - H;
      j = Math.floor(k / nx);
      i = k % nx;
      i2 = i;
      j2 = j + 1;
    }
    const a = val(i, j);
    const c = val(i2, j2);
    const t = a === c ? 0.5 : a / (a - c);
    p = [b.x0 + (i + (i2 - i) * t) * cell, b.y0 + (j + (j2 - j) * t) * cell];
    point.set(id, p);
    return p;
  };
  const next = new Map<number, number>();
  const link = (a: number, c: number) => next.set(a, c);
  for (let j = 0; j + 1 < ny; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const tl = val(i, j) < 0 ? 1 : 0;
      const tr = val(i + 1, j) < 0 ? 1 : 0;
      const br = val(i + 1, j + 1) < 0 ? 1 : 0;
      const bl = val(i, j + 1) < 0 ? 1 : 0;
      const c = tl * 8 + tr * 4 + br * 2 + bl;
      if (c === 0 || c === 15) continue;
      const top = j * nx + i;
      const bottom = (j + 1) * nx + i;
      const left = H + j * nx + i;
      const right = H + j * nx + i + 1;
      // segments oriented with the inside on a consistent side
      switch (c) {
        case 1: link(left, bottom); break;
        case 2: link(bottom, right); break;
        case 3: link(left, right); break;
        case 4: link(right, top); break;
        case 6: link(bottom, top); break;
        case 7: link(left, top); break;
        case 8: link(top, left); break;
        case 9: link(top, bottom); break;
        case 11: link(top, right); break;
        case 12: link(right, left); break;
        case 13: link(right, bottom); break;
        case 14: link(bottom, left); break;
        case 5:
        case 10: {
          const centre = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 < 0;
          if (c === 5) {
            if (centre) { link(left, top); link(right, bottom); } else { link(left, bottom); link(right, top); }
          } else if (centre) { link(top, right); link(bottom, left); } else { link(top, left); link(bottom, right); }
          break;
        }
      }
    }
  const loops: Pt[][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: Pt[] = [];
    let e: number | undefined = start;
    while (e !== undefined && !seen.has(e)) {
      seen.add(e);
      loop.push(edgePt(e));
      e = next.get(e);
    }
    if (loop.length >= 3 && Math.abs(area(loop)) >= minArea) loops.push(loop);
  }
  loops.sort((p, q) => Math.abs(area(q)) - Math.abs(area(p)));
  return loops.map((l) => thin(l, cell * 1.1));
}

/** Drop points closer than `d` to the last kept one. */
function thin(loop: readonly Pt[], d: number): Pt[] {
  const out: Pt[] = [loop[0]!];
  for (const p of loop) {
    const q = out[out.length - 1]!;
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= d) out.push(p);
  }
  return out;
}

/** The outline of a piece (its largest loop), or [] if empty. */
export const outline = (piece: Piece, cell = 0.8): Pt[] => trace(piece, cell)[0] ?? [];

/** Push outline points outward along a zig-zag: fluffy fur tufts. */
export function tufts(loop: readonly Pt[], amp: number, period: number, phase = 0): Pt[] {
  if (amp <= 0 || loop.length < 3) return loop.slice();
  const n = loop.length;
  const ccw = area(loop) > 0 ? 1 : -1;
  let s = 0;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = loop[i]!;
    const a = loop[(i - 1 + n) % n]!;
    const c = loop[(i + 1) % n]!;
    if (i > 0) s += Math.hypot(p[0] - a[0], p[1] - a[1]);
    const tx = c[0] - a[0];
    const ty = c[1] - a[1];
    const l = Math.hypot(tx, ty) || 1;
    // outward normal for this winding (screen y down)
    const nx = (ccw * ty) / l;
    const ny = (-ccw * tx) / l;
    const t = ((s / period + phase) % 1 + 1) % 1;
    // fur flicks: a slow rise and a quick drop, like brushed-out tufts
    const k = amp * (t < 0.7 ? (t / 0.7) ** 1.6 : (1 - t) / 0.3);
    out.push([p[0] + nx * k, p[1] + ny * k]);
  }
  return out;
}
