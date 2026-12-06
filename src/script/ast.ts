/**
 * Panelscript scene AST. Every node carries a `loc`: 1-based line and column, `endCol` exclusive.
 * Columns count characters of the original line (a tab is one column), so they match what an
 * editor highlights; only indentation width treats a tab as two spaces.
 */

export interface Loc {
  line: number;
  col: number;
  endLine: number;
  endCol: number;
}

/** An identifier, title, setting or quoted text, with where it was written. */
export interface Token {
  value: string;
  loc: Loc;
}

/** One comma item of a definition line, split into whitespace words: `weight 1.4` -> ['weight', '1.4']. */
export interface Words {
  words: string[];
  loc: Loc;
}

/** An indented `key [name]: item, item` line inside a definition block. */
export interface Field {
  key: string;
  /** `part antenna: ...` -> name 'antenna'. */
  name?: string;
  items: Words[];
  loc: Loc;
}

export interface StyleBlock {
  id: Token;
  extends?: Token;
  fields: Field[];
  loc: Loc;
}

export interface CharacterDef {
  id: Token;
  /** Shorthand words after the colon: `short, round glasses, palette teal`. */
  traits: Words[];
  fields: Field[];
  loc: Loc;
}

export type PoseLayer = 'base' | 'modifier' | 'gesture';

export interface PoseBlock {
  id: Token;
  /** `pose loaf for quadruped:` -> rig 'quadruped'. */
  rig?: Token;
  layer?: Token;
  fields: Field[];
  loc: Loc;
}

export interface EmotionBlock {
  id: Token;
  /** Items after the colon, read as a `mix:` shorthand. */
  inline: Words[];
  fields: Field[];
  loc: Loc;
}

export interface PropDef {
  id: Token;
  /** `prop laptop side: <svg>` gives the profile drawing (drawn facing right). Default front. */
  view?: 'front' | 'side';
  /** `height 0.8`: natural height in head heights (default 0.6). */
  height?: number;
  /** `grip 50 80`: where the hand holds it, in the drawing's viewBox units (default: centre, a little low). */
  grip?: [number, number];
  /** Raw `<svg ...>...</svg>` text exactly as written (may span lines); the Inker sanitises it. */
  svg: Token;
  loc: Loc;
}

/** `small` = 0.7, `large` = 1.4, or an explicit `size 0.5`: a multiplier on the prop's natural size. */
export type SizeWord = 'small' | 'large';

/** Where an item's vocabulary word came from. 'planned' = named in the design doc, not drawn yet. */
export type Source = 'builtin' | 'script' | 'planned' | 'pack';

export type Item =
  | { kind: 'pose'; name: string; source: Source; weight?: number; target?: Token; loc: Loc }
  | { kind: 'view'; name: string; loc: Loc }
  | { kind: 'emotion'; name: string; source: Source; weight?: number; loc: Loc }
  | { kind: 'look'; toward?: 'left' | 'right' | 'front' | 'up' | 'down'; target?: Token; loc: Loc }
  /** `turn 30`, `head turn -40`, `wide 1`, `steam 0.6`, `forelimb.primary.upper 120`. */
  | { kind: 'raw'; channel: string; value: number; loc: Loc }
  /** `holding coffee-mug`, `holding large trophy`, `holding phone size 0.8`. */
  | { kind: 'hold'; prop: Token; sizeWord?: SizeWord; size?: number; loc: Loc }
  /** Unclassified (a diagnostic says why); kept so formatting never loses text. */
  | { kind: 'unknown'; text: string; loc: Loc };

export type BalloonKind = 'speech' | 'thought' | 'whisper' | 'shout';

export interface CharacterBeat {
  kind: 'character';
  who: Token;
  items: Item[];
  /** Set only when there is dialogue. Written as `mia thinks: "..."`; speech is the default. */
  balloon?: BalloonKind;
  text?: Token;
  loc: Loc;
}

export interface CaptionBeat {
  kind: 'caption';
  text: Token;
  loc: Loc;
}

/** `sfx: "CRASH"`, or `sfx: "SQUEAK" near rubber-duck` to letter it by its source (a character or prop). */
export interface SfxBeat {
  kind: 'sfx';
  text: Token;
  near?: Token;
  loc: Loc;
}

/**
 * `prop laptop on desk`, `prop rubber-duck on desk, near mia, facing left, small`,
 * `prop plant, near kenji` (floor), `prop rubber-duck off` (take it away).
 * A placed prop stays in later panels of the same place until it is taken away or picked up.
 */
export interface PropBeat {
  kind: 'prop';
  prop: Token;
  /** Surface word: desk, table, counter, bar, shelf, nightstand, bed, bench, floor. Default floor. */
  on?: Token;
  near?: Token;
  facing?: 'left' | 'right';
  sizeWord?: SizeWord;
  size?: number;
  off?: boolean;
  loc: Loc;
}

export type Beat = CharacterBeat | CaptionBeat | SfxBeat | PropBeat;

export type ShotSize = 'wide' | 'medium' | 'close-up' | 'extreme close-up';
export type ShotAngle = 'low angle' | 'high angle';

/** A `page` / `page: <heading>` line before a panel: the panel starts a new page (format book). */
export interface PageBreak {
  /** The page's heading, if the line had one. */
  title?: Token;
  loc: Loc;
}

export interface Panel {
  /** Set when a `page` line comes before this panel. Only the book format lays pages out. */
  page?: PageBreak;
  shot: { size: ShotSize; angle?: ShotAngle; loc: Loc };
  style?: Token;
  setting?: Token;
  /** `panel close-up: mia (horrified)`: the inline subject. */
  subject?: CharacterBeat;
  beats: Beat[];
  loc: Loc;
}

export interface Script {
  title?: Token;
  style?: Token;
  /** `format: vertical`: the output layout (strip, vertical, square, mobile, carousel, story, book). */
  format?: Token;
  use: Token[];
  styles: StyleBlock[];
  poses: PoseBlock[];
  emotions: EmotionBlock[];
  characters: CharacterDef[];
  props: PropDef[];
  panels: Panel[];
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  line: number;
  col: number;
  endCol: number;
  code: string;
  message: string;
  fix?: string;
}
