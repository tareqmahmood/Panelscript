/**
 * Parametric backdrop pieces, emitted as Prims with palette roles for the Inker.
 * Proportions and depth weights follow the milestone-1 style study (removed; its
 * panel_one, divided by its scale 1.3): background lines are thinner than figures
 * (far 0.55, mid 0.7, near props 0.8 of the style's line weight).
 *
 * Coordinates: near pieces are authored in world units (ground y = 0, y down, character px)
 * and mapped through the camera; sky bands are panel-space; far pieces (hills, sun, houses)
 * use a parallax layer anchored to the horizon so they read as distant and stay consistent
 * across panels.
 */
import type { Pt } from '../../core/geom.ts';
import { ellipsePts, rectPts } from '../../core/geom.ts';
import type { Prim } from '../../core/prim.ts';
import { mulberry32, seedOf } from '../../core/prng.ts';
import type { Camera, ShotSize } from './camera.ts';
import { avoidWorld, camX, E, emit, FAR, MID, NEAR, P, R, SKIES, surface, T } from './draw.ts';
import type { Ctx, PanelBox, Surface } from './draw.ts';
import { buildInterior } from './interior.ts';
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
  /** World x of the desk (office), usually in front of the first sitter. */
  deskX?: number;
  /** Which way the desk sitter works (1: desk on their right, -1: on their left). */
  deskDir?: number;
  /** A laptop stands on the desk: leave the monitor off. */
  deskLaptop?: boolean;
  /** Shot size (default wide): medium and closer shots cheat set pieces into frame. */
  shot?: ShotSize;
  /** Panel boxes of the heads: busy pieces keep out from behind them. */
  heads?: readonly PanelBox[];
  /** A prop stands on the desk: leave the desk's own mug off. */
  deskProps?: boolean;
}

export interface Scenery {
  prims: Prim[];
  /** Panel boxes balloons should keep clear of (lamp heads, clocks, pendant lamps). */
  avoid: PanelBox[];
  /** Set-piece tops props can stand on, plus the floor. */
  surfaces: Surface[];
}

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
  avoidWorld(c, x - 13, -180, x + 13, -148);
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
  surface(c, 'bench', x - 98, x + 98, y - 1.5);
}

/**
 * An office desk with a monitor. `dir` is the side the sitter works from: 1 when the desk stands
 * to the sitter's right (they face right), -1 mirrored, so the drawers and the monitor's far end
 * are always away from the chair.
 */
function desk(c: Ctx, x: number, night: boolean, clear = false, dir = 1, monitor = true): void {
  const X = (v: number) => x + dir * v;
  const RR = (x0: number, y0: number, x1: number, y1: number) => R(c, Math.min(X(x0), X(x1)), y0, Math.max(X(x0), X(x1)), y1);
  if (night && monitor) {
    // the screen's glow on the wall behind it
    emit(c, 'fill', E(c, X(-8), -92, 86, 58, 36), 'denim', 'desk.glow.1');
    emit(c, 'fill', E(c, X(-8), -92, 60, 40, 36), 'lamp', 'desk.glow.0', { shade: true, opacity: 0.8 });
  }
  emit(c, 'shape', RR(24, -50, 72, 0), 'wood', 'desk.drawers', { smooth: false, weight: NEAR, shade: true });
  for (const [i, y] of [-34, -18].entries()) emit(c, 'line', [P(c, X(24), y), P(c, X(72), y)], undefined, `desk.drawer.${i}`, { closed: false, smooth: false, weight: FAR });
  emit(c, 'shape', RR(-76, -50, -68, 0), 'wood', 'desk.leg', { smooth: false, weight: NEAR });
  emit(c, 'shape', RR(-80, -57, 78, -50), 'wood', 'desk.top', { smooth: false, weight: NEAR, shade: true });
  if (monitor) {
    emit(c, 'shape', T(c, [[X(-8), -58], [X(-8), -70]], 5), 'dark', 'desk.monitor.stand', { weight: NEAR });
    emit(c, 'shape', RR(-44, -112, 28, -68), 'dark', 'desk.monitor', { smooth: false, weight: NEAR });
    emit(c, 'shape', RR(-40, -108, 24, -72), night ? 'lamp' : 'denim', 'desk.screen', { smooth: false, weight: FAR, shade: !night });
  }
  if (!clear) emit(c, 'shape', RR(44, -70, 56, -57), 'white', 'desk.mug', { smooth: false, weight: FAR });
  surface(c, 'desk', Math.min(X(-80), X(78)), Math.max(X(-80), X(78)), -57);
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
  } else if (seat.kind === 'side-chair') {
    // a plain wooden chair: back behind the sitter, four legs
    const bx = x - (facing || 1) * 20;
    emit(c, 'shape', R(c, bx - 4, y - 58, bx + 4, 0), 'wood', `${tag}.back`, { smooth: false, weight: NEAR });
    emit(c, 'shape', R(c, Math.min(bx, x) - 4, y - 54, Math.max(bx, x) + 4, y - 46), 'wood', `${tag}.rail`, { smooth: false, weight: NEAR });
    emit(c, 'shape', R(c, x + (facing || 1) * 18 - 3, y + 4, x + (facing || 1) * 18 + 3, 0), 'wood', `${tag}.leg`, { smooth: false, weight: NEAR });
    emit(c, 'shape', R(c, x - 24, y - 1, x + 24, y + 6), 'wood', `${tag}.seat`, { smooth: false, weight: NEAR, shade: true });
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
  return buildScenery(input).prims;
}

