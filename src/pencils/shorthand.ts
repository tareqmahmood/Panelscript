/**
 * Character shorthand -> CharacterSpec. Scripts define characters in a few words
 * (`character mia: short, round glasses, messy bun, palette teal`); this maps those words onto
 * Pencils parts, builds and colours. Words not understood yet come back as warnings, never errors.
 */
import { CAST } from './cast.ts';
import type { BuildPreset, CharacterSpec, PartSpec, Proportions } from './types.ts';
import { BUILDS, KID, shapedBuild } from './rig.ts';
import type { BodyShape } from './rig.ts';
import { DEFAULT_CAT, DEFAULT_DOG } from './cat.ts';
import { activeOverlay } from './overlay.ts';
import type { CatLook } from './cat.ts';
import { DEFAULT_ROBOT } from './robot.ts';
import type { RobotLook } from './robot.ts';

/**
 * A spec Pencils can draw (rig human, robot or cat: `figure`), or a placeholder for a rig it
 * can't draw yet (dog, bird, ghost ...).
 */
export type ShorthandResult =
  | { kind: 'figure'; spec: CharacterSpec; warnings: string[] }
  | { kind: 'placeholder'; id: string; rig: string; size: 'small' | 'average' | 'tall'; color: string; warnings: string[] };

/** One comma item of the shorthand, split into words: `round glasses` -> ['round', 'glasses']. */
export type ShorthandItem = readonly string[];

/** An indented detail line of a character block: `ears: pointed`, `part antenna: attach head.top`. */
export interface ShorthandField {
  key: string;
  name?: string;
  items: readonly ShorthandItem[];
}

/** Colour words a `palette` item may name (pencils palette roles that suit clothing). */
export const CLOTHING_ROLES = ['teal', 'mustard', 'navy', 'denim', 'red', 'brown', 'brown2', 'dark', 'white'];
const NON_HUMAN = ['bird', 'ghost', 'floater', 'horse'];
export const CAT_WORDS = ['cat', 'kitten', 'kitty', 'quadruped'];
/** Dogs are drawn on the cat rig (src/pencils/cat.ts DEFAULT_DOG). */
export const DOG_WORDS = ['dog', 'puppy', 'pup', 'doggo', 'pooch', 'hound'];
export const ROBOT_WORDS = ['robot', 'android', 'bot', 'droid', 'automaton'];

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
export const HEIGHTS: Record<string, BuildPreset> = { short: 'short', tall: 'tall', average: 'average', medium: 'average' };
export const SHAPES: Record<string, BodyShape> = {
  slim: 'slim', slender: 'slim', thin: 'slim', skinny: 'slim', broad: 'broad', stocky: 'broad', burly: 'broad', muscular: 'broad',
  'plus-size': 'plus', plus: 'plus', round: 'plus', heavy: 'plus', chubby: 'plus', curvy: 'plus',
  elderly: 'elderly', old: 'elderly', older: 'elderly', senior: 'elderly', aged: 'elderly',
};

/**
 * Words the people shorthand draws, by group, for docs and the skill reference
 * (scripts/gen-skill-reference.ts). test/skill.test.ts checks each parses without a warning.
 */
