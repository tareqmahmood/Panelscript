// Showcase images for the README: the built-in cast, a turnaround, expressions, poses, styles,
// props (with a Claude-drawn prop before and after inking) and settings, in the default style on
// warm paper. Writes docs/img/<name>.png (and out/readme/<name>.svg for inspection).
// Usage: node scripts/readme-images.ts [name ...]   (npm run readme:images)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import type { Pt } from '../src/core/geom.ts';
import { place, prim } from '../src/core/prim.ts';
import type { Prim } from '../src/core/prim.ts';
import { renderScript } from '../src/index.ts';
import { createInkContext, DEFAULT_STYLE, ink, resolveStyle } from '../src/inker/index.ts';
import type { InkContext } from '../src/inker/index.ts';
import { glyph, kernOf, UPM } from '../src/letterer/font.ts';
import type { GlyphRef } from '../src/letterer/font.ts';
import { attachHeld, buildCharacter, CAST, EMOTION_NAMES, resolveYaw, specFromShorthand, VIEW_NAMES } from '../src/pencils/index.ts';
import type { BuildOptions, CharacterSpec, ViewName } from '../src/pencils/index.ts';
import { layoutStrip } from '../src/render/layout.ts';
import { BUILTIN_PROPS, builtinProp, loadPropView, placeProp, primsBox } from '../src/props/index.ts';
import type { PropView } from '../src/props/index.ts';

const W = 1200;
const style = resolveStyle(DEFAULT_STYLE);
const PAPER = style.color.palette.paper!;
const LABEL = '#5f574f';

// ---------------------------------------------------------------- a sheet: inked art plus labels

class Sheet {
  readonly ctx: InkContext;
  readonly parts: string[] = [];
  readonly glyphs = new Map<string, GlyphRef>();
  readonly defs: string[] = [];
  readonly name: string;
  private clips = 0;
  constructor(name: string) {
    this.name = name;
    this.ctx = createInkContext(`r${name.replace(/[^a-z]/g, '')}`);
  }
  /** Ink prims (already in sheet coordinates); optionally clipped to a box inside the canvas. */
  art(prims: readonly Prim[], clip?: { x: number; y: number; w: number; h: number; r?: number }): void {
    const body = ink(prims, style, this.ctx);
    if (!clip) {
      this.parts.push(body);
      return;
    }
    const id = `clip-${this.name}-${++this.clips}`;
    this.defs.push(`<clipPath id="${id}"><rect x="${clip.x}" y="${clip.y}" width="${clip.w}" height="${clip.h}" rx="${clip.r ?? 0}"/></clipPath>`);
    this.parts.push(`<g clip-path="url(#${id})">${body}</g>`);
  }
  /** A label in Comic Neue, as paths (no system fonts). y is the baseline. */
  label(text: string, x: number, y: number, size = 17, o: { anchor?: 'start' | 'middle' | 'end'; color?: string } = {}): number {
    const k = size / UPM;
    const gs = [...text].map((ch) => glyph('bold', ch));
    let w = 0;
    const xs: number[] = [];
    gs.forEach((g, i) => {
      xs.push(w);
      w += g.adv + (i + 1 < gs.length ? kernOf(g, gs[i + 1]!) : 0);
    });
    const x0 = o.anchor === 'start' ? x : o.anchor === 'end' ? x - w * k : x - (w * k) / 2;
    let uses = '';
    gs.forEach((g, i) => {
      if (!g.d) return;
      const id = `lb${g.ch.codePointAt(0)!.toString(16)}`;
      this.glyphs.set(id, g);
      uses += `<use href="#${id}" x="${Math.round(xs[i]!)}"/>`;
    });
    this.parts.push(`<g fill="${o.color ?? LABEL}" transform="translate(${x0.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(5)})">${uses}</g>`);
    return w * k;
  }
  raw(s: string): void {
    this.parts.push(s);
  }
  svg(h: number): string {
    const gdefs = [...this.glyphs].map(([id, g]) => `<path id="${id}" d="${g.d}"/>`);
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}"><defs>${this.ctx.defs.join('')}${this.defs.join('')}${gdefs.join('')}</defs><rect width="${W}" height="${h}" fill="${PAPER}"/>${this.parts.join('\n')}</svg>`;
  }
}

