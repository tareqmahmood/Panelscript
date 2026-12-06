/**
 * The renderer: script text (or AST) in, one SVG strip out. Per panel: backdrop, characters in
 * depth order, then balloons from the Letterer, all inked in the panel's resolved style. Panels
 * are clipped by nested <svg> viewports (no clipPath, which resvg 2.6 can crash on).
 * Deterministic: the same input gives a byte-identical SVG.
 */
import { glyph, glyphDef, glyphId, kernOf, UPM } from '../letterer/font.ts';
import type { Prim } from '../core/prim.ts';
import { seedOf } from '../core/prng.ts';
import { createInkContext, DEFAULT_STYLE, ink } from '../inker/index.ts';
import type { ResolvedStyle } from '../inker/index.ts';
import { letter, letteringHeight } from '../letterer/index.ts';
import type { BalloonRequest, Box, Speaker } from '../letterer/index.ts';
import { stagePanels } from '../pencils/index.ts';
import type { StagedPanel } from '../pencils/index.ts';
import { builtinProp, primsBox, propBook } from '../props/index.ts';
import type { PropSource } from '../props/index.ts';
import { loadPacks } from '../packs/index.ts';
import type { Pack, PackSet } from '../packs/index.ts';
import { withOverlay } from '../pencils/index.ts';
import { parse } from '../script/index.ts';
import type { Diagnostic, Panel, Script } from '../script/index.ts';
import { didYouMean } from '../script/diag.ts';
import { FORMATS, isFormat, layoutFormat } from './formats.ts';
import { formatName } from '../script/index.ts';
import type { Format, PageTitle } from './formats.ts';
import type { PanelRect } from './layout.ts';
import { planScript } from './plan.ts';
import { StyleBook } from './styles.ts';

export interface RenderOptions {
  /** Strip style; overrides the script's `style:` line. Per-panel `(style x)` still applies. */
  style?: string;
  /**
   * Output width in px (default 1200). The strip is always laid out at 1200 and scaled, so any
   * width gives the same picture.
   */
  width?: number;
  /**
   * Your own packs (plain data, see docs/packs.md). A script turns one on with `use: <id>`, like
   * the built-in packs (office, pets, noir).
   */
  packs?: readonly Pack[];
  /**
   * Layout; overrides the script's `format:` line. `strip` (default): one row, 1200 wide.
   * `vertical`: a column of 4:5 panels, 1080 wide. `square`: a grid in 1080 x 1080. `mobile`: a grid in 1080 x 1350 (4:5).
   * `carousel`: one 1080 x 1350 slide per panel (see `svgs`). `story`: 1080 x 1920 with the top
   * and bottom 250 px kept clear. `book`: comic-book pages, 1080 x 1620 (2:3), one per `page`
   * (see `svgs`); a script with `page` lines is always a book. For the social formats and book
   * `width` is the width of one image (default 1080). `comic` is another name for `book`.
   */
  format?: Format;
  /** Carousel: start with a title card slide (default true when the script has a title). */
  titleCard?: boolean;
  /**
   * Draw only this image (1-based) of a book or carousel: `svg` and `svgs` hold just that page,
   * byte-identical to `svgs[page - 1]` of a full render, and `pages` gives the count. Much faster
   * than drawing every page (for showing a book page by page). Clamped to the pages there are;
   * render-time `warnings` then cover only the panels drawn. Single-image formats have one page.
   */
  page?: number;
}

export interface RenderResult {
  /**
   * The whole comic as one SVG. For a carousel or a book of two or more pages this is a contact
   * sheet (every slide or page side by side, for previewing); post the slides in `svgs`.
   */
  svg: string;
  /**
   * One SVG per image to post: the slides of a carousel, the pages of a book, otherwise just `svg`.
   * With the `page` option, only that page.
   */
  svgs: string[];
  /** How many images the whole comic has (book pages, carousel slides; 1 otherwise), drawn or not. */
  pages: number;
  /** The page drawn, when the `page` option was given (after clamping); otherwise undefined. */
  page?: number;
  /** The format used (the option, else the script's `format:` line, else `strip`). */
  format: Format;
  /** Parser diagnostics (errors and warnings, with line and column). */
  diagnostics: Diagnostic[];
  /** Render-time warnings: things the engine can't draw yet, invalid style fields, and so on. */
  warnings: string[];
}

