import type { Pt } from '../core/geom.ts';
import { add, len, lerp, norm, perp, sub } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { prim } from '../core/prim.ts';
import { mulberry32 } from '../core/prng.ts';
import type { BalloonKind } from './types.ts';

/**
 * A balloon body, centred on (cx, cy). The envelope (A, B, n) is a superellipse
 * |x/A|^n + |y/B|^n <= 1 that contains everything drawn (bumps, spikes); `rect` bodies
 * (captions, SFX) use their half-sizes as a box. `iA`/`iB` are the drawn core outline.
 */
export interface Body {
  kind: BalloonKind;
  cx: number;
  cy: number;
  A: number;
  B: number;
  n: number;
  rect: boolean;
  iA: number;
  iB: number;
}

export const STEP = 2.5;

/** Distance from centre to the envelope edge along direction (dx, dy) (unit). */
export function radiusAt(b: Pick<Body, 'A' | 'B' | 'n' | 'rect'>, dx: number, dy: number): number {
  if (b.rect) return Math.min(Math.abs(dx) > 1e-9 ? b.A / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? b.B / Math.abs(dy) : Infinity);
  const v = Math.abs(dx / b.A) ** b.n + Math.abs(dy / b.B) ** b.n;
  return 1 / v ** (1 / b.n);
}

/** Superellipse "norm" of p relative to the body (inflated by m): < 1 is inside. */
export function bodyNorm(b: Body, p: Pt, m = 0): number {
  const dx = Math.abs(p[0] - b.cx);
  const dy = Math.abs(p[1] - b.cy);
  if (b.rect) return Math.max(dx / (b.A + m), dy / (b.B + m));
  return (dx / (b.A + m)) ** b.n + (dy / (b.B + m)) ** b.n;
}

export interface Box { x: number; y: number; w: number; h: number }

/** How deep a box reaches into the body (0 = no overlap, up to 1 at the centre). Exact for superellipses. */
export function boxIntrusion(b: Body, box: Box, m = 0): number {
  const px = Math.max(box.x, Math.min(b.cx, box.x + box.w));
  const py = Math.max(box.y, Math.min(b.cy, box.y + box.h));
  const v = bodyNorm(b, [px, py], m);
  return v < 1 ? 1 - v : 0;
}

/** Points around the envelope, for body-body tests. */
export function envelopeSamples(b: Body, n = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const r = radiusAt(b, dx, dy);
    out.push([b.cx + dx * r, b.cy + dy * r]);
  }
  return out;
}

export function bodiesOverlap(a: Body, b: Body, gap: number): number {
  let hits = 0;
  for (const p of envelopeSamples(b)) if (bodyNorm(a, p, gap) < 1) hits++;
  for (const p of envelopeSamples(a)) if (bodyNorm(b, p, gap) < 1) hits++;
  // Also catch one body fully containing the other's centre.
  if (bodyNorm(a, [b.cx, b.cy]) < 1 || bodyNorm(b, [a.cx, a.cy]) < 1) hits += 10;
  return hits;
}

/**
 * Smallest-area superellipse (exponent n) containing the given corner points (|x|, |y| relative
 * to the centre), nudged towards a comfortable aspect ratio [rLo, rHi].
 */
export function fitSuperellipse(corners: readonly Pt[], n: number, rLo: number, rHi: number): { A: number; B: number } {
  const ymax = Math.max(1, ...corners.map((c) => Math.abs(c[1])));
  const xmax = Math.max(1, ...corners.map((c) => Math.abs(c[0])));
  let best = { A: xmax * 1.5, B: ymax * 1.5, cost: Infinity };
  for (let i = 0; i <= 80; i++) {
    const B = ymax * 1.005 * Math.pow(6, i / 80);
    let A = xmax;
    for (const [x, y] of corners) {
      const t = 1 - Math.abs(y / B) ** n;
      A = Math.max(A, Math.abs(x) / t ** (1 / n));
    }
    const r = A / B;
    const off = r < rLo ? rLo / r - 1 : r > rHi ? r / rHi - 1 : 0;
    const cost = A * B * (1 + 1.6 * off * off);
    if (cost < best.cost) best = { A, B, cost };
  }
  return { A: best.A, B: best.B };
}

/** Resample a closed polyline to an even step. */
export function resampleClosed(pts: readonly Pt[], step = STEP): Pt[] {
  const ring = [...pts, pts[0]!];
  return resampleOpen(ring, step).slice(0, -1);
}

