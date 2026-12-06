/**
 * The cat: a quadruped rig as data (doc section 2), its poses, and the skeleton solver. The body
 * frame is the human one (x = the cat's left, y down, z = forward), so the same yaw system turns
 * it: front view looks the cat in the face, profile right shows it walking to screen right, and
 * left views are right views mirrored. Drawing is in cat-draw.ts.
 *
 * Proportions are px at strip scale for an average adult cat (head about 0.55 of a human head),
 * scaled by the look: `small`, `kitten` (bigger head, short legs), `chonky` (wide, round body).
 */
import type { Rig, Vec3 } from './types.ts';
import { ik } from './ik.ts';
import { D2R, clamp, vadd, vscale, vsub } from './space.ts';
import { unknown } from './vocab.ts';

/** What a cat looks like: coat, pattern, build and features (from the shorthand words). */
export interface CatLook {
  /** A dog is the same quadruped with a longer muzzle and legs, hanging ears, a black nose and no whiskers. */
  species?: 'cat' | 'dog';
  /** Palette role of the base coat. */
  fur: string;
  /** points: dark ears, mask, socks and tail (Siamese); spotted: small dark spots (Bengal). */
  pattern: 'plain' | 'tabby' | 'calico' | 'tuxedo' | 'points' | 'spotted';
  /** Palette role of tabby stripes, colour points or spots (a darker shade of the coat). */
  stripe: string;
  /** Calico patch colours (default mustard and black). */
  patches?: [string, string];
  fluffy: boolean;
  chonky: boolean;
  kitten: boolean;
  /** Overall scale: small 0.85, average 1, big 1.15. */
  size: number;
  /** floppy: a dog's hanging ears. */
  ears: 'pointed' | 'round' | 'folded' | 'floppy';
  /** Tail length (1 = long) and curl (0..1, how much the tip hooks). */
  tail: { length: number; curl: number };
  /** Pupil kit: vertical slits (default) or round. Wide eyes (fear, surprise) always go round. */
  eyes: 'slit' | 'round';
  /** Palette role of the eyes (iris). */
  eyeColor: string;
}

export const DEFAULT_CAT: CatLook = {
  fur: 'hair-grey', pattern: 'plain', stripe: 'sheen', fluffy: false, chonky: false, kitten: false, size: 1,
  ears: 'pointed', tail: { length: 1, curl: 0.3 }, eyes: 'slit', eyeColor: 'leaf',
};

/** A dog: golden, floppy-eared, round brown eyes, a wagging tail. */
export const DEFAULT_DOG: CatLook = {
  species: 'dog', fur: 'mustard', pattern: 'plain', stripe: 'hair-auburn', fluffy: false, chonky: false, kitten: false, size: 1.12,
  ears: 'floppy', tail: { length: 0.8, curl: 0.15 }, eyes: 'round', eyeColor: 'hair-dark-brown',
};

/** Cat dimensions in px (body frame), from the look. */
export interface CatDims {
  /** Hips centre to chest centre. */
  L: number;
  /** Body ellipsoid radii [lateral, vertical, long]. */
  hips: Vec3;
  belly: Vec3;
  chest: Vec3;
  /** Joint offsets: shoulder from the chest centre, hip joint from the hips centre (x = +side). */
  shoulder: Vec3;
  hipJ: Vec3;
  fu: number;
  fl: number;
  ht: number;
  hs: number;
  hm: number;
  /** Leg radii at the top, the middle joint and the paw. */
  frontW: [number, number, number];
  hindW: [number, number, number, number];
  paw: number;
  neck: number;
  head: Vec3;
  muzzle: { at: Vec3; r: Vec3 };
  ear: number;
  tail: number[];
  tailW: [number, number];
}

