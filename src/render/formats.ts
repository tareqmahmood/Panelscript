/**
 * Output formats: where the panels go. Every format is laid out in base units at a fixed size and
 * scaled on output (the `width` option is a pure scale), so lettering and line weights keep the
 * same proportions in every format.
 *
 * - strip:    one horizontal row (wrapping after 4), 1200 wide; see layout.ts. The default.
 * - vertical: one column of 4:5 panels, title on top; 1080 wide, as tall as it needs.
 * - square:   a grid inside 1080 x 1080, title included (1: one panel, 2: stacked, 3: one over
 *             two, 4: 2 x 2, 5: two over three, 6+: rows of three).
 * - mobile:   the portrait sibling of square: a grid inside 1080 x 1350 (4:5, the tallest a phone
 *             feed shows), title included (1: one panel, 2: stacked, 3: one over two, 4: 2 x 2,
 *             5: two over three, 6: 2 x 3, 7+: rows of three); the extra height is balloon room.
 * - carousel: one 1080 x 1350 (4:5) slide per panel, after an optional title card.
 * - story:    1080 x 1920 (9:16); the top and bottom 250 px are left empty for the platform's UI;
 *             the panels fill the frame between (1 to 3: stacked, 4+: rows of two, an odd count
 *             starting with one full-width panel; drawn at square's density so balloons fit).
 */
import type { FormatName, ShotSize } from '../script/index.ts';
import { FORMATS } from '../script/index.ts';
import { layoutStrip } from './layout.ts';
import type { PanelRect } from './layout.ts';

export type Format = FormatName;
export { FORMATS };

export interface PageTitle {
  text: string;
  x: number;
  /** Baseline of the first line. */
  y: number;
  size: number;
  align: 'left' | 'center';
  /** Wrapped lines (title cards); a single line otherwise. */
  lines: string[];
  lineH: number;
}

export interface Page {
  /** Base units (the SVG viewBox). */
  width: number;
  height: number;
  title?: PageTitle;
  /** Panels on this page: index into the script's panels, and the rect in page units. */
  panels: { index: number; rect: PanelRect }[];
  /** A title card draws a border frame around the title. */
  card?: PanelRect;
  /** Bands kept free of content (story: the platform's UI), in page units. */
  safe?: { top: number; bottom: number };
}

export interface FormatLayout {
  format: Format;
  pages: Page[];
  /** Panel rects by script panel index (what the camera and Letterer frame for). */
  rects: PanelRect[];
  /** Default output width of one page in px (a page is `width` base units across). */
  outWidth: number;
}

export interface FormatSpec {
  /** Base width of a page; the default output width is `out`. */
  base: number;
  out: number;
  /** Fixed page height in base units (vertical: grows with the panels). */
  height?: number;
}

/** Base sizes: social formats are drawn at 1080 / 2.5 = 432 base units across (square at 540), so a balloon reads on a phone. */
export const FORMAT_SPECS: Record<Format, FormatSpec> = {
  strip: { base: 1200, out: 1200 },
  vertical: { base: 432, out: 1080 },
  square: { base: 540, out: 1080, height: 540 },
  mobile: { base: 540, out: 1080, height: 675 },
  carousel: { base: 432, out: 1080, height: 540 },
  story: { base: 432, out: 1080, height: 768 },
};

/** Story safe bands in output px (of 1920), at the top and the bottom. */
export const STORY_SAFE_PX = 250;

/** Base size of a page for a panel count: a story with four or more panels (two columns) is drawn at square's density. */
export function specFor(format: Format, n: number): FormatSpec {
  if (format === 'story' && n >= 4) return { base: 540, out: 1080, height: 960 };
  return FORMAT_SPECS[format];
}

export interface FormatOpts {
  gutter: number;
  title?: string;
  people?: readonly number[];
  /** Carousel: put a title card first (default: when there is a title). */
  titleCard?: boolean;
}

export function isFormat(v: unknown): v is Format {
  return typeof v === 'string' && (FORMATS as readonly string[]).includes(v);
}

const marginOf = (w: number): number => Math.round(Math.max(12, Math.min(28, w * 0.018)));
const titleSizeOf = (w: number): number => Math.round(Math.max(18, Math.min(30, w * 0.021)));

