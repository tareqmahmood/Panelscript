/**
 * Vocabulary that packs add to Pencils for the duration of one render: poses, emotion vectors
 * and cat coat words. The renderer installs it with `withOverlay` around a synchronous render and
 * restores the previous one afterwards, so a render stays a pure function of its inputs (script,
 * options, packs) and nothing leaks between renders. Lookups (`poseDef`, `emotionVec`, `coatOf`)
 * check the overlay, then the built-ins.
 */
import type { FaceParams } from './emotions.ts';
import type { PoseDef } from './poses.ts';

/** A cat coat word from a pack: base colour, pattern and the colour roles that go with it. */
export interface CatCoat {
  /** Palette role of the base coat. */
  fur: string;
  pattern: 'plain' | 'tabby' | 'calico' | 'tuxedo' | 'points' | 'spotted';
  /** Stripe, point or spot colour role (default: a darker shade of the coat). */
  marks?: string;
  /** Calico patch colours (two roles). */
  patches?: [string, string];
  /** Eye (iris) colour role. */
  eyes?: string;
}

export interface Overlay {
  poses: Readonly<Record<string, PoseDef>>;
  emotions: Readonly<Record<string, FaceParams>>;
  coats: Readonly<Record<string, CatCoat>>;
  /** Setting phrases -> built-in setting words (`'war room': 'meeting room, whiteboard'`). */
  settings: Readonly<Record<string, string>>;
}

let current: Overlay | undefined;

/** Run `fn` with `o` installed (nested calls restore the outer overlay). */
export function withOverlay<T>(o: Overlay | undefined, fn: () => T): T {
  const prev = current;
  current = o;
  try {
    return fn();
  } finally {
    current = prev;
  }
}

export const activeOverlay = (): Overlay | undefined => current;
