// The Letterer: balloons, captions and SFX for one panel. Text is set in Comic Neue (SIL OFL,
// see fonts/OFL.txt) converted to SVG paths, so lettering looks the same everywhere with no
// font loading. Balloon shapes are Prims for the Inker; glyphs are <use> references to <defs>.
import type { Pt } from '../core/geom.ts';
import { len, norm, sub, tube } from '../core/geom.ts';
import type { Prim } from '../core/prim.ts';
import { prim } from '../core/prim.ts';
import { mulberry32, seedOf } from '../core/prng.ts';
import type { ResolvedStyle } from '../inker/index.ts';
import { colorOf } from '../inker/index.ts';
import { fmt } from '../inker/stroke.ts';
import type { GlyphRef } from './font.ts';
import { glyphDef, glyphId } from './font.ts';
import type { Env, Item, Placement, Variant } from './place.ts';
import { headOf, search } from './place.ts';
import type { Body } from './shapes.ts';
import {
  burstPts, cloudPts, dashes, fitSuperellipse, mergeTail, outlinePrim, outlinePrims, radiusAt, rectPtsDense, resampleClosed,
  superellipsePts,
} from './shapes.ts';
import type { TextLayout, Word } from './text.ts';
import { baselineOf, metrics, raggedness, shapeWords, wrapCandidates } from './text.ts';
import type { BalloonKind, BalloonRequest, LetterInput, LetterOutput, Speaker } from './types.ts';

export type * from './types.ts';

const TAILED: readonly BalloonKind[] = ['speech', 'thought', 'whisper', 'shout'];
const LINKABLE: readonly BalloonKind[] = ['speech', 'whisper', 'shout'];

function where(r: BalloonRequest): string {
  const snippet = r.text.length > 24 ? `${r.text.slice(0, 22)}…` : r.text;
  const at = r.loc ? `line ${r.loc.line}:${r.loc.col}` : `request ${r.order}`;
  return `${at} (${r.kind}${r.who ? ` ${r.who}` : ''} "${snippet}")`;
}

/** Corner points of each text line plus padding, relative to the block centre. */
function corners(lay: TextLayout, padX: number, padY: number, align: 'center' | 'left'): Pt[] {
  const out: Pt[] = [];
  lay.lines.forEach((l, i) => {
    const b = baselineOf(lay, i);
    const hw = (align === 'left' ? lay.w : l.w) / 2 + padX;
    out.push([hw, Math.abs(b - lay.m.top - padY)], [hw, Math.abs(b + lay.m.bottom + padY)]);
  });
  return out;
}

/** All wrap variants for one request at one font size and padding scale, best first. */
function variantsAt(kind: BalloonKind, words: readonly Word[], style: ResolvedStyle, size: number, padScale: number, level: number, W: number, H: number, rnd: () => number): Variant[] {
  const m = metrics(style, size);
  const pad = style.balloon.padding * size * padScale;
  const inner = W - 2 * Math.max(6, size * 0.5);
  if (kind === 'sfx') {
    const lays = wrapCandidates(words, m, inner * 0.8, ['rect']).filter((l) => l.lines.length <= 2);
    const angle = (rnd() < 0.5 ? -1 : 1) * (4 + 6 * rnd());
    return lays.slice(0, 2).map((lay, i) => {
      const a = (angle * Math.PI) / 180;
      const hw = lay.w / 2 + size * 0.12;
      const hh = lay.h / 2 + size * 0.12;
      const A = hw * Math.abs(Math.cos(a)) + hh * Math.abs(Math.sin(a));
      const B = hw * Math.abs(Math.sin(a)) + hh * Math.abs(Math.cos(a));
      return { level, size, lay, A, B, n: 2, rect: true, iA: hw, iB: hh, cost: i * 20, angle };
    });
  }
  const maxW = kind === 'caption' ? inner * 0.62 : Math.min(inner * 0.72, size * 22);
  const profiles = kind === 'caption' ? (['rect'] as const) : (['lozenge', 'rect'] as const);
  const lays = wrapCandidates(words, m, maxW, profiles);
  const n = kind === 'speech' || kind === 'whisper' ? style.balloon.roundness : 2;
  const scored = lays.map((lay) => {
    if (kind === 'caption') {
      const A = lay.w / 2 + pad * 0.75;
      const B = lay.h / 2 + pad * 0.55;
      const r = A / B;
      const off = r < 1.6 ? 1.6 / r - 1 : r > 7 ? r / 7 - 1 : 0;
      const cost = A * B * (1 + off * off) * (1 + raggedness(lay));
      return { level, size, lay, A, B, n: 2, rect: true, iA: A, iB: B, cost, angle: 0 };
    }
    const { A, B } = fitSuperellipse(corners(lay, pad * 0.6, pad * 0.42, 'center'), n, 1.2, 2.5);
    let iA = A, iB = B, eA = A, eB = B;
    if (kind === 'thought') {
      const bump = Math.min(9, Math.max(4, size * 0.42));
      iA = A * 1.04 + bump * 0.3; iB = B * 1.06 + bump * 0.3;
      eA = iA + bump * 1.05; eB = iB + bump * 1.05;
    } else if (kind === 'shout') {
      const spike = size * 0.55 + 3;
      iA = A * 1.06; iB = B * 1.1;
      eA = iA + spike * 1.25; eB = iB + spike * 1.25;
    }
    const cost = eA * eB * (1 + 1.2 * raggedness(lay));
    return { level, size, lay, A: eA, B: eB, n: kind === 'speech' || kind === 'whisper' ? n : 2, rect: false, iA, iB, cost, angle: 0 };
  });
  scored.sort((a, b) => a.cost - b.cost);
  const best = scored[0]!.cost;
  const out: Variant[] = [];
  const seenLines = new Set<number>();
  for (const v of scored) {
    if (seenLines.has(v.lay.lines.length)) continue;
    const cost = 70 * (v.cost / best - 1);
    if (cost > 140) continue;
    seenLines.add(v.lay.lines.length);
    out.push({ ...v, cost });
    if (out.length >= 5) break;
  }
  return out;
}

