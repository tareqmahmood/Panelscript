import { unknown } from './vocab.ts';

/**
 * Bone direction in the body frame (doc section 4): swing 0 = down, 90 = forward, 180 = up;
 * spread = sideways away from the body (negative = across it). Angles are absolute, not relative
 * to the parent bone, so gestures never depend on what the base did.
 */
export interface LimbAngles {
  swing: number;
  spread: number;
}
export type HandShape = 'fist' | 'point' | 'open';
export interface LimbPose {
  upper?: LimbAngles;
  lower?: LimbAngles;
  /** Aim the chain at the target (pointing). */
  aim?: boolean;
  /**
   * Silhouette gestures (waving, arms up, shrug) are authored in the picture plane with the
   * prototype's rig angles (0 = down, 90 = outward, 180 = up), mirrored to each arm's outward
   * screen side, so they read in every view instead of pointing at the reader.
   */
  screen?: { upper: number; lower: number };
  /**
   * Profile-view picture-plane angles (rig angles, + = toward the facing side) blended in near
   * profile, where depth-only motion (crossing, waving past the face) would be invisible.
   * farHandFront: the far arm's hand draws over the near arm (crossed arms gripping).
   */
  side?: { near: { upper: number; lower: number }; far: { upper: number; lower: number }; farHandFront?: boolean };
  hand?: HandShape;
}
export type LimbChannel = 'forelimb.primary' | 'forelimb.other' | 'hindlimb';
export type AddChannel = 'spine.lean' | 'spine.side' | 'head.pitch' | 'head.roll' | 'head.drop' | 'shoulders.lift';

export interface PoseDef {
  layer: 'base' | 'modifier' | 'gesture';
  support?: 'stand' | 'sit';
  /** 'forelimb.both' expands to primary and other. */
  limbs?: Partial<Record<LimbChannel | 'forelimb.both', LimbPose>>;
  /** Additive channels (modifiers mostly; gestures may add a shoulder lift). */
  add?: Partial<Record<AddChannel, number>>;
}

const a = (swing: number, spread: number): LimbAngles => ({ swing, spread });

export const POSES: Readonly<Record<string, PoseDef>> = {
  standing: {
    layer: 'base',
    support: 'stand',
    limbs: {
      'forelimb.both': { upper: a(0, 11), lower: a(6, 5), hand: 'fist' },
      hindlimb: { upper: a(0, 4), lower: a(0, 1) },
    },
  },
  sitting: {
    layer: 'base',
    support: 'sit',
    limbs: {
      'forelimb.both': { upper: a(28, 6), lower: a(72, -14), hand: 'fist' },
      hindlimb: { upper: a(88, 7), lower: a(4, 2) },
    },
  },
  slumped: {
    layer: 'modifier',
    add: { 'spine.lean': 14, 'spine.side': 3, 'head.pitch': 16, 'head.roll': 5, 'head.drop': 3, 'shoulders.lift': -2 },
  },
  pointing: { layer: 'gesture', limbs: { 'forelimb.primary': { aim: true, hand: 'point' } } },
  'arms raised': {
    layer: 'gesture',
    limbs: { 'forelimb.both': { screen: { upper: 140, lower: 160 }, hand: 'open' } },
    add: { 'shoulders.lift': 2 },
  },
  'arms crossed': {
    layer: 'gesture',
    limbs: {
      'forelimb.both': {
        upper: a(14, 7),
        lower: a(82, -78),
        hand: 'fist',
        side: { near: { upper: -14, lower: 82 }, far: { upper: 24, lower: 252 }, farHandFront: true },
      },
    },
  },
  shrugging: {
    layer: 'gesture',
    limbs: { 'forelimb.both': { screen: { upper: 32, lower: 118 }, hand: 'open' } },
    add: { 'shoulders.lift': 4, 'head.drop': 3, 'head.roll': -4 },
  },
  waving: {
    layer: 'gesture',
    limbs: {
      'forelimb.primary': {
        screen: { upper: 112, lower: 168 },
        side: { near: { upper: 96, lower: 118 }, far: { upper: 96, lower: 118 } },
        hand: 'open',
      },
    },
    add: { 'head.roll': 4 },
  },
};
export const POSE_NAMES = Object.keys(POSES);

export interface ResolvedPose {
  support: 'stand' | 'sit';
  limbs: Record<LimbChannel, LimbPose>;
  add: Record<AddChannel, number>;
  names: string[];
}

/** Compose poses by layer (base, then modifiers summed, then gestures), so text order never matters. */
export function composePose(names: readonly string[]): ResolvedPose {
  const defs = names.map((n) => {
    const key = n.trim().toLowerCase();
    const d = POSES[key];
    if (!d) unknown('pose', n, POSE_NAMES);
    return [key, d] as const;
  });
  const bases = defs.filter(([, d]) => d.layer === 'base');
  if (bases.length > 1)
    throw new Error(`Poses "${bases.map(([n]) => n).join('" and "')}" are both base poses; use exactly one (e.g. "sitting, pointing").`);
  const base = bases[0]?.[1] ?? POSES.standing!;
  const limbs = {} as Record<LimbChannel, LimbPose>;
  const expand = (src: PoseDef['limbs'], into: (ch: LimbChannel, lp: LimbPose) => void) => {
    for (const [ch, lp] of Object.entries(src ?? {}) as [LimbChannel | 'forelimb.both', LimbPose][]) {
      if (ch === 'forelimb.both') {
        into('forelimb.primary', lp);
        into('forelimb.other', lp);
      } else into(ch, lp);
    }
  };
  expand(base.limbs, (ch, lp) => (limbs[ch] = { ...lp }));
  const add: Record<AddChannel, number> = { 'spine.lean': 0, 'spine.side': 0, 'head.pitch': 0, 'head.roll': 0, 'head.drop': 0, 'shoulders.lift': 0 };
  const owner: Partial<Record<LimbChannel, string>> = {};
  // gestures in a canonical (sorted) order; conflicts are errors, so the order can't matter
  const rest = defs.filter(([, d]) => d.layer !== 'base').sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  for (const [n, d] of [...bases, ...rest]) {
    for (const [k, v] of Object.entries(d.add ?? {}) as [AddChannel, number][]) add[k] += v;
    if (d.layer !== 'gesture') continue;
    expand(d.limbs, (ch, lp) => {
      const prev = owner[ch];
      if (prev && prev !== n) throw new Error(`Poses "${prev}" and "${n}" both move ${ch}; pick one.`);
      owner[ch] = n;
      limbs[ch] = { ...lp };
    });
  }
  return { support: base.support ?? 'stand', limbs, add, names: defs.map(([n]) => n) };
}

/** Bone direction (unit, body frame) for a limb on side sx (+1 = +x side). */
export function dirOf(ang: LimbAngles, sx: number): [number, number, number] {
  const sw = (ang.swing * Math.PI) / 180;
  const sp = (ang.spread * Math.PI) / 180;
  return [sx * Math.sin(sp), Math.cos(sp) * Math.cos(sw), Math.cos(sp) * Math.sin(sw)];
}