export const DEFAULT_WIDTH = 1200;

export const escapeXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const r2 = (v: number): string => String(Math.round(v * 100) / 100);

function widthOf(opts: RenderOptions, base = DEFAULT_WIDTH): number {
  const w = opts.width ?? base;
  return Number.isFinite(w) ? Math.max(320, Math.min(4000, Math.round(w))) : base;
}

/** Parse and render. Parse errors produce an SVG listing them instead of throwing. */
export function renderScript(text: string, opts: RenderOptions = {}): RenderResult {
  const { ast, diagnostics } = parse(text, opts.packs ? { packs: opts.packs } : {});
  const paged = ast.panels.find((p) => p.page);
  const asked = opts.format === undefined ? undefined : formatName(String(opts.format));
  if (paged && asked && asked !== 'book') diagnostics.push(pageFormatError(paged.page!.loc, asked));
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) {
    const svg = errorSvg(errors, widthOf(opts));
    const format = asked ?? 'strip';
    return { svg, svgs: [svg], format, pages: 1, diagnostics, warnings: [] };
  }
  const r = renderAst(ast, opts);
  return { ...r, diagnostics };
}

/** Render a parsed script. Never throws for content problems; they become warnings. */
export function renderAst(ast: Script, opts: RenderOptions = {}): RenderResult {
  const { set: packs, problems } = loadPacks(ast.use.map((u) => u.value), opts.packs ?? []);
  return withOverlay(packs.overlay, () => {
    const r = renderWith(ast, opts, packs);
    // the parser reports pack problems with line numbers; renderAst on its own lists them here
    for (const p of problems) r.warnings.unshift(`${p.message}${p.fix ? ` (fix: ${p.fix})` : ''}`);
    r.warnings = dedupe(r.warnings);
    return r;
  });
}

/** Mobile's panels are taller than square's: heads may come further down to make room for stacked balloons. */
const MOBILE_MAX_HEADROOM = 0.56;
/** ...and a wide shot's ground line comes down to keep the figures their size. */
const MOBILE_GROUND = 0.92;
/**
 * Mobile's Letterer searches wider: two balloons stacked above the heads is often the only good
 * layout in a 2 x 2 panel, and the default beam drops it before the reply is placed.
 */
const MOBILE_LETTER_BEAM = 20;

