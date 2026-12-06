// Dev only: Letterer proof sheet. Fake speakers (face boxes as light rectangles, mouths as dots)
// lettered and inked in the hybrid and clean styles -> out/letterer-sheet.svg.
// Usage: node scripts/dev/letterer-sheet.ts [filter] && node scripts/render.ts out/letterer-sheet.svg
// Timing: node scripts/dev/letterer-sheet.ts --bench
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Pt } from '../../src/core/geom.ts';
import { createInkContext, ink, resolveStyle } from '../../src/inker/index.ts';
import type { BalloonRequest, LetterInput, Speaker } from '../../src/letterer/index.ts';
import { letter } from '../../src/letterer/index.ts';

export interface Case {
  name: string;
  w: number;
  h: number;
  speakers: Speaker[];
  requests: Omit<BalloonRequest, 'order'>[];
  avoid?: { x: number; y: number; w: number; h: number }[];
}

/** A standing figure whose head (radius r) is centred at (x, y). */
export function spk(id: string, x: number, y: number, r = 26, opts: { back?: boolean; facing?: 1 | -1 } = {}): Speaker {
  const f = opts.facing ?? 0;
  return {
    id,
    mouth: [x + f * r * 0.35, y + r * 0.45] as Pt,
    mouthVisible: !opts.back,
    headTop: [x, y - r] as Pt,
    faceBox: opts.back ? null : { x: x - r, y: y - r, w: 2 * r, h: 2 * r },
  };
}

export const CASES: Case[] = [
  {
    name: 'two speakers (bench)', w: 480, h: 260,
    speakers: [spk('mia', 150, 150, 28, { facing: 1 }), spk('rex', 330, 128, 30, { facing: -1 })],
    requests: [
      { kind: 'speech', who: 'mia', text: 'Another Monday.' },
      { kind: 'speech', who: 'rex', text: "It's Sunday." },
    ],
  },
  {
    name: 'three speakers, long and short', w: 640, h: 300,
    speakers: [spk('mia', 120, 190, 26, { facing: 1 }), spk('rex', 320, 170, 28), spk('pip', 520, 200, 24, { facing: -1 })],
    requests: [
      { kind: 'speech', who: 'rex', text: 'Has anyone seen the remote? I swear I left it right here on the arm of the couch.' },
      { kind: 'speech', who: 'pip', text: 'Nope.' },
      { kind: 'speech', who: 'mia', text: "Don't look at *me*." },
    ],
  },
  {
    name: 'long line, tall panel', w: 300, h: 380,
    speakers: [spk('mia', 180, 290, 30, { facing: -1 })],
    requests: [
      { kind: 'speech', who: 'mia', text: "I've been thinking about it all week and honestly? I *still* don't know what a Sunday is for." },
    ],
  },
  {
    name: 'thought + whisper', w: 480, h: 280,
    speakers: [spk('mia', 140, 190, 28, { facing: 1 }), spk('rex', 340, 180, 28, { facing: -1 })],
    requests: [
      { kind: 'whisper', who: 'rex', text: 'Psst. Is she asleep?' },
      { kind: 'thought', who: 'mia', text: 'If I stay very still he will go away.' },
    ],
  },
  {
    name: 'shout + sfx', w: 480, h: 300,
    speakers: [spk('rex', 300, 210, 30, { facing: -1 })],
    requests: [
      { kind: 'sfx', text: 'Crash!' },
      { kind: 'shout', who: 'rex', text: 'I get a whole extra day?!' },
    ],
  },
  {
    name: 'caption + linked balloons', w: 480, h: 300,
    speakers: [spk('mia', 330, 200, 30, { facing: -1 })],
    requests: [
      { kind: 'caption', text: 'Meanwhile, at the park...' },
      { kind: 'speech', who: 'mia', text: 'Okay.' },
      { kind: 'speech', who: 'mia', text: 'This is fine. Everything is completely fine.' },
    ],
  },
  {
    name: 'back view (mouth hidden)', w: 400, h: 280,
    speakers: [spk('rex', 140, 170, 30, { back: true }), spk('mia', 290, 180, 28, { facing: -1 })],
    requests: [
      { kind: 'speech', who: 'rex', text: "Don't turn around." },
      { kind: 'speech', who: 'mia', text: 'Why not?' },
    ],
  },
  {
    name: 'crowded (small panel)', w: 300, h: 220,
    speakers: [spk('mia', 60, 110, 24, { facing: 1 }), spk('rex', 150, 95, 26), spk('pip', 240, 120, 22, { facing: -1 })],
    requests: [
      { kind: 'speech', who: 'mia', text: 'Who brought the cake?' },
      { kind: 'speech', who: 'rex', text: 'Not me. I only brought the candles and a lighter.' },
      { kind: 'speech', who: 'pip', text: 'There was cake?' },
    ],
  },
  {
    name: 'caption last + prop to avoid', w: 480, h: 260,
    speakers: [spk('mia', 160, 140, 30, { facing: 1 })],
    avoid: [{ x: 300, y: 40, w: 120, h: 80 }],
    requests: [
      { kind: 'speech', who: 'mia', text: 'I get a whole *extra* day?!' },
      { kind: 'caption', text: 'Reader, she did not.' },
    ],
  },
];

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const label = (x: number, y: number, s: string, size = 12, weight = 400, fill = '#555'): string =>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans,Arial,sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(s)}</text>`;

/** Fake scene: body blob, face box, head outline, mouth dot. */
function fakeScene(c: Case): string {
  let s = '';
  for (const sp of c.speakers) {
    const hx = sp.headTop[0];
    const r = sp.faceBox ? sp.faceBox.w / 2 : 28;
    const hy = sp.headTop[1] + r;
    s += `<path d="M${hx - r * 1.2} ${c.h}q0 -${r * 3} ${r * 1.2} -${r * 3}t${r * 1.2} ${r * 3}z" fill="#e9e4da"/>`;
    s += `<circle cx="${hx}" cy="${hy}" r="${r}" fill="#f4efe6" stroke="#c9c0b0"/>`;
    if (sp.faceBox) s += `<rect x="${sp.faceBox.x}" y="${sp.faceBox.y}" width="${sp.faceBox.w}" height="${sp.faceBox.h}" fill="#cfe3f5" fill-opacity="0.55" stroke="#8fb5d8" stroke-dasharray="3 2"/>`;
    s += `<circle cx="${sp.mouth[0]}" cy="${sp.mouth[1]}" r="3" fill="${sp.mouthVisible ? '#d1495b' : '#999'}"/>`;
    s += `<text x="${hx}" y="${hy + r + 14}" font-family="DejaVu Sans,Arial" font-size="10" text-anchor="middle" fill="#888">${sp.id}${sp.mouthVisible ? '' : ' (back)'}</text>`;
  }
  for (const a of c.avoid ?? []) s += `<rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" fill="#f5d6d6" stroke="#d99" stroke-dasharray="4 3"/>`;
  return s;
}

