import type { Pt } from '../core/geom.ts';
import type { Vec3 } from './types.ts';
import { D2R, clamp, rotX, rotY, rotZ, smoothstep, wrap180 } from './space.ts';

/**
 * The head is an ellipsoid (rx = rz = r, ry = r * aspect) with its own yaw (body yaw + head yaw),
 * pitch (nod) and roll (screen tilt). Head-local coordinates: x lateral (+ = character's left),
 * y down, z out of the face. Everything on the head (features, hair, beard, ears, glasses) is a
 * 3D point in this frame, so it projects at any yaw.
 */
export interface Head {
  cx: number;
  cy: number;
  r: number;
  ry: number;
  /** Display yaw (degrees) used for the skull, hair, ears, nose and mouth. */
  yaw: number;
  /**
   * Yaw for eyes, brows, blush and glasses. Near profile it lags the head (90 -> 64) so the eye
   * sits inside the face instead of on its edge, the usual cartoon cheat.
   */
  eyeYaw: number;
  pitch: number;
  roll: number;
  /** Facing side on screen: +1 = face toward screen right. */
  s: 1 | -1;
  /** 0..1, how much the outline shows the profile silhouette (nose bump, lip notch, chin). */
  profile: number;
}

/**
 * Cartoon 3/4 views read better with features a little less turned than a true sphere would
 * give (the face is flatter than the skull). 45 -> 35, 90 -> 90, 135 -> 145; symmetric.
 */
export const displayYaw = (yaw: number): number => yaw - 10 * Math.sin(2 * yaw * D2R);

export function makeHead(cx: number, cy: number, r: number, aspect: number, yaw: number, pitch: number, roll: number): Head {
  const y = wrap180(displayYaw(yaw));
  const sn = Math.sin(y * D2R);
  const s: 1 | -1 = sn < -1e-9 ? -1 : 1;
  const as = Math.abs(sn);
  const profile = Math.abs(y) <= 90 ? smoothstep(0.8, 0.985, as) : smoothstep(0.93, 1.0, as);
  const near90 = Math.max(0, 1 - Math.abs(Math.abs(y) - 90) / 45);
  const eyeYaw = y - Math.sign(y) * 20 * near90 * near90;
  return { cx, cy, r, ry: r * aspect, yaw: y, eyeYaw, pitch, roll, s, profile };
}

/** The same head, seen with the eye yaw (for eyes, brows, blush, glasses). */
export const eyeHead = (h: Head): Head => ({ ...h, yaw: h.eyeYaw });



/** Head-local -> view space (before roll and translation). */
export const toView = (h: Head, p: Vec3): Vec3 => rotY(rotX(p, h.pitch), h.yaw);

/** View space -> screen. */
export function viewToScreen(h: Head, v: Vec3): Pt {
  const q = rotZ(v, h.roll);
  return [h.cx + q[0], h.cy + q[1]];
}

export interface HP {
  p: Pt;
  d: number;
  /** cos of the angle between the surface point and the view direction, around the vertical axis. */
  c: number;
}
export function hp(h: Head, local: Vec3): HP {
  const v = toView(h, local);
  return { p: viewToScreen(h, v), d: v[2], c: v[2] / (Math.hypot(v[0], v[2]) || 1) };
}

/** Point on the head ellipsoid (scaled by k) at longitude/latitude in degrees (lat + = up). */
export function sph(h: Head, lon: number, lat: number, k = 1): Vec3 {
  const cl = Math.cos(lat * D2R);
  return [k * h.r * cl * Math.sin(lon * D2R), -k * h.ry * Math.sin(lat * D2R), k * h.r * cl * Math.cos(lon * D2R)];
}

/** Face-plane coordinates (u, v in units of r, as in the prototype's face()) wrapped onto the head. */
export function facePt(h: Head, u: number, v: number, lift = 0): Vec3 {
  // the face is flatter than the skull vertically, so low features don't shear when turning
  const vy = (v * h.r) / h.ry;
  const z = h.r * Math.sqrt(Math.max(0.02, 1 - u * u - 0.35 * vy * vy)) + lift * h.r;
  return [u * h.r, v * h.r, z];
}

const g = (v: number, m: number, w: number) => Math.exp(-(((v - m) / w) ** 2));

/** Profile bump (in r units) outward on the facing side at view-space height v = y / r. */
export function profileBump(h: Head, v: number): number {
  const sh = Math.sin(h.pitch * D2R) * 0.9;
  const q = v - sh;
  return 0.2 * g(q, 0.28, 0.08) + 0.025 * g(q, 0.46, 0.05) - 0.035 * g(q, 0.54, 0.03) + 0.045 * g(q, 0.75, 0.1);
}

/** Half width of the head silhouette at view-space y (px). */
export const limbHalf = (h: Head, y: number): number => h.r * Math.sqrt(Math.max(0, 1 - (y / h.ry) ** 2));

/** Head outline: ellipse plus profile silhouette (nose bump, lip notch, chin) on the facing side. */
export function headOutline(h: Head, n = 96): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI;
    let x = h.r * Math.cos(t);
    const y = h.ry * Math.sin(t);
    if (h.profile > 0 && x * h.s > 0) x += h.s * h.profile * profileBump(h, y / h.r) * h.r;
    out.push(viewToScreen(h, [x, y, 0]));
  }
  return out;
}

