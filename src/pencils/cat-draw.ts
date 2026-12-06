/**
 * Drawing a cat: the solved skeleton (cat.ts) projected at a yaw, then smooth-union outlines for
 * the body, legs and tail (blob.ts), a head with a muzzle and ears, and a face that reads the same
 * emotion vector as people's faces: eyes with slit or round pupils (round and wide with fear),
 * lids for tired or unimpressed, a nose, a "w" mouth that opens to a hiss, whiskers that droop
 * when sad, and ears that flatten when annoyed or scared (the `ears` channel).
 *
 * Coat patterns are fills clipped to the body, head and tail fields: tabby stripes run round
 * the body in 3D, so they turn with it; calico patches and tuxedo bibs sit on the surface and
 * hide when they turn away.
 */
import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import type { FaceParams } from './emotions.ts';
import type { Item, Make } from './items.ts';
import { BAND } from './items.ts';
import type { CharacterAnchors, Vec3 } from './types.ts';
import { D2R, clamp, hull, project, rotX, rotY, vadd } from './space.ts';
import { capsule, convex, intersect, offset, outline, stroke, trace, tufts, union } from './blob.ts';
import type { Piece } from './blob.ts';
import { catDims, catSkeleton, composeCatPose } from './cat.ts';
import type { CatDims, CatLook, CatSkeleton } from './cat.ts';
import { HEAD_YAW_LIMIT, lookYaw } from './views.ts';
import { displayYaw } from './head.ts';

/** Coats too dark for ink feature lines: mouths and whiskers go light instead. */
const DARK_FUR: ReadonlySet<string> = new Set(['hair-black', 'hair-dark-brown', 'dark', 'brown2', 'navy']);

export interface CatOptions {
  yaw: number;
  poses: readonly string[];
  face: FaceParams;
  headYaw?: number;
  lookAt?: Pt;
  target?: Pt;
}

const CELL = 0.7;

/** Pitch a body-frame offset with the spine (chest up = positive degrees). */
const rotP = (v: Vec3, deg: number): Vec3 => {
  const c = Math.cos(deg * D2R);
  const s = Math.sin(deg * D2R);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
};

/** Projected outline points of an ellipsoid with a local transform. */
function ellipsoidPts(c: Vec3, ax: Vec3, tf: (v: Vec3) => Vec3, toScreen: (v: Vec3) => Pt): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 18; i++) {
    const lon = (i / 18) * 2 * Math.PI;
    for (let j = -4; j <= 4; j++) {
      const lat = (j / 4.5) * (Math.PI / 2);
      const local: Vec3 = [ax[0] * Math.cos(lat) * Math.sin(lon), ax[1] * Math.sin(lat), ax[2] * Math.cos(lat) * Math.cos(lon)];
      pts.push(toScreen(vadd(c, tf(local))));
    }
  }
  return hull(pts);
}

