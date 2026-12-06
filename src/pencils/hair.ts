/**
 * Hair types and head coverings, as head-surface patches (lon/lat, like the hair cap, beard and
 * glasses) plus a few projected 3D shapes: hanging hair is a sheet on the back half of a cylinder
 * under the head, so it reads in all 8 views (beside the neck from the front, a mass behind the
 * head in profile, covering the back from behind). Lon + = the character's left; lat + = up.
 */
import type { Pt } from '../core/geom.ts';
import { ellipsePts, tube } from '../core/geom.ts';
import type { Head, Patch } from './head.ts';
import { hp, sph, toView, viewToScreen } from './head.ts';
import type { BodyCtx, HeadCtx, HeadPiece, PartDef } from './part-kit.ts';
import { patchPieces } from './part-kit.ts';
import type { Item } from './items.ts';
import { BAND } from './items.ts';
import type { Vec3 } from './types.ts';
import { D2R, clamp, hull, project } from './space.ts';

type Edge = Patch['edge'];

/** Mirror-symmetric edge from the front half (lon 0..180 ascending). */
const sym = (half: readonly (readonly [number, number])[]): Edge => {
  const back = half.filter(([l]) => l > 0).map(([l, a]) => [-l, a] as const).reverse();
  return [...back, ...half];
};

// hairlines (front lat, temple, around the ears, nape)
const NATURAL = sym([[0, 30], [30, 28], [60, 20], [85, 6], [100, -8], [125, -28], [155, -38], [180, -40]]);
const LONG_CAP = sym([[0, 36], [25, 32], [55, 20], [80, 2], [100, -12], [130, -30], [180, -40]]);
const BANGS = sym([[0, 22], [35, 22], [60, 18], [80, 2], [100, -12], [130, -30], [180, -40]]);
const HIGH_TOP = sym([[0, 32], [40, 36], [80, 40], [110, 38], [150, 30], [180, 26]]);
const FADE_SIDES = sym([[0, 30], [40, 26], [70, 14], [90, 0], [110, -16], [140, -32], [180, -38]]);
const PIXIE: Edge = [[-180, -30], [-130, -22], [-100, -4], [-75, 10], [-45, 15], [-15, 19], [15, 28], [45, 32], [75, 14], [100, -4], [130, -22], [180, -30]];
const PULLED_BACK = sym([[0, 30], [30, 28], [60, 22], [85, 10], [105, -6], [135, -26], [180, -42]]);
const CLOSE_CAP = sym([[0, 30], [35, 28], [65, 20], [88, 4], [105, -12], [135, -32], [180, -42]]);
const HORSESHOE = sym([[0, -40], [78, -40], [96, 8], [120, 14], [180, 16]]);
// head coverings
const HIJAB = sym([[0, 36], [30, 32], [52, 18], [62, -8], [68, -60], [74, -90], [180, -90]]);
const WRAP = sym([[0, 26], [40, 24], [75, 14], [100, 2], [140, -20], [180, -28]]);
const TURBAN = sym([[0, 16], [20, 22], [50, 22], [80, 12], [110, -2], [150, -18], [180, -22]]);
const BEANIE = sym([[0, 28], [40, 26], [80, 16], [110, 2], [150, -12], [180, -16]]);
const FLAT_CAP = sym([[0, 30], [40, 28], [80, 18], [110, 6], [150, -6], [180, -8]]);

const colorOr = (c: HeadCtx | BodyCtx, role: 'hair' | 'accent' | 'top' | 'bottom'): string => {
  const p = c.part.params?.color;
  return typeof p === 'string' ? p : c.color(role);
};

/** A closed outline with scalloped radius (curly volume). */
function blob(cx: number, cy: number, rx: number, ry: number, bumps: number, amp: number, n = 56): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI;
    const k = 1 + amp * Math.abs(Math.sin((t * bumps) / 2));
    out.push([cx + rx * k * Math.cos(t), cy + ry * k * Math.sin(t)]);
  }
  return out;
}

/** Where a volume centred at head-local `at` sits in the head band: over the skull when it faces the viewer. */
function volume(h: Head, at: Vec3): { ctr: Pt; d: number } {
  const v = toView(h, at);
  return { ctr: viewToScreen(h, v), d: v[2] };
}

