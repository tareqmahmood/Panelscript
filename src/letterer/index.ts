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
import { headOf, readsBefore, search } from './place.ts';

/** A balloon's soft cost above this triggers the second, top-edge search (a reply over a body costs ~400). */
const SOFT_RETRY = 300;
import type { Body } from './shapes.ts';
import {
  burstPts, cloudPts, dashes, fitSuperellipse, mergeTail, outlinePrim, outlinePrims, radiusAt, rectPtsDense, resampleClosed,
  superellipsePts,
} from './shapes.ts';
import { drawSfx, setSfx, sfxLook, sfxPad } from './sfx.ts';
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

/** Lettering size for a balloon kind: shouts a size up, whispers a touch smaller. */
function sizeFor(kind: BalloonKind, style: ResolvedStyle): number {
  const s0 = style.type.size;
  if (kind === 'shout') return Math.round(s0 * 1.15);
  if (kind === 'whisper') return Math.round(s0 * 0.9 * 2) / 2;
  return s0;
}

/**
 * Penalty factor for a shape that is too tall or too flat to read comfortably: the balloon
 * envelope should be a wide oval, and stacked text a block wider than it is tall, not a column.
 */
function aspectCost(A: number, B: number, lay: TextLayout): number {
  const lines = lay.lines.length;
  const r = A / B;
  const lo = lines <= 1 ? 1.4 : 1.3;
  const hi = lines <= 1 ? 4.2 : 2.6;
  const off = r < lo ? lo / r - 1 : r > hi ? r / hi - 1 : 0;
  let f = 1 + 3 * off * off;
  if (lines >= 3) {
    const t = lay.w / lay.h;
    if (t < 1.5) f *= 1 + 1.2 * (1.5 / t - 1) ** 2;
  }
  return f * (1 + 0.06 * Math.max(0, lines - 3));
}

/** Line-break candidates depend only on the words, size and width: reuse them across levels. */
const wrapCache = new WeakMap<readonly Word[], Map<string, TextLayout[]>>();
function wrapMemo(words: readonly Word[], m: ReturnType<typeof metrics>, maxW: number, profiles: readonly ('lozenge' | 'rect')[]): TextLayout[] {
  let c = wrapCache.get(words);
  if (!c) wrapCache.set(words, (c = new Map()));
  const key = `${m.size}|${maxW}|${profiles.join()}`;
  let lays = c.get(key);
  if (!lays) c.set(key, (lays = wrapCandidates(words, m, maxW, profiles)));
  return lays;
}