// ---------------------------------------------------------------- drawing helpers

const rect = (x0: number, y0: number, x1: number, y1: number, role: string | undefined, kind: Prim['kind'] = 'shape', o: Partial<Prim> = {}): Prim =>
  prim(kind, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], { role, smooth: false, ...o });

const ground = (x0: number, x1: number, y: number): Prim => prim('line', [[x0, y], [x1, y]], { closed: false, smooth: false, weight: 0.5, seed: 7 });

/** A soft shadow under a figure: an ellipse of halftone-free fill. */
const shadow = (cx: number, y: number, rx: number): Prim => {
  const pts: Pt[] = [];
  for (let i = 0; i < 28; i++) pts.push([cx + rx * Math.cos((i / 28) * 2 * Math.PI), y + rx * 0.12 * Math.sin((i / 28) * 2 * Math.PI)]);
  return prim('fill', pts, { role: '#e9e1d2', seed: 3 });
};

const cast = (id: string): CharacterSpec => CAST[id]!;
function shorthand(id: string, words: string): CharacterSpec {
  const r = specFromShorthand(id, words.split(',').map((w) => w.trim().split(/\s+/)));
  if (!('spec' in r)) throw new Error(`readme-images: '${words}' is not a drawable character`);
  return r.spec;
}
const PIP = shorthand('pip', 'cat, ginger tabby');
const BYTE = shorthand('byte', 'dog, golden');
const BOLT = shorthand('bolt', 'robot, palette teal');

/** A character built in its own space (feet at y = 0), with any held props attached. */
function figure(spec: CharacterSpec, opts: BuildOptions, hold: string[] = []): { prims: Prim[]; head: { cx: number; cy: number; r: number }; box: { x: number; y: number; w: number; h: number } } {
  const full: BuildOptions = { eyes: style.face.eyes, limbScale: style.figure.limbScale, ...opts };
  if (hold.length) full.hold = hold.length;
  let built = buildCharacter(spec, full);
  if (hold.length) {
    const props = new Map(hold.map((h) => [h, builtinProp(h)!]));
    const yaw = resolveYaw({ view: opts.view, target: opts.target });
    built = attachHeld({ id: spec.id, built, poses: opts.poses ?? [], handed: 'R', yaw, headR: built.anchors.head.r, hold: hold.map((p) => ({ prop: p, size: 1 })), props, warnings: [] }).built;
  }
  return { prims: built.prims, head: built.anchors.head, box: primsBox(built.prims)! };
}

const out: Record<string, (s: Sheet) => number> = {};

// ---------------------------------------------------------------- 1. cast line-up

out.cast = (s) => {
  const rows: [string, CharacterSpec][][] = [
    ['mia', 'rex', 'amara', 'kenji', 'priya', 'diego', 'noor'].map((id) => [id, cast(id)]),
    [...['sam', 'grace', 'zuri', 'arjun'].map((id): [string, CharacterSpec] => [id, cast(id)]), ['cat', PIP], ['dog', BYTE], ['robot', BOLT]],
  ];
  const k = 1.45;
  let y = 8;
  for (const row of rows) {
    const cw = (W - 40) / row.length;
    const figs = row.map(([, spec]) => figure(spec, { view: 'facing right', poses: ['standing'] }));
    const g = y + 18 + Math.max(...figs.map((f) => -f.box.y)) * k;
    row.forEach(([lab], i) => {
      const cx = 20 + cw * (i + 0.5);
      s.art([shadow(cx, g, 44), ...place(figs[i]!.prims, cx, g, k)]);
      s.label(lab, cx, g + 30, 19);
    });
    y = g + 44;
  }
  return y;
};

// ---------------------------------------------------------------- 2. turnaround

