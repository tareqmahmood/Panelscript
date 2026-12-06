import type { Pt } from '../core/geom.ts';
import { ellipsePts, tube } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { prim } from '../core/prim.ts';
import { hexToRgb, rgbToHex } from './color.ts';
import { apply, IDENTITY, mul, parseNumbers, parsePath, parseTransform, scaleOf } from './svg-path.ts';
import type { Mat, SubPath } from './svg-path.ts';
import type { XmlEl } from './svg-xml.ts';
import { parseXml, SvgImportError } from './svg-xml.ts';

/**
 * The Inker's front end for raw SVG (Claude-drawn props): SVG text -> style-agnostic prims.
 * Colours stay as hex and are palette-snapped at ink time. Gradients collapse to their mean
 * colour and mark the shape as shaded (halftone candidate). Strokes are redrawn in house
 * weights: thick strokes (>= 4px after transforms) become filled tubes, others become lines.
 */

const MAX_POINTS = 50_000;
const THICK_STROKE = 4;

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', brown: '#a52a2a', gray: '#808080', grey: '#808080',
  silver: '#c0c0c0', maroon: '#800000', navy: '#000080', teal: '#008080', olive: '#808000', lime: '#00ff00',
  aqua: '#00ffff', cyan: '#00ffff', fuchsia: '#ff00ff', magenta: '#ff00ff', gold: '#ffd700', beige: '#f5f5dc',
  tan: '#d2b48c', khaki: '#f0e68c', salmon: '#fa8072', coral: '#ff7f50', tomato: '#ff6347', crimson: '#dc143c',
  firebrick: '#b22222', darkred: '#8b0000', chocolate: '#d2691e', sienna: '#a0522d', saddlebrown: '#8b4513',
  peru: '#cd853f', wheat: '#f5deb3', ivory: '#fffff0', linen: '#faf0e6', cream: '#fffdd0', skyblue: '#87ceeb',
  lightblue: '#add8e6', steelblue: '#4682b4', royalblue: '#4169e1', darkblue: '#00008b', midnightblue: '#191970',
  slategray: '#708090', slategrey: '#708090', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3', dimgray: '#696969', dimgrey: '#696969', gainsboro: '#dcdcdc', whitesmoke: '#f5f5f5',
  forestgreen: '#228b22', darkgreen: '#006400', seagreen: '#2e8b57', olivedrab: '#6b8e23', limegreen: '#32cd32',
  lightgreen: '#90ee90', turquoise: '#40e0d0', indigo: '#4b0082', violet: '#ee82ee', orchid: '#da70d6',
  plum: '#dda0dd', lavender: '#e6e6fa', hotpink: '#ff69b4', deeppink: '#ff1493', goldenrod: '#daa520',
  darkorange: '#ff8c00', orangered: '#ff4500', peachpuff: '#ffdab9', burlywood: '#deb887', snow: '#fffafa',
};

type Paint = { kind: 'none' } | { kind: 'color'; hex: string } | { kind: 'gradient'; hex: string };

interface Inherited {
  fill: string;
  stroke: string;
  strokeWidth: string;
  fillOpacity: number;
  color: string;
}

function parseColor(v: string, ctxColor: string, line: number): string | null {
  const s = v.trim().toLowerCase();
  if (s === 'none' || s === 'transparent') return null;
  if (s === 'currentcolor') return parseColor(ctxColor, '#000000', line);
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) return `#${[...m[1]!.slice(0, 3)].map((c) => c + c).join('')}`;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) return `#${m[1]}`;
  m = /^rgba?\(([^)]*)\)$/.exec(s);
  if (m) {
    const parts = m[1]!.split(/[\s,/]+/).filter(Boolean).slice(0, 3);
    const nums = parts.map((p) => (p.endsWith('%') ? (parseFloat(p) * 255) / 100 : parseFloat(p)));
    if (nums.length === 3 && nums.every(Number.isFinite)) return rgbToHex(nums);
  }
  const named = NAMED[s];
  if (named) return named;
  throw new SvgImportError(`unsupported colour '${v}'. Fix: use #rrggbb, #rgb, rgb(r,g,b) or a common colour name`, line);
}

/** Presentation attributes plus style="" declarations (which win). */
function props(el: XmlEl): Record<string, string> {
  const out: Record<string, string> = { ...el.attrs };
  const style = el.attrs['style'];
  if (style) {
    for (const decl of style.split(';')) {
      const k = decl.indexOf(':');
      if (k < 0) continue;
      const name = decl.slice(0, k).trim().toLowerCase();
      const value = decl.slice(k + 1).replace(/!important/i, '').trim();
      if (name) out[name] = value;
    }
  }
  return out;
}

