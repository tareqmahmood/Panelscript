/**
 * Character shorthand -> CharacterSpec. Scripts define characters in a few words
 * (`character mia: short, round glasses, messy bun, palette teal`); this maps those words onto
 * Pencils parts, builds and colours. Words not understood yet come back as warnings, never errors.
 */
import { CAST } from './cast.ts';
import type { BuildPreset, CharacterSpec, PartSpec, Proportions } from './types.ts';
import { BUILDS, KID, shapedBuild } from './rig.ts';
import type { BodyShape } from './rig.ts';

/** A human spec, or a placeholder for a rig Pencils can't draw yet (cat, robot, ...). */
export type ShorthandResult =
  | { kind: 'human'; spec: CharacterSpec; warnings: string[] }
  | { kind: 'placeholder'; id: string; rig: string; size: 'small' | 'average' | 'tall'; color: string; warnings: string[] };

/** One comma item of the shorthand, split into words: `round glasses` -> ['round', 'glasses']. */
export type ShorthandItem = readonly string[];

/** Colour words a `palette` item may name (pencils palette roles that suit clothing). */
const CLOTHING_ROLES = ['teal', 'mustard', 'navy', 'denim', 'red', 'brown', 'brown2', 'dark', 'white'];
const NON_HUMAN = ['cat', 'dog', 'robot', 'bird', 'ghost', 'quadruped', 'floater'];

/**
 * Hair colour words -> palette roles. Natural colours by default; dyed ones (pink, blue, purple)
 * only when the script writes them. Hair never takes the character's spot (clothing) colour.
 */
export const HAIR_COLORS: Readonly<Record<string, string>> = {
  black: 'hair-black', jet: 'hair-black',
  dark: 'hair-dark-brown',
  brown: 'hair-brown', brunette: 'hair-brown', chestnut: 'hair-brown',
  auburn: 'hair-auburn', red: 'hair-auburn', ginger: 'hair-auburn', redhead: 'hair-auburn', copper: 'hair-auburn',
  blonde: 'hair-blonde', blond: 'hair-blonde', golden: 'hair-blonde', sandy: 'hair-blonde', fair: 'hair-blonde',
  grey: 'hair-grey', gray: 'hair-grey', silver: 'hair-grey',
  white: 'hair-white', snowy: 'hair-white',
  pink: 'hair-pink', blue: 'hair-blue', purple: 'hair-purple', violet: 'hair-purple', lilac: 'hair-purple',
};
/** Words that name a hair colour on their own (`blonde`, `ginger`), without the word "hair". */
const HAIR_COLOR_NOUNS = new Set(['blonde', 'blond', 'brunette', 'redhead', 'ginger', 'auburn']);

/** Skin tone words -> palette roles (light to deep). */
export const SKIN_TONES: Readonly<Record<string, string>> = {
  light: 'skin-light', pale: 'skin-light', fair: 'skin-fair', olive: 'skin-olive', tan: 'skin-tan', medium: 'skin-tan',
  brown: 'skin-brown', deep: 'skin-deep', dark: 'skin-deep',
};

/** Hair-type words -> part kinds, most specific first. */
const HAIR_TYPES: [test: (has: (w: string) => boolean) => boolean, kind: string | null][] = [
  [(h) => h('afro'), 'hair.afro'],
  [(h) => h('puffs') || (h('coily') && h('puff')) || h('bunches'), 'hair.puffs'],
  [(h) => h('puff'), 'hair.puff'],
  [(h) => h('braids') || h('braided'), 'hair.braids'],
  [(h) => h('locs') || h('dreadlocks') || h('dreads'), 'hair.locs'],
  [(h) => h('fade'), 'hair.fade'],
  [(h) => h('buzz') || h('buzzcut') || h('crew'), 'hair.buzz'],
  [(h) => h('pixie'), 'hair.pixie'],
  [(h) => h('bob') && (h('curly') || h('coily')), 'hair.curlybob'],
  [(h) => h('bob'), 'hair.bob'],
  [(h) => h('ponytail') || h('pony'), 'hair.ponytail'],
  [(h) => h('bun'), 'hair.bun'],
  [(h) => h('balding') || h('receding'), 'hair.balding'],
  [(h) => h('bald'), null],
  [(h) => h('long') && (h('wavy') || h('curly')), 'hair.wavy'],
  [(h) => h('long'), 'hair.long'],
  [(h) => h('shaggy') || h('scruffy') || h('messy') || h('curly') || h('hair'), 'hair.shaggy'],
];
const HEIGHTS: Record<string, BuildPreset> = { short: 'short', tall: 'tall', average: 'average', medium: 'average' };
const SHAPES: Record<string, BodyShape> = {
  slim: 'slim', slender: 'slim', thin: 'slim', skinny: 'slim', broad: 'broad', stocky: 'broad', burly: 'broad', muscular: 'broad',
  'plus-size': 'plus', plus: 'plus', round: 'plus', heavy: 'plus', chubby: 'plus', curvy: 'plus',
  elderly: 'elderly', old: 'elderly', older: 'elderly', senior: 'elderly', aged: 'elderly',
};

