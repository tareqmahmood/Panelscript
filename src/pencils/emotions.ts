import { unknown } from './vocab.ts';
import { activeOverlay } from './overlay.ts';

/**
 * Face parameters (prototype vector + `mw`, mouth width):
 * brow  >0 inner ends up (worried), <0 inner ends down (cross); browH height; lid openness;
 * wide  eyes wide open; happy closed-arc eyes; px/py pupil shift; mc mouth curve; mo mouth open;
 * skew  one-sided smirk/brow; blush; mw mouth width (-1 narrow "o" .. +1 wide);
 * wob   mouth wobble: a wavy line when closed; an open mouth with little curve becomes a
 *       clenched-teeth grimace ("oh no... wait");
 * sweat sweat drops at the temple (nervous, horrified, embarrassed);
 * ears  ear angle, read only by rigs with ears that move (cats): -1 flat back (annoyed, scared),
 *       0 relaxed, +1 pricked forward (curious, surprised).
 */
export interface FaceParams {
  brow: number;
  browH: number;
  lid: number;
  wide: number;
  happy: number;
  px: number;
  py: number;
  mc: number;
  mo: number;
  skew: number;
  blush: number;
  mw: number;
  wob: number;
  sweat: number;
  ears: number;
}

const e = (p: Omit<FaceParams, 'mw' | 'wob' | 'sweat' | 'ears'> & { mw?: number; wob?: number; sweat?: number; ears?: number }): FaceParams => ({ mw: 0, wob: 0, sweat: 0, ears: 0, ...p });

/**
 * Each emotion has a signature that reads in every view, profile included (where only one eye,
 * one brow and half a mouth show): the brow angle, the eye shape and the mouth shape all differ.
 * The notes describe it (docs and the skill reference).
 */
export const EMOTION_NOTES: Readonly<Record<string, string>> = {
  neutral: 'relaxed brows, open eyes, a faint smile',
  tired: 'heavy half lids, eyes down, a slack frown',
  smug: 'one brow up, heavy half lids glancing aside, one-sided smirk',
  amused: 'raised brows, soft lids, open smile, a little blush',
  horrified: 'brows up and knit, very wide eyes with tiny pupils, big open frown, sweat',
  joyful: 'closed happy-arc eyes, big open grin, blush',
  worried: 'inner brow ends up, eyes glancing down, small wavy frown, a sweat drop',
  annoyed: 'brows hard down at the centre, flat half lids, tight frown, furrow lines',
  surprised: 'brows high and round, round white eyes with big pupils, small round "o"',
  scared: 'brows up and knit, wide eyes, clenched-teeth grimace, sweat',
  sad: 'inner brow ends up, droopy lids looking down, deep closed frown',
  embarrassed: 'blush, eyes glancing down and away, small wobbly smile, a sweat drop',
  curious: 'one brow up, eyes a little wide glancing aside, small "o" mouth',
  unimpressed: 'flat heavy lids, a side glance, a flat mouth pulled to one side',
};
export const EMOTIONS: Readonly<Record<string, FaceParams>> = {
  neutral: e({ brow: 0.0, browH: 0.0, lid: 1.0, wide: 0.0, happy: 0.0, px: 0.0, py: 0.0, mc: 0.15, mo: 0.0, skew: 0.0, blush: 0.0 }),
  tired: e({ ears: -0.3, brow: 0.45, browH: -0.4, lid: 0.45, wide: 0.0, happy: 0.0, px: 0.0, py: 0.6, mc: -0.45, mo: 0.0, skew: 0.15, blush: 0.0 }),
  smug: e({ brow: -0.4, browH: 0.0, lid: 0.5, wide: 0.0, happy: 0.0, px: 0.45, py: 0.0, mc: 0.65, mo: 0.0, skew: 1.0, blush: 0.0 }),
  amused: e({ brow: 0.2, browH: 0.4, lid: 0.75, wide: 0.0, happy: 0.4, px: 0.0, py: 0.0, mc: 0.9, mo: 0.35, skew: 0.2, blush: 0.5 }),
  horrified: e({ ears: -1, brow: 1.0, browH: 1.0, lid: 1.0, wide: 1.0, happy: 0.0, px: 0.0, py: 0.0, mc: -0.85, mo: 1.0, skew: 0.0, blush: 0.0, mw: -0.1, wob: 0.85, sweat: 0.9 }),
  joyful: e({ ears: 0.3, brow: 0.3, browH: 0.8, lid: 1.0, wide: 0.0, happy: 1.0, px: 0.0, py: 0.0, mc: 1.0, mo: 0.9, skew: 0.0, blush: 0.8 }),
  worried: e({ ears: -0.35, brow: 0.9, browH: 0.3, lid: 0.95, wide: 0.0, happy: 0.0, px: 0.0, py: 0.35, mc: -0.55, mo: 0.0, skew: 0.3, blush: 0.0, mw: -0.3, wob: 0.6, sweat: 0.45 }),
  annoyed: e({ ears: -0.75, brow: -1.0, browH: -0.5, lid: 0.55, wide: 0.0, happy: 0.0, px: 0.3, py: 0.0, mc: -0.5, mo: 0.0, skew: 0.35, blush: 0.0, mw: -0.15 }),
  surprised: e({ ears: 0.7, brow: 0.2, browH: 1.0, lid: 1.0, wide: 0.75, happy: 0.0, px: 0.0, py: 0.0, mc: 0.0, mo: 0.7, skew: 0.0, blush: 0.0, mw: -0.75 }),
  scared: e({ ears: -1, brow: 1.0, browH: 0.75, lid: 1.0, wide: 0.85, happy: 0.0, px: 0.0, py: 0.0, mc: -0.3, mo: 0.45, skew: 0.0, blush: 0.0, mw: 0.1, wob: 1.0, sweat: 0.7 }),
  sad: e({ ears: -0.45, brow: 0.85, browH: -0.1, lid: 0.7, wide: 0.0, happy: 0.0, px: 0.0, py: 0.55, mc: -0.85, mo: 0.0, skew: 0.0, blush: 0.0, mw: -0.1 }),
  embarrassed: e({ ears: -0.4, brow: 0.55, browH: 0.15, lid: 0.85, wide: 0.0, happy: 0.0, px: -0.6, py: 0.5, mc: 0.35, mo: 0.0, skew: 0.2, blush: 1.0, mw: -0.35, wob: 0.5, sweat: 0.55 }),
  curious: e({ ears: 0.8, brow: 0.0, browH: 0.45, lid: 1.0, wide: 0.3, happy: 0.0, px: 0.6, py: -0.2, mc: 0.05, mo: 0.25, skew: 0.9, blush: 0.0, mw: -0.65 }),
  unimpressed: e({ ears: -0.25, brow: -0.2, browH: -0.15, lid: 0.42, wide: 0.0, happy: 0.0, px: 0.55, py: 0.1, mc: -0.2, mo: 0.0, skew: 0.45, blush: 0.0, mw: -0.25 }),
};
export const EMOTION_NAMES = Object.keys(EMOTIONS);
export const FACE_PARAM_NAMES = Object.keys(EMOTIONS.neutral!) as (keyof FaceParams)[];

