/**
 * Packs: plain data modules that bundle vocabulary a script can load with `use: <pack>`.
 * A pack is a JSON-compatible object (no functions), so it can live in a .ts module, a .json
 * file, or be built at runtime and passed as `renderScript(text, { packs: [myPack] })`.
 * Everything in it is validated with the same rules as a script (docs/packs.md).
 */
import type { StyleDef } from '../inker/index.ts';
import type { CatCoat, PoseDef } from '../pencils/index.ts';

/** A character: shorthand words exactly as a script writes them, plus optional block fields. */
export type PackCharacter =
  | string
  | {
      /** `cat, small, ginger tabby` or `tall, skin deep, afro, palette red`. */
      look: string;
      /** Indented block lines of a script character: `{ ears: 'pointed', tail: 'long, curl 0.6' }`. */
      fields?: Record<string, string>;
      description?: string;
    };

/** An emotion: a mix of other emotions (built-in or from the same pack), then face values on top. */
export interface PackEmotion {
  /** `{ tired: 0.7, annoyed: 0.3 }`; weights 0..1. Omitted: neutral. */
  mix?: Record<string, number>;
  /** Face values (`lid`, `mc`, `brow` ...; docs/design/data-model.md section 4), set after the mix. */
  face?: Record<string, number>;
  description?: string;
}

/** A prop: SVG drawn facing right, held or placed like a built-in. */
export interface PackProp {
  svg: string;
  /** Profile drawing (facing right), used when the holder is near profile. */
  side?: string;
  /** Natural height in head heights (a mug 0.4, a laptop 0.7, a person 2.7). Default 0.6. */
  height?: number;
  /** Where a hand holds it, in the drawing's viewBox units. */
  grip?: [number, number];
  description?: string;
}

export interface Pack {
  /** Lowercase id, as written in `use: <id>`. */
  id: string;
  description: string;
  version?: string;
  /** Styles by id; each may `extends` a built-in style or another style in this pack. */
  styles?: Record<string, StyleDef>;
  characters?: Record<string, PackCharacter>;
  /** Poses in the engine's own format (src/pencils/poses.ts `PoseDef`), for people and robots. */
  poses?: Record<string, PoseDef>;
  emotions?: Record<string, PackEmotion>;
  props?: Record<string, PackProp>;
  /** Setting words: a phrase -> built-in setting words, `'war room': 'meeting room, whiteboard, clock'`. */
  settings?: Record<string, string>;
  /** Coat words for cats and dogs: `siamese: { fur: 'hair-blonde', pattern: 'points', marks: 'hair-dark-brown', eyes: 'hair-blue' }`. */
  coats?: Record<string, CatCoat>;
}

/** Things a pack can provide, as named in diagnostics. */
export type PackKind = 'style' | 'character' | 'pose' | 'emotion' | 'prop' | 'setting' | 'coat';

export interface PackIssue {
  pack: string;
  /** Dotted path inside the pack, e.g. `poses.presenting.limbs.forelimb.primary.hand`. */
  field: string;
  message: string;
  fix?: string;
}