type Tips = 'flat' | 'round' | 'braids' | 'locs' | 'curly';
interface SheetOpts {
  /** Top and bottom of the sheet in units of the head's half-height (0 = centre, 1 = chin). */
  top: number;
  len: number;
  /** Radius in units of r, and how much it widens toward the ends. */
  rad: number;
  flare: number;
  /** Side waviness (units of r) and number of half-waves down the length. */
  wave?: number;
  waveN?: number;
  tips: Tips;
}

/**
 * Hair hanging from the head: the back half of a (flaring) cylinder under the hair cap, projected
 * per view. Seen from the front it sits behind the body (`back`); from behind it covers the head's
 * nape and the upper back.
 */
function sheet(c: HeadCtx, o: SheetOpts, id: string): HeadPiece[] {
  const { h, mk } = c;
  const role = colorOr(c, 'hair');
  const N = 16;
  const L: Vec3[] = [];
  const R: Vec3[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = h.ry * (o.top + (o.len - o.top) * t);
    const rho = h.r * o.rad * (1 + o.flare * t);
    let lo: Vec3 | undefined;
    let hi: Vec3 | undefined;
    for (let lon = 90; lon <= 270; lon += 5) {
      const v = toView(h, [rho * Math.sin(lon * D2R), y, rho * Math.cos(lon * D2R)]);
      if (!lo || v[0] < lo[0]) lo = v;
      if (!hi || v[0] > hi[0]) hi = v;
    }
    const w = (o.wave ?? 0) * h.r * Math.sin(t * Math.PI * (o.waveN ?? 3)) * Math.min(1, t * 4);
    L.push([lo![0] - w, lo![1], lo![2]]);
    R.push([hi![0] + w, hi![1], hi![2]]);
  }
  const a = L[N]!;
  const b = R[N]!;
  const span = b[0] - a[0];
  const bottom: Vec3[] = [];
  const pitch = h.r * (o.tips === 'braids' ? 0.2 : o.tips === 'locs' ? 0.28 : 0.34);
  const n = Math.max(2, Math.round(span / pitch));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = a[0] + span * t;
    const y0 = a[1] + (b[1] - a[1]) * t;
    const z = a[2] + (b[2] - a[2]) * t;
    if (o.tips === 'flat') bottom.push([x, y0 + 0.04 * h.r * Math.sin(t * Math.PI), z]);
    else if (o.tips === 'braids') {
      bottom.push([x, y0, z]);
      if (i < n) bottom.push([x + span / n / 2, y0 + h.r * (0.16 + 0.06 * ((i * 7) % 3)), z]);
    } else {
      // rounded tips: scallops (round, curly) or uneven rounded ends (locs)
      if (i === n) break;
      const dx = span / n;
      const deep = h.r * (o.tips === 'locs' ? 0.14 + 0.1 * ((i * 5) % 3) : o.tips === 'curly' ? 0.1 : 0.08);
      for (let k = 0; k <= 6; k++) {
        const u = k / 6;
        bottom.push([x + dx * u, y0 + deep * Math.sin(u * Math.PI), z]);
      }
    }
  }
  const view = [...L, ...bottom, ...[...R].reverse()];
  if (o.tips === 'curly' || o.tips === 'locs') {
    // bumpy sides
    for (let i = 1; i < N; i++) {
      const bump = h.r * 0.05 * (i % 2 ? 1 : -0.3);
      view[i] = [view[i]![0] - bump, view[i]![1], view[i]![2]];
      const j = view.length - 1 - i;
      view[j] = [view[j]![0] + bump, view[j]![1], view[j]![2]];
    }
  }
  const pts = view.map((v) => viewToScreen(h, v));
  const mid = toView(h, [0, h.ry * (o.top + o.len) * 0.5, -h.r * o.rad]);
  const prim = mk('shape', pts, id, { role, shade: true });
  const out: HeadPiece[] = [];
  if (mid[2] < 0.25 * h.r) out.push({ prim, rank: 0, back: true, depth: mid[2] });
  else out.push({ prim, rank: 39 });
  // braids and locs: strand lines down the visible part of the sheet, from behind
  if ((o.tips === 'braids' || o.tips === 'locs') && mid[2] >= 0.25 * h.r) {
    const lines = o.tips === 'braids' ? 5 : 4;
    for (let i = 1; i <= lines; i++) {
      const t = i / (lines + 1);
      const p0 = viewToScreen(h, [L[3]![0] + (R[3]![0] - L[3]![0]) * t, L[3]![1], 0]);
      const p1 = viewToScreen(h, [a[0] + span * t, a[1] - 0.06 * h.r, 0]);
      out.push({ prim: mk('line', [p0, p1], `${id}.strand.${i}`, { closed: false, weight: 0.55 }), rank: 39.5 });
    }
  }
  return out;
}

