import type { Head, Patch } from './head.ts';
import { projectPatch } from './head.ts';
import type { Item, Make } from './items.ts';
import type { PartSpec, Proportions, Vec3 } from './types.ts';
import type { FaceParams } from './emotions.ts';
import type { Prim } from '../core/prim.ts';

/**
 * Head pieces are ordered inside the head band: `behind` pieces (sorted by depth) draw before the
 * skull, the rest by rank after it. Ranks: beard 10, mustache 12, face 19-25, near ear 30,
 * hair 40-45, glasses 50.
 */
export interface HeadPiece {
  prim: Prim;
  rank: number;
  behind?: boolean;
  depth?: number;
  /** Hair hanging below the head, seen from the front: drawn behind the body (rig layer back-parts). */
  back?: boolean;
}
export interface HeadCtx {
  h: Head;
  mk: Make;
  color: (role: 'hair' | 'skin' | 'top' | 'bottom' | 'accent') => string;
  part: PartSpec;
  /** The face values being drawn (moustaches lift off an open mouth). */
  face: FaceParams;
}
export interface BodyCtx {
  yaw: number;
  mk: Make;
  color: (role: 'top' | 'bottom' | 'hair' | 'skin' | 'accent') => string;
  part: PartSpec;
  P: Proportions;
  pelvis: Vec3;
  legs: Record<'L' | 'R', { hip: Vec3; knee: Vec3; ankle: Vec3 }>;
  support: 'stand' | 'sit';
  /** Head centre in the body frame (hair that hangs below the head). */
  head: Vec3;
  /** Body-frame points of the neck base and spine (unit vector pelvis -> neck). */
  neck: Vec3;
  up: Vec3;
  shoulder: number;
  depth: number;
  neckW: number;
  torso: number;
}
export interface PartDef {
  head?: (c: HeadCtx) => HeadPiece[];
  body?: (c: BodyCtx) => Item[];
  /** Torso hem extension (hoodies are longer). */
  torsoExt?: number;
  /** Short sleeves: forearms and elbows show skin. */
  sleeves?: 'short';
  /** Skirts and dresses: legs below the hem show skin. */
  bareLegs?: boolean;
  /** Head coverings hide hair caps and ears ('hijab'). */
  hides?: { hair?: boolean; ears?: boolean };
}

export const patchPieces = (c: HeadCtx, patch: Patch, id: string, rank: number, role: string, shade = true): HeadPiece[] => {
  const out: HeadPiece[] = [];
  const back = projectPatch(c.h, patch, 'back');
  back.forEach((pts, i) =>
    out.push({ prim: c.mk('shape', pts, `${id}.back${i ? i : ''}`, { role, shade }), rank: 0, behind: true, depth: -c.h.r * 0.6 }),
  );
  const front = projectPatch(c.h, patch, 'front');
  front.forEach((pts, i) => out.push({ prim: c.mk('shape', pts, `${id}${i ? '.' + i : ''}`, { role, shade }), rank }));
  return out;
};

