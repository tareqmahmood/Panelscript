import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import type { Head, Patch } from './head.ts';
import { eyeHead, facePt, hp, limbHalf, mapFace, profileBump, projectPatch, sph, toView, viewToScreen } from './head.ts';
import type { Item, Make } from './items.ts';
import { BAND } from './items.ts';
import type { Vec3 } from './types.ts';
import { project, hull, clamp } from './space.ts';
import { FEATURE_MIN_COS, mouthGeom } from './face.ts';
import type { HeadCtx, HeadPiece, PartDef } from './part-kit.ts';
import { patchPieces } from './part-kit.ts';
import { HAIR } from './hair.ts';
import { CLOTHES } from './clothes.ts';
export type { HeadCtx, HeadPiece, BodyCtx, PartDef } from './part-kit.ts';

// Hairlines as (lon, lat) control points, drawn for the canonical right-facing character
// (lon + = the character's left side). Mirroring flips the sweep for left-facing views.
const BUN_EDGE: Patch['edge'] = [
  [-180, -42], [-152, -36], [-130, -16], [-112, 4], [-96, 16], [-74, 22], [-46, 26], [-16, 25], [13, 28], [40, 25], [74, 22], [96, 16], [112, 4], [130, -16], [152, -36], [180, -42],
];
const SHAGGY_EDGE: Patch['edge'] = [
  [-180, -44], [-162, -54], [-144, -42], [-126, -52], [-108, -10], [-92, 0], [-76, 10], [-57, 15], [-43, 29], [-22.5, 20], [-8, 31], [7, 19], [24, 27], [37, 13], [57, 19], [76, 10], [92, 0], [108, -10], [126, -52], [144, -42], [162, -54], [180, -44],
];
const BEARD_EDGE: Patch['edge'] = [
  [-106, 4], [-92, -2], [-78, -16], [-60, -28], [-40, -33], [-24, -38], [-12, -44], [0, -46], [12, -44], [24, -38], [40, -33], [60, -28], [78, -16], [92, -2], [106, 4],
];

/**
 * A moustache: a face-plane shape wrapped on the head, under the nose. It never covers the
 * mouth: when the mouth opens (or smirks) it lifts and thins so the top lip stays visible, in
 * profile too (the old nit where Rex's open mouth vanished under it).
 */
const MOUSTACHE: Record<string, { top: Pt[]; bot: Pt[] }> = {
  // outer tip -> centre, right half (u < 0); mirrored for the left
  scruffy: { top: [[-0.32, 0.52], [-0.22, 0.4], [-0.06, 0.37], [0, 0.39]], bot: [[-0.18, 0.46], [0, 0.455]] },
  // a full, rounded "chevron" with tips at the mouth corners
  full: { top: [[-0.3, 0.5], [-0.24, 0.4], [-0.1, 0.355], [0, 0.375]], bot: [[-0.2, 0.47], [-0.08, 0.455], [0, 0.465]] },
};
/** Beards and moustaches take the hair colour unless the part names its own ("grey beard"). */
const facialRole = (c: HeadCtx): string => (typeof c.part.params?.color === 'string' ? c.part.params.color : c.color('hair'));

function moustache(c: HeadCtx, id: string, kind: keyof typeof MOUSTACHE): HeadPiece[] {
  const { h, mk } = c;
  const eh = eyeHead(h);
  const ctr = hp(eh, facePt(eh, 0.03 * h.s, 0.46));
  if (!(ctr.c >= FEATURE_MIN_COS || (h.profile > 0.3 && ctr.c > -0.3))) return [];
  const shape = MOUSTACHE[kind]!;
  const bottom = Math.max(...shape.bot.map((p) => p[1]));
  const { top } = mouthGeom(c.face);
  const lift = Math.max(0, bottom - (top - 0.02));
  const open = clamp(c.face.mo / 0.6, 0, 1);
  // thinner when lifted: the bottom edge rises more than the top
  const y = (v: number, isBot: boolean) => v - lift * (isBot ? 1 : 0.55) - (isBot ? 0 : 0) - open * 0.0;
  const tipUp = 0.06 * open;
  const half = (pts: Pt[], isBot: boolean): Pt[] => pts.map(([u, v], i) => [u, y(v, isBot) - (!isBot && i === 0 ? tipUp : 0)] as Pt);
  const topR = half(shape.top, false);
  const botR = half(shape.bot, true);
  const mirror = (pts: Pt[]): Pt[] => pts.map(([u, v]) => [-u, v] as Pt);
  const uv: Pt[] = [...topR, ...mirror([...topR].reverse()).slice(1), ...mirror(botR).filter((p) => p[0] !== 0), ...[...botR].reverse()];
  return [{ prim: mk('shape', mapFace(eh, uv, true, 0.04), id, { role: facialRole(c), shade: true }), rank: 12 }];
}