function buildLevels(kind: BalloonKind, words: readonly Word[], style: ResolvedStyle, W: number, H: number, seed: number): Variant[][] {
  // Shouts are lettered a size up, as a letterer would.
  const s0 = kind === 'shout' ? Math.round(style.type.size * 1.15) : style.type.size;
  const smin = Math.min(s0, style.type.minSize);
  const steps: [number, number][] = [];
  if (kind === 'sfx') {
    const big = Math.max(s0 * 1.8, Math.min(s0 * 4, Math.min(W, H) * 0.16));
    for (let f = 1; f >= 0.45; f -= 0.12) steps.push([Math.max(s0 * 1.4, big * f), 1]);
  } else {
    steps.push([s0, 1], [s0, 0.8]);
    for (let s = s0 - 1; s >= smin; s--) steps.push([s, 0.8]);
    steps.push([smin, 0.62]);
  }
  return steps.map(([size, pad], level) => variantsAt(kind, words, style, size, pad, level, W, H, mulberry32(seed)));
}

/** Glyph uses for a text layout, in font units inside a scaled group. */
function textUses(lay: TextLayout, align: 'center' | 'left', used: Map<string, GlyphRef>, jitter: (() => number) | null): string {
  const { k, ls, space } = lay.m;
  let s = '';
  lay.lines.forEach((line, i) => {
    const y = Math.round(baselineOf(lay, i) / k);
    let x = align === 'left' ? -lay.w / 2 : -line.w / 2;
    for (const w of line.words) {
      w.glyphs.forEach(({ g, x: gx }, gi) => {
        if (g.d) {
          const id = glyphId(g);
          used.set(id, g);
          const X = Math.round((x + gx * k + gi * ls) / k);
          let tr = '';
          if (jitter) {
            const a = (jitter() - 0.5) * 12;
            const cx = X + g.adv / 2;
            tr = ` transform="rotate(${fmt(a)} ${cx} ${y - 170})"`;
          }
          s += `<use href="#${id}" x="${X}" y="${y}"${tr}/>`;
        }
      });
      x += w.units * k + ls * Math.max(0, w.glyphs.length - 1) + space;
    }
  });
  return s;
}

function tailWidth(L: number, size: number, b: Body): number {
  return Math.min(Math.max(L * 0.42, size * 0.75), size * 1.2, Math.min(b.iA, b.iB) * 0.9);
}

