// Dev only: Pencils turnaround sheet -> out/turnaround.svg (render with node scripts/render.ts).
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Pt } from '../../src/core/geom.ts';
import { rectPts } from '../../src/core/geom.ts';
import { prim } from '../../src/core/prim.ts';
import { buildCharacter, MIA, REX, VIEW_NAMES } from '../../src/pencils/index.ts';
import type { BuildOptions, CharacterSpec } from '../../src/pencils/index.ts';
import { debugInk, placed } from './debug-ink.ts';

const parts: string[] = [];
let y = 20;
const W = 1160;
const label = (x: number, yy: number, t: string, size = 11) =>
  `<text x="${x}" y="${yy}" font-family="sans-serif" font-size="${size}" fill="#666" text-anchor="middle">${t}</text>`;
const heading = (t: string) => {
  parts.push(`<text x="20" y="${y + 14}" font-family="sans-serif" font-size="15" font-weight="700" fill="#222">${t}</text>`);
  y += 22;
};

function figureCell(x: number, w: number, h: number, spec: CharacterSpec, opts: BuildOptions, k: number, lab: string, extra = '') {
  const g = h - 14;
  const cx = x + w / 2;
  const { prims } = buildCharacter(spec, opts);
  let body = `<line x1="${x + 6}" y1="${y + g}" x2="${x + w - 6}" y2="${y + g}" stroke="#bbb"/>`;
  if (opts.poses?.includes('sitting')) {
    const s = Math.abs(opts.seatY ?? 0) || 0;
    const seat = s ? s : 0;
    if (seat) body += debugInk([prim('shape', rectPts(cx - 26, y + g - seat * k, 52, seat * k), { role: 'wood', smooth: false })]);
  }
  body += extra;
  body += debugInk(placed(prims, cx, y + g, k));
  if (opts.target) {
    const [tx, ty] = [cx + opts.target[0] * k, y + g + opts.target[1] * k];
    body += `<path d="M${tx - 5} ${ty - 5}L${tx + 5} ${ty + 5}M${tx - 5} ${ty + 5}L${tx + 5} ${ty - 5}" stroke="#d1495b" stroke-width="2"/>`;
  }
  parts.push(`<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${x} ${y} ${w} ${h}">${body}</svg>`);
  parts.push(label(cx, y + h + 10, lab));
}

// (a), (b): turnarounds
for (const [spec, k] of [[MIA, 1.3], [REX, 1.1]] as const) {
  heading(`${spec.id} standing, 8 views`);
  VIEW_NAMES.forEach((v, i) => figureCell(20 + i * 140, 140, 240, spec, { view: v }, k, v));
  y += 262;
}

// (c): poses in 3/4 and profile
const POSES: [string, BuildOptions][] = [
  ['sitting', { poses: ['sitting'], seatY: -40 }],
  ['sitting, slumped, tired', { poses: ['sitting', 'slumped'], seatY: -40, emotions: [['tired', 0.8]] }],
  ['pointing at x', { poses: ['standing', 'pointing'], target: [95, -105], emotions: [['smug', 1]] }],
  ['arms crossed, annoyed', { poses: ['arms crossed'], emotions: [['annoyed', 1]] }],
  ['waving, joyful', { poses: ['waving'], emotions: [['joyful', 1]] }],
  ['arms raised, joyful', { poses: ['arms raised'], emotions: [['joyful', 1]] }],
  ['shrugging', { poses: ['shrugging'], emotions: [['amused', 0.5]] }],
];
for (const [spec, view, k] of [[MIA, 'facing right', 1.25], [MIA, 'profile right', 1.25], [MIA, 'front', 1.25], [MIA, 'back right', 1.25], [REX, 'facing left', 1.0]] as const) {
  heading(`${spec.id} poses, ${view}`);
  POSES.forEach(([lab, o], i) => {
    const t = o.target && view === 'facing left' ? ([-o.target[0], o.target[1]] as const) : o.target;
    figureCell(20 + i * 160, 160, 240, spec, { ...o, target: t, view }, k, lab);
  });
  y += 262;
}