/** A tapered tail of hair through head-local points (ponytail), widths in units of r. */
function tail(c: HeadCtx, local: Vec3[], w0: number, w1: number, id: string): HeadPiece[] {
  const { h, mk } = c;
  const scr = local.map((p) => toView(h, p));
  const pts = scr.map((v) => viewToScreen(h, v));
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[Math.min(i + 1, pts.length - 1)]!;
    const o = pts[Math.max(i - 1, 0)]!;
    const dx = q[0] - o[0];
    const dy = q[1] - o[1];
    const l = Math.hypot(dx, dy) || 1;
    const w = (h.r * (w0 + (w1 - w0) * (i / (pts.length - 1)))) / 2;
    left.push([p[0] - (dy / l) * w, p[1] + (dx / l) * w]);
    right.push([p[0] + (dy / l) * w, p[1] - (dx / l) * w]);
  }
  const end = pts[pts.length - 1]!;
  const outline = [...left, [end[0], end[1] + h.r * 0.06] as Pt, ...right.reverse()];
  const d = scr.reduce((s, v) => s + v[2], 0) / scr.length;
  const prim = mk('shape', outline, id, { role: colorOr(c, 'hair'), shade: true });
  return [d < 0.3 * h.r ? { prim, rank: 0, back: true, depth: d } : { prim, rank: 44 }];
}

/** A round volume of hair (afro, puff, wrap top): behind the skull from the front, over it from behind. */
function ball(c: HeadCtx, at: Vec3, rx: number, ry: number, id: string, bumps: number, amp: number, role?: string, over = 0.2): HeadPiece {
  const { h, mk } = c;
  const { ctr, d } = volume(h, at);
  const prim = mk('shape', bumps ? blob(ctr[0], ctr[1], rx * h.r, ry * h.r, bumps, amp) : ellipsePts(ctr[0], ctr[1], rx * h.r, ry * h.r, 28), id, {
    role: role ?? colorOr(c, 'hair'),
    shade: true,
  });
  return d > over * h.r ? { prim, rank: 45 } : { prim, rank: 0, behind: true, depth: d - h.r };
}

/** Small curl marks inside a curly volume (they read on light hair; on black hair they vanish). */
function curls(c: HeadCtx, at: Vec3, rx: number, ry: number, id: string, n: number, rank: number): HeadPiece[] {
  const { h, mk } = c;
  const { ctr, d } = volume(h, at);
  if (d < -0.3 * h.r && rank > 0) return [];
  const out: HeadPiece[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const k = Math.sqrt((i + 0.5) / n) * 0.72;
    const x = ctr[0] + Math.cos(a) * rx * h.r * k;
    const y = ctr[1] + Math.sin(a) * ry * h.r * k;
    out.push({ prim: mk('line', ellipsePts(x, y, 0.09 * h.r, 0.07 * h.r, 6, 200 + ((i * 47) % 90), 380 + ((i * 47) % 90)), `${id}.curl.${i}`, { closed: false, weight: 0.5 }), rank });
  }
  return out;
}

/** A line on the head surface through (lon, lat) points, shown where it faces the viewer. */
function surfLine(c: HeadCtx, ll: [number, number][], k: number, id: string, rank: number, weight = 0.7): HeadPiece[] {
  const q = ll.map(([lon, lat]) => hp(c.h, sph(c.h, lon, lat, k)));
  if (q.some((p) => p.d < 0.05 * c.h.r)) return [];
  return [{ prim: c.mk('line', q.map((p) => p.p), id, { closed: false, weight }), rank }];
}