const CLOSE_SET_SCALE: Record<ShotSize, number> = { wide: 1, medium: 1, 'close-up': 0.6, 'extreme close-up': 0.5 };

/**
 * The camera interior sets are drawn through. Close-ups see the back wall as if it were further
 * away (scaled down about the heads), so a recognisable slice of the room shows behind the face.
 */
export function setCamera(cam: Camera, shot: ShotSize, heads: readonly PanelBox[]): Camera {
  const k = CLOSE_SET_SCALE[shot];
  if (k === 1) return cam;
  let px = cam.w / 2, py = cam.h * 0.45;
  if (heads.length) {
    px = heads.reduce((a, h) => a + h.x + h.w / 2, 0) / heads.length;
    py = heads.reduce((a, h) => a + h.y + h.h / 2, 0) / heads.length;
  }
  return { ...cam, s: cam.s * k, tx: px + (cam.tx - px) * k, ty: py + (cam.ty - py) * k };
}

/** Backdrop prims plus the balloon keep-out boxes for the set pieces. */
export function buildScenery(input: BackdropInput): Scenery {
  const { setting: s, cam } = input;
  const heads = input.heads ?? [];
  const shot = input.shot ?? 'wide';
  const c: Ctx = { cam, out: [], key: s.place, heads, avoid: [], surfaces: [] };
  const has = (p: string) => s.pieces.includes(p as never);
  const floor = (): Surface => ({ name: 'floor', x0: -40, x1: cam.w + 40, y: cam.ty, s: cam.s });
  if (s.place === 'none' && !has('sky')) {
    for (const st of input.sitters) seatPiece(c, st);
    return { prims: c.out, avoid: c.avoid, surfaces: [...c.surfaces!, floor()] };
  }
  if (s.indoor) {
    const sc: Ctx = { ...c, cam: setCamera(cam, shot, heads) };
    buildInterior(sc, { setting: s, cam: sc.cam, shot });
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
  if (has('desk')) desk(c, input.deskX ?? 0, s.time === 'night', input.deskProps, input.deskDir ?? 1, !input.deskLaptop);
  if (has('bench')) bench(c, 0, s.seat.height);
  for (const st of input.sitters) if (s.seat.kind !== 'bench' && s.seat.kind !== 'kerb') seatPiece(c, st);
  return { prims: c.out, avoid: c.avoid, surfaces: [...c.surfaces!, floor()] };
}

/** A small side table (world units, drawn at panel scale `cam`) for a prop whose surface the set lacks. */
export function sideTable(cam: Camera, x: number, key: string): { prims: Prim[]; surface: Surface } {
  const c: Ctx = { cam, out: [], key, heads: [], avoid: [], surfaces: [] };
  for (const s of [-1, 1]) emit(c, 'shape', R(c, x + s * 26 - 3, -50, x + s * 26 + 3, 0), 'wood', `table.${key}.leg.${s}`, { smooth: false, weight: NEAR });
  emit(c, 'shape', R(c, x - 36, -56, x + 36, -49), 'wood', `table.${key}.top`, { smooth: false, weight: NEAR, shade: true });
  surface(c, 'table', x - 34, x + 34, -56);
  return { prims: c.out, surface: c.surfaces![0]! };
}
