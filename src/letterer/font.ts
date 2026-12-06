import { FONT_DATA } from './font-data.ts';
import type { FaceData } from './font-data.ts';

/** 'bold' is the lettering face; 'emph' (bold italic) is for *emphasised* words. */
export type FaceKey = 'bold' | 'emph';

export interface Face {
  key: FaceKey;
  data: FaceData;
  kern: Map<string, number>;
}

const faces = new Map<FaceKey, Face>();

export function face(key: FaceKey): Face {
  let f = faces.get(key);
  if (!f) {
    const data = FONT_DATA[key];
    const kern = new Map<string, number>();
    for (const e of data.kern.split(' ')) {
      if (e.length < 3) continue;
      kern.set(e.slice(0, 2), Number(e.slice(2)));
    }
    f = { key, data, kern };
    faces.set(key, f);
  }
  return f;
}

export const UPM = FONT_DATA.bold.upm;

export interface GlyphRef {
  face: FaceKey;
  ch: string;
  adv: number;
  d: string;
}

/**
 * Resolve a character to a glyph: the requested face, then the bold face, then the unaccented
 * base letter, then '?'. Never throws, so any user text renders.
 */
export function glyph(key: FaceKey, ch: string): GlyphRef {
  const tries: [FaceKey, string][] = [[key, ch]];
  if (key !== 'bold') tries.push(['bold', ch]);
  const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (base && base !== ch) tries.push([key, base[0]!], ['bold', base[0]!]);
  if (/\s/.test(ch)) tries.push(['bold', ' ']);
  tries.push(['bold', '?']);
  for (const [k, c] of tries) {
    const g = FONT_DATA[k].glyphs[c];
    if (g) return { face: k, ch: c, adv: g[0], d: g[1] };
  }
  return { face: 'bold', ch: '?', adv: 250, d: '' };
}

export const glyphId = (g: GlyphRef): string => `ps-g${g.face === 'bold' ? 'b' : 'e'}${g.ch.codePointAt(0)!.toString(16)}`;

/** Kerning between two glyphs of the same face, in font units. */
export function kernOf(a: GlyphRef, b: GlyphRef): number {
  if (a.face !== b.face) return 0;
  return face(a.face).kern.get(a.ch + b.ch) ?? 0;
}

export const glyphDef = (g: GlyphRef): string => `<path id="${glyphId(g)}" d="${g.d}"/>`;
