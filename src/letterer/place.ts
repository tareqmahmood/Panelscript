import type { Pt } from '../core/geom.ts';
import { len, norm, sub } from '../core/geom.ts';
import type { Body, Box, TailGeom } from './shapes.ts';
import { bodiesNear, bodiesOverlap, bodyNorm, boxIntrusion, radiusAt, ringOf } from './shapes.ts';
import type { SfxSet } from './sfx.ts';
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
  /** Envelope offsets, filled in on first use (see ringOf). */
  ring?: Float64Array;
  /** SFX only: the letters, set one by one. */
  sfx?: SfxSet;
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
  /**
   * For a linked pair: the tail leaves the follow-on balloon instead of the first one (set when
   * the first balloon's tail would run through the follow-on's only room).
   */
  tailLast?: boolean;
}

export interface Placement {
  item: number;
  v: Variant;
  body: Body;
  tail: TailGeom | null;
  hard: number;
  soft: number;
  /** Earlier balloons this one would be read before (see readsBefore). */
  order: number;
  /** The reading-order part of `soft`. */
  orderSoft: number;
  /** Points along the tail (crossing tests). */
  tailPts?: Pt[] | null;
  /** A follow-on balloon placed apart from the one it continues (no room for a link): it gets its own tail. */
  unlinked?: boolean;
}

export interface Env {
  W: number;
  H: number;
  margin: number;
  size: number;
  faces: { id: string; box: Box }[];
  /** Head silhouettes; `solid` when small enough in the panel to be kept clear entirely. */
  heads: { id: string; head: Head; solid: boolean; samples?: Pt[] }[];
  avoid: Box[];
  /** Beam width override (see search). */
  beam?: number;
  items: Item[];
  /** Three or more speakers or four or more balloons: search wider. */
  crowded?: boolean;
  /** How strongly earlier balloons are pulled up to leave room below (raised when order breaks). */
  rise?: number;
  /**
   * Second-pass search: also keep top-edge states alive (see zoneOfBody). Set only when the plain
   * search left a balloon somewhere very costly, e.g. a reply over another speaker's torso.
   */
  tops?: boolean;
}

/**
 * Would a balloon at `b` be read before the earlier balloon `a`? Readers go left to right, top to
 * bottom: `b` is read first if its top is clearly higher and it sits to the left, or if it lies
 * entirely above `a`.
 */
export function readsBefore(b: Body, a: Body, size: number): boolean {
  const higher = b.cy - b.B < a.cy - a.B - size * 0.4;
  return (higher && b.cx < a.cx) || b.cy + b.B * 0.5 < a.cy - a.B;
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
  v.ring ??= ringOf(v);
  return { kind: it.kind, cx, cy, A: v.A, B: v.B, n: v.n, rect: v.rect, iA: v.iA, iB: v.iB, ring: v.ring };
}

/** Does the body's box (grown by m) touch the box? A cheap reject before sampled tests. */
const nearBox = (b: Body, x0: number, y0: number, x1: number, y1: number, m: number): boolean =>
  b.cx + b.A + m > x0 && b.cx - b.A - m < x1 && b.cy + b.B + m > y0 && b.cy - b.B - m < y1;

function inPanel(b: Body, env: Env): boolean {
  const m = env.margin;
  return b.cx - b.A >= m - 0.01 && b.cx + b.A <= env.W - m + 0.01 && b.cy - b.B >= m - 0.01 && b.cy + b.B <= env.H - m + 0.01;
}

/** The part of a candidate's score that doesn't depend on other balloons: the same in every beam state and round. */
interface Static {
  body: Body;
  tail: (TailGeom & { L: number; target: Pt; headExit: number }) | null;
  /** Points along the tail, for crossing tests against other balloons. */
  tailPts: Pt[] | null;
  hard: number;
  soft: number;
}

/** Static scores per variant, keyed by position and whether the item has a tail. */
const staticCache = new WeakMap<Variant, Map<number, Static>>();