out.turnaround = (s) => {
  const spec = cast('mia');
  const cells: [string, BuildOptions][] = [
    ...VIEW_NAMES.map((v): [string, BuildOptions] => [v, { view: v }]),
    ['head turn', { view: 'back right', headYaw: -60 }],
  ];
  const cw = (W - 40) / cells.length;
  const k = 1.6;
  const g = 22 + -figure(spec, { poses: ['standing'] }).box.y * k;
  cells.forEach(([lab, o], i) => {
    const cx = 20 + cw * (i + 0.5);
    if (i === 8) s.raw(`<line x1="${(cx - cw / 2).toFixed(1)}" y1="24" x2="${(cx - cw / 2).toFixed(1)}" y2="${g + 30}" stroke="#d8cfbf" stroke-width="1.5" stroke-dasharray="5 6"/>`);
    const f = figure(spec, { poses: ['standing'], ...o });
    s.art([shadow(cx, g, 40), ...place(f.prims, cx, g, k)]);
    const words = lab.split(' ');
    if (words.length === 2) {
      s.label(words[0]!, cx, g + 28, 17);
      s.label(words[1]!, cx, g + 48, 17);
    } else s.label(lab, cx, g + 28, 17);
  });
  return g + 60;
};

// ---------------------------------------------------------------- 3. expressions

out.expressions = (s) => {
  const who = ['mia', 'rex', 'amara', 'kenji', 'priya', 'diego', 'noor', 'sam', 'grace', 'zuri', 'arjun'];
  const cells: [string, [string, number][]][] = EMOTION_NAMES.map((e) => [e, [[e, 1]]]);
  cells.push(['horrified 0.6, amused 0.4', [['horrified', 0.6], ['amused', 0.4]]]);
  const cols = 5;
  const gap = 18;
  const cw = (W - 40 - gap * (cols - 1)) / cols;
  const ch = 190;
  const rowH = ch + 44;
  cells.forEach(([lab, em], i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = 20 + col * (cw + gap);
    const y = 16 + row * rowH;
    const id = who[(i * 4) % who.length]!;
    const view: ViewName = i % 3 === 1 ? 'facing right' : i % 3 === 2 ? 'facing left' : 'front';
    const f = figure(cast(id), { view, emotions: em, poses: ['standing'] });
    const hk = 2.15;
    const ox = x + cw / 2 - f.head.cx * hk;
    const oy = y + ch * 0.56 - f.head.cy * hk;
    const frame = rect(x, y, x + cw, y + ch, undefined, 'line', { closed: true, weight: 0.9, seed: 11 + i });
    s.art([rect(x, y, x + cw, y + ch, 'paper', 'fill'), ...place(f.prims, ox, oy, hk)], { x, y, w: cw, h: ch });
    s.art([frame]);
    const blended = lab.includes(',');
    if (blended) {
      const parts = lab.split(', ');
      s.label(`${parts[0]},`, x + cw / 2, y + ch + 22, 16);
      s.label(parts[1]!, x + cw / 2, y + ch + 40, 16);
    } else s.label(lab, x + cw / 2, y + ch + 24, 18);
  });
  const rows = Math.ceil(cells.length / cols);
  return 16 + rows * rowH + 4;
};

// ---------------------------------------------------------------- 4. poses

/** A plain stool for sitters, in character space. */
const stool = (h: number): Prim[] => [
  prim('shape', [[-14, -h + 4], [-10, -h + 4], [-16, 0], [-21, 0]], { role: 'wood', smooth: false, weight: 0.8 }),
  prim('shape', [[10, -h + 4], [14, -h + 4], [21, 0], [16, 0]], { role: 'wood', smooth: false, weight: 0.8 }),
  rect(-22, -h - 1, 22, -h + 6, 'wood', 'shape', { shade: true, weight: 0.8 }),
];

/** A small desk with a laptop, in front of a typist facing right. */
function deskWithLaptop(x: number): Prim[] {
  const top = -57;
  const laptop = builtinProp('laptop')!;
  const view: PropView = laptop.side ?? laptop.front;
  return [
    rect(x + 52, top + 6, x + 58, 0, 'wood', 'shape', { weight: 0.8 }),
    rect(x - 4, top + 6, x + 2, 0, 'wood', 'shape', { weight: 0.8 }),
    rect(x - 10, top, x + 64, top + 7, 'wood', 'shape', { shade: true, weight: 0.8 }),
    ...placeProp(view, { at: [x + 18, top], anchor: 'base', height: 0.72 * 48 * 0.75, weight: 0.9, id: 'desk.laptop', mirror: true }),
  ];
}

