// Dev only: Pencils + real Inker turnaround sheet -> out/turnaround-<style>.svg
// Usage: node scripts/dev/turnaround-inked.ts [style]   (default: hybrid)
import { mkdirSync, writeFileSync } from 'node:fs';
import { place } from '../../src/core/prim.ts';
import type { Prim } from '../../src/core/prim.ts';
import { buildCharacter, MIA, REX, VIEW_NAMES } from '../../src/pencils/index.ts';
import type { BuildOptions, CharacterSpec } from '../../src/pencils/index.ts';
import { createInkContext, ink, resolveStyle, DEFAULT_STYLE } from '../../src/inker/index.ts';

const styleName = process.argv[2] ?? DEFAULT_STYLE;
const style = resolveStyle(styleName);
const ctx = createInkContext(`t${styleName}`);
const W = 1160;
const parts: string[] = [];
let y = 16;

const label = (x: number, yy: number, t: string) =>
  `<text x="${x}" y="${yy}" font-family="sans-serif" font-size="11" fill="#777" text-anchor="middle">${t}</text>`;
const heading = (t: string) => {
  parts.push(`<text x="20" y="${y + 14}" font-family="sans-serif" font-size="15" font-weight="700" fill="#222">${t}</text>`);
  y += 24;
};
const groundLine = (x0: number, x1: number, gy: number): Prim => ({
  kind: 'line', pts: [[x0, gy], [x1, gy]], closed: false, smooth: false, weight: 0.5, shade: false,
  shadeDir: 'br', opacity: 1, seed: 7, presampled: false,
});

function cell(x: number, w: number, h: number, spec: CharacterSpec, opts: BuildOptions, k: number, lab: string, head = false) {
  const full: BuildOptions = { eyes: style.face.eyes, limbScale: style.figure.limbScale, ...opts };
  const { prims, anchors } = buildCharacter(spec, full);
  const cx = x + w / 2;
  let body: string;
  if (head) {
    const hk = 2.3;
    const ox = cx - anchors.head.cx * hk;
    const oy = y + h / 2 - anchors.head.cy * hk + 6;
    body = ink(place(prims, ox, oy, hk), style, ctx);
  } else {
    const g = y + h - 12;
    body = ink([groundLine(x + 8, x + w - 8, g), ...place(prims, cx, g, k)], style, ctx);
  }
  parts.push(`<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${body}</svg>`);
  parts.push(label(cx, y + h + 12, lab));
}

for (const [spec, k] of [[MIA, 1.3], [REX, 1.1]] as const) {
  heading(`${spec.id}: all 8 views`);
  VIEW_NAMES.forEach((v, i) => cell(20 + i * 140, 140, 240, spec, { view: v }, k, v));
  y += 262;
}

const POSES: [string, BuildOptions][] = [
  ['sitting, slumped, tired', { poses: ['sitting', 'slumped'], seatY: -40, emotions: [['tired', 0.8]] }],
  ['pointing, smug', { poses: ['standing', 'pointing'], target: [95, -105], emotions: [['smug', 1]] }],
  ['arms crossed, annoyed', { poses: ['arms crossed'], emotions: [['annoyed', 1]] }],
  ['waving, joyful', { poses: ['waving'], emotions: [['joyful', 1]] }],
  ['arms raised, joyful', { poses: ['arms raised'], emotions: [['joyful', 1]] }],
  ['shrugging', { poses: ['shrugging'], emotions: [['amused', 0.5]] }],
];
for (const view of ['facing right', 'profile right'] as const) {
  heading(`mia: poses, ${view}`);
  POSES.forEach(([lab, o], i) => cell(20 + i * 185, 185, 240, MIA, { ...o, view }, 1.25, lab));
  y += 262;
}

const EMO: [string, [string, number][]][] = [
  ['neutral', [['neutral', 1]]], ['tired', [['tired', 1]]], ['smug', [['smug', 1]]],
  ['horrified .6 amused .4', [['horrified', 0.6], ['amused', 0.4]]], ['joyful', [['joyful', 1]]],
  ['worried', [['worried', 1]]], ['annoyed', [['annoyed', 1]]], ['surprised', [['surprised', 1]]],
];
for (const [spec, view] of [[MIA, 'facing right'], [MIA, 'profile right'], [REX, 'facing left']] as const) {
  heading(`${spec.id}: expressions, ${view}`);
  EMO.forEach(([lab, em], i) => cell(20 + i * 140, 140, 150, spec, { view, emotions: em }, 1, lab, true));
  y += 172;
}

const H = y + 10;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${ctx.defs.join('')}</defs><rect width="${W}" height="${H}" fill="${style.color.palette.paper}"/>${parts.join('\n')}</svg>`;
mkdirSync('out', { recursive: true });
writeFileSync(`out/turnaround-${styleName}.svg`, svg);
console.log(`wrote out/turnaround-${styleName}.svg (${Math.round(svg.length / 1024)} KB)`);
