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
 * - book:     comic-book pages, 1080 x 1620 (2:3), one SVG per page. `page` lines in the script
 *             break pages (their text heads the page; the title heads page 1); without them the
 *             panels are paginated six to a page. Each page is a grid of rows chosen to suit the
 *             shots (wide shots get a row, close-ups share one), rows sized to fill the page.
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
  /** Book: the page's own heading (from a `page: <heading>` line), under the title on page 1. */
  heading?: PageTitle;
  /** Book: the page number at the foot of the page. */
  folio?: PageTitle;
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
  // a comic page: 2:3; two panels side by side are as wide as a strip panel
  book: { base: 640, out: 1080, height: 960 },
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
  /**
   * Book: the pages the script asks for (`page` lines): the first panel of each page and its
   * heading. Without any, the panels are paginated six to a page.
   */
  pages?: readonly BookPage[];
}

export interface BookPage {
  /** Index of the page's first panel. */
  start: number;
  title?: string;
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

  if (format === 'book') {
    for (const p of layoutBook(shots, opts, measure)) keep(p);
    return { format, pages, rects, outWidth: spec.out };
  }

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

// ---- book ----------------------------------------------------------------------------------------

/** Panels per page when the script has no `page` lines, and the most a written page holds before it overflows to the next. */
export const BOOK_AUTO_PER_PAGE = 6;
export const BOOK_MAX_PER_PAGE = 9;
const BOOK_MARGIN = 24;
const BOOK_TITLE = 24;
const BOOK_HEADING = 17;
const BOOK_FOLIO = 11;

/**
 * The pages of a book: the script's own page breaks (page 1 always starts at panel 0), each
 * split evenly if it holds more than BOOK_MAX_PER_PAGE panels; without breaks, even pages of at
 * most BOOK_AUTO_PER_PAGE.
 */
export function bookPages(n: number, written: readonly BookPage[] = []): BookPage[] {
  const marks = written.filter((p) => p.start > 0 && p.start < n);
  const first = written.find((p) => p.start === 0);
  const segs: BookPage[] = [{ start: 0, ...(first?.title ? { title: first.title } : {}) }, ...marks];
  const limit = marks.length ? BOOK_MAX_PER_PAGE : BOOK_AUTO_PER_PAGE;
  const out: BookPage[] = [];
  segs.forEach((seg, si) => {
    const end = si + 1 < segs.length ? segs[si + 1]!.start : n;
    const len = end - seg.start;
    const count = Math.max(1, Math.ceil(len / limit));
    let at = seg.start;
    for (let k = 0; k < count; k++) {
      // even split, the earlier pages taking the extra panels
      const size = Math.floor(len / count) + (k < len % count ? 1 : 0);
      out.push({ start: at, ...(k === 0 && seg.title ? { title: seg.title } : {}) });
      at += size;
    }
  });
  return out;
}

/** The shape (width / height) a panel would like on a page, by shot and how many people are in it. */
export function bookAspect(shot: ShotSize, people = 1): number {
  const extra = Math.max(0, Math.min(3, people - 1));
  if (shot === 'wide') return 1.9 + 0.15 * extra;
  if (shot === 'medium') return 0.95 * (1 + 0.3 * extra);
  if (shot === 'close-up') return 0.8 * (1 + 0.25 * extra);
  return 1.1;
}

interface RowPlan {
  /** Panels per row, in reading order. */
  rows: number[];
  /** Every panel's shape over its preferred shape (1: as wanted). */
  k: number;
  cost: number;
}

/**
 * The rows of one page: every split of its panels into rows of one to three (four on a crowded
 * page) is scored, and the best kept. Rows take heights so that every panel on the page is off its
 * preferred shape by the same factor, which fills the page exactly; the score is how far that
 * factor is from 1, plus the comic-page rules (a wide shot wants its own row, a two-shot doesn't
 * want a third of a row, three or four tiers read best).
 */
export function bookRows(shots: readonly ShotSize[], people: readonly number[], box: { w: number; h: number }, gutter: number): RowPlan {
  const n = shots.length;
  if (n === 0) return { rows: [], k: 1, cost: 0 };
  const maxCols = n > BOOK_MAX_PER_PAGE - 1 ? 4 : 3;
  const pref = shots.map((s, i) => bookAspect(s, people[i] ?? 1));
  let best: RowPlan | undefined;
  const rows: number[] = [];
  const score = (): void => {
    let at = 0;
    let sumH = 0;
    let penalty = 0;
    const ideal: number[] = [];
    for (const c of rows) {
      const S = pref.slice(at, at + c).reduce((a, b) => a + b, 0);
      const h = (box.w - gutter * (c - 1)) / S;
      ideal.push(h);
      sumH += h;
      for (let j = at; j < at + c; j++) {
        const shot = shots[j]!;
        const ppl = people[j] ?? 1;
        if (shot === 'wide' && c === 2) penalty += 0.6;
        if (shot === 'wide' && c >= 3) penalty += 2.5;
        if (shot === 'medium' && c >= 3) penalty += ppl >= 2 ? 1.6 : 0.5;
        if (c === 4) penalty += 1;
        if (c === 1 && shot !== 'wide') penalty += shot === 'medium' && ppl >= 2 ? 0.3 : 0.8;
      }
      at += c;
    }
    const avail = box.h - gutter * (rows.length - 1);
    const k = sumH / avail;
    for (const h of ideal) if (h / k < 110) penalty += 4;
    if (rows.length > 4) penalty += 1.5 * (rows.length - 4);
    if (rows.length === 1 && n > 1) penalty += 1;
    // tiers of very different heights look accidental
    const hs = ideal.map((h) => h / k);
    if (Math.max(...hs) / Math.min(...hs) > 2.2) penalty += 1;
    const cost = 3 * n * Math.log(k) ** 2 + penalty;
    if (!best || cost < best.cost - 1e-9) best = { rows: [...rows], k, cost };
  };
  const walk = (left: number): void => {
    if (left === 0) return score();
    for (let c = 1; c <= Math.min(maxCols, left); c++) {
      rows.push(c);
      walk(left - c);
      rows.pop();
    }
  };
  walk(n);
  return best!;
}

/** Panel rects for rows chosen by bookRows: heights fill the box, widths follow the shots. */
function bookGrid(plan: RowPlan, shots: readonly ShotSize[], people: readonly number[], box: PanelRect, gutter: number, first: number): { index: number; rect: PanelRect }[] {
  const pref = shots.map((s, i) => bookAspect(s, people[i] ?? 1));
  const out: { index: number; rect: PanelRect }[] = [];
  const avail = box.h - gutter * (plan.rows.length - 1);
  const ideal: number[] = [];
  let at = 0;
  for (const c of plan.rows) {
    ideal.push((box.w - gutter * (c - 1)) / pref.slice(at, at + c).reduce((a, b) => a + b, 0));
    at += c;
  }
  const total = ideal.reduce((a, b) => a + b, 0);
  let y = box.y;
  let acc = 0;
  at = 0;
  plan.rows.forEach((c, r) => {
    acc += ideal[r]!;
    const y1 = r === plan.rows.length - 1 ? box.y + box.h : Math.round(box.y + (avail * acc) / total + gutter * r);
    const ws = pref.slice(at, at + c);
    // near-equal shapes share the row equally; a wide shot beside a close-up gets more of it
    const even = Math.max(...ws) / Math.min(...ws) < 1.35;
    const S = even ? c : ws.reduce((a, b) => a + b, 0);
    const inner = box.w - gutter * (c - 1);
    let x = box.x;
    let accW = 0;
    for (let j = 0; j < c; j++) {
      accW += even ? 1 : ws[j]!;
      const x1 = j === c - 1 ? box.x + box.w : Math.round(box.x + (inner * accW) / S + gutter * j);
      out.push({ index: first + at + j, rect: { x, y, w: x1 - x, h: y1 - y } });
      x = x1 + gutter;
    }
    y = y1 + gutter;
    at += c;
  });
  return out;
}

/** A heading line that fits the width: shrunk (not below 12) until it does. */
function fitLine(text: string, x: number, y: number, size: number, maxW: number, measure: (text: string, size: number) => number, align: 'left' | 'center' = 'left'): PageTitle {
  let s = size;
  while (s > 12 && measure(text, s) > maxW) s--;
  return { text, x, y: y + s, size: s, align, lines: [text], lineH: s };
}

function layoutBook(shots: readonly ShotSize[], opts: FormatOpts, measure: (text: string, size: number) => number): Page[] {
  const spec = FORMAT_SPECS.book;
  const W = spec.base;
  const H = spec.height!;
  const m = BOOK_MARGIN;
  const book = bookPages(shots.length, opts.pages);
  const numbered = book.length > 1;
  const foot = numbered ? Math.round(BOOK_FOLIO * 2.2) : 0;
  return book.map((bp, pi) => {
    const end = pi + 1 < book.length ? book[pi + 1]!.start : shots.length;
    let y = m;
    const page: Page = { width: W, height: H, panels: [] };
    if (pi === 0 && opts.title) {
      page.title = fitLine(opts.title, m, y, BOOK_TITLE, W - 2 * m, measure);
      y += Math.round(page.title.size * 1.6);
    }
    if (bp.title) {
      page.heading = fitLine(bp.title, m, y, BOOK_HEADING, W - 2 * m, measure);
      y += Math.round(page.heading.size * 1.7);
    }
    if (numbered) page.folio = { text: String(pi + 1), x: W / 2, y: H - Math.round(m / 2) - 2, size: BOOK_FOLIO, align: 'center', lines: [String(pi + 1)], lineH: BOOK_FOLIO };
    const box = { x: m, y, w: W - 2 * m, h: H - m - foot - y };
    const ps = shots.slice(bp.start, end);
    const people = (opts.people ?? []).slice(bp.start, end);
    page.panels = bookGrid(bookRows(ps, people, box, opts.gutter), ps, people, box, opts.gutter, bp.start);
    return page;
  });
}
