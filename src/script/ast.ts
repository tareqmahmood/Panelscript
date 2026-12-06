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
  /** Raw `<svg ...>...</svg>` text exactly as written (may span lines); the Inker sanitises it. */
  svg: Token;
  loc: Loc;
}

/** Where an item's vocabulary word came from. 'planned' = named in the design doc, not drawn yet. */
export type Source = 'builtin' | 'script' | 'planned' | 'pack';

export type Item =
  | { kind: 'pose'; name: string; source: Source; weight?: number; target?: Token; loc: Loc }
  | { kind: 'view'; name: string; loc: Loc }
  | { kind: 'emotion'; name: string; source: Source; weight?: number; loc: Loc }
  | { kind: 'look'; toward?: 'left' | 'right' | 'front' | 'up' | 'down'; target?: Token; loc: Loc }
  /** `turn 30`, `head turn -40`, `wide 1`, `steam 0.6`, `forelimb.primary.upper 120`. */
  | { kind: 'raw'; channel: string; value: number; loc: Loc }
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

export interface SfxBeat {
  kind: 'sfx';
  text: Token;
  loc: Loc;
}

export type Beat = CharacterBeat | CaptionBeat | SfxBeat;

export type ShotSize = 'wide' | 'medium' | 'close-up' | 'extreme close-up';
export type ShotAngle = 'low angle' | 'high angle';

export interface Panel {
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
