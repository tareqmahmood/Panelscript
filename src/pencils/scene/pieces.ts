/**
 * Parametric backdrop pieces, emitted as Prims with palette roles for the Inker.
 * Proportions and depth weights follow the milestone-1 prototype (studies/style_study.py
 * panel_one, divided by its scale 1.3): background lines are thinner than figures
 * (far 0.55, mid 0.7, near props 0.8 of the style's line weight).
 *
 * Coordinates: near pieces are authored in world units (ground y = 0, y down, character px)
 * and mapped through the camera; sky bands are panel-space; far pieces (hills, sun, houses)
 * use a parallax layer anchored to the horizon so they read as distant and stay consistent
 * across panels.
 */
import type { Pt } from '../../core/geom.ts';
import { ellipsePts, rectPts, tube } from '../../core/geom.ts';
import { prim } from '../../core/prim.ts';
import type { Prim, PrimKind } from '../../core/prim.ts';
import { mulberry32, seedOf } from '../../core/prng.ts';
import type { Camera } from './camera.ts';
import type { SeatRule, Setting } from './settings.ts';

export interface Sitter {
  x: number;
  /** -1 left, 1 right, 0 front/back: chair backs go behind the facing direction. */
  facing: number;
  seat: SeatRule;
  id: string;
}

export interface BackdropInput {
  setting: Setting;
  cam: Camera;
  /** Seats to draw under sitters (chairs, stools, crates) for settings without a fixed seat. */
  sitters: readonly Sitter[];
  /** World x of the desk (office), usually under the first sitter. */
  deskX?: number;
}

const FAR = 0.55;
const MID = 0.7;
const NEAR = 0.8;

interface Ctx {
  cam: Camera;
  out: Prim[];
  key: string;
}

function emit(c: Ctx, kind: PrimKind, pts: Pt[], role: string | undefined, part: string, o: Partial<Prim> = {}): void {
  if (pts.length < 2) return;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const { w, h } = c.cam;
  if (x1 < -40 || x0 > w + 40 || y1 < -40 || y0 > h + 40) return; // off-panel: skip
  c.out.push(prim(kind, pts, { role, id: `scene.${part}`, seed: seedOf('scene', c.key, part), ...o }));
}

const P = (c: Ctx, x: number, y: number): Pt => [x * c.cam.s + c.cam.tx, y * c.cam.s + c.cam.ty];
const R = (c: Ctx, x0: number, y0: number, x1: number, y1: number): Pt[] =>
  rectPts(x0, y0, x1 - x0, y1 - y0).map(([x, y]) => P(c, x, y));
const T = (c: Ctx, pts: readonly Pt[], w: number): Pt[] => tube(pts.map(([x, y]) => P(c, x, y)), w * c.cam.s);
const E = (c: Ctx, cx: number, cy: number, rx: number, ry: number, n = 28): Pt[] => ellipsePts(cx, cy, rx, ry, n).map(([x, y]) => P(c, x, y));

/** World x at the panel centre. */
const camX = (cam: Camera): number => (cam.w / 2 - cam.tx) / cam.s;

// ---------------------------------------------------------------- far (parallax) layer

/** Far layer: half the scale of the world, moving at half speed, anchored to the horizon. */
function farMap(cam: Camera): { fs: number; X: (fx: number) => number; Y: (fy: number) => number; fx: (x: number) => number } {
  const fs = Math.max(0.55, cam.s * 0.6);
  const cx = camX(cam) * 0.5;
  return {
    fs,
    X: (fx) => cam.w / 2 + (fx - cx) * fs,
    Y: (fy) => cam.horizonY + fy * fs,
    fx: (x) => (x - cam.w / 2) / fs + cx,
  };
}

