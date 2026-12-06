import { unknown } from './vocab.ts';
import { activeOverlay } from './overlay.ts';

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
  /**
   * Put the hand somewhere on the body (two-bone IK from the shoulder, in 3D, so it reads in every
   * view): 'face' (palm over the eyes), 'chin', 'hip' (hand on the hip, elbow out), 'desk'
   * (forearm level in front, at desk height), 'elbow' (the other arm's elbow, arms folded under a
   * thinking hand), 'present' (forearm forward at chest height, the hand holding something out),
   * 'present-low' (the second hand when holding two things: a little lower and nearer the body,
   * so the two props don't overlap in profile), 'ear' (the hand at the side of the head, on a call:
   * that hand takes the first held prop). `pole` is the body-frame direction the elbow bends
   * toward (x mirrored per side).
   */
  reach?: { at: 'face' | 'chin' | 'ear' | 'hip' | 'desk' | 'elbow' | 'present' | 'present-low'; pole: [number, number, number] };
  /** Hindlimb only: the other leg's angles when the legs differ (running). */
  alt?: { upper?: LimbAngles; lower?: LimbAngles };
}
export type LimbChannel = 'forelimb.primary' | 'forelimb.other' | 'hindlimb';
/**
 * Additive channels. hips.crouch (0..1) bends the knees and drops the hips of a standing figure;
 * legs.cross (0..1) crosses the other leg in front at the ankle (a casual lean).
 */
export type AddChannel = 'spine.lean' | 'spine.side' | 'head.pitch' | 'head.roll' | 'head.drop' | 'shoulders.lift' | 'hips.crouch' | 'legs.cross';
export const ADD_CHANNELS: readonly AddChannel[] = ['spine.lean', 'spine.side', 'head.pitch', 'head.roll', 'head.drop', 'shoulders.lift', 'hips.crouch', 'legs.cross'];

export interface PoseDef {
  layer: 'base' | 'modifier' | 'gesture';
  support?: 'stand' | 'sit';
  /** A gesture's natural base when the script names none ('typing' sits). */
  prefers?: string;
  /** 'forelimb.both' expands to primary and other. */
  limbs?: Partial<Record<LimbChannel | 'forelimb.both', LimbPose>>;
  /** Additive channels (modifiers mostly; gestures may add a shoulder lift). */
  add?: Partial<Record<AddChannel, number>>;
}

const a = (swing: number, spread: number): LimbAngles => ({ swing, spread });

