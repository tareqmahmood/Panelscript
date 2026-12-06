// Dev only: Inker test sheet. Fixed primitives in all five built-in styles -> out/inker-sheet.svg.
// Usage: node scripts/dev/inker-sheet.ts && node scripts/render.ts out/inker-sheet.svg
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Pt } from '../../src/core/geom.ts';
import { ellipsePts, rectPts, tube } from '../../src/core/geom.ts';
import type { Prim } from '../../src/core/prim.ts';
import { place, prim } from '../../src/core/prim.ts';
import { builtinStyles, createInkContext, ink, resolveStyle, svgToPrims } from '../../src/inker/index.ts';

export const MUG_SVG = `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="body" x1="0" x2="1">
      <stop offset="0" stop-color="#e74c3c"/><stop offset="1" stop-color="#922b21"/>
    </linearGradient>
  </defs>
  <path d="M34 22 C39 14 31 10 36 3" fill="none" stroke="#aaaaaa" stroke-width="2"/>
  <path d="M50 22 C55 14 47 10 52 3" fill="none" stroke="#aaaaaa" stroke-width="2"/>
  <path d="M70 42 C93 40 93 74 68 72" fill="none" stroke="#c0392b" stroke-width="8"/>
  <rect x="22" y="28" width="50" height="62" rx="7" fill="url(#body)" stroke="#7b241c" stroke-width="1"/>
  <ellipse cx="47" cy="30" rx="25" ry="5.5" fill="#4a2c1a"/>
  <path d="M35 50 L59 50 L56 70 L38 70 Z" fill="#fdfefe" opacity="0.9"/>
  <path d="M41 58 L53 58" stroke="#e74c3c" stroke-width="2"/>
</svg>`;

/** A limb study: shaded tubes (arm and leg), a hand and a shoe. */
function limbs(): Prim[] {
  return [
    prim('shape', tube([[60, 40], [62, 110], [64, 175]], 15), { role: 'navy', shade: true, seed: 11 }),
    prim('shape', tube([[95, 40], [100, 110], [98, 175]], 15), { role: 'navy', shade: true, seed: 12 }),
    prim('shape', ellipsePts(68, 180, 13, 7, 16), { role: 'dark', seed: 13 }),
    prim('shape', ellipsePts(102, 180, 13, 7, 16), { role: 'dark', seed: 14 }),
    prim('shape', tube([[120, 30], [150, 70], [125, 105]], 13), { role: 'teal', shade: true, seed: 15 }),
    prim('shape', ellipsePts(124, 110, 8, 8, 14), { role: 'skin', seed: 16 }),
  ];
}

/** A head: hair, skin ellipse, ink eyes, brows, nose, mouth and halftone blush. */
function head(): Prim[] {
  const c: Pt = [95, 105];
  return [
    prim('shape', ellipsePts(c[0] - 6, c[1] - 58, 24, 20, 20), { role: 'brown', shade: true, seed: 20 }),
    prim('shape', ellipsePts(c[0], c[1], 52, 50, 36), { role: 'skin', seed: 21 }),
    prim('shape', [...ellipsePts(c[0], c[1], 55, 52, 16, 165, 375), [c[0] + 50, c[1] - 2], [c[0] + 10, c[1] - 24], [c[0] - 30, c[1] - 18], [c[0] - 52, c[1] + 4]], { role: 'brown', shade: true, seed: 22 }),
    prim('ink', ellipsePts(c[0] - 18, c[1] + 6, 4, 6, 12), { seed: 23 }),
    prim('ink', ellipsePts(c[0] + 20, c[1] + 6, 4, 6, 12), { seed: 24 }),
    prim('line', [[c[0] - 28, c[1] - 10], [c[0] - 18, c[1] - 13], [c[0] - 9, c[1] - 11]], { closed: false, weight: 1.15, seed: 25 }),
    prim('line', [[c[0] + 10, c[1] - 11], [c[0] + 20, c[1] - 13], [c[0] + 30, c[1] - 10]], { closed: false, weight: 1.15, seed: 26 }),
    prim('line', [[c[0] + 3, c[1] + 12], [c[0] + 7, c[1] + 18], [c[0] + 1, c[1] + 20]], { closed: false, weight: 0.8, seed: 27 }),
    prim('line', [[c[0] - 10, c[1] + 28], [c[0] + 2, c[1] + 33], [c[0] + 14, c[1] + 28]], { closed: false, weight: 1.1, seed: 28 }),
    prim('fill', ellipsePts(c[0] - 28, c[1] + 18, 8, 4, 14), { role: 'blush', shade: true, opacity: 0.65, seed: 29 }),
    prim('fill', ellipsePts(c[0] + 30, c[1] + 18, 8, 4, 14), { role: 'blush', shade: true, opacity: 0.65, seed: 30 }),
  ];
}

function blob(cx: number, cy: number, rx: number, ry: number, role: string, seed: number): Prim {
  const pts: Pt[] = [];
  for (let i = 0; i < 42; i++) {
    const t = (2 * Math.PI * i) / 42;
    const k = 1 + 0.1 * Math.sin(7 * t);
    pts.push([cx + rx * k * Math.cos(t), cy + ry * k * Math.sin(t)]);
  }
  return prim('shape', pts, { role, shade: true, seed });
}

/** Open lines at several weights, a closed ring and a shaded blob. */
function lines(): Prim[] {
  const out: Prim[] = [];
  for (let i = 0; i < 5; i++) {
    const y = 30 + i * 22;
    out.push(prim('line', [[15, y], [60, y - 12], [110, y + 8], [170, y - 4]], { closed: false, weight: 0.6 + i * 0.25, seed: 40 + i }));
  }
  out.push(prim('line', ellipsePts(55, 170, 30, 22, 20), { seed: 46 }));
  out.push(prim('line', [[110, 150], [170, 150], [170, 195], [110, 195]], { smooth: false, seed: 47 }));
  return out;
}