function balloonPrims(p: Placement, it: Item, style: ResolvedStyle, seed: number): Prim[] {
  const b = p.body;
  const c: Pt = [b.cx, b.cy];
  const size = p.v.size;
  const fill = style.balloon.fill;
  const wt = 0.8 * style.balloon.borderScale;
  const id = `letter.${it.req.order}.${it.kind}`;
  const tailKind = style.balloon.tail;
  const tip = p.tail?.tip ?? null;
  const brush = style.line.tool === 'brush';
  const ring = (pts: Pt[], o: { weight: number; seed: number; id: string; fill?: string }, sharp: Pt[] = []): Prim[] =>
    outlinePrims(pts, { fill: o.fill ?? fill, weight: o.weight, seed: o.seed, id: o.id, brush, lineW: style.line.weight }, sharp);
  const L = p.tail ? len(sub(p.tail.tip, p.tail.base)) : 0;
  switch (it.kind) {
    case 'speech':
    case 'whisper': {
      let pts = superellipsePts(b.cx, b.cy, b.iA, b.iB, b.n);
      if (tip) {
        const bw = tailWidth(L, size, b) * (tailKind === 'wedge' ? 1.3 : 1);
        pts = mergeTail(pts, c, tip, bw, tailKind === 'curved');
      }
      if (it.kind === 'speech') return ring(pts, { weight: wt, seed, id }, tip ? [tip] : []);
      const out: Prim[] = [outlinePrim(pts, { fill, weight: wt, seed, id }, 'fill')];
      dashes(pts, size * 0.5, size * 0.38).forEach((d, i) => {
        out.push(prim('line', d, { weight: wt * 0.85, seed: seed + 1 + i, presampled: true, smooth: false, closed: false, id: `${id}.dash${i}` }));
      });
      return out;
    }
    case 'thought': {
      const bump = Math.min(9, Math.max(4, size * 0.42));
      const pts = cloudPts(b.cx, b.cy, b.iA, b.iB, bump, seed);
      const out: Prim[] = ring(pts, { weight: wt, seed, id });
      if (p.tail) {
        // Trail of shrinking bubbles from the cloud towards the head.
        const d = norm(sub(p.tail.tip, p.tail.base));
        const n = L > size * 2.4 ? 3 : 2;
        const r0 = Math.min(bump * 1.5, Math.max(size * 0.48, L / (n * 2.3)));
        let at = 2;
        for (let i = 0; i < n; i++) {
          const r = r0 * [1, 0.68, 0.46][i]!;
          const gap = Math.max(1.5, (L - r0 * 2 * (1 + 0.68 + (n === 3 ? 0.46 : 0))) / n);
          at += gap * (i === 0 ? 0.6 : 1) + r;
          if (i > 0 && at + r > L + 1) break; // never into the head
          const q: Pt = [p.tail.base[0] + d[0] * at, p.tail.base[1] + d[1] * at];
          const circ = resampleClosed(superellipsePts(q[0], q[1], r, r * 0.9, 2), 1.5);
          out.push(...ring(circ, { weight: wt * 0.8, seed: seed + 7 + i, id: `${id}.bubble${i}` }));
          at += r;
        }
      }
      return out;
    }
    case 'shout': {
      const spike = size * 0.55 + 3;
      return ring(burstPts(b.cx, b.cy, b.iA, b.iB, spike, seed, tip), { weight: wt * 1.15, seed, id }, tip ? [tip] : []);
    }
    case 'caption':
      return ring(rectPtsDense(b.cx - b.A, b.cy - b.B, b.A * 2, b.B * 2), { fill: 'lamp', weight: wt, seed, id });
    case 'sfx':
      return [];
  }
}

/** A short neck between two balloons of the same speaker, drawn under both. */
function connector(a: Body, b: Body, size: number, seed: number, id: string, style: ResolvedStyle): Prim[] {
  const d = norm(sub([b.cx, b.cy], [a.cx, a.cy]));
  const ra = radiusAt(a, d[0], d[1]);
  const rb = radiusAt(b, -d[0], -d[1]);
  const p0: Pt = [a.cx + d[0] * (ra - size * 0.8), a.cy + d[1] * (ra - size * 0.8)];
  const p1: Pt = [b.cx - d[0] * (rb - size * 0.8), b.cy - d[1] * (rb - size * 0.8)];
  const o = { fill: style.balloon.fill, weight: 0.8 * style.balloon.borderScale, seed, id, brush: style.line.tool === 'brush', lineW: style.line.weight };
  return outlinePrims(resampleClosed(tube([p0, p1], size * 0.6, 6)), o);
}

