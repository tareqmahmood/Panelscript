import type { CharacterSpec } from './types.ts';

/** Reference cast. Colours are palette role names the style resolves. */
export const MIA: CharacterSpec = {
  id: 'mia', build: 'short', head: { aspect: 0.96 },
  colors: { skin: 'skin', hair: 'brown', top: 'teal', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hair.bun' }, { kind: 'glasses.round' }],
};

export const REX: CharacterSpec = {
  id: 'rex', build: 'tall', head: { aspect: 1.1 },
  colors: { skin: 'skin', hair: 'brown2', top: 'mustard', bottom: 'denim', shoes: 'dark' },
  parts: [{ kind: 'hair.shaggy' }, { kind: 'beard.scruffy' }, { kind: 'hood' }],
};

export const CAST: Readonly<Record<string, CharacterSpec>> = { mia: MIA, rex: REX };
