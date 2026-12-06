import type { Pt } from '../core/geom.ts';
import { len, norm, sub } from '../core/geom.ts';
import type { Body, Box, TailGeom } from './shapes.ts';
import { bodiesOverlap, bodyNorm, boxIntrusion, envelopeSamples, radiusAt } from './shapes.ts';
import type { TextLayout } from './text.ts';
import type { BalloonKind, BalloonRequest, Speaker } from './types.ts';

/** One way to letter a request: a text layout and the body that holds it. */
export interface Variant {
  level: number;
  size: number;
  lay: TextLayout;
  A: number;
  B: number;
  n: number;
  rect: boolean;
  iA: number;
  iB: number;
  /** Shape cost in score points (0 = the best wrap at this level). */
  cost: number;
  /** SFX rotation, degrees. */
  angle: number;
}

export interface Item {
  idx: number;
  req: BalloonRequest;
  kind: BalloonKind;
  speaker: Speaker | null;
  /** Index of the earlier item this one is linked to (same speaker, consecutive), or -1. */
  link: number;
  levels: Variant[][];
  level: number;
}

export interface Placement {
  item: number;
  v: Variant;
  body: Body;
  tail: TailGeom | null;
  hard: number;
  soft: number;
}

export interface Env {
  W: number;
  H: number;
  margin: number;
  size: number;
  faces: { id: string; box: Box }[];
  /** Head silhouettes; `solid` when small enough in the panel to be kept clear entirely. */
  heads: { id: string; head: Head; solid: boolean }[];
  avoid: Box[];
  items: Item[];
}

const inflate = (b: Box, m: number): Box => ({ x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m });

function inBox(p: Pt, b: Box): boolean {
  return p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h;
}

function segSamples(a: Pt, b: Pt, n: number, from = 0.08, to = 0.92): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/**
 * The head silhouette (hair included) estimated from the anchors: from headTop (top of the hair
 * or bun) down past the mouth, at least as wide as the features. The faceBox alone covers only
 * eyes and mouth, so a tail stopped at its edge would end inside hair or a cheek.
 */
export interface Head { cx: number; cy: number; rx: number; ry: number }

export function headOf(sp: Speaker, size: number): Head {
  const top = sp.headTop[1];
  const fb = sp.faceBox;
  let bottom: number;
  if (fb) bottom = Math.max(fb.y + fb.h, sp.mouth[1]);
  else bottom = sp.mouth[1] > top + size * 0.5 ? sp.mouth[1] : top + size * 2;
  bottom += (bottom - top) * 0.12;
  const ry = Math.max(size * 0.6, (bottom - top) / 2);
  const cx = fb ? (sp.headTop[0] + fb.x + fb.w / 2) / 2 : sp.headTop[0];
  const rx = Math.max(ry * 0.9, fb ? fb.w * 0.52 + Math.abs(cx - (fb.x + fb.w / 2)) : 0);
  return { cx, cy: top + ry, rx, ry };
}

/** The torso and legs under a head, roughly: from the chin to the panel bottom. */
export const bodyBox = (h: Head, H: number): Box => ({ x: h.cx - h.rx * 1.5, y: h.cy + h.ry * 0.9, w: h.rx * 3, h: Math.max(0, H - (h.cy + h.ry * 0.9)) });

const inHead = (h: Head, p: Pt, m = 0): boolean => ((p[0] - h.cx) / (h.rx + m)) ** 2 + ((p[1] - h.cy) / (h.ry + m)) ** 2 < 1;

/** Distance from p (inside the head ellipse inflated by m) along -d until it leaves it; 0 if outside. */
function exitHead(h: Head, p: Pt, d: Pt, m: number): number {
  if (!inHead(h, p, m)) return 0;
  const ax = h.rx + m, ay = h.ry + m;
  const ox = (p[0] - h.cx) / ax, oy = (p[1] - h.cy) / ay;
  const vx = -d[0] / ax, vy = -d[1] / ay;
  const a = vx * vx + vy * vy;
  const b = 2 * (ox * vx + oy * vy);
  const c = ox * ox + oy * oy - 1;
  return (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
}

function headSamples(h: Head, n = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push([h.cx + h.rx * Math.cos(a), h.cy + h.ry * Math.sin(a)]);
  }
  return out;
}

