import type { Pt } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import type { ResolvedStyle } from '../inker/index.ts';

export interface Box { x: number; y: number; w: number; h: number }

/** Where a speaker is in panel coordinates (after layout and camera). */
export interface Speaker {
  id: string;
  mouth: Pt;
  mouthVisible: boolean;
  headTop: Pt;
  faceBox: Box | null;
}

export type BalloonKind = 'speech' | 'thought' | 'whisper' | 'shout' | 'caption' | 'sfx';

export interface BalloonRequest {
  kind: BalloonKind;
  /** Speaker id; absent for caption and sfx. */
  who?: string;
  text: string;
  /** Reading order within the panel (0 first). */
  order: number;
  /** SFX only: the sound's source (a character or prop box, panel coordinates); lettered next to it. */
  near?: Box;
  /** Optional source location, echoed in warnings. */
  loc?: { line: number; col: number };
}

export interface LetterInput {
  requests: readonly BalloonRequest[];
  speakers: Readonly<Record<string, Speaker>>;
  panel: { w: number; h: number };
  /** Regions balloons must not cover besides faces (e.g. key props). */
  avoid?: readonly Box[];
  /** Beam width of the placement search (default 8, or 12 when crowded); a tall format searches wider. */
  beam?: number;
  style: ResolvedStyle;
  seed: number;
}

export interface LetterOutput {
  /** Balloon and tail shapes, for the Inker (drawn above characters). */
  prims: Prim[];
  /** Lettering as SVG (text converted to paths), drawn after inked balloons. */
  svg: string;
  /** Glyph definitions to place once in the strip's <defs> (deduplicated by id). */
  defs: string[];
  warnings: string[];
}