export function drawCat(id: string, look: CatLook, mk: Make, o: CatOptions): { items: Item[]; anchors: CharacterAnchors } {
  const d = catDims(look);
  const pose = composeCatPose(o.poses.length ? o.poses : ['standing']);
  const yaw = o.yaw;
  const sn = Math.sin(yaw * D2R);
  const near = Math.abs(sn) < 0.2 ? 1 : sn > 0 ? -1 : 1;
  const sk = catSkeleton(d, pose, near, look);
  const P = (v: Vec3) => project(v, yaw);
  const S = (v: Vec3): Pt => P(v).p;
  const items: Item[] = [];
  const add = (prim: ReturnType<Make>, depth: number) => items.push({ prim, band: BAND.body, depth });
  const dark = DARK_FUR.has(look.fur) || look.pattern === 'tuxedo';
  const s = d.L / 37;
  const fluff = look.fluffy ? 1 : 0;

  // ---- body: hips, belly and chest melted together, plus the neck
  const seg = (b: { c: Vec3; pitch: number }, r: Vec3) => convex(ellipsoidPts(b.c, r, (v) => rotP(v, b.pitch), S));
  const neckPiece = capsule(S(sk.neckBase), S(vadd(sk.head, [0, d.head[1] * 0.2, -d.head[2] * 0.2])), d.chest[0] * 0.72, d.head[0] * 0.5);
  const body = union([seg(sk.hips, d.hips), seg(sk.belly, d.belly), seg(sk.chest, d.chest), neckPiece], 7 * s);
  let bodyPts = outline(body, CELL);
  if (fluff) bodyPts = tufts(bodyPts, 1.5 * s, 5.5 * s);
  const bodyDepth = 0;
  add(mk('shape', bodyPts, 'body', { role: look.fur, shade: true, weight: 0.95 }), bodyDepth);

  // ---- legs
  const legDepth: number[] = [];
  for (const leg of sk.legs) {
    const tag = `${leg.kind}.${leg.side}`;
    const pawAx: Vec3 = [d.paw * 0.95, d.paw * 0.72, d.paw * 1.25];
    const pawC = vadd(leg.paw, [0, d.paw * 0.2, d.paw * 0.3]);
    const pawPiece = convex(ellipsoidPts(pawC, pawAx, (v) => v, S));
    if (leg.tucked) {
      if (leg.kind === 'hind') continue;
      const pd = P(pawC).d;
      const pts = outline(pawPiece, CELL * 0.7);
      add(mk('shape', pts, `leg.${tag}`, { role: look.pattern === 'tuxedo' ? 'white' : look.fur, weight: 0.85 }), pd > 0 ? pd * 0.5 + 0.5 : pd - 1);
      continue;
    }
    const j = leg.joints;
    const pieces: Piece[] = [];
    if (leg.kind === 'front') {
      const [w0, w1, w2] = d.frontW;
      // the leg starts a little below the shoulder, so its top melts into the chest outline
      const st: Vec3 = [j[0]![0] + (j[1]![0] - j[0]![0]) * 0.3, j[0]![1] + (j[1]![1] - j[0]![1]) * 0.3, j[0]![2] + (j[1]![2] - j[0]![2]) * 0.3];
      pieces.push(capsule(S(st), S(j[1]!), w0, w1), capsule(S(j[1]!), S(j[2]!), w1, w2));
    } else {
      const [w0, w1, w2, w3] = d.hindW;
      pieces.push(capsule(S(j[0]!), S(j[1]!), w0, w1), capsule(S(j[1]!), S(j[2]!), w1, w2), capsule(S(j[2]!), S(leg.paw), w2, w3));
      // a folded hind leg (sitting, lying) shows the haunch: a big round thigh
      const thighMid: Vec3 = [(j[0]![0] + j[1]![0]) / 2, (j[0]![1] + j[1]![1]) / 2, (j[0]![2] + j[1]![2]) / 2];
      const folded = j[1]![2] > j[0]![2] + d.ht * 0.5;
      const sx = leg.side === 'L' ? 1 : -1;
      if (folded) pieces.push(convex(ellipsoidPts(vadd(thighMid, [sx * d.hips[0] * 0.18, 0, 0]), [d.hips[0] * 0.6, d.hips[1] * 0.85, d.hips[2] * 0.95], (v) => rotP(v, 25), S)));
    }
    pieces.push(pawPiece);
    const piece = union(pieces, 2.2 * s);
    let pts = outline(piece, CELL * 0.8);
    if (fluff) pts = tufts(pts, 1.0 * s, 5 * s, 0.3);
    const ds = [...j, leg.paw].map((v) => P(v).d);
    const depth = ds.reduce((a, b) => a + b, 0) / ds.length;
    legDepth.push(depth);
    add(mk('shape', pts, `leg.${tag}`, { role: look.fur, shade: true, weight: 0.9 }), depth);
    if (look.pattern === 'tuxedo' || look.pattern === 'points') {
      // white socks on a tuxedo; dark stockings to the knee on a colour-point coat
      const sock = intersect(piece, offset(pawPiece, d.paw * (look.pattern === 'points' ? 2.2 : 0.35)));
      const sp = outline(sock, CELL * 0.6);
      if (sp.length > 2) add(mk('shape', sp, `leg.${tag}.sock`, { role: look.pattern === 'points' ? look.stripe : 'white', weight: 0.7 }), depth + 0.002);
    }
    if (look.pattern === 'tabby') {
      // two bands across the lower leg
      const a = j[j.length - 1]!;
      const b = leg.paw;
      const bands: Pt[][] = [];
      const top = j[1]!;
      for (const t of [0.35, 0.7]) {
        const m = S([top[0] + (a[0] - top[0]) * t, top[1] + (a[1] - top[1]) * t, top[2] + (a[2] - top[2]) * t]);
        const dir = [S(a)[0] - S(top)[0], S(a)[1] - S(top)[1]];
        const l = Math.hypot(dir[0]!, dir[1]!) || 1;
        const nx = -dir[1]! / l;
        const ny = dir[0]! / l;
        const w = d.frontW[0] * 1.2;
        bands.push([[m[0] - nx * w, m[1] - ny * w], [m[0] + nx * w, m[1] + ny * w + 0.8 * s]]);
      }
      void b;
      stripeFills(bands, piece, 1.6 * s, look.stripe, mk, `leg.${tag}.stripe`, depth + 0.001, add);
    }
  }

  // ---- tail
  {
    const pts2 = sk.tail.map(S);
    const n = pts2.length;
    const parts: Piece[] = [];
    for (let i = 0; i + 1 < n; i++) {
      const r0 = (d.tailW[0] + (d.tailW[1] - d.tailW[0]) * (i / (n - 1))) / 2;
      const r1 = (d.tailW[0] + (d.tailW[1] - d.tailW[0]) * ((i + 1) / (n - 1))) / 2;
      parts.push(capsule(pts2[i]!, pts2[i + 1]!, r0, r1));
    }
    const piece = union(parts, 1.5 * s);
    let tp = outline(piece, CELL * 0.8);
    if (fluff) tp = tufts(tp, 1.4 * s, 4.5 * s, 0.6);
    const ds = sk.tail.slice(1).map((v) => P(v).d);
    let depth = ds.reduce((a, b) => a + b, 0) / ds.length;
    // a tail wrapped round the near side lies in front of the body (sitting, loaf)
    const wrapped = sk.tail[n - 1]![2] > sk.hips.c[2] + d.hips[2] * 0.6;
    if (wrapped && depth > -d.hips[0] * 0.5) depth = Math.max(depth, 0.5);
    const tailRole = look.pattern === 'calico' ? (look.patches?.[1] ?? 'hair-black') : look.pattern === 'points' ? look.stripe : look.fur;
    add(mk('shape', tp, 'tail', { role: tailRole, shade: true, weight: 0.9 }), depth);
    if (look.pattern === 'tabby') {
      const bands: Pt[][] = [];
      for (let i = 1; i < n; i++) {
        const a = pts2[i - 1]!;
        const b = pts2[i]!;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l = Math.hypot(dx, dy);
        if (l < 2) continue;
        const nx = -dy / l;
        const ny = dx / l;
        const w = d.tailW[0];
        for (const t of i === n - 1 ? [0.45] : [0.5]) {
          const m: Pt = [a[0] + dx * t, a[1] + dy * t];
          bands.push([[m[0] - nx * w, m[1] - ny * w], [m[0] + nx * w, m[1] + ny * w]]);
        }
      }
      // the tip is dark on a tabby
      const tip = pts2[n - 1]!;
      stripeFills(bands, piece, 2.0 * s, look.stripe, mk, 'tail.stripe', depth + 0.001, add);
      const tipPiece = intersect(piece, { f: (x, y) => Math.hypot(x - tip[0], y - tip[1]) - d.tailW[1] * 1.1, box: { x0: tip[0] - 9, y0: tip[1] - 9, x1: tip[0] + 9, y1: tip[1] + 9 } });
      const tt = outline(tipPiece, CELL * 0.6);
      if (tt.length > 2) add(mk('fill', tt, 'tail.tip', { role: look.stripe }), depth + 0.002);
    }
  }

  // ---- coat patterns on the body
  if (look.pattern === 'tabby') bodyStripes(sk, d, yaw, body, look, mk, bodyDepth + 0.001, add);
  else if (look.pattern === 'calico') {
    const [pa, pb] = look.patches ?? ['mustard', 'hair-black'];
    const spots: [Vec3, 'hips' | 'chest' | 'belly', Vec3, string][] = [
      [[0.55, -0.75, -0.1], 'hips', [0.75, 0.6, 0.7], pa],
      [[-0.5, -0.8, 0.25], 'chest', [0.7, 0.55, 0.6], pb],
      [[0.75, -0.2, 0.2], 'belly', [0.45, 0.45, 0.5], pb],
      [[-0.7, -0.45, -0.3], 'hips', [0.5, 0.5, 0.55], pa],
      [[0.6, -0.5, 0.55], 'chest', [0.45, 0.5, 0.45], pa],
    ];
    spots.forEach(([u, part, rk, role], i) => {
      const b = sk[part];
      const r = part === 'hips' ? d.hips : part === 'chest' ? d.chest : d.belly;
      surfaceSpot(b.c, r, b.pitch, u, rk, yaw, body, mk, `body.patch.${i}`, role, bodyDepth + 0.001 + i * 1e-5, add);
    });
  } else if (look.pattern === 'tuxedo') {
    surfaceSpot(sk.chest.c, d.chest, sk.chest.pitch, [0, 0.35, 0.95], [0.8, 0.85, 0.5], yaw, body, mk, 'body.bib', 'white', bodyDepth + 0.001, add);
  } else if (look.pattern === 'spotted') {
    // small rosettes scattered over the back and flanks (both sides; the far ones hide)
    const spots: [Vec3, 'hips' | 'chest' | 'belly'][] = [];
    for (const sx of [-1, 1])
      spots.push(
        [[0.55 * sx, -0.75, -0.2], 'hips'], [[0.85 * sx, -0.3, 0.3], 'hips'], [[0.25 * sx, -0.95, 0.35], 'belly'],
        [[0.8 * sx, -0.45, -0.1], 'belly'], [[0.6 * sx, -0.7, 0.45], 'belly'], [[0.75 * sx, -0.55, 0.1], 'chest'],
        [[0.35 * sx, -0.9, -0.4], 'chest'], [[0.9 * sx, 0.05, -0.35], 'hips'],
      );
    spots.forEach(([u, part], i) => {
      const b = sk[part];
      const r = part === 'hips' ? d.hips : part === 'chest' ? d.chest : d.belly;
      surfaceSpot(b.c, r, b.pitch, u, [0.2, 0.17, 0.2], yaw, body, mk, `body.spot.${i}`, look.stripe, bodyDepth + 0.001 + i * 1e-5, add);
    });
  }

  // ---- head
  const H3 = sk.head;
  const hc = P(H3);
  let rel = o.headYaw !== undefined ? clamp(o.headYaw, -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT) : o.lookAt ? lookYaw(yaw, hc.p, o.lookAt) : 0;
  rel = clamp(rel, -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT);
  const head = drawCatHead(look, d, mk, { c: hc.p, d: hc.d, yaw: displayYaw(yaw + rel), pitch: sk.headPitch, ears: clamp(o.face.ears + pose.ears, -1, 1), face: o.face, dark, gaze: gazeOf(hc.p, o.lookAt ?? o.target) });
  for (const it of head.items) items.push(it);
  void legDepth;
  return { items, anchors: head.anchors };
}

