import type { ResolvedStyle } from '../inker/index.ts';
import type { FaceKey, GlyphRef } from './font.ts';
import { glyph, kernOf, UPM, face } from './font.ts';

/** A word as glyphs; x is in font units from the word start (letter spacing added at layout). */
export interface Word {
  glyphs: { g: GlyphRef; x: number }[];
  /** Width in font units, without letter spacing. */
  units: number;
  /** Forced line break before this word. */
  br: boolean;
}

/**
 * Typographic clean-up the way a letterer would: curly quotes and apostrophes, real ellipses
 * and dashes. Then split into words; `*text*` marks emphasis (bold italic), `\*` is a literal.
 */
export function parseText(text: string, upper: boolean): { chars: string; emph: boolean }[][] {
  let s = text.replace(/\r\n?/g, '\n').replace(/\.\.\./g, '…').replace(/--/g, '—');
  // Quotes: an apostrophe inside or at the end of a word closes; at a word start it opens.
  s = s.replace(/(^|[\s(\[{—-])'/g, '$1‘').replace(/'/g, '’');
  s = s.replace(/(^|[\s(\[{—-])"/g, '$1“').replace(/"/g, '”');
  if (upper) s = s.toUpperCase();
  const words: { chars: string; emph: boolean }[][] = [];
  let cur: { chars: string; emph: boolean }[] = [];
  let emph = false;
  const push = (ch: string): void => {
    const last = cur[cur.length - 1];
    if (last && last.emph === emph) last.chars += ch;
    else cur.push({ chars: ch, emph });
  };
  const flush = (): void => {
    if (cur.length) words.push(cur);
    cur = [];
  };
  // Emphasis markers only toggle when they have a partner; a lone '*' prints.
  const stars = [...s].filter((c, i, a) => c === '*' && a[i - 1] !== '\\').length;
  let starsLeft = stars - (stars % 2);
  const arr = [...s];
  for (let i = 0; i < arr.length; i++) {
    const ch = arr[i]!;
    if (ch === '\\' && arr[i + 1] === '*') {
      push('*');
      i++;
      continue;
    }
    if (ch === '*' && starsLeft > 0) {
      emph = !emph;
      starsLeft--;
      continue;
    }
    if (ch === '\n') {
      flush();
      words.push([]); // forced break marker
      continue;
    }
    if (/\s/.test(ch)) {
      flush();
      continue;
    }
    push(ch);
  }
  flush();
  return words;
}

/**
 * The pronoun I (I, I'M, I'LL, I'D, I'VE, with any surrounding punctuation). Letterers keep the
 * crossbar for it alone; every other capital I is a plain stroke, so "IT" and "BILL" read clean.
 */
const PRONOUN_I = /^[“‘"'(\[¿¡…—-]*I(?:[’'](?:M|LL|D|VE))?[.,!?…;:”’"')\]—-]*$/;

/**
 * Words as positioned glyphs. `pitch` > 0 sets every glyph in a fixed cell of that many em,
 * centred, with no kerning: a typewriter feel from the one lettering font.
 */
export function shapeWords(text: string, upper: boolean, pitch = 0): Word[] {
  const cell = pitch > 0 ? pitch * UPM : 0;
  const out: Word[] = [];
  let br = false;
  for (const w of parseText(text, upper)) {
    if (!w.length) {
      br = out.length > 0;
      continue;
    }
    const glyphs: { g: GlyphRef; x: number }[] = [];
    let x = 0;
    let prev: GlyphRef | null = null;
    // Comic Neue's capital I always has crossbars; its l is a plain stem at cap height, so in
    // upper-case lettering a non-pronoun I is set with the l glyph.
    const plainI = upper && !PRONOUN_I.test(w.map((r) => r.chars).join(''));
    for (const run of w) {
      const key: FaceKey = run.emph ? 'emph' : 'bold';
      for (const ch of run.chars) {
        const g = glyph(key, plainI && ch === 'I' ? 'l' : ch);
        if (cell) {
          glyphs.push({ g, x: x + (cell - g.adv) / 2 });
          x += cell;
          continue;
        }
        if (prev) x += kernOf(prev, g);
        glyphs.push({ g, x });
        x += g.adv;
        prev = g;
      }
    }
    out.push({ glyphs, units: x, br });
    br = false;
  }
  return out;
}

export interface Metrics {
  size: number;
  /** px per font unit. */
  k: number;
  /** Letter spacing, px. */
  ls: number;
  space: number;
  lineH: number;
  /** Ink extent above and below a baseline, px. */
  top: number;
  bottom: number;
}

export function metrics(style: ResolvedStyle, size: number, o: { upper?: boolean; pitch?: number } = {}): Metrics {
  const k = size / UPM;
  const upper = o.upper ?? style.type.case === 'upper';
  const fd = face('bold').data;
  // fixed pitch: the cell carries the spacing, and a space is one cell wide
  const ls = o.pitch ? 0 : style.type.letterSpacing * (size / style.type.size);
  return {
    size, k, ls,
    space: o.pitch ? o.pitch * UPM * k : glyph('bold', ' ').adv * k * 0.92 + ls,
    lineH: style.type.lineHeight * size,
    top: upper ? fd.capHeight * k : 0.74 * size,
    bottom: upper ? 0.03 * size : 0.2 * size,
  };
}

export const wordWidth = (w: Word, m: Metrics): number => w.units * m.k + m.ls * Math.max(0, w.glyphs.length - 1);

export interface TextLine { words: Word[]; w: number }
export interface TextLayout {
  lines: TextLine[];
  m: Metrics;
  /** Widest line, px. */
  w: number;
  /** From the first line's ink top to the last line's ink bottom, px. */
  h: number;
}

function lineWidth(ws: readonly Word[], m: Metrics): number {
  let w = 0;
  ws.forEach((x, i) => (w += wordWidth(x, m) + (i ? m.space : 0)));
  return w;
}

export function makeLayout(lines: Word[][], m: Metrics): TextLayout {
  const ls = lines.map((words) => ({ words, w: lineWidth(words, m) }));
  return {
    lines: ls,
    m,
    w: Math.max(0, ...ls.map((l) => l.w)),
    h: (ls.length - 1) * m.lineH + m.top + m.bottom,
  };
}

/** Baseline of line i relative to the block's vertical centre. */
export const baselineOf = (lay: TextLayout, i: number): number => -lay.h / 2 + lay.m.top + i * lay.m.lineH;

/**
 * Candidate line breaks. Lines are filled greedily against a width profile: 'lozenge' makes the
 * middle lines longest (what fits an oval balloon), 'rect' is even (captions). Many target widths
 * give many shapes; the caller scores them against the actual balloon outline.
 */
export function wrapCandidates(words: readonly Word[], m: Metrics, maxW: number, profiles: readonly ('lozenge' | 'rect')[]): TextLayout[] {
  if (!words.length) return [makeLayout([[]], m)];
  const widths = words.map((w) => wordWidth(w, m));
  const total = lineWidth(words, m);
  const longest = Math.max(...widths);
  const seen = new Set<string>();
  const out: TextLayout[] = [];
  const tryBreaks = (limits: (i: number) => number, nExpect: number): void => {
    const lines: Word[][] = [];
    let cur: Word[] = [];
    let cw = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      const ww = widths[i]!;
      const next = cur.length ? cw + m.space + ww : ww;
      if (cur.length && (w.br || next > limits(lines.length))) {
        lines.push(cur);
        cur = [w];
        cw = ww;
      } else {
        cur.push(w);
        cw = next;
      }
    }
    if (cur.length) lines.push(cur);
    if (nExpect && lines.length !== nExpect) return;
    const key = lines.map((l) => l.length).join(',');
    if (seen.has(key)) return;
    seen.add(key);
    const lay = makeLayout(lines, m);
    if (lay.w <= maxW + 0.01 || lines.every((l) => l.length === 1)) out.push(lay);
  };
  const maxLines = Math.min(words.length, 14);
  for (const prof of profiles) {
    for (let n = 1; n <= maxLines; n++) {
      const f = (i: number): number => {
        if (prof === 'rect' || n === 1) return 1;
        const t = (i + 0.5 - n / 2) / (n / 2);
        return Math.sqrt(Math.max(0.15, 1 - 0.6 * t * t));
      };
      const lo = Math.max(longest, total / n) * 0.9;
      const hi = Math.min(maxW, total * 1.01);
      const steps = 24;
      for (let j = 0; j <= steps; j++) {
        const W = lo + ((Math.max(hi, lo) - lo) * j) / steps;
        tryBreaks((i) => W * f(i), n);
      }
    }
  }
  if (!out.length) tryBreaks(() => maxW, 0);
  // Local touch-ups a letterer would make: move one word across each break, either way. Greedy
  // fills never produce "…WHAT / A SUNDAY…" from "…WHAT A / SUNDAY…", so try both.
  const base = out.slice();
  for (const lay of base) {
    const lines = lay.lines.map((l) => l.words);
    for (let i = 0; i + 1 < lines.length; i++) {
      for (const dir of [1, -1]) {
        const a = lines[i]!.slice();
        const b = lines[i + 1]!.slice();
        // A word after a forced break (`br`) must stay first on its line.
        if (b[0]!.br) continue;
        if (dir === 1) {
          if (a.length < 2) continue;
          b.unshift(a.pop()!);
        } else {
          if (b.length < 2) continue;
          a.push(b.shift()!);
        }
        const next = [...lines.slice(0, i), a, b, ...lines.slice(i + 2)];
        const key = next.map((l) => l.length).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const t = makeLayout(next, m);
        if (t.w <= maxW + 0.01) out.push(t);
      }
    }
  }
  if (!out.length) out.push(makeLayout(words.map((w) => [w]), m));
  return out;
}

/** Words a line should not end on: a lone letter or a short article/preposition left dangling. */
const DANGLING = new Set(['A', 'I', 'AN', 'THE', 'TO', 'OF', 'IN', 'ON', 'AT', 'AND', 'OR', 'MY', 'A,']);
const textOf = (w: Word): string => w.glyphs.map((g) => g.g.ch).join('').toUpperCase().replace(/^L$/, 'I');

/**
 * Shape penalty for a set of lines, as a letterer would judge it: a balanced lozenge (middle
 * lines longest), no widow (a lone word on the last line), no line ending on "A" or "I".
 */
export function raggedness(lay: TextLayout): number {
  const ws = lay.lines.map((l) => l.w);
  const n = ws.length;
  if (n < 2) return 0;
  const max = Math.max(...ws);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const r = ws[i]! / max;
    if (r < 0.3) p += (0.3 - r) * 2;
    // A middle line shorter than both neighbours breaks the lozenge.
    if (i > 0 && i < n - 1 && ws[i]! < Math.min(ws[i - 1]!, ws[i + 1]!) * 0.85) p += 0.25;
    // Outer lines longer than the line next to them make a box or an hourglass, not a lozenge.
    if (n >= 3 && (i === 0 || i === n - 1)) {
      const inner = ws[i === 0 ? 1 : n - 2]!;
      if (ws[i]! > inner * 1.08) p += 0.15;
    }
    const line = lay.lines[i]!;
    // A line holding only "I" or "TO" looks like a stray mark.
    if (line.words.length === 1 && line.words[0]!.glyphs.length <= 2) p += 0.5;
    if (i < n - 1 && line.words.length > 1 && DANGLING.has(textOf(line.words[line.words.length - 1]!))) p += 0.3;
    // Breaking where the voice pauses (after a sentence or a comma) reads naturally.
    if (i < n - 1) {
      const end = textOf(line.words[line.words.length - 1]!).slice(-1);
      if ('.?!…'.includes(end)) p -= 0.18;
      else if (',;:—'.includes(end)) p -= 0.08;
      // "…ONE. WE / LOAD…": a new sentence started at the end of a line, then broken off.
      const w = line.words;
      if (w.length >= 2 && '.?!…'.includes(textOf(w[w.length - 2]!).slice(-1)) && !'.?!…,'.includes(end)) p += 0.3;
    }
  }
  // A widow: one word alone on the last line, worse the shorter it is.
  const last = lay.lines[n - 1]!;
  if (last.words.length === 1 && n >= 3) p += 0.25 + Math.max(0, 0.5 - last.w / max) * 0.8;
  else if (last.words.length === 1 && lay.lines[n - 2]!.words.length > 1) p += 0.2 + Math.max(0, 0.5 - last.w / max) * 0.8;
  // Lines of one word in the middle of a block read as a column.
  for (let i = 1; i < n - 1; i++) if (lay.lines[i]!.words.length === 1 && ws[i]! < max * 0.8) p += 0.15;
  return Math.max(-0.35, p);
}