/** Where the tail of a body aimed at a speaker starts and stops. */
export function tailFor(sp: Speaker, body: Body, size: number): TailGeom & { L: number; target: Pt; headExit: number } {
  const T = sp.mouthVisible ? sp.mouth : sp.headTop;
  const c: Pt = [body.cx, body.cy];
  const dist = len(sub(T, c)) || 1;
  const d = norm(sub(T, c));
  let stop: number;
  if (sp.mouthVisible && sp.faceBox) {
    // Stop just outside the face box along the line from the balloon: never draw over the face.
    const fb = inflate(sp.faceBox, 2);
    let exit = 0;
    if (inBox(T, fb)) {
      const e: Pt = [-d[0], -d[1]];
      const tx = e[0] > 1e-9 ? (fb.x + fb.w - T[0]) / e[0] : e[0] < -1e-9 ? (fb.x - T[0]) / e[0] : Infinity;
      const ty = e[1] > 1e-9 ? (fb.y + fb.h - T[1]) / e[1] : e[1] < -1e-9 ? (fb.y - T[1]) / e[1] : Infinity;
      exit = Math.min(tx, ty);
    }
    stop = Math.max(exit + size * 0.3, size * 0.7);
  } else {
    stop = sp.mouthVisible ? size * 0.8 : size * 0.45;
  }
  // Never into the hair or across a cheek: stop short of the whole head silhouette.
  const headExit = sp.mouthVisible ? exitHead(headOf(sp, size), T, d, 0) : 0;
  stop = Math.max(stop, exitHead(headOf(sp, size), T, d, size * 0.4) + size * 0.2);
  const r = radiusAt(body, d[0], d[1]);
  stop = Math.min(stop, Math.max(0, dist - r - 4));
  const tip: Pt = [T[0] - d[0] * stop, T[1] - d[1] * stop];
  const base: Pt = [c[0] + d[0] * r, c[1] + d[1] * r];
  return { base, tip, L: dist - stop - r, target: T, headExit };
}

function makeBody(it: Item, v: Variant, cx: number, cy: number): Body {
  return { kind: it.kind, cx, cy, A: v.A, B: v.B, n: v.n, rect: v.rect, iA: v.iA, iB: v.iB };
}

function inPanel(b: Body, env: Env): boolean {
  const m = env.margin;
  return b.cx - b.A >= m - 0.01 && b.cx + b.A <= env.W - m + 0.01 && b.cy - b.B >= m - 0.01 && b.cy + b.B <= env.H - m + 0.01;
}