function renderWith(ast: Script, opts: RenderOptions, packs: PackSet): RenderResult {
  const warnings: string[] = [];
  const book = new StyleBook(ast.styles, packs.styles);
  const stripStyle = book.get(opts.style ?? ast.style?.value ?? DEFAULT_STYLE);
  const format = formatOf(opts, ast);
  const plan = planScript(ast, packs);
  warnings.push(...plan.warnings);
  const propsOf = propBookFor(ast, packs);
  warnings.push(...propsOf.warnings);
  const people = plan.panels.map((pp) => (pp.subjects && pp.panel.shot.size.includes('close') ? pp.subjects.length : pp.chars.length));
  const title = ast.title?.value || undefined;
  const layout = layoutFormat(
    format,
    ast.panels.map((p) => p.shot.size),
    {
      gutter: stripStyle.panel.gutter, people, ...(title ? { title } : {}), ...(opts.titleCard !== undefined ? { titleCard: opts.titleCard } : {}),
      ...(format === 'book' ? { pages: ast.panels.flatMap((p, start) => (p.page ? [{ start, ...(p.page.title ? { title: p.page.title.value } : {}) }] : [])) } : {}),
    },
    titleWidth,
  );

  const styles = ast.panels.map((p) => (p.style ? book.get(p.style.value) : stripStyle));
  // one page only: stage (cheaply) every panel for continuity, but draw only that page's panels
  const pageNo = opts.page === undefined ? undefined : clampPage(opts.page, layout.pages.length);
  const drawn = pageNo === undefined ? undefined : new Set(layout.pages[pageNo - 1]!.panels.map((p) => p.index));
  const staged = stagePanels(
    plan.panels.map((pp, i) => ({
      shot: pp.panel.shot,
      setting: pp.setting,
      w: layout.rects[i]!.w,
      h: layout.rects[i]!.h,
      chars: pp.chars,
      subjects: pp.subjects,
      lettered: pp.panel.beats.some((b) => b.kind === 'caption' || b.kind === 'sfx' || (b.kind === 'character' && !!b.text)) || !!pp.panel.subject?.text,
      // room for the lettering above the heads: the camera brings heads down when balloons need it
      ...((pp.panel.shot.size === 'wide' || pp.panel.shot.size === 'medium') && (!drawn || drawn.has(i))
        ? { headroom: letteringHeight(letterRequests(pp.panel), styles[i]!, layout.rects[i]!.w) / layout.rects[i]!.h }
        : {}),
      props: pp.props,
      ...(format === 'strip' ? {} : { fill: 1 }),
      ...(format === 'mobile' ? { maxHeadroom: MOBILE_MAX_HEADROOM, ground: MOBILE_GROUND } : {}),
    })),
    plan.cast,
    { order: plan.order, eyes: stripStyle.face.eyes, limbScale: stripStyle.figure.limbScale, props: propsOf.props, ...(drawn ? { only: (i: number) => drawn.has(i) } : {}) },
  );

  const pal = stripStyle.color.palette;
  const pages = layout.pages.flatMap((page, pi) => {
    if (pageNo !== undefined && pi !== pageNo - 1) return [];
    const defs = new Map<string, string>();
    const addDef = (d: string) => {
      const id = /\bid="([^"]+)"/.exec(d)?.[1] ?? d;
      if (!defs.has(id)) defs.set(id, d);
    };
    const body: string[] = [];
    body.push(`<rect width="${page.width}" height="${page.height}" fill="${pal.paper}"/>`);
    if (page.title) body.push(titleSvg(page.title, pal.ink, addDef));
    if (page.heading) body.push(titleSvg(page.heading, pal.ink, addDef));
    if (page.folio) body.push(titleSvg(page.folio, pal.ink, addDef));
    // page 0 keeps the strip's 'sb' prefix; later pages get their own, so a contact sheet's ids stay unique
    const borderCtx = createInkContext(pi === 0 ? 'sb' : `sb${pi}_`);
    if (page.card && stripStyle.panel.border > 0) body.push(ink([borderPrim(page.card, stripStyle, -1)], stripStyle, borderCtx));
    for (const { index: i, rect } of page.panels) {
      const panel = ast.panels[i]!;
      const style = styles[i]!;
      const st = staged[i]!;
      for (const w of st.warnings) warnings.push(`panel ${i + 1}: ${w}`);
      const out = renderPanel(panel, st, rect, style, i, seedOf(ast.title?.value ?? '', i), format === 'mobile' || format === 'book' ? MOBILE_LETTER_BEAM : undefined);
      for (const w of out.warnings) warnings.push(`panel ${i + 1}: ${w}`);
      for (const d of out.defs) addDef(d);
      body.push(out.svg);
      if (style.panel.border > 0) body.push(ink([borderPrim(rect, style, i)], style, borderCtx));
    }
    for (const d of borderCtx.defs) addDef(d);
    return [{ page, defs, body }];
  });
  warnings.push(...book.warnings);

  // the layout is fixed in base units; another width is a pure scale of the same picture
  const outW = widthOf(opts, layout.outWidth);
  const k = outW / layout.pages[0]!.width;
  const doc = (w: number, h: number, defs: Iterable<string>, body: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${Math.round(w * k)}" height="${Math.round((h * outW) / layout.pages[0]!.width)}">` +
    (ast.title ? `<title>${escapeXml(ast.title.value)}</title>` : '') +
    `<defs>${[...defs].join('')}</defs>\n${body}\n</svg>\n`;
  const svgs = pages.map((p) => doc(p.page.width, p.page.height, p.defs.values(), p.body.join('\n')));
  let svg = svgs[0]!;
  if (pages.length > 1) {
    // contact sheet: every slide side by side, in one SVG
    const gap = Math.round(pages[0]!.page.width * 0.04);
    const all = new Map<string, string>();
    for (const p of pages) for (const [id, d] of p.defs) if (!all.has(id)) all.set(id, d);
    let x = 0;
    const parts: string[] = [];
    let h = 0;
    for (const p of pages) {
      parts.push(`<svg x="${x}" y="0" width="${p.page.width}" height="${p.page.height}" viewBox="0 0 ${p.page.width} ${p.page.height}" overflow="hidden">${p.body.join('\n')}</svg>`);
      x += p.page.width + gap;
      h = Math.max(h, p.page.height);
    }
    svg = doc(x - gap, h, all.values(), `<rect width="${x - gap}" height="${h}" fill="#d9d4ca"/>\n` + parts.join('\n'));
  }
  return { svg, svgs, format, pages: layout.pages.length, ...(pageNo !== undefined ? { page: pageNo } : {}), diagnostics: [], warnings: dedupe(warnings) };
}

