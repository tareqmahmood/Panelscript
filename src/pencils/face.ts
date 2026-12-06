import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import type { FaceParams } from './emotions.ts';
import type { Head } from './head.ts';
import { eyeHead, facePt, hp, mapFace, viewToScreen, limbHalf, profileBump, sph } from './head.ts';
import type { Make } from './items.ts';
import type { EyeKit } from './types.ts';
import { clamp } from './space.ts';

/** A feature is hidden when it turns this far from the viewer (cos of its longitude). */
export const FEATURE_MIN_COS = 0.15;

/** Highest a brow may sit (face-plane v, units of r): just under the hairline of the built-in hair. */
const BROW_TOP = -0.4;
/** Brows draw above hair caps (rank 40) so a fringe never hides them, below the bun and glasses. */
const BROW_RANK = 42;

/** A wavy offset along a mouth line, for `wob`. t in 0..1 along the line. */
const wave = (t: number, amp: number, phase = 0): number => amp * Math.sin(t * Math.PI * 4 + phase) * Math.sin(t * Math.PI);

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

/** Mouth centre height (face-plane v) and open-mouth size; moustaches read this to clear the lip. */
export const MOUTH_V = 0.54;
export function mouthGeom(e: FaceParams): { hw: number; dep: number; ty: number; top: number } {
  const smile = clamp(e.mc, -1, 1);
  const hw = 0.16 * (1 + 0.3 * e.mo) * (1 + 0.5 * e.mw);
  const dep = Math.min((0.06 + 0.17 * e.mo + 0.08 * Math.max(0, e.mo - 0.6)) * (smile < 0 ? 0.9 : 1), hw * 1.4);
  const ty = MOUTH_V - 0.03 - dep * 0.25;
  // highest point of the top lip: an open frown arches up in the middle
  const top = e.mo > 0.15 ? ty + Math.min(0, 0.07 * smile) - 0.01 : MOUTH_V - Math.max(0, e.mc) * 0.05 - Math.abs(e.skew) * 0.09;
  return { hw, dep, ty, top };
}

/**
 * Port of the prototype's face(), on the head ellipsoid. Features sit at face-plane (u, v)
 * positions (units of r) that wrap onto the head, so their x is r*sin(lon + yaw) and their width
 * scales with cos(lon + yaw). `gaze` is an extra pupil shift (-1..1) from look-at.
 */
/**
 * `skin` is the character's skin role (eyelids). `dark` (deep skin tones): ink eye dots get a
 * catchlight and feature lines are a little heavier, so they stay legible against the skin.
 */
