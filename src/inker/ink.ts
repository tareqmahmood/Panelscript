import type { Pt } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { colorOf, darken } from './color.ts';
import type { InkContext } from './context.ts';
import { bbox, flatScreen, rampHalftone } from './halftone.ts';
import type { ResolvedStyle } from './style-types.ts';
import { brushClosed, brushOpen, catmull, fmt, linear, pathD, wobble } from './stroke.ts';

/** Resample a prim's points the way the style draws them, then apply its seeded wobble. */
export function densePoints(p: Prim, style: ResolvedStyle): Pt[] {
  const amp = style.line.wobble * (p.kind === 'ink' ? 0.8 : 1);
  if (p.presampled) return wobble(p.pts, amp, style.line.wobbleFreq, p.seed, p.closed);
  // Straight edges drawn with an even pen and no wobble need no extra points.
  if (!p.smooth && amp === 0 && style.line.tool === 'pen') return p.pts.slice();
  // Sample about every 3px (wobble and brush swell are much slower than that); small shapes get
  // finer steps so tiny eyes and buttons stay round.
  let total = 0;
  for (let i = 1; i < p.pts.length + (p.closed ? 1 : 0); i++) {
    const a = p.pts[i - 1]!;
    const b = p.pts[i % p.pts.length]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const step = Math.max(1, Math.min(3, total / 24));
  const pts = p.smooth ? catmull(p.pts, p.closed, step) : linear(p.pts, p.closed, step);
  return wobble(pts, amp, style.line.wobbleFreq, p.seed, p.closed);
}

const opacityAttr = (o: number): string => (o < 1 ? ` fill-opacity="${Math.round(Math.max(0, o) * 100) / 100}"` : '');

/**
 * The Inker: render style-agnostic primitives as an SVG fragment in the given style.
 * Defs (clip paths, halftone patterns) are pushed to `ctx.defs`; the caller places them in <defs>.
 * Output is deterministic: same prims, style and context state give a byte-identical string.
 */
export function ink(prims: readonly Prim[], style: ResolvedStyle, ctx: InkContext): string {
  const out: string[] = [];
  const inkCol = style.color.palette.ink;
  const halftone = style.shading.method === 'halftone';
  const [mx, my] = style.print.misregistration;
  const misreg = mx !== 0 || my !== 0;
  const brush = style.line.tool === 'brush';

  for (const p of prims) {
    if (p.pts.length < 2 || p.opacity <= 0) continue;
    const dense = densePoints(p, style);
    const k = p.kind;
    const lw = style.line.weight * p.weight;
    const canFill = dense.length >= 3;

    if (k === 'ink') {
      if (canFill) out.push(`<path d="${pathD(dense, true)}" fill="${inkCol}"${opacityAttr(p.opacity)}/>`);
      continue;
    }

    const shade = (pts: readonly Pt[], col: string): string => {
      const b = bbox(pts);
      return rampHalftone(ctx, pts, p.shadeDir, {
        color: darken(col, style.shading.darken),
        spacing: style.shading.spacing * (b.x1 - b.x0 > 150 ? 1.8 : 1),
        start: style.shading.start,
        levels: style.shading.levels,
        screen: style.shading.screen,
      });
    };

    if (k === 'fill') {
      if (!canFill) continue;
      const col = colorOf(p.role, style);
      const paint = halftone && p.shade ? `url(#${flatScreen(ctx, col, style.shading.fillSpacing, style.shading.screen)})` : col;
      const el = `<path d="${pathD(dense, true)}" fill="${paint}"${opacityAttr(p.opacity)}/>`;
      out.push(misreg && !(halftone && p.shade) ? `<g transform="translate(${fmt(mx)} ${fmt(my)})">${el}</g>` : el);
      continue;
    }

    const shaded = halftone && p.shade;
    if (k === 'shape' && canFill) {
      const col = colorOf(p.role, style);
      const b = bbox(dense);
      if (brush && p.closed && !misreg && p.opacity >= 1 && Math.min(b.x1 - b.x0, b.y1 - b.y0) > 4 * lw) {
        // Brush shape in two rings: solid ink out to the outer edge, colour over the inner area.
        // Same picture as fill + evenodd ring, with one less copy of the outline.
        const [o, i] = brushClosed(dense, lw * 1.35, style.line.contrast, p.seed);
        const inner = i.slice().reverse();
        out.push(`<path d="${pathD(o, true)}" fill="${inkCol}"/>`, `<path d="${pathD(inner, true)}" fill="${col}"/>${shaded ? shade(inner, col) : ''}`);
        continue;
      }
      const d = pathD(dense, true);
      if (!shaded && !brush && !misreg && p.opacity >= 1) {
        // Pen style without plate offset: one element carries fill and outline.
        out.push(`<path d="${d}" fill="${col}" stroke="${inkCol}" stroke-width="${fmt(lw)}" stroke-linejoin="round"/>`);
        continue;
      }
      const fill = `<path d="${d}" fill="${col}"${opacityAttr(p.opacity)}/>${shaded ? shade(dense, col) : ''}`;
      out.push(misreg ? `<g transform="translate(${fmt(mx)} ${fmt(my)})">${fill}</g>` : fill);
    }

    // Outline (shape or line).
    if (brush) {
      let d: string;
      if (p.closed && canFill) {
        const [o, i] = brushClosed(dense, lw * 1.35, style.line.contrast, p.seed);
        d = `${pathD(o, true)}${pathD(i, true)}`;
      } else {
        d = pathD(brushOpen(dense, lw * 1.45, style.line.taper, p.seed), true);
      }
      out.push(`<path d="${d}" fill="${inkCol}" fill-rule="evenodd"/>`);
    } else {
      out.push(
        `<path d="${pathD(dense, p.closed)}" fill="none" stroke="${inkCol}" stroke-width="${fmt(lw)}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
  }
  return out.join('\n');
}