function staticOf(env: Env, it: Item, v: Variant, cx: number, cy: number): Static {
  const tailed = !!it.speaker && (it.link < 0) !== !!it.tailLast && it.kind !== 'caption' && it.kind !== 'sfx';
  let m = staticCache.get(v);
  if (!m) staticCache.set(v, (m = new Map()));
  // Positions to 1/64 px; panels stay well under 4096 px, so the key is an exact integer.
  const key = (Math.round(cx * 64) * 262144 + Math.round(cy * 64)) * 2 + (tailed ? 1 : 0);
  let st = m.get(key);
  if (!st) m.set(key, (st = evalStatic(env, it, v, cx, cy, tailed)));
  return st;
}

function evalStatic(env: Env, it: Item, v: Variant, cx: number, cy: number, tailed: boolean): Static {
  const s = env.size;
  const body = makeBody(it, v, cx, cy);
  let hard = 0;
  let soft = v.cost;
  const faceGap = s * 0.35;
  for (const f of env.faces) {
    const d = boxIntrusion(body, f.box, faceGap);
    if (d > 0) hard += 1 + 10 * d;
  }
  const sfx = it.kind === 'sfx';
  for (const a of env.avoid) {
    const d = boxIntrusion(body, a, s * 0.25);
    // Sound effects are lettered over the art, just not over faces: props are soft for them.
    if (d > 0) {
      if (sfx) soft += 60 * d;
      else hard += 1 + 10 * d;
    }
  }
  const near = it.req.near;
  if (sfx && near) {
    // Next to the source, preferably above or beside it (sound rises).
    const gx = Math.max(0, near.x - (cx + v.A), cx - v.A - (near.x + near.w));
    const gy = Math.max(0, near.y - (cy + v.B), cy - v.B - (near.y + near.h));
    soft += 2.2 * Math.hypot(gx, gy) + 1.2 * Math.max(0, cy - (near.y + near.h * 0.4));
    // Mostly on top of the source hides it.
    const ox = Math.max(0, Math.min(cx + v.A, near.x + near.w) - Math.max(cx - v.A, near.x));
    const oy = Math.max(0, Math.min(cy + v.B, near.y + near.h) - Math.max(cy - v.B, near.y));
    soft += (90 * ox * oy) / Math.max(1, near.w * near.h);
  }
  for (const h of env.heads) {
    const hd = h.head;
    if (!nearBox(body, hd.cx - hd.rx, hd.cy - hd.ry, hd.cx + hd.rx, hd.cy + hd.ry, s * 0.3)) continue;
    let hits = 0;
    h.samples ??= headSamples(hd);
    for (const q of h.samples) if (bodyNorm(body, q, s * 0.3) < 1) hits++;
    if (inHead(hd, [cx, cy])) hits += 20;
    if (hits) {
      if (h.solid) hard += 0.5 + hits * 0.1;
      else soft += 12 * hits;
    }
  }
  // Bodies are soft obstacles: a balloon on someone's torso hides the acting, and on another
  // character's torso its tail reads as theirs. (Close-ups, where bodies fill the panel, skip this.)
  const ring = body.ring!;
  for (const h of env.heads) {
    if (!h.solid) continue;
    const bb = bodyBox(h.head, env.H);
    if (!nearBox(body, bb.x, bb.y, bb.x + bb.w, bb.y + bb.h, 0)) continue;
    let hits = inBox([cx, cy], bb) ? 3 : 0;
    // Ring points inside the torso box (scaled to the old 20-point count).
    let inside = 0;
    for (let i = 0; i < ring.length; i += 2) if (inBox([cx + ring[i]!, cy + ring[i + 1]!], bb)) inside++;
    hits += (inside * 20) / (ring.length / 2);
    if (hits) soft += (it.speaker && it.speaker.id === h.id ? 2.5 : 7) * hits;
  }
  let tail: (TailGeom & { L: number; target: Pt; headExit: number }) | null = null;
  const sp = it.speaker;
  if (tailed && sp) {
    tail = tailFor(sp, body, s);
    const L = tail.L;
    // A thought needs room for its bubble trail; speech just a short tail.
    const thought = it.kind === 'thought';
    const Lmin = s * (thought ? 2.7 : 1.3);
    const Lgood = s * (thought ? 4.2 : 3);
    soft += L < Lmin ? (thought ? 14 : 8) * (Lmin - L) : 0.9 * Math.max(0, L - Lgood) + 0.12 * L;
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
    // Wholly below the speaker's mouth: the balloon reads as an afterthought, or as someone else's.
    if (cy - v.B > ref[1]) soft += 90;
  }
  if (!(sfx && near)) soft += 0.04 * (cy - v.B);
  return { body, tail, tailPts: tail ? segSamples(tail.base, tail.tip, 8, 0.15, 1) : null, hard, soft };
}

