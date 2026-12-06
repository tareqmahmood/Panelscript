import type { Pt } from '../core/geom.ts';
import { ellipsePts, tube } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { seedOf } from '../core/prng.ts';
import type { BuildOptions, CharacterAnchors, CharacterSpec, ColorRole, Vec3 } from './types.ts';
import { blend, withFace } from './emotions.ts';
import { applyHolding, composePose, dirOf } from './poses.ts';
import type { LimbPose } from './poses.ts';
import { humanRig, proportionsOf, restOf, boneLength } from './rig.ts';
import { HEAD_YAW_LIMIT, lookYaw, resolveYaw } from './views.ts';
import { D2R, clamp, ellipsoidOutline, project, smoothstep, vadd, vnorm, vscale, vsub, wrap180 } from './space.ts';
import { headOutline, makeHead } from './head.ts';
import { face } from './face.ts';
import { BAND, maker, sortItems } from './items.ts';
import type { Item } from './items.ts';
import { PARTS, ears } from './parts.ts';
import type { HeadPiece } from './parts.ts';
import { unknown } from './vocab.ts';
import { drawCat } from './cat-draw.ts';
import { DEFAULT_CAT } from './cat.ts';
import { DEFAULT_ROBOT, ROBOT_ROLES, robotHead } from './robot.ts';
import { robotBase, robotTorso } from './robot-body.ts';
import { ik } from './ik.ts';
export { ik } from './ik.ts';

/** Skin tones dark enough that ink eye dots need a catchlight to stay legible. */
export const DARK_SKIN: ReadonlySet<string> = new Set(['skin-brown', 'skin-deep']);

const DEFAULT_COLORS: Record<ColorRole, string> = { skin: 'skin', hair: 'hair-brown', top: 'teal', bottom: 'navy', shoes: 'dark', accent: 'mustard' };

/**
 * Hair used to take clothing roles ('brown', 'dark', 'red', ...), which spot styles turn into ink
 * or the character's spot colour. Those names now mean the natural hair colour; dyed colours
 * ('hair-pink', 'hair-blue', 'hair-purple') only come from an explicit choice.
 */
const LEGACY_HAIR: Readonly<Record<string, string>> = {
  brown: 'hair-brown', brown2: 'hair-dark-brown', dark: 'hair-black', red: 'hair-auburn', mustard: 'hair-blonde', white: 'hair-white',
};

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
  if (spec.rig === 'cat') return buildCat(spec, opts);
  const pose = composePose(opts.poses ?? ['standing']);
  if (opts.hold) applyHolding(pose, opts.hold);
  const params = withFace(blend(opts.emotions ?? [['neutral', 1]]), opts.face);
  const pointing = !!pose.limbs['forelimb.primary']?.aim;
  const yaw = resolveYaw({ view: opts.view, yaw: opts.yaw, target: opts.target, lookAt: opts.lookAt, pointing });
  // Facing left is facing right mirrored: build at |yaw| and flip x.
  const mirror = yaw < 0;
  const flip = (p: Pt | undefined) => (p && mirror ? mirrorPt(p) : p);
  const out = buildCanonical(spec, opts, pose, params, Math.abs(yaw), flip(opts.target), flip(opts.lookAt), opts.headYaw === undefined ? undefined : mirror ? -opts.headYaw : opts.headYaw);
  return mirror ? mirrored(spec.id, out) : out;
}

/** A cat: its own rig, poses and face (cat.ts, cat-draw.ts), on the same yaw and mirroring rules. */
function buildCat(spec: CharacterSpec, opts: BuildOptions): BuiltCharacter {
  const params = withFace(blend(opts.emotions ?? [['neutral', 1]]), opts.face);
  const poses = opts.poses ?? ['standing'];
  const pointing = poses.includes('pointing') && !!opts.target;
  const yaw = resolveYaw({ view: opts.view, yaw: opts.yaw, target: opts.target, lookAt: opts.lookAt, pointing });
  const mirror = yaw < 0;
  const flip = (p: Pt | undefined) => (p && mirror ? mirrorPt(p) : p);
  const headYaw = opts.headYaw === undefined ? undefined : mirror ? -opts.headYaw : opts.headYaw;
  const r = drawCat(spec.id, spec.cat ?? DEFAULT_CAT, maker(spec.id), { yaw: Math.abs(yaw), poses, face: params, headYaw, lookAt: flip(opts.lookAt), target: flip(opts.target) });
  const out: BuiltCharacter = { prims: sortItems(r.items), anchors: r.anchors };
  return mirror ? mirrored(spec.id, out) : out;
}