const cap = (c: HeadCtx, edge: Edge, scale: number, id = 'hair.cap', rank = 40, tuft?: Patch['tuft'], role?: string): HeadPiece[] =>
  patchPieces(c, { lon: 'full', edge, side: 'above', scale, ...(tuft ? { tuft } : {}) }, id, rank, role ?? colorOr(c, 'hair'));

const longHair = (o: SheetOpts, edge: Edge, scale: number, tuft?: Patch['tuft']): PartDef => ({
  head: (c) => [...sheet(c, o, 'hair.long'), ...cap(c, edge, scale, 'hair.cap', 40, tuft)],
});

/** Fabric over the shoulders under a hijab: neck, shoulders and the top of the chest. */
function drape(c: BodyCtx, id: string): Item[] {
  const { mk, yaw, neck } = c;
  const pts: Pt[] = [];
  const ring = (y: number, rx: number, rz: number, dz = 0) => {
    for (let i = 0; i < 20; i++) {
      const t = (i / 20) * 2 * Math.PI;
      pts.push(project([neck[0] + rx * Math.cos(t), y, neck[2] + rz * Math.sin(t) + dz], yaw).p);
    }
  };
  ring(c.head[1] + c.P.headR * c.P.headAspect * 0.75, c.P.headR * 0.62, c.P.headR * 0.55);
  ring(neck[1] + 4, c.shoulder + 3, c.depth * 1.05);
  ring(neck[1] + 0.22 * c.torso, c.shoulder * 0.85, c.depth * 1.05, 0.5);
  return [{ prim: mk('shape', hull(pts), id, { role: colorOr(c, 'accent'), shade: true }), band: BAND.body, depth: 6 }];
}

