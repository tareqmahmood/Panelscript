import { unknown } from './vocab.ts';

/**
 * Face parameters (prototype vector + `mw`, mouth width):
 * brow  >0 inner ends up (worried), <0 inner ends down (cross); browH height; lid openness;
 * wide  eyes wide open; happy closed-arc eyes; px/py pupil shift; mc mouth curve; mo mouth open;
 * skew  one-sided smirk/brow; blush; mw mouth width (-1 narrow "o" .. +1 wide);
 * wob   mouth wobble: a wavy line when closed; an open mouth with little curve becomes a
 *       clenched-teeth grimace ("oh no... wait").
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
}

const e = (p: Omit<FaceParams, 'mw' | 'wob'> & { mw?: number; wob?: number }): FaceParams => ({ mw: 0, wob: 0, ...p });

export const EMOTIONS: Readonly<Record<string, FaceParams>> = {
  neutral: e({ brow: 0.0, browH: 0.0, lid: 1.0, wide: 0.0, happy: 0.0, px: 0.0, py: 0.0, mc: 0.15, mo: 0.0, skew: 0.0, blush: 0.0 }),
  tired: e({ brow: 0.45, browH: -0.4, lid: 0.45, wide: 0.0, happy: 0.0, px: 0.0, py: 0.6, mc: -0.45, mo: 0.0, skew: 0.15, blush: 0.0 }),
  smug: e({ brow: -0.45, browH: 0.0, lid: 0.55, wide: 0.0, happy: 0.0, px: 0.3, py: 0.0, mc: 0.6, mo: 0.0, skew: 0.8, blush: 0.0 }),
  amused: e({ brow: 0.2, browH: 0.4, lid: 0.75, wide: 0.0, happy: 0.4, px: 0.0, py: 0.0, mc: 0.9, mo: 0.35, skew: 0.2, blush: 0.5 }),
  horrified: e({ brow: 1.0, browH: 1.0, lid: 1.0, wide: 1.0, happy: 0.0, px: 0.0, py: 0.0, mc: -0.8, mo: 0.8, skew: 0.0, blush: 0.0, wob: 0.85 }),
  joyful: e({ brow: 0.3, browH: 0.8, lid: 1.0, wide: 0.0, happy: 1.0, px: 0.0, py: 0.0, mc: 1.0, mo: 0.9, skew: 0.0, blush: 0.8 }),
  worried: e({ brow: 0.85, browH: 0.35, lid: 0.9, wide: 0.0, happy: 0.0, px: 0.0, py: 0.15, mc: -0.55, mo: 0.1, skew: 0.35, blush: 0.0, mw: -0.25, wob: 0.35 }),
  annoyed: e({ brow: -0.85, browH: -0.35, lid: 0.6, wide: 0.0, happy: 0.0, px: 0.25, py: 0.0, mc: -0.4, mo: 0.0, skew: 0.45, blush: 0.0 }),
  surprised: e({ brow: 0.35, browH: 1.0, lid: 1.0, wide: 1.0, happy: 0.0, px: 0.0, py: 0.0, mc: 0.0, mo: 0.75, skew: 0.0, blush: 0.0, mw: -0.7 }),
};
export const EMOTION_NAMES = Object.keys(EMOTIONS);
export const FACE_PARAM_NAMES = Object.keys(EMOTIONS.neutral!) as (keyof FaceParams)[];

/** Clamp ranges for face-value overrides (`wide 1`, `blush 0.8`). */
const RANGE: Record<keyof FaceParams, [number, number]> = {
  brow: [-1, 1], browH: [-1, 1], lid: [0, 1], wide: [0, 1], happy: [0, 1], px: [-1, 1], py: [-1, 1],
  mc: [-1, 1], mo: [0, 1], skew: [-1, 1], blush: [0, 1], mw: [-1, 1], wob: [0, 1],
};

/** Set individual face values on top of a blend (script raw items and emotion-block fields). */
export function withFace(base: FaceParams, over: Partial<Record<string, number>> | undefined): FaceParams {
  if (!over) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (!(k in RANGE) || typeof v !== 'number' || !Number.isFinite(v)) continue;
    const [lo, hi] = RANGE[k as keyof FaceParams];
    out[k as keyof FaceParams] = Math.max(lo, Math.min(hi, v));
  }
  return out;
}

/** [('tired', .8)] -> parameters. Weights below 1 are topped up with neutral (the prototype's blend()). */
export function blend(spec: readonly (readonly [string, number])[]): FaceParams {
  for (const [n] of spec) if (!EMOTIONS[n]) unknown('emotion', n, EMOTION_NAMES);
  let list = [...spec];
  let total = list.reduce((s, [, w]) => s + w, 0);
  if (total < 1) {
    list = [...list, ['neutral', 1 - total]];
    total = 1;
  }
  const out = Object.fromEntries(Object.keys(EMOTIONS.neutral!).map((k) => [k, 0])) as unknown as FaceParams;
  for (const [name, w] of list) {
    const p = EMOTIONS[name]!;
    for (const k of Object.keys(p) as (keyof FaceParams)[]) out[k] += (p[k] * w) / total;
  }
  return out;
}