out.poses = (s) => {
  const P: [string, string, BuildOptions, string[]?][] = [
    ['sitting', 'mia', { poses: ['sitting'], view: 'facing right', emotions: [['neutral', 1]] }],
    ['slumped', 'rex', { poses: ['sitting', 'slumped'], view: 'facing right', emotions: [['tired', 1]] }],
    ['typing', 'priya', { poses: ['sitting', 'typing'], view: 'profile right', emotions: [['curious', 0.6]] }],
    ['holding', 'kenji', { poses: ['standing', 'holding'], view: 'facing right', emotions: [['amused', 0.6]] }, ['coffee-mug']],
    ['pointing', 'amara', { poses: ['standing', 'pointing'], target: [95, -105], emotions: [['smug', 0.8]] }],
    ['arms raised', 'zuri', { poses: ['arms raised'], view: 'front', emotions: [['joyful', 1]] }],
    ['arms crossed', 'noor', { poses: ['arms crossed'], view: 'facing left', emotions: [['annoyed', 1]] }],
    ['shrugging', 'sam', { poses: ['shrugging'], view: 'front', emotions: [['amused', 0.6]] }],
    ['waving', 'grace', { poses: ['waving'], view: 'facing right', emotions: [['joyful', 0.9]] }],
    ['running', 'arjun', { poses: ['running'], view: 'facing right', emotions: [['scared', 0.9]] }],
    ['crouched', 'priya', { poses: ['standing', 'crouched'], view: 'facing left', emotions: [['curious', 1]] }],
    ['leaning', 'diego', { poses: ['standing', 'leaning'], view: 'front', emotions: [['smug', 0.7]] }],
    ['facepalm', 'mia', { poses: ['facepalm'], view: 'facing right', emotions: [['embarrassed', 1]] }],
    ['thinking', 'kenji', { poses: ['thinking'], view: 'facing left', emotions: [['curious', 0.6]] }],
    ['hands on hips', 'amara', { poses: ['hands on hips'], view: 'front', emotions: [['annoyed', 0.8]] }],
  ];
  const cols = 5;
  const cw = (W - 40) / cols;
  const k = 1.36;
  const seatH = 38;
  // build every cell first (figure plus furniture, centred on x = 0) so each row fits its tallest
  const cells = P.map(([lab, id, o, hold]) => {
    const seated = o.poses?.includes('sitting');
    const f = figure(cast(id), seated ? { ...o, seatY: seatH } : o, hold);
    const all = [...(seated ? stool(seatH) : []), ...f.prims, ...(lab === 'typing' ? deskWithLaptop(26) : [])];
    const b = primsBox(all)!;
    return { lab, prims: place(all, -(b.x + b.w / 2), 0, 1), top: -b.y };
  });
  let y = 8;
  for (let r = 0; r < cells.length; r += cols) {
    const row = cells.slice(r, r + cols);
    const g = y + 18 + Math.max(...row.map((c) => c.top)) * k;
    row.forEach((c, i) => {
      const cx = 20 + cw * (i + 0.5);
      s.art([shadow(cx, g, 46), ...place(c.prims, cx, g, k)]);
      s.label(c.lab, cx, g + 30, 19);
    });
    y = g + 44;
  }
  return y;
};

// ---------------------------------------------------------------- strips: styles and settings