function gazeOf(from: Pt, look: Pt | undefined): Pt {
  if (!look) return [0, 0];
  const dx = look[0] - from[0];
  const dy = look[1] - from[1];
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, (dy / l) * 0.6];
}

/** Fill strokes clipped to a piece (stripes). */
function stripeFills(lines: readonly Pt[][], clip: Piece, w: number, role: string, mk: Make, id: string, depth: number, add: (p: ReturnType<Make>, d: number) => void, taper = 0.55): void {
  lines.forEach((ln, i) => {
    const st = stroke(ln, w, w * taper);
    if (!st) return;
    for (const [k, loop] of trace(intersect(st, clip), CELL * 0.5, 1.2).entries())
      add(mk('fill', loop, `${id}.${i}${k ? `.${k}` : ''}`, { role }), depth + i * 1e-5);
  });
}

/**
 * A patch on a body ellipsoid: `u` is a direction in the ellipsoid's frame (unit-ish), `rk` the
 * patch radii as fractions of the ellipsoid's. Hidden when it faces away.
 */
function surfaceSpot(c: Vec3, r: Vec3, pitch: number, u: Vec3, rk: Vec3, yaw: number, clip: Piece, mk: Make, id: string, role: string, depth: number, add: (p: ReturnType<Make>, d: number) => void): void {
  const l = Math.hypot(u[0], u[1], u[2]) || 1;
  const local: Vec3 = [(u[0] / l) * r[0], (u[1] / l) * r[1], (u[2] / l) * r[2]];
  const nrm = rotY(rotP([local[0] / (r[0] * r[0]), local[1] / (r[1] * r[1]), local[2] / (r[2] * r[2])], pitch), yaw);
  const nz = nrm[2] / (Math.hypot(nrm[0], nrm[1], nrm[2]) || 1);
  if (nz < -0.25) return;
  const ctr = vadd(c, rotP(local, pitch));
  const pts = ellipsoidPts(ctr, [r[0] * rk[0], r[1] * rk[1], r[2] * rk[2]], (v) => rotP(v, pitch), (v) => project(v, yaw).p);
  for (const [k, loop] of trace(intersect(convex(pts), clip), CELL * 0.6, 2).entries())
    add(mk('fill', loop, `${id}${k ? `.${k}` : ''}`, { role }), depth);
}