export function catDims(look: CatLook): CatDims {
  const s = look.size * (look.kitten ? 0.66 : 1);
  const hs = look.size * (look.kitten ? 0.86 : 1);
  const dog = look.species === 'dog';
  const leg = s * (look.chonky ? 0.9 : 1) * (look.kitten ? 0.92 : 1) * (dog ? 1.06 : 1);
  const bw = look.chonky ? 1.5 : 1;
  const bh = look.chonky ? 1.22 : 1;
  const fl = look.fluffy ? 1.08 : 1;
  const r = (v: Vec3, k = 1): Vec3 => [v[0] * s * bw * fl * k, v[1] * s * bh * fl * k, v[2] * s * (look.chonky ? 1.08 : 1) * k];
  const tl = look.tail.length;
  return {
    L: 37 * s,
    hips: r([10.6, 10.4, 10.5]),
    belly: r([10.6, 10.6, 12], look.chonky ? 1.06 : 1),
    chest: r([10, 11, 11]),
    shoulder: [5.4 * s * bw, 4 * s, 4 * s],
    hipJ: [5.8 * s * bw, 2 * s, -1.5 * s],
    fu: 11.5 * leg,
    fl: 11.5 * leg,
    ht: 12.5 * leg,
    hs: 11.5 * leg,
    hm: 8 * leg,
    frontW: [4.6 * s * Math.sqrt(bw), 3.3 * s, 2.7 * s],
    hindW: [7.2 * s * Math.sqrt(bw), 3.8 * s, 2.9 * s, 2.8 * s],
    paw: 3.5 * s * (look.chonky ? 1.1 : 1),
    neck: 10 * s,
    head: [13.5 * hs, 11.6 * hs, 12 * hs],
    // a dog's muzzle is longer and deeper: it reads in profile and front alike
    muzzle: dog ? { at: [0, 4.2 * hs, 12.2 * hs], r: [5.8 * hs, 4.9 * hs, 7.6 * hs] } : { at: [0, 3.4 * hs, 9.8 * hs], r: [6.2 * hs, 4.3 * hs, 5.0 * hs] },
    ear: 10.5 * hs * (look.ears === 'folded' ? 0.6 : look.ears === 'floppy' ? 1.15 : look.kitten ? 1.1 : 1),
    tail: [9.5, 9.5, 9, 8.5].map((v) => v * s * tl),
    tailW: [5.4 * s * (look.fluffy ? 1.7 : 1) * (dog ? 1.1 : 1), 3.8 * s * (look.fluffy ? 1.9 : 1) * (dog ? 0.8 : 1)],
  };
}

/** The quadruped rig as data (joint graph and tags), for tools and tests; poses are solved below. */
export function catRig(d: CatDims): Rig {
  const joints: Rig['joints'] = [
    { id: 'pelvis', parent: null, rest: [0, 0, 0], tags: ['root', 'spine.base'] },
    { id: 'spine', parent: 'pelvis', rest: [0, 0, d.L / 2], tags: ['spine'] },
    { id: 'withers', parent: 'spine', rest: [0, 0, d.L / 2], tags: ['spine', 'spine.top'] },
    { id: 'head', parent: 'withers', rest: [0, -d.neck * 0.8, d.neck * 0.6], tags: ['neck', 'head'] },
    { id: 'ear.L', parent: 'head', rest: [d.head[0] * 0.5, -d.head[1] * 0.9, 0], tags: ['ear'], side: 'L' },
    { id: 'ear.R', parent: 'head', rest: [-d.head[0] * 0.5, -d.head[1] * 0.9, 0], tags: ['ear'], side: 'R' },
  ];
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    joints.push(
      { id: `shoulder.${side}`, parent: 'withers', rest: [sx * d.shoulder[0], d.shoulder[1], d.shoulder[2]], tags: ['forelimb.root'], side },
      { id: `elbow.${side}`, parent: `shoulder.${side}`, rest: [0, d.fu, 0], tags: ['forelimb.upper', 'support'], side },
      { id: `paw.f.${side}`, parent: `elbow.${side}`, rest: [0, d.fl, 0], tags: ['forelimb.lower', 'forelimb.end', 'support'], side },
      { id: `hip.${side}`, parent: 'pelvis', rest: [sx * d.hipJ[0], d.hipJ[1], d.hipJ[2]], tags: ['hindlimb.root'], side },
      { id: `knee.${side}`, parent: `hip.${side}`, rest: [0, d.ht, 0], tags: ['hindlimb.upper', 'support'], side },
      { id: `hock.${side}`, parent: `knee.${side}`, rest: [0, d.hs, 0], tags: ['hindlimb.lower', 'support'], side },
      { id: `paw.h.${side}`, parent: `hock.${side}`, rest: [0, d.hm, 0], tags: ['hindlimb.end', 'support'], side },
    );
  }
  d.tail.forEach((len, i) => joints.push({ id: `tail.${i + 1}`, parent: i ? `tail.${i}` : 'pelvis', rest: [0, 0, -len], tags: ['tail'] }));
  return {
    id: 'cat',
    class: 'quadruped',
    units: 'px',
    root: 'pelvis',
    joints,
    bones: [],
    anchors: { mouth: { joint: 'head', at: [0, d.muzzle.at[1] + d.muzzle.r[1], d.muzzle.at[2]] }, 'head.top': { joint: 'head', at: [0, -d.head[1], 0] } },
    ground: 'feet',
    layers: ['far-limbs', 'tail', 'body', 'near-limbs', 'head'],
  };
}

