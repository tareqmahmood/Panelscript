import type { Pt } from '../core/geom.ts';
import { ellipsePts, tube } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { seedOf } from '../core/prng.ts';
import type { BuildOptions, CharacterAnchors, CharacterSpec, ColorRole, Vec3 } from './types.ts';
import { blend, withFace } from './emotions.ts';
import { composePose, dirOf } from './poses.ts';
import type { LimbPose } from './poses.ts';
import { humanRig, proportionsOf, restOf, boneLength } from './rig.ts';
import { HEAD_YAW_LIMIT, lookYaw, resolveYaw } from './views.ts';
import { D2R, clamp, ellipsoidOutline, project, smoothstep, vadd, vnorm, vscale, wrap180 } from './space.ts';
import { headOutline, makeHead } from './head.ts';
import { face } from './face.ts';
import { BAND, maker, sortItems } from './items.ts';
import type { Item } from './items.ts';
import { PARTS, ears } from './parts.ts';
import type { HeadPiece } from './parts.ts';
import { unknown } from './vocab.ts';

const DEFAULT_COLORS: Record<ColorRole, string> = { skin: 'skin', hair: 'brown', top: 'teal', bottom: 'navy', shoes: 'dark', accent: 'mustard' };

export interface BuiltCharacter {
  prims: Prim[];
  anchors: CharacterAnchors;
}

/** Tube through projected points; collapses to a round blob when the limb points at the viewer. */
function limbShape(pts: Pt[], w: number): Pt[] {
  const kept: Pt[] = [];
  for (const p of pts) {
    const q = kept[kept.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.8) kept.push(p);
  }
  if (kept.length < 2) return ellipsePts(kept[0]![0], kept[0]![1], w / 2, w / 2, 14);
  return tube(kept, w);
}

const mirrorPt = (p: Pt): Pt => [-p[0], p[1]];

export function buildCharacter(spec: CharacterSpec, opts: BuildOptions = {}): BuiltCharacter {
  for (const part of spec.parts ?? []) if (!PARTS[part.kind]) unknown('part', part.kind, Object.keys(PARTS));
  const pose = composePose(opts.poses ?? ['standing']);
  const params = withFace(blend(opts.emotions ?? [['neutral', 1]]), opts.face);
  const pointing = !!pose.limbs['forelimb.primary']?.aim;
  const yaw = resolveYaw({ view: opts.view, yaw: opts.yaw, target: opts.target, lookAt: opts.lookAt, pointing });
  // Facing left is facing right mirrored: build at |yaw| and flip x.
  const mirror = yaw < 0;
  const flip = (p: Pt | undefined) => (p && mirror ? mirrorPt(p) : p);
  const out = buildCanonical(spec, opts, pose, params, Math.abs(yaw), flip(opts.target), flip(opts.lookAt), mirror ? -(opts.headYaw ?? 0) : opts.headYaw);
  if (!mirror) return out;
  const swap = (id: string) => id.replace(/\.(L|R)(?=\.|$)/g, (_, s: string) => (s === 'L' ? '.R' : '.L'));
  const prims = out.prims.map((p) => {
    const id = p.id ? swap(p.id) : p.id;
    return { ...p, pts: p.pts.map(mirrorPt), id, seed: id ? seedOf(spec.id, id.slice(spec.id.length + 1)) : p.seed };
  });
  const a = out.anchors;
  return {
    prims,
    anchors: {
      mouth: mirrorPt(a.mouth),
      mouthVisible: a.mouthVisible,
      headTop: mirrorPt(a.headTop),
      head: { cx: -a.head.cx, cy: a.head.cy, r: a.head.r },
      faceBox: a.faceBox ? { ...a.faceBox, x: -(a.faceBox.x + a.faceBox.w) } : null,
    },
  };
}