const SKIES: Record<Setting['time'], [string, number][]> = {
  // [role, top of band as a fraction of the distance from panel top to horizon]
  dusk: [['sky3', 0], ['sky2', 0.42], ['sky1', 0.7]],
  dawn: [['sky3', 0], ['sky1', 0.45], ['sun', 0.82]],
  morning: [['denim', 0], ['lamp', 0.72]],
  day: [['denim', 0], ['white', 0.62]],
  night: [['navy', 0], ['sky3', 0.68]],
};

function sky(c: Ctx, time: Setting['time'], top = -20, bottom = c.cam.h + 20, x0 = -20, x1 = c.cam.w + 20, part = 'sky'): void {
  const bands = SKIES[time];
  const hy = Math.max(c.cam.horizonY, c.cam.h * 0.2);
  for (let i = 0; i < bands.length; i++) {
    const [role, f] = bands[i]!;
    const y0 = i === 0 ? top : Math.max(top, hy * f);
    const y1 = i + 1 < bands.length ? Math.min(bottom, hy * bands[i + 1]![1] + 2) : bottom;
    if (y1 <= y0 || role === 'white') continue;
    emit(c, 'fill', rectPts(x0, y0, x1 - x0, y1 - y0), role, `${part}.${i}`, { smooth: false, shade: true, shadeDir: 'top' });
  }
}

function sunMoon(c: Ctx, s: Setting): void {
  const f = farMap(c.cam);
  if (s.pieces.includes('moon')) {
    const r = 15 * f.fs;
    const x = f.X(150);
    const y = Math.min(c.cam.horizonY * 0.3, c.cam.h * 0.22);
    emit(c, 'shape', ellipsePts(x, y, r, r, 28), 'lamp', 'moon', { weight: FAR });
    const rng = mulberry32(seedOf('stars', c.key));
    for (let i = 0; i < 14; i++) {
      const sx = f.X(-400 + rng() * 800);
      const sy = rng() * c.cam.horizonY * 0.75;
      const k = (1.2 + rng() * 1.6) * Math.min(2, f.fs);
      const star: Pt[] = [[sx, sy - k * 2], [sx + k * 0.5, sy - k * 0.5], [sx + k * 2, sy], [sx + k * 0.5, sy + k * 0.5], [sx, sy + k * 2], [sx - k * 0.5, sy + k * 0.5], [sx - k * 2, sy], [sx - k * 0.5, sy - k * 0.5]];
      emit(c, 'fill', star, 'white', `star.${i}`, { smooth: false });
    }
    return;
  }
  if (!s.pieces.includes('sun')) return;
  const pos: Record<Setting['time'], [number, number, string]> = {
    dusk: [225, -32, 'sun'],
    dawn: [-120, -32, 'sun'],
    morning: [-150, -60, 'lamp'],
    day: [140, -140, 'lamp'],
    night: [0, 0, 'lamp'],
  };
  const [fx, fy, role] = pos[s.time];
  const r = 30 * f.fs;
  const y = Math.max(r + 6, f.Y(fy));
  emit(c, 'shape', ellipsePts(f.X(fx), y, r, r, 36), role, 'sun', { weight: FAR });
}

function hills(c: Ctx): void {
  const f = farMap(c.cam);
  const rng = mulberry32(seedOf('hills', c.key));
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const ridge = (fx: number) => 26 + 13 * Math.sin(fx / 150 + ph[0]!) + 7 * Math.sin(fx / 61 + ph[1]!) + 3 * Math.sin(fx / 23 + ph[2]!);
  const pts: Pt[] = [];
  const step = 10;
  for (let x = -30; x <= c.cam.w + 30; x += step) pts.push([x, f.Y(-ridge(f.fx(x)))]);
  pts.push([c.cam.w + 30, c.cam.h + 30], [-30, c.cam.h + 30]);
  emit(c, 'shape', pts, 'hill', 'hills', { weight: FAR, shade: true });
}

