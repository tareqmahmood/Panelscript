// Dev only: a stand-in Inker for checking Pencils output. Flat fills from a hard-coded palette,
// a 1.6px dark stroke, Catmull-Rom smoothing like the prototype. No wobble, no halftone.
import type { Pt } from '../../src/core/geom.ts';
import type { Prim } from '../../src/core/prim.ts';

export const DEBUG_PALETTE: Record<string, string> = {
  paper: '#fffdf8',
  ink: '#1b1a19',
  skin: '#fdf1e4',
  white: '#fffdf8',
  teal: '#2a9d8f',
  mustard: '#e2a42b',
  navy: '#2b3350',
  denim: '#9db8d6',
  brown: '#3a2c24',
  brown2: '#4a3528',
  dark: '#1b1a19',
  mouth: '#5a2121',
  blush: '#e86a6a',
  wood: '#e2b383',
};

function catmull(pts: readonly Pt[], closed: boolean, step = 2): Pt[] {
  const n = pts.length;
  if (n < 3) return [...pts];
  const out: Pt[] = [];
  const segs = closed ? n : n - 1;
  const at = (i: number) => pts[((i % n) + n) % n]!;
  for (let i = 0; i < segs; i++) {
    const p0 = closed || i > 0 ? at(i - 1) : pts[0]!;
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = closed || i + 2 < n ? at(i + 2) : p2;
    const m = Math.max(1, Math.floor(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let j = 0; j < m; j++) {
      const t = j / m;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (k: 0 | 1) =>
        0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  if (!closed) out.push(pts[n - 1]!);
  return out;
}

const fmt = (v: number) => (Math.round(v * 10) / 10).toString();
const d = (pts: readonly Pt[], closed: boolean) => 'M' + pts.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(' L') + (closed ? ' Z' : '');

export function debugInk(prims: readonly Prim[], pal: Record<string, string> = DEBUG_PALETTE, lw = 1.6): string {
  const out: string[] = [];
  for (const p of prims) {
    const dense = p.presampled || !p.smooth ? [...p.pts] : catmull(p.pts, p.closed);
    const col = p.role ? (p.role.startsWith('#') ? p.role : (pal[p.role] ?? '#ff00ff')) : pal.ink!;
    const op = p.opacity < 1 ? ` opacity="${fmt(p.opacity)}"` : '';
    const title = p.id ? `<title>${p.id}</title>` : '';
    if (p.kind === 'shape' || p.kind === 'fill') out.push(`<path d="${d(dense, true)}" fill="${col}"${op}>${title}</path>`);
    if (p.kind === 'shape' || p.kind === 'line')
      out.push(
        `<path d="${d(dense, p.closed)}" fill="none" stroke="${pal.ink}" stroke-width="${fmt(lw * p.weight)}" stroke-linejoin="round" stroke-linecap="round">${title}</path>`,
      );
    if (p.kind === 'ink') out.push(`<path d="${d(dense, true)}" fill="${pal.ink}">${title}</path>`);
  }
  return out.join('\n');
}

/** Scale and translate prims for a cell. */
export function placed(prims: readonly Prim[], x: number, y: number, k: number): Prim[] {
  return prims.map((p) => ({ ...p, pts: p.pts.map(([a, b]) => [x + a * k, y + b * k] as Pt) }));
}