function buildCanonical(
  spec: CharacterSpec,
  opts: BuildOptions,
  pose: ReturnType<typeof composePose>,
  params: ReturnType<typeof blend>,
  yaw: number,
  target: Pt | undefined,
  lookAt: Pt | undefined,
  headYawOpt: number | undefined,
): BuiltCharacter {
  const P = proportionsOf(spec);
  const rig = humanRig(P);
  const mk = maker(spec.id);
  const color = (r: ColorRole) => spec.colors[r] ?? DEFAULT_COLORS[r];
  const ls = opts.limbScale ?? 1;
  const limbW = P.limbW * ls;
  const legW = P.legW * ls;
  const items: Item[] = [];
  const proj = (p: Vec3) => project(p, yaw);
  const add = pose.add;
  const partDefs = (spec.parts ?? []).map((p) => ({ spec: p, def: PARTS[p.kind]! }));

  // ---- support: legs and pelvis
  const legs: Record<'L' | 'R', { hip: Vec3; knee: Vec3; ankle: Vec3 }> = {} as never;
  const hl = pose.limbs.hindlimb;
  const thigh = boneLength(rig, 'knee.L');
  const shin = boneLength(rig, 'ankle.L');
  let pelvis: Vec3;
  if (pose.support === 'sit') {
    const seat = opts.seatY !== undefined ? -Math.abs(opts.seatY) : -(P.footH + shin + 6);
    pelvis = [0, seat - legW * 0.4, 0];
  } else pelvis = [0, 0, 0];
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    const hip = vadd(pelvis, restOf(rig, `hip.${side}`));
    let up = hl.upper ?? { swing: 0, spread: 4 };
    let lo = hl.lower ?? { swing: 0, spread: 0 };
    if (pose.support === 'sit') {
      // thighs rest on the seat; feet reach the floor if they can, otherwise they dangle
      const groundY = -P.footH;
      const need0 = groundY - (hip[1] + thigh * Math.cos(up.swing * D2R));
      const droop = need0 > shin ? Math.asin(clamp((need0 - shin) / thigh, 0, Math.sin(22 * D2R))) / D2R : 0;
      up = { ...up, swing: up.swing - droop };
      const kneeY = hip[1] + thigh * Math.cos(up.swing * D2R) * Math.cos(up.spread * D2R);
      const need = groundY - kneeY;
      if (need < shin * Math.cos(lo.spread * D2R)) lo = { ...lo, swing: Math.acos(clamp(need / shin, -1, 1)) / D2R };
    }
    const knee = vadd(hip, vscale(dirOf(up, sx), thigh));
    const ankle = vadd(knee, vscale(dirOf(lo, sx), shin));
    legs[side] = { hip, knee, ankle };
  }
  if (pose.support === 'stand') {
    const drop = Math.max(legs.L.ankle[1], legs.R.ankle[1]) + P.footH;
    const sh = (v: Vec3): Vec3 => [v[0], v[1] - drop, v[2]];
    pelvis = sh(pelvis);
    for (const s of ['L', 'R'] as const) legs[s] = { hip: sh(legs[s].hip), knee: sh(legs[s].knee), ankle: sh(legs[s].ankle) };
  }

  // ---- spine, neck, head
  const lean = add['spine.lean'] * D2R;
  const tilt = add['spine.side'] * D2R;
  const up = vnorm([Math.sin(tilt), -Math.cos(lean) * Math.cos(tilt), Math.sin(lean)]);
  const torsoLen = boneLength(rig, 'neck') * (1 - 0.006 * add['spine.lean']);
  const neck = vadd(pelvis, up, torsoLen);
  const ry = P.headR * P.headAspect;
  const pitch = add['head.pitch'];
  const headC = vadd(neck, up, P.neck + ry * 0.92 - add['head.drop'] - add['shoulders.lift'] * 0.5);
  const headC2: Vec3 = [headC[0], headC[1], headC[2] + Math.sin(pitch * D2R) * ry * 0.4];
  const headScr = proj(headC2).p;

  // ---- arms
  const S = P.shoulder;
  const D = 0.62 * (S + 3);
  const handed = spec.handed ?? 'R';
  const shoulderOf = (sx: number): Vec3 => vadd(neck, [sx * S, 5 - add['shoulders.lift'], 0]);
  let primary = handed === 'L' ? 1 : -1;
  if (pose.limbs["forelimb.primary"]?.aim && target) {
    const dL = Math.abs(proj(shoulderOf(1)).p[0] - target[0]);
    const dR = Math.abs(proj(shoulderOf(-1)).p[0] - target[0]);
    if (Math.abs(dL - dR) < 2) primary = proj(shoulderOf(1)).d >= proj(shoulderOf(-1)).d ? 1 : -1;
    else primary = dL < dR ? 1 : -1;
  }
  const c = Math.cos(yaw * D2R);
  const sn = Math.sin(yaw * D2R);
  const camToBody = (u: Pt): Vec3 => [u[0] * c, u[1], u[0] * sn];
  const upper = boneLength(rig, 'elbow.L');
  const fore = boneLength(rig, 'wrist.L');
  // outward screen side per arm for picture-plane gestures; in profile the near arm goes forward
  const outward: Record<number, number> = {};
  for (const sx of [1, -1]) outward[sx] = Math.sign(sx * c + 0.6 * sn) || sx;
  if (outward[1] === outward[-1]) {
    const far = proj(shoulderOf(1)).d < proj(shoulderOf(-1)).d ? 1 : -1;
    outward[far] = -outward[far]!;
  }
  // near profile the head is in the way of a raised arm, so raised angles flatten toward forward
  const flat = 1 - 0.5 * sn ** 4;
  const rigVec = (deg0: number, o: number): Pt => {
    const deg = deg0 > 90 ? 90 + (deg0 - 90) * flat : deg0;
    return [o * Math.sin(deg * D2R), Math.cos(deg * D2R)];
  };
  for (const sx of [1, -1]) {
    const side = sx > 0 ? 'L' : 'R';
    const lp: LimbPose = (sx === primary ? pose.limbs['forelimb.primary'] : pose.limbs['forelimb.other']) ?? {};
    const sh = shoulderOf(sx);
    let dU: Vec3;
    let dF: Vec3;
    if (lp.aim) {
      const s2 = proj(sh).p;
      let u: Pt;
      if (target) {
        const dx = target[0] - s2[0];
        const dy = target[1] - s2[1];
        const l = Math.hypot(dx, dy) || 1;
        u = [dx / l, dy / l];
      } else {
        const side2 = sn > 0.2 ? 1 : Math.sign(proj([sx, 0, 0]).p[0]) || 1;
        u = [side2, -0.05];
      }
      const ul = Math.hypot(u[0], u[1] + 0.14);
      dU = camToBody([u[0] / ul, (u[1] + 0.14) / ul]);
      dF = camToBody(u);
    } else if (lp.screen) {
      dU = camToBody(rigVec(lp.screen.upper, outward[sx]!));
      dF = camToBody(rigVec(lp.screen.lower, outward[sx]!));
    } else {
      dU = dirOf(lp.upper ?? { swing: 0, spread: 11 }, sx);
      dF = dirOf(lp.lower ?? { swing: 6, spread: 5 }, sx);
    }
    const wS = smoothstep(0.8, 0.98, sn);
    if (lp.side && wS > 0) {
      const isNear = proj(sh).d >= proj(shoulderOf(-sx)).d;
      const sa = isNear ? lp.side.near : lp.side.far;
      const rv = (deg: number): Pt => [Math.sin(deg * D2R), Math.cos(deg * D2R)];
      const mix = (d: Vec3, e: Vec3) => vnorm([d[0] + (e[0] - d[0]) * wS, d[1] + (e[1] - d[1]) * wS, d[2] + (e[2] - d[2]) * wS]);
      dU = mix(dU, camToBody(rv(sa.upper)));
      dF = mix(dF, camToBody(rv(sa.lower)));
    }
    const handOver = !!(lp.side?.farHandFront && wS > 0.5 && proj(sh).d < proj(shoulderOf(-sx)).d);
    const el = vadd(sh, dU, upper);
    const wr = vadd(el, dF, fore);
    const arm = [sh, el, wr].map(proj);
    const meanD = arm.reduce((s, q) => s + q.d, 0) / 3;
    const depth = meanD > -0.35 * D ? 100 + meanD : -50 + meanD;
    // a raised arm on the near side passes in front of the head
    const band = meanD > 0.3 * P.headR && wr[1] < neck[1] ? BAND.front : BAND.body;
    const role = color('top');
    items.push({ prim: mk('shape', limbShape(arm.map((q) => q.p), limbW), `arm.${side}`, { role, shade: true }), band, depth });
    const hand = lp.hand ?? 'fist';
    const k = limbW / 8.5;
    if (hand === 'point') {
      const a = proj(vadd(wr, dF, 2)).p;
      const b = proj(vadd(wr, dF, 11 * k)).p;
      items.push({ prim: mk('shape', limbShape([a, b], 3.6 * k), `hand.${side}.finger`, { role: color('skin') }), band, depth: depth + 0.01 });
    }
    const hc = proj(vadd(wr, dF, hand === 'open' ? 3 : 2)).p;
    let handPts: Pt[];
    if (hand === 'open') {
      const f = proj(vadd(wr, dF, 6)).p;
      const ax = Math.atan2(f[1] - hc[1], f[0] - hc[0]);
      handPts = ellipsePts(0, 0, limbW * 0.8, limbW * 0.62, 14).map(([x, y]) => [hc[0] + x * Math.cos(ax) - y * Math.sin(ax), hc[1] + x * Math.sin(ax) + y * Math.cos(ax)] as Pt);
    } else handPts = ellipsePts(hc[0], hc[1], limbW * 0.62, limbW * 0.62, 14);
    items.push({ prim: mk('shape', handPts, `hand.${side}`, { role: color('skin') }), band, depth: handOver ? 300 : depth + 0.02 });
  }

  // ---- legs and shoes
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    const { hip, knee, ankle } = legs[side];
    const pr = [hip, knee, ankle].map(proj);
    const rel = (pr[1]!.d + pr[2]!.d) / 2 - pr[0]!.d;
    const meanD = (pr[0]!.d + pr[1]!.d + pr[2]!.d) / 3;
    const depth = rel > 0.4 * thigh ? 50 + meanD : -100 + meanD;
    items.push({ prim: mk('shape', limbShape(pr.map((q) => q.p), legW), `leg.${side}`, { role: color('bottom'), shade: true }), band: BAND.body, depth });
    const shoe = ellipsoidOutline(vadd(ankle, [sx * 2, legW * 0.25, legW * 0.38]), [legW * 0.72, legW * 0.45, legW * 0.98], yaw);
    items.push({ prim: mk('shape', shoe.pts, `shoe.${side}`, { role: color('shoes') }), band: BAND.body, depth: depth + 0.01 });
  }

  // ---- torso (prototype outline, with yaw-projected widths)
  const nk = proj(neck).p;
  const hp2 = proj(pelvis).p;
  const tdRaw: Pt = [nk[0] - hp2[0], nk[1] - hp2[1]];
  const tl = Math.hypot(tdRaw[0], tdRaw[1]) || 1;
  const td: Pt = [tdRaw[0] / tl, tdRaw[1] / tl];
  const pd: Pt = [-td[1], td[0]];
  const pdx: Pt = pd[0] < 0 ? [-pd[0], -pd[1]] : pd;
  const H = P.hip;
  const wT = Math.hypot((S + 3) * c, D * sn);
  const wH = Math.hypot((H + 5) * c, 0.8 * (H + 5) * sn);
  const ext = Math.max(3, ...partDefs.map((p) => p.def.torsoExt ?? 0));
  const at = (o: Pt, k: number, j: number): Pt => [o[0] + pdx[0] * k + td[0] * j, o[1] + pdx[1] * k + td[1] * j];
  // in profile, a chest curve on the facing side and a slight back curve (shoulder blades, waist)
  const pf = sn * sn;
  const mid = (f: number): Pt => [nk[0] + (hp2[0] - nk[0]) * f, nk[1] + (hp2[1] - nk[1]) * f];
  const wAt = (f: number) => wT + (wH - wT) * f;
  const torso: Pt[] = [
    at(nk, -wT, -3),
    at(nk, wT, -3),
    at(mid(0.32), wAt(0.32) + 3 * pf, 0),
    at(mid(0.7), wAt(0.7) - 0.5 * pf, 0),
    at(hp2, wH - 1, 4),
    at(hp2, wH, -ext),
    at(hp2, -wH, -ext),
    at(hp2, -wH + 1, 4),
    at(mid(0.62), -wAt(0.62) + 1.2 * pf, 0),
    at(mid(0.22), -wAt(0.22) - 1.6 * pf, 0),
  ];
  items.push({ prim: mk('shape', torso, 'torso', { role: color('top'), shade: true }), band: BAND.body, depth: 0 });
  const nb = proj(vadd(neck, up, -3)).p;
  const nt = proj(vadd(neck, up, P.neck + 7)).p;
  items.push({ prim: mk('shape', limbShape([nb, nt], P.neckW), 'neck', { role: color('skin') }), band: BAND.body, depth: 5 });

  for (const { spec: ps, def } of partDefs) {
    if (def.body)
      items.push(
        ...def.body({ yaw, mk, color: (r) => color(r), neck, up, shoulder: S, depth: D, neckW: P.neckW, torso: torsoLen }),
      );
    void ps;
  }

  // ---- head
  let rel = headYawOpt !== undefined ? clamp(headYawOpt, -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT) : lookAt ? lookYaw(yaw, headScr, lookAt) : 0;
  rel = clamp(rel, -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT);
  const h = makeHead(headScr[0], headScr[1], P.headR, P.headAspect, wrap180(yaw + rel), pitch, add['head.roll']);
  const look = lookAt ?? target;
  let gaze: Pt = [0, 0];
  if (look) {
    const dx = look[0] - h.cx;
    const dy = look[1] - h.cy;
    const l = Math.hypot(dx, dy) || 1;
    gaze = [dx / l, (dy / l) * 0.6];
  }
  const pieces: HeadPiece[] = [{ prim: mk('shape', headOutline(h), 'head', { role: color('skin') }), rank: 0 }];
  const fo = face(h, params, opts.eyes ?? 'dot', mk, gaze);
  pieces.push(...fo.pieces);
  if ((spec.face?.ears ?? 'round') !== 'none') pieces.push(...ears(h, mk));
  for (const { spec: ps, def } of partDefs)
    if (def.head) pieces.push(...def.head({ h, mk, color: (r) => color(r), part: ps }));
  for (const p of pieces)
    items.push({ prim: p.prim, band: BAND.head, depth: p.behind ? -50 + ((p.depth ?? -h.r) / h.r) * 10 : p.rank });

  const prims = sortItems(items);
  let top = Infinity;
  for (const p of prims) if (p.depth !== undefined && p.depth >= BAND.head * 1000 - 100) for (const q of p.pts) top = Math.min(top, q[1]);
  const fp = fo.featurePts;
  let faceBox: CharacterAnchors['faceBox'] = null;
  if (fp.length) {
    const xs = fp.map((q) => q[0]);
    const ys = fp.map((q) => q[1]);
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    faceBox = { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  }
  return {
    prims,
    anchors: {
      mouth: fo.mouth,
      mouthVisible: fo.mouthVisible,
      headTop: [h.cx, top],
      head: { cx: h.cx, cy: h.cy, r: h.r },
      faceBox,
    },
  };
}
