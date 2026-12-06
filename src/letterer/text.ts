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

export function shapeWords(text: string, upper: boolean): Word[] {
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
    for (const run of w) {
      const key: FaceKey = run.emph ? 'emph' : 'bold';
      for (const ch of run.chars) {
        const g = glyph(key, ch);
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

export function metrics(style: ResolvedStyle, size: number): Metrics {
  const k = size / UPM;
  const upper = style.type.case === 'upper';
  const fd = face('bold').data;
  const ls = style.type.letterSpacing * (size / style.type.size);
  return {
    size, k, ls,
    space: glyph('bold', ' ').adv * k * 0.92 + ls,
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
  if (!out.length) out.push(makeLayout(words.map((w) => [w]), m));
  return out;
}

/** Shape penalty for a set of lines: widows, a short line between long ones, very uneven lines. */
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
  }
  // A lone short word on the last line (a widow).
  const last = lay.lines[n - 1]!;
  if (n >= 2 && last.words.length === 1 && last.w < max * 0.4) p += 0.3;
  return p;
}
