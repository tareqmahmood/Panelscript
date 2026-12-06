export type Pt = readonly [number, number];

/** Rig angle in degrees: 0 = straight down, 90 = toward +x, 180 = straight up (SVG y-down). */
export const vec = (a: number): Pt => {
  const r = (a * Math.PI) / 180;
  return [Math.sin(r), Math.cos(r)];
};
export const add = (p: Pt, q: Pt, k = 1): Pt => [p[0] + q[0] * k, p[1] + q[1] * k];
export const sub = (p: Pt, q: Pt): Pt => [p[0] - q[0], p[1] - q[1]];
export const len = (v: Pt): number => Math.hypot(v[0], v[1]);
export const norm = (v: Pt): Pt => {
  const l = len(v) || 1;
  return [v[0] / l, v[1] / l];
};
export const perp = (v: Pt): Pt => [-v[1], v[0]];
export const lerp = (p: Pt, q: Pt, t: number): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
/** Rig angle from p toward q. */
export const angleTo = (p: Pt, q: Pt): number => (Math.atan2(q[0] - p[0], q[1] - p[1]) * 180) / Math.PI;

/** Points on an ellipse; angles in degrees, standard SVG orientation (0 = +x, 90 = down). */
export function ellipsePts(cx: number, cy: number, rx: number, ry: number, n = 32, a0 = 0, a1 = 360): Pt[] {
  const full = a1 - a0 >= 360;
  const m = full ? n : n + 1;
  const out: Pt[] = [];
  for (let i = 0; i < m; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}
export const rectPts = (x: number, y: number, w: number, h: number): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** Closed outline around a polyline with round caps: how limbs are drawn. */
export function tube(pts: readonly Pt[], w: number, ncap = 8): Pt[] {
  const h = w / 2;
  const n = pts.length;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    let d: Pt;
    let k = 1;
    if (i === 0) d = norm(sub(pts[1]!, p));
    else if (i === n - 1) d = norm(sub(p, pts[i - 1]!));
    else {
      const d1 = norm(sub(p, pts[i - 1]!));
      d = norm(add(d1, norm(sub(pts[i + 1]!, p))));
      k = 1 / Math.max(d1[0] * d[0] + d1[1] * d[1], 0.6);
    }
    const nn = perp(d);
    left.push(add(p, nn, h * k));
    right.push(add(p, nn, -h * k));
  }
  const cap = (c: Pt, d: Pt, start: boolean): Pt[] => {
    const a = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
    const out: Pt[] = [];
    for (let j = 1; j < ncap; j++) {
      const th = ((start ? a - 90 : a + 90) - (180 * j) / ncap) * (Math.PI / 180);
      out.push([c[0] + h * Math.cos(th), c[1] + h * Math.sin(th)]);
    }
    return out;
  };
  const dEnd = norm(sub(pts[n - 1]!, pts[n - 2]!));
  const dStart = norm(sub(pts[1]!, pts[0]!));
  return [...left, ...cap(pts[n - 1]!, dEnd, false), ...right.reverse(), ...cap(pts[0]!, dStart, true)];
}