/** Score one candidate against the balloons already placed. Lower is better. */
export function evaluate(env: Env, placed: readonly Placement[], it: Item, v: Variant, cx: number, cy: number, extra = 0): Placement {
  const s = env.size;
  const st = staticOf(env, it, v, cx, cy);
  const { body, tail, tailPts } = st;
  let hard = st.hard;
  let soft = st.soft + extra;
  const sfx = it.kind === 'sfx';
  // Earlier balloons go higher, leaving room below for the ones read after them.
  if (!sfx && it.kind !== 'caption') {
    let later = 0;
    for (let j = it.idx + 1; j < env.items.length; j++) {
      const o = env.items[j]!;
      if (o.kind !== 'sfx' && o.kind !== 'caption' && o.link !== j - 1) later++;
    }
    soft += (env.rise ?? 0.3) * later * (cy - v.B);
  }
  const order = it.kind === 'sfx' ? 0.25 : 1;
  const gapOrder = s * 0.4;
  let outOfOrder = 0;
  let orderSoft = 0;
  for (const p of placed) {
    const other = env.items[p.item]!;
    const pb = p.body;
    const hits = bodiesOverlap(body, pb, s * 0.45);
    if (hits) hard += 1 + hits * 0.1;
    else if (bodiesNear(body, pb, s * 1.1)) soft += 15;
    // Reading order: an earlier balloon sits higher (and a later one never up and to the left).
    const pOrder = other.kind === 'sfx' ? 0.25 : 1;
    const w = Math.min(order, pOrder);
    const dy = (cy - v.B) - (pb.cy - pb.B);
    // A linked follow-on may sit level with, and right of, the balloon it continues.
    const linkedTo = it.link === p.item;
    if (dy < gapOrder && !(linkedTo && cx > pb.cx && dy >= 0)) {
      orderSoft += w * 7 * (gapOrder - dy);
    }
    // A follow-on never starts higher than the balloon it continues.
    if (linkedTo && dy < -0.5) orderSoft += 450;
    // Same row or higher, and to the left: read first. Only clearly lower is safe on the left.
    if (cx < pb.cx - Math.min(pb.A, v.A) * 0.3 && cy - v.B < pb.cy) orderSoft += w * 450;
    if (w === 1 && readsBefore(body, pb, s)) outOfOrder++;
    // Tail crossings.
    if (tail && tailPts) {
      if (nearBox(pb, Math.min(tail.base[0], tail.tip[0]), Math.min(tail.base[1], tail.tip[1]), Math.max(tail.base[0], tail.tip[0]), Math.max(tail.base[1], tail.tip[1]), 2))
        for (const q of tailPts) if (bodyNorm(pb, q, 2) < 1) { hard += 1; break; }
      if (p.tail && segsCross(tail.base, tail.tip, p.tail.base, p.tail.tip)) hard += 1;
    }
    if (p.tail && p.tailPts) {
      if (nearBox(body, Math.min(p.tail.base[0], p.tail.tip[0]), Math.min(p.tail.base[1], p.tail.tip[1]), Math.max(p.tail.base[0], p.tail.tip[0]), Math.max(p.tail.base[1], p.tail.tip[1]), 2))
        for (const q of p.tailPts) if (bodyNorm(body, q, 2) < 1) { hard += 1; break; }
    }
  }
  soft += orderSoft;
  if (it.link >= 0) {
    const prev = placed.find((p) => p.item === it.link);
    if (prev) {
      const d = len(sub([cx, cy], [prev.body.cx, prev.body.cy]));
      const dir = norm(sub([cx, cy], [prev.body.cx, prev.body.cy]));
      const gap = d - radiusAt(prev.body, dir[0], dir[1]) - radiusAt(body, -dir[0], -dir[1]);
      soft += 3 * Math.abs(gap - s * 0.9);
      // A follow-on balloon reads best below or to the right, never lower-left.
      if (cx < prev.body.cx) soft += 0.5 * (prev.body.cx - cx);
    }
  }
  return { item: it.idx, v, body, tail: tail ? { base: tail.base, tip: tail.tip } : null, hard, soft, order: outOfOrder, orderSoft, tailPts };
}