export function letter(input: LetterInput): LetterOutput {
  const { style, panel } = input;
  const W = panel.w;
  const H = panel.h;
  const warnings: string[] = [];
  const reqs = input.requests.map((r, i) => ({ r, i })).sort((a, b) => a.r.order - b.r.order || a.i - b.i).map((x) => x.r);
  const upper = style.type.case === 'upper';
  const items: Item[] = [];
  reqs.forEach((req, idx) => {
    let speaker: Speaker | null = null;
    if (TAILED.includes(req.kind)) {
      if (req.who && input.speakers[req.who]) speaker = input.speakers[req.who]!;
      else warnings.push(`letterer: ${where(req)}: speaker '${req.who ?? ''}' is not in this panel; balloon drawn without a tail.`);
    }
    const prev = items[idx - 1];
    const link = prev && speaker && prev.speaker === speaker && prev.kind === req.kind && LINKABLE.includes(req.kind) ? idx - 1 : -1;
    const words = shapeWords(req.text, upper || req.kind === 'sfx');
    const levels = buildLevels(req.kind, words, style, W, H, seedOf(input.seed, 'sfx', req.order));
    items.push({ idx, req, kind: req.kind, speaker, link, levels, level: 0 });
  });

  const env: Env = {
    W, H,
    margin: Math.max(6, style.type.size * 0.5),
    size: style.type.size,
    faces: Object.values(input.speakers).filter((s) => s.faceBox).map((s) => ({ id: s.id, box: s.faceBox! })),
    heads: Object.values(input.speakers).map((s) => {
      const head = headOf(s, style.type.size);
      // Close-ups: a head filling much of the panel can't be kept clear, only preferred.
      return { id: s.id, head, solid: Math.PI * head.rx * head.ry < 0.08 * W * H };
    }),
    avoid: [...(input.avoid ?? [])],
    items,
  };

  // Shrink the balloon, then the font: bump an item's level only while it still collides.
  let best: Placement[] = [];
  let bestKey = Infinity;
  for (let round = 0; round < 40 && items.length; round++) {
    const placed = search(env);
    const hardSum = placed.reduce((a, p) => a + p.hard, 0);
    const key = hardSum * 1e6 + items.reduce((a, it) => a + it.level, 0);
    if (key < bestKey) {
      bestKey = key;
      best = placed;
    }
    if (hardSum === 0) break;
    let bumped = false;
    for (const p of placed) {
      const it = items[p.item]!;
      if (p.hard > 0 && it.level < it.levels.length - 1) {
        it.level++;
        bumped = true;
      }
    }
    if (!bumped) break;
  }

  const prims: Prim[] = [];
  const connectors: Prim[] = [];
  const svg: string[] = [];
  const used = new Map<string, GlyphRef>();
  const ink = colorOf('ink', style);
  for (const p of best) {
    const it = items[p.item]!;
    const seed = seedOf(input.seed, 'letter', it.req.order, it.kind);
    const s0 = it.levels[0]![0]?.size ?? p.v.size;
    if (p.v.size < s0 - 0.01 && it.kind !== 'sfx') {
      warnings.push(`letterer: ${where(it.req)}: text shrunk from ${s0}px to ${fmt(p.v.size)}px to fit the panel.`);
    }
    for (const q of best) {
      if (q.item >= p.item || it.kind === 'sfx' || items[q.item]!.kind === 'sfx') continue;
      const higher = p.body.cy - p.body.B < q.body.cy - q.body.B - style.type.size * 0.4;
      // Entirely above an earlier balloon, or higher and to its left: read first either way.
      if ((higher && p.body.cx < q.body.cx) || p.body.cy + p.body.B * 0.5 < q.body.cy - q.body.B) {
        warnings.push(`letterer: ${where(it.req)}: is higher than an earlier balloon, so it may be read out of order.`);
        break;
      }
    }
    if (p.hard > 0) {
      warnings.push(`letterer: ${where(it.req)}: no clear spot in a ${W}x${H} panel; placed where it covers the least (faces, other balloons or tails).`);
    }
    if (it.link >= 0) {
      const prev = best.find((q) => q.item === it.link);
      if (prev) connectors.push(...connector(prev.body, p.body, p.v.size, seed + 99, `letter.${it.req.order}.link`, style));
    }
    prims.push(...balloonPrims(p, it, style, seed));
    const b = p.body;
    const k = p.v.lay.m.k;
    if (it.kind === 'sfx') {
      const rnd = mulberry32(seed);
      const uses = textUses(p.v.lay, 'center', used, rnd);
      const sw = p.v.size * 0.16 / k;
      const col = colorOf('mustard', style);
      svg.push(
        `<g transform="translate(${fmt(b.cx)} ${fmt(b.cy)}) rotate(${fmt(p.v.angle)}) scale(${+k.toFixed(5)})">` +
          `<g fill="${ink}" stroke="${ink}" stroke-width="${Math.round(sw)}" stroke-linejoin="round">${uses}</g>` +
          `<g fill="${col}">${uses}</g></g>`,
      );
      continue;
    }
    const align = it.kind === 'caption' ? 'left' : 'center';
    svg.push(`<g fill="${ink}" transform="translate(${fmt(b.cx)} ${fmt(b.cy)}) scale(${+k.toFixed(5)})">${textUses(p.v.lay, align, used, null)}</g>`);
  }
  const defs = [...used.keys()].sort().map((id) => glyphDef(used.get(id)!));
  return { prims: [...connectors, ...prims], svg: svg.join('\n'), defs, warnings };
}
