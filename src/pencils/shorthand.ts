/**
 * Character shorthand -> CharacterSpec. Scripts define characters in a few words
 * (`character mia: short, round glasses, messy bun, palette teal`); this maps those words onto
 * Pencils parts, builds and colours. Words not understood yet come back as warnings, never errors.
 */
import { CAST } from './cast.ts';
import type { CharacterSpec, PartSpec, Proportions } from './types.ts';

/** A human spec, or a placeholder for a rig Pencils can't draw yet (cat, robot, ...). */
export type ShorthandResult =
  | { kind: 'human'; spec: CharacterSpec; warnings: string[] }
  | { kind: 'placeholder'; id: string; rig: string; size: 'small' | 'average' | 'tall'; color: string; warnings: string[] };

/** One comma item of the shorthand, split into words: `round glasses` -> ['round', 'glasses']. */
export type ShorthandItem = readonly string[];

const KID: Partial<Proportions> & { base: 'short' } = {
  base: 'short', headR: 23, headAspect: 0.98, torso: 29, shoulder: 10, hip: 8, upper: 15, fore: 14, thigh: 18, shin: 17,
  limbW: 7.5, legW: 8.5, neck: 3, neckW: 7,
};

/** Colour words a `palette` item may name (pencils palette roles that suit clothing). */
const CLOTHING_ROLES = ['teal', 'mustard', 'navy', 'denim', 'red', 'brown', 'brown2', 'dark', 'white'];
const NON_HUMAN = ['cat', 'dog', 'robot', 'bird', 'ghost', 'quadruped', 'floater'];

const HAIR_COLORS: Record<string, string> = {
  brown: 'brown', brunette: 'brown', dark: 'brown2', black: 'dark', blonde: 'mustard', blond: 'mustard',
  ginger: 'red', red: 'red', grey: 'white', gray: 'white', white: 'white',
};

const FILLER = new Set(['a', 'an', 'the', 'with', 'and', 'wears', 'wearing', 'in']);

function addPart(parts: PartSpec[], kind: string): void {
  if (!parts.some((p) => p.kind === kind)) parts.push({ kind });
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
    : { id, build: 'average', colors: { skin: 'skin', hair: 'brown', top: 'teal', bottom: 'navy', shoes: 'dark' }, parts: [] };
  const parts = spec.parts!;
  let topSet = false;

  for (const words of flat) {
    const item = words.join(' ');
    const has = (w: string) => words.includes(w);
    if (words.length === 0) continue;
    if (words[0] === 'palette' || words[0] === 'colour' || words[0] === 'color') {
      const role = [...words.slice(1)].reverse().find((w) => CLOTHING_ROLES.includes(w));
      if (role) {
        spec.colors.top = role;
        topSet = true;
      } else warnings.push(`character '${id}': palette '${words.slice(1).join(' ')}' is not a known colour (try ${CLOTHING_ROLES.join(', ')})`);
      continue;
    }
    if (words.length === 1 && ['short', 'tall', 'average', 'medium'].includes(item)) {
      spec.build = item === 'medium' ? 'average' : (item as 'short' | 'tall' | 'average');
      continue;
    }
    if (['kid', 'child', 'little', 'small', 'young'].includes(item)) {
      spec.build = { ...KID };
      continue;
    }
    if (has('beard') || has('bearded') || has('stubble')) {
      addPart(parts, 'beard.scruffy');
      continue;
    }
    if (has('glasses') || has('specs') || has('spectacles')) {
      addPart(parts, 'glasses.round');
      continue;
    }
    if (has('hoodie') || has('hood') || has('hooded')) {
      addPart(parts, 'hood');
      continue;
    }
    if (has('bun')) {
      setHair(parts, 'hair.bun');
      hairColor(words, spec);
      continue;
    }
    if (has('hair') || has('shaggy') || has('scruffy') || has('messy')) {
      if (has('bald')) setHair(parts, null);
      else setHair(parts, 'hair.shaggy');
      hairColor(words, spec);
      continue;
    }
    if (has('bald')) {
      setHair(parts, null);
      continue;
    }
    const rest = words.filter((w) => !FILLER.has(w));
    if (rest.length) warnings.push(`character '${id}': '${item}' isn't drawn yet; skipped`);
  }
  // Clothes read better when top and bottom differ.
  if (topSet && spec.colors.top === spec.colors.bottom) spec.colors.bottom = spec.colors.top === 'navy' ? 'brown2' : 'navy';
  return { kind: 'human', spec, warnings };
}

function setHair(parts: PartSpec[], kind: string | null): void {
  for (let i = parts.length - 1; i >= 0; i--) if (parts[i]!.kind.startsWith('hair.')) parts.splice(i, 1);
  if (kind) parts.unshift({ kind });
}

function hairColor(words: readonly string[], spec: CharacterSpec): void {
  for (const w of words) if (HAIR_COLORS[w]) spec.colors.hair = HAIR_COLORS[w];
}