/** Mirror a canonical (right-facing) build to face left: x flips and L/R part ids swap. */
function mirrored(id: string, out: BuiltCharacter): BuiltCharacter {
  const swap = (pid: string) => pid.replace(/\.(L|R)(?=\.|$)/g, (_, s: string) => (s === 'L' ? '.R' : '.L'));
  const prims = out.prims.map((p) => {
    const pid = p.id ? swap(p.id) : p.id;
    return { ...p, pts: p.pts.map(mirrorPt), id: pid, seed: pid ? seedOf(id, pid.slice(id.length + 1)) : p.seed };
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
      ...(a.holdOrder ? { holdOrder: a.holdOrder.map(swap) } : {}),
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
  const color = (r: ColorRole) => {
    const c = spec.colors[r] ?? DEFAULT_COLORS[r];
    return r === 'hair' ? (LEGACY_HAIR[c] ?? c) : c;
  };
  const ls = opts.limbScale ?? 1;
  const limbW = P.limbW * ls;
  const legW = P.legW * ls;
  const items: Item[] = [];
  const proj = (p: Vec3) => project(p, yaw);
  const add = pose.add;
  // robots: the same skeleton and poses, mechanical parts (robot.ts); no hair or clothes parts
  const robot = spec.rig === 'robot' ? (spec.robot ?? DEFAULT_ROBOT) : undefined;
  const wheels = !!robot?.wheels;
  const allParts = robot ? [] : (spec.parts ?? []).map((p) => ({ spec: p, def: PARTS[p.kind]! }));
  // a head covering hides the hair under it (and a hijab the ears)
  const hideHair = allParts.some((p) => p.def.hides?.hair);
  const hideEars = allParts.some((p) => p.def.hides?.ears);
  const partDefs = hideHair ? allParts.filter((p) => !p.spec.kind.startsWith('hair.')) : allParts;
  const shortSleeves = partDefs.some((p) => p.def.sleeves === 'short');
  const bareLegs = partDefs.some((p) => p.def.bareLegs);

  // ---- support: legs and pelvis
  const legs: Record<'L' | 'R', { hip: Vec3; knee: Vec3; ankle: Vec3 }> = {} as never;
  const hl = pose.limbs.hindlimb;
  const thigh = boneLength(rig, 'knee.L');
  const shin = boneLength(rig, 'ankle.L');
  let pelvis: Vec3;
  // a wheel base stands the hips at leg height, sitting or not
  const wheelR = (P.thigh + P.shin) * 0.24;
  if (wheels) pelvis = [0, -(P.thigh + P.shin + P.footH) * 0.98, 0];
  else if (pose.support === 'sit') {
    const seat = opts.seatY !== undefined ? -Math.abs(opts.seatY) : -(P.footH + shin + 6);
    pelvis = [0, seat - legW * 0.4, 0];
  } else pelvis = [0, 0, 0];
  const legPrimary = (spec.handed ?? 'R') === 'L' ? 1 : -1;
  const crouch = pose.support === 'stand' ? add['hips.crouch'] : 0;
  const cross = pose.support === 'stand' ? add['legs.cross'] : 0;
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    const hip = vadd(pelvis, restOf(rig, `hip.${side}`));
    const other = sx !== legPrimary;
    let up = (other ? hl.alt?.upper : undefined) ?? hl.upper ?? { swing: 0, spread: 4 };
    let lo = (other ? hl.alt?.lower : undefined) ?? hl.lower ?? { swing: 0, spread: 0 };
    if (crouch > 0) {
      // knees forward and apart, shins back: the hips drop and the feet stay under them
      up = { swing: up.swing + 78 * crouch, spread: up.spread + 9 * crouch };
      lo = { swing: lo.swing - 62 * crouch, spread: lo.spread + 2 * crouch };
    }
    if (cross > 0 && other) {
      // the other leg crosses in front of the standing one at the ankle
      up = { swing: up.swing + 8 * cross, spread: up.spread - 9 * cross };
      lo = { swing: lo.swing + 2 * cross, spread: lo.spread - 15 * cross };
    }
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
  if (pose.support === 'stand' && !wheels) {
    const drop = Math.max(legs.L.ankle[1], legs.R.ankle[1]) + P.footH;
    const sh = (v: Vec3): Vec3 => [v[0], v[1] - drop, v[2]];
    pelvis = sh(pelvis);
    for (const s of ['L', 'R'] as const) legs[s] = { hip: sh(legs[s].hip), knee: sh(legs[s].knee), ankle: sh(legs[s].ankle) };
  }

  // ---- spine, neck, head
  const stoop = P.stoop ?? 0;
  const lean = (add['spine.lean'] + stoop) * D2R;
  const tilt = add['spine.side'] * D2R;
  const up = vnorm([Math.sin(tilt), -Math.cos(lean) * Math.cos(tilt), Math.sin(lean)]);
  const torsoLen = boneLength(rig, 'neck') * (1 - 0.006 * add['spine.lean']);
  const neck = vadd(pelvis, up, torsoLen);
  const ry = P.headR * P.headAspect;
  // a stooped back keeps the face level: the head pitches back by most of the stoop
  const pitch = add['head.pitch'] - stoop * 0.8;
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
  // a hand on the face or chin uses the arm nearer the viewer, so it isn't hidden behind the head
  const faceReach = (lp?: LimbPose) => lp?.reach?.at === 'face' || lp?.reach?.at === 'chin' || lp?.reach?.at === 'ear';
  if (faceReach(pose.limbs['forelimb.primary']) && Math.abs(sn) > 0.3) primary = proj(shoulderOf(1)).d > proj(shoulderOf(-1)).d ? 1 : -1;
  // a held prop goes in the nearer hand, so it is shown in front of the body
  if (pose.owner['forelimb.primary'] === 'holding' && Math.abs(sn) > 0.3) primary = proj(shoulderOf(1)).d > proj(shoulderOf(-1)).d ? 1 : -1;
  // IK targets (body frame) for `reach` gestures
  const ry0 = P.headR * P.headAspect;
  const reachTarget = (at: NonNullable<LimbPose['reach']>['at'], sx: number, sh: Vec3): Vec3 => {
    const hr = P.headR;
    switch (at) {
      case 'face':
        return vadd(headC2, [sx * 0.08 * hr, 0.3 * ry0, 1.02 * hr]);
      case 'chin':
        return vadd(headC2, [sx * 0.12 * hr, 0.98 * ry0, 0.5 * hr]);
      case 'ear':
        return vadd(headC2, [sx * 0.98 * hr, 0.42 * ry0, 0.38 * hr]);
      case 'hip':
        return vadd(pelvis, [sx * (P.hip + 3.5), -7, 1]);
      case 'desk':
        return vadd(sh, [-sx * 0.28 * fore, upper * 0.88, upper * 0.42 + fore * 0.92]);
      case 'elbow':
        return elbows[-sx] ? vadd(elbows[-sx]!, [sx * 1.5, 3.5, 3]) : vadd(sh, [-sx * S, upper, fore * 0.6]);
      case 'present':
        // forearm forward at chest height, the hand a little out from the body's centre line
        return vadd(sh, [-sx * 0.2 * S, upper * 0.66, upper * 0.3 + fore * 0.86]);
      case 'present-low':
        return vadd(sh, [sx * 0.15 * S, upper * 0.86, upper * 0.22 + fore * 0.72]);
    }
  };
  const elbows: Record<number, Vec3 | undefined> = {};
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
  // the primary arm first, so the other arm can reach for its elbow; drawn in a fixed order below
  const chains: Record<number, { dU: Vec3; dF: Vec3; lp: LimbPose }> = {};
  for (const sx of [primary, -primary]) {
    const lp: LimbPose = (sx === primary ? pose.limbs['forelimb.primary'] : pose.limbs['forelimb.other']) ?? {};
    const sh = shoulderOf(sx);
    let dU: Vec3;
    let dF: Vec3;
    if (lp.reach) {
      const pole: Vec3 = [sx * lp.reach.pole[0], lp.reach.pole[1], lp.reach.pole[2]];
      const [el, wr] = ik(sh, reachTarget(lp.reach.at, sx, sh), upper, fore, pole);
      dU = vnorm(vsub(el, sh));
      dF = vnorm(vsub(wr, el));
    } else if (lp.aim) {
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
    elbows[sx] = vadd(sh, dU, upper);
    chains[sx] = { dU, dF, lp };
  }
  const holding: [number, string][] = [];
  for (const sx of [1, -1]) {
    const side = sx > 0 ? 'L' : 'R';
    const { dU, dF, lp } = chains[sx]!;
    const sh = shoulderOf(sx);
    const handOver = !!(lp.side?.farHandFront && smoothstep(0.8, 0.98, sn) > 0.5 && proj(sh).d < proj(shoulderOf(-sx)).d);
    const el = vadd(sh, dU, upper);
    const wr = vadd(el, dF, fore);
    const arm = [sh, el, wr].map(proj);
    const meanD = arm.reduce((s, q) => s + q.d, 0) / 3;
    const depth = meanD > -0.35 * D ? 100 + meanD : -50 + meanD;
    // a raised arm on the near side passes in front of the head
    const overFace = faceReach(lp) && arm[2]!.d > proj(headC2).d;
    const band = overFace || (meanD > 0.3 * P.headR && wr[1] < neck[1]) ? BAND.front : BAND.body;
    const role = color('top');
    if (robot) {
      // segmented arm: ball joints at the shoulder and elbow, a slightly thicker forearm
      const [ps, pe, pw] = arm.map((q) => q.p) as [Pt, Pt, Pt];
      items.push({ prim: mk('shape', limbShape([ps, pe], limbW * 0.72), `arm.${side}.upper`, { role: ROBOT_ROLES.limb, shade: true }), band, depth });
      items.push({ prim: mk('shape', limbShape([pe, pw], limbW * 0.9), `arm.${side}`, { role: ROBOT_ROLES.limb, shade: true }), band, depth: depth + 0.004 });
      items.push({ prim: mk('shape', ellipsePts(ps[0], ps[1], limbW * 0.62, limbW * 0.62, 12), `arm.${side}.shoulder`, { role: ROBOT_ROLES.joint }), band, depth: depth + 0.002 });
      items.push({ prim: mk('shape', ellipsePts(pe[0], pe[1], limbW * 0.52, limbW * 0.52, 12), `arm.${side}.elbow`, { role: ROBOT_ROLES.joint }), band, depth: depth + 0.003 });
    } else if (shortSleeves) {
      // bare arm, with a short sleeve over the shoulder and the top of the upper arm
      items.push({ prim: mk('shape', limbShape(arm.map((q) => q.p), limbW * 0.92), `arm.${side}`, { role: color('skin') }), band, depth });
      const sl = [sh, vadd(sh, dU, upper * 0.5)].map((v) => proj(v).p);
      items.push({ prim: mk('shape', limbShape(sl, limbW * 1.18), `sleeve.${side}`, { role, shade: true }), band, depth: depth + 0.005 });
    } else items.push({ prim: mk('shape', limbShape(arm.map((q) => q.p), limbW), `arm.${side}`, { role, shade: true }), band, depth });
    const hand = lp.hand ?? 'fist';
    const k = limbW / 8.5;
    if (hand === 'point') {
      const a = proj(vadd(wr, dF, 2)).p;
      const b = proj(vadd(wr, dF, 11 * k)).p;
      items.push({ prim: mk('shape', limbShape([a, b], 3.6 * k), `hand.${side}.finger`, { role: robot ? ROBOT_ROLES.joint : color('skin') }), band, depth: depth + 0.01 });
    }
    const hc = proj(vadd(wr, dF, hand === 'open' ? 3 : 2)).p;
    let handPts: Pt[];
    if (hand === 'open') {
      const f = proj(vadd(wr, dF, 6)).p;
      const ax = Math.atan2(f[1] - hc[1], f[0] - hc[0]);
      handPts = ellipsePts(0, 0, limbW * 0.8, limbW * 0.62, 14).map(([x, y]) => [hc[0] + x * Math.cos(ax) - y * Math.sin(ax), hc[1] + x * Math.sin(ax) + y * Math.cos(ax)] as Pt);
    } else handPts = ellipsePts(hc[0], hc[1], limbW * 0.62, limbW * 0.62, 14);
    items.push({ prim: mk('shape', handPts, `hand.${side}`, { role: robot ? ROBOT_ROLES.joint : color('skin') }), band, depth: handOver ? 300 : depth + 0.02 });
    if (lp.reach?.at === 'present' || lp.reach?.at === 'present-low' || lp.reach?.at === 'ear')
      holding.push([lp.reach.at === 'ear' ? -1 : lp.reach.at === 'present' ? 0 : 1, `${spec.id}.hand.${side}`]);
  }

  // ---- legs and shoes (or a wheel base)
  if (wheels) items.push(...robotBase(mk, proj, pelvis, P, yaw, wheelR, color('top')));
  for (const side of ['L', 'R'] as const) {
    if (wheels) break;
    const sx = side === 'L' ? 1 : -1;
    const { hip, knee, ankle } = legs[side];
    const pr = [hip, knee, ankle].map(proj);
    const rel = (pr[1]!.d + pr[2]!.d) / 2 - pr[0]!.d;
    const meanD = (pr[0]!.d + pr[1]!.d + pr[2]!.d) / 3;
    const depth = rel > 0.4 * thigh ? 50 + meanD : -100 + meanD;
    const legRole = bareLegs ? color('skin') : color('bottom');
    if (robot) {
      const [ph, pk, pa] = pr.map((q) => q.p) as [Pt, Pt, Pt];
      items.push({ prim: mk('shape', limbShape([ph, pk], legW * 0.74), `leg.${side}.upper`, { role: ROBOT_ROLES.limb, shade: true }), band: BAND.body, depth });
      items.push({ prim: mk('shape', limbShape([pk, pa], legW * 0.9), `leg.${side}`, { role: ROBOT_ROLES.limb, shade: true }), band: BAND.body, depth: depth + 0.004 });
      items.push({ prim: mk('shape', ellipsePts(pk[0], pk[1], legW * 0.55, legW * 0.55, 12), `leg.${side}.knee`, { role: ROBOT_ROLES.joint }), band: BAND.body, depth: depth + 0.006 });
      const foot = ellipsoidOutline(vadd(ankle, [sx * 1.5, legW * 0.3, legW * 0.45]), [legW * 0.8, legW * 0.45, legW * 1.15], yaw);
      items.push({ prim: mk('shape', foot.pts, `shoe.${side}`, { role: ROBOT_ROLES.joint }), band: BAND.body, depth: depth + 0.01 });
      continue;
    }
    items.push({ prim: mk('shape', limbShape(pr.map((q) => q.p), bareLegs ? legW * 0.85 : legW), `leg.${side}`, { role: legRole, shade: !bareLegs }), band: BAND.body, depth });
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
  const belly = P.belly ?? 0;
  const mid = (f: number): Pt => [nk[0] + (hp2[0] - nk[0]) * f, nk[1] + (hp2[1] - nk[1]) * f];
  const wAt = (f: number) => wT + (wH - wT) * f;
  const torso: Pt[] = [
    at(nk, -wT, -3),
    at(nk, wT, -3),
    at(mid(0.32), wAt(0.32) + 3 * pf, 0),
    at(mid(0.7), wAt(0.7) - 0.5 * pf + belly * (5 * Math.abs(c) + 9 * pf), 0),
    at(hp2, wH - 1, 4),
    at(hp2, wH, -ext),
    at(hp2, -wH, -ext),
    at(hp2, -wH + 1, 4),
    at(mid(0.62), -wAt(0.62) + 1.2 * pf - belly * 5 * Math.abs(c), 0),
    at(mid(0.22), -wAt(0.22) - 1.6 * pf, 0),
  ];
  const nb = proj(vadd(neck, up, -3)).p;
  const nt = proj(vadd(neck, up, P.neck + 7)).p;
  if (robot) {
    items.push(...robotTorso(mk, proj, pelvis, neck, up, S, D, P, yaw, color('top'), color('accent')));
    items.push({ prim: mk('shape', limbShape([nb, nt], P.neckW * 0.62), 'neck', { role: ROBOT_ROLES.limb }), band: BAND.body, depth: 5 });
    const nm = proj(vadd(neck, up, P.neck * 0.5 + 2)).p;
    items.push({ prim: mk('shape', limbShape([[nm[0] - 0.01, nm[1] - 1.2], [nm[0], nm[1] + 1.2]], P.neckW * 0.95), 'neck.ring', { role: ROBOT_ROLES.joint }), band: BAND.body, depth: 5.01 });
  } else {
    items.push({ prim: mk('shape', torso, 'torso', { role: color('top'), shade: true }), band: BAND.body, depth: 0 });
    items.push({ prim: mk('shape', limbShape([nb, nt], P.neckW), 'neck', { role: color('skin') }), band: BAND.body, depth: 5 });
  }

  for (const { spec: ps, def } of partDefs) {
    if (def.body)
      items.push(
        ...def.body({
          yaw, mk, color: (r) => color(r), part: ps, P, pelvis, legs, support: pose.support, head: headC2,
          neck, up, shoulder: S, depth: D, neckW: P.neckW, torso: torsoLen,
        }),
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
  let fo: { pieces: HeadPiece[]; mouth: Pt; mouthVisible: boolean; featurePts: Pt[] };
  const pieces: HeadPiece[] = [];
  let robotTop = Infinity;
  if (robot) {
    const rh = robotHead({
      cx: h.cx, cy: h.cy, r: P.headR, aspect: P.headAspect, yaw: wrap180(yaw + rel), pitch, roll: add['head.roll'], look: robot, face: params,
      thinking: pose.names.includes('thinking'), mk, shell: color('top'), accent: spec.colors.accent ?? 'red', gaze,
    });
    fo = { pieces: rh.pieces, mouth: rh.mouth, mouthVisible: rh.mouthVisible, featurePts: rh.featurePts };
    pieces.push(...rh.pieces);
    robotTop = rh.top;
  } else {
    pieces.push({ prim: mk('shape', headOutline(h), 'head', { role: color('skin') }), rank: 0 });
    fo = face(h, params, opts.eyes ?? 'dot', mk, gaze, { skin: color('skin'), dark: DARK_SKIN.has(color('skin')) });
    pieces.push(...fo.pieces);
    if ((spec.face?.ears ?? 'round') !== 'none' && !hideEars) pieces.push(...ears(h, mk, color('skin')));
  }
  for (const { spec: ps, def } of partDefs)
    if (def.head) pieces.push(...def.head({ h, mk, color: (r) => color(r), part: ps, face: params }));
  for (const p of pieces) {
    if (p.back) items.push({ prim: p.prim, band: BAND.back, depth: (p.depth ?? 0) / h.r });
    else items.push({ prim: p.prim, band: BAND.head, depth: p.behind ? -50 + ((p.depth ?? -h.r) / h.r) * 10 : p.rank });
  }

  const prims = sortItems(items);
  let top = Infinity;
  for (const p of prims) if (p.depth !== undefined && p.depth >= BAND.head * 1000 - 100) for (const q of p.pts) top = Math.min(top, q[1]);
  if (robot) top = Math.min(top, robotTop);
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
      ...(holding.length ? { holdOrder: holding.sort((a, b) => a[0] - b[0]).map(([, id]) => id) } : {}),
    },
  };
}