// ---------------------------------------------------------------- poses

/** Height: a fraction of the leg length (`leg`) or of the body's vertical radius (`body`, resting on the ground). */
type Height = { leg: number } | { body: number };
/** Paw target: z offset from the leg's root joint, height above the ground (fraction of the leg). */
interface PawTarget {
  dz: number;
  y?: number;
  /** Hind legs: angle of the hock above the paw, from vertical toward the back (90 = flat on the ground). */
  meta?: number;
}
interface LegPose extends PawTarget {
  /** The other side's paw, when the legs differ (walking). */
  alt?: PawTarget;
}

export interface CatPoseDef {
  layer: 'base' | 'modifier' | 'gesture';
  hip?: Height;
  chest?: Height;
  /** Extra height for both, as a fraction of the hind leg (a leap). */
  air?: number;
  front?: LegPose | 'tuck';
  hind?: LegPose | 'tuck';
  /** Neck angle above horizontal, and the neck length factor. */
  neck?: number;
  neckLen?: number;
  headPitch?: number;
  /** Tail segments as [pitch up from straight back, swing toward the near side], degrees. */
  tail?: [number, number][];
  /** Raise the primary front paw (gestures). */
  raise?: 'paw' | 'face';
  /** Ears pricked forward (+) or back (-), added to the emotion's ear channel. */
  ears?: number;
  /** Crouch: lower hips and chest (fraction). */
  crouch?: number;
  /** Spine length factor: a sitting cat is compact, a stretching one long. */
  spine?: number;
}

const WRAP: [number, number][] = [[-55, 8], [-8, 52], [0, 100], [0, 140]];