/** The prototype's panel-one background (no characters): sky bands, sun, hills, tree, lamp, bench. */
function scenery(W: number, H: number): Prim[] {
  const G = 318;
  const bg: Prim[] = [
    prim('fill', rectPts(0, 0, W, 130), { role: 'sky3', smooth: false, shade: true, shadeDir: 'top' }),
    prim('fill', rectPts(0, 128, W, 90), { role: 'sky2', smooth: false, shade: true, shadeDir: 'top' }),
    prim('fill', rectPts(0, 216, W, G - 216), { role: 'sky1', smooth: false, shade: true, shadeDir: 'top' }),
    prim('shape', ellipsePts(700, 252, 42, 42, 36), { role: 'sun', weight: 0.7, seed: 1 }),
    prim('shape', [[-10, G + 5], [-10, 252], [150, 234], [330, 256], [520, 240], [760, 260], [970, 244], [970, G + 5]], { role: 'hill', weight: 0.7, shade: true, seed: 2 }),
    prim('shape', rectPts(-10, G, W + 20, H - G + 10), { role: 'ground', smooth: false, weight: 0.7, shade: true, seed: 3 }),
    prim('shape', tube([[880, G + 6], [874, 210], [888, 150]], 20), { role: 'trunk', weight: 0.7, seed: 4 }),
    blob(868, 120, 78, 62, 'leaf', 5),
    prim('shape', tube([[92, G + 4], [92, 118]], 7), { role: 'metal', weight: 0.7, seed: 6 }),
    prim('shape', [[78, 120], [106, 120], [100, 98], [84, 98]], { role: 'lamp', smooth: false, weight: 0.7, seed: 7 }),
    prim('shape', [[80, 98], [104, 98], [92, 88]], { role: 'metal', smooth: false, weight: 0.7, seed: 8 }),
  ];
  const seat = G - 52;
  const bx = 480;
  for (const s of [-1, 1]) bg.push(prim('shape', tube([[bx + s * 112, seat - 4], [bx + s * 112, seat - 72]], 6), { role: 'metal', weight: 0.8, seed: 10 + s }));
  bg.push(prim('shape', rectPts(bx - 128, seat - 70, 256, 11), { role: 'wood', smooth: false, weight: 0.8, shade: true, seed: 12 }));
  bg.push(prim('shape', rectPts(bx - 128, seat - 50, 256, 11), { role: 'wood', smooth: false, weight: 0.8, shade: true, seed: 13 }));
  for (const s of [-1, 1]) bg.push(prim('shape', tube([[bx + s * 104, seat + 4], [bx + s * 108, G + 3]], 7), { role: 'metal', weight: 0.8, seed: 14 + s }));
  bg.push(prim('shape', rectPts(bx - 132, seat - 2, 264, 10), { role: 'wood', smooth: false, weight: 0.8, shade: true, seed: 16 }));
  bg.push(prim('line', rectPts(3, 3, W - 6, H - 6), { smooth: false, weight: 1.5, seed: 40 }));
  return bg;
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const label = (x: number, y: number, s: string, size = 12, weight = 400): string =>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans,Arial,sans-serif" font-size="${size}" font-weight="${weight}" fill="#555">${esc(s)}</text>`;

export function buildSheet(): { svg: string; perStyle: Record<string, number> } {
  const W = 1000;
  const blockH = 600;
  const parts: string[] = [];
  const defs: string[] = [];
  const perStyle: Record<string, number> = {};
  const mug = svgToPrims(MUG_SVG, 900);
  Object.keys(builtinStyles).forEach((name, i) => {
    const st = resolveStyle(name);
    const ctx = createInkContext(`${name}-`);
    const y0 = i * blockH;
    const cells: [string, Prim[], number][] = [
      ['tubes + ellipses (shaded)', limbs(), 1],
      ['head: ink, lines, blush', head(), 1],
      ['open lines + closed', lines(), 1],
      ['blob (shaded)', [blob(95, 105, 75, 60, 'leaf', 50)], 1],
      ['MUG_SVG via svgToPrims', place(mug, 5, 5, 1.8), 1],
    ];
    const body: string[] = [label(20, y0 + 28, `${name}: ${st.description}`, 14, 700)];
    cells.forEach(([lab, prims], j) => {
      const x = 10 + j * 198;
      body.push(`<g transform="translate(${x} ${y0 + 40})">${ink(prims, st, ctx)}</g>`, label(x + 10, y0 + 250, lab));
    });
    const panel = `<g transform="translate(20 ${y0 + 262}) scale(0.9)"><clipPath id="${name}-panelclip"><rect width="960" height="360"/></clipPath><g clip-path="url(#${name}-panelclip)"><rect width="960" height="360" fill="${st.color.palette.paper}"/>${ink(scenery(960, 360), st, ctx)}</g></g>`;
    body.push(panel);
    const block = `<g>${body.join('\n')}</g>`;
    perStyle[name] = block.length + ctx.defs.join('').length;
    parts.push(block);
    defs.push(...ctx.defs);
  });
  const H = blockH * 5;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs.join('')}</defs><rect width="${W}" height="${H}" fill="#ffffff"/>${parts.join('\n')}</svg>`;
  return { svg, perStyle };
}

{
  const { svg, perStyle } = buildSheet();
  mkdirSync('out', { recursive: true });
  writeFileSync('out/inker-sheet.svg', svg);
  console.log(`wrote out/inker-sheet.svg: ${(svg.length / 1024).toFixed(1)} KB`, Object.fromEntries(Object.entries(perStyle).map(([k, v]) => [k, `${(v / 1024).toFixed(1)} KB`])));
}
