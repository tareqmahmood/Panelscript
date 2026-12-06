/**
 * Props: SVG drawings (built-in or written by Claude in a script) turned into house-style prims.
 *
 * Every prop goes through the Inker's safe importer (`svgToPrims`: no script, event handlers,
 * foreignObject, external hrefs or text), then is normalised to a unit drawing: height 1, origin
 * at the bottom centre, so placing it is a scale and a translate. Colours stay as hex and are
 * snapped to the panel's palette at ink time; gradients and big body shapes get the style's
 * shading, and strokes are redrawn at house weights, so a prop matches the set pieces around it.
 */
import type { Pt } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { seedOf } from '../core/prng.ts';
import { svgToPrims } from '../inker/svg-import.ts';
import { BUILTIN_PROPS } from './library.ts';

export { BUILTIN_PROPS, BUILTIN_PROP_NAMES } from './library.ts';
export type { BuiltinProp } from './library.ts';

/** World units per head height of an average character (head radius 24). Prop heights are in heads. */
export const HEAD_UNITS = 48;
/** Default natural height (in heads) of a script prop that gives none. */
export const DEFAULT_PROP_HEIGHT = 0.6;

export interface PropView {
  /** Unit drawing: height 1, x centred on 0, y from -1 (top) to 0 (bottom). */
  prims: Prim[];
  /** Width / height. */
  aspect: number;
  /** Where the hand holds it, in unit coordinates. */
  grip: Pt;
  /** Unit y of the bottom of the part that must clear the holder's head (balloon, umbrella). */
  over?: number;
}

export interface PropAsset {
  id: string;
  source: 'builtin' | 'script';
  /** Natural height in head heights. */
  height: number;
  front: PropView;
  side?: PropView;
}

export interface PropSource {
  id: string;
  svg: string;
  view?: 'front' | 'side';
  height?: number;
  /** Grip in the drawing's viewBox units. */
  grip?: [number, number];
}

function viewBoxOrigin(svg: string): Pt {
  const m = /<svg\b[^>]*\bviewBox\s*=\s*["']\s*([-+\d.eE]+)[\s,]+([-+\d.eE]+)/i.exec(svg);
  if (!m) return [0, 0];
  const x = Number(m[1]);
  const y = Number(m[2]);
  return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0];
}

const polyArea = (pts: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a / 2);
};

/**
 * Import one drawing and normalise it. Throws SvgImportError (with the SVG line) for unsafe or
 * unsupported markup, and a plain Error when there is nothing to draw.
 */
export function loadPropView(id: string, svg: string, grip?: readonly [number, number], over?: number): PropView {
  const raw = svgToPrims(svg, seedOf('prop', id));
  if (!raw.length) throw new Error(`prop '${id}' has no visible shapes (fill or stroke something)`);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of raw)
    for (const [x, y] of p.pts) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  const h = Math.max(y1 - y0, 1e-6);
  const w = Math.max(x1 - x0, 1e-6);
  const cx = (x0 + x1) / 2;
  const n = (p: Pt): Pt => [(p[0] - cx) / h, (p[1] - y1) / h];
  const box = w * h;
  const areas = raw.map((p) => (p.kind === 'shape' && p.opacity >= 0.98 ? polyArea(p.pts) : 0));
  const largest = Math.max(...areas);
  const prims = raw.map((p, i): Prim => {
    // the body (the largest shape, and any other big one) takes the style's shading, like the set pieces do
    const big = areas[i]! > 0 && (areas[i] === largest || areas[i]! >= 0.18 * box);
    return { ...p, pts: p.pts.map(n), shade: p.shade || big, id: `prop.${id}.${i}` };
  });
  const o = viewBoxOrigin(svg);
  const g: Pt = grip ? n([grip[0] - o[0], grip[1] - o[1]]) : [0, -0.4];
  const view: PropView = { prims, aspect: w / h, grip: g };
  if (over !== undefined) view.over = n([0, over - o[1]])[1];
  return view;
}