/** A page number in 1..n (rounded; anything not a number is page 1). */
function clampPage(page: number, n: number): number {
  return Number.isFinite(page) ? Math.max(1, Math.min(n, Math.round(page))) : 1;
}

function formatOf(opts: RenderOptions, ast: Script): Format {
  const paged = ast.panels.find((p) => p.page);
  if (opts.format === undefined) {
    const h = isFormat(ast.format?.value) ? ast.format.value : undefined;
    if (paged && h && h !== 'book') throw new Error(`the script has page lines, so it is a book; it can't be rendered as ${h}`);
    return h ?? (paged ? 'book' : 'strip');
  }
  const f = formatName(String(opts.format));
  if (!f) throw new Error(`unknown format '${String(opts.format)}': ${didYouMean(String(opts.format), FORMATS)}`);
  if (paged && f !== 'book') {
    const e = pageFormatError(paged.page!.loc, f);
    throw new Error(`line ${e.line}:${e.col}: ${e.message} (fix: ${e.fix})`);
  }
  return f;
}

/** A script with `page` lines is a book; it can't be drawn as another format. */
function pageFormatError(loc: { line: number; col: number; endCol: number }, f: string): Diagnostic {
  return {
    severity: 'error', line: loc.line, col: loc.col, endCol: loc.endCol, code: 'E-PAGE-FORMAT',
    message: `this script has page lines, so it is a book; it can't be rendered as ${f}`,
    fix: 'render it as book (drop the format option), or remove the page lines',
  };
}

const TITLE_SPACING = 0.5;

/** Width of a title line in base units at a lettering size. */
function titleWidth(text: string, size: number): number {
  const k = size / UPM;
  const gs = [...text.toUpperCase()].map((ch) => glyph('bold', ch));
  let x = 0;
  gs.forEach((g, i) => (x += g.adv + TITLE_SPACING / k + (i + 1 < gs.length ? kernOf(g, gs[i + 1]!) : 0)));
  return x * k;
}

/**
 * The title, lettered as glyph paths like the balloons, so it looks the same everywhere (an SVG
 * shown as an <img> cannot use system fonts).
 */
function titleSvg(t: PageTitle, inkColor: string, addDef: (d: string) => void): string {
  const k = t.size / UPM;
  return t.lines
    .map((line, li) => {
      const gs = [...line.toUpperCase()].map((ch) => glyph('bold', ch));
      let x = 0;
      let uses = '';
      gs.forEach((g, i) => {
        if (g.d) {
          addDef(glyphDef(g));
          uses += `<use href="#${glyphId(g)}" x="${Math.round(x)}"/>`;
        }
        x += g.adv + TITLE_SPACING / k + (i + 1 < gs.length ? kernOf(g, gs[i + 1]!) : 0);
      });
      const tx = t.align === 'center' ? r2(t.x - (x * k) / 2) : String(t.x);
      return `<g fill="${inkColor}" transform="translate(${tx} ${t.y + li * t.lineH}) scale(${k.toFixed(5)})">${uses}</g>`;
    })
    .join('\n');
}

function borderPrim(rect: PanelRect, style: ResolvedStyle, i: number): Prim {
  return {
    kind: 'line', pts: borderPts(rect, style.panel.corner), closed: true, smooth: style.panel.corner > 0, weight: style.panel.border,
    shade: false, shadeDir: 'br', opacity: 1, seed: seedOf('border', i), presampled: false, id: i < 0 ? 'card.border' : `panel.${i}.border`,
  };
}

/** The balloons and captions of a panel, in reading order, for measuring. */
function letterRequests(panel: Panel): { kind: BalloonRequest['kind']; text: string }[] {
  const out: { kind: BalloonRequest['kind']; text: string }[] = [];
  for (const b of [...(panel.subject ? [panel.subject] : []), ...panel.beats]) {
    if (b.kind === 'character') {
      if (b.text) out.push({ kind: b.balloon ?? 'speech', text: b.text.value });
    } else if (b.kind !== 'prop') out.push({ kind: b.kind, text: b.text.value });
  }
  return out;
}

