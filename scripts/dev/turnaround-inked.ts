// Dev only: Pencils + real Inker turnaround sheet -> out/turnaround-<style>.svg
// Usage: node scripts/dev/turnaround-inked.ts [style]   (default: hybrid)
import { mkdirSync, writeFileSync } from 'node:fs';
import { place } from '../../src/core/prim.ts';
import type { Prim } from '../../src/core/prim.ts';
import { buildCharacter, CAST, CAT_POSE_NAMES, DEFAULT_CAT, DEFAULT_ROBOT, MIA, REX, VIEW_NAMES } from '../../src/pencils/index.ts';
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

function cell(x: number, w: number, h: number, spec: CharacterSpec, opts: BuildOptions, k: number, lab: string, head = false, hk = 2.3) {
  const full: BuildOptions = { eyes: style.face.eyes, limbScale: style.figure.limbScale, ...opts };
  const { prims, anchors } = buildCharacter(spec, full);
  const cx = x + w / 2;
  let body: string;
  if (head) {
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
  ['running, scared', { poses: ['running'], emotions: [['scared', 1]] }],
  ['crouched, curious', { poses: ['standing', 'crouched'], emotions: [['curious', 1]] }],
  ['facepalm, embarrassed', { poses: ['facepalm'], emotions: [['embarrassed', 1]] }],
  ['typing, worried', { poses: ['sitting', 'typing'], seatY: -40, emotions: [['worried', 1]] }],
  ['thinking', { poses: ['thinking'], emotions: [['curious', 0.5]] }],
  ['hands on hips, annoyed', { poses: ['hands on hips'], emotions: [['annoyed', 0.8]] }],
  ['leaning, smug', { poses: ['standing', 'leaning'], emotions: [['smug', 0.7]] }],
];
for (const view of ['front', 'facing right', 'profile right'] as const) {
  heading(`mia: poses, ${view}`);
  POSES.slice(0, 7).forEach(([lab, o], i) => cell(20 + i * 160, 160, 240, MIA, { ...o, view }, 1.25, lab));
  y += 262;
  POSES.slice(7).forEach(([lab, o], i) => cell(20 + i * 160, 160, 240, MIA, { ...o, view }, 1.25, lab));
  y += 262;
}

const EMO: [string, [string, number][]][] = [
  ['neutral', [['neutral', 1]]], ['tired', [['tired', 1]]], ['smug', [['smug', 1]]], ['horrified', [['horrified', 1]]],
  ['horr .6 amused .4', [['horrified', 0.6], ['amused', 0.4]]], ['joyful', [['joyful', 1]]], ['worried', [['worried', 1]]],
  ['annoyed', [['annoyed', 1]]], ['surprised', [['surprised', 1]]], ['scared', [['scared', 1]]], ['sad', [['sad', 1]]],
  ['embarrassed', [['embarrassed', 1]]], ['curious', [['curious', 1]]],
];
for (const [spec, view] of [[MIA, 'front'], [MIA, 'facing right'], [MIA, 'profile right'], [REX, 'facing left'], [CAST.amara!, 'facing right']] as const) {
  heading(`${spec.id}: expressions, ${view}`);
  EMO.forEach(([lab, em], i) => cell(20 + i * 86, 86, 96, spec, { view, emotions: em }, 1, lab, true, 1.5));
  y += 118;
}
heading('rex: horrified 0.7, worried 0.3 (all-green, last panel)');
(['front', 'facing left', 'profile left'] as const).forEach((view, i) =>
  cell(20 + i * 120, 120, 110, REX, { view, poses: ['sitting', 'slumped'], emotions: [['horrified', 0.7], ['worried', 0.3]] }, 1, view, true, 1.6),
);
y += 132;

const LINEUP = ['mia', 'rex', 'amara', 'kenji', 'priya', 'diego', 'noor', 'sam', 'grace', 'zuri', 'arjun'];
for (const view of ['front', 'facing right', 'profile right', 'back right'] as const) {
  heading(`cast line-up: ${view}`);
  LINEUP.forEach((id, i) => cell(20 + i * 102, 102, 220, CAST[id]!, { view }, 1.05, id));
  y += 242;
}

// ---- milestone 7: cats and robots
const PIP: CharacterSpec = { id: 'pip', rig: 'cat', colors: {}, cat: { ...DEFAULT_CAT, fur: 'mustard', pattern: 'tabby', stripe: 'hair-auburn' } };
const BOLT: CharacterSpec = { id: 'bolt', rig: 'robot', build: 'tall', colors: { top: 'teal', accent: 'red' }, robot: { ...DEFAULT_ROBOT, eyes: 'visor' } };
const DOT: CharacterSpec = { id: 'dot', rig: 'robot', build: 'short', colors: { top: 'mustard', accent: 'red' }, robot: { ...DEFAULT_ROBOT, head: 'round', eyes: 'led', wheels: true } };
heading('pip (cat): all 8 views, standing');
VIEW_NAMES.forEach((v, i) => cell(20 + i * 140, 140, 150, PIP, { view: v, poses: ['standing'] }, 1.5, v));
y += 172;
for (const view of ['profile right', 'facing right', 'front'] as const) {
  heading(`pip: poses, ${view}`);
  const ps = [...CAT_POSE_NAMES.filter((n) => n !== 'tail up').map((n) => [n]), ['sitting', 'tail up'], ['standing', 'pointing']];
  ps.forEach((p, i) => cell(20 + i * 128, 128, 150, PIP, { view, poses: p }, 1.3, p.join(', ').replace('pointing', 'paw up')));
  y += 172;
}
const CAT_EMO = ['neutral', 'joyful', 'annoyed', 'scared', 'horrified', 'surprised', 'curious', 'unimpressed', 'sad', 'tired', 'embarrassed', 'smug', 'amused'];
for (const view of ['front', 'facing right', 'profile right'] as const) {
  heading(`pip: expressions, ${view}`);
  CAT_EMO.forEach((e, i) => cell(20 + i * 86, 86, 96, PIP, { view, poses: ['sitting'], emotions: [[e, 1]] }, 1, e, true, 2.2));
  y += 118;
}
const COATS: [string, Partial<typeof DEFAULT_CAT>][] = [
  ['grey', {}], ['black', { fur: 'hair-black', eyeColor: 'sun' }], ['white', { fur: 'white', eyeColor: 'hair-blue' }],
  ['brown tabby', { fur: 'hair-brown', stripe: 'hair-dark-brown', pattern: 'tabby', eyeColor: 'mustard' }],
  ['calico', { fur: 'white', pattern: 'calico', eyeColor: 'mustard' }], ['tuxedo', { fur: 'hair-black', pattern: 'tuxedo', eyeColor: 'sun' }],
  ['fluffy white', { fur: 'white', fluffy: true }], ['chonky ginger', { fur: 'mustard', chonky: true }], ['kitten tabby', { kitten: true, pattern: 'tabby' }],
];
heading('cat coats and builds, facing right');
COATS.forEach(([lab, o], i) => cell(20 + i * 128, 128, 150, { ...PIP, cat: { ...DEFAULT_CAT, ...o } }, { view: 'facing right', poses: ['sitting'] }, 1.3, lab));
y += 172;
for (const spec of [BOLT, DOT]) {
  heading(`${spec.id} (robot${spec.robot!.wheels ? ', wheels' : ''}): all 8 views`);
  VIEW_NAMES.forEach((v, i) => cell(20 + i * 140, 140, 240, spec, { view: v }, 1.1, v));
  y += 262;
}
const BOT_POSES: [string, BuildOptions][] = [
  ['waving, joyful', { poses: ['standing', 'waving'], emotions: [['joyful', 1]] }],
  ['pointing, curious', { poses: ['standing', 'pointing'], target: [95, -105], emotions: [['curious', 1]] }],
  ['holding 1', { poses: ['standing'], hold: 1 }],
  ['holding 2', { poses: ['standing'], hold: 2 }],
  ['sitting, tired', { poses: ['sitting'], seatY: -40, emotions: [['tired', 1]] }],
  ['crouched, horrified', { poses: ['crouched'], emotions: [['horrified', 1]] }],
  ['thinking (spinner)', { poses: ['standing', 'thinking'] }],
];
for (const view of ['front', 'facing right', 'profile right'] as const) {
  heading(`bolt: poses, ${view}`);
  BOT_POSES.forEach(([lab, o], i) => cell(20 + i * 160, 160, 240, BOLT, { ...o, view }, 1.1, lab));
  y += 262;
}
for (const [spec, view] of [[BOLT, 'front'], [BOLT, 'facing right'], [DOT, 'front']] as const) {
  heading(`${spec.id}: screen expressions, ${view}`);
  CAT_EMO.forEach((e, i) => cell(20 + i * 86, 86, 96, spec, { view, emotions: [[e, 1]] }, 1, e, true, 1.4));
  y += 118;
}

const H = y + 10;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${ctx.defs.join('')}</defs><rect width="${W}" height="${H}" fill="${style.color.palette.paper}"/>${parts.join('\n')}</svg>`;
mkdirSync('out', { recursive: true });
writeFileSync(`out/turnaround-${styleName}.svg`, svg);
console.log(`wrote out/turnaround-${styleName}.svg (${Math.round(svg.length / 1024)} KB)`);