const FILLER = new Set(['a', 'an', 'the', 'with', 'and', 'wears', 'wearing', 'in']);

function addPart(parts: PartSpec[], kind: string, params?: Record<string, string>): void {
  const at = parts.findIndex((p) => p.kind === kind);
  if (at < 0) parts.push(params ? { kind, params } : { kind });
  else if (params) parts[at] = { ...parts[at]!, params: { ...parts[at]!.params, ...params } };
}

/**
 * Map shorthand items to a spec. Known ids from the reference cast (mia, rex) start from their
 * cast spec, so their look stays canonical; the words then refine it.
 */
export function specFromShorthand(id: string, items: readonly ShorthandItem[]): ShorthandResult {
  const warnings: string[] = [];
  const flat = items.map((w) => w.map((x) => x.toLowerCase()));
  const all = flat.flat();
  const nonHuman = all.find((w) => NON_HUMAN.includes(w));
  if (nonHuman) {
    const size = all.includes('small') || all.includes('tiny') ? 'small' : all.includes('tall') || all.includes('big') ? 'tall' : 'average';
    let color = 'teal';
    const pi = flat.findIndex((w) => w[0] === 'palette');
    if (pi >= 0) color = [...flat[pi]!].reverse().find((w) => CLOTHING_ROLES.includes(w)) ?? color;
    else if (all.includes('ginger')) color = 'mustard';
    warnings.push(`character '${id}': ${nonHuman} characters aren't drawn yet (non-human rigs are a later milestone); showing a placeholder`);
    return { kind: 'placeholder', id, rig: nonHuman, size, color, warnings };
  }

  const base = CAST[id];
  const spec: CharacterSpec = base
    ? { ...base, colors: { ...base.colors }, parts: [...(base.parts ?? [])] }
    : { id, build: 'average', colors: { skin: 'skin', hair: 'hair-brown', top: 'teal', bottom: 'navy', shoes: 'dark' }, parts: [] };
  const parts = spec.parts!;
  let topSet = false;
  let hairColorSet = false;
  let height: BuildPreset | 'kid' | undefined;
  const shapes: BodyShape[] = [];
  const colorWord = (words: readonly string[]) => [...words].reverse().find((w) => CLOTHING_ROLES.includes(w));
  const garment = (kind: string, words: readonly string[], role?: 'top' | 'bottom') => {
    const col = colorWord(words);
    if (role && col) {
      spec.colors[role] = col;
      if (role === 'top') topSet = true;
      addPart(parts, kind);
    } else addPart(parts, kind, col ? { color: col } : undefined);
  };

  for (const words of flat) {
    const item = words.join(' ');
    const has = (w: string) => words.includes(w);
    if (words.length === 0) continue;
    if (words[0] === 'palette' || words[0] === 'colour' || words[0] === 'color') {
      const role = colorWord(words.slice(1));
      if (role) {
        spec.colors.top = role;
        topSet = true;
      } else warnings.push(`character '${id}': palette '${words.slice(1).join(' ')}' is not a known colour (try ${CLOTHING_ROLES.join(', ')})`);
      continue;
    }
    // build: a height and any body shapes, in one item or several ("tall, broad", "short plus-size")
    const buildWords = words.filter((w) => HEIGHTS[w] || SHAPES[w] || ['kid', 'child', 'little', 'small', 'young', 'size'].includes(w));
    if (buildWords.length === words.length || (words.length === 2 && item === 'plus size')) {
      for (const w of words) {
        if (HEIGHTS[w]) height = HEIGHTS[w];
        else if (SHAPES[w]) shapes.push(SHAPES[w]);
        else if (w === 'plus' || w === 'size') shapes.push('plus');
        else height = 'kid';
      }
      continue;
    }
    if (has('skin') || has('skinned') || has('complexion')) {
      const tone = words.find((w) => SKIN_TONES[w]);
      if (tone) spec.colors.skin = SKIN_TONES[tone];
      else warnings.push(`character '${id}': skin '${item}' is not a known tone (try ${Object.keys(SKIN_TONES).join(', ')})`);
      continue;
    }
    if (has('beard') || has('bearded') || has('stubble')) {
      const col = colorOfWords(words); // "grey beard": its own colour; the hair colour otherwise
      addPart(parts, 'beard.scruffy', col ? { color: col } : undefined);
      continue;
    }
    if (has('moustache') || has('mustache')) {
      const col = colorOfWords(words); // "grey beard": its own colour; the hair colour otherwise
      addPart(parts, 'moustache', col ? { color: col } : undefined);
      continue;
    }
    if (has('glasses') || has('specs') || has('spectacles')) {
      addPart(parts, 'glasses.round');
      continue;
    }
    if (has('hoodie') || has('hood') || has('hooded')) {
      garment('hood', words, 'top');
      continue;
    }
    if (has('hijab') || has('headscarf')) {
      garment('hijab', words);
      continue;
    }
    if (has('headwrap') || (has('head') && has('wrap')) || has('gele')) {
      garment('headwrap', words);
      continue;
    }
    if (has('turban')) {
      garment('turban', words);
      continue;
    }
    if (has('beanie')) {
      garment('beanie', words);
      continue;
    }
    if (has('cap')) {
      garment('flat cap', words);
      continue;
    }
    if (has('headphones')) {
      garment('headphones', words);
      continue;
    }
    if (has('tie') || has('necktie')) {
      garment('tie', words);
      continue;
    }
    if (has('blazer') || has('jacket') || has('suit')) {
      garment('blazer', words, 'top');
      continue;
    }
    if (has('cardigan')) {
      garment('cardigan', words, 'top');
      continue;
    }
    if (has('t-shirt') || has('tshirt') || has('tee')) {
      garment('tshirt', words, 'top');
      continue;
    }
    if (has('dress')) {
      garment('dress', words, 'top');
      continue;
    }
    if (has('skirt')) {
      garment('skirt', words, 'bottom');
      continue;
    }
    if (has('jeans') || has('trousers') || has('pants') || has('slacks')) {
      spec.colors.bottom = colorWord(words) ?? (has('jeans') ? 'denim' : spec.colors.bottom ?? 'navy');
      continue;
    }
    // a colour on its own ("blonde", "ginger") recolours the hair, like "blonde hair"
    const named = words.filter((w) => !FILLER.has(w));
    if (named.length && named.some((w) => HAIR_COLOR_NOUNS.has(w)) && named.every((w) => HAIR_COLORS[w])) {
      if (!parts.some((p) => p.kind.startsWith('hair.'))) setHair(parts, 'hair.shaggy');
      if (hairColor(words, spec)) hairColorSet = true;
      continue;
    }
    const hairType = HAIR_TYPES.find(([t]) => t(has));
    if (hairType) {
      const [, kind] = hairType;
      // a colour-only item ("grey hair") recolours the hair a character already has
      const colourOnly = kind === 'hair.shaggy' && !has('shaggy') && !has('scruffy') && !has('messy') && !has('curly') && parts.some((p) => p.kind.startsWith('hair.'));
      if (!colourOnly) setHair(parts, kind);
      if (hairColor(words, spec)) hairColorSet = true;
      const odd = words.find((w) => CLOTHING_ROLES.includes(w) && !HAIR_COLORS[w]);
      if (odd) warnings.push(`character '${id}': '${odd}' is not a hair colour (try black, dark brown, brown, red, blonde, grey, white; dyed: pink, blue, purple)`);
      continue;
    }
    const rest = words.filter((w) => !FILLER.has(w));
    if (rest.length) warnings.push(`character '${id}': '${item}' isn't drawn yet; skipped`);
  }
  if (height !== undefined || shapes.length) {
    const prev = spec.build;
    const prevBase: BuildPreset = typeof prev === 'string' ? prev : prev?.base ?? 'average';
    const kid = height === 'kid' || (height === undefined && typeof prev === 'object' && prev.base === 'short' && prev.torso === KID.torso);
    const base: BuildPreset = kid ? 'short' : height === undefined || height === 'kid' ? prevBase : height;
    const start: Proportions = kid ? { ...BUILDS.short, ...KID } : BUILDS[base];
    const over = shapedBuild(start, shapes);
    spec.build = kid || shapes.length ? { ...(kid ? KID : {}), ...over, base } : base;
  }
  // older characters go grey unless the script gives a hair colour
  if (shapes.includes('elderly') && !hairColorSet) spec.colors.hair = 'hair-grey';
  // Clothes read better when top and bottom differ.
  if (topSet && spec.colors.top === spec.colors.bottom) spec.colors.bottom = spec.colors.top === 'navy' ? 'brown2' : 'navy';
  return { kind: 'human', spec, warnings };
}

function setHair(parts: PartSpec[], kind: string | null): void {
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i]!.kind.startsWith('hair.')) parts.splice(i, 1);
  if (kind) parts.unshift({ kind });
}

/** The hair colour an item names ("dark brown" = dark brown, "light brown" = brown), if any. */
function colorOfWords(words: readonly string[]): string | undefined {
  if (words.includes('dark') && (words.includes('brown') || words.includes('brunette'))) return 'hair-dark-brown';
  let role: string | undefined;
  for (const w of words) if (HAIR_COLORS[w]) role = HAIR_COLORS[w];
  return role;
}

function hairColor(words: readonly string[], spec: CharacterSpec): boolean {
  const role = colorOfWords(words);
  if (role) spec.colors.hair = role;
  return !!role;
}