const total = (p: Placement): number => p.soft + 1000 * p.hard;

/** Grid candidates depend only on the variant (and the panel), so build them once per variant. */
const gridCache = new WeakMap<Variant, { c: Pt; extra: number }[]>();

/** Candidate centres for an item at a variant. */
function candidates(env: Env, placed: readonly Placement[], it: Item, v: Variant, step: number): { c: Pt; extra: number }[] {
  if (it.link >= 0 && placed.some((p) => p.item === it.link)) return gridCandidates(env, placed, it, v, step);
  let g = gridCache.get(v);
  if (!g) gridCache.set(v, (g = gridCandidates(env, placed, it, v, step)));
  return g;
}

function gridCandidates(env: Env, placed: readonly Placement[], it: Item, v: Variant, step: number): { c: Pt; extra: number }[] {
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
      // Right of the first balloon through straight below it; never to the lower left.
      for (let a = 0; a <= 90; a += 10) {
        const r = (a * Math.PI) / 180;
        const dir: Pt = [Math.cos(r), Math.sin(r)];
        for (const g of [0.6, 0.9, 1.3]) {
          const tmp = { A: v.A, B: v.B, n: v.n, rect: v.rect };
          const dd = radiusAt(prev.body, dir[0], dir[1]) + g * env.size + radiusAt(tmp, -dir[0], -dir[1]);
          const c: Pt = [pc[0] + dir[0] * dd, pc[1] + dir[1] * dd];
          if (c[0] >= x0 - 0.01 && c[0] <= x1 + 0.01 && c[1] >= y0 - 0.01 && c[1] <= y1 + 0.01 && c[0] >= pc[0] - 0.5) out.push({ c, extra: 0 });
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
 * Beam diversity zones: thirds of the panel across and, in a `tops` search, whether the balloon
 * hugs the top edge. A first balloon pushed right up to the top costs a longer tail now but can
 * leave the room a reply needs above the heads, so that state must survive long enough to prove it.
 */
function zoneOfBody(b: Body, env: Env): number {
  const x = Math.max(0, Math.min(2, Math.floor((3 * b.cx) / env.W)));
  if (!env.tops) return x;
  return x + (b.cy - b.B < env.margin + env.size * 1.5 ? 0 : 3);
}

/**
 * Small deterministic beam search: items in reading order, each tried at every candidate
 * position and wrap variant; the best few partial layouts survive to the next item.
 */
export function search(env: Env, beam = env.beam ?? (env.crowded ? 12 : 8), perState = env.beam ? Math.round(env.beam * 0.67) : env.crowded ? 10 : 8): Placement[] {
  const step = Math.max(6, Math.min(14, Math.min(env.W, env.H) / 26));
  let states: State[] = [{ placed: [], score: 0 }];
  for (const it of env.items) {
    const next: State[] = [];
    for (const st of states) {
      const scored: { p: Placement; c: Pt; extra: number }[] = [];
      const vs = it.levels[it.level]!;
      const tryItem = (item: Item): void => {
        for (const v of vs) {
          for (const { c, extra } of candidates(env, st.placed, item, v, step)) {
            const p = evaluate(env, st.placed, item, v, c[0], c[1], extra);
            if (item !== it) p.unlinked = true;
            scored.push({ p, c, extra });
          }
        }
      };
      tryItem(it);
      // No room right of or below the balloon it continues: place it on its own, with a tail.
      if (it.link >= 0 && !scored.some((q) => q.p.hard === 0)) tryItem({ ...it, link: -1, tailLast: false });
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
      // A balloon whose next line links to it must leave that follow-on a clear spot to its
      // right or below; check the most promising candidates before keeping them.
      const follower = env.items[it.idx + 1];
      const roomFor = follower && follower.link === it.idx
        ? (p: Placement): boolean => {
            const fv = follower.levels[follower.level]![0];
            if (!fv) return true;
            const pl = [...st.placed, p];
            return candidates(env, pl, follower, fv, step).some(({ c }) => {
              const q = evaluate(env, pl, follower, fv, c[0], c[1]);
              return q.hard === 0 && q.orderSoft < 1;
            });
          }
        : null;
      let checked = 0;
      for (const s of scored) {
        if (picked.length >= perState) break;
        if (picked.some((q) => len(sub(q.c, s.c)) < step * 2.5)) continue;
        if (roomFor && s.p.hard === 0 && checked < 60) {
          checked++;
          if (!roomFor(s.p)) continue;
        }
        picked.push(s);
      }
      // Every promising spot is boxed in: keep the best anyway (the follow-on goes on its own).
      if (!picked.length && scored.length) picked.push(scored[0]!);
      // And the best spot for every wrap in each third of the panel: a costlier shape or spot now
      // can leave room for the balloons read after it.
      if (it.idx < env.items.length - 1) {
        const zoneOf = (p: Placement): number => zoneOfBody(p.body, env);
        const have = new Set(picked.map((q) => `${it.levels[it.level]!.indexOf(q.p.v)}:${zoneOf(q.p)}`));
        const tried = new Map<string, number>();
        for (const s of scored) {
          if (s.p.hard > 0) continue;
          const key = `${it.levels[it.level]!.indexOf(s.p.v)}:${zoneOf(s.p)}`;
          if (have.has(key)) continue;
          const n = tried.get(key) ?? 0;
          if (n >= 4) continue;
          tried.set(key, n + 1);
          if (roomFor && !roomFor(s.p)) continue;
          have.add(key);
          picked.push(s);
        }
      }
      for (const s of picked) {
        // Local refinement on a finer grid (not for captions, which hug the edges).
        let best = s.p;
        const item = s.p.unlinked ? { ...it, link: -1, tailLast: false } : it;
        if (it.kind !== 'caption' && item.link < 0) {
          const f = step / 3;
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (!dx && !dy) continue;
              const c: Pt = [s.c[0] + dx * f, s.c[1] + dy * f];
              const p = evaluate(env, st.placed, item, s.p.v, c[0], c[1], s.extra);
              if (s.p.unlinked) p.unlinked = true;
              if (inPanel(p.body, env) && total(p) < total(best)) best = p;
            }
          }
        }
        next.push({ placed: [...st.placed, best], score: st.score + total(best) });
      }
    }
    next.sort((a, b) => a.score - b.score);
    // Keep the beam diverse: the best state for each wrap of this item in each third of the panel
    // survives, so a costlier shape or spot that leaves room for later balloons is still around
    // to prove it; the last places go to the best remaining states.
    const kept: State[] = [];
    // first the best state in each zone, whatever its wrap: a first balloon right at the top
    // edge may cost more now and still be the only way to fit the reply above the heads
    if (env.tops && it.idx < env.items.length - 1) {
      const zones = new Set<number>();
      for (const st of next) {
        if (kept.length >= beam - 2) break;
        const z = zoneOfBody(st.placed[st.placed.length - 1]!.body, env);
        if (zones.has(z)) continue;
        zones.add(z);
        kept.push(st);
      }
    }
    const groups = new Map<Variant, Set<number>>();
    for (const st of next) {
      if (kept.includes(st)) continue;
      if (kept.length >= beam - 2) break;
      const last = st.placed[st.placed.length - 1]!;
      const zone = zoneOfBody(last.body, env);
      let g = groups.get(last.v);
      if (!g) groups.set(last.v, (g = new Set()));
      if (g.has(zone)) continue;
      g.add(zone);
      kept.push(st);
    }
    for (const st of next) {
      if (kept.length >= beam) break;
      if (!kept.includes(st)) kept.push(st);
    }
    kept.sort((a, b) => a.score - b.score);
    states = kept;
  }
  return states[0]!.placed;
}