/** Holding something out: forearm forward at chest height, elbow down by the side, hand presenting. */
export const HOLD_LIMB: LimbPose = { reach: { at: 'present', pole: [0.3, 1, -0.35] }, hand: 'fist' };
const HOLD_LIMB_LOW: LimbPose = { reach: { at: 'present-low', pole: [0.35, 1, -0.3] }, hand: 'fist' };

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
    limbs: {
      'forelimb.both': {
        screen: { upper: 140, lower: 160 },
        // in profile the arms reach up and forward, elbows below the chin and hands well in front
        // of the face (cartoon arms are too short to clear the top of the head)
        side: { near: { upper: 96, lower: 120 }, far: { upper: 104, lower: 128 } },
        hand: 'open',
      },
    },
    add: { 'shoulders.lift': 2 },
  },
  'arms crossed': {
    layer: 'gesture',
    limbs: {
      'forelimb.both': {
        upper: a(14, 7),
        lower: a(82, -78),
        hand: 'fist',
        side: { near: { upper: -14, lower: 82 }, far: { upper: 54, lower: 260 }, farHandFront: true },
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
  running: {
    layer: 'base',
    support: 'stand',
    limbs: {
      // primary arm back, other arm forward, opposite the legs; elbows bent
      'forelimb.primary': { upper: a(-42, 8), lower: a(30, 4), hand: 'fist' },
      'forelimb.other': { upper: a(48, 6), lower: a(118, -6), hand: 'fist' },
      // primary-side leg reaches forward; the other kicks up behind
      hindlimb: { upper: a(46, 3), lower: a(-8, 1), alt: { upper: a(-34, 3), lower: a(-104, 1) } },
    },
    add: { 'spine.lean': 13, 'head.pitch': -8 },
  },
  crouched: { layer: 'modifier', add: { 'hips.crouch': 1, 'spine.lean': 16, 'head.pitch': -14 } },
  leaning: { layer: 'modifier', add: { 'spine.side': 9, 'spine.lean': -5, 'head.roll': -5, 'legs.cross': 1 } },
  facepalm: {
    layer: 'gesture',
    limbs: { 'forelimb.primary': { reach: { at: 'face', pole: [0.55, 1, 0.5] }, hand: 'open' } },
    add: { 'head.pitch': 14, 'head.drop': 2 },
  },
  thinking: {
    layer: 'gesture',
    limbs: {
      'forelimb.primary': { reach: { at: 'chin', pole: [0.25, 1, 0.35] }, hand: 'fist' },
      'forelimb.other': { reach: { at: 'elbow', pole: [0.6, 1, -0.1] }, hand: 'fist' },
    },
    add: { 'head.roll': 5, 'head.pitch': -4 },
  },
  'hands on hips': {
    layer: 'gesture',
    limbs: { 'forelimb.both': { reach: { at: 'hip', pole: [1, -0.15, -0.35] }, hand: 'fist' } },
    add: { 'shoulders.lift': 1 },
  },
  typing: {
    layer: 'gesture',
    prefers: 'sitting',
    limbs: { 'forelimb.both': { reach: { at: 'desk', pole: [0.35, 1, -0.4] }, hand: 'fist' } },
    add: { 'head.pitch': 8, 'spine.lean': 6 },
  },
  /** `holding X` uses this on a free arm automatically (applyHolding), so props aren't held at the hip. */
  holding: { layer: 'gesture', limbs: { 'forelimb.primary': HOLD_LIMB } },
};

export const POSE_NAMES = Object.keys(POSES);

/** One line per built-in pose (docs and the skill reference). */
export const POSE_NOTES: Readonly<Record<string, string>> = {
  standing: 'upright, arms relaxed',
  sitting: 'seated on a chair, bench, stool or kerb the setting provides',
  slumped: 'spine and head sag (add to standing or sitting)',
  pointing: "one arm aims; 'pointing at <who>' turns toward them",
  'arms raised': 'both arms up: joy, triumph, panic; holds a prop aloft',
  'arms crossed': 'arms folded over the chest',
  shrugging: 'shoulders up, palms out',
  waving: 'one hand up, open',
  running: 'mid-stride, leaning forward',
  crouched: 'knees bent, leaning in',
  leaning: 'casual sideways lean, legs crossed',
  facepalm: 'hand over the face, head down',
  thinking: 'hand to chin, other arm across',
  'hands on hips': 'fists on hips, elbows out',
  typing: 'hands at desk height; sits if no base is given',
  holding: "a free arm held out; 'holding <prop>' adds it for you",
};

/** A pose by name: built-in, or from a pack in use (see overlay.ts). */
export function poseDef(name: string): PoseDef | undefined {
  return Object.prototype.hasOwnProperty.call(POSES, name) ? POSES[name] : activeOverlay()?.poses[name];
}

export interface ResolvedPose {
  support: 'stand' | 'sit';
  limbs: Record<LimbChannel, LimbPose>;
  add: Record<AddChannel, number>;
  names: string[];
  /** Which gesture moves each arm (arms not listed are free). */
  owner: Partial<Record<LimbChannel, string>>;
}

/** Compose poses by layer (base, then modifiers summed, then gestures), so text order never matters. */
export function composePose(names: readonly string[]): ResolvedPose {
  const defs = names.map((n) => {
    const key = n.trim().toLowerCase();
    const d = poseDef(key);
    if (!d) unknown('pose', n, [...POSE_NAMES, ...Object.keys(activeOverlay()?.poses ?? {})]);
    return [key, d] as const;
  });
  const bases = defs.filter(([, d]) => d.layer === 'base');
  if (bases.length > 1)
    throw new Error(`Poses "${bases.map(([n]) => n).join('" and "')}" are both base poses; use exactly one (e.g. "sitting, pointing").`);
  const preferred = defs.map(([, d]) => d.prefers).find((p) => p !== undefined);
  const base = bases[0]?.[1] ?? poseDef(preferred ?? 'standing') ?? POSES.standing!;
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
  const add = Object.fromEntries(ADD_CHANNELS.map((k) => [k, 0])) as Record<AddChannel, number>;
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
  add['hips.crouch'] = Math.min(1, add['hips.crouch']);
  add['legs.cross'] = Math.min(1, add['legs.cross']);
  return { support: base.support ?? 'stand', limbs, add, names: defs.map(([n]) => n), owner };
}

/**
 * Props in hand: free arms (no gesture on them) take the holding pose, so a held prop is shown
 * at chest height instead of hanging at the hip. One prop: the primary arm if free, else the other.
 * Two: both free arms (the second a little lower). Arms a gesture uses keep the gesture.
 */
export function applyHolding(pose: ResolvedPose, count: number): void {
  // a gesture with the hand at the ear (on a call) holds the first prop itself
  count -= (['forelimb.primary', 'forelimb.other'] as const).filter((ch) => pose.limbs[ch]?.reach?.at === 'ear').length;
  const free = (['forelimb.primary', 'forelimb.other'] as const).filter((ch) => !pose.owner[ch] || pose.owner[ch] === 'holding');
  if (count <= 0 || !free.length) return;
  const use = free.slice(0, Math.min(count, 2));
  use.forEach((ch, i) => {
    pose.limbs[ch] = { ...(i === 0 ? HOLD_LIMB : HOLD_LIMB_LOW) };
    pose.owner[ch] = 'holding';
  });
}

/** Gestures that leave an arm free to hold a prop (the holding pose itself). */
export const HOLDS_FREE: ReadonlySet<string> = new Set(['holding']);

/** Whether a pose list sits (a sitting base, or a gesture that prefers sitting with no base given). */
export function poseSupport(names: readonly string[]): 'stand' | 'sit' {
  try {
    return composePose(names).support;
  } catch {
    return names.includes('sitting') ? 'sit' : 'stand';
  }
}

/** Bone direction (unit, body frame) for a limb on side sx (+1 = +x side). */
export function dirOf(ang: LimbAngles, sx: number): [number, number, number] {
  const sw = (ang.swing * Math.PI) / 180;
  const sp = (ang.spread * Math.PI) / 180;
  return [sx * Math.sin(sp), Math.cos(sp) * Math.cos(sw), Math.cos(sp) * Math.sin(sw)];
}