/** Prop drawings the script uses (built-ins, pack props, or the script's own drawing of that id). */
function propBookFor(ast: Script, packs: PackSet): ReturnType<typeof propBook> {
  const used = new Set<string>();
  for (const p of ast.panels)
    for (const b of [...(p.subject ? [p.subject] : []), ...p.beats]) {
      if (b.kind === 'prop') used.add(b.prop.value);
      else if (b.kind === 'character') for (const it of b.items) if (it.kind === 'hold') used.add(it.prop.value);
    }
  const defs: PropSource[] = ast.props.map((d) => ({ id: d.id.value, svg: d.svg.value, view: d.view, height: d.height, grip: d.grip }));
  // pack props, unless the script draws its own of that id
  for (const [id, p] of Object.entries(packs.props)) {
    if (defs.some((d) => d.id === id)) continue;
    const base = { id, ...(p.height !== undefined ? { height: p.height } : {}), ...(p.grip ? { grip: p.grip } : {}) };
    defs.push({ ...base, svg: p.svg, view: 'front' });
    if (p.side) defs.push({ ...base, svg: p.side, view: 'side' });
  }
  const book = propBook(defs.filter((d) => used.has(d.id)));
  for (const id of used) {
    if (book.props.has(id) || defs.some((d) => d.id === id)) continue;
    const b = builtinProp(id);
    if (b) book.props.set(id, b);
  }
  return book;
}

function dedupe(list: string[]): string[] {
  return [...new Set(list)];
}