export const CAT_POSES: Readonly<Record<string, CatPoseDef>> = {
  standing: {
    layer: 'base', hip: { leg: 0.74 }, chest: { leg: 1.02 }, front: { dz: 1 }, hind: { dz: -2, meta: 18 },
    neck: 50, tail: [[-40, 0], [-22, 0], [8, 0], [40, 0]],
  },
  walking: {
    layer: 'base', hip: { leg: 0.72 }, chest: { leg: 1.0 },
    front: { dz: 7, y: 0.14, alt: { dz: -5 } }, hind: { dz: -9, meta: 30, alt: { dz: 5, y: 0.1, meta: 25 } },
    neck: 36, tail: [[-15, 0], [5, 0], [25, 0], [48, 0]],
  },
  sitting: {
    layer: 'base', hip: { body: 1.0 }, chest: { leg: 1.22 }, front: { dz: 3 }, hind: { dz: 6.5, meta: 88 }, spine: 0.7,
    neck: 70, neckLen: 0.8, tail: WRAP,
  },
  loaf: {
    layer: 'base', hip: { body: 0.98 }, chest: { body: 1.04 }, front: 'tuck', hind: 'tuck', neck: 34, neckLen: 0.66, headPitch: 6, spine: 0.62,
    tail: [[-30, 30], [0, 70], [0, 110], [0, 150]],
  },
  lying: {
    layer: 'base', hip: { body: 0.95 }, chest: { body: 1.1 }, front: { dz: 15 }, hind: { dz: 10, meta: 88 },
    neck: 58, tail: [[-35, 12], [0, 40], [0, 60], [0, 85]],
  },
  stretching: {
    layer: 'base', hip: { leg: 0.82 }, chest: { body: 0.95 }, front: { dz: 19 }, hind: { dz: -1, meta: 14 }, spine: 1.06,
    neck: 4, headPitch: -18, tail: [[55, 0], [75, 0], [80, 0], [60, 0]],
  },
  pouncing: {
    layer: 'base', hip: { leg: 0.78 }, chest: { leg: 1.0 }, air: 0.5, spine: 1.08, front: { dz: 14, y: 0.42 }, hind: { dz: -17, y: 0.55, meta: 105 },
    neck: 18, headPitch: -12, tail: [[6, 0], [12, 0], [16, 0], [24, 0]], ears: 0.6,
  },
  'tail up': { layer: 'modifier', tail: [[62, 0], [86, 0], [94, 0], [150, 0]] },
};

/** Cat-only pose words (the parser's vocabulary adds these to the human poses). */
export const CAT_POSE_NAMES = Object.keys(CAT_POSES);

/** One line per cat and dog pose (docs and the skill reference). */
export const CAT_POSE_NOTES: Readonly<Record<string, string>> = {
  standing: 'on four paws',
  walking: 'mid-step',
  sitting: 'sitting up, tail wrapped',
  loaf: 'paws tucked under, a loaf of bread',
  lying: 'lying on the side',
  stretching: 'front paws out, rump up',
  pouncing: 'mid-leap',
  'tail up': 'tail held high (add to a base)',
};

/**
 * Human poses on a cat (doc section 4, quadruped variants): gestures that use an arm raise a front
 * paw; `running` walks; `crouched` crouches. Other gestures don't apply to a cat (an error the
 * stage turns into a warning, drawing the base pose).
 */
export const HUMAN_ON_CAT: Readonly<Record<string, CatPoseDef | string>> = {
  running: 'walking',
  pointing: { layer: 'gesture', raise: 'paw' },
  waving: { layer: 'gesture', raise: 'paw' },
  'arms raised': { layer: 'gesture', raise: 'paw', ears: 0.4 },
  facepalm: { layer: 'gesture', raise: 'face' },
  crouched: { layer: 'modifier', crouch: 0.3, ears: 0.3 },
  slumped: { layer: 'modifier', crouch: 0.12, headPitch: 14, neck: -12 },
  leaning: { layer: 'modifier' },
};

export interface CatPose {
  names: string[];
  base: CatPoseDef;
  hip: Height;
  chest: Height;
  air: number;
  front: LegPose | 'tuck';
  hind: LegPose | 'tuck';
  neck: number;
  neckLen: number;
  headPitch: number;
  tail: [number, number][];
  raise?: 'paw' | 'face';
  ears: number;
  crouch: number;
  spine: number;
}