/** Tabby stripes: rings over the back of each body ellipsoid, visible part only, clipped to the body. */
function bodyStripes(sk: CatSkeleton, d: CatDims, yaw: number, body: Piece, look: CatLook, mk: Make, depth: number, add: (p: ReturnType<Make>, d: number) => void): void {
  const s = d.L / 37;
  const rings: [{ c: Vec3; pitch: number }, Vec3, number][] = [
    [sk.chest, d.chest, 0.55], [sk.chest, d.chest, 0.05], [sk.belly, d.belly, 0.3], [sk.belly, d.belly, -0.25],
    [sk.hips, d.hips, 0.05], [sk.hips, d.hips, -0.5],
  ];
  const lines: Pt[][] = [];
  for (const [b, r, t] of rings) {
    const k = Math.sqrt(1 - t * t);
    const runs: Pt[][] = [[]];
    for (let a = -105; a <= 105; a += 7.5) {
      const ar = a * D2R;
      // round the top of the back (a = 0) and down the sides, with a slight chevron toward the tail
      const local: Vec3 = [r[0] * k * Math.sin(ar), -r[1] * k * Math.cos(ar), r[2] * (t - 0.12 * Math.abs(Math.sin(ar)))];
      const nrm = rotY(rotP([local[0] / (r[0] * r[0]), local[1] / (r[1] * r[1]), local[2] / (r[2] * r[2])], b.pitch), yaw);
      const vis = nrm[2] / (Math.hypot(nrm[0], nrm[1], nrm[2]) || 1);
      const run = runs[runs.length - 1]!;
      if (vis > -0.05) run.push(project(vadd(b.c, rotP(local, b.pitch)), yaw).p);
      else if (run.length) runs.push([]);
    }
    for (const run of runs) if (run.length >= 2) lines.push(run);
  }
  stripeFills(lines, body, 2.6 * s, look.stripe, mk, 'body.stripe', depth, add, 0.35);
}

// ---------------------------------------------------------------- head and face

interface HeadIn {
  c: Pt;
  d: number;
  yaw: number;
  pitch: number;
  ears: number;
  face: FaceParams;
  dark: boolean;
  gaze: Pt;
}