function borderPts(r: PanelRect, corner: number): [number, number][] {
  if (corner <= 0) return [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
  const c = Math.min(corner, r.w / 2, r.h / 2);
  const out: [number, number][] = [];
  const arc = (cx: number, cy: number, a0: number) => {
    for (let k = 0; k <= 4; k++) {
      const a = ((a0 + (90 * k) / 4) * Math.PI) / 180;
      out.push([cx + c * Math.cos(a), cy + c * Math.sin(a)]);
    }
  };
  arc(r.x + r.w - c, r.y + c, -90);
  arc(r.x + r.w - c, r.y + r.h - c, 0);
  arc(r.x + c, r.y + r.h - c, 90);
  arc(r.x + c, r.y + c, 180);
  return out;
}

interface PanelOut {
  svg: string;
  defs: string[];
  warnings: string[];
}

function renderPanel(panel: Panel, st: StagedPanel, rect: PanelRect, style: ResolvedStyle, index: number, seed: number, beam?: number): PanelOut {
  const ctx = createInkContext(`p${index}_`);
  const warnings: string[] = [];
  const parts: string[] = [`<rect width="${rect.w}" height="${rect.h}" fill="${style.color.palette.paper}"/>`];
  parts.push(`<g id="panel-${index + 1}-backdrop">${ink(st.backdrop, style, ctx)}</g>`);
  if (st.props.length) parts.push(`<g id="panel-${index + 1}-props">${ink(st.props.flatMap((p) => p.prims), style, ctx)}</g>`);
  const labels: string[] = [];
  for (const c of st.characters) {
    parts.push(`<g id="panel-${index + 1}-${escapeXml(c.id)}">${ink(c.prims, style, ctx)}</g>`);
    if (c.placeholder) {
      const [x, y] = c.placeholder.at;
      labels.push(
        `<text x="${r2(Math.max(60, Math.min(rect.w - 60, x)))}" y="${r2(Math.min(rect.h - 6, y))}" font-family="sans-serif" font-size="11" text-anchor="middle" fill="${style.color.palette.ink}">${escapeXml(c.placeholder.label)}</text>`,
      );
    }
  }

  // ---- lettering
  const requests: BalloonRequest[] = [];
  let order = 0;
  const beats = [...(panel.subject ? [panel.subject] : []), ...panel.beats];
  for (const b of beats) {
    if (b.kind === 'prop') continue;
    if (b.kind === 'character') {
      if (b.text) requests.push({ kind: b.balloon ?? 'speech', who: b.who.value, text: b.text.value, order: order++, loc: { line: b.text.loc.line, col: b.text.loc.col } });
    } else {
      const r: BalloonRequest = { kind: b.kind, text: b.text.value, order: order++, loc: { line: b.text.loc.line, col: b.text.loc.col } };
      if (b.kind === 'sfx' && b.near) {
        const box = sourceBox(st, b.near.value);
        if (box) r.near = box;
        else warnings.push(`line ${b.near.loc.line}:${b.near.loc.col}: sfx near '${b.near.value}', but no character or prop of that name is drawn in this panel; lettered without it`);
      }
      requests.push(r);
    }
  }
  const speakers: Record<string, Speaker> = {};
  const avoid: Box[] = [...st.avoid, ...st.props.map((p) => p.box)];
  const wideish = panel.shot.size === 'wide' || panel.shot.size === 'medium';
  for (const c of st.characters) {
    const a = c.anchors;
    speakers[c.id] = { id: c.id, mouth: a.mouth, mouthVisible: a.mouthVisible, headTop: a.headTop, faceBox: a.faceBox };
    avoid.push(...(c.propBoxes ?? []));
    if (wideish) {
      const top = Math.min(a.headTop[1], a.head.cy - a.head.r);
      avoid.push({ x: a.head.cx - a.head.r * 1.15, y: top, w: a.head.r * 2.3, h: a.head.cy + a.head.r * 1.1 - top });
    }
  }
  for (const r of requests)
    if (r.who && !speakers[r.who]) warnings.push(`${r.who} speaks but isn't drawn in this panel; the balloon has no tail target`);
  let letterSvg = '';
  const defs: string[] = [];
  if (requests.length) {
    try {
      const lo = letter({ requests, speakers, panel: { w: rect.w, h: rect.h }, avoid, ...(beam ? { beam } : {}), style, seed });
      parts.push(`<g id="panel-${index + 1}-balloons">${ink(lo.prims, style, ctx)}</g>`);
      letterSvg = lo.svg;
      defs.push(...lo.defs);
      warnings.push(...lo.warnings);
    } catch (e) {
      warnings.push(`letterer failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  parts.push(letterSvg, ...labels);
  defs.push(...ctx.defs);
  const svg =
    `<svg x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" viewBox="0 0 ${rect.w} ${rect.h}" overflow="hidden">` +
    parts.filter(Boolean).join('\n') +
    `</svg>`;
  return { svg, defs, warnings };
}

/** Panel box of a sound's source: a character, a prop standing in the panel, or one held in a hand. */
function sourceBox(st: StagedPanel, id: string): Box | null {
  const c = st.characters.find((x) => x.id === id);
  if (c) return primsBox(c.prims);
  const p = st.props.find((x) => x.id === id);
  if (p) return p.box;
  for (const ch of st.characters) {
    const held = ch.prims.filter((q) => q.id === `${ch.id}.prop.${id}` || q.id?.startsWith(`${ch.id}.prop.${id}.`));
    if (held.length) return primsBox(held);
  }
  return null;
}

/** An SVG that lists parse errors (with line, column and fix) instead of a strip. */
export function errorSvg(errors: readonly Diagnostic[], width = DEFAULT_WIDTH): string {
  const shown = errors.slice(0, 30);
  const lineH = 20;
  const rows: string[] = [];
  let y = 62;
  for (const e of shown) {
    rows.push(`<text x="24" y="${y}" font-size="14" font-weight="700" fill="#9b1c1c">line ${e.line}:${e.col}  ${escapeXml(e.code)}</text>`);
    y += lineH;
    rows.push(`<text x="40" y="${y}" font-size="14" fill="#1b1a19">${escapeXml(e.message)}</text>`);
    y += lineH;
    if (e.fix) {
      rows.push(`<text x="40" y="${y}" font-size="13" fill="#555">fix: ${escapeXml(e.fix)}</text>`);
      y += lineH;
    }
    y += 8;
  }
  if (errors.length > shown.length) {
    rows.push(`<text x="24" y="${y}" font-size="13" fill="#555">... and ${errors.length - shown.length} more</text>`);
    y += lineH;
  }
  const h = y + 16;
  const n = errors.length;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}" font-family="monospace,sans-serif">` +
    `<rect width="${width}" height="${h}" fill="#fff6f4"/>` +
    `<rect x="4" y="4" width="${width - 8}" height="${h - 8}" fill="none" stroke="#9b1c1c" stroke-width="2"/>` +
    `<text x="24" y="34" font-size="18" font-weight="700" fill="#9b1c1c">Panelscript: ${n} error${n === 1 ? '' : 's'} in the script, nothing drawn</text>\n` +
    rows.join('\n') +
    `\n</svg>\n`
  );
}
