/**
 * Word lists the parser checks names against. Built-ins come from src/pencils and src/inker;
 * "planned" words are named in docs/design/data-model.md but not drawn yet, so they parse
 * with a warning instead of an error.
 */
import { POSES, POSE_NAMES } from '../pencils/poses.ts';
import { CAT_POSES, CAT_POSE_NAMES } from '../pencils/cat.ts';
import { EMOTIONS, EMOTION_NAMES } from '../pencils/emotions.ts';
import { VIEW_NAMES } from '../pencils/views.ts';
import { BASE_STYLE, builtinStyles } from '../inker/styles.ts';
import { PALETTE_ROLES } from '../inker/style-types.ts';
import { BUILTIN_PROP_NAMES } from '../props/library.ts';
import type { PoseLayer, ShotAngle, ShotSize } from './ast.ts';

export const KEYWORDS = ['title', 'style', 'format', 'use', 'character', 'pose', 'emotion', 'prop', 'panel', 'page'] as const;
/** Ids a character may not take, because panel lines start with them. */
export const RESERVED = new Set<string>([...KEYWORDS, 'caption', 'sfx']);

/**
 * Output formats (`format: vertical`): the classic horizontal strip, five social-media layouts and
 * comic-book pages. The renderer owns the geometry (src/render/formats.ts); the parser only checks the name.
 */
export const FORMATS = ['strip', 'vertical', 'square', 'mobile', 'carousel', 'story', 'book'] as const;
export type FormatName = (typeof FORMATS)[number];
/** Other names a format answers to (`format: comic` is the book). */
export const FORMAT_ALIASES: Readonly<Record<string, FormatName>> = { comic: 'book' };
/** A format name or alias, as the canonical name; undefined when it is neither. */
export function formatName(v: string): FormatName | undefined {
  const id = v.trim().toLowerCase();
  if ((FORMATS as readonly string[]).includes(id)) return id as FormatName;
  return FORMAT_ALIASES[id];
}

export const SHOT_SIZES: readonly ShotSize[] = ['wide', 'medium', 'close-up', 'extreme close-up'];
export const SHOT_ANGLES: readonly ShotAngle[] = ['low angle', 'high angle'];

/** People's poses plus the cat's own (`loaf`, `tail up` ...); `walking` and `lying` are drawn for cats. */
export const BUILTIN_POSES: readonly string[] = [...POSE_NAMES, ...CAT_POSE_NAMES.filter((n) => !POSE_NAMES.includes(n))];
export const PLANNED_POSES: Readonly<Record<string, PoseLayer>> = {
  hovering: 'base', kneeling: 'base',
};
export const BUILTIN_EMOTIONS: readonly string[] = EMOTION_NAMES;
export const PLANNED_EMOTIONS: readonly string[] = ['wistful', 'angry', 'confused'];

export const VIEWS: readonly string[] = VIEW_NAMES;
export const VIEW_ALIASES: Readonly<Record<string, string>> = { 'back view': 'back' };
export const LOOK_DIRECTIONS = ['left', 'right', 'front', 'up', 'down'] as const;

/** Face parameters an emotion block or a raw item may set, plus emanata (doc section 4). */
export const FACE_CHANNELS: readonly string[] = [...new Set([...Object.keys(EMOTIONS.neutral ?? {}), 'tears', 'sweat', 'steam', 'sparkle'])];
export const EMOTION_KEYS: readonly string[] = ['mix', ...FACE_CHANNELS];

/** Words that belong before the colon (`mia whispers: "..."`), not in the parenthetical. */
export const BALLOON_VERBS = { says: 'speech', thinks: 'thought', whispers: 'whisper', shouts: 'shout' } as const;
export const BALLOON_WORDS: Readonly<Record<string, keyof typeof BALLOON_VERBS>> = {
  whisper: 'whispers', whispering: 'whispers', whispered: 'whispers',
  shout: 'shouts', shouting: 'shouts', yelling: 'shouts', screaming: 'shouts',
  think: 'thinks', thinking: 'thinks', thought: 'thinks',
};

export const BUILTIN_PROPS: readonly string[] = BUILTIN_PROP_NAMES;
/** Where `prop <id> on <surface>` can stand a prop. `table` takes whichever table-top the set has. */
export const SURFACES: readonly string[] = ['desk', 'table', 'counter', 'bar', 'shelf', 'nightstand', 'bed', 'bench', 'floor', 'ground'];
export const SIZE_WORDS = { small: 0.7, large: 1.4 } as const;

export const POSE_LAYERS: readonly PoseLayer[] = ['base', 'modifier', 'gesture'];
export const POSE_CHANNELS: readonly string[] = [
  'root', 'spine', 'head', 'neck', 'shoulders', 'forelimb.primary', 'forelimb.other', 'forelimb.both',
  'hindlimb', 'hindlimb.primary', 'hindlimb.other', 'support', 'tail', 'ears',
];
export const RIGS: readonly string[] = ['human', 'quadruped', 'robot', 'floater', 'biped', 'custom'];

export const CHARACTER_KEYS: readonly string[] = [
  'rig', 'build', 'head', 'face', 'eyes', 'ears', 'nose', 'mouth', 'hair', 'tail', 'colors', 'palette',
  'part', 'handed', 'seed',
];

export const BUILTIN_STYLES: readonly string[] = ['base', ...Object.keys(builtinStyles)];
/** Style groups and their keys, read off the base style so they track src/inker. */
export const STYLE_GROUPS: Readonly<Record<string, readonly string[]>> = (() => {
  const out: Record<string, string[]> = { description: [] };
  for (const [group, val] of Object.entries(BASE_STYLE)) {
    if (val === null || typeof val !== 'object') continue;
    out[group] = Object.keys(val);
  }
  out.color = [...(out.color ?? []), ...PALETTE_ROLES];
  return out;
})();

/** Built-in pose layers and the limb channels a gesture claims (for conflict checks). */
export function builtinPoseInfo(name: string): { layer: PoseLayer; limbs: string[] } | undefined {
  const d = POSES[name];
  if (!d) {
    const c = CAT_POSES[name];
    return c ? { layer: c.layer, limbs: [] } : undefined;
  }
  return { layer: d.layer, limbs: expandLimbs(Object.keys(d.limbs ?? {})) };
}

export function expandLimbs(keys: readonly string[]): string[] {
  const out = new Set<string>();
  for (const k of keys) {
    if (k === 'forelimb.both') {
      out.add('forelimb.primary');
      out.add('forelimb.other');
    } else if (k.startsWith('forelimb.') || k.startsWith('hindlimb')) out.add(k);
  }
  return [...out];
}