export const PERSON_WORDS: Readonly<Record<string, readonly string[]>> = {
  kid: ['kid', 'child', 'small', 'little', 'young'],
  hair: [
    'afro', 'coily puffs', 'puff', 'box braids', 'locs', 'fade', 'buzz cut', 'pixie', 'bob', 'curly bob', 'ponytail', 'bun',
    'messy bun', 'long hair', 'long wavy hair', 'shaggy hair', 'messy hair', 'curly hair', 'balding', 'bald',
  ],
  face: ['round glasses', 'scruffy beard', 'beard', 'stubble', 'moustache'],
  coverings: ['hijab', 'headwrap', 'turban', 'beanie', 'flat cap', 'headphones'],
  clothes: ['t-shirt', 'hoodie', 'blazer', 'jacket', 'suit', 'cardigan', 'dress', 'skirt', 'tie', 'jeans', 'trousers'],
};
/** Cat and dog words besides coats (FUR, patterns) and sizes, by group (checked like PERSON_WORDS). */
export const ANIMAL_WORDS: Readonly<Record<string, readonly string[]>> = {
  patterns: ['tabby', 'calico', 'tortoiseshell', 'tuxedo'],
  body: ['fluffy', 'chonky', 'kitten', 'puppy', 'small', 'big'],
  ears: ['pointed ears', 'round ears', 'folded ears', 'floppy ears'],
  tail: ['short tail', 'long tail', 'curly tail'],
  eyes: ['green eyes', 'yellow eyes', 'amber eyes', 'blue eyes', 'round eyes', 'slit eyes'],
};
/** Robot words besides shell colours (SHELL), by group (checked like PERSON_WORDS). */
export const ROBOT_WORD_GROUPS: Readonly<Record<string, readonly string[]>> = {
  build: ['small', 'short', 'average', 'tall'],
  head: ['box head', 'round head'],
  face: ['screen', 'visor', 'led eyes'],
  extras: ['antenna', 'no antenna', 'wheels'],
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
export function specFromShorthand(id: string, items: readonly ShorthandItem[], fields: readonly ShorthandField[] = []): ShorthandResult {
  const warnings: string[] = [];
  const flat = items.map((w) => w.map((x) => x.toLowerCase()));
  const all = flat.flat();
  if (all.some((w) => CAT_WORDS.includes(w) || DOG_WORDS.includes(w))) return catFromShorthand(id, flat, fields, all.some((w) => DOG_WORDS.includes(w)));
  if (all.some((w) => ROBOT_WORDS.includes(w))) return robotFromShorthand(id, flat, fields);
  const nonHuman = all.find((w) => NON_HUMAN.includes(w));
  if (nonHuman) {
    const size = all.includes('small') || all.includes('tiny') ? 'small' : all.includes('tall') || all.includes('big') ? 'tall' : 'average';
    let color = 'teal';
    const pi = flat.findIndex((w) => w[0] === 'palette');
    if (pi >= 0) color = [...flat[pi]!].reverse().find((w) => CLOTHING_ROLES.includes(w)) ?? color;
    warnings.push(`character '${id}': ${nonHuman} characters aren't drawn yet (cats, dogs and robots are); showing a placeholder`);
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
  if (fields.length) warnings.push(`character '${id}': detail lines (${fields.map((f) => f.key).join(', ')}) aren't applied to people yet`);
  return { kind: 'figure', spec, warnings };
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

// ---------------------------------------------------------------- cats

/** Coat words: base colour role, tabby stripe role, eye colour role. */
export const FUR: Readonly<Record<string, { fur: string; stripe: string; eyes: string }>> = {
  black: { fur: 'hair-black', stripe: 'dark', eyes: 'sun' },
  white: { fur: 'white', stripe: 'hair-grey', eyes: 'hair-blue' },
  ginger: { fur: 'mustard', stripe: 'hair-auburn', eyes: 'leaf' },
  orange: { fur: 'mustard', stripe: 'hair-auburn', eyes: 'leaf' },
  marmalade: { fur: 'mustard', stripe: 'hair-auburn', eyes: 'leaf' },
  grey: { fur: 'hair-grey', stripe: 'sheen', eyes: 'mustard' },
  gray: { fur: 'hair-grey', stripe: 'sheen', eyes: 'mustard' },
  silver: { fur: 'hair-grey', stripe: 'sheen', eyes: 'leaf' },
  blue: { fur: 'hair-grey', stripe: 'sheen', eyes: 'mustard' },
  brown: { fur: 'hair-brown', stripe: 'hair-dark-brown', eyes: 'mustard' },
  cream: { fur: 'hair-blonde', stripe: 'mustard', eyes: 'mustard' },
  golden: { fur: 'mustard', stripe: 'hair-auburn', eyes: 'hair-dark-brown' },
  chocolate: { fur: 'hair-dark-brown', stripe: 'hair-black', eyes: 'mustard' },
};
/** Built-in cat coat and pattern words (a pack's coat words may not reuse them). */
export const BUILTIN_COAT_WORDS: readonly string[] = [
  ...Object.keys(FUR), 'tabby', 'striped', 'stripy', 'mackerel', 'calico', 'tortoiseshell', 'tortie', 'patchy', 'patches', 'tuxedo', 'tux',
  'fluffy', 'longhair', 'long-haired', 'floofy', 'fuzzy', 'chonky', 'chonk', 'fat', 'chubby', 'chunky', 'plump', 'round',
];
export const EYE_COLOURS: Readonly<Record<string, string>> = {
  green: 'leaf', yellow: 'sun', amber: 'mustard', gold: 'mustard', golden: 'mustard', orange: 'mustard', blue: 'hair-blue', copper: 'mustard',
};

/**
 * Cat words: a coat colour (black, white, ginger, grey, brown, cream), a pattern (tabby, calico,
 * tuxedo), `fluffy`, `chonky`, `kitten`, a size (small, big), ears (pointed, round, folded),
 * `short tail`, eye colours (`green eyes`) and pupils (`round eyes`, `slit eyes`).
 */
function catFromShorthand(id: string, flat: readonly (readonly string[])[], fields: readonly ShorthandField[], dog = false): ShorthandResult {
  const warnings: string[] = [];
  const base = dog ? DEFAULT_DOG : DEFAULT_CAT;
  const look: CatLook = { ...base, tail: { ...base.tail } };
  const animal = dog ? 'dog' : 'cat';
  let furSet = false;
  let eyeSet = false;
  let stripeSet = false;
  const apply = (words: readonly string[], key?: string): boolean => {
    const has = (w: string) => words.includes(w);
    let used = false;
    if (key === 'eyes' || has('eyes') || has('eye')) {
      for (const w of words) {
        if (EYE_COLOURS[w]) {
          look.eyeColor = EYE_COLOURS[w];
          eyeSet = true;
          used = true;
        }
        if (w === 'round' || w === 'slit' || w === 'slits') {
          look.eyes = w === 'round' ? 'round' : 'slit';
          used = true;
        }
      }
      return used;
    }
    if (key === 'ears' || has('ears') || has('ear')) {
      for (const w of words) if (w === 'pointed' || w === 'pointy' || w === 'round' || w === 'folded' || w === 'fold' || w === 'floppy' || w === 'droopy') {
        look.ears = w === 'round' ? 'round' : w === 'folded' || w === 'fold' ? 'folded' : w === 'floppy' || w === 'droopy' ? 'floppy' : 'pointed';
        used = true;
      }
      return used || key === 'ears';
    }
    if (key === 'tail' || has('tail')) {
      for (let i = 0; i < words.length; i++) {
        const w = words[i]!;
        if (w === 'short' || w === 'stubby' || w === 'bobbed') look.tail.length = 0.55;
        else if (w === 'long') look.tail.length = 1.15;
        else if (w === 'curl' || w === 'curly') {
          const n = Number(words[i + 1]);
          look.tail.curl = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0.8;
        }
      }
      return true;
    }
    for (const w of words) {
      const coat = activeOverlay()?.coats[w];
      if (coat) {
        look.fur = coat.fur;
        look.pattern = coat.pattern;
        if (coat.marks) look.stripe = coat.marks;
        if (coat.patches) look.patches = [...coat.patches];
        if (coat.eyes && !eyeSet && !dog) look.eyeColor = coat.eyes;
        furSet = true;
        stripeSet = !!coat.marks;
        used = true;
      } else if (CAT_WORDS.includes(w) || DOG_WORDS.includes(w)) {
        if (w === 'kitten' || w === 'puppy' || w === 'pup') look.kitten = true;
        used = true;
      } else if (FUR[w] && !(look.pattern === 'calico')) {
        if (!furSet || look.pattern !== 'tuxedo') {
          look.fur = FUR[w].fur;
          if (!stripeSet) look.stripe = FUR[w].stripe;
          if (!eyeSet && !dog) look.eyeColor = FUR[w].eyes;
          furSet = true;
        }
        used = true;
      } else if (w === 'tabby' || w === 'striped' || w === 'stripy' || w === 'mackerel') {
        look.pattern = 'tabby';
        if (!furSet) {
          look.fur = 'hair-brown';
          look.stripe = 'hair-dark-brown';
          if (!dog) look.eyeColor = 'mustard';
        }
        used = true;
      } else if (w === 'calico' || w === 'tortoiseshell' || w === 'tortie' || w === 'patchy' || w === 'patches') {
        look.pattern = 'calico';
        look.fur = 'white';
        if (!eyeSet && !dog) look.eyeColor = 'mustard';
        used = true;
      } else if (w === 'tuxedo' || w === 'tux') {
        look.pattern = 'tuxedo';
        look.fur = 'hair-black';
        if (!eyeSet && !dog) look.eyeColor = 'sun';
        furSet = true;
        used = true;
      } else if (w === 'fluffy' || w === 'longhair' || w === 'long-haired' || w === 'floofy' || w === 'fuzzy') {
        look.fluffy = true;
        used = true;
      } else if (w === 'chonky' || w === 'chonk' || w === 'fat' || w === 'chubby' || w === 'chunky' || w === 'plump' || w === 'round') {
        look.chonky = true;
        used = true;
      } else if (w === 'small' || w === 'tiny' || w === 'little' || w === 'short') {
        look.size = 0.85;
        used = true;
      } else if (w === 'big' || w === 'large' || w === 'tall') {
        look.size = 1.15;
        used = true;
      } else if (w === 'average' || w === 'medium') used = true;
    }
    return used;
  };
  for (const words of flat) {
    const named = words.filter((w) => !FILLER.has(w));
    if (!named.length) continue;
    if (!apply(named)) warnings.push(`character '${id}': '${words.join(' ')}' isn't a ${animal} word (try a coat: black, white, ginger, grey, brown, cream, tabby, calico, tuxedo; or fluffy, chonky, ${dog ? 'puppy' : 'kitten'}); skipped`);
  }
  for (const f of fields) {
    const words = f.items.flat().map((w) => w.toLowerCase());
    if (f.key === 'ears' || f.key === 'tail' || f.key === 'eyes') apply(words, f.key);
    else if (f.key === 'colors' || f.key === 'palette' || f.key === 'build') {
      if (!apply(words)) warnings.push(`character '${id}': '${f.key}: ${words.join(' ')}' isn't a ${animal} word; skipped`);
    } else warnings.push(`character '${id}': '${f.key}' doesn't apply to a ${animal} (${animal}s take ears, tail, eyes, colors); skipped`);
  }
  return { kind: 'figure', spec: { id, rig: 'cat', colors: {}, cat: look }, warnings };
}

// ---------------------------------------------------------------- robots

/** Shell colours a robot may name (clothing roles plus metals). */
export const SHELL: Readonly<Record<string, string>> = {
  metal: 'hair-grey', metallic: 'hair-grey', silver: 'hair-grey', steel: 'hair-grey', chrome: 'hair-grey', grey: 'hair-grey', gray: 'hair-grey',
  ...Object.fromEntries(CLOTHING_ROLES.map((r) => [r, r])),
};

/**
 * Robot words: a build (short, average, tall), `box head` / `round head`, a face kit (`screen`,
 * `visor`, `led eyes`), `antenna` / `no antenna`, `wheels` (a tracked base instead of legs), and
 * `palette <colour>` for the shell (metal, silver or a clothing colour).
 */
function robotFromShorthand(id: string, flat: readonly (readonly string[])[], fields: readonly ShorthandField[]): ShorthandResult {
  const warnings: string[] = [];
  const look: RobotLook = { ...DEFAULT_ROBOT };
  const spec: CharacterSpec = { id, rig: 'robot', build: 'average', colors: { top: 'teal', accent: 'red' }, robot: look };
  let size: number | undefined;
  const apply = (words: readonly string[], key?: string): boolean => {
    const has = (w: string) => words.includes(w);
    let used = false;
    if (key === 'head' || has('head')) {
      if (has('box') || has('boxy') || has('square') || has('cube')) look.head = 'box';
      if (has('round') || has('dome') || has('ball') || has('sphere')) look.head = 'round';
      const si = words.indexOf('size');
      if (si >= 0 && Number.isFinite(Number(words[si + 1]))) size = Math.max(0.7, Math.min(1.4, Number(words[si + 1])));
      return true;
    }
    if (key === 'eyes' || key === 'face' || has('eyes') || has('visor') || has('screen') || has('led') || has('leds')) {
      if (has('visor')) look.eyes = 'visor';
      else if (has('led') || has('leds') || has('lamp') || has('lamps') || has('round')) look.eyes = 'led';
      else if (has('screen') || has('display')) look.eyes = 'screen';
      return true;
    }
    if (key === 'colors' || key === 'palette') {
      for (let i = 0; i < words.length; i++) {
        const w = words[i]!;
        const next = words[i + 1];
        if ((w === 'accent' || w === 'light') && next && SHELL[next]) {
          spec.colors.accent = SHELL[next];
          i++;
        } else if ((w === 'body' || w === 'shell' || w === 'top') && next && SHELL[next]) {
          spec.colors.top = SHELL[next];
          i++;
        } else if (SHELL[w]) spec.colors.top = SHELL[w];
      }
      return true;
    }
    if (key === 'part' || has('antenna') || has('antennae')) {
      look.antenna = !has('no');
      return true;
    }
    for (const w of words) {
      if (ROBOT_WORDS.includes(w)) used = true;
      else if (w === 'wheels' || w === 'wheeled' || w === 'wheel' || w === 'treads' || w === 'tracks' || w === 'tracked') {
        look.wheels = true;
        used = true;
      } else if (HEIGHTS[w]) {
        spec.build = HEIGHTS[w];
        used = true;
      } else if (w === 'small' || w === 'little' || w === 'tiny') {
        spec.build = 'short';
        used = true;
      } else if (w === 'palette' || w === 'colour' || w === 'color') used = true;
      else if (SHELL[w]) {
        spec.colors.top = SHELL[w];
        used = true;
      }
    }
    return used;
  };
  for (const words of flat) {
    const named = words.filter((w) => !FILLER.has(w));
    if (!named.length) continue;
    if (!apply(named)) warnings.push(`character '${id}': '${words.join(' ')}' isn't a robot word (try tall, box head, round head, visor, screen, led eyes, antenna, wheels, palette teal); skipped`);
  }
  for (const f of fields) {
    const words = [...(f.name ? [f.name] : []), ...f.items.flat()].map((w) => w.toLowerCase());
    if (['head', 'eyes', 'face', 'colors', 'palette'].includes(f.key)) apply(words, f.key);
    else if (f.key === 'part') {
      if (f.name === 'antenna' || words.some((w) => w.startsWith('antenna'))) apply(['antenna'], 'part');
      else warnings.push(`character '${id}': part '${f.name ?? '?'}' isn't drawn for robots yet (built in: antenna); skipped`);
    } else if (f.key === 'build') apply(words);
    else warnings.push(`character '${id}': '${f.key}' doesn't apply to a robot (robots take head, eyes, colors, part antenna); skipped`);
  }
  if (size !== undefined) spec.head = { size };
  return { kind: 'figure', spec, warnings };
}
