import type { Pt } from '../core/geom.ts';
import { prim } from '../core/prim.ts';
import type { Prim, PrimKind } from '../core/prim.ts';
import { seedOf } from '../core/prng.ts';

/** A primitive plus its draw-order key: band first (rig layers), then depth (higher = nearer). */
export interface Item {
  prim: Prim;
  band: number;
  depth: number;
}

export const BAND = { back: 0, body: 1, head: 2, front: 3 } as const;

export type Make = (kind: PrimKind, pts: Pt[], part: string, opts?: Partial<Omit<Prim, 'kind' | 'pts'>>) => Prim;

/** Prim factory that stamps a stable id ('mia.hair.bun') and seed (seedOf('mia', 'hair.bun')). */
export function maker(charId: string): Make {
  return (kind, pts, part, opts = {}) => prim(kind, pts, { ...opts, id: `${charId}.${part}`, seed: seedOf(charId, part) });
}

export function sortItems(items: Item[]): Prim[] {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => a.it.band - b.it.band || a.it.depth - b.it.depth || a.i - b.i)
    .map(({ it }) => ({ ...it.prim, depth: it.band * 1000 + it.depth }));
}
