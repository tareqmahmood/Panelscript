import type { CharacterSpec } from './types.ts';
import { BUILDS, KID, shapedBuild } from './rig.ts';

/** Reference cast. Colours are palette role names the style resolves. */
export const MIA: CharacterSpec = {
  id: 'mia', build: 'short', head: { aspect: 0.96 },
  colors: { skin: 'skin', hair: 'hair-brown', top: 'teal', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hair.bun' }, { kind: 'glasses.round' }],
};

export const REX: CharacterSpec = {
  id: 'rex', build: 'tall', head: { aspect: 1.1 },
  colors: { skin: 'skin', hair: 'hair-dark-brown', top: 'mustard', bottom: 'denim', shoes: 'dark' },
  parts: [{ kind: 'hair.shaggy' }, { kind: 'beard.scruffy' }, { kind: 'hood' }],
};

/*
 * The wider cast (docs/cast.md): varied in age, build, skin tone, hair and dress, each with a
 * silhouette that reads at strip size. Everyone uses the same face system; gender comes from the
 * choices (hair, clothes, build), never from a switch.
 */
export const AMARA: CharacterSpec = {
  id: 'amara', build: { base: 'tall', ...shapedBuild(BUILDS.tall, ['slim']) },
  colors: { skin: 'skin-deep', hair: 'hair-black', top: 'mustard', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hair.braids' }, { kind: 'dress' }],
};
export const KENJI: CharacterSpec = {
  id: 'kenji', build: { base: 'average', ...shapedBuild(BUILDS.average, ['slim']) },
  colors: { skin: 'skin-fair', hair: 'hair-black', top: 'navy', bottom: 'brown2', shoes: 'dark' },
  parts: [{ kind: 'hair.fade' }, { kind: 'blazer' }, { kind: 'tie', params: { color: 'red' } }],
};
export const PRIYA: CharacterSpec = {
  id: 'priya', build: 'short',
  colors: { skin: 'skin-brown', hair: 'hair-black', top: 'teal', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hair.wavy' }, { kind: 'cardigan' }, { kind: 'skirt' }],
};
export const DIEGO: CharacterSpec = {
  id: 'diego', build: { base: 'average', ...shapedBuild(BUILDS.average, ['broad']) },
  colors: { skin: 'skin-tan', hair: 'hair-dark-brown', top: 'red', bottom: 'denim', shoes: 'dark' },
  parts: [{ kind: 'hair.locs' }, { kind: 'moustache' }, { kind: 'tshirt' }],
};
export const NOOR: CharacterSpec = {
  id: 'noor', build: 'average',
  colors: { skin: 'skin-olive', hair: 'hair-black', top: 'denim', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hijab', params: { color: 'red' } }],
};
export const SAM: CharacterSpec = {
  id: 'sam', build: { base: 'short', ...shapedBuild(BUILDS.short, ['plus']) },
  colors: { skin: 'skin-light', hair: 'hair-auburn', top: 'mustard', bottom: 'denim', shoes: 'dark' },
  parts: [{ kind: 'hair.curlybob' }, { kind: 'tshirt' }],
};
export const GRACE: CharacterSpec = {
  id: 'grace', build: { base: 'short', ...shapedBuild(BUILDS.short, ['elderly']) },
  colors: { skin: 'skin-deep', hair: 'hair-white', top: 'red', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hair.puff' }, { kind: 'glasses.round' }, { kind: 'cardigan' }],
};
export const ZURI: CharacterSpec = {
  id: 'zuri', build: { ...KID },
  colors: { skin: 'skin-brown', hair: 'hair-black', top: 'teal', bottom: 'navy', shoes: 'dark' },
  parts: [{ kind: 'hair.puffs' }, { kind: 'dress' }],
};
export const ARJUN: CharacterSpec = {
  id: 'arjun', build: { base: 'tall', ...shapedBuild(BUILDS.tall, ['broad']) },
  colors: { skin: 'skin-brown', hair: 'hair-black', top: 'teal', bottom: 'brown2', shoes: 'dark' },
  parts: [{ kind: 'turban', params: { color: 'navy' } }, { kind: 'beard.scruffy' }],
};

export const CAST: Readonly<Record<string, CharacterSpec>> = {
  mia: MIA, rex: REX, amara: AMARA, kenji: KENJI, priya: PRIYA, diego: DIEGO, noor: NOOR, sam: SAM, grace: GRACE, zuri: ZURI, arjun: ARJUN,
};
/** The look of each built-in cast member in words (docs and the skill reference). */
export const CAST_LOOKS: Readonly<Record<string, string>> = {
  mia: 'short, light skin, brown bun, round glasses, teal top, navy trousers',
  rex: 'tall, light skin, shaggy dark brown hair and beard, mustard hoodie, jeans',
  amara: 'tall and slim, deep skin, long black box braids, mustard dress',
  kenji: 'average and slim, fair skin, black fade, navy blazer, red tie',
  priya: 'short, brown skin, long wavy black hair, teal cardigan, navy skirt',
  diego: 'average and broad, tan skin, dark brown locs, moustache, red t-shirt, jeans',
  noor: 'average, olive skin, red hijab, denim top, navy trousers',
  sam: 'short and plus-size, light skin, auburn curly bob, mustard t-shirt, jeans',
  grace: 'short, elderly (stooped), deep skin, white coily puff, round glasses, red cardigan',
  zuri: 'kid, brown skin, coily puffs, teal dress',
  arjun: 'tall and broad, brown skin, navy turban, full black beard, teal top',
};
export const LINEUP = ['amara', 'kenji', 'priya', 'diego', 'noor', 'sam', 'grace', 'zuri', 'arjun'] as const;