function drawCatHead(look: CatLook, d: CatDims, mk: Make, h: HeadIn): { items: Item[]; anchors: CharacterAnchors } {
  const items: Item[] = [];
  const e = h.face;
  const [rx, ry, rz] = d.head;
  const s = rx / 13.5;
  const view = (v: Vec3): Vec3 => rotY(rotX(v, h.pitch), h.yaw);
  const scr = (v: Vec3): Pt => {
    const q = view(v);
    return [h.c[0] + q[0], h.c[1] + q[1]];
  };
  const depthOf = (v: Vec3) => h.d + view(v)[2];
  // eyes, brows and blush lag the head near profile (90 -> 68), so the eye sits inside the face
  const y0 = ((h.yaw + 540) % 360) - 180;
  const near90 = Math.max(0, 1 - Math.abs(Math.abs(y0) - 90) / 45);
  const eyeYaw = y0 - Math.sign(y0) * 22 * near90 * near90;
  const viewE = (v: Vec3): Vec3 => rotY(rotX(v, h.pitch), eyeYaw);
  const scrE = (v: Vec3): Pt => {
    const q = viewE(v);
    return [h.c[0] + q[0], h.c[1] + q[1]];
  };
  const facingE = (n: Vec3): number => {
    const q = viewE(n);
    return q[2] / (Math.hypot(q[0], q[1], q[2]) || 1);
  };
  /** Facing (cos) of a surface normal given in head-local space. */
  const facing = (n: Vec3): number => {
    const q = view(n);
    return q[2] / (Math.hypot(q[0], q[1], q[2]) || 1);
  };
  const at = (rank: number) => h.d + 30 + rank * 0.01;
  const add = (prim: ReturnType<Make>, rank: number) => items.push({ prim, band: BAND.body, depth: at(rank) });
  const feat: Pt[] = [];
  const addF = (prim: ReturnType<Make>, rank: number) => {
    add(prim, rank);
    feat.push(...prim.pts);
  };

  // skull + muzzle + cheeks
  const ell = (c: Vec3, r: Vec3) => convex(ellipsoidPts(c, r, (v) => v, scr));
  const cheekK = look.chonky ? 1.15 : 1;
  const m = d.muzzle;
  const headPiece = union([
    ell([0, 0, 0], [rx, ry, rz]),
    ell(m.at, m.r),
    ell([rx * 0.5, ry * 0.32, rz * 0.28], [rx * 0.5 * cheekK, ry * 0.5, rz * 0.55]),
    ell([-rx * 0.5, ry * 0.32, rz * 0.28], [rx * 0.5 * cheekK, ry * 0.5, rz * 0.55]),
  ], 3.2 * s);
  let headPts = outline(headPiece, CELL * 0.7);
  if (look.fluffy) headPts = tufts(headPts, 1.3 * s, 5 * s, 0.15);
  add(mk('shape', headPts, 'head', { role: look.fur, shade: true, weight: 0.95 }), 0);

  // ears: behind the skull, so their bases tuck under its outline
  let top = Math.min(...headPts.map((p) => p[1]));
  for (const side of [-1, 1] as const) {
    const tag = side < 0 ? 'R' : 'L';
    if (look.ears === 'floppy') {
      // a dog's ear hangs from the top of the skull down its side, over the head outline; curious
      // lifts it out a little, annoyed or scared pins it back
      const lift = clamp(h.ears, -1, 1);
      const root = sphere(rx, ry, rz, side * 60, 36, 0.97);
      const len = d.ear * 1.25;
      const dir: Vec3 = [side * (0.32 + 0.35 * Math.max(0, lift)), 1 - 0.35 * Math.max(0, lift), -0.25 - 0.3 * Math.max(0, -lift)];
      const dl = Math.hypot(dir[0], dir[1], dir[2]);
      const along = (t: number): Vec3 => vadd(root, [(dir[0] / dl) * len * t, (dir[1] / dl) * len * t, (dir[2] / dl) * len * t]);
      // a tapered drop from root to tip: drawn as a capsule in screen space, so it keeps its
      // width in every view (a flat flap would go edge-on, a line, somewhere between front and profile)
      const w = rx * 0.34;
      const earPts = outline(capsule(scr(along(0.08)), scr(along(0.9)), w * 0.55, w * 0.95), CELL * 0.6);
      const near = facing([side, 0, 0.35]) > -0.15;
      items.push({ prim: mk('shape', earPts, `ear.${tag}`, { role: look.pattern === 'points' ? look.stripe : look.fur, smooth: true, shade: true, weight: 0.9 }), band: BAND.body, depth: near ? at(1.5) : at(-1) - 0.5 });
      continue;
    }
    const lon = 36 * side;
    const base = (dl: number): Vec3 => {
      const lo = (lon + dl * side) * D2R;
      const la = 40 * D2R;
      return [rx * 0.98 * Math.cos(la) * Math.sin(lo), -ry * 0.98 * Math.sin(la), rz * 0.98 * Math.cos(la) * Math.cos(lo)];
    };
    const b0 = base(-16);
    const b1 = base(17);
    const mid: Vec3 = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2, (b0[2] + b1[2]) / 2];
    // ear direction: up and a little out; back (-) swings it out to the side and back, forward (+) pricks it
    const back = clamp(-h.ears, 0, 1);
    const fwd = clamp(h.ears, 0, 1);
    const outA = (14 + 58 * back - 4 * fwd) * D2R;
    const bk = 0.55 * back - 0.25 * fwd;
    const dir: Vec3 = [side * Math.sin(outA), -Math.cos(outA), -bk];
    const dl = Math.hypot(dir[0], dir[1], dir[2]);
    const len = d.ear * (1 - 0.18 * back);
    let tip = vadd(mid, [(dir[0] / dl) * len, (dir[1] / dl) * len, (dir[2] / dl) * len]);
    if (look.ears === 'folded') tip = vadd(tip, [0, len * 0.35, len * 0.55]);
    // ear front normal: forward, turned out with the ear (and back when flattened)
    const fn: Vec3 = [side * (0.3 + 0.5 * back), -0.15, 1 - 0.9 * back];
    const front = facing(fn) > 0;
    const tri = [scr(b0), scr(tip), scr(b1)];
    const round = look.ears === 'round' || look.ears === 'folded';
    const earPts = round ? roundEar(tri) : tri;
    const ed = depthOf(mid);
    items.push({ prim: mk('shape', earPts, `ear.${tag}`, { role: look.pattern === 'points' ? look.stripe : look.fur, smooth: round, weight: 0.9 }), band: BAND.body, depth: at(-1) - (ed < 0 ? 0.5 : 0) });
    if (front && look.pattern !== 'points') {
      const inset = (p: Pt, k: number): Pt => {
        const c: Pt = [(tri[0]![0] + tri[1]![0] + tri[2]![0]) / 3, (tri[0]![1] + tri[1]![1] + tri[2]![1]) / 3];
        return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k + 0.6 * s];
      };
      const inner = [inset(tri[0]!, 0.5), inset(tri[1]!, 0.62), inset(tri[2]!, 0.5)];
      items.push({ prim: mk('fill', round ? roundEar(inner) : inner, `ear.${tag}.inner`, { role: 'blush' }), band: BAND.body, depth: at(-1) - (ed < 0 ? 0.5 : 0) + 0.001 });
    }
    for (const p of earPts) top = Math.min(top, p[1]);
  }

  // patterns on the head
  if (look.pattern === 'tabby') {
    const lines: Pt[][] = [];
    // the forehead "M" and stripes back from the cheeks
    for (const lo of [-15, 0, 15]) {
      const run: Pt[] = [];
      for (let la = 24; la <= (lo === 0 ? 62 : 52); la += 6) {
        const p = sphere(rx, ry, rz, lo + (lo === 0 ? 0 : (la - 24) * 0.25 * Math.sign(lo)), la, 1.0);
        if (facing(normal(p, rx, ry, rz)) > 0.05) run.push(scr(p));
      }
      if (run.length >= 2) lines.push(run);
    }
    for (const side of [-1, 1])
      for (const la of [-4, -16]) {
        const run: Pt[] = [];
        for (let lo = 62; lo <= 98; lo += 6) {
          const p = sphere(rx, ry, rz, side * lo, la - (lo - 62) * 0.15, 1.0);
          if (facing(normal(p, rx, ry, rz)) > 0.05) run.push(scr(p));
        }
        if (run.length >= 2) lines.push(run);
      }
    stripeFills(lines, headPiece, 1.9 * s, look.stripe, mk, 'head.stripe', at(0.5), (p, dd) => items.push({ prim: p, band: BAND.body, depth: dd }), 0.4);
  } else if (look.pattern === 'points') {
    // the dark mask: muzzle, round the eyes, fading out before the forehead
    const mz = ellipsoidPts([m.at[0], m.at[1] - m.r[1] * 0.35, m.at[2] - m.r[2] * 0.3], [m.r[0] * 1.55, m.r[1] * 1.9, m.r[2] * 1.2], (v) => v, scr);
    if (facing([0, 0.1, 1]) > -0.2)
      for (const [k, loop] of trace(intersect(convex(mz), headPiece), CELL * 0.6, 2).entries())
        items.push({ prim: mk('fill', loop, `head.mask${k ? `.${k}` : ''}`, { role: look.stripe }), band: BAND.body, depth: at(0.5) });
  } else if (look.pattern === 'spotted') {
    for (const [i, [lo, la]] of ([[-22, 40], [20, 46], [0, 58], [-48, 22], [50, 26]] as const).entries()) {
      const p = sphere(rx, ry, rz, lo, la, 1);
      if (facing(normal(p, rx, ry, rz)) < 0.1) continue;
      const pts = ellipsoidPts(p, [rx * 0.11, ry * 0.1, rz * 0.11], (v) => v, scr);
      for (const [k, loop] of trace(intersect(convex(pts), headPiece), CELL * 0.5, 1.5).entries())
        items.push({ prim: mk('fill', loop, `head.spot.${i}${k ? `.${k}` : ''}`, { role: look.stripe }), band: BAND.body, depth: at(0.5) });
    }
  } else if (look.pattern === 'calico') {
    const [pa, pb] = look.patches ?? ['mustard', 'hair-black'];
    const p = sphere(rx, ry, rz, 40, 35, 1);
    if (facing(normal(p, rx, ry, rz)) > -0.3) {
      const pts = ellipsoidPts(p, [rx * 0.55, ry * 0.55, rz * 0.5], (v) => v, scr);
      for (const [k, loop] of trace(intersect(convex(pts), headPiece), CELL * 0.6, 2).entries())
        items.push({ prim: mk('fill', loop, `head.patch${k ? `.${k}` : ''}`, { role: pa }), band: BAND.body, depth: at(0.5) });
    }
    const q = sphere(rx, ry, rz, -50, 40, 1);
    if (facing(normal(q, rx, ry, rz)) > -0.3) {
      const pts = ellipsoidPts(q, [rx * 0.4, ry * 0.45, rz * 0.4], (v) => v, scr);
      for (const [k, loop] of trace(intersect(convex(pts), headPiece), CELL * 0.6, 2).entries())
        items.push({ prim: mk('fill', loop, `head.patch2${k ? `.${k}` : ''}`, { role: pb }), band: BAND.body, depth: at(0.5) });
    }
  }
  // a pale muzzle and chin (tuxedo cats, and any dark coat so the mouth reads)
  if (look.pattern === 'tuxedo' || h.dark) {
    const mz = ellipsoidPts([m.at[0], m.at[1] + m.r[1] * 0.25, m.at[2] - m.r[2] * 0.1], [m.r[0] * 1.12, m.r[1] * 1.15, m.r[2] * 1.05], (v) => v, scr);
    if (facing([0, 0.2, 1]) > -0.2)
      for (const [k, loop] of trace(intersect(convex(mz), headPiece), CELL * 0.6, 2).entries())
        items.push({ prim: mk('fill', loop, `head.muzzle${k ? `.${k}` : ''}`, { role: look.pattern === 'tuxedo' ? 'white' : 'sheen' }), band: BAND.body, depth: at(0.6) });
  }

  // ---- face
  const kit = look.eyes;
  const big = look.kitten ? 1.2 : 1;
  const ew = rx * 0.215 * big;
  const eh = rx * 0.255 * big;
  const sideS = Math.sin(h.yaw * D2R) >= 0 ? 1 : -1;
  const shx = (e.px * 0.35 * sideS + h.gaze[0] * 0.3) * ew;
  const shy = (e.py * 0.3 + h.gaze[1] * 0.3) * eh;
  const lineRole = h.dark || look.pattern === 'points' ? 'sheen' : undefined;
  const fline = (pts: Pt[], part: string, w: number, rank: number, role = lineRole) => {
    if (role) addF(mk('fill', strokePoly(pts, w * 1.1 * s), part, { role }), rank);
    else addF(mk('line', pts, part, { closed: false, weight: w }), rank);
  };
  for (const side of [-1, 1] as const) {
    const tag = side < 0 ? 'R' : 'L';
    const ep = sphere(rx, ry, rz, 31 * side, 6, 1.0);
    const c = facingE(normal(ep, rx, ry, rz));
    if (c < 0.3) continue;
    const [cx, cy] = scrE(ep);
    const kx = clamp(c, 0.4, 1);
    const g = e.wide > 0.5 ? 1 + 0.35 * (e.wide - 0.5) : 1;
    const ex = ew * kx * g;
    const ey = eh * g;
    if (e.happy > 0.5) {
      fline(ellipsePts(cx, cy + 0.35 * ey, ex * 1.05, ey * 0.75, 8, 200, 340), `face.eye.${tag}`, 1.1, 20);
      continue;
    }
    addF(mk('shape', ellipsePts(cx, cy, ex, ey, 20), `face.eye.${tag}`, { role: look.eyeColor, weight: 0.8 }), 20);
    // pupils: slits in calm light, round when wide (fear, surprise) or curious
    const dil = clamp((kit === 'round' ? 0.55 : 0.12) + 1.0 * Math.max(0, e.wide - 0.15) + 0.4 * Math.max(0, e.happy) + 0.25 * Math.max(0, e.mo - 0.3), 0, 1);
    const px = cx + shx * kx;
    const py = cy + shy;
    if (dil < 0.45) {
      const w = ex * (0.2 + 0.5 * dil);
      addF(mk('ink', ellipsePts(px, py, w, ey * 0.86, 12), `face.pupil.${tag}`), 21);
    } else {
      const pr = Math.min(ex, ey) * (0.45 + 0.45 * (dil - 0.45));
      addF(mk('ink', ellipsePts(px, py, pr * Math.max(kx, 0.7), pr, 12), `face.pupil.${tag}`), 21);
    }
    add(mk('shape', ellipsePts(px - ex * 0.22, py - ey * 0.32, ex * 0.17, ex * 0.17, 8), `face.eye.${tag}.light`, { role: 'white', weight: 0.01 }), 22);
    // lids: flat for tired and unimpressed, slanted down at the inner corner when cross
    const lid = e.lid < 0.86 ? e.lid : e.brow < -0.6 ? 0.8 : 1;
    if (lid < 0.86) {
      const f = clamp((1 - lid) * 1.05, 0, 0.75);
      const inr = -side * sideS; // screen direction of the inner corner (toward the nose)
      const slope = clamp(-e.brow, -1, 1) * 0.45 * ey;
      const lineY = (x: number) => cy - ey + 2 * ey * f + slope * ((x - cx) / ex) * inr * -1 * -1;
      const lidPts: Pt[] = ellipsePts(cx, cy, ex * 1.12, ey * 1.12, 20).map(([x, y]) => [x, Math.min(y, lineY(x))] as Pt);
      addF(mk('shape', lidPts, `face.lid.${tag}`, { role: look.fur, weight: 0.85 }), 23);
    }
    // brows: short tufts that only show for strong feelings (cross, worried, surprised)
    if (Math.abs(e.brow) > 0.35 || e.browH > 0.6) {
      const by = 26 + 8 * e.browH;
      const inner = sphere(rx, ry, rz, side * 17, by - 10 * e.brow, 1.02);
      const outer = sphere(rx, ry, rz, side * 44, by + 5 * e.brow, 1.02);
      if (facingE(normal(inner, rx, ry, rz)) > 0.1) fline([scrE(outer), scrE(inner)], `face.brow.${tag}`, 1.2, 24);
    }
    // blush
    if (e.blush > 0.05) {
      const b = sphere(rx, ry, rz, side * 48, -12, 1.0);
      const bc = facingE(normal(b, rx, ry, rz));
      if (bc > 0.2) {
        const [bx, byy] = scrE(b);
        add(mk('fill', ellipsePts(bx, byy, rx * 0.16 * clamp(bc, 0.3, 1), rx * 0.08, 12), `face.blush.${tag}`, { role: 'blush', opacity: 0.65 * Math.min(1, e.blush), shade: true }), 19);
      }
    }
  }

  // nose, mouth and whiskers on the muzzle
  const muz = (u: number, v: number, lift = 0.02): Vec3 => [
    m.at[0] + u * m.r[0],
    m.at[1] + v * m.r[1],
    m.at[2] + m.r[2] * (Math.sqrt(Math.max(0.04, 1 - u * u - v * v)) + lift),
  ];
  const muzzleFacing = facing([0, 0.15, 1]);
  const mouthVisible = muzzleFacing > -0.25;
  let mouth: Pt = scr(muz(0, 0.3));
  // near profile the muzzle front is edge-on: the mouth runs back from the tip along the jaw
  const sideOn = Math.abs(Math.sin(h.yaw * D2R)) > 0.8 && Math.abs(h.yaw) < 135;
  const nearU = -Math.sign(Math.sin(h.yaw * D2R) || 1);
  const jaw = (lat: number) => scr(sphere(rx, ry, rz, nearU * 50, lat, 0.98));
  const dog = look.species === 'dog';
  if (mouthVisible && sideOn) {
    if (dog) addF(mk('shape', ellipsePts(0, 0, 1, 1, 12).map(([x, y]) => scr(muz(x * 0.22, -0.62 + y * 0.2, 0.12))), 'face.nose', { role: 'hair-black', weight: 0.8 }), 25);
    else addF(mk('shape', [scr(muz(0, -0.72, 0.1)), scr(muz(nearU * 0.3, -0.62, 0.05)), scr(muz(0, -0.3, 0.1))], 'face.nose', { role: 'blush', smooth: true, weight: 0.8 }), 25);
    const smile = clamp(e.mc, -1, 1);
    const tip = scr(muz(0, 0.12, 0.08));
    if (e.mo > 0.15) {
      const drop = ry * (0.12 + 0.32 * e.mo);
      const back = jaw(-20 - 6 * e.mo);
      const fwd = (tip[0] - back[0]) >= 0 ? 1 : -1;
      const low: Pt = [tip[0] - fwd * rx * 0.08, tip[1] + drop];
      addF(mk('shape', [tip, back, low], 'face.mouth', { role: 'mouth', weight: 0.85, smooth: false }), 26);
      if (e.mo > 0.4 && smile < 0.3)
        addF(mk('shape', [[tip[0] - fwd * rx * 0.05, tip[1]], [tip[0] - fwd * rx * 0.13, tip[1]], [tip[0] - fwd * rx * 0.09, tip[1] + drop * 0.45]], 'face.fang.near', { role: 'white', smooth: false, weight: 0.5 }), 27);
      mouth = [(tip[0] + low[0]) / 2, (tip[1] + low[1]) / 2];
    } else {
      const back = jaw(-14 + smile * 10);
      const mid: Pt = [(tip[0] + back[0]) / 2, (tip[1] + back[1]) / 2 + ry * 0.05 * (1 - smile)];
      fline([scr(muz(0, -0.3, 0.06)), tip], 'face.philtrum', 0.85, 26);
      fline([tip, mid, back], 'face.mouth.near', 0.9, 26);
      mouth = mid;
    }
  } else if (mouthVisible) {
    // a dog's nose is a big dark button; a cat's a small pink triangle
    if (dog) addF(mk('shape', ellipsePts(0, 0, 1, 1, 14).map(([x, y]) => scr(muz(x * 0.34, -0.58 + y * 0.2, 0.1))), 'face.nose', { role: 'hair-black', weight: 0.8 }), 25);
    else addF(mk('shape', [scr(muz(-0.24, -0.66, 0.08)), scr(muz(0.24, -0.66, 0.08)), scr(muz(0, -0.36, 0.08))], 'face.nose', { role: 'blush', smooth: true, weight: 0.8 }), 25);
    const smile = clamp(e.mc, -1, 1);
    const skew = e.skew;
    if (e.mo > 0.15) {
      const depth = 0.25 + 1.05 * e.mo;
      const wdt = 0.36 + 0.12 * e.mo + 0.1 * e.mw;
      const uv: Pt[] = [[-wdt, 0.02 - smile * 0.1], [0, -0.06], [wdt, 0.02 - smile * 0.1]];
      for (let i = 1; i < 10; i++) {
        const t = (i / 10) * Math.PI;
        uv.push([wdt * Math.cos(t), 0.02 + depth * Math.sin(t)]);
      }
      const mp = uv.map(([u, v]) => scr(muz(u, v, 0.06)));
      addF(mk('shape', mp, 'face.mouth', { role: 'mouth', weight: 0.85 }), 26);
      if (e.mo > 0.4 && smile < 0.3) {
        // fangs: a hiss or a yowl
        for (const f of [-1, 1]) {
          const fx = f * wdt * 0.55;
          addF(mk('shape', [scr(muz(fx - 0.09, 0.0, 0.08)), scr(muz(fx + 0.09, 0.0, 0.08)), scr(muz(fx, 0.28, 0.08))], `face.fang.${f < 0 ? 'R' : 'L'}`, { role: 'white', smooth: false, weight: 0.5 }), 27);
        }
      } else if (smile > 0.3) {
        addF(mk('shape', ellipsePts(0, 0, 1, 1, 8).map(([x, y]) => scr(muz(x * wdt * 0.5, 0.02 + depth * 0.72 + y * depth * 0.2, 0.07))), 'face.tongue', { role: 'blush', weight: 0.5 }), 27);
      }
      mouth = scr(muz(0, 0.02 + depth * 0.5));
    } else {
      // the cat "w": a short line down from the nose, then a curl each side (up when pleased)
      const cv = 0.14;
      const corner = (f: number): Pt => [f * (0.5 + 0.08 * e.mw), cv - smile * 0.28 - (f === sideS ? skew * 0.15 : 0)];
      fline([scr(muz(0, -0.36)), scr(muz(0, cv))], 'face.philtrum', 0.85, 26);
      for (const f of [-1, 1]) {
        const cr = corner(f);
        const midU = f * 0.26;
        const midV = cv + 0.2 - smile * 0.04 + (e.wob > 0.3 ? 0.06 * Math.sin(f * 3) : 0);
        const pts = [scr(muz(0, cv)), scr(muz(midU, midV)), scr(muz(cr[0], cr[1]))];
        fline(pts, `face.mouth.${f < 0 ? 'R' : 'L'}`, 0.9, 26);
      }
      mouth = scr(muz(0, cv + 0.1));
    }
  }
  // whiskers: three each side, drooping when sad, lifted when pleased or curious
  const droop = clamp(-e.mc * 0.25 + e.py * 0.1, -0.3, 0.35);
  for (const side of dog ? [] : ([-1, 1] as const)) {
    const root0 = muz(side * 0.78, 0.0, 0);
    if (facing(normal(vadd(root0, [0, 0, -m.at[2] * 0.5]), rx, ry, rz)) < -0.05 && muzzleFacing < 0.5) continue;
    if (facing([side, 0, 0.6]) < -0.35) continue;
    [-0.2, 0.05, 0.3].forEach((dv, i) => {
      const root = muz(side * 0.7, dv, 0);
      const spread = (i - 1) * 0.16 + droop;
      const dir: Vec3 = [side * 1, spread, 0.28];
      const len = rx * 0.95;
      const dl = Math.hypot(dir[0], dir[1], dir[2]);
      const tipP = vadd(root, [(dir[0] / dl) * len, (dir[1] / dl) * len, (dir[2] / dl) * len]);
      const midP = vadd(root, [(dir[0] / dl) * len * 0.5, (dir[1] / dl) * len * 0.5 - 0.6 * s, (dir[2] / dl) * len * 0.5]);
      const pts = [scr(root), scr(midP), scr(tipP)];
      if (h.dark) add(mk('fill', strokePoly(pts, 0.7 * s, 0.3 * s), `face.whisker.${side < 0 ? 'R' : 'L'}.${i}`, { role: 'white' }), 28);
      else add(mk('line', pts, `face.whisker.${side < 0 ? 'R' : 'L'}.${i}`, { closed: false, weight: 0.5 }), 28);
    });
  }

  let faceBox: CharacterAnchors['faceBox'] = null;
  if (feat.length) {
    const xs = feat.map((q) => q[0]);
    const ys = feat.map((q) => q[1]);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    faceBox = { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  }
  return {
    items,
    anchors: { mouth, mouthVisible, headTop: [h.c[0], top], head: { cx: h.c[0], cy: h.c[1], r: rx * 1.05 }, faceBox },
  };
}