const CORE: Record<string, PartDef> = {
  'hair.bun': {
    head: (c) => {
      const { h, mk } = c;
      const role = c.color('hair');
      const out = patchPieces(c, { lon: 'full', edge: BUN_EDGE, side: 'above', scale: 1.06 }, 'hair.cap', 40, role);
      // bun on top, a little behind the crown
      const bc: Vec3 = [0, -1.06 * h.ry, -0.24 * h.r];
      const v = toView(h, bc);
      const ctr = viewToScreen(h, v);
      const br = 0.47 * h.r;
      const bun = ellipsePts(ctr[0], ctr[1], br, br * 0.88, 22);
      const front = v[2] > 0.1 * h.r;
      out.push({ prim: mk('shape', bun, 'hair.bun', { role, shade: true }), rank: 45, behind: !front, depth: v[2] - h.r });
      if (front) {
        // the twist of the bun, seen from behind
        out.push({ prim: mk('line', ellipsePts(ctr[0], ctr[1] + 0.06 * h.r, br * 0.55, br * 0.4, 8, 160, 380), 'hair.bun.twist', { closed: false, weight: 0.7 }), rank: 46 });
      }
      // loose strand at the right temple; a silhouette detail, so it only shows near the outline
      const sp = [sph(h, -98, 10, 1.05), sph(h, -102, -14, 1.2), sph(h, -95, -36, 1.08)].map((p) => hp(h, p));
      const mid = sp[1]!;
      if (Math.abs(mid.c) < 0.55) {
        out.push({
          prim: mk('line', sp.map((q) => q.p), 'hair.strand', { closed: false, weight: 0.8 }),
          rank: 41,
          behind: mid.d < 0,
          depth: mid.d - h.r * 0.5,
        });
      }
      return out;
    },
  },
  'hair.shaggy': {
    head: (c) =>
      patchPieces(c, { lon: 'full', edge: SHAGGY_EDGE, side: 'above', scale: 1.1, tuft: { amp: 0.055, period: 16 } }, 'hair.cap', 40, c.color('hair')),
  },
  'beard.scruffy': {
    head: (c) => {
      const { h, mk } = c;
      const role = facialRole(c);
      const out = patchPieces(c, { lon: [-106, 106], edge: BEARD_EDGE, side: 'below', scale: 1.05, tuft: { amp: 0.05, period: 12 } }, 'beard', 10, role);
      out.push(...moustache(c, 'beard.mustache', 'scruffy'));
      return out;
    },
  },
  'glasses.round': {
    head: (c) => {
      const { mk } = c;
      const h = eyeHead(c.h);
      const out: HeadPiece[] = [];
      if (Math.abs(h.yaw) > 110) return out; // face-mounted: hidden from behind
      const lensVis: boolean[] = [];
      for (const side of [-1, 1] as const) {
        const tag = side < 0 ? 'R' : 'L';
        // lens foreshortens with the eye's longitude and is trimmed at the face outline
        const eye = hp(h, facePt(h, side * 0.36, 0.08));
        const cv = toView(h, facePt(h, side * 0.36, 0.08, 0.04));
        const vis = cv[2] > 0 && eye.c >= FEATURE_MIN_COS;
        lensVis.push(vis);
        if (!vis) continue;
        const kx = clamp(eye.c, 0.3, 1);
        const ring: Vec3[] = [];
        for (let i = 0; i < 20; i++) {
          const t = (i / 20) * 2 * Math.PI;
          const y = cv[1] + 0.19 * h.r * Math.sin(t);
          let x = cv[0] + 0.2 * h.r * kx * Math.cos(t);
          const sd = Math.sign(x) || 1;
          const edge = limbHalf(h, y) + (sd === h.s ? h.profile * profileBump(h, y / h.r) * h.r : 0);
          if (Math.abs(x) > edge * 0.985) x = sd * edge * 0.985;
          ring.push([x, y, cv[2]]);
        }
        out.push({ prim: mk('line', ring.map((v) => viewToScreen(h, v)), `glasses.lens.${tag}`, { weight: 0.8 }), rank: 50 });
        // temple arm: from the lens edge nearest the ear back to the ear, on the near side when turned
        const earV = toView(c.h, sph(c.h, side * 94, 0, 1.0));
        if (earV[2] > 0.15 * h.r && Math.abs(Math.sin((h.yaw * Math.PI) / 180)) > 0.35) {
          const edge = ring.reduce((m, q) => (Math.abs(q[0] - earV[0]) < Math.abs(m[0] - earV[0]) ? q : m));
          const mid: Vec3 = [(edge[0] + earV[0]) / 2, (edge[1] + earV[1]) / 2 - 0.03 * h.r, Math.max(edge[2], earV[2])];
          out.push({
            prim: mk('line', [edge, mid, earV].map((v) => viewToScreen(h, v)), `glasses.temple.${tag}`, { closed: false, weight: 0.8 }),
            rank: 51,
          });
        }
      }
      if (lensVis[0] && lensVis[1] && h.profile < 0.5) {
        const br: Pt[] = [[-0.15, 0.05], [0, 0.01], [0.15, 0.05]];
        out.push({ prim: mk('line', br.map(([u, v]) => viewToScreen(h, toView(h, facePt(h, u, v, 0.12)))), 'glasses.bridge', { closed: false, weight: 0.8 }), rank: 50 });
      }
      return out;
    },
  },
  hood: {
    torsoExt: 8,
    body: (c) => {
      const { mk, yaw } = c;
      const role = c.color('top');
      const out: Item[] = [];
      const W = 0.78 * (c.shoulder + 3);
      const L = 0.5 * c.torso;
      const y0 = c.neck[1] + 2;
      const bz = c.neck[2] - c.depth;
      // teardrop on the upper back, with thickness
      const td: [number, number][] = [
        [-W, 0], [-0.95 * W, -4], [-0.55 * W, -6.5], [0, -7], [0.55 * W, -6.5], [0.95 * W, -4], [W, 0],
        [0.8 * W, 0.35 * L], [0.42 * W, 0.75 * L], [0, L], [-0.42 * W, 0.75 * L], [-0.8 * W, 0.35 * L],
      ];
      const pts: Pt[] = [];
      for (const [x, y] of td) for (const dz of [-8, 1]) pts.push(project([c.neck[0] + x, y0 + y, bz + dz], yaw).p);
      const ctr = project([c.neck[0], y0 + 0.3 * L, bz], yaw);
      out.push({ prim: mk('shape', hull(pts), 'hood', { role, shade: true }), band: BAND.body, depth: ctr.d > 0 ? 20 + ctr.d : -60 + ctr.d });
      // seam of the hood opening, seen from behind
      const facing = clamp(-Math.cos((yaw * Math.PI) / 180), 0, 1);
      if (facing > 0.3) {
        const seam: Pt[] = [[-0.62 * W, -3], [-0.3 * W, 0.3 * L], [0, 0.52 * L], [0.3 * W, 0.3 * L], [0.62 * W, -3]];
        out.push({
          prim: mk('line', seam.map(([x, y]) => project([c.neck[0] + x, y0 + y, bz - 8.5], yaw).p), 'hood.seam', { closed: false, weight: 0.8 }),
          band: BAND.body,
          depth: 21 + ctr.d,
        });
      }
      // rolled collar round the neck
      const ring: Pt[] = [];
      const rx = c.neckW / 2 + 5;
      const rz = c.depth * 0.75;
      for (let i = 0; i < 20; i++) {
        const t = (i / 20) * 2 * Math.PI;
        for (const dy of [-3, 3]) ring.push(project([c.neck[0] + rx * Math.cos(t), c.neck[1] + 3 + dy, c.neck[2] + rz * Math.sin(t) - 1], yaw).p);
      }
      out.push({ prim: mk('shape', hull(ring), 'hood.collar', { role, shade: true }), band: BAND.body, depth: 3 });
      // drawstrings, front only
      const front = Math.cos((yaw * Math.PI) / 180);
      if (front > 0.3) {
        for (const sx of [-1, 1]) {
          const a = project([c.neck[0] + sx * 3.5, c.neck[1] + 7, c.neck[2] + c.depth * 0.95], yaw).p;
          const b = project([c.neck[0] + sx * 4.5, c.neck[1] + 19, c.neck[2] + c.depth], yaw).p;
          out.push({ prim: mk('line', [a, b], `hood.string.${sx < 0 ? 'R' : 'L'}`, { closed: false, weight: 0.7 }), band: BAND.body, depth: 4 });
        }
      }
      return out;
    },
  },
};