export function face(h: Head, e: FaceParams, kit: EyeKit, mk: Make, gaze: Pt = [0, 0], look: { skin?: string; dark?: boolean } = {}): FaceOut {
  const catchlight = !!look.dark;
  const fw = look.dark ? 0.3 : 0;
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
  const browInner: Partial<Record<-1 | 1, Pt>> = {};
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
      add(mk('line', E(cx, cy + 0.07 * r, 0.13 * r, 0.12 * r, 8, 200, 340), `face.eye.${tag}`, { closed: false, weight: 1.1 + fw }), 20);
    } else if (kit === 'oval') {
      const rx = 0.16 * r;
      const ry = 0.21 * r * (1 + 0.2 * e.wide);
      add(mk('shape', E(cx, cy, rx, ry, 20), `face.eye.${tag}`, { role: 'white', weight: 0.75 }), 20);
      const pr = 0.085 * r * (1 - 0.45 * e.wide);
      add(mk('ink', E(cx + shx * 1.4 * kx, cy + shy * 1.2, pr, pr * 1.15, 12), `face.pupil.${tag}`), 21);
      if (e.lid < 0.85) {
        const ycut = cy - ry + 2 * ry * (1 - e.lid) * 0.9;
        const arc = E(cx, cy, rx * 1.12, ry * 1.12, 14, 180, 360).map(([x, y]) => [x, Math.min(y, ycut)] as Pt);
        add(mk('shape', arc, `face.lid.${tag}`, { role: look.skin ?? 'skin', weight: 0.85 }), 22);
      }
    } else if (e.wide > 0.5) {
      // wide eyes grow and the pupils shrink as `wide` goes to 1 (tiny pupils read as horror)
      const g = 1 + 0.5 * (e.wide - 0.5);
      const pk = 1 - 0.85 * (e.wide - 0.5);
      add(mk('shape', E(cx, cy - 0.01 * r, 0.155 * r * g, 0.18 * r * g, 18), `face.eye.${tag}`, { role: 'white', weight: 0.8 }), 20);
      add(mk('ink', E(cx + shx * 0.5 * kx, cy + shy * 0.5, 0.05 * r * pk, 0.055 * r * pk, 10), `face.pupil.${tag}`), 21);
    } else if (e.lid < 0.8) {
      // half-lidded: the lid line slants with the brow (inner end down = cross, up = sad)
      const ex = cx + shx * kx;
      const ey = cy + shy;
      const tilt = e.brow * 0.05 * r;
      const inr = -side; // screen direction of the inner corner, before the turn
      const yIn = ey - 0.035 * r - tilt;
      const yOut = ey - 0.035 * r + tilt;
      add(mk('ink', E(ex, ey - 0.02 * r, Math.max(0.085 * r, 0.06 * r / kx), 0.11 * r, 10, 0, 180), `face.eye.${tag}`), 20);
      const pIn: Pt = [ex + inr * sx(0.15 * r), yIn];
      const pOut: Pt = [ex - inr * sx(0.15 * r), yOut];
      add(mk('line', [pOut, [ex, (yIn + yOut) / 2 - 0.02 * r], pIn], `face.lid.${tag}`, { closed: false, weight: 1.15 + fw }), 21);
    } else {
      // dot eyes stay dots in profile: never thinner than 60%
      const k = Math.max(kx, 0.6) / kx;
      add(mk('ink', E(cx + shx * kx, cy + shy, 0.075 * r * k, 0.12 * r, 12), `face.eye.${tag}`), 20);
      if (catchlight) add(mk('shape', E(cx + shx * kx + 0.025 * r * s, cy + shy - 0.045 * r, 0.032 * r * k, 0.035 * r, 8), `face.eye.${tag}.light`, { role: 'white', weight: 0.01 }), 21);
    }
    // brows: inner end toward the face centre; worried brows also pull together (knit)
    const by = v - 0.33 - e.browH * 0.13;
    const raise = side === s ? e.skew * 0.11 : 0;
    const knit = 0.05 * clamp(e.brow, 0, 1);
    let inner: Pt = [u - side * (0.11 + knit), by - e.brow * 0.16 - raise];
    let outer: Pt = [u + side * 0.17, by + e.brow * 0.08 - raise];
    // Raised brows would disappear under a fringe: keep the highest end below BROW_TOP and keep
    // the slant (the slant is what reads as worried or cross).
    const over = BROW_TOP - Math.min(inner[1], outer[1]);
    if (over > 0) {
      inner = [inner[0], inner[1] + over];
      outer = [outer[0], outer[1] + over];
    }
    const arch = 0.03 + 0.03 * clamp(e.browH, 0, 1) * (1 - clamp(e.brow, 0, 1));
    const mid: Pt = [(inner[0] + outer[0]) / 2, (inner[1] + outer[1]) / 2 - arch];
    const bw = 1.2 + 0.5 * clamp(Math.abs(e.brow), 0, 1) + fw;
    add(mk('line', mapFace(eh, [outer, mid, inner], false, 0.02), `face.brow.${tag}`, { closed: false, weight: bw }), BROW_RANK);
    browInner[side] = inner;
  }
  // furrow (cross) or knit (worried, horrified) lines between the brows, where both brows show
  const between = hp(eh, facePt(eh, 0, -0.3));
  const bR = browInner[-1];
  const bL = browInner[1];
  if (h.profile < 0.5 && between.c > 0.5 && bR && bL) {
    const yTop = Math.min(bR[1], bL[1]);
    if (e.brow < -0.6) {
      const k = clamp((-e.brow - 0.6) / 0.3, 0, 1);
      for (const sd of [-1, 1]) {
        const x = sd * 0.045;
        add(mk('line', mapFace(eh, [[x, yTop - 0.02], [x * 1.3, yTop + 0.09 * k]], false, 0.02), `face.furrow.${sd < 0 ? 'R' : 'L'}`, { closed: false, weight: 0.7 }), BROW_RANK);
      }
    } else if (e.brow > 0.7 && e.browH > 0.2) {
      // a short worry crease above the knit inner ends
      const k = clamp((e.brow - 0.7) / 0.3, 0, 1) * clamp(e.browH, 0, 1);
      if (k > 0.25) {
        const y = yTop - 0.06;
        add(mk('line', mapFace(eh, [[-0.07, y + 0.015], [0, y - 0.005], [0.07, y + 0.015]], false, 0.02), 'face.crease', { closed: false, weight: 0.6 }), BROW_RANK);
      }
    }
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
  const my = MOUTH_V;
  const mctr = hp(eh, facePt(eh, mx, my));
  const mouthVisible = mctr.c >= FEATURE_MIN_COS || (h.profile > 0.3 && mctr.c > -0.3);
  let mouth = mapFace(eh, [[mx, my]], true)[0]!;
  // open mouth geometry (face-plane units of r): a D wider than deep, sitting inside the face
  const smile = clamp(e.mc, -1, 1);
  const open = e.mo > 0.15;
  const { hw, dep, ty } = mouthGeom(e);
  if (mouthVisible && h.profile > 0.5) {
    // profile: a short curve from the lip notch, or a rounded D lying on its side just inside it
    const at = (v: number, inset: number, dy = 0): Pt => {
      const y = v * r;
      const x = h.s * (limbHalf(h, y) + h.profile * profileBump(h, v) * r - inset * r);
      return viewToScreen(h, [x, y + dy * r, 0]);
    };
    const curl = -smile * 0.05 - e.skew * 0.04;
    if (open) {
      const d = dep * (0.8 + 0.25 * Math.max(0, e.mo - 0.5));
      const reach = (0.17 + 0.06 * Math.max(0, e.mo - 0.5)) * (1 + 0.3 * e.mw);
      const pts: Pt[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = (i / 10) * Math.PI;
        const v = ty + d / 2 - (d / 2) * Math.cos(t);
        pts.push(at(v, 0.04 + reach * Math.sin(t), curl * Math.sin(t) * 0.5));
      }
      add(mk('shape', pts, 'face.mouth', { role: 'mouth', weight: 1.0 }), 25);
      if (smile > 0.3 && e.mo > 0.4) {
        const tg = [at(ty + d * 0.98, 0.06), at(ty + d * 0.8, 0.1), at(ty + d * 0.9, 0.15)];
        add(mk('shape', tg, 'face.tongue', { role: 'blush', weight: 0.6 }), 26);
      }
      mouth = at(ty + d / 2, 0);
    } else {
      add(mk('line', [at(my, -0.01), at(my, 0.08, curl * 0.4), at(my, 0.15 * (1 + 0.4 * e.mw), curl)], 'face.mouth', { closed: false, weight: 1.1 + fw }), 25);
      mouth = at(my, 0);
    }
  } else if (mouthVisible) {
    const lift = (side: number) => (side === s ? e.skew * 0.08 : 0);
    const grimace = open && e.wob * (1 - Math.abs(smile)) > 0.3;
    if (grimace) {
      // clenched-teeth grimace: wide, shallow, wavy lips, teeth showing
      const gw = 0.24 * (1 + 0.15 * e.mo) * (1 + 0.3 * e.mw);
      const gd = 0.08 + 0.1 * e.mo;
      const amp = 0.02 * e.wob;
      const top = my - 0.04 - smile * 0.02;
      const n = 12;
      const uv: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = mx - gw + 2 * gw * t;
        uv.push([x, top - lift(x < mx ? -1 : 1) + wave(t, amp) - smile * 0.04 * Math.sin(t * Math.PI)]);
      }
      for (let i = n - 1; i >= 1; i--) {
        const t = i / n;
        const x = mx - gw + 2 * gw * t;
        uv.push([x, top + gd * Math.pow(Math.sin(t * Math.PI), 0.35) + wave(t, amp, 1.3)]);
      }
      add(mk('shape', mapFace(eh, uv, true, 0.01), 'face.mouth', { role: 'white', weight: 1.0 }), 25);
      const midY = top + gd * 0.45;
      const teeth: Pt[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = 0.06 + (0.88 * i) / 8;
        teeth.push([mx - gw + 2 * gw * t, midY + wave(t, amp * 0.7, 0.6)]);
      }
      add(mk('line', mapFace(eh, teeth, true, 0.01), 'face.teeth', { closed: false, weight: 0.6 }), 26);
      for (const [i, t] of [0.3, 0.5, 0.7].entries()) {
        const x = mx - gw + 2 * gw * t;
        const span = gd * Math.pow(Math.sin(t * Math.PI), 0.35);
        add(mk('line', mapFace(eh, [[x, top + wave(t, amp) + span * 0.12], [x, top + span * 0.88 + wave(t, amp, 1.3)]], true, 0.01), `face.tooth.${i}`, { closed: false, weight: 0.5, smooth: false }), 26);
      }
      mouth = mapFace(eh, [[mx, midY]], true)[0]!;
    } else if (open) {
      const cy = (side: number) => ty - smile * 0.03 - lift(side);
      const topMid = ty + (smile > 0 ? 0.03 : 0.07) * smile;
      const uv: Pt[] = [[mx - hw, cy(-1)], [mx - hw * 0.5, (cy(-1) + topMid) / 2 + (topMid - ty) * 0.3], [mx, topMid], [mx + hw * 0.5, (cy(1) + topMid) / 2 + (topMid - ty) * 0.3], [mx + hw, cy(1)]];
      // bottom: a round arc from the right corner back to the left
      for (let i = 1; i < 12; i++) {
        const t = (i / 12) * Math.PI;
        const base = cy(1) + (cy(-1) - cy(1)) * (i / 12);
        uv.push([mx + hw * Math.cos(t), base + dep * Math.sin(t)]);
      }
      add(mk('shape', mapFace(eh, uv, true, 0.01), 'face.mouth', { role: 'mouth', weight: 1.0 }), 25);
      if (smile > 0.3 && e.mo > 0.4) {
        const bot = (cy(1) + cy(-1)) / 2 + dep;
        const tongue = ellipsePts(mx + 0.02 * s, bot - dep * 0.12, hw * 0.5, dep * 0.32, 10, 180, 360);
        add(mk('shape', mapFace(eh, tongue, true, 0.01), 'face.tongue', { role: 'blush', weight: 0.6 }), 26);
      } else if (smile < -0.2 && e.mo > 0.4) {
        const k = dep * 0.22;
        const teeth: Pt[] = [[mx - hw * 0.72, cy(-1) + k * 0.6], [mx, topMid + k], [mx + hw * 0.72, cy(1) + k * 0.6]];
        add(mk('line', mapFace(eh, teeth, true, 0.01), 'face.teeth', { closed: false, weight: 0.6 }), 26);
      }
      mouth = mapFace(eh, [[mx, ty + dep * 0.5]], true)[0]!;
    } else {
      const hwc = 0.17 * (1 + 0.5 * e.mw);
      const corner = (side: number): Pt => [mx + side * hwc, my - e.mc * 0.05 - lift(side) * 1.1];
      let uv: Pt[] = [corner(-1), [mx, my + e.mc * 0.12], corner(1)];
      if (e.wob > 0.15) {
        // a wobbly mouth line: the same curve, sampled with a small wave
        const [a, b, c] = uv as [Pt, Pt, Pt];
        uv = [];
        for (let i = 0; i <= 10; i++) {
          const t = i / 10;
          const q = (1 - t) * (1 - t);
          const x = q * a[0] + 2 * (1 - t) * t * b[0] + t * t * c[0];
          const y = q * a[1] + 2 * (1 - t) * t * b[1] + t * t * c[1];
          uv.push([x, y + wave(t, 0.025 * e.wob)]);
        }
      }
      add(mk('line', mapFace(eh, uv, true, 0.01), 'face.mouth', { closed: false, weight: 1.1 + fw }), 25);
      mouth = mapFace(eh, [[mx, my]], true)[0]!;
    }
  }

  if (e.sweat > 0.15 && Math.abs(h.yaw) < 120) {
    // sweat drops at the temple on the side turned away from the facing side (front: screen left)
    const n = e.sweat > 0.6 ? 2 : 1;
    // view-space angle: the far temple from the front, the forehead in profile
    for (let i = 0; i < n; i++) {
      const phi = s * (-64 + 112 * h.profile + i * 8);
      const q = hp(h, sph(h, phi - h.yaw, 20 + 26 * h.profile - i * 24, 1.03 + i * 0.06));
      const sz = r * (0.11 + 0.05 * e.sweat) * (i ? 0.75 : 1);
      const [x, y] = q.p;
      const pts: Pt[] = [[x, y - sz * 1.7]];
      for (let k = 0; k <= 10; k++) {
        const t = Math.PI * (-0.15 + (1.3 * k) / 10);
        pts.push([x + sz * 0.62 * Math.cos(t), y + sz * 0.62 * Math.sin(t)]);
      }
      P.push({ prim: mk('shape', pts, `face.sweat.${i}`, { role: 'white', weight: 0.7 }), rank: 48 });
    }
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