/** Score one candidate against the balloons already placed. Lower is better. */
export function evaluate(env: Env, placed: readonly Placement[], it: Item, v: Variant, cx: number, cy: number, extra = 0): Placement {
  const s = env.size;
  const body = makeBody(it, v, cx, cy);
  let hard = 0;
  let soft = v.cost + extra;
  const faceGap = s * 0.35;
  for (const f of env.faces) {
    const d = boxIntrusion(body, f.box, faceGap);
    if (d > 0) hard += 1 + 10 * d;
  }
  for (const a of env.avoid) {
    const d = boxIntrusion(body, a, s * 0.25);
    if (d > 0) hard += 1 + 10 * d;
  }
  for (const h of env.heads) {
    let hits = 0;
    for (const q of headSamples(h.head)) if (bodyNorm(body, q, s * 0.3) < 1) hits++;
    if (inHead(h.head, [cx, cy])) hits += 20;
    if (hits) {
      if (h.solid) hard += 0.5 + hits * 0.1;
      else soft += 12 * hits;
    }
  }
  // Bodies are soft obstacles: a balloon on someone's torso hides the acting, and on another
  // character's torso its tail reads as theirs. (Close-ups, where bodies fill the panel, skip this.)
  const env28 = envelopeSamples(body, 20);
  for (const h of env.heads) {
    if (!h.solid) continue;
    const bb = bodyBox(h.head, env.H);
    let hits = inBox([cx, cy], bb) ? 3 : 0;
    for (const q of env28) if (inBox(q, bb)) hits++;
    if (hits) soft += (it.speaker && it.speaker.id === h.id ? 2.5 : 7) * hits;
  }
  let tail: (TailGeom & { L: number; target: Pt; headExit: number }) | null = null;
  const sp = it.speaker;
  const tailed = sp && it.link < 0 && it.kind !== 'caption' && it.kind !== 'sfx';
  if (tailed && sp) {
    tail = tailFor(sp, body, s);
    const L = tail.L;
    const Lmin = s * (it.kind === 'thought' ? 2.4 : 1.3);
    const Lgood = s * (it.kind === 'thought' ? 4 : 3);
    soft += L < Lmin ? 8 * (Lmin - L) : 0.9 * Math.max(0, L - Lgood) + 0.12 * L;
    // Approach from the face side: if the head lies between balloon and mouth, the tail would
    // end at the back of the head.
    soft += 1.6 * tail.headExit;
    // Tails that point up out of the top of a balloon read badly.
    soft += 1.5 * Math.max(0, tail.base[1] - tail.tip[1]);
    // The speaker's own body must not sit inside the balloon (back views have no face box).
    if (bodyNorm(body, tail.target, faceGap) < 1) hard += 2;
    // Tails must not cross other faces.
    const samples = segSamples(tail.base, tail.tip, 8);
    for (const f of env.faces) {
      if (f.id === sp.id) continue;
      if (samples.some((p) => inBox(p, f.box))) hard += 1;
    }
    for (const h of env.heads) {
      if (h.id === sp.id) continue;
      if (samples.some((p) => inHead(h.head, p))) hard += 1;
    }
    // A tail dropping straight down onto the top of the head reads as pointing at the hair:
    // prefer approaching the mouth from the side.
    if (sp.mouthVisible) {
      const d = norm(sub(tail.tip, tail.base));
      const above = tail.base[1] < sp.headTop[1];
      if (above && Math.abs(d[0]) < 0.45) soft += 70 * (0.45 - Math.abs(d[0])) / 0.45;
    }
  }
  if (sp && it.kind !== 'caption' && it.kind !== 'sfx') {
    // Prefer the space above and beside the speaker's head.
    const ref = sp.mouthVisible ? sp.mouth : sp.headTop;
    soft += 1.4 * Math.max(0, cy - sp.headTop[1]) + 0.8 * Math.max(0, cy + v.B - ref[1]);
  }
  soft += 0.04 * (cy - v.B);
  const order = it.kind === 'sfx' ? 0.25 : 1;
  const gapOrder = s * 0.4;
  for (const p of placed) {
    const other = env.items[p.item]!;
    const pb = p.body;
    const hits = bodiesOverlap(body, pb, s * 0.45);
    if (hits) hard += 1 + hits * 0.1;
    else if (bodiesOverlap(body, pb, s * 1.1)) soft += 15;
    // Reading order: an earlier balloon sits higher (and a later one never up and to the left).
    const pOrder = other.kind === 'sfx' ? 0.25 : 1;
    const w = Math.min(order, pOrder);
    const dy = (cy - v.B) - (pb.cy - pb.B);
    if (dy < gapOrder) {
      soft += w * 7 * (gapOrder - dy);
    }
    // Same row or higher, and to the left: read first. Only clearly lower is safe on the left.
    if (cx < pb.cx - Math.min(pb.A, v.A) * 0.3 && cy - v.B < pb.cy) soft += w * 450;
    // Tail crossings.
    if (tail) {
      for (const q of segSamples(tail.base, tail.tip, 8, 0.15, 1)) if (bodyNorm(pb, q, 2) < 1) { hard += 1; break; }
      if (p.tail && segsCross(tail.base, tail.tip, p.tail.base, p.tail.tip)) hard += 1;
    }
    if (p.tail) {
      for (const q of segSamples(p.tail.base, p.tail.tip, 8, 0.15, 1)) if (bodyNorm(body, q, 2) < 1) { hard += 1; break; }
    }
  }
  if (it.link >= 0) {
    const prev = placed.find((p) => p.item === it.link);
    if (prev) {
      const d = len(sub([cx, cy], [prev.body.cx, prev.body.cy]));
      const dir = norm(sub([cx, cy], [prev.body.cx, prev.body.cy]));
      const gap = d - radiusAt(prev.body, dir[0], dir[1]) - radiusAt(body, -dir[0], -dir[1]);
      soft += 3 * Math.abs(gap - s * 0.9);
      // A follow-on balloon reads best below or to the right.
      if (cx < prev.body.cx) soft += 0.5 * (prev.body.cx - cx);
    }
  }
  return { item: it.idx, v, body, tail: tail ? { base: tail.base, tip: tail.tip } : null, hard, soft };
}

const total = (p: Placement): number => p.soft + 1000 * p.hard;