// (d): head close-ups
const EMO: [string, [string, number][]][] = [
  ['neutral', [['neutral', 1]]],
  ['tired', [['tired', 1]]],
  ['smug', [['smug', 1]]],
  ['horrified .6 amused .4', [['horrified', 0.6], ['amused', 0.4]]],
  ['joyful', [['joyful', 1]]],
  ['worried', [['worried', 1]]],
  ['annoyed', [['annoyed', 1]]],
  ['surprised', [['surprised', 1]]],
];
for (const [spec, view, eyes] of [[MIA, 'front', 'dot'], [MIA, 'facing right', 'dot'], [MIA, 'profile right', 'dot'], [REX, 'facing left', 'dot'], [REX, 'profile left', 'dot'], [MIA, 'facing right', 'oval'], [REX, 'profile right', 'oval']] as const) {
  heading(`${spec.id} heads, ${view}${eyes === 'oval' ? ', oval eyes' : ''}`);
  EMO.forEach(([lab, em], i) => {
    const x = 20 + i * 140;
    const { prims, anchors } = buildCharacter(spec, { view, emotions: em, eyes });
    const k = 1.85;
    const s = 130;
    const ox = x + s / 2 - anchors.head.cx * k;
    const oy = y + s / 2 + 8 - anchors.head.cy * k;
    let body = debugInk(placed(prims, ox, oy, k));
    const m = anchors.mouth;
    body += `<circle cx="${ox + m[0] * k}" cy="${oy + m[1] * k}" r="2" fill="${anchors.mouthVisible ? '#e00' : '#00e'}"/>`;
    if (anchors.faceBox) {
      const b = anchors.faceBox;
      body += `<rect x="${ox + b.x * k}" y="${oy + b.y * k}" width="${b.w * k}" height="${b.h * k}" fill="none" stroke="#0a0" stroke-dasharray="3 3"/>`;
    }
    parts.push(`<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="${x} ${y} ${s} ${s}">${body}</svg>`);
    parts.push(label(x + s / 2, y + s + 12, lab));
  });
  y += 160;
}

// (e): the bench panel, no views given (auto-facing)
heading('panel 1: mia (sitting, slumped, tired .8), rex (sitting, pointing at mia, smug); no views given');
{
  const PW = 640;
  const PH = 300;
  const G = y + PH - 30;
  const k = 1.3;
  const seat = 40;
  const mx = 20 + 240;
  const rx = 20 + 420;
  const rexGuess: Pt = [(rx - mx) / k, -150];
  const mia = buildCharacter(MIA, { poses: ['sitting', 'slumped'], emotions: [['tired', 0.8]], seatY: -seat, lookAt: rexGuess });
  const mh = mia.anchors.head;
  const tgt: Pt = [(mx + mh.cx * k - rx) / k, mh.cy];
  const rex = buildCharacter(REX, { poses: ['sitting', 'pointing'], emotions: [['smug', 1]], seatY: -seat, target: tgt });
  let body = `<rect x="20" y="${y}" width="${PW}" height="${PH}" fill="#fffdf8" stroke="#222" stroke-width="2"/>`;
  body += `<line x1="20" y1="${G}" x2="${20 + PW}" y2="${G}" stroke="#999"/>`;
  const bench = [
    prim('shape', rectPts(mx - 60, G - (seat + 34) * k, 300, 9), { role: 'wood', smooth: false }),
    prim('shape', rectPts(mx - 60, G - (seat + 18) * k, 300, 9), { role: 'wood', smooth: false }),
    prim('shape', rectPts(mx - 64, G - seat * k, 308, 9), { role: 'wood', smooth: false }),
  ];
  body += debugInk(bench);
  body += debugInk(placed(mia.prims, mx, G, k));
  body += debugInk(placed(rex.prims, rx, G, k));
  parts.push(body);
  y += PH + 20;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}"><rect width="${W}" height="${y}" fill="#fff"/>${parts.join('\n')}</svg>`;
mkdirSync('out', { recursive: true });
writeFileSync('out/turnaround.svg', svg);
console.log('wrote out/turnaround.svg');
