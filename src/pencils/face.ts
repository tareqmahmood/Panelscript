import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import type { FaceParams } from './emotions.ts';
import type { Head } from './head.ts';
import { eyeHead, facePt, hp, mapFace, outlinePt, viewToScreen, limbHalf, profileBump } from './head.ts';
import type { Make } from './items.ts';
import type { EyeKit } from './types.ts';
import { clamp } from './space.ts';

/** A feature is hidden when it turns this far from the viewer (cos of its longitude). */
export const FEATURE_MIN_COS = 0.15;

export interface FacePiece {
  prim: ReturnType<Make>;
  /** Head-band rank: draw order among the head's front items. */
  rank: number;
}
export interface FaceOut {
  pieces: FacePiece[];
  mouth: Pt;
  mouthVisible: boolean;
  /** Screen points of visible features, for the Letterer's face box. */
  featurePts: Pt[];
}

/**
 * Port of the prototype's face(), on the head ellipsoid. Features sit at face-plane (u, v)
 * positions (units of r) that wrap onto the head, so their x is r*sin(lon + yaw) and their width
 * scales with cos(lon + yaw). `gaze` is an extra pupil shift (-1..1) from look-at.
 */
export function face(h: Head, e: FaceParams, kit: EyeKit, mk: Make, gaze: Pt = [0, 0]): FaceOut {
  const { r, s } = h;
  const P: FacePiece[] = [];
  const feat: Pt[] = [];
  const add = (prim: ReturnType<Make>, rank: number) => {
    P.push({ prim, rank });
    feat.push(...prim.pts);
  };
  // pupils look toward the facing side as the head turns, plus emotion and gaze shifts
  const turnLook = clamp(Math.abs(Math.sin((h.yaw * Math.PI) / 180)) * 1.5, 0, 1);
  const shx = (e.px * 0.05 * s + 0.03 * s * turnLook + gaze[0] * 0.06) * r;
  const shy = (e.py * 0.07 + gaze[1] * 0.05) * r;

  const eh = eyeHead(h);
  for (const side of [-1, 1] as const) {
    const u = side * 0.36;
    const v = 0.08;
    const ctr = hp(eh, facePt(eh, u, v));
    if (ctr.c < FEATURE_MIN_COS || ctr.d < 0) continue;
    const [cx, cy] = ctr.p;
    const tag = side < 0 ? 'R' : 'L';
    const kx = clamp(ctr.c, 0.35, 1);
    const sx = (x: number) => x * kx;
    const E = (ex: number, ey: number, rx: number, ry: number, n: number, a0 = 0, a1 = 360) =>
      ellipsePts(ex, ey, sx(rx), ry, n, a0, a1);
    if (e.happy > 0.5) {
      add(mk('line', E(cx, cy + 0.07 * r, 0.13 * r, 0.12 * r, 8, 200, 340), `face.eye.${tag}`, { closed: false, weight: 1.1 }), 20);
    } else if (kit === 'oval') {
      const rx = 0.16 * r;
      const ry = 0.21 * r * (1 + 0.2 * e.wide);
      add(mk('shape', E(cx, cy, rx, ry, 20), `face.eye.${tag}`, { role: 'white', weight: 0.75 }), 20);
      const pr = 0.085 * r * (1 - 0.45 * e.wide);
      add(mk('ink', E(cx + shx * 1.4 * kx, cy + shy * 1.2, pr, pr * 1.15, 12), `face.pupil.${tag}`), 21);
      if (e.lid < 0.85) {
        const ycut = cy - ry + 2 * ry * (1 - e.lid) * 0.9;
        const arc = E(cx, cy, rx * 1.12, ry * 1.12, 14, 180, 360).map(([x, y]) => [x, Math.min(y, ycut)] as Pt);
        add(mk('shape', arc, `face.lid.${tag}`, { role: 'skin', weight: 0.85 }), 22);
      }
    } else if (e.wide > 0.5) {
      add(mk('shape', E(cx, cy, 0.15 * r, 0.17 * r, 18), `face.eye.${tag}`, { role: 'white', weight: 0.7 }), 20);
      add(mk('ink', E(cx + shx * 0.5 * kx, cy + shy * 0.5, 0.045 * r, 0.05 * r, 10), `face.pupil.${tag}`), 21);
    } else if (e.lid < 0.8) {
      const ex = cx + shx * kx;
      const ey = cy + shy;
      add(mk('ink', E(ex, ey - 0.02 * r, Math.max(0.085 * r, 0.06 * r / kx), 0.11 * r, 10, 0, 180), `face.eye.${tag}`), 20);
      add(
        mk('line', [[ex - sx(0.14 * r), ey - 0.02 * r], [ex, ey - 0.05 * r], [ex + sx(0.14 * r), ey - 0.02 * r]], `face.lid.${tag}`, {
          closed: false,
          weight: 1.0,
        }),
        21,
      );
    } else {
      // dot eyes stay dots in profile: never thinner than 60%
      const k = Math.max(kx, 0.6) / kx;
      add(mk('ink', E(cx + shx * kx, cy + shy, 0.075 * r * k, 0.12 * r, 12), `face.eye.${tag}`), 20);
    }
    // brows: inner end toward the face centre
    const by = v - 0.33 - e.browH * 0.12;
    const raise = side === s ? e.skew * 0.1 : 0;
    const inner: Pt = [u - side * 0.11, by - e.brow * 0.12 - raise];
    const outer: Pt = [u + side * 0.17, by + e.brow * 0.06 - raise];
    const mid: Pt = [(inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2 - 0.03];
    add(mk('line', mapFace(eh, [outer, mid, inner], false, 0.02), `face.brow.${tag}`, { closed: false, weight: 1.15 }), 23);
  }

  // nose: a small hook toward the facing side; in profile it becomes the outline bump
  const nose = hp(h, facePt(h, 0.07 * s, 0.3));
  if (h.profile < 0.5 && nose.c >= FEATURE_MIN_COS) {
    const nx = 0.07 * s;
    const pts = mapFace(h, [[nx - 0.02 * s, 0.24], [nx + 0.05 * s, 0.3], [nx - 0.03 * s, 0.33]], false, 0.03);
    add(mk('line', pts, 'face.nose', { closed: false, weight: 0.8 }), 24);
  }

  // mouth
  const mx = 0.03 * s;
  const my = 0.54;
  const mctr = hp(eh, facePt(eh, mx, my));
  const mouthVisible = mctr.c >= FEATURE_MIN_COS || (h.profile > 0.3 && mctr.c > -0.3);
  let mouth = mapFace(eh, [[mx, my]], true)[0]!;
  if (mouthVisible && h.profile > 0.5) {
    // profile mouth: a short curve or a wedge cut in from the lip notch
    const at = (v: number, inset: number, dy = 0): Pt => {
      const y = v * r;
      const x = h.s * (limbHalf(h, y) + h.profile * profileBump(h, v) * r - inset * r);
      return viewToScreen(h, [x, y + dy * r, 0]);
    };
    const curl = -e.mc * 0.06 - e.skew * 0.04;
    if (e.mo > 0.15) {
      const open = 0.06 + e.mo * 0.16;
      const pts = [outlinePt(h, my - 0.03, 0.03), at(my + open * 0.35, 0.24 * (1 + 0.4 * e.mw), curl), outlinePt(h, my + open, 0.03)];
      add(mk('shape', pts, 'face.mouth', { role: 'mouth', weight: 1.0, smooth: false }), 25);
    } else {
      add(mk('line', [at(my, 0.0), at(my, 0.1, curl * 0.4), at(my, 0.2 * (1 + 0.4 * e.mw), curl)], 'face.mouth', { closed: false, weight: 1.1 }), 25);
    }
    mouth = outlinePt(h, my + e.mo * 0.08);
  } else if (mouthVisible) {
    const hw = 0.17 * (1 + 0.55 * e.mo) * (1 + 0.5 * e.mw);
    const corner = (side: number): Pt => [mx + side * hw, my - e.mc * 0.05 - (side === s ? e.skew * 0.09 : 0)];
    const top: Pt = [mx, my + e.mc * 0.12];
    let uv: Pt[];
    let closed = false;
    if (e.mo > 0.15) {
      const midY = (corner(1)[1] + top[1]) / 2;
      const bot = top[1] + e.mo * 0.22;
      uv = [corner(-1), top, corner(1), ...ellipsePts(mx, midY, hw * 0.92, bot - midY, 8, 20, 160)];
      closed = true;
    } else uv = [corner(-1), top, corner(1)];
    const pts = mapFace(eh, uv, true, 0.01);
    add(closed ? mk('shape', pts, 'face.mouth', { role: 'mouth', weight: 1.0 }) : mk('line', pts, 'face.mouth', { closed: false, weight: 1.1 }), 25);
    mouth = mapFace(eh, [[mx, my + e.mo * 0.08]], true)[0]!;
  }

  if (e.blush > 0.05) {
    for (const side of [-1, 1] as const) {
      const b = hp(eh, facePt(eh, side * 0.52, 0.32));
      if (b.c < FEATURE_MIN_COS + 0.1 || b.d < 0) continue;
      const k = clamp(b.c, 0.3, 1);
      P.push({
        prim: mk('fill', ellipsePts(b.p[0], b.p[1], 0.13 * r * k, 0.065 * r, 14), `face.blush.${side < 0 ? 'R' : 'L'}`, {
          role: 'blush',
          opacity: 0.65 * Math.min(1, e.blush),
          shade: true,
        }),
        rank: 19,
      });
    }
  }
  return { pieces: P, mouth, mouthVisible, featurePts: feat };
}