export function inputFor(c: Case, styleName: string, seed = 7): LetterInput {
  return {
    requests: c.requests.map((r, order) => ({ ...r, order, loc: { line: order + 1, col: 3 } })),
    speakers: Object.fromEntries(c.speakers.map((s) => [s.id, s])),
    panel: { w: c.w, h: c.h },
    avoid: c.avoid,
    style: resolveStyle(styleName),
    seed,
  };
}

function build(filter?: string): string {
  const styles = ['hybrid', 'clean'];
  const cases = CASES.filter((c) => !filter || c.name.includes(filter));
  const colW = Math.max(...cases.map((c) => c.w)) + 40;
  const W = colW * styles.length + 20;
  const parts: string[] = [];
  const defs = new Map<string, string>();
  const inkDefs: string[] = [];
  let y = 20;
  for (const c of cases) {
    let rowH = c.h + 30;
    styles.forEach((name, si) => {
      const st = resolveStyle(name);
      const ctx = createInkContext(`${name}-${parts.length}-`);
      const out = letter(inputFor(c, name));
      for (const d of out.defs) defs.set(/id="([^"]+)"/.exec(d)![1]!, d);
      const x = 20 + si * colW;
      const warn = out.warnings.map((w, i) => label(x, y + c.h + 30 + i * 13, w.replace(/^letterer: /, ''), 10, 400, '#b03030')).join('');
      rowH = Math.max(rowH, c.h + 36 + out.warnings.length * 13);
      parts.push(
        label(x, y + 13, `${c.name} (${name}, ${c.w}x${c.h})`, 12, 700),
        `<g transform="translate(${x} ${y + 20})"><rect width="${c.w}" height="${c.h}" fill="${st.color.palette.paper}"/>${fakeScene(c)}` +
          `${ink(out.prims, st, ctx)}${out.svg}<rect width="${c.w}" height="${c.h}" fill="none" stroke="${st.color.palette.ink}" stroke-width="2"/></g>`,
        warn,
      );
      inkDefs.push(...ctx.defs);
    });
    y += rowH + 16;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}"><defs>${[...defs.values()].join('')}${inkDefs.join('')}</defs><rect width="${W}" height="${y}" fill="#ffffff"/>${parts.join('\n')}</svg>`;
}

if (process.argv.includes('--bench')) {
  // Placement timing: every case in both sheet styles, a few times over.
  const reps = 3;
  const t0 = Date.now();
  let n = 0;
  for (let r = 0; r < reps; r++)
    for (const c of CASES)
      for (const name of ['hybrid', 'clean']) {
        letter(inputFor(c, name));
        n++;
      }
  console.log(`letter(): ${((Date.now() - t0) / n).toFixed(1)} ms per panel over ${n} panels`);
} else {
  const t0 = Date.now();
  const svg = build(process.argv[2]);
  mkdirSync('out', { recursive: true });
  writeFileSync('out/letterer-sheet.svg', svg);
  console.log(`wrote out/letterer-sheet.svg: ${(svg.length / 1024).toFixed(1)} KB in ${Date.now() - t0} ms`);
}