function collectGradients(root: XmlEl): Map<string, XmlEl> {
  const map = new Map<string, XmlEl>();
  const walk = (el: XmlEl): void => {
    if ((el.tag === 'lineargradient' || el.tag === 'radialgradient') && el.attrs['id']) map.set(el.attrs['id'], el);
    el.children.forEach(walk);
  };
  walk(root);
  return map;
}

/** Mean colour of a gradient's stops (following local href inheritance). */
function gradientMean(id: string, grads: Map<string, XmlEl>, line: number, depth = 0): string {
  const g = grads.get(id);
  if (!g) throw new SvgImportError(`fill/stroke references url(#${id}), but there is no gradient with that id. Fix: define it in <defs> or use a plain colour`, line);
  const stops = g.children.filter((c) => c.tag === 'stop');
  if (!stops.length) {
    const href = g.attrs['href'] ?? g.attrs['xlink:href'];
    if (href && depth < 8) return gradientMean(href.slice(1), grads, line, depth + 1);
    throw new SvgImportError(`gradient #${id} has no <stop>s`, g.line);
  }
  const cols = stops.map((s) => {
    const p = props(s);
    return hexToRgb(parseColor(p['stop-color'] ?? '#000000', '#000000', s.line) ?? '#000000');
  });
  return rgbToHex([0, 1, 2].map((k) => cols.reduce((a, c) => a + c[k]!, 0) / cols.length));
}

function paint(v: string, inh: Inherited, grads: Map<string, XmlEl>, line: number): Paint {
  const url = /^url\(\s*['"]?#([\w.-]+)['"]?\s*\)/.exec(v.trim());
  if (url) return { kind: 'gradient', hex: gradientMean(url[1]!, grads, line) };
  const hex = parseColor(v, inh.color, line);
  return hex ? { kind: 'color', hex } : { kind: 'none' };
}

function num(v: string | undefined, def: number, what: string, line: number): number {
  if (v === undefined || v.trim() === '') return def;
  const n = parseFloat(v);
  if (!Number.isFinite(n)) throw new SvgImportError(`${what}="${v}" is not a number`, line);
  return n;
}

function roundedRect(x: number, y: number, w: number, h: number, rx: number, ry: number): Pt[] {
  const out: Pt[] = [];
  const corners: [number, number, number][] = [[x + w - rx, y + ry, 270], [x + w - rx, y + h - ry, 0], [x + rx, y + h - ry, 90], [x + rx, y + ry, 180]];
  for (const [cx, cy, a0] of corners) out.push(...ellipsePts(cx, cy, rx, ry, 4, a0, a0 + 90));
  return out;
}

/** Geometry of one drawing element in its own user space. `smooth`: points are samples of a curve. */
function geometry(el: XmlEl, p: Record<string, string>): { subs: SubPath[]; smooth: boolean } | null {
  const n = (k: string, def = 0): number => num(p[k], def, k, el.line);
  switch (el.tag) {
    case 'rect': {
      const w = n('width');
      const h = n('height');
      if (w <= 0 || h <= 0) return null;
      let rx = p['rx'] !== undefined ? n('rx') : p['ry'] !== undefined ? n('ry') : 0;
      let ry = p['ry'] !== undefined ? n('ry') : rx;
      rx = Math.min(Math.max(rx, 0), w / 2);
      ry = Math.min(Math.max(ry, 0), h / 2);
      const x = n('x');
      const y = n('y');
      if (rx > 0 && ry > 0) return { subs: [{ pts: roundedRect(x, y, w, h, rx, ry), closed: true }], smooth: true };
      return { subs: [{ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }], smooth: false };
    }
    case 'circle':
    case 'ellipse': {
      const rx = el.tag === 'circle' ? n('r') : n('rx', p['ry'] !== undefined ? n('ry') : 0);
      const ry = el.tag === 'circle' ? rx : n('ry', rx);
      if (rx <= 0 || ry <= 0) return null;
      return { subs: [{ pts: ellipsePts(n('cx'), n('cy'), rx, ry, 24), closed: true }], smooth: true };
    }
    case 'line':
      return { subs: [{ pts: [[n('x1'), n('y1')], [n('x2'), n('y2')]], closed: false }], smooth: false };
    case 'polyline':
    case 'polygon': {
      const v = parseNumbers(p['points'] ?? '', `${el.tag} points`, el.line);
      const pts: Pt[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i]!, v[i + 1]!]);
      return { subs: [{ pts, closed: el.tag === 'polygon' }], smooth: false };
    }
    case 'path':
      return { subs: parsePath(p['d'] ?? '', el.line), smooth: false };
    default:
      return null;
  }
}

