import type { BuildPreset, CharacterSpec, Proportions, Rig } from './types.ts';
import { unknown } from './vocab.ts';

/** Build presets in px (prototype numbers: Mia = short, Rex = tall). */
export const BUILDS: Readonly<Record<BuildPreset, Proportions>> = {
  short: { headR: 25, headAspect: 0.96, torso: 38, shoulder: 12, hip: 9, upper: 20, fore: 18, thigh: 24, shin: 23, limbW: 8.5, legW: 10, neck: 4, neckW: 8, footH: 4 },
  average: { headR: 24, headAspect: 1.02, torso: 45, shoulder: 14, hip: 10, upper: 23, fore: 21, thigh: 28, shin: 27, limbW: 9.2, legW: 11, neck: 5, neckW: 9, footH: 4 },
  tall: { headR: 24, headAspect: 1.1, torso: 52, shoulder: 16, hip: 11, upper: 27, fore: 25, thigh: 33, shin: 32, limbW: 10, legW: 12, neck: 6, neckW: 10, footH: 4 },
};

/** Kid proportions (a short build, smaller everywhere but the head). */
export const KID: Partial<Proportions> & { base: 'short' } = {
  base: 'short', headR: 23, headAspect: 0.98, torso: 29, shoulder: 10, hip: 8, upper: 15, fore: 14, thigh: 18, shin: 17,
  limbW: 7.5, legW: 8.5, neck: 3, neckW: 7,
};

export function proportionsOf(spec: CharacterSpec): Proportions {
  const b = spec.build ?? 'average';
  let base: Proportions;
  let over: Partial<Proportions> = {};
  if (typeof b === 'string') {
    if (!(b in BUILDS)) unknown('build', b, Object.keys(BUILDS));
    base = BUILDS[b];
  } else {
    const name = b.base ?? 'average';
    if (!(name in BUILDS)) unknown('build', name, Object.keys(BUILDS));
    base = BUILDS[name];
    const { base: _b, ...rest } = b;
    over = rest;
  }
  const p = { ...base, ...over };
  if (spec.head?.size !== undefined) p.headR = base.headR * spec.head.size;
  if (spec.head?.aspect !== undefined) p.headAspect = spec.head.aspect;
  return p;
}

/**
 * The human rig as data. Rest offsets are px in the body frame (y down, z forward); a joint is
 * tagged with the bone that ends at it, so poses address `forelimb.upper` rather than "elbow".
 * Side L is the character's left = +x. Quadrupeds and robots add rigs with the same tags.
 */
export function humanRig(p: Proportions): Rig {
  const joints: Rig['joints'] = [
    { id: 'pelvis', parent: null, rest: [0, 0, 0], tags: ['root', 'spine.base'] },
    { id: 'neck', parent: 'pelvis', rest: [0, -p.torso, 0], tags: ['spine', 'spine.top'] },
    { id: 'head', parent: 'neck', rest: [0, -(p.neck + p.headR * p.headAspect * 0.92), 0], tags: ['neck', 'head'] },
  ];
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    joints.push(
      { id: `shoulder.${side}`, parent: 'neck', rest: [sx * p.shoulder, 5, 0], tags: ['forelimb.root'], side },
      { id: `elbow.${side}`, parent: `shoulder.${side}`, rest: [0, p.upper, 0], tags: ['forelimb.upper'], side },
      { id: `wrist.${side}`, parent: `elbow.${side}`, rest: [0, p.fore, 0], tags: ['forelimb.lower', 'forelimb.end', 'grasp'], side },
      { id: `hip.${side}`, parent: 'pelvis', rest: [sx * p.hip, 0, 0], tags: ['hindlimb.root'], side },
      { id: `knee.${side}`, parent: `hip.${side}`, rest: [0, p.thigh, 0], tags: ['hindlimb.upper', 'support'], side },
      { id: `ankle.${side}`, parent: `knee.${side}`, rest: [0, p.shin, 0], tags: ['hindlimb.lower', 'hindlimb.end', 'support'], side },
    );
  }
  const bones: Rig['bones'] = [
    { id: 'torso', from: 'pelvis', to: 'neck', draw: 'torso', width: p.shoulder * 2, role: 'top', layer: 'body' },
    { id: 'neck', from: 'neck', to: 'head', draw: 'tube', width: p.neckW, role: 'skin', layer: 'body' },
  ];
  for (const side of ['L', 'R'] as const) {
    bones.push(
      { id: `arm.${side}.upper`, from: `shoulder.${side}`, to: `elbow.${side}`, draw: 'tube', width: p.limbW, role: 'top', layer: 'limbs' },
      { id: `arm.${side}.lower`, from: `elbow.${side}`, to: `wrist.${side}`, draw: 'tube', width: p.limbW, role: 'top', layer: 'limbs' },
      { id: `leg.${side}.upper`, from: `hip.${side}`, to: `knee.${side}`, draw: 'tube', width: p.legW, role: 'bottom', layer: 'limbs' },
      { id: `leg.${side}.lower`, from: `knee.${side}`, to: `ankle.${side}`, draw: 'tube', width: p.legW, role: 'bottom', layer: 'limbs' },
    );
  }
  return {
    id: 'human',
    class: 'biped',
    units: 'px',
    root: 'pelvis',
    joints,
    bones,
    anchors: {
      mouth: { joint: 'head', at: [0, 0.54 * p.headR, p.headR] },
      'head.top': { joint: 'head', at: [0, -p.headR * p.headAspect, 0] },
    },
    ground: 'feet',
    layers: ['back-parts', 'far-limbs', 'body', 'near-limbs', 'head', 'front-parts'],
  };
}

export const boneLength = (rig: Rig, joint: string): number => {
  const j = rig.joints.find((q) => q.id === joint);
  if (!j) throw new Error(`rig ${rig.id} has no joint ${joint}`);
  return Math.hypot(j.rest[0], j.rest[1], j.rest[2]);
};
export const restOf = (rig: Rig, joint: string) => {
  const j = rig.joints.find((q) => q.id === joint);
  if (!j) throw new Error(`rig ${rig.id} has no joint ${joint}`);
  return j.rest;
};

/**
 * Body shapes layered on a height preset (`tall, broad`, `short, plus-size`). Factors scale the
 * preset; the face and head stay the same for everyone.
 */
export type BodyShape = 'slim' | 'broad' | 'plus' | 'elderly';
const SHAPE_FACTORS: Readonly<Record<BodyShape, Partial<Record<keyof Proportions, number>>>> = {
  slim: { shoulder: 0.86, hip: 0.9, limbW: 0.8, legW: 0.8, neckW: 0.88 },
  broad: { shoulder: 1.28, hip: 1.06, limbW: 1.22, legW: 1.12, neckW: 1.3, torso: 1.03 },
  plus: { shoulder: 1.14, hip: 1.45, limbW: 1.28, legW: 1.32, neckW: 1.2, torso: 1.02 },
  elderly: { torso: 0.96, shin: 0.97 },
};
export const BODY_SHAPES = Object.keys(SHAPE_FACTORS) as BodyShape[];

export function shapedBuild(base: Proportions, shapes: readonly BodyShape[]): Partial<Proportions> {
  const out: Partial<Proportions> = {};
  for (const sh of shapes) {
    for (const [k, f] of Object.entries(SHAPE_FACTORS[sh]) as [keyof Proportions, number][]) {
      const cur = (out[k] ?? base[k]) as number;
      (out as Record<string, number>)[k] = Math.round(cur * f * 100) / 100;
    }
    if (sh === 'plus') out.belly = 1;
    if (sh === 'elderly') out.stoop = 14;
  }
  return out;
}