CORE.moustache = { head: (c) => moustache(c, 'moustache', 'full') };

export const PARTS: Readonly<Record<string, PartDef>> = { ...CORE, ...HAIR, ...CLOTHES };

/** Ears are part of the face spec (face.ears), not a part. */
export function ears(h: Head, mk: Make, skin = 'skin'): HeadPiece[] {
  const out: HeadPiece[] = [];
  for (const side of [-1, 1] as const) {
    const tag = side < 0 ? 'R' : 'L';
    const q = hp(h, sph(h, side * 96, -10, 0.97));
    const front = q.d > 0.25 * h.r;
    // seen from the side the ear is a narrow upright C; from the front it pokes out as a half oval
    const rx = (front ? 0.1 : 0.13) * h.r;
    const ry = 0.19 * h.r;
    out.push({ prim: mk('shape', ellipsePts(q.p[0], q.p[1], rx, ry, 14), `ear.${tag}`, { role: skin }), rank: 30, behind: !front, depth: q.d - h.r });
    if (front && q.c > 0.4) {
      // a short inner fold on the face side, not a ring (a ring reads as an eye)
      const a0 = h.s > 0 ? 130 : -50;
      out.push({
        prim: mk('line', ellipsePts(q.p[0] + h.s * 0.02 * h.r, q.p[1] + 0.02 * h.r, rx * 0.45, ry * 0.5, 6, a0, a0 + 100), `ear.${tag}.fold`, { closed: false, weight: 0.55 }),
        rank: 31,
      });
    }
  }
  return out;
}