const area = (pts: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a / 2);
};

const NOT_RENDERED = new Set(['defs', 'lineargradient', 'radialgradient', 'clippath', 'mask', 'pattern', 'marker', 'symbol', 'filter', 'title', 'desc', 'metadata']);
const CONTAINERS = new Set(['svg', 'g', 'a', 'switch']);
const SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path']);

/**
 * Convert untrusted SVG source into prims for the Inker. Throws SvgImportError for anything
 * unsafe (<script>, event handlers, <foreignObject>, external hrefs, <text>, DOCTYPE) or
 * unsupported, naming the line and a fix.
 */
export function svgToPrims(svg: string, seed: number): Prim[] {
  const root = parseXml(svg);
  const grads = collectGradients(root);
  const out: Prim[] = [];
  let k = 0;
  let points = 0;

  let rootM: Mat = IDENTITY;
  const vb = root.attrs['viewBox'];
  if (vb) {
    const v = parseNumbers(vb, 'viewBox', root.line);
    if (v.length !== 4) throw new SvgImportError(`viewBox needs 4 numbers, got ${v.length}`, root.line);
    rootM = [1, 0, 0, 1, -v[0]!, -v[1]!];
  }

  const walk = (el: XmlEl, m: Mat, inh: Inherited, opacity: number): void => {
    if (NOT_RENDERED.has(el.tag)) return;
    const p = props(el);
    if (p['display'] === 'none' || p['visibility'] === 'hidden') return;
    const tr = p['transform'];
    let mm = tr ? mul(m, parseTransform(tr, el.line)) : m;
    if (el.tag === 'svg' && el !== root) mm = mul(mm, [1, 0, 0, 1, num(p['x'], 0, 'x', el.line), num(p['y'], 0, 'y', el.line)]);
    const here: Inherited = {
      fill: p['fill'] ?? inh.fill,
      stroke: p['stroke'] ?? inh.stroke,
      strokeWidth: p['stroke-width'] ?? inh.strokeWidth,
      fillOpacity: p['fill-opacity'] !== undefined ? num(p['fill-opacity'], 1, 'fill-opacity', el.line) : inh.fillOpacity,
      color: p['color'] ?? inh.color,
    };
    const op = opacity * Math.max(0, Math.min(1, num(p['opacity'], 1, 'opacity', el.line)));

    if (CONTAINERS.has(el.tag)) {
      for (const c of el.children) walk(c, mm, here, op);
      return;
    }
    if (!SHAPES.has(el.tag)) return; // unknown, harmless elements (sodipodi, etc.) are ignored
    const geo = geometry(el, p);
    if (!geo) return;
    const fill = paint(here.fill, here, grads, el.line);
    const stroke = paint(here.stroke, here, grads, el.line);
    const sw = num(here.strokeWidth, 1, 'stroke-width', el.line) * scaleOf(mm);
    const fillOp = op * Math.max(0, Math.min(1, here.fillOpacity));
    const k0 = k++;
    const id = `svg.${el.tag}${k0}`;
    const sd = (seed + k0 * 7919) >>> 0;

    for (const sub of geo.subs) {
      const pts = sub.pts.map((q) => apply(mm, q));
      if (pts.length < 2) continue;
      points += pts.length;
      if (points > MAX_POINTS) throw new SvgImportError(`drawing has more than ${MAX_POINTS} points. Fix: simplify the paths`);
      // As in the prototype, an open subpath that has a stroke is a line, not a filled region.
      const fillable = fill.kind !== 'none' && (sub.closed || stroke.kind === 'none') && pts.length >= 3 && area(pts) > 0.5 && fillOp > 0.02;
      if (fillable) {
        out.push(prim('shape', pts, { role: fill.hex, smooth: geo.smooth, shade: fill.kind === 'gradient', seed: sd, opacity: fillOp >= 0.98 ? 1 : fillOp, id }));
      }
      // Stroke-only geometry (and strokes on open paths) are redrawn as house lines or tubes.
      if (stroke.kind !== 'none' && !fillable && op > 0.02) {
        if (sw >= THICK_STROKE) {
          const tpts = sub.closed ? [...pts, pts[0]!] : pts;
          out.push(prim('shape', tube(tpts, sw), { role: stroke.hex, seed: sd + 1, shade: stroke.kind === 'gradient', id: `${id}.stroke` }));
        } else {
          out.push(prim('line', pts, { closed: sub.closed, smooth: false, weight: 0.8, seed: sd + 1, id: `${id}.stroke` }));
        }
      }
    }
  };

  walk(root, rootM, { fill: 'black', stroke: 'none', strokeWidth: '1', fillOpacity: 1, color: 'black' }, 1);
  return out;
}
