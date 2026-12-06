// The playground's book viewer, without the DOM: which page is shown, which pages are drawn
// (cached for one script text + style + format), what to draw next in idle time, and how swipes
// and arrow keys turn pages. main.ts does the drawing and the DOM; this file is tested in Node.

/** One drawn page: its SVG and the render-time warnings of its panels. */
export interface PageEntry {
  svg: string;
  warnings: readonly string[];
}

/** The cache key of a render: pages drawn for another text, style or format are never reused. */
export const bookKey = (text: string, style: string, format: string): string => `${style}\u0000${format}\u0000${text}`;

/**
 * Will this script render as a book? (The format picker, else the script's own `format:` line or
 * its `page` lines.) Only a hint for asking the engine for one page; main.ts checks the result.
 */
export function looksLikeBook(text: string, pickedFormat: string): boolean {
  const f = pickedFormat.trim().toLowerCase();
  if (f) return f === 'book' || f === 'comic';
  const header = /^\s*format\s*:\s*(\S+)/m.exec(text)?.[1]?.toLowerCase();
  if (header) return header === 'book' || header === 'comic';
  return /^page\b/m.test(text);
}

/** A page number in 1..pages (anything not a number is page 1). */
export const clampPage = (page: number, pages: number): number =>
  Number.isFinite(page) ? Math.max(1, Math.min(Math.max(1, pages), Math.round(page))) : 1;

/** The pages of one rendered book: the page shown and the pages drawn so far. */
export class PageBook {
  readonly key: string;
  readonly pages: number;
  current: number;
  private readonly drawn = new Map<number, PageEntry>();

  constructor(key: string, pages: number, current = 1) {
    this.key = key;
    this.pages = Math.max(1, Math.floor(pages) || 1);
    this.current = clampPage(current, this.pages);
  }

  has(page: number): boolean {
    return this.drawn.has(page);
  }
  get(page: number): PageEntry | undefined {
    return this.drawn.get(page);
  }
  set(page: number, entry: PageEntry): void {
    if (page >= 1 && page <= this.pages) this.drawn.set(page, entry);
  }
  /** How many pages are drawn. */
  get size(): number {
    return this.drawn.size;
  }

  /** The page `delta` pages from the current one, or undefined past either end. */
  target(delta: number): number | undefined {
    const p = this.current + delta;
    return delta !== 0 && p >= 1 && p <= this.pages ? p : undefined;
  }
  get canPrev(): boolean {
    return this.current > 1;
  }
  get canNext(): boolean {
    return this.current < this.pages;
  }

  /** The page worth drawing in idle time: the next one, else the previous one, if not drawn yet. */
  prefetchTarget(): number | undefined {
    for (const p of [this.current + 1, this.current - 1]) if (p >= 1 && p <= this.pages && !this.drawn.has(p)) return p;
    return undefined;
  }

  /** Pages not drawn yet, in order (to draw before downloading the whole book). */
  missing(): number[] {
    const out: number[] = [];
    for (let p = 1; p <= this.pages; p++) if (!this.drawn.has(p)) out.push(p);
    return out;
  }

  /** Every page's SVG, in order; undefined until all are drawn. */
  all(): string[] | undefined {
    if (this.missing().length) return undefined;
    return Array.from({ length: this.pages }, (_v, i) => this.drawn.get(i + 1)!.svg);
  }

  /** The warnings of the pages drawn so far, in page order, each once. */
  warnings(): string[] {
    const out = new Set<string>();
    for (let p = 1; p <= this.pages; p++) for (const w of this.drawn.get(p)?.warnings ?? []) out.add(w);
    return [...out];
  }

  /** "Page 2 / 5" */
  label(): string {
    return `Page ${this.current} / ${this.pages}`;
  }
}

/** Least sideways travel (CSS px) for a swipe to turn the page. */
export const SWIPE_MIN = 40;

/**
 * A pointer drag as a page turn: swiping left (finger moves left) is the next page (+1), right is
 * the previous (-1); 0 when it was short or mostly up and down (scrolling).
 */
export function swipeDelta(dx: number, dy: number, min = SWIPE_MIN): -1 | 0 | 1 {
  if (Math.abs(dx) < min || Math.abs(dx) < 1.5 * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Arrow keys as a page turn, unless the key goes to a text field or a select (they need their
 * arrows) or comes with a modifier (browser shortcuts).
 */
export function arrowDelta(
  key: string,
  targetTag: string,
  mods: { alt?: boolean; ctrl?: boolean; meta?: boolean; shift?: boolean } = {},
): -1 | 0 | 1 {
  if (mods.alt || mods.ctrl || mods.meta || mods.shift) return 0;
  if (['TEXTAREA', 'INPUT', 'SELECT'].includes(targetTag.toUpperCase())) return 0;
  return key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
}