/**
 * Map face-plane points to the screen. Points that turn behind the head are pulled onto the
 * silhouette (with the profile bump), so a mouth in profile becomes half a curve ending at the
 * outline, at the lip notch.
 */
export function mapFace(h: Head, uv: readonly Pt[], clampToOutline: boolean, lift = 0): Pt[] {
  return uv.map(([u, v]) => {
    const vv = toView(h, facePt(h, u, v, lift));
    let x = vv[0];
    const y = vv[1];
    if (clampToOutline) {
      const side = Math.sign(x) || h.s;
      const edge = limbHalf(h, y) + (side === h.s ? h.profile * profileBump(h, y / h.r) * h.r : 0);
      if (vv[2] < 0) x = side * edge * 0.985;
      else if (side === h.s && h.profile > 0) {
        const c = vv[2] / (Math.hypot(vv[0], vv[2]) || 1);
        x += side * h.profile * profileBump(h, y / h.r) * h.r * (1 - clamp(c / 0.5, 0, 1));
        if (Math.abs(x) > edge) x = side * edge * 0.985;
      }
    }
    return viewToScreen(h, [x, y, vv[2]]);
  });
}

// ---------------------------------------------------------------- surface patches

/**
 * A region of the head surface in (lon, lat): `lon` range ('full' = all the way round) and an edge
 * curve; 'above' = lat >= edge (hair cap, pole at +90), 'below' = lat <= edge (beard, pole -90).
 * The edge is piecewise-linear through control points (lon ascending).
 */
export interface Patch {
  lon: 'full' | [number, number];
  edge: readonly (readonly [number, number])[];
  side: 'above' | 'below';
  scale: number;
  /** Tufts on the silhouette edges: radius += amp * zigzag(lat / period). */
  tuft?: { amp: number; period: number };
  /** Where the patch stops instead of the pole (a band: a balding fringe from the temples to the nape). */
  pole?: number;
}

export function edgeLat(edge: Patch['edge'], lon: number): number {
  const L = wrap180(lon);
  const n = edge.length;
  if (L <= edge[0]![0]) return edge[0]![1];
  for (let i = 1; i < n; i++) {
    const [x1, y1] = edge[i]!;
    if (L <= x1) {
      const [x0, y0] = edge[i - 1]!;
      return y0 + ((y1 - y0) * (L - x0)) / (x1 - x0 || 1);
    }
  }
  return edge[n - 1]![1];
}

const zig = (t: number) => 1 - 2 * Math.abs(((t % 1) + 1) % 1 - 0.5) * 2;

/**
 * Project the patch's part on the near hemisphere ('front') or the far one ('back'), as closed
 * screen polygons (empty if none of it is on that side).
 */
export function projectPatch(h: Head, pt: Patch, half: 'front' | 'back'): Pt[][] {
  const w0 = half === 'front' ? -90 : 90;
  const w1 = w0 + 180;
  const pole = pt.pole ?? (pt.side === 'above' ? 90 : -90);
  // intervals in phi = lon + yaw space
  const pieces: [number, number][] = [];
  if (pt.lon === 'full') pieces.push([w0, w1]);
  else {
    for (const k of [-360, 0, 360]) {
      const a = pt.lon[0] + h.yaw + k;
      const b = pt.lon[1] + h.yaw + k;
      const p = Math.max(a, w0);
      const q = Math.min(b, w1);
      if (q - p > 0.5) pieces.push([p, q]);
    }
  }
  const out: Pt[][] = [];
  for (const [p, q] of pieces) {
    const pts: Pt[] = [];
    const lonOf = (phi: number) => phi - h.yaw;
    const step = 3;
    const nE = Math.max(2, Math.ceil((q - p) / step));
    // edge: include control points exactly so zigzags keep their tips
    const phis: number[] = [];
    for (let i = 0; i <= nE; i++) phis.push(p + ((q - p) * i) / nE);
    for (const [cl] of pt.edge) {
      for (const k of [-360, 0, 360]) {
        const phi = cl + h.yaw + k;
        if (phi > p && phi < q) phis.push(phi);
      }
    }
    phis.sort((x, y) => x - y);
    for (const phi of phis) pts.push(hp(h, sph(h, lonOf(phi), edgeLat(pt.edge, lonOf(phi)), pt.scale)).p);
    const side = (phi: number, up: boolean) => {
      const l0 = edgeLat(pt.edge, lonOf(phi));
      const n = Math.max(2, Math.ceil(Math.abs(pole - l0) / 5));
      for (let i = 1; i <= n; i++) {
        const t = up ? i / n : 1 - i / n;
        if (!up && i === n) break;
        const lat = l0 + (pole - l0) * t;
        let k = pt.scale;
        if (pt.tuft && Math.abs(lat) < 88) k += pt.tuft.amp * zig(lat / pt.tuft.period + phi / 97);
        pts.push(hp(h, sph(h, lonOf(phi), lat, k)).p);
      }
    };
    side(q, true);
    side(p, false);
    out.push(pts);
  }
  return out;
}

/** Screen point on the profile silhouette (facing side) at face-plane height v. */
export function outlinePt(h: Head, v: number, out = 0): Pt {
  const y = v * h.r;
  const x = h.s * (limbHalf(h, y) + (h.profile * profileBump(h, v) + out) * h.r);
  return viewToScreen(h, [x, y, 0]);
}