/** A built-in prop as an asset (cached: built-ins never change). */
const builtinCache = new Map<string, PropAsset>();
export function builtinProp(id: string): PropAsset | undefined {
  const b = BUILTIN_PROPS[id];
  if (!b) return undefined;
  let a = builtinCache.get(id);
  if (!a) {
    a = { id, source: 'builtin', height: b.height, front: loadPropView(id, b.svg, b.grip, b.over) };
    if (b.side) a.side = loadPropView(`${id}.side`, b.side, b.grip, b.over);
    builtinCache.set(id, a);
  }
  return a;
}

/**
 * Every prop a script can use: built-ins, overridden or extended by the script's definitions.
 * Import problems become warnings (the parser normally reports them first, with line numbers).
 */
export function propBook(defs: readonly PropSource[]): { props: Map<string, PropAsset>; warnings: string[] } {
  const warnings: string[] = [];
  const props = new Map<string, PropAsset>();
  const byId = new Map<string, PropSource[]>();
  for (const d of defs) byId.set(d.id, [...(byId.get(d.id) ?? []), d]);
  for (const [id, list] of byId) {
    const front = list.find((d) => (d.view ?? 'front') === 'front');
    const side = list.find((d) => d.view === 'side');
    const base = builtinProp(id);
    try {
      const height = front?.height ?? side?.height ?? base?.height ?? DEFAULT_PROP_HEIGHT;
      const fv = front ? loadPropView(id, front.svg, front.grip) : base?.front;
      let sv = side ? loadPropView(`${id}.side`, side.svg, side.grip) : front ? undefined : base?.side;
      // a side drawing with no grip of its own is held at the front's grip height, centred
      if (sv && side && !side.grip && fv) sv = { ...sv, grip: [0, fv.grip[1]] };
      if (!fv && sv) props.set(id, { id, source: 'script', height, front: sv, side: sv });
      else if (fv) props.set(id, { id, source: 'script', height, front: fv, ...(sv ? { side: sv } : {}) });
    } catch (e) {
      warnings.push(`prop '${id}': ${e instanceof Error ? e.message : String(e)}; not drawn`);
    }
  }
  return { props, warnings };
}

export interface PlaceOptions {
  /** Panel point the anchor goes to. */
  at: Pt;
  /** 'grip': the hand point; 'base': the bottom centre (standing on a surface). */
  anchor: 'grip' | 'base';
  /** Height in panel px. */
  height: number;
  mirror?: boolean;
  /** Lean in degrees about the anchor; positive leans the top to the right. */
  tilt?: number;
  /** Line weight multiplier for every stroke. */
  weight: number;
  /** Id prefix for the prims (debugging, tests). */
  id: string;
  depth?: number;
}

/** Place a unit drawing in the panel. Details too small to read at this size are dropped. */
export function placeProp(view: PropView, o: PlaceOptions): Prim[] {
  const k = o.height;
  const sx = o.mirror ? -1 : 1;
  const t = ((o.tilt ?? 0) * Math.PI) / 180;
  const cs = Math.cos(t);
  const sn = Math.sin(t);
  const ax = o.anchor === 'grip' ? view.grip[0] : 0;
  const ay = o.anchor === 'grip' ? view.grip[1] : 0;
  const out: Prim[] = [];
  view.prims.forEach((p, i) => {
    let ex0 = Infinity, ex1 = -Infinity, ey0 = Infinity, ey1 = -Infinity;
    for (const [x, y] of p.pts) {
      ex0 = Math.min(ex0, x);
      ex1 = Math.max(ex1, x);
      ey0 = Math.min(ey0, y);
      ey1 = Math.max(ey1, y);
    }
    const extent = Math.max(ex1 - ex0, ey1 - ey0) * k;
    if (extent < 2.2) return;
    if (p.kind === 'line' && k < 16) return;
    const pts = p.pts.map(([x, y]): Pt => {
      const dx = sx * (x - ax) * k;
      const dy = (y - ay) * k;
      return [o.at[0] + dx * cs - dy * sn, o.at[1] + dx * sn + dy * cs];
    });
    out.push({ ...p, pts, weight: p.weight * o.weight, id: `${o.id}.${i}`, ...(o.depth !== undefined ? { depth: o.depth } : {}) });
  });
  return out;
}

/** Panel box of placed prims. */
export function primsBox(prims: readonly Prim[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of prims)
    for (const [x, y] of p.pts) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (!Number.isFinite(x0)) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