export const HAIR: Record<string, PartDef> = {
  'hair.afro': {
    head: (c) => {
      const at: Vec3 = [0, -0.3 * c.h.ry, -0.12 * c.h.r];
      return [ball(c, at, 1.38, 1.22, 'hair.afro', 22, 0.05), ...cap(c, CLOSE_CAP, 1.05, 'hair.cap', 40, { amp: 0.03, period: 8 })];
    },
  },
  'hair.puffs': {
    head: (c) => [
      ...cap(c, CLOSE_CAP, 1.04),
      ...([-1, 1] as const).map((sd) => ball(c, sph(c.h, sd * 62, 52, 1.12), 0.5, 0.48, `hair.puff.${sd < 0 ? 'R' : 'L'}`, 12, 0.07, undefined, 0.1)),
    ],
  },
  'hair.puff': {
    head: (c) => {
      const at: Vec3 = [0, -1.02 * c.h.ry, -0.35 * c.h.r];
      const b = ball(c, at, 0.66, 0.6, 'hair.puff', 14, 0.07);
      return [...cap(c, PULLED_BACK, 1.05, 'hair.cap', 40, { amp: 0.03, period: 8 }), b, ...(b.behind ? [] : curls(c, at, 0.66, 0.6, 'hair.puff', 6, 45.5))];
    },
  },
  'hair.braids': longHair({ top: -0.1, len: 2.7, rad: 1.08, flare: 0.08, tips: 'braids' }, LONG_CAP, 1.06),
  'hair.locs': longHair({ top: -0.1, len: 2.2, rad: 1.12, flare: 0.12, tips: 'locs' }, NATURAL, 1.09, { amp: 0.04, period: 12 }),
  'hair.long': longHair({ top: -0.1, len: 2.6, rad: 1.06, flare: 0.04, tips: 'flat' }, LONG_CAP, 1.06),
  'hair.wavy': longHair({ top: -0.1, len: 2.4, rad: 1.1, flare: 0.16, wave: 0.07, waveN: 4, tips: 'round' }, LONG_CAP, 1.07),
  'hair.bob': longHair({ top: -0.15, len: 0.95, rad: 1.12, flare: 0.06, tips: 'flat' }, BANGS, 1.08),
  'hair.curlybob': longHair({ top: -0.2, len: 0.95, rad: 1.24, flare: 0.12, tips: 'curly' }, BANGS, 1.16, { amp: 0.06, period: 9 }),
  'hair.pixie': { head: (c) => cap(c, PIXIE, 1.09, 'hair.cap', 40, { amp: 0.035, period: 10 }) },
  'hair.fade': {
    head: (c) => [
      ...patchPieces(c, { lon: 'full', edge: FADE_SIDES, side: 'above', scale: 1.015 }, 'hair.sides', 39, colorOr(c, 'hair'), false).map((p) => ({ ...p, prim: { ...p.prim, opacity: 0.3, weight: 0.5 } })),
      ...cap(c, HIGH_TOP, 1.12, 'hair.cap', 40, { amp: 0.03, period: 7 }),
    ],
  },
  'hair.buzz': {
    head: (c) => patchPieces(c, { lon: 'full', edge: NATURAL, side: 'above', scale: 1.02 }, 'hair.cap', 40, colorOr(c, 'hair')).map((p) => ({ ...p, prim: { ...p.prim, opacity: 0.55 } })),
  },
  'hair.balding': {
    // a fringe from temple to temple round the back, under the ears
    head: (c) => patchPieces(c, { lon: 'full', edge: HORSESHOE, side: 'below', scale: 1.05, pole: -40, tuft: { amp: 0.03, period: 10 } }, 'hair.fringe', 29, colorOr(c, 'hair')),
  },
  'hair.ponytail': {
    head: (c) => {
      const { r, ry } = c.h;
      const pts: Vec3[] = [[0, -0.5 * ry, -0.86 * r], [0, -0.15 * ry, -1.22 * r], [0, 0.5 * ry, -1.3 * r], [0, 1.1 * ry, -1.18 * r], [0, 1.6 * ry, -0.98 * r]];
      return [...cap(c, PULLED_BACK, 1.06), ...tail(c, pts, 0.42, 0.16, 'hair.ponytail')];
    },
  },
  // ---- head coverings (hide the hair; the hijab also hides the ears and covers the neck)
  hijab: {
    hides: { hair: true, ears: true },
    head: (c) => patchPieces(c, { lon: 'full', edge: HIJAB, side: 'above', scale: 1.13 }, 'hijab', 47, colorOr(c, 'accent')),
    body: (c) => drape(c, 'hijab.drape'),
  },
  headwrap: {
    hides: { hair: true },
    head: (c) => {
      const role = colorOr(c, 'accent');
      const out = patchPieces(c, { lon: 'full', edge: WRAP, side: 'above', scale: 1.1 }, 'headwrap', 47, role);
      out.push(ball(c, [0, -1.0 * c.h.ry, -0.2 * c.h.r], 0.92, 0.6, 'headwrap.top', 0, 0, role, -0.3));
      // fold lines across the front of the wrap
      out.push(...surfLine(c, [[-70, 34], [-30, 46], [10, 52], [50, 44]], 1.12, 'headwrap.fold', 48));
      out.push(...surfLine(c, [[-40, 26], [0, 36], [40, 30], [70, 24]], 1.11, 'headwrap.fold2', 48));
      return out;
    },
  },
  turban: {
    hides: { hair: true },
    head: (c) => {
      const role = colorOr(c, 'accent');
      const out = patchPieces(c, { lon: 'full', edge: TURBAN, side: 'above', scale: 1.17 }, 'turban', 47, role);
      out.push(ball(c, [0, -0.88 * c.h.ry, -0.05 * c.h.r], 1.05, 0.55, 'turban.top', 0, 0, role, -0.3));
      // the crossing folds at the front
      out.push(...surfLine(c, [[-75, 18], [-35, 34], [0, 50]], 1.18, 'turban.fold.R', 48));
      out.push(...surfLine(c, [[75, 18], [35, 34], [0, 50]], 1.18, 'turban.fold.L', 48));
      out.push(...surfLine(c, [[-60, 32], [-20, 48], [20, 60]], 1.17, 'turban.fold.top', 48));
      return out;
    },
  },
  beanie: {
    head: (c) => {
      const role = colorOr(c, 'accent');
      const out = patchPieces(c, { lon: 'full', edge: BEANIE, side: 'above', scale: 1.14 }, 'beanie', 47, role);
      const fold: [number, number][] = [];
      for (let lon = -100; lon <= 100; lon += 20) fold.push([lon, edge(BEANIE, lon) + 13]);
      // the cuff line, wherever it faces the viewer
      const q = fold.map(([lon, lat]) => hp(c.h, sph(c.h, lon, lat, 1.145)));
      const vis = q.filter((p) => p.d > 0.05 * c.h.r);
      if (vis.length >= 2) out.push({ prim: c.mk('line', vis.map((p) => p.p), 'beanie.cuff', { closed: false, weight: 0.7 }), rank: 48 });
      return out;
    },
  },
  'flat cap': {
    head: (c) => {
      const { h, mk } = c;
      const role = colorOr(c, 'accent');
      const out = patchPieces(c, { lon: 'full', edge: FLAT_CAP, side: 'above', scale: 1.1 }, 'cap', 47, role);
      // the brim: a flat half-disc out over the forehead, tipped down a little
      const yb = -Math.sin(30 * D2R) * h.ry * 1.06;
      const pts: Pt[] = [];
      let dsum = 0;
      for (let a = -90; a <= 90; a += 10) {
        for (const k of [0.7, 1.42]) {
          for (const th of [-0.05 * h.r, 0.1 * h.r]) {
            const z = h.r * k * Math.cos(a * D2R);
            const v = toView(h, [h.r * 1.0 * Math.sin(a * D2R), yb + 0.08 * (z - 0.7 * h.r) + th, z]);
            pts.push(viewToScreen(h, v));
            dsum += v[2];
          }
        }
      }
      const d = dsum / pts.length;
      out.push(d > -0.1 * h.r ? { prim: mk('shape', hull(pts), 'cap.brim', { role, shade: true }), rank: 48 } : { prim: mk('shape', hull(pts), 'cap.brim', { role, shade: true }), rank: 0, behind: true, depth: d - h.r });
      return out;
    },
  },
  headphones: {
    head: (c) => {
      const { h, mk } = c;
      const role = colorOr(c, 'top');
      const out: HeadPiece[] = [];
      // band over the crown, ear to ear, in two halves so each sorts by its own depth
      for (const sd of [-1, 1] as const) {
        const band: Vec3[] = [];
        for (let t = 0; t <= 90; t += 10) band.push([sd * 1.14 * h.r * Math.sin(t * D2R), -1.14 * h.ry * Math.cos(t * D2R), -0.05 * h.r]);
        const bv = band.map((p) => toView(h, p));
        const bd = bv.reduce((m, v) => m + v[2], 0) / bv.length;
        const prim = mk('shape', tube(bv.map((v) => viewToScreen(h, v)), 0.16 * h.r), `headphones.band.${sd < 0 ? 'R' : 'L'}`, { role: 'dark' });
        out.push(bd > -0.15 * h.r ? { prim, rank: 49 } : { prim, rank: 0, behind: true, depth: bd - h.r });
      }
      for (const sd of [-1, 1] as const) {
        const q = hp(h, sph(h, sd * 94, -6, 1.1));
        const kx = clamp(Math.abs(q.c), 0.45, 1);
        const cup = mk('shape', ellipsePts(q.p[0], q.p[1], 0.24 * h.r * kx, 0.34 * h.r, 18), `headphones.cup.${sd < 0 ? 'R' : 'L'}`, { role, shade: true });
        out.push(q.d > -0.2 * h.r ? { prim: cup, rank: 49.5 } : { prim: cup, rank: 0, behind: true, depth: q.d - h.r });
      }
      return out;
    },
  },
};

function edge(e: Edge, lon: number): number {
  for (let i = 1; i < e.length; i++) {
    const [x1, y1] = e[i]!;
    if (lon <= x1) {
      const [x0, y0] = e[i - 1]!;
      return y0 + ((y1 - y0) * (lon - x0)) / (x1 - x0 || 1);
    }
  }
  return e[e.length - 1]![1];
}


