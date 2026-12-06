// Build time only: parse the vendored TrueType fonts and generate src/letterer/font-data.ts.
// Zero dependencies: a small TrueType reader (cmap format 4, hmtx, loca/glyf with quadratic
// contours and composite glyphs, legacy `kern`, and GPOS pair kerning).
// Usage: node scripts/build-font.ts
import { readFileSync, writeFileSync } from 'node:fs';

interface FaceSpec {
  key: string;
  file: string;
  /** Characters to include. */
  chars: string[];
}

const ASCII = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i));
const LATIN1 = Array.from({ length: 0x100 - 0xa1 }, (_, i) => String.fromCharCode(0xa1 + i)).filter((c) => c !== '­');
const EXTRA = ['…', '—', '–', '’', '‘', '“', '”', '•'];
const FULL = [...ASCII, ...LATIN1, ...EXTRA];
// Emphasis face: letters, digits and the punctuation that ends or sits inside an emphasised word.
const EMPH = [...ASCII, ...LATIN1.filter((c) => /\p{L}/u.test(c) || '¡¿'.includes(c)), ...EXTRA];

const UNITS = 500;

const FACES: FaceSpec[] = [
  { key: 'bold', file: 'src/letterer/fonts/ComicNeue-Bold.ttf', chars: FULL },
  { key: 'emph', file: 'src/letterer/fonts/ComicNeue-BoldItalic.ttf', chars: EMPH },
];

