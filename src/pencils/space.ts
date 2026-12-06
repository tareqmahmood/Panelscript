import type { Pt } from '../core/geom.ts';
import type { Vec3 } from './types.ts';

export const D2R = Math.PI / 180;
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const v3 = (x: number, y: number, z: number): Vec3 => [x, y, z];
export const vadd = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const vsub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vscale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const vlen = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const vnorm = (a: Vec3): Vec3 => vscale(a, 1 / (vlen(a) || 1));

/** Rotate about the vertical axis. Positive yaw turns the character's front toward screen right. */
export function rotY(p: Vec3, yawDeg: number): Vec3 {
  const c = Math.cos(yawDeg * D2R);
  const s = Math.sin(yawDeg * D2R);
  return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c];
}

/** Rotate about the lateral axis. Positive pitch tips the front downward (nodding). */
export function rotX(p: Vec3, pitchDeg: number): Vec3 {
  const c = Math.cos(pitchDeg * D2R);
  const s = Math.sin(pitchDeg * D2R);
  return [p[0], p[1] * c + p[2] * s, -p[1] * s + p[2] * c];
}

/** Rotate about the view axis (screen-plane roll), positive = clockwise on screen (y down). */
export function rotZ(p: Vec3, deg: number): Vec3 {
  const c = Math.cos(deg * D2R);
  const s = Math.sin(deg * D2R);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
}

/** Orthographic projection: screen point and depth (bigger = nearer the viewer). */
export interface Proj {
  p: Pt;
  d: number;
}
export function project(world: Vec3, yawDeg: number): Proj {
  const r = rotY(world, yawDeg);
  return { p: [r[0], r[1]], d: r[2] };
}

/** Convex hull (monotone chain), counter-clockwise. */
export function hull(points: readonly Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Projected outline of an axis-aligned ellipsoid (in the body frame) at a yaw. */
export function ellipsoidOutline(c: Vec3, ax: Vec3, yawDeg: number, rotate: (v: Vec3) => Vec3 = (v) => v): { pts: Pt[]; d: number } {
  const pts: Pt[] = [];
  for (let i = 0; i < 16; i++) {
    const lon = (i / 16) * 2 * Math.PI;
    for (let j = -3; j <= 3; j++) {
      const lat = (j / 3.5) * (Math.PI / 2);
      const local: Vec3 = [ax[0] * Math.cos(lat) * Math.sin(lon), ax[1] * Math.sin(lat), ax[2] * Math.cos(lat) * Math.cos(lon)];
      pts.push(project(vadd(c, rotate(local)), yawDeg).p);
    }
  }
  return { pts: hull(pts), d: project(c, yawDeg).d };
}

/** Normalise degrees to (-180, 180]. */
export function wrap180(a: number): number {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}