/** Compose cat poses by layer (base, modifiers, gestures), like composePose for people. */
export function composeCatPose(names: readonly string[]): CatPose {
  const defs = names.map((n) => {
    const key = n.trim().toLowerCase();
    let d: CatPoseDef | string | undefined = CAT_POSES[key] ?? HUMAN_ON_CAT[key];
    if (typeof d === 'string') d = CAT_POSES[d];
    if (!d) {
      if (['arms crossed', 'shrugging', 'thinking', 'hands on hips', 'typing', 'holding'].includes(key))
        throw new Error(`Pose "${key}" doesn't apply to a cat (no hands); try "sitting", "loaf", "tail up" or "pointing" (raises a paw).`);
      unknown('cat pose', n, [...CAT_POSE_NAMES, ...Object.keys(HUMAN_ON_CAT)]);
    }
    return [key, d] as const;
  });
  const bases = defs.filter(([, d]) => d.layer === 'base');
  if (bases.length > 1) throw new Error(`Poses "${bases.map(([n]) => n).join('" and "')}" are both base poses; use exactly one (e.g. "sitting, tail up").`);
  const base = bases[0]?.[1] ?? CAT_POSES.standing!;
  const out: CatPose = {
    names: defs.map(([n]) => n), base,
    hip: base.hip!, chest: base.chest!, air: base.air ?? 0, front: base.front!, hind: base.hind!,
    neck: base.neck ?? 45, neckLen: base.neckLen ?? 1, headPitch: base.headPitch ?? 0, tail: base.tail!,
    ears: base.ears ?? 0, crouch: 0, spine: base.spine ?? 1,
  };
  for (const [, d] of defs) {
    if (d.layer === 'base') continue;
    if (d.tail) out.tail = d.tail;
    if (d.raise) out.raise = d.raise;
    out.ears += d.ears ?? 0;
    out.crouch += d.crouch ?? 0;
    out.headPitch += d.headPitch ?? 0;
    out.neck += d.neck ?? 0;
  }
  return out;
}

// ---------------------------------------------------------------- skeleton

export interface CatLeg {
  side: 'L' | 'R';
  kind: 'front' | 'hind';
  /** Joints from the root to the paw centre; empty when tucked. */
  joints: Vec3[];
  paw: Vec3;
  tucked: boolean;
}

export interface CatSkeleton {
  hips: { c: Vec3; pitch: number };
  belly: { c: Vec3; pitch: number };
  chest: { c: Vec3; pitch: number };
  neckBase: Vec3;
  head: Vec3;
  headPitch: number;
  legs: CatLeg[];
  tail: Vec3[];
  /** Side (+1 = +x) the tail wraps toward. */
  tailSide: number;
}

/**
 * Solve the skeleton for a pose. `near` is the lateral side (+1 / -1) nearer the viewer: a
 * wrapped tail curls round on that side so it reads, and a raised paw is the near one.
 */