function houses(c: Ctx): void {
  const f = farMap(c.cam);
  const roofs = ['red', 'navy', 'brown', 'teal'];
  const fx0 = f.fx(-40);
  const fx1 = f.fx(c.cam.w + 40);
  const pitch = 150;
  for (let i = Math.floor(fx0 / pitch) - 1; i <= Math.ceil(fx1 / pitch) + 1; i++) {
    const rng = mulberry32(seedOf('house', i));
    const cx = i * pitch + (rng() - 0.5) * 30;
    const hw = 42 + rng() * 14;
    const wallH = 40 + rng() * 14;
    const roofH = 24 + rng() * 12;
    const base = 6;
    const X = (dx: number) => f.X(cx + dx);
    const Y = (dy: number) => f.Y(dy);
    emit(c, 'shape', [[X(-hw), Y(base)], [X(hw), Y(base)], [X(hw), Y(base - wallH)], [X(-hw), Y(base - wallH)]], 'white', `house.${i}`, { weight: FAR, smooth: false, shade: true });
    emit(c, 'shape', [[X(-hw - 7), Y(base - wallH + 1)], [X(hw + 7), Y(base - wallH + 1)], [X(0), Y(base - wallH - roofH)]], roofs[(i % 4 + 4) % 4], `house.${i}.roof`, { weight: FAR, smooth: false, shade: true });
    const dx = (rng() - 0.5) * hw;
    emit(c, 'shape', [[X(dx - 6), Y(base)], [X(dx + 6), Y(base)], [X(dx + 6), Y(base - 20)], [X(dx - 6), Y(base - 20)]], 'brown', `house.${i}.door`, { weight: FAR * 0.8, smooth: false });
    const wx = dx > 0 ? -hw * 0.5 : hw * 0.5;
    emit(c, 'shape', [[X(wx - 9), Y(base - 18)], [X(wx + 9), Y(base - 18)], [X(wx + 9), Y(base - 32)], [X(wx - 9), Y(base - 32)]], 'denim', `house.${i}.window`, { weight: FAR * 0.8, smooth: false });
  }
  // a hedge line in front of the houses
  const pts: Pt[] = [];
  for (let x = -30; x <= c.cam.w + 30; x += 8) {
    const fx = f.fx(x);
    pts.push([x, f.Y(-2 - 4 * Math.abs(Math.sin(fx / 14)))]);
  }
  pts.push([c.cam.w + 30, c.cam.h + 30], [-30, c.cam.h + 30]);
  emit(c, 'shape', pts, 'leaf', 'hedge', { weight: FAR, shade: true });
}

// ---------------------------------------------------------------- near pieces (world units)