/** Candidate centres for an item at a variant. */
function candidates(env: Env, placed: readonly Placement[], it: Item, v: Variant, step: number): { c: Pt; extra: number }[] {
  const m = env.margin;
  const out: { c: Pt; extra: number }[] = [];
  const x0 = m + v.A, x1 = env.W - m - v.A, y0 = m + v.B, y1 = env.H - m - v.B;
  if (x0 > x1 + 0.01 || y0 > y1 + 0.01) return out;
  if (it.kind === 'caption') {
    // Panel edges, top-left first.
    const xs: number[] = [];
    for (let x = x0; x <= x1 + 0.01; x += step) xs.push(x);
    if (xs[xs.length - 1]! < x1 - 0.5) xs.push(x1);
    for (const x of xs) {
      const fx = (x - x0) / Math.max(1, x1 - x0);
      out.push({ c: [x, y0], extra: 30 * fx });
      out.push({ c: [x, y1], extra: 25 + 10 * (1 - fx) });
    }
    return out;
  }
  if (it.link >= 0) {
    const prev = placed.find((p) => p.item === it.link);
    if (prev) {
      const pc: Pt = [prev.body.cx, prev.body.cy];
      for (let a = -30; a <= 210; a += 10) {
        const r = (a * Math.PI) / 180;
        const dir: Pt = [Math.cos(r), Math.sin(r)];
        for (const g of [0.6, 0.9, 1.3]) {
          const tmp = { A: v.A, B: v.B, n: v.n, rect: v.rect };
          const dd = radiusAt(prev.body, dir[0], dir[1]) + g * env.size + radiusAt(tmp, -dir[0], -dir[1]);
          const c: Pt = [pc[0] + dir[0] * dd, pc[1] + dir[1] * dd];
          if (c[0] >= x0 - 0.01 && c[0] <= x1 + 0.01 && c[1] >= y0 - 0.01 && c[1] <= y1 + 0.01) out.push({ c, extra: 0 });
        }
      }
      if (out.length) return out;
    }
  }
  const nx = Math.max(1, Math.round((x1 - x0) / step));
  const ny = Math.max(1, Math.round((y1 - y0) / step));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      out.push({ c: [x0 + ((x1 - x0) * i) / nx, y0 + ((y1 - y0) * j) / ny], extra: 0 });
    }
  }
  return out;
}

interface State {
  placed: Placement[];
  score: number;
}

/**
 * Small deterministic beam search: items in reading order, each tried at every candidate
 * position and wrap variant; the best few partial layouts survive to the next item.
 */
export function search(env: Env, beam = 8, perState = 8): Placement[] {
  const step = Math.max(6, Math.min(14, Math.min(env.W, env.H) / 26));
  let states: State[] = [{ placed: [], score: 0 }];
  for (const it of env.items) {
    const next: State[] = [];
    for (const st of states) {
      const scored: { p: Placement; c: Pt; extra: number }[] = [];
      const vs = it.levels[it.level]!;
      for (const v of vs) {
        for (const { c, extra } of candidates(env, st.placed, it, v, step)) {
          scored.push({ p: evaluate(env, st.placed, it, v, c[0], c[1], extra), c, extra });
        }
      }
      if (!scored.length) {
        // Too big for the panel at this level: centre it and report it as a hard failure.
        const v = vs[0]!;
        const p = evaluate(env, st.placed, it, v, env.W / 2, Math.max(v.B, env.H / 2 - 0.01), 0);
        p.hard += 5;
        next.push({ placed: [...st.placed, p], score: st.score + total(p) });
        continue;
      }
      scored.sort((a, b) => total(a.p) - total(b.p) || a.c[1] - b.c[1] || a.c[0] - b.c[0]);
      const picked: { p: Placement; c: Pt; extra: number }[] = [];
      for (const s of scored) {
        if (picked.length >= perState) break;
        if (picked.some((q) => len(sub(q.c, s.c)) < step * 2.5)) continue;
        picked.push(s);
      }
      for (const s of picked) {
        // Local refinement on a finer grid (not for captions, which hug the edges).
        let best = s.p;
        if (it.kind !== 'caption' && it.link < 0) {
          const f = step / 3;
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (!dx && !dy) continue;
              const c: Pt = [s.c[0] + dx * f, s.c[1] + dy * f];
              const p = evaluate(env, st.placed, it, s.p.v, c[0], c[1], s.extra);
              if (inPanel(p.body, env) && total(p) < total(best)) best = p;
            }
          }
        }
        next.push({ placed: [...st.placed, best], score: st.score + total(best) });
      }
    }
    next.sort((a, b) => a.score - b.score);
    states = next.slice(0, beam);
  }
  return states[0]!.placed;
}