/** All wrap variants for one request at one font size and padding scale, best first. */
function variantsAt(kind: BalloonKind, words: readonly Word[], style: ResolvedStyle, size: number, padScale: number, level: number, W: number, seed: number): Variant[] {
  const m = kind === 'caption' ? metrics(style, size, { upper: style.caption.case === 'upper', pitch: style.caption.pitch }) : metrics(style, size);
  const pad = style.balloon.padding * size * padScale;
  const inner = W - 2 * Math.max(6, style.type.size * 0.5);
  if (kind === 'sfx') {
    const look = sfxLook(style);
    const lays = wrapCandidates(words, m, inner * 0.85, ['rect']).filter((l) => l.lines.length <= 2);
    const rnd = mulberry32(seed);
    const angle = (rnd() < 0.5 ? -1 : 1) * (7 + 6 * rnd());
    const extra = sfxPad(look, size);
    return lays.slice(0, 2).map((lay, i) => {
      const set = setSfx(lay.lines.map((l) => l.words), size, seed + 17);
      const a = (angle * Math.PI) / 180;
      const hw = set.w / 2 + extra;
      const hh = set.h / 2 + extra;
      const A = hw * Math.abs(Math.cos(a)) + hh * Math.abs(Math.sin(a));
      const B = hw * Math.abs(Math.sin(a)) + hh * Math.abs(Math.cos(a));
      return { level, size, lay, A, B, n: 2, rect: true, iA: hw, iB: hh, cost: i * 20, angle, sfx: set };
    });
  }
  const maxW = kind === 'caption' ? inner * 0.62 : Math.min(inner * 0.78, size * 22);
  const profiles = kind === 'caption' ? (['rect'] as const) : (['lozenge', 'rect'] as const);
  const lays = wrapMemo(words, m, maxW, profiles);
  const n = kind === 'speech' || kind === 'whisper' ? style.balloon.roundness : 2;
  const scored = lays.map((lay) => {
    if (kind === 'caption') {
      const A = lay.w / 2 + pad * 0.75;
      const B = lay.h / 2 + pad * 0.55;
      const r = A / B;
      const off = r < 1.6 ? 1.6 / r - 1 : r > 7 ? r / 7 - 1 : 0;
      const cost = A * B * (1 + off * off) * (1 + Math.max(0, raggedness(lay)));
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
    const cost = eA * eB * (1 + 1.6 * raggedness(lay)) * aspectCost(iA, iB, lay);
    return { level, size, lay, A: eA, B: eB, n: kind === 'speech' || kind === 'whisper' ? n : 2, rect: false, iA, iB, cost, angle: 0 };
  });
  scored.sort((a, b) => a.cost - b.cost);
  const best = scored[0]!.cost;
  // Crowded panels reach for less ideal wraps (narrower, more lines) at deeper levels.
  const scale = 70 / (1 + 0.6 * level);
  const out: Variant[] = [];
  const seenLines = new Set<number>();
  for (const v of scored) {
    if (seenLines.has(v.lay.lines.length)) continue;
    // Keep poorer shapes on offer (capped): a crowded panel may need the narrow one.
    const cost = Math.min(200, scale * (v.cost / best - 1));
    seenLines.add(v.lay.lines.length);
    out.push({ ...v, cost });
    if (out.length >= 5) break;
  }
  return out;
}

/**
 * Size levels for one request, tried in turn while a panel is crowded. Balloons shrink, the
 * lettering doesn't: padding steps down to a minimum and tighter wraps become cheaper. SFX step
 * down in size from big to merely loud.
 */
function buildLevels(kind: BalloonKind, words: readonly Word[], style: ResolvedStyle, W: number, H: number, seed: number): Variant[][] {
  const s0 = sizeFor(kind, style);
  const steps: [number, number][] = [];
  if (kind === 'sfx') {
    const big = Math.max(s0 * 2, Math.min(s0 * 4.5, Math.min(W, H) * 0.2));
    for (let f = 1; f >= 0.45; f -= 0.11) steps.push([Math.max(s0 * 1.5, big * f), 1]);
  } else {
    for (const pad of [1, 0.86, 0.74, 0.62]) steps.push([s0, pad]);
  }
  const levels = steps.map(([size, pad], level) => variantsAt(kind, words, style, size, pad, level, W, seed));
  if (kind !== 'sfx') return levels;
  // An SFX may come down in size to sit right by its source: every smaller size is on offer at
  // each level, at a cost per step.
  return levels.map((_, i) => levels.slice(i).flatMap((vs, j) => vs.map((v) => ({ ...v, cost: v.cost + 55 * j * (1 + 0.25 * j) }))));
}

/**
 * Glyph uses for a text layout, in font units inside a scaled group. Emphasised (bold italic)
 * glyphs carry their own heavier stroke width, so *emphasis* reads at strip size.
 */
function textUses(lay: TextLayout, align: 'center' | 'left', used: Map<string, GlyphRef>, emphStroke: number): string {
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
          const sw = g.face === 'emph' && emphStroke ? ` stroke-width="${emphStroke}"` : '';
          s += `<use href="#${id}" x="${X}" y="${y}"${sw}/>`;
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
        // A trail of three (or two, when short) shrinking bubbles from the cloud towards the head,
        // spaced evenly and sized to fit the gap: the trail is what says "thought" at strip size.
        const d = norm(sub(p.tail.tip, p.tail.base));
        // Start among the scallops (the envelope is their outer reach), not past them.
        const base: Pt = [p.tail.base[0] - d[0] * bump * 0.6, p.tail.base[1] - d[1] * bump * 0.6];
        const L = len(sub(p.tail.tip, base));
        const ks = [1, 0.66, 0.42];
        const n = L > size * 1.6 ? 3 : 2;
        const sumK = ks.slice(0, n).reduce((a, b) => a + b, 0);
        const gap0 = Math.max(1.5, size * 0.16);
        const r0 = Math.max(2.2, Math.min(bump * 1.25, size * 0.55, (L - 1 - gap0 * n) / (2 * sumK)));
        let at = gap0 * 0.7;
        for (let i = 0; i < n; i++) {
          const r = Math.max(1.6, r0 * ks[i]!);
          at += r;
          if (i > 0 && at + r > L + 2) break; // never into the head
          const q: Pt = [base[0] + d[0] * at, base[1] + d[1] * at];
          const circ = resampleClosed(superellipsePts(q[0], q[1], r, r * 0.88, 2), 1.2);
          out.push(...ring(circ, { weight: wt * (i ? 0.7 : 0.8), seed: seed + 7 + i, id: `${id}.bubble${i}` }));
          at += r + gap0;
        }
      }
      return out;
    }
    case 'shout': {
      const spike = size * 0.55 + 3;
      return ring(burstPts(b.cx, b.cy, b.iA, b.iB, spike, seed, tip), { weight: wt * 1.15, seed, id }, tip ? [tip] : []);
    }
    case 'caption':
      return ring(rectPtsDense(b.cx - b.A, b.cy - b.B, b.A * 2, b.B * 2), { fill: style.caption.fill, weight: wt, seed, id });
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