class Reader {
  dv: DataView;
  constructor(buf: Uint8Array) {
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  u8(o: number): number { return this.dv.getUint8(o); }
  u16(o: number): number { return this.dv.getUint16(o); }
  i16(o: number): number { return this.dv.getInt16(o); }
  u32(o: number): number { return this.dv.getUint32(o); }
  tag(o: number): string { return String.fromCharCode(this.u8(o), this.u8(o + 1), this.u8(o + 2), this.u8(o + 3)); }
}

interface Pt2 { x: number; y: number; on: boolean }
type Contour = Pt2[];

interface Font {
  upm: number;
  ascender: number;
  descender: number;
  capHeight: number;
  version: string;
  family: string;
  glyphOf(cp: number): number;
  advance(g: number): number;
  contours(g: number): Contour[];
  kern(a: number, b: number): number;
}

function parseFont(buf: Uint8Array): Font {
  const r = new Reader(buf);
  const sfnt = r.u32(0);
  if (sfnt !== 0x00010000 && sfnt !== 0x74727565) throw new Error('not a TrueType font (CFF outlines unsupported)');
  const tables: Record<string, { off: number; len: number }> = {};
  const n = r.u16(4);
  for (let i = 0; i < n; i++) {
    const o = 12 + 16 * i;
    tables[r.tag(o)] = { off: r.u32(o + 8), len: r.u32(o + 12) };
  }
  const T = (t: string): number => {
    const e = tables[t];
    if (!e) throw new Error(`missing table ${t}`);
    return e.off;
  };
  const head = T('head');
  const upm = r.u16(head + 18);
  const locFmt = r.i16(head + 50);
  const numGlyphs = r.u16(T('maxp') + 4);
  const hhea = T('hhea');
  const ascender = r.i16(hhea + 4);
  const descender = r.i16(hhea + 6);
  const nHM = r.u16(hhea + 34);
  const hmtx = T('hmtx');
  const advance = (g: number): number => r.u16(hmtx + 4 * Math.min(g, nHM - 1));
  const os2 = tables['OS/2'];
  const capHeight = os2 && r.u16(os2.off) >= 2 ? r.i16(os2.off + 88) : Math.round(upm * 0.7);

  // name table: family (1) and version (5), Windows Unicode preferred.
  const nameT = T('name');
  const names: Record<number, string> = {};
  {
    const count = r.u16(nameT + 2);
    const strOff = nameT + r.u16(nameT + 4);
    for (let i = 0; i < count; i++) {
      const o = nameT + 6 + 12 * i;
      const pid = r.u16(o), id = r.u16(o + 6), len = r.u16(o + 8), off = r.u16(o + 10);
      if (pid !== 3 || names[id] !== undefined) continue;
      let s = '';
      for (let j = 0; j < len; j += 2) s += String.fromCharCode(r.u16(strOff + off + j));
      names[id] = s;
    }
  }

  // cmap: Windows Unicode BMP (3,1) or Unicode (0,x), format 4.
  const cmap = T('cmap');
  let sub = -1;
  for (let i = 0; i < r.u16(cmap + 2); i++) {
    const o = cmap + 4 + 8 * i;
    const pid = r.u16(o), eid = r.u16(o + 2), off = cmap + r.u32(o + 4);
    if (r.u16(off) === 4 && ((pid === 3 && eid === 1) || pid === 0)) { sub = off; break; }
  }
  if (sub < 0) throw new Error('no cmap format 4 subtable');
  const segX2 = r.u16(sub + 6);
  const ends = sub + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
  const glyphOf = (cp: number): number => {
    for (let i = 0; i < segX2 / 2; i++) {
      const end = r.u16(ends + 2 * i);
      if (cp > end) continue;
      const start = r.u16(starts + 2 * i);
      if (cp < start) return 0;
      const delta = r.u16(deltas + 2 * i);
      const ro = r.u16(ranges + 2 * i);
      if (ro === 0) return (cp + delta) & 0xffff;
      const g = r.u16(ranges + 2 * i + ro + 2 * (cp - start));
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };

  const loca = T('loca');
  const glyf = T('glyf');
  const glyphRange = (g: number): [number, number] =>
    locFmt === 0 ? [r.u16(loca + 2 * g) * 2, r.u16(loca + 2 * g + 2) * 2] : [r.u32(loca + 4 * g), r.u32(loca + 4 * g + 4)];

  const contours = (g: number, depth = 0): Contour[] => {
    if (g >= numGlyphs || depth > 8) return [];
    const [a, b] = glyphRange(g);
    if (b <= a) return [];
    const o = glyf + a;
    const nc = r.i16(o);
    if (nc >= 0) {
      const endPts: number[] = [];
      for (let i = 0; i < nc; i++) endPts.push(r.u16(o + 10 + 2 * i));
      const nPts = nc ? endPts[nc - 1]! + 1 : 0;
      let p = o + 10 + 2 * nc;
      p += 2 + r.u16(p); // instructions
      const flags: number[] = [];
      while (flags.length < nPts) {
        const f = r.u8(p++);
        flags.push(f);
        if (f & 8) {
          const rep = r.u8(p++);
          for (let k = 0; k < rep; k++) flags.push(f);
        }
      }
      const xs: number[] = [];
      let v = 0;
      for (const f of flags) {
        if (f & 2) { const d = r.u8(p++); v += f & 16 ? d : -d; }
        else if (!(f & 16)) { v += r.i16(p); p += 2; }
        xs.push(v);
      }
      const ys: number[] = [];
      v = 0;
      for (const f of flags) {
        if (f & 4) { const d = r.u8(p++); v += f & 32 ? d : -d; }
        else if (!(f & 32)) { v += r.i16(p); p += 2; }
        ys.push(v);
      }
      const out: Contour[] = [];
      let s = 0;
      for (const e of endPts) {
        const c: Contour = [];
        for (let i = s; i <= e; i++) c.push({ x: xs[i]!, y: ys[i]!, on: (flags[i]! & 1) === 1 });
        out.push(c);
        s = e + 1;
      }
      return out;
    }
    // Composite glyph.
    const out: Contour[] = [];
    let p = o + 10;
    for (;;) {
      const flags = r.u16(p), gi = r.u16(p + 2);
      p += 4;
      let dx: number, dy: number;
      if (flags & 1) { dx = r.i16(p); dy = r.i16(p + 2); p += 4; }
      else { dx = (r.u8(p) << 24) >> 24; dy = (r.u8(p + 1) << 24) >> 24; p += 2; }
      if (!(flags & 2)) throw new Error(`glyph ${g}: point-matched composite not supported`);
      let m = [1, 0, 0, 1];
      const f2 = (q: number): number => r.i16(q) / 16384;
      if (flags & 8) { const s = f2(p); m = [s, 0, 0, s]; p += 2; }
      else if (flags & 0x40) { m = [f2(p), 0, 0, f2(p + 2)]; p += 4; }
      else if (flags & 0x80) { m = [f2(p), f2(p + 2), f2(p + 4), f2(p + 6)]; p += 8; }
      for (const c of contours(gi, depth + 1)) {
        out.push(c.map((q) => ({ x: m[0]! * q.x + m[2]! * q.y + dx, y: m[1]! * q.x + m[3]! * q.y + dy, on: q.on })));
      }
      if (!(flags & 0x20)) break;
    }
    return out;
  };

  // Kerning: legacy kern table (format 0) plus GPOS pair adjustment from the 'kern' feature.
  const kernMap = new Map<number, number>();
  const key = (a: number, b: number): number => a * 65536 + b;
  if (tables['kern']) {
    const k = tables['kern'].off;
    let p = k + 4;
    for (let t = 0; t < r.u16(k + 2); t++) {
      const len = r.u16(p + 2), cov = r.u16(p + 4);
      if (cov >> 8 === 0 && cov & 1) {
        const np = r.u16(p + 6);
        for (let i = 0; i < np; i++) {
          const q = p + 14 + 6 * i;
          const kk = key(r.u16(q), r.u16(q + 2));
          if (!kernMap.has(kk)) kernMap.set(kk, r.i16(q + 4));
        }
      }
      p += len;
    }
  }
  const gposPairs = tables['GPOS'] ? readGposKern(r, tables['GPOS'].off) : null;
  const kern = (a: number, b: number): number => kernMap.get(key(a, b)) ?? gposPairs?.(a, b) ?? 0;

  return {
    upm, ascender, descender, capHeight, glyphOf, advance, contours, kern,
    version: names[5] ?? '?', family: names[4] ?? names[1] ?? '?',
  };
}

function coverage(r: Reader, o: number): Map<number, number> {
  const m = new Map<number, number>();
  const fmt = r.u16(o);
  if (fmt === 1) {
    for (let i = 0; i < r.u16(o + 2); i++) m.set(r.u16(o + 4 + 2 * i), i);
  } else if (fmt === 2) {
    for (let i = 0; i < r.u16(o + 2); i++) {
      const q = o + 4 + 6 * i;
      const s = r.u16(q), e = r.u16(q + 2), idx = r.u16(q + 4);
      for (let g = s; g <= e; g++) m.set(g, idx + g - s);
    }
  }
  return m;
}

function classDef(r: Reader, o: number): (g: number) => number {
  const m = new Map<number, number>();
  const fmt = r.u16(o);
  if (fmt === 1) {
    const s = r.u16(o + 2);
    for (let i = 0; i < r.u16(o + 4); i++) m.set(s + i, r.u16(o + 6 + 2 * i));
  } else if (fmt === 2) {
    for (let i = 0; i < r.u16(o + 2); i++) {
      const q = o + 4 + 6 * i;
      for (let g = r.u16(q); g <= r.u16(q + 2); g++) m.set(g, r.u16(q + 4));
    }
  }
  return (g) => m.get(g) ?? 0;
}

const popcount = (v: number): number => { let c = 0; for (; v; v &= v - 1) c++; return c; };
/** XAdvance from a ValueRecord (other fields are skipped; device tables ignored). */
function xAdvance(r: Reader, o: number, fmt: number): number {
  if (!(fmt & 4)) return 0;
  return r.i16(o + 2 * popcount(fmt & 3));
}

/** First-match GPOS pair kerning from every lookup referenced by a 'kern' feature. */
function readGposKern(r: Reader, gpos: number): (a: number, b: number) => number | undefined {
  const featList = gpos + r.u16(gpos + 6);
  const lookupList = gpos + r.u16(gpos + 8);
  const lookups = new Set<number>();
  for (let i = 0; i < r.u16(featList); i++) {
    const q = featList + 2 + 6 * i;
    if (r.tag(q) !== 'kern') continue;
    const f = featList + r.u16(q + 4);
    for (let j = 0; j < r.u16(f + 2); j++) lookups.add(r.u16(f + 4 + 2 * j));
  }
  type Sub = (a: number, b: number) => number | undefined;
  const subs: Sub[] = [];
  for (const li of [...lookups].sort((x, y) => x - y)) {
    const L = lookupList + r.u16(lookupList + 2 + 2 * li);
    let type = r.u16(L);
    for (let s = 0; s < r.u16(L + 4); s++) {
      let st = L + r.u16(L + 6 + 2 * s);
      if (type === 9) { type = r.u16(st + 2); st = st + r.u32(st + 4); }
      if (type !== 2) continue;
      const fmt = r.u16(st);
      const cov = coverage(r, st + r.u16(st + 2));
      const vf1 = r.u16(st + 4), vf2 = r.u16(st + 6);
      const s1 = 2 * popcount(vf1), s2 = 2 * popcount(vf2);
      if (fmt === 1) {
        const base = st;
        subs.push((a, b) => {
          const ci = cov.get(a);
          if (ci === undefined) return undefined;
          const ps = base + r.u16(base + 10 + 2 * ci);
          const cnt = r.u16(ps);
          for (let i = 0; i < cnt; i++) {
            const q = ps + 2 + i * (2 + s1 + s2);
            if (r.u16(q) === b) return xAdvance(r, q + 2, vf1);
          }
          return undefined;
        });
      } else if (fmt === 2) {
        const cd1 = classDef(r, st + r.u16(st + 8));
        const cd2 = classDef(r, st + r.u16(st + 10));
        const c2n = r.u16(st + 14);
        const base = st + 16;
        subs.push((a, b) => {
          if (!cov.has(a)) return undefined;
          const q = base + (cd1(a) * c2n + cd2(b)) * (s1 + s2);
          return xAdvance(r, q, vf1);
        });
      }
    }
  }
  return (a, b) => {
    for (const s of subs) {
      const v = s(a, b);
      if (v !== undefined) return v;
    }
    return undefined;
  };
}

/** Quadratic TrueType contours -> compact relative SVG path, y flipped (baseline 0, up negative). */
function contoursToPath(cs: Contour[], k: number): string {
  let d = '';
  let cx = 0, cy = 0;
  let last = '';
  const num = (v: number, first: boolean): string => (first || v < 0 ? String(v) : ' ' + String(v));
  const emit = (cmd: string, pts: [number, number][]): void => {
    // Implicit command repetition: omit the letter when it repeats.
    const repeat = cmd === last && (cmd === 'l' || cmd === 'q');
    let s = repeat ? '' : cmd;
    last = cmd;
    // Every point of a relative command is relative to the command's start point.
    let ex = cx, ey = cy;
    pts.forEach(([x, y], i) => {
      ex = Math.round(x * k); ey = Math.round(-y * k);
      s += num(ex - cx, i === 0 && !repeat) + num(ey - cy, false);
    });
    cx = ex; cy = ey;
    d += s;
  };
  let firstMove = true;
  for (const c of cs) {
    if (c.length < 2) continue;
    let startIdx = c.findIndex((p) => p.on);
    let pts: Pt2[];
    if (startIdx < 0) {
      const a = c[0]!, b = c[1]!;
      pts = [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true }, ...c.slice(1), c[0]!];
      startIdx = 0;
    } else {
      pts = [...c.slice(startIdx), ...c.slice(0, startIdx)];
    }
    const start = pts[0]!;
    emit(firstMove ? 'M' : 'm', [[start.x, start.y]]);
    firstMove = false;
    const sx = cx, sy = cy;
    const seq = pts.slice(1);
    let i = 0;
    while (i < seq.length) {
      const p = seq[i]!;
      if (p.on) {
        emit('l', [[p.x, p.y]]);
        i++;
        continue;
      }
      const nx = seq[i + 1] ?? start;
      const end = nx.on ? nx : { x: (p.x + nx.x) / 2, y: (p.y + nx.y) / 2, on: true };
      emit('q', [[p.x, p.y], [end.x, end.y]]);
      i += nx.on ? 2 : 1;
    }
    // After z the current point returns to the subpath start.
    d += 'z';
    last = 'z';
    cx = sx; cy = sy;
  }
  // Repeated command letters can be dropped (implicit repetition).
  return d;
}

const out: string[] = [];
const meta: string[] = [];
for (const face of FACES) {
  const f = parseFont(readFileSync(face.file));
  // Store outlines at UNITS per em: half of Comic Neue's 1000 is still 0.03px at 15px type.
  const K = UNITS / f.upm;
  const glyphs: Record<string, [number, string]> = {};
  const gid: Record<string, number> = {};
  const missing: string[] = [];
  for (const ch of face.chars) {
    const g = f.glyphOf(ch.codePointAt(0)!);
    if (g === 0) { missing.push(ch); continue; }
    gid[ch] = g;
    glyphs[ch] = [Math.round(f.advance(g) * K), contoursToPath(f.contours(g), K)];
  }
  if (missing.length) console.warn(`${face.key}: missing ${missing.map((c) => `U+${c.codePointAt(0)!.toString(16)}`).join(' ')}`);
  // Kerning pairs among included glyphs, nonzero only. Encoded "ab<value>" entries joined by '|'.
  const kerns: string[] = [];
  const chars = Object.keys(glyphs);
  for (const a of chars) {
    for (const b of chars) {
      const v = Math.round(f.kern(gid[a]!, gid[b]!) * K);
      if (v !== 0 && !/\s|\u00a0/.test(a + b)) kerns.push(`${a}${b}${v}`);
    }
  }
  const glyphStr = '{\n' + chars.map((c) => `      ${JSON.stringify(c)}: [${glyphs[c]![0]}, ${JSON.stringify(glyphs[c]![1])}],`).join('\n') + '\n    }';
  meta.push(`//   ${face.key}: ${f.family}, ${f.version.replace(/\s+/g, ' ')} (${face.file})`);
  out.push(
    `  ${face.key}: {\n` +
      `    upm: ${UNITS}, ascender: ${Math.round(f.ascender * K)}, descender: ${Math.round(f.descender * K)}, capHeight: ${Math.round(f.capHeight * K)},\n` +
      `    glyphs: ${glyphStr},\n` +
      `    kern: ${JSON.stringify(kerns.join(' '))},\n` +
      `  },`,
  );
  console.log(`${face.key}: ${chars.length} glyphs, ${kerns.length} kern pairs, ${(glyphStr.length / 1024).toFixed(1)} KB paths`);
}

const src = `// GENERATED by scripts/build-font.ts - do not edit by hand.
// Font: Comic Neue (Bold and Bold Italic) by Craig Rozynski and Hrant Papazian.
// Copyright 2014 The Comic Neue Project Authors (https://github.com/crozynski/comicneue).
// Licence: SIL Open Font License 1.1, see src/letterer/fonts/OFL.txt.
// Source: https://github.com/google/fonts/tree/main/ofl/comicneue (ComicNeue-Bold.ttf, ComicNeue-BoldItalic.ttf)
${meta.join('\n')}
// Format: glyphs maps a character to [advance, path data] in font units, y down, baseline at 0.
// kern is space-separated "ab<units>" entries: the first two characters are the pair (a space
// character is never kerned), the rest is the adjustment in font units.

export interface FaceData {
  upm: number;
  ascender: number;
  descender: number;
  capHeight: number;
  glyphs: Record<string, readonly [number, string]>;
  kern: string;
}

export const FONT_DATA: { bold: FaceData; emph: FaceData } = {
${out.join('\n')}
};
`;
writeFileSync('src/letterer/font-data.ts', src);
console.log(`wrote src/letterer/font-data.ts: ${(src.length / 1024).toFixed(1)} KB`);
