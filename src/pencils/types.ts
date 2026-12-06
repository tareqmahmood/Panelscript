import type { Pt } from '../core/geom.ts';
import type { CatLook } from './cat.ts';
import type { RobotLook } from './robot.ts';

/**
 * Body-frame 3D vector in px. x = lateral (+x is the character's LEFT, i.e. screen right in front
 * view), y = DOWN (SVG convention, unlike the doc's y-up, so no sign flips on projection),
 * z = forward (toward the viewer at yaw 0).
 */
export type Vec3 = readonly [number, number, number];

export type ViewName =
  | 'front'
  | 'facing right'
  | 'facing left'
  | 'profile right'
  | 'profile left'
  | 'back right'
  | 'back left'
  | 'back';

export type EyeKit = 'dot' | 'oval';

/** Character colour roles (what a part is), mapped by the spec to palette role names. */
export type ColorRole = 'skin' | 'hair' | 'top' | 'bottom' | 'shoes' | 'accent';

/** Palette role names the style resolves. */
export type PaletteRole =
  | 'teal'
  | 'mustard'
  | 'navy'
  | 'denim'
  | 'brown'
  | 'brown2'
  | 'dark'
  | 'skin'
  | 'skin-light'
  | 'skin-fair'
  | 'skin-olive'
  | 'skin-tan'
  | 'skin-brown'
  | 'skin-deep'
  | 'white'
  | 'mouth'
  | 'blush';

export type BuildPreset = 'short' | 'average' | 'tall';

/** Human proportions in px at strip scale (the prototype's numbers). */
export interface Proportions {
  headR: number;
  headAspect: number; // ry / rx
  torso: number;
  shoulder: number; // half span
  hip: number; // half span
  upper: number;
  fore: number;
  thigh: number;
  shin: number;
  limbW: number;
  legW: number;
  neck: number;
  neckW: number;
  footH: number; // ankle height above ground
  /** 0..1: a rounder middle (plus-size builds); widens the waist and the front in profile. */
  belly?: number;
  /** Degrees of forward stoop in the upper back (elderly); the head stays level. */
  stoop?: number;
}

export interface PartSpec {
  /** Builtin part kind: 'hair.bun', 'hair.shaggy', 'beard.scruffy', 'glasses.round', 'hood'. */
  kind: string;
  id?: string;
  color?: ColorRole;
  params?: Record<string, number | string>;
}

export interface CharacterSpec {
  id: string;
  /** Which rig draws the character (default human). Robots take human poses; cats have their own. */
  rig?: 'human' | 'robot' | 'cat';
  /** Coat, build and features of a cat (rig 'cat'). */
  cat?: CatLook;
  /** Head, face kit, antenna and wheels of a robot (rig 'robot'). */
  robot?: RobotLook;
  build?: BuildPreset | (Partial<Proportions> & { base?: BuildPreset });
  head?: { size?: number; aspect?: number };
  face?: { ears?: 'round' | 'none' };
  colors: Partial<Record<ColorRole, PaletteRole | string>>;
  parts?: PartSpec[];
  handed?: 'L' | 'R';
}

// ---------------------------------------------------------------- rig as data (doc section 2)

export interface Joint {
  id: string;
  parent: string | null;
  /** Offset from parent at rest, px, body frame. Its length is the bone length. */
  rest: Vec3;
  /** Semantic tags; a limb joint is tagged with the bone that ENDS at it (e.g. elbow = forelimb.upper). */
  tags: string[];
  side?: 'L' | 'R';
}

export interface Bone {
  id: string;
  from: string;
  to: string;
  draw: 'tube' | 'torso' | 'none';
  width: number;
  role: ColorRole;
  layer: string;
}

export interface Rig {
  id: string;
  class: 'biped' | 'quadruped' | 'floater' | 'custom';
  units: 'px';
  root: string;
  joints: Joint[];
  bones: Bone[];
  anchors: Record<string, { joint: string; at: Vec3 }>;
  ground: 'feet' | 'hover' | 'base';
  /** Coarse draw bands, back to front. */
  layers: string[];
}

export interface BuildOptions {
  poses?: string[];
  view?: ViewName;
  yaw?: number;
  headYaw?: number;
  lookAt?: Pt;
  target?: Pt;
  emotions?: [string, number][];
  /** Face values set on top of the emotion blend, e.g. { wide: 1, blush: 0.8 } (clamped to range). */
  face?: Partial<Record<string, number>>;
  seatY?: number;
  eyes?: EyeKit;
  limbScale?: number;
  /** Number of props in hand: free arms take the holding pose (forearm forward, chest height). */
  hold?: number;
}

export interface CharacterAnchors {
  mouth: Pt;
  mouthVisible: boolean;
  headTop: Pt;
  head: { cx: number; cy: number; r: number };
  faceBox: { x: number; y: number; w: number; h: number } | null;
  /** Hand prim ids in the order held props should go (arms in the holding pose first). */
  holdOrder?: string[];
}