/** Fix suggestions, worded for whoever wrote the script. */
const FIX_CROWDED = 'fix: split the panel in two, shorten the text, or use a wider shot';

/**
 * How much panel height the lettering needs above the figures, in px: each balloon or caption at
 * its preferred wrap (as `letter` would set it in a panel this wide), packed into rows left to
 * right in reading order (balloons sit side by side when the panel is wide enough, and stack
 * when it isn't), plus a tail's length under the last row. SFX are lettered over the art and
 * don't count. The camera uses this to leave room above the heads.
 */
export function letteringHeight(requests: readonly { kind: BalloonKind; text: string }[], style: ResolvedStyle, W: number): number {
  const margin = Math.max(6, style.type.size * 0.5);
  const gap = style.type.size * 0.6;
  const boxes: { w: number; h: number }[] = [];
  for (const r of requests) {
    if (r.kind === 'sfx' || !r.text.trim()) continue;
    const words = r.kind === 'caption' ? shapeWords(r.text, style.caption.case === 'upper', style.caption.pitch) : shapeWords(r.text, style.type.case === 'upper');
    if (!words.length) continue;
    const v = variantsAt(r.kind, words, style, sizeFor(r.kind, style), 1, 0, W, 0)[0];
    if (v) boxes.push({ w: 2 * v.A, h: 2 * v.B });
  }
  if (!boxes.length) return 0;
  let total = margin;
  let rowW = 0;
  let rowH = 0;
  for (const b of boxes) {
    if (rowW > 0 && rowW + gap + b.w > W - 2 * margin) {
      total += rowH + gap;
      rowW = 0;
      rowH = 0;
    }
    rowW += (rowW > 0 ? gap : 0) + b.w;
    rowH = Math.max(rowH, b.h);
  }
  return total + rowH + style.type.size * 1.6;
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
    // A speaker's consecutive lines become linked balloons (one tail, joined by a neck).
    const prev = items[idx - 1];
    const link = prev && speaker && prev.speaker === speaker && prev.kind === req.kind && LINKABLE.includes(req.kind) ? idx - 1 : -1;
    const words = req.kind === 'caption' ? shapeWords(req.text, style.caption.case === 'upper', style.caption.pitch) : shapeWords(req.text, upper || req.kind === 'sfx');
    const levels = buildLevels(req.kind, words, style, W, H, seedOf(input.seed, 'sfx', req.order));
    items.push({ idx, req, kind: req.kind, speaker, link, levels, level: 0 });
  });

  const speakerCount = new Set(items.filter((i) => i.speaker).map((i) => i.speaker!.id)).size;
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
    ...(input.beam ? { beam: input.beam } : {}),
    items,
    crowded: speakerCount >= 3 || items.filter((i) => i.kind !== 'sfx').length >= 4,
  };

  // Crowded: shrink balloons (padding, tighter wraps) one level at a time while something still
  // collides or would be read out of order. The lettering itself never shrinks.
  let best: Placement[] = [];
  let bestKey = Infinity;
  for (let round = 0; round < 12 && items.length; round++) {
    let placed = search(env);
    // A balloon left somewhere very costly (a reply over another speaker's body, say): search again
    // keeping top-edge layouts alive, and take that if it's better overall.
    if (placed.some((p) => p.soft > SOFT_RETRY)) {
      const alt = search({ ...env, tops: true });
      const sum = (ps: Placement[]) => ps.reduce((a, p) => a + p.hard * 1e6 + p.order * 1e4 + p.soft, 0);
      if (sum(alt) < sum(placed)) placed = alt;
    }
    // A follow-on with no room to link: move the pair's tail onto the follow-on and retry.
    const stuck = placed.filter((p) => p.unlinked && !items[p.item]!.tailLast);
    if (stuck.length) {
      for (const p of stuck) items[p.item]!.tailLast = items[items[p.item]!.link]!.tailLast = true;
      continue;
    }
    const hardSum = placed.reduce((a, p) => a + p.hard, 0);
    const orderSum = placed.reduce((a, p) => a + p.order, 0);
    const orderSoft = placed.reduce((a, p) => a + p.orderSoft, 0);
    const key = hardSum * 1e6 + orderSum * 1e4 + Math.min(999, orderSoft) * 10 + items.reduce((a, it) => a + it.level, 0);
    if (key < bestKey) {
      bestKey = key;
      best = placed;
    }
    if (hardSum === 0 && orderSum === 0 && !placed.some((p) => p.orderSoft >= 400)) break;
    // Read out of order (or nearly): first pull the earlier balloons up harder, then shrink.
    if ((env.rise ?? 0.3) < 2 && placed.some((p) => p.order > 0 || p.orderSoft >= 400)) {
      env.rise = (env.rise ?? 0.3) * 3;
      continue;
    }
    if (hardSum === 0 && orderSum === 0) break;
    let bumped = false;
    for (const p of placed) {
      const it = items[p.item]!;
      // Out of order shrinks every balloon (room is shared); a collision shrinks the ones that hit.
      if ((p.hard > 0 || (orderSum > 0 && it.kind !== 'sfx')) && it.level < it.levels.length - 1) {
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
    if (it.kind !== 'sfx') {
      for (const q of best) {
        if (q.item >= p.item || items[q.item]!.kind === 'sfx') continue;
        if (readsBefore(p.body, q.body, style.type.size)) {
          warnings.push(`letterer: ${where(it.req)}: sits above or left of an earlier balloon, so it may be read out of order; ${FIX_CROWDED}.`);
          break;
        }
      }
    }
    if (p.hard > 0) {
      warnings.push(`letterer: ${where(it.req)}: no clear spot in a ${W}x${H} panel, so it covers a face, another balloon or a tail; ${FIX_CROWDED}.`);
    }
    if (it.link >= 0 && !p.unlinked) {
      const prev = best.find((q) => q.item === it.link);
      if (prev) connectors.push(...connector(prev.body, p.body, p.v.size, seed + 99, `letter.${it.req.order}.link`, style));
    }
    prims.push(...balloonPrims(p, it, style, seed));
    const b = p.body;
    const k = p.v.lay.m.k;
    if (it.kind === 'sfx') {
      if (p.v.sfx) svg.push(drawSfx(p.v.sfx, b.cx, b.cy, p.v.angle, p.v.size, sfxLook(style), style, used));
      continue;
    }
    const align = it.kind === 'caption' ? 'left' : 'center';
    // Shouts are lettered heavier (an ink stroke round every glyph); emphasis heavier still.
    const base = it.kind === 'shout' ? 22 : 0;
    const emph = it.kind === 'shout' ? 34 : 18;
    const hasEmph = p.v.lay.lines.some((l) => l.words.some((w) => w.glyphs.some((g) => g.g.face === 'emph')));
    const stroke = base || hasEmph ? ` stroke="${ink}" stroke-width="${base}" stroke-linejoin="round"` : '';
    svg.push(`<g fill="${ink}"${stroke} transform="translate(${fmt(b.cx)} ${fmt(b.cy)}) scale(${+k.toFixed(5)})">${textUses(p.v.lay, align, used, emph)}</g>`);
  }
  const defs = [...used.keys()].sort().map((id) => glyphDef(used.get(id)!));
  return { prims: [...connectors, ...prims], svg: svg.join('\n'), defs, warnings };
}