export function resampleOpen(pts: readonly Pt[], step = STEP): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [pts[0]!];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const L = len(sub(b, a));
    let t = step - carry;
    while (t <= L) {
      out.push(lerp(a, b, t / L));
      t += step;
    }
    carry = L - (t - step);
  }
  const last = pts[pts.length - 1]!;
  if (len(sub(out[out.length - 1]!, last)) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

export function superellipsePts(cx: number, cy: number, A: number, B: number, n: number): Pt[] {
  const N = 360;
  const pts: Pt[] = [];
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    const c = Math.cos(t);
    const s = Math.sin(t);
    pts.push([cx + A * Math.sign(c) * Math.abs(c) ** (2 / n), cy + B * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  return resampleClosed(pts);
}

function quad(p0: Pt, c: Pt, p1: Pt): Pt[] {
  const L = len(sub(c, p0)) + len(sub(p1, c));
  const n = Math.max(4, Math.ceil(L / STEP));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return out;
}

/** Index of the outline point whose direction from the centre is closest to `dir`. */
function nearestDir(pts: readonly Pt[], c: Pt, dir: Pt): number {
  let best = 0;
  let bd = -Infinity;
  pts.forEach((p, i) => {
    const v = norm(sub(p, c));
    const d = v[0] * dir[0] + v[1] * dir[1];
    if (d > bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

export interface TailGeom {
  base: Pt;
  tip: Pt;
}

/**
 * Cut a curved wedge tail into a closed outline (prototype: studies/style_study.py balloon()).
 * The tail leaves the balloon close to the edge normal and bends towards the tip.
 */
export function mergeTail(outline: readonly Pt[], c: Pt, tip: Pt, baseW: number, curved: boolean): Pt[] {
  const N = outline.length;
  const dir = norm(sub(tip, c));
  const i0 = nearestDir(outline, c, dir);
  const p0 = outline[i0]!;
  let iL = i0;
  let iR = i0;
  for (let j = 1; j < N / 4; j++) {
    iL = (i0 - j + N) % N;
    if (len(sub(outline[iL]!, p0)) >= baseW / 2) break;
  }
  for (let j = 1; j < N / 4; j++) {
    iR = (i0 + j) % N;
    if (len(sub(outline[iR]!, p0)) >= baseW / 2) break;
  }
  const PL = outline[iL]!;
  const PR = outline[iR]!;
  const mid = lerp(PL, PR, 0.5);
  const u = norm(sub(tip, mid));
  const L = len(sub(tip, mid));
  // Outward edge normal at the base.
  let nb = perp(norm(sub(PR, PL)));
  if (nb[0] * (p0[0] - c[0]) + nb[1] * (p0[1] - c[1]) < 0) nb = [-nb[0], -nb[1]];
  const v = perp(u);
  const side = nb[0] * v[0] + nb[1] * v[1];
  const bendAmt = curved ? L * (0.06 + 0.12 * Math.min(1, Math.abs(side) * 2)) * (side >= 0 ? 1 : -1) : 0;
  const ctrl = (P: Pt): Pt => add(lerp(P, tip, 0.45), v, bendAmt);
  const left = quad(PL, ctrl(PL), tip);
  const right = quad(tip, ctrl(PR), PR);
  const body: Pt[] = [];
  for (let j = iR; j !== iL; j = (j + 1) % N) body.push(outline[j]!);
  body.push(PL);
  return [...body, ...left.slice(1), ...right.slice(1, -1)];
}

/** Thought cloud: scallops along an ellipse. Returns the dense outline. */
export function cloudPts(cx: number, cy: number, A: number, B: number, bump: number, seed: number): Pt[] {
  const base = superellipsePts(cx, cy, A, B, 2);
  const N = base.length;
  const per = N * STEP;
  const k = Math.max(7, Math.round(per / (bump * 3.2)));
  const rnd = mulberry32(seed);
  const cuts: number[] = [];
  let acc = 0;
  const ws: number[] = [];
  for (let i = 0; i < k; i++) ws.push(0.8 + 0.4 * rnd());
  const sum = ws.reduce((a, b) => a + b, 0);
  const off = rnd() * N;
  for (let i = 0; i < k; i++) {
    cuts.push(Math.floor(off + (acc / sum) * N) % N);
    acc += ws[i]!;
  }
  const out: Pt[] = [];
  for (let i = 0; i < k; i++) {
    const a = base[cuts[i]!]!;
    const b = base[cuts[(i + 1) % k]!]!;
    const chord = len(sub(b, a));
    const m = lerp(a, b, 0.5);
    let nn = perp(norm(sub(b, a)));
    if (nn[0] * (m[0] - cx) + nn[1] * (m[1] - cy) < 0) nn = [-nn[0], -nn[1]];
    const h = Math.min(chord * 0.42, bump * (0.85 + 0.3 * rnd()));
    // A cubic-ish bulge from two quads keeps bumps round rather than pointy.
    const c1 = add(lerp(a, b, 0.0), nn, h * 1.25);
    const c2 = add(lerp(a, b, 1.0), nn, h * 1.25);
    const pts: Pt[] = [];
    const n = Math.max(6, Math.ceil((chord + 2 * h) / STEP));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const u = 1 - t;
      pts.push([
        u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0],
        u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1],
      ]);
    }
    out.push(...pts);
  }
  return out;
}

/** Shout burst: irregular spikes around an ellipse, with one long spike as the tail. */
export function burstPts(cx: number, cy: number, A: number, B: number, spike: number, seed: number, tip: Pt | null): Pt[] {
  const rnd = mulberry32(seed);
  const per = Math.PI * (3 * (A + B) - Math.sqrt((3 * A + B) * (A + 3 * B)));
  const k = Math.max(10, Math.round(per / (spike * 1.15)));
  const verts: Pt[] = [];
  let tipIdx = -1;
  if (tip) {
    const a = Math.atan2((tip[1] - cy) / B, (tip[0] - cx) / A);
    tipIdx = Math.round((((a / (2 * Math.PI)) * k) % k + k) % k);
  }
  for (let i = 0; i < k; i++) {
    const a0 = ((i + (rnd() - 0.5) * 0.25) / k) * 2 * Math.PI;
    const a1 = ((i + 0.5 + (rnd() - 0.5) * 0.3) / k) * 2 * Math.PI;
    const inner = 0.97 + 0.06 * rnd();
    verts.push([cx + A * inner * Math.cos(a0), cy + B * inner * Math.sin(a0)]);
    if (i === tipIdx && tip) {
      verts.push(tip);
      continue;
    }
    const p: Pt = [cx + A * Math.cos(a1), cy + B * Math.sin(a1)];
    const nn = norm([(p[0] - cx) / (A * A), (p[1] - cy) / (B * B)]);
    verts.push(add(p, nn, spike * (0.65 + 0.6 * rnd())));
  }
  const out: Pt[] = [];
  for (let i = 0; i < verts.length; i++) {
    const seg = resampleOpen([verts[i]!, verts[(i + 1) % verts.length]!]);
    out.push(...seg.slice(0, -1));
  }
  return out;
}

export function rectPtsDense(x: number, y: number, w: number, h: number): Pt[] {
  return resampleClosed([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], 4);
}

/** Split a closed outline into dashes (whisper balloons). */
export function dashes(outline: readonly Pt[], dash: number, gap: number): Pt[][] {
  const ring = [...outline, outline[0]!];
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  let s = 0;
  const period = dash + gap;
  for (let i = 0; i < ring.length; i++) {
    if (i > 0) s += len(sub(ring[i]!, ring[i - 1]!));
    const inDash = s % period < dash;
    if (inDash) cur.push(ring[i]!);
    else if (cur.length) {
      if (cur.length >= 2) out.push(cur);
      cur = [];
    }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

export interface BalloonPrimOpts {
  fill: string;
  weight: number;
  seed: number;
  id: string;
}

export function outlinePrim(pts: Pt[], o: BalloonPrimOpts, kind: 'shape' | 'fill' = 'shape'): Prim {
  return prim(kind, pts, { role: o.fill, weight: o.weight, seed: o.seed, presampled: true, smooth: false, closed: true, id: o.id });
}

/**
 * A balloon outline of near-even weight. A pen style draws `shape` prims evenly already. The
 * brush swells on the shadow side, which on a balloon reads as a drop shadow, so for brush styles
 * the ring is built here: an `ink` prim offset outward and a `fill` prim offset inward from the
 * same centreline. Both share a seed and point count, so the Inker's wobble moves them together
 * and the width stays even. A slow seeded pressure change (+-10%) keeps it hand-inked, and the
 * line thins into sharp points (tail tips, spikes) so the inner edge never folds over.
 */
export function outlinePrims(pts: Pt[], o: BalloonPrimOpts & { brush: boolean; lineW: number }, sharp: readonly Pt[] = []): Prim[] {
  if (!o.brush) return [outlinePrim(pts, o)];
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!, q = pts[(i + 1) % n]!;
    area += p[0] * q[1] - q[0] * p[1];
  }
  const flip = area > 0 ? -1 : 1;
  const rnd = mulberry32(o.seed ^ 0x5bd1e995);
  const ph = rnd() * Math.PI * 2;
  const w0 = o.lineW * o.weight * 1.2;
  const outer: Pt[] = [];
  const inner: Pt[] = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    if (i) s += len(sub(p, pts[i - 1]!));
    const a = pts[(i - 1 + n) % n]!, b = pts[(i + 1) % n]!;
    const t = perp(norm(sub(b, a)));
    const nn: Pt = [t[0] * flip, t[1] * flip];
    let w = w0 * (1 + 0.1 * Math.sin(s * 0.045 + ph));
    for (const q of sharp) w *= Math.min(1, 0.25 + len(sub(p, q)) / (w0 * 6));
    outer.push(add(p, nn, w * 0.5));
    inner.push(add(p, nn, -w * 0.5));
  }
  return [
    prim('ink', outer, { weight: o.weight, seed: o.seed, presampled: true, smooth: false, closed: true, id: `${o.id}.ink` }),
    prim('fill', inner, { role: o.fill, weight: o.weight, seed: o.seed, presampled: true, smooth: false, closed: true, id: o.id }),
  ];
}