/** Rows of panels per count: how many panels sit side by side in each row. */
export function gridRows(n: number, format: 'square' | 'mobile' | 'story'): number[] {
  if (n <= 0) return [];
  if (format === 'square' || format === 'mobile') {
    const fixed: Record<number, number[]> =
      format === 'square' ? { 1: [1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [3, 3] } : { 1: [1], 2: [1, 1], 3: [1, 2], 4: [2, 2], 5: [2, 3], 6: [2, 2, 2] };
    if (fixed[n]) return fixed[n]!;
    const rows = Array<number>(Math.ceil(n / 3)).fill(3);
    rows[0] = n - 3 * (rows.length - 1);
    return rows;
  }
  if (n <= 3) return Array<number>(n).fill(1);
  const rows = Array<number>(Math.ceil(n / 2)).fill(2);
  if (n % 2) rows[0] = 1;
  return rows;
}

/** Equal-width panels in rows of equal height, filling a box. */
function grid(rows: readonly number[], box: PanelRect, gutter: number, first: number): { index: number; rect: PanelRect }[] {
  const out: { index: number; rect: PanelRect }[] = [];
  const rowH = (box.h - gutter * (rows.length - 1)) / rows.length;
  let index = first;
  rows.forEach((cols, r) => {
    const y = Math.round(box.y + r * (rowH + gutter));
    const y1 = r === rows.length - 1 ? box.y + box.h : Math.round(box.y + r * (rowH + gutter) + rowH);
    const cw = (box.w - gutter * (cols - 1)) / cols;
    for (let c = 0; c < cols; c++) {
      const x = Math.round(box.x + c * (cw + gutter));
      const x1 = c === cols - 1 ? box.x + box.w : Math.round(box.x + c * (cw + gutter) + cw);
      out.push({ index: index++, rect: { x, y, w: x1 - x, h: y1 - y } });
    }
  });
  return out;
}

function headTitle(text: string | undefined, x: number, y: number, size: number): PageTitle | undefined {
  return text ? { text, x, y: y + size, size, align: 'left', lines: [text], lineH: size } : undefined;
}

export function layoutFormat(format: Format, shots: readonly ShotSize[], opts: FormatOpts, measure: (text: string, size: number) => number): FormatLayout {
  const n = shots.length;
  const spec = specFor(format, n);
  const W = spec.base;
  const pages: Page[] = [];
  const rects: PanelRect[] = [];
  const keep = (p: Page): void => {
    pages.push(p);
    for (const q of p.panels) rects[q.index] = q.rect;
  };

  if (format === 'strip') {
    const s = layoutStrip(shots, { width: W, gutter: opts.gutter, title: !!opts.title, ...(opts.people ? { people: opts.people } : {}) });
    keep({
      width: s.width,
      height: s.height,
      ...(s.title && opts.title ? { title: { text: opts.title, x: s.title.x, y: s.title.y, size: s.title.size, align: 'left' as const, lines: [opts.title], lineH: s.title.size } } : {}),
      panels: s.panels.map((rect, index) => ({ index, rect })),
    });
    return { format, pages, rects, outWidth: spec.out };
  }

  const m = marginOf(W);
  const ts = titleSizeOf(W);
  const titleH = opts.title ? Math.round(ts * 1.75) : 0;

  if (format === 'vertical') {
    const pw = W - 2 * m;
    const ph = Math.round(pw * 1.25);
    let y = m + titleH;
    const panels = shots.map((_s, index) => {
      const rect = { x: m, y, w: pw, h: ph };
      y += ph + opts.gutter;
      return { index, rect };
    });
    const height = (n ? y - opts.gutter : y) + m;
    const t = headTitle(opts.title, m, m, ts);
    keep({ width: W, height, ...(t ? { title: t } : {}), panels });
  } else if (format === 'square' || format === 'mobile' || format === 'story') {
    const H = spec.height!;
    const safe = format === 'story' ? Math.round((STORY_SAFE_PX * W) / spec.out) : 0;
    const top = safe + m;
    const box = { x: m, y: top + titleH, w: W - 2 * m, h: H - safe - m - (top + titleH) };
    const t = headTitle(opts.title, m, top, ts);
    keep({ width: W, height: H, ...(t ? { title: t } : {}), panels: grid(gridRows(n, format), box, opts.gutter, 0), ...(safe ? { safe: { top: safe, bottom: safe } } : {}) });
  } else {
    // carousel: a title card, then one panel per slide
    const H = spec.height!;
    const rect = { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
    if (opts.title && (opts.titleCard ?? true)) keep({ width: W, height: H, title: cardTitle(opts.title, rect, measure), card: rect, panels: [] });
    for (let index = 0; index < n; index++) keep({ width: W, height: H, panels: [{ index, rect: { ...rect } }] });
    if (!pages.length) keep({ width: W, height: H, panels: [] });
  }
  return { format, pages, rects, outWidth: spec.out };
}

/** The title card's title: big, centred, wrapped to at most three lines. */
function cardTitle(text: string, rect: PanelRect, measure: (text: string, size: number) => number): PageTitle {
  const maxW = rect.w * 0.8;
  const words = text.split(/\s+/).filter(Boolean);
  for (let size = 44; ; size -= 2) {
    const lines: string[] = [];
    for (const w of words) {
      const last = lines[lines.length - 1];
      if (last !== undefined && measure(`${last} ${w}`, size) <= maxW) lines[lines.length - 1] = `${last} ${w}`;
      else lines.push(w);
    }
    const fits = lines.every((l) => measure(l, size) <= maxW);
    if ((fits && lines.length <= 3) || size <= 20) {
      const lineH = Math.round(size * 1.2);
      const blockH = size + lineH * (lines.length - 1);
      return { text, x: rect.x + rect.w / 2, y: Math.round(rect.y + rect.h * 0.46 - blockH / 2 + size), size, align: 'center', lines, lineH };
    }
  }
}
