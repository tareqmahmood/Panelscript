/**
 * Style schema (docs/design/data-model.md section 1). `StyleDef` is what scripts and packs
 * author (every field optional, deep-merged onto the style it extends); `ResolvedStyle` is
 * complete and validated, and is what the Inker, Pencils and Letterer read.
 */

export type Hex = `#${string}`;

/** Every colour role the Inker resolves. Prims name these; raw SVG hex snaps to `color.snap`. */
export const PALETTE_ROLES = [
  'paper', 'ink',
  'skin', 'skin-light', 'skin-fair', 'skin-olive', 'skin-tan', 'skin-brown', 'skin-deep',
  'white', 'teal', 'mustard', 'navy', 'denim', 'brown', 'brown2', 'dark', 'red',
  'sky1', 'sky2', 'sky3', 'sun', 'hill', 'ground', 'wood', 'metal', 'leaf', 'trunk', 'lamp',
  'blush', 'mouth',
  // natural hair colours (hair, beards, moustaches); dyed ones only when a script names them
  'hair-black', 'hair-dark-brown', 'hair-brown', 'hair-auburn', 'hair-blonde', 'hair-grey', 'hair-white',
  'hair-pink', 'hair-blue', 'hair-purple',
  // light strand and fold lines on dark hair and cloth (braids, locs, turban folds), where ink would vanish
  'sheen',
] as const;
export type PaletteRole = (typeof PALETTE_ROLES)[number];
export type Palette = Record<PaletteRole, Hex>;

export const LINE_TOOLS = ['pen', 'brush'] as const;
export const COLOR_MODES = ['full', 'spot', 'mono'] as const;
export const SHADING_METHODS = ['none', 'halftone'] as const;
/** Halftone screen: Ben-Day dots, or short slanted streaks (rain hatching). */
export const SCREENS = ['dots', 'rain'] as const;
/** Caption box colour: yellow (the classic), paper, or white. */
export const CAPTION_FILLS = ['lamp', 'paper', 'white'] as const;
export const EYE_KITS = ['dot', 'oval'] as const;
export const TAIL_KINDS = ['curved', 'straight', 'wedge'] as const;
export const BALLOON_FILLS = ['paper', 'white'] as const;
export const FONT_STACK_IDS = ['comic-hand', 'comic-rounded', 'comic-clean'] as const;
export const FONT_WEIGHTS = [400, 700, 800] as const;
export const TEXT_CASES = ['upper', 'as-written'] as const;

export type LineTool = (typeof LINE_TOOLS)[number];
export type ColorMode = (typeof COLOR_MODES)[number];
export type ShadingMethod = (typeof SHADING_METHODS)[number];
export type Screen = (typeof SCREENS)[number];
export type CaptionFill = (typeof CAPTION_FILLS)[number];
export type EyeKit = (typeof EYE_KITS)[number];
export type TailKind = (typeof TAIL_KINDS)[number];
export type BalloonFill = (typeof BALLOON_FILLS)[number];
export type FontStack = (typeof FONT_STACK_IDS)[number];
export type FontWeight = (typeof FONT_WEIGHTS)[number];
export type TextCase = (typeof TEXT_CASES)[number];

/** CSS font stacks. A library change, never free text from a script (could carry url()). */
export const FONT_STACKS: Record<FontStack, string> = {
  'comic-hand': "'Comic Neue','Comic Sans MS','Chalkboard SE','Patrick Hand',cursive",
  'comic-rounded': "'Comic Neue','Comic Sans MS','Arial Rounded MT Bold',sans-serif",
  'comic-clean': "'Comic Neue','Comic Sans MS','Chalkboard SE',sans-serif",
};

export interface ResolvedStyle {
  id: string;
  description: string;
  line: {
    /** pen = even stroke; brush = filled polygons that swell on the shadow side and taper. */
    tool: LineTool;
    /** Base line weight in px at strip scale. */
    weight: number;
    /** Brush swell on the shadow side, 0..1. */
    contrast: number;
    /** Fraction of an open stroke's length that tapers at each end (brush only). */
    taper: number;
    /** Seeded wobble amplitude in px. */
    wobble: number;
    /** Main wobble frequency in cycles per 100 px (a second component runs ~3.3x faster). */
    wobbleFreq: number;
  };
  color: {
    /** full/spot: palette as given (spot palettes map most roles to paper/ink); mono: duotone ink->paper by luminance. */
    mode: ColorMode;
    palette: Palette;
    /** Roles that raw-SVG hex colours may snap to. */
    snap: PaletteRole[];
  };
  shading: {
    method: ShadingMethod;
    /** Halftone dot pitch on shaded shapes, px. Shapes wider than 150px use 1.8x this. */
    spacing: number;
    /** Dot pitch for shaded `fill` prims (skies, blush), drawn as a flat dot screen. */
    fillSpacing: number;
    /** Halftone dot colour = fill colour darkened by this fraction. */
    darken: number;
    /** Shade ramp position (0..1) where dots start appearing. */
    start: number;
    /** Number of dot-size steps across the ramp. */
    levels: number;
    /** Screen shape: dots (Ben-Day), or rain (short slanted streaks that thicken with shade). */
    screen: Screen;
  };
  print: { misregistration: [number, number] };
  figure: { limbScale: number; headScale: number };
  face: { eyes: EyeKit };
  balloon: { roundness: number; padding: number; borderScale: number; tail: TailKind; fill: BalloonFill };
  type: {
    family: FontStack;
    weight: FontWeight;
    size: number;
    minSize: number;
    case: TextCase;
    letterSpacing: number;
    lineHeight: number;
    /** Average glyph advance in em, used by the Letterer to measure text without a DOM. */
    advance: number;
  };
  /**
   * Caption boxes: fill colour, letter case, and pitch (0 = proportional; 0.5..0.8 em = every
   * glyph in a fixed-width cell, a typewriter feel within the one lettering font).
   */
  caption: { fill: CaptionFill; case: TextCase; pitch: number };
  panel: { border: number; gutter: number; corner: number };
}

type DeepPartial<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** Authoring form: everything optional. Objects merge onto the `extends` base; scalars and arrays replace. */
export type StyleDef = DeepPartial<Omit<ResolvedStyle, 'id'>> & { id?: string; extends?: string };