/** Embed a rendered strip at (x, y), scaled to width w; ids prefixed so <defs> can't collide. */
function embed(s: Sheet, svg: string, key: string, x: number, y: number, w: number): number {
  const m = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(svg)!;
  const sw = Number(m[1]);
  const sh = Number(m[2]);
  const h = (sh * w) / sw;
  const inner = svg
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/\bid="/g, `id="${key}-`)
    .replace(/url\(#/g, `url(#${key}-`)
    .replace(/href="#/g, `href="#${key}-`);
  // a transformed group, not a nested <svg>: resvg 2.6.2 can panic on a nested viewport's clip
  s.raw(`<g transform="translate(${x} ${y}) scale(${+(w / sw).toFixed(5)})">${inner}</g>`);
  return h;
}

/** Render rows of panels (each row one strip) with a label under every panel. */
function panelRows(s: Sheet, rows: { label: string; panel: string }[][], header: string[], defs: string[]): number {
  let y = 0;
  rows.forEach((row, r) => {
    const text = [...header, ...defs, '', ...row.flatMap((p) => [p.panel, ''])].join('\n');
    const res = renderScript(text, {});
    for (const d of res.diagnostics) if (d.severity === 'error' || d.code !== 'W-EMPTY-CHARACTER') console.log(`  ${s.name}: ${d.code} ${d.message} (line ${d.line})`);
    for (const w of res.warnings) console.log(`  ${s.name}: ${w}`);
    const h = embed(s, res.svg, `s${r}`, 0, y, W);
    const shots = row.map((p) => /^panel ([a-z-]+(?: up)?)/.exec(p.panel)![1] as 'wide' | 'medium' | 'close-up');
    const people = row.map((p) => (p.panel.match(/^\s+[a-z]+ \(/gm) ?? []).length);
    const lay = layoutStrip(shots, { width: W, gutter: style.panel.gutter, title: false, people });
    lay.panels.forEach((pr, i) => s.label(row[i]!.label, pr.x + pr.w / 2, y + h + 4, 19));
    y += h + 22;
  });
  return y + 6;
}

const STYLE_PANEL = (st: string) =>
  `panel medium (style ${st}): park\n  mia (standing, holding coffee-to-go, annoyed): "Did you push to main?"\n  rex (standing, shrugging, amused)`;

out.styles = (s) => {
  const styles = ['hybrid', 'loose', 'retro', 'bold', 'clean', 'noir'];
  const rows = [styles.slice(0, 3), styles.slice(3)].map((g) => g.map((st) => ({ label: st === 'noir' ? 'noir (pack)' : st, panel: STYLE_PANEL(st) })));
  return panelRows(s, rows, ['use: noir'], ['character mia:', 'character rex:']);
};

out.settings = (s) => {
  const S: [string, string][] = [
    ['office', 'panel wide: office\n  kenji (sitting, typing, worried)\n  noor (standing, pointing at kenji, amused)'],
    ['kitchen, night', 'panel wide: kitchen, night\n  sam (standing, holding coffee-mug, tired)'],
    ['park, dusk', 'panel wide: park, dusk\n  grace (standing, waving, joyful)\n  zuri (standing, joyful)'],
    ['server room', 'panel wide: server room\n  arjun (standing, thinking, curious)'],
    ['cafe', 'panel wide: cafe\n  amara (sitting, holding coffee-to-go, amused)\n  diego (sitting, joyful)'],
    ['classroom', 'panel wide: classroom\n  mia (standing, pointing at priya, curious)\n  priya (standing, surprised)'],
  ];
  const rows = [S.slice(0, 3), S.slice(3)].map((g) => g.map(([label, panel]) => ({ label, panel })));
  return panelRows(s, rows, [], ['character kenji:', 'character noor:', 'character sam:', 'character grace:', 'character zuri:', 'character arjun:', 'character amara:', 'character diego:', 'character mia:', 'character priya:']);
};

// ---------------------------------------------------------------- 6. props, and the Inker on a drawn prop

/** A prop as Claude might draw it: plain shapes, a viewBox, off-palette colours, no text. */
const DRAWN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 120">
  <rect x="34" y="4" width="28" height="44" rx="8" fill="#d9a45b"/>
  <rect x="74" y="12" width="28" height="36" rx="8" fill="#d9a45b"/>
  <rect x="12" y="36" width="112" height="70" rx="22" fill="#b8bec7"/>
  <rect x="12" y="70" width="112" height="9" fill="#6f9fd8"/>
  <rect x="30" y="34" width="36" height="6" rx="3" fill="#333333"/>
  <rect x="70" y="34" width="36" height="6" rx="3" fill="#333333"/>
  <rect x="124" y="50" width="12" height="8" rx="3" fill="#333333"/>
  <circle cx="34" cy="92" r="6" fill="#e0533d"/>
  <rect x="24" y="104" width="16" height="10" rx="3" fill="#333333"/>
  <rect x="96" y="104" width="16" height="10" rx="3" fill="#333333"/>
</svg>`;

out.props = (s) => {
  const ids = Object.keys(BUILTIN_PROPS);
  const cols = 6;
  const cw = (W - 40) / cols;
  const rowH = 200;
  const box = 128;
  ids.forEach((id, i) => {
    const cx = 20 + cw * ((i % cols) + 0.5);
    const g = 16 + Math.floor(i / cols) * rowH + rowH - 48;
    const v = builtinProp(id)!.front;
    // fit the drawing in a box: tall props by height, wide ones by width
    const h = Math.min(box * 1.12, box / Math.sqrt(Math.max(v.aspect, 0.01)), (box * 1.25) / Math.max(v.aspect, 0.01));
    s.art([shadow(cx, g, Math.min(60, (h * v.aspect) / 2 + 14)), ...placeProp(v, { at: [cx, g], anchor: 'base', height: h, weight: 1, id: `p.${id}` })]);
    s.label(id, cx, g + 30, 18);
  });
  let y = 16 + Math.ceil(ids.length / cols) * rowH + 8;
  s.raw(`<line x1="40" y1="${y}" x2="${W - 40}" y2="${y}" stroke="#d8cfbf" stroke-width="1.5" stroke-dasharray="5 6"/>`);
  y += 22;
  // before and after: the raw SVG as drawn, then the same drawing through the Inker
  const size = 210;
  const g = y + size + 14;
  const lx = W / 2 - 250;
  const rx = W / 2 + 250;
  // the raw drawing, as a browser would show it (a scaled group: its shapes all lie inside the canvas)
  const rk = size / 110;
  s.raw(`<g transform="translate(${(lx - 70 * rk).toFixed(1)} ${(g - 114 * rk).toFixed(1)}) scale(${rk.toFixed(4)})">${DRAWN.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</g>`);
  const v = loadPropView('toaster', DRAWN);
  s.art([shadow(rx, g, 80), ...placeProp(v, { at: [rx, g], anchor: 'base', height: size, weight: 1, id: 'p.toaster' })]);
  // an arrow between them
  const ay = y + 14 + size / 2;
  s.art([prim('line', [[W / 2 - 90, ay], [W / 2 + 80, ay]], { closed: false, smooth: false, weight: 1.2, seed: 5 }), prim('ink', [[W / 2 + 96, ay], [W / 2 + 72, ay - 12], [W / 2 + 72, ay + 12]], { smooth: false, seed: 6 })]);
  s.label('the Inker', W / 2, ay - 16, 17);
  s.label('Claude-drawn SVG', lx, g + 32, 19);
  s.label('inked in the house style', rx, g + 32, 19);
  return g + 50;
};

// ---------------------------------------------------------------- write

const only = process.argv.slice(2);
mkdirSync('docs/img', { recursive: true });
mkdirSync('out/readme', { recursive: true });
for (const [name, draw] of Object.entries(out)) {
  if (only.length && !only.includes(name)) continue;
  const s = new Sheet(name);
  const h = Math.ceil(draw(s));
  const svg = s.svg(h);
  writeFileSync(`out/readme/${name}.svg`, svg);
  const png = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false }, background: PAPER }).render().asPng();
  writeFileSync(`docs/img/${name}.png`, png);
  console.log(`${name}: docs/img/${name}.png ${W}x${h} (${Math.round(png.length / 1024)} KB)`);
}

// The Formats section: an example in the vertical format, 540 px wide (shown at 360 in the README).
if (!only.length || only.includes('format-vertical')) {
  const svg = renderScript(readFileSync('examples/absolutely-right.panel', 'utf8'), { format: 'vertical', width: 540 }).svg;
  const png = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: false }, background: PAPER }).render().asPng();
  writeFileSync('docs/img/format-vertical.png', png);
  console.log(`format-vertical: docs/img/format-vertical.png (${Math.round(png.length / 1024)} KB)`);
}