/** An emotion vector by name: built-in, or from a pack in use (see overlay.ts). */
export function emotionVec(name: string): FaceParams | undefined {
  return Object.prototype.hasOwnProperty.call(EMOTIONS, name) ? EMOTIONS[name] : activeOverlay()?.emotions[name];
}

/** Clamp ranges for face-value overrides (`wide 1`, `blush 0.8`). */
export const FACE_RANGE: Readonly<Record<keyof FaceParams, [number, number]>> = {
  brow: [-1, 1], browH: [-1, 1], lid: [0, 1], wide: [0, 1], happy: [0, 1], px: [-1, 1], py: [-1, 1],
  mc: [-1, 1], mo: [0, 1], skew: [-1, 1], blush: [0, 1], mw: [-1, 1], wob: [0, 1], sweat: [0, 1], ears: [-1, 1],
};

/** What each face value does (docs and the skill reference). */
export const FACE_NOTES: Readonly<Record<keyof FaceParams, string>> = {
  brow: 'brow angle: + inner ends up (worried), - inner ends down (cross)',
  browH: 'brow height',
  lid: 'eyelid openness: 0 closed, 1 open',
  wide: 'eyes wide open',
  happy: 'closed happy-arc eyes above 0.5',
  px: 'pupils left (-) or right (+)',
  py: 'pupils up (-) or down (+)',
  mc: 'mouth curve: + smile, - frown',
  mo: 'mouth open',
  skew: 'one-sided smirk and brow',
  blush: 'blush on the cheeks',
  mw: 'mouth width: -1 narrow "o", +1 wide',
  wob: 'wavy mouth; with an open mouth, a clenched-teeth grimace',
  sweat: 'sweat drops at the temple',
  ears: 'ear angle on cats and dogs: -1 flat back, +1 pricked forward',
};

/** Set individual face values on top of a blend (script raw items and emotion-block fields). */
export function withFace(base: FaceParams, over: Partial<Record<string, number>> | undefined): FaceParams {
  if (!over) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (!(k in FACE_RANGE) || typeof v !== 'number' || !Number.isFinite(v)) continue;
    const [lo, hi] = FACE_RANGE[k as keyof FaceParams];
    out[k as keyof FaceParams] = Math.max(lo, Math.min(hi, v));
  }
  return out;
}

/** [('tired', .8)] -> parameters. Weights below 1 are topped up with neutral (the prototype's blend()). */
export function blend(spec: readonly (readonly [string, number])[]): FaceParams {
  for (const [n] of spec) if (!emotionVec(n)) unknown('emotion', n, [...EMOTION_NAMES, ...Object.keys(activeOverlay()?.emotions ?? {})]);
  let list = [...spec];
  let total = list.reduce((s, [, w]) => s + w, 0);
  if (total < 1) {
    list = [...list, ['neutral', 1 - total]];
    total = 1;
  }
  const out = Object.fromEntries(Object.keys(EMOTIONS.neutral!).map((k) => [k, 0])) as unknown as FaceParams;
  for (const [name, w] of list) {
    const p = emotionVec(name)!;
    for (const k of Object.keys(p) as (keyof FaceParams)[]) out[k] += (p[k] * w) / total;
  }
  return out;
}