function ground(c: Ctx): void {
  const top = Math.max(c.cam.horizonY + 4, P(c, 0, -6)[1]);
  emit(c, 'shape', rectPts(-30, top, c.cam.w + 60, c.cam.h + 40 - top), 'ground', 'ground', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
}

function pavement(c: Ctx): void {
  const top = Math.max(c.cam.horizonY + 4, P(c, 0, -12)[1]);
  const kerb = P(c, 0, 16)[1];
  emit(c, 'shape', rectPts(-30, top, c.cam.w + 60, kerb - top), 'white', 'pavement', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
  emit(c, 'shape', rectPts(-30, kerb, c.cam.w + 60, c.cam.h + 40 - kerb), 'denim', 'road', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
  // paving joints
  const x0 = Math.floor((camX(c.cam) - c.cam.w / c.cam.s) / 60) * 60;
  for (let x = x0; x < camX(c.cam) + c.cam.w / c.cam.s; x += 60) {
    emit(c, 'line', [P(c, x, 15), P(c, x + 6, -10)], undefined, `pave.${x}`, { closed: false, smooth: false, weight: FAR * 0.8 });
  }
}

function lamp(c: Ctx, x: number): void {
  emit(c, 'shape', T(c, [[x, 3], [x, -154]], 5.4), 'metal', 'lamp.post', { weight: MID });
  emit(c, 'shape', [P(c, x - 10.8, -152.3), P(c, x + 10.8, -152.3), P(c, x + 6.2, -169), P(c, x - 6.2, -169)], 'lamp', 'lamp.head', { smooth: false, weight: MID });
  emit(c, 'shape', [P(c, x - 9.2, -169), P(c, x + 9.2, -169), P(c, x, -176.9)], 'metal', 'lamp.cap', { smooth: false, weight: MID });
}

function tree(c: Ctx, x: number, season: Setting['season'], i: number): void {
  emit(c, 'shape', T(c, [[x, 4.6], [x - 4.6, -83], [x + 6, -129]], 15.4), 'trunk', `tree.${i}.trunk`, { weight: MID });
  if (season === 'winter') return;
  const blob: Pt[] = [];
  for (let k = 0; k < 42; k++) {
    const t = (2 * Math.PI * k) / 42;
    const m = 1 + 0.1 * Math.sin(7 * t);
    blob.push(P(c, x - 9 + 60 * m * Math.cos(t), -152 + 48 * m * Math.sin(t)));
  }
  emit(c, 'shape', blob, season === 'autumn' ? 'mustard' : 'leaf', `tree.${i}.leaves`, { weight: MID, shade: true });
}

function bench(c: Ctx, x: number, seat: number): void {
  const y = -seat;
  for (const s of [-1, 1]) emit(c, 'shape', T(c, [[x + s * 86.2, y - 3.1], [x + s * 86.2, y - 55.4]], 4.6), 'metal', `bench.post.${s}`, { weight: NEAR });
  emit(c, 'shape', R(c, x - 98.5, y - 53.8, x + 98.5, y - 45.3), 'wood', 'bench.back.0', { smooth: false, weight: NEAR, shade: true });
  emit(c, 'shape', R(c, x - 98.5, y - 38.5, x + 98.5, y - 30), 'wood', 'bench.back.1', { smooth: false, weight: NEAR, shade: true });
  for (const s of [-1, 1]) emit(c, 'shape', T(c, [[x + s * 80, y + 3.1], [x + s * 83, 2.3]], 5.4), 'metal', `bench.leg.${s}`, { weight: NEAR });
  emit(c, 'shape', R(c, x - 101.5, y - 1.5, x + 101.5, y + 6.2), 'wood', 'bench.seat', { smooth: false, weight: NEAR, shade: true });
}

const WALL_ROLE: Record<string, string> = { office: 'denim', kitchen: 'lamp', room: 'sky2', garage: 'sun' };

function wall(c: Ctx, s: Setting): void {
  const fy = c.cam.horizonY;
  const role = s.place === 'office' && s.time === 'night' ? 'sky3' : WALL_ROLE[s.place] ?? 'sky1';
  emit(c, 'fill', rectPts(-30, -30, c.cam.w + 60, fy + 30), role, 'wall', { smooth: false, shade: true });
}

function floor(c: Ctx, s: Setting): void {
  const fy = c.cam.horizonY;
  const role = s.place === 'garage' ? 'white' : 'wood';
  const pts = rectPts(-30, fy, c.cam.w + 60, c.cam.h + 40 - fy);
  if (s.place === 'garage') emit(c, 'shape', pts, role, 'floor', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
  else {
    emit(c, 'fill', pts, role, 'floor', { smooth: false, shade: true });
    emit(c, 'line', [[-30, fy], [c.cam.w + 30, fy]], undefined, 'floor.edge', { closed: false, smooth: false, weight: MID });
  }
  // skirting board
  emit(c, 'line', [[-30, fy - 5 * c.cam.s], [c.cam.w + 30, fy - 5 * c.cam.s]], undefined, 'skirting', { closed: false, smooth: false, weight: FAR });
}

function windowPiece(c: Ctx, s: Setting, x: number, w = 96, y0 = -178, y1 = -98): void {
  emit(c, 'shape', R(c, x - w / 2 - 6, y0 - 6, x + w / 2 + 6, y1 + 6), 'white', 'window.frame', { smooth: false, weight: MID });
  // the pane shows the sky for the time of day (its own small sky, in panel space)
  const [px0, py0] = P(c, x - w / 2, y0);
  const [px1, py1] = P(c, x + w / 2, y1);
  const bands = SKIES[s.time];
  for (let i = 0; i < bands.length; i++) {
    const [role, f] = bands[i]!;
    if (role === 'white') continue;
    const a = py0 + (py1 - py0) * f;
    const b = i + 1 < bands.length ? py0 + (py1 - py0) * bands[i + 1]![1] : py1;
    emit(c, 'fill', rectPts(px0, a, px1 - px0, b - a), role, `window.sky.${i}`, { smooth: false, shade: true });
  }
  if (s.time === 'night') {
    const r = Math.min(px1 - px0, py1 - py0) * 0.13;
    emit(c, 'shape', ellipsePts(px0 + (px1 - px0) * 0.7, py0 + (py1 - py0) * 0.3, r, r, 20), 'lamp', 'window.moon', { weight: FAR });
  }
  emit(c, 'line', [P(c, x, y0), P(c, x, y1)], undefined, 'window.mullion', { closed: false, smooth: false, weight: MID });
  emit(c, 'line', [P(c, x - w / 2, (y0 + y1) / 2), P(c, x + w / 2, (y0 + y1) / 2)], undefined, 'window.transom', { closed: false, smooth: false, weight: MID });
  emit(c, 'line', [P(c, x - w / 2, y0), P(c, x + w / 2, y0), P(c, x + w / 2, y1), P(c, x - w / 2, y1)], undefined, 'window.pane', { smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x - w / 2 - 12, y1 + 6, x + w / 2 + 12, y1 + 12), 'white', 'window.sill', { smooth: false, weight: MID });
}

function desk(c: Ctx, x: number, night: boolean): void {
  emit(c, 'shape', R(c, x + 24, -50, x + 72, 0), 'wood', 'desk.drawers', { smooth: false, weight: NEAR, shade: true });
  for (const [i, y] of [-34, -18].entries()) emit(c, 'line', [P(c, x + 24, y), P(c, x + 72, y)], undefined, `desk.drawer.${i}`, { closed: false, smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x - 76, -50, x - 68, 0), 'wood', 'desk.leg', { smooth: false, weight: NEAR });
  emit(c, 'shape', R(c, x - 80, -57, x + 78, -50), 'wood', 'desk.top', { smooth: false, weight: NEAR, shade: true });
  emit(c, 'shape', T(c, [[x - 8, -58], [x - 8, -70]], 5), 'dark', 'desk.monitor.stand', { weight: NEAR });
  emit(c, 'shape', R(c, x - 44, -112, x + 28, -68), 'dark', 'desk.monitor', { smooth: false, weight: NEAR });
  emit(c, 'shape', R(c, x - 40, -108, x + 24, -72), night ? 'lamp' : 'denim', 'desk.screen', { smooth: false, weight: FAR, shade: !night });
  emit(c, 'shape', R(c, x + 44, -70, x + 56, -57), 'white', 'desk.mug', { smooth: false, weight: FAR });
}

function fridge(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 36, -182, x + 36, 0), 'white', 'fridge', { smooth: false, weight: NEAR, shade: true });
  emit(c, 'line', [P(c, x - 36, -128), P(c, x + 36, -128)], undefined, 'fridge.split', { closed: false, smooth: false, weight: MID });
  emit(c, 'shape', T(c, [[x + 26, -160], [x + 26, -140]], 3.5), 'metal', 'fridge.handle.0', { weight: MID });
  emit(c, 'shape', T(c, [[x + 26, -116], [x + 26, -84]], 3.5), 'metal', 'fridge.handle.1', { weight: MID });
  emit(c, 'shape', R(c, x - 22, -168, x - 4, -152), 'red', 'fridge.note', { smooth: false, weight: FAR });
}

function counter(c: Ctx, x0: number, x1: number): void {
  emit(c, 'shape', R(c, x0, -58, x1, 0), 'wood', 'counter', { smooth: false, weight: NEAR, shade: true });
  for (let x = x0 + 58, i = 0; x < x1 - 10; x += 58, i++) emit(c, 'line', [P(c, x, -52), P(c, x, -6)], undefined, `counter.door.${i}`, { closed: false, smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x0 - 6, -64, x1 + 6, -57), 'white', 'counter.top', { smooth: false, weight: NEAR });
  emit(c, 'shape', [P(c, x0 + 30, -64), P(c, x0 + 62, -64), P(c, x0 + 58, -84), P(c, x0 + 34, -84)], 'red', 'counter.pot', { weight: MID, shade: true });
}

function shelf(c: Ctx, x: number): void {
  for (const [i, y] of [-128, -78].entries()) {
    emit(c, 'shape', R(c, x - 56, y, x + 56, y + 5), 'wood', `shelf.${i}`, { smooth: false, weight: MID });
    emit(c, 'line', [P(c, x - 44, y + 5), P(c, x - 44, y + 18), P(c, x - 32, y + 5)], undefined, `shelf.${i}.bracket.0`, { closed: false, smooth: false, weight: FAR });
    emit(c, 'line', [P(c, x + 44, y + 5), P(c, x + 44, y + 18), P(c, x + 32, y + 5)], undefined, `shelf.${i}.bracket.1`, { closed: false, smooth: false, weight: FAR });
  }
  emit(c, 'shape', R(c, x - 50, -158, x - 12, -128), 'wood', 'shelf.box.0', { smooth: false, weight: FAR, shade: true });
  emit(c, 'shape', R(c, x - 6, -148, x + 14, -128), 'red', 'shelf.can', { smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x + 20, -152, x + 50, -128), 'teal', 'shelf.box.1', { smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x - 46, -104, x + 2, -78), 'wood', 'shelf.box.2', { smooth: false, weight: FAR, shade: true });
}

function bike(c: Ctx, x: number, y: number): void {
  const r = 21;
  const a: Pt = [x - 34, y];
  const b: Pt = [x + 34, y];
  emit(c, 'line', E(c, a[0], a[1], r, r), undefined, 'bike.wheel.0', { weight: MID });
  emit(c, 'line', E(c, b[0], b[1], r, r), undefined, 'bike.wheel.1', { weight: MID });
  const seat: Pt = [x - 10, y - 30];
  const bar: Pt = [x + 24, y - 34];
  const crank: Pt = [x - 4, y + 2];
  emit(c, 'line', [P(c, ...a), P(c, ...crank), P(c, ...seat), P(c, ...a)], undefined, 'bike.rear', { smooth: false, weight: MID });
  emit(c, 'line', [P(c, ...seat), P(c, x + 20, y - 26), P(c, ...crank)], undefined, 'bike.front', { smooth: false, weight: MID });
  emit(c, 'line', [P(c, x + 20, y - 26), P(c, ...b)], undefined, 'bike.fork', { closed: false, smooth: false, weight: MID });
  emit(c, 'line', [P(c, x + 20, y - 26), P(c, ...bar), P(c, x + 32, y - 36)], undefined, 'bike.bars', { closed: false, smooth: false, weight: MID });
  emit(c, 'shape', [P(c, x - 20, y - 33), P(c, x - 2, y - 33), P(c, x - 6, y - 29), P(c, x - 18, y - 29)], 'dark', 'bike.saddle', { weight: FAR });
  // hooks on the wall
  emit(c, 'line', [P(c, a[0], a[1] - r - 6), P(c, a[0], a[1] - r)], undefined, 'bike.hook.0', { closed: false, smooth: false, weight: FAR });
  emit(c, 'line', [P(c, b[0], b[1] - r - 6), P(c, b[0], b[1] - r)], undefined, 'bike.hook.1', { closed: false, smooth: false, weight: FAR });
}

function garageDoor(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 90, -196, x + 90, 0), 'white', 'garage-door', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
  for (let y = -170, i = 0; y < 0; y += 26, i++) emit(c, 'line', [P(c, x - 90, y), P(c, x + 90, y)], undefined, `garage-door.rib.${i}`, { closed: false, smooth: false, weight: FAR });
}

function seatPiece(c: Ctx, st: Sitter): void {
  const { x, facing, seat } = st;
  const y = -seat.height;
  const tag = `seat.${st.id}`;
  if (seat.kind === 'chair') {
    const bx = x - facing * 20;
    emit(c, 'shape', R(c, bx - 6, y - 52, bx + 6, y - 2), 'dark', `${tag}.back`, { smooth: false, weight: NEAR });
    emit(c, 'shape', T(c, [[x, y + 4], [x, -8]], 5), 'metal', `${tag}.pole`, { weight: NEAR });
    emit(c, 'shape', T(c, [[x - 22, -4], [x + 22, -4]], 4), 'metal', `${tag}.base`, { weight: NEAR });
    for (const s of [-1, 1]) emit(c, 'shape', E(c, x + s * 22, -2.5, 3, 3, 10), 'dark', `${tag}.wheel.${s}`, { weight: FAR });
    emit(c, 'shape', R(c, x - 24, y - 2, x + 24, y + 6), 'dark', `${tag}.seat`, { smooth: false, weight: NEAR });
  } else if (seat.kind === 'stool') {
    for (const s of [-1, 1]) emit(c, 'shape', T(c, [[x + s * 12, y + 4], [x + s * 18, 0]], 4), 'wood', `${tag}.leg.${s}`, { weight: NEAR });
    emit(c, 'shape', R(c, x - 20, y - 1, x + 20, y + 6), 'wood', `${tag}.seat`, { smooth: false, weight: NEAR, shade: true });
  } else if (seat.kind === 'crate') {
    emit(c, 'shape', R(c, x - 26, y, x + 26, 0), 'wood', `${tag}.crate`, { smooth: false, weight: NEAR, shade: true });
    emit(c, 'line', [P(c, x - 26, y / 2), P(c, x + 26, y / 2)], undefined, `${tag}.crate.slat`, { closed: false, smooth: false, weight: FAR });
  }
}

/** All backdrop prims for one panel, back to front, in panel coordinates. */
export function buildBackdrop(input: BackdropInput): Prim[] {
  const { setting: s, cam } = input;
  const c: Ctx = { cam, out: [], key: s.place };
  const has = (p: string) => s.pieces.includes(p as never);
  if (s.place === 'none' && !has('sky')) {
    for (const st of input.sitters) seatPiece(c, st);
    return c.out;
  }
  if (s.indoor) {
    wall(c, s);
    if (has('garage-door')) garageDoor(c, 250);
    floor(c, s);
    if (has('window')) {
      const wx = s.place === 'kitchen' ? 175 : s.place === 'office' ? -175 : -140;
      if (s.place !== 'garage') windowPiece(c, s, wx);
    }
    if (has('shelf')) shelf(c, -110);
    if (has('bike')) bike(c, 72, -128);
    if (has('fridge')) fridge(c, -185);
    if (has('counter')) counter(c, 80, 330);
  } else {
    sky(c, s.time);
    sunMoon(c, s);
    if (has('houses')) houses(c);
    else if (has('hills')) hills(c);
    if (has('kerb')) pavement(c);
    else ground(c);
    if (has('lamp')) lamp(c, -160);
    if (has('tree')) {
      if (has('houses')) {
        tree(c, -250, s.season, 0);
        tree(c, 235, s.season, 1);
      } else tree(c, 178, s.season, 0);
    }
  }
  if (has('desk')) desk(c, input.deskX ?? 0, s.time === 'night');
  if (has('bench')) bench(c, 0, s.seat.height);
  for (const st of input.sitters) if (s.seat.kind !== 'bench' && s.seat.kind !== 'kerb') seatPiece(c, st);
  return c.out;
}