/** Point on the head ellipsoid at longitude/latitude (degrees, lat + = up), scaled by k. */
function sphere(rx: number, ry: number, rz: number, lon: number, lat: number, k: number): Vec3 {
  const lo = lon * D2R;
  const la = lat * D2R;
  return [k * rx * Math.cos(la) * Math.sin(lo), -k * ry * Math.sin(la), k * rz * Math.cos(la) * Math.cos(lo)];
}
const normal = (p: Vec3, rx: number, ry: number, rz: number): Vec3 => [p[0] / (rx * rx), p[1] / (ry * ry), p[2] / (rz * rz)];

/** A rounded ear from a triangle (base, tip, base). */
function roundEar(tri: readonly Pt[]): Pt[] {
  const [a, t, b] = tri as [Pt, Pt, Pt];
  const mid = (p: Pt, q: Pt, k: number): Pt => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  return [a, mid(a, t, 0.7), mid(mid(a, t, 0.95), mid(b, t, 0.95), 0.5), mid(b, t, 0.7), b];
}

/** Closed outline of a tapered stroke (a light feature line on dark fur). */
function strokePoly(pts: readonly Pt[], w0: number, w1 = w0): Pt[] {
  const st = stroke(pts, w0, w1);
  return st ? outline(st, 0.3) : [];
}