export function catSkeleton(d: CatDims, pose: CatPose, near: number, look: CatLook): CatSkeleton {
  const hindLen = d.ht + d.hs + d.hm;
  const frontLen = d.fu + d.fl;
  const crouch = clamp(pose.crouch, 0, 0.6);
  const air = pose.air * hindLen;
  const height = (h: Height, leg: number, ry: number) => ('leg' in h ? h.leg * leg * (1 - crouch) : h.body * ry);
  const hipY = height(pose.hip, hindLen, d.hips[1]) + air;
  const chestY = height(pose.chest, frontLen + d.paw, d.chest[1]) + air;
  const L = d.L * pose.spine;
  const pitch = Math.asin(clamp((chestY - hipY) / L, -0.8, 0.98)) / D2R;
  const span = L * Math.cos(pitch * D2R);
  const hipsC: Vec3 = [0, -hipY, -span / 2];
  const chestC: Vec3 = [0, -chestY, span / 2];
  // the belly sags a little between them; a chonky cat's more
  const sag = look.chonky ? 2.5 : 0.8;
  const bellyC: Vec3 = [0, (hipsC[1] + chestC[1]) / 2 + sag, 0];
  const neckBase = vadd(chestC, [0, -d.chest[1] * 0.45, d.chest[2] * 0.55]);
  const na = pose.neck * D2R;
  const head = vadd(neckBase, [0, -Math.sin(na) * d.neck * pose.neckLen, Math.cos(na) * d.neck * pose.neckLen + d.head[2] * 0.25]);
  const rotP = (v: Vec3, deg: number): Vec3 => {
    // pitch a body-frame offset with the spine (chest up = positive)
    const c = Math.cos(deg * D2R);
    const s = Math.sin(deg * D2R);
    return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
  };
  const legs: CatLeg[] = [];
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    const isNear = sx === near;
    for (const kind of ['front', 'hind'] as const) {
      const lp = kind === 'front' ? pose.front : pose.hind;
      const root = kind === 'front'
        ? vadd(chestC, rotP([sx * d.shoulder[0], d.shoulder[1], d.shoulder[2]], pitch))
        : vadd(hipsC, rotP([sx * d.hipJ[0], d.hipJ[1], d.hipJ[2]], pitch));
      if (lp === 'tuck') {
        // loaf: legs folded out of sight; the front paws peek out under the chest
        const paw: Vec3 = kind === 'front' ? [sx * d.paw * 1.05, -d.paw * 0.85, chestC[2] + d.chest[2] * 0.72] : [sx * (d.hips[0] * 0.8), -d.paw, hipsC[2] + 2];
        legs.push({ side, kind, joints: [], paw, tucked: true });
        continue;
      }
      // walking: the primary (near) side leads with the front leg and trails with the hind
      const t: PawTarget = (!isNear && lp.alt) ? lp.alt : lp;
      const raise = kind === 'front' && isNear && pose.raise;
      const pawR = d.paw;
      if (kind === 'front') {
        let target: Vec3 = [sx * (d.shoulder[0] * 0.9), -(pawR + (t.y ?? 0) * (frontLen + pawR)), root[2] + t.dz];
        let pole: Vec3 = [0, 0.3, -1];
        if (raise === 'paw') {
          target = vadd(root, [sx * 1, d.fu * 0.35, d.fu * 1.05]);
          pole = [0, 1, -0.4];
        } else if (raise === 'face') {
          target = vadd(head, [sx * d.head[0] * 0.35, d.head[1] * 0.1, d.head[2] * 0.95]);
          pole = [sx * 0.4, 1, -0.2];
        }
        const [el, wr] = ik(root, target, d.fu, d.fl, pole);
        legs.push({ side, kind, joints: [root, el, wr], paw: wr, tucked: false });
      } else {
        const meta = (t.meta ?? 18) * D2R;
        const paw: Vec3 = [sx * (d.hipJ[0] * 0.9), -(pawR + (t.y ?? 0) * hindLen) - air * 0, root[2] + t.dz];
        const hock = vadd(paw, [0, -Math.cos(meta) * d.hm, -Math.sin(meta) * d.hm]);
        const [knee, hk] = ik(root, hock, d.ht, d.hs, [0, -0.2, 1]);
        legs.push({ side, kind, joints: [root, knee, hk], paw, tucked: false });
        void hk;
      }
    }
  }
  // tail: from the top of the rump, segments at absolute angles; it never goes through the floor
  const tailSide = near || 1;
  const tail: Vec3[] = [vadd(hipsC, rotP([0, -d.hips[1] * 0.35, -d.hips[2] * 0.85], pitch))];
  const curl = look.tail.curl;
  pose.tail.forEach(([p0, sw], i) => {
    // curl hooks the tip a little more (only on raised tails)
    const p = p0 + (i === pose.tail.length - 1 && p0 > 40 ? curl * 30 : 0);
    const pr = p * D2R;
    const sr = sw * D2R;
    const dir: Vec3 = [tailSide * Math.sin(sr) * Math.cos(pr), -Math.sin(pr), -Math.cos(sr) * Math.cos(pr)];
    const prev = tail[tail.length - 1]!;
    const len = d.tail[i] ?? d.tail[d.tail.length - 1]!;
    let q = vadd(prev, dir, len);
    const floor = -(d.tailW[1] / 2 + 0.6);
    if (q[1] > floor) q = [q[0], floor, q[2]];
    // keep a step's length after the floor clamp
    const step = vsub(q, prev);
    const l = Math.hypot(step[0], step[1], step[2]) || 1;
    q = vadd(prev, vscale(step, len / l));
    if (q[1] > floor) q = [q[0], floor, q[2]];
    tail.push(q);
  });
  return {
    hips: { c: hipsC, pitch },
    belly: { c: bellyC, pitch },
    chest: { c: chestC, pitch },
    neckBase,
    head,
    headPitch: pose.headPitch,
    legs,
    tail,
    tailSide,
  };
}
