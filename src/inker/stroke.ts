import type { Pt } from '../core/geom.ts';
import { add, len, norm, perp, sub } from '../core/geom.ts';
import { mulberry32 } from '../core/prng.ts';

const TAU = Math.PI * 2;

/** Catmull-Rom through the points, resampled about every `step` px. */
export function catmull(pts: readonly Pt[], closed: boolean, step = 2): Pt[] {
  const n = pts.length;
  if (n < 3) return linear(pts, closed, step);
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = closed || i > 0 ? pts[(i - 1 + n) % n]! : pts[0]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = closed || i + 2 < n ? pts[(i + 2) % n]! : p2;
    const m = Math.max(1, Math.floor(len(sub(p2, p1)) / step));
    for (let j = 0; j < m; j++) {
      const t = j / m;
      const t2 = t * t;
      const t3 = t2 * t;
      const c = (k: 0 | 1): number =>
        0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([c(0), c(1)]);
    }
  }
  if (!closed) out.push(pts[n - 1]!);
  return out;
}

/** Straight segments resampled about every `step` px (so wobble has points to move). */
export function linear(pts: readonly Pt[], closed: boolean, step = 2): Pt[] {
  const n = pts.length;
  if (n < 2) return pts.slice();
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const m = Math.max(1, Math.floor(len(sub(p2, p1)) / step));
    for (let j = 0; j < m; j++) {
      const t = j / m;
      out.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]);
    }
  }
  if (!closed) out.push(pts[n - 1]!);
  return out;
}

export function arclen(pts: readonly Pt[]): number[] {
  const out = [0];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    s += len(sub(pts[i]!, pts[i - 1]!));
    out.push(s);
  }
  return out;
}

/**
 * Seeded low-frequency wobble: two sines per axis. `freq` is the main frequency in cycles per
 * 100px. On closed paths both frequencies are rounded to whole cycles so the seam meets.
 */
export function wobble(pts: readonly Pt[], amp: number, freq: number, seed: number, closed: boolean): Pt[] {
  if (amp <= 0 || pts.length < 2) return pts.slice();
  const rng = mulberry32(seed);
  const u = (a: number, b: number): number => a + (b - a) * rng();
  const s = arclen(pts);
  const total = s[s.length - 1]! + (closed ? len(sub(pts[0]!, pts[pts.length - 1]!)) : 0);
  const base = (freq * TAU) / 100;
  let fr = [base * u(0.72, 1.28), base * 3.3 * u(0.85, 1.15)];
  if (closed && total > 0) fr = fr.map((f) => (TAU * Math.max(1, Math.round((total * f) / TAU))) / total);
  const ph = [u(0, TAU), u(0, TAU), u(0, TAU), u(0, TAU)];
  const [f0, f1] = fr as [number, number];
  return pts.map((p, i) => {
    const si = s[i]!;
    return [
      p[0] + amp * (0.7 * Math.sin(si * f0 + ph[0]!) + 0.3 * Math.sin(si * f1 + ph[1]!)),
      p[1] + amp * (0.7 * Math.sin(si * f0 + ph[2]!) + 0.3 * Math.sin(si * f1 + ph[3]!)),
    ] as const;
  });
}

function normals(pts: readonly Pt[], closed: boolean): Pt[] {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = closed || i > 0 ? pts[(i - 1 + n) % n]! : p;
    const b = closed || i < n - 1 ? pts[(i + 1) % n]! : p;
    return perp(norm(sub(b, a)));
  });
}

export function signedArea(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

/** Open brush stroke as one filled polygon: tapers at both ends, slow seeded pressure swell. */
export function brushOpen(pts: readonly Pt[], w: number, taper: number, seed: number): Pt[] {
  const ph = mulberry32(seed)() * TAU;
  const s = arclen(pts);
  const total = s[s.length - 1]! || 1;
  const nn = normals(pts, false);
  const L: Pt[] = [];
  const R: Pt[] = [];
  pts.forEach((p, i) => {
    const si = s[i]!;
    const t = si / total;
    const tp = total > 12 && taper > 0 ? Math.min(1, t / taper, (1 - t) / taper) : 1;
    const wi = w * (0.3 + 0.7 * Math.max(0, tp) ** 0.8) * (0.85 + 0.3 * Math.sin(si * 0.06 + ph));
    L.push(add(p, nn[i]!, wi / 2));
    R.push(add(p, nn[i]!, -wi / 2));
  });
  return [...L, ...R.reverse()];
}

/**
 * Closed brush outline as an outer and an inner ring (fill with evenodd). The weight swells on
 * the shadow side (light from the top-left) like a dipped brush; `contrast` sets how much.
 */
export function brushClosed(pts: readonly Pt[], w: number, contrast: number, seed: number): [Pt[], Pt[]] {
  const ph = mulberry32(seed)() * TAU;
  const s = arclen(pts);
  const total = s[s.length - 1]! + len(sub(pts[0]!, pts[pts.length - 1]!));
  const k = (TAU * Math.max(1, Math.round((total * 0.05) / TAU))) / Math.max(total, 1);
  const flip = signedArea(pts) > 0 ? -1 : 1; // normals point outward
  const base = 1 - (0.4 / 0.75) * contrast; // contrast 0.75 reproduces the prototype (0.6 + 0.75 * shadow)
  const nn = normals(pts, true);
  const O: Pt[] = [];
  const I: Pt[] = [];
  pts.forEach((p, i) => {
    const n: Pt = [nn[i]![0] * flip, nn[i]![1] * flip];
    const shadow = Math.max(0, n[0] * 0.55 + n[1] * 0.83);
    const wi = w * (base + contrast * shadow) * (0.88 + 0.24 * Math.sin(s[i]! * k + ph));
    O.push(add(p, n, wi * 0.55));
    I.push(add(p, n, -wi * 0.45));
  });
  return [O, I.reverse()];
}

/** Format tenths (an integer) as a decimal string with one decimal at most. */
function tenths(t: number): string {
  const a = Math.abs(t);
  const i = Math.floor(a / 10);
  const s = a % 10 ? `${i || ''}.${a % 10}` : `${i}`;
  return t < 0 ? `-${s}` : s;
}

/** Separator needed before `s` given the previous number `prev` ('-' and '.' delimit on their own). */
const sep = (prev: string, s: string): string => (s[0] === '-' || (s[0] === '.' && prev.includes('.')) ? s : ` ${s}`);

/**
 * Compact path data, 1-decimal precision: absolute moveto, then relative linetos computed from
 * already-rounded absolute coordinates (so rounding never drifts). Deterministic.
 */
export function pathD(pts: readonly Pt[], closed: boolean): string {
  if (!pts.length) return '';
  let px = Math.round(pts[0]![0] * 10);
  let py = Math.round(pts[0]![1] * 10);
  const sx = tenths(px);
  let last = tenths(py);
  let d = `M${sx}${sep(sx, last)}l`;
  let any = false;
  for (let i = 1; i < pts.length; i++) {
    const x = Math.round(pts[i]![0] * 10);
    const y = Math.round(pts[i]![1] * 10);
    if (x === px && y === py) continue;
    const dx = tenths(x - px);
    const dy = tenths(y - py);
    d += (any ? sep(last, dx) : dx) + sep(dx, dy);
    last = dy;
    any = true;
    px = x;
    py = y;
  }
  if (!any) d = d.slice(0, -1);
  return d + (closed ? 'z' : '');
}

/** Number formatting for attributes: 1 decimal, no trailing .0, no -0. */
export function fmt(v: number): string {
  return tenths(Math.round(v * 10));
}
