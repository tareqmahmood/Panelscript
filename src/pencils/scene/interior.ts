/**
 * Interior sets: back wall, floor and wall pieces for indoor places, lit for the time of day.
 *
 * - Every place has a canonical layout (world x of each piece), so wide shots of the same room agree.
 * - Medium and close shots "cheat" the set the way film does: when a side of the frame would show
 *   bare wall, the most recognisable piece on that side slides in to the frame edge (a fridge
 *   corner, the window). Close-ups also draw the set through a wider "set camera" (as if the wall
 *   were further away), so a recognisable slice of the room shows behind the head.
 * - Busy pieces (bikes, shelves, posters, clocks, lamps) never sit right behind a head: they shift
 *   outward or are left out. Small marks (chalk, LEDs, book spines) are dropped behind heads.
 * - Time of day: dusk warms the wall and casts long window light; morning and dawn cast bright
 *   window patches; night darkens the wall, fills windows with a night sky and lights the lamps.
 */
import type { Pt } from '../../core/geom.ts';
import { ellipsePts, rectPts } from '../../core/geom.ts';
import { mulberry32, seedOf } from '../../core/prng.ts';
import type { Camera, ShotSize } from './camera.ts';
import { avoidWorld, boxesOverlap, clipBelow, detail, E, emit, FAR, MID, NEAR, P, R, SKIES, surface, T } from './draw.ts';
import type { Ctx, PanelBox } from './draw.ts';
import type { PieceName, Place, Setting } from './settings.ts';

/** World y of the base of the back wall (the floor runs from here to the front). */
const WALL_BASE = -34;

interface PieceDef {
  /** Extents relative to the piece x, in world units: [x0, x1, y0, y1]. */
  ext: [number, number, number, number];
  /** Busy outline that reads as a halo behind a head: shift it away or leave it out. */
  busy?: boolean;
  /** How strongly the piece says "this room" (0 = never slid into a tight shot). */
  salience: number;
  draw: (c: Ctx, x: number, s: Setting) => void;
  /** Light it throws on the wall (drawn under every piece). */
  glow?: (c: Ctx, x: number, s: Setting) => void;
}

const LAYOUT: Partial<Record<Place, Partial<Record<PieceName, number>>>> = {
  kitchen: { fridge: -185, window: 175, counter: 205, pendant: 110, plant: -290 },
  office: { window: -175, plant: -275, whiteboard: 215, clock: 345, bookcase: 330 },
  room: { window: -140, bookcase: 190, plant: -255 },
  bedroom: { window: -150, bed: 200, nightstand: 330, poster: -300, plant: -300 },
  garage: { shelf: -110, bike: 120, 'garage-door': 290 },
  cafe: { window: -205, espresso: 195, menu: 195, pendant: 60, plant: -330 },
  'server-room': {},
  classroom: { chalkboard: -30, clock: 170, window: 270, whiteboard: -30 },
};

const DEFAULT_X: Partial<Record<PieceName, number>> = {
  window: -160, fridge: -200, counter: 220, shelf: -120, bike: 90, 'garage-door': 260, bed: 230, nightstand: 100,
  poster: -280, pendant: 120, menu: 200, espresso: 200, chalkboard: -40, whiteboard: 220, clock: 150, bookcase: 260, plant: -280,
};

/** Wall colour by day, per place. */
const WALL_ROLE: Record<string, string> = {
  office: 'denim', kitchen: 'lamp', room: 'sky3', garage: 'sun', bedroom: 'sky1', cafe: 'sky2', 'server-room': 'sky3', classroom: 'leaf',
};

const windowW = (s: Setting): number => (s.place === 'cafe' ? 150 : 96);

function defs(s: Setting): Partial<Record<PieceName, PieceDef>> {
  const ww = windowW(s);
  return {
    window: { ext: [-ww / 2 - 12, ww / 2 + 12, -190, -86], salience: 3, draw: (c, x) => windowPiece(c, s, x, ww) },
    fridge: { ext: [-36, 36, -182, 0], salience: 3, draw: (c, x) => fridge(c, x) },
    counter: { ext: [-125, 125, -84, 0], salience: 1, draw: (c, x) => counter(c, x - 125, x + 125) },
    shelf: { ext: [-56, 56, -158, -60], busy: true, salience: 2, draw: (c, x) => shelf(c, x) },
    // hung by the front wheel: narrow, so it fits beside a head instead of behind it
    bike: { ext: [-36, 36, -200, -66], busy: true, salience: 2, draw: (c, x) => bike(c, x, -130, true) },
    'garage-door': { ext: [-90, 90, -196, 0], salience: 1, draw: (c, x) => garageDoor(c, x) },
    bed: { ext: [-100, 100, -98, 0], salience: 2, draw: (c, x) => bed(c, x) },
    nightstand: { ext: [-24, 24, -118, 0], busy: true, salience: 2, draw: (c, x) => nightstand(c, x, s),
      glow: (c, x) => lampsOn(s) && lampPool(c, s, x, -96, 46, 40, 'nightstand.lamp') },
    poster: { ext: [-30, 30, -205, -125], busy: true, salience: 1, draw: (c, x) => poster(c, x) },
    pendant: { ext: [-20, 20, -330, -205], busy: true, salience: 0, draw: (c, x) => pendant(c, x, s),
      glow: (c, x) => lampsOn(s) && lampPool(c, s, x, -186, 74, 50, 'pendant') },
    menu: { ext: [-62, 62, -232, -150], salience: 2, draw: (c, x) => menuBoard(c, x) },
    espresso: { ext: [-110, 110, -122, 0], salience: 2, draw: (c, x) => espressoBar(c, x) },
    chalkboard: { ext: [-120, 120, -214, -104], salience: 3, draw: (c, x) => board(c, x, 'dark', 'chalk') },
    whiteboard: { ext: [-90, 90, -206, -112], salience: 2, draw: (c, x) => board(c, x, 'white', 'marker') },
    clock: { ext: [-15, 15, -246, -216], busy: true, salience: 1, draw: (c, x) => clock(c, x, s) },
    bookcase: { ext: [-52, 52, -196, 0], salience: 2, draw: (c, x) => bookcase(c, x) },
    plant: { ext: [-26, 26, -96, 0], salience: 1, draw: (c, x) => plant(c, x) },
  };
}

// ---------------------------------------------------------------- staging the set

interface Placed {
  name: PieceName;
  x: number;
  def: PieceDef;
}

/** Panel box of a placed piece under the context's camera. */
function panelBox(c: Ctx, p: Placed): PanelBox {
  const [x0, x1, y0, y1] = p.def.ext;
  const a = P(c, p.x + x0, y0);
  const b = P(c, p.x + x1, y1);
  return { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] };
}

const visibleW = (c: Ctx, b: PanelBox): number => Math.max(0, Math.min(c.cam.w, b.x + b.w) - Math.max(0, b.x));

/**
 * Canonical layout, then (medium and closer) slide one recognisable piece into each bare side
 * of the frame, then move busy pieces out from behind heads.
 */
export function arrangeSet(c: Ctx, s: Setting, shot: ShotSize): Placed[] {
  const d = defs(s);
  const layout = LAYOUT[s.place] ?? {};
  const placed: Placed[] = [];
  for (const name of s.pieces) {
    const def = d[name];
    if (!def) continue;
    if (s.place === 'garage' && name === 'window') continue;
    if (name === 'whiteboard' && s.pieces.includes('chalkboard')) continue;
    // an unlit ceiling lamp cut by the top edge of a close-up is just clutter
    if (name === 'pendant' && shot !== 'wide' && shot !== 'medium' && !lampsOn(s)) continue;
    const x = layout[name] ?? DEFAULT_X[name] ?? 0;
    placed.push({ name, x, def });
  }
  const { w } = c.cam;
  // busy pieces: out from behind heads (shift outward; leave out if mostly off-panel or clashing)
  const hitsHead = (b: PanelBox) => c.heads.some((h) => boxesOverlap(b, h, 14));
  const clear = (list: Placed[], fixed: readonly Placed[]): Placed[] => {
    const out: Placed[] = [];
    for (const p of list) {
      if (!p.def.busy || !c.heads.length || !hitsHead(panelBox(c, p))) {
        out.push(p);
        continue;
      }
      // candidate spots: just left or right of each head; nearest to the original that clears
      // every head, stays mostly on screen and doesn't land on another piece
      const x0 = p.x;
      const b0 = panelBox(c, p);
      const xs: number[] = [];
      for (const h of c.heads) {
        xs.push(x0 + (h.x + h.w + 16 - b0.x) / c.cam.s, x0 + (h.x - 16 - (b0.x + b0.w)) / c.cam.s);
      }
      xs.sort((a, b) => Math.abs(a - x0) - Math.abs(b - x0));
      let found: number | undefined;
      for (const x of xs) {
        const q = { ...p, x };
        const b = panelBox(c, q);
        if (hitsHead(b)) continue;
        if (visibleW(c, b) < Math.min(0.12 * w, 0.3 * b.w)) continue;
        if (out.concat(fixed).some((o) => o.name !== p.name && boxesOverlap(panelBox(c, o), b, -4))) continue;
        found = x;
        break;
      }
      if (found !== undefined) out.push({ ...p, x: found });
    }
    return out;
  };
  let kept = clear(placed, placed.filter((q) => !q.def.busy));
  if (shot !== 'wide') {
    const vx0 = (0 - c.cam.tx) / c.cam.s;
    const vx1 = (w - c.cam.tx) / c.cam.s;
    const span = vx1 - vx0;
    const vc = (vx0 + vx1) / 2;
    const f = shot === 'medium' ? 0.2 : 0.3;
    for (const side of [-1, 1]) {
      const sideOf = (p: Placed) => Math.sign(p.x + (p.def.ext[0] + p.def.ext[1]) / 2 - vc) === side;
      const shown = kept.filter((p) => sideOf(p) && p.def.salience > 0).some((p) => {
        const b = panelBox(c, p);
        return visibleW(c, b) >= Math.min(0.15 * w, 0.4 * b.w);
      });
      if (shown) continue;
      // candidates: anything on this side (including busy pieces dropped above, at their canonical x)
      const picks = placed
        .filter((p) => sideOf(p) && p.def.salience > 0)
        .sort((a, b) => b.def.salience - a.def.salience || Math.abs(a.x - vc) - Math.abs(b.x - vc));
      for (const pick of picks) {
        const nx = side < 0 ? vx0 + f * span - pick.def.ext[1] : vx1 - f * span - pick.def.ext[0];
        // only ever slide inward, never past where it already was
        if (side < 0 ? nx <= pick.x : nx >= pick.x) continue;
        const rest = kept.filter((q) => q.name !== pick.name);
        const ok = clear([{ ...pick, x: nx }], rest.filter((q) => !q.def.busy));
        if (!ok.length) continue;
        kept = [...rest, ...ok];
        break;
      }
    }
  }
  return kept;
}

// ---------------------------------------------------------------- lighting

/**
 * Lamp light on the wall. At night the dark ink screen is lifted inside the pool (the wall's
 * base tone shows through) with a few warm dots at the centre; at dusk only the warm dots.
 */
function lampPool(c: Ctx, s: Setting, x: number, y: number, rx: number, ry: number, part: string): true {
  if (isNight(s)) emit(c, 'fill', E(c, x, y, rx * 1.4, ry * 1.4, 36), NIGHT_WALL, `${part}.glow.1`, { smooth: true });
  emit(c, 'fill', E(c, x, y, rx, ry, 36), 'lamp', `${part}.glow.0`, { smooth: true, shade: true, opacity: 0.8 });
  return true;
}

const NIGHT_WALL = 'denim';
const isNight = (s: Setting): boolean => s.time === 'night';
const lampsOn = (s: Setting): boolean => s.time === 'night' || s.time === 'dusk';

function wallAndFloor(c: Ctx, s: Setting, fy: number): void {
  const { w, h } = c.cam;
  const top = -30;
  const day = WALL_ROLE[s.place] ?? 'sky1';
  if (isNight(s)) {
    // a solid evening tone, then a light ink screen over it: dark but still readable
    emit(c, 'fill', rectPts(-30, top, w + 60, fy - top), NIGHT_WALL, 'wall', { smooth: false });
    emit(c, 'fill', rectPts(-30, top, w + 60, fy - top), 'navy', 'wall.night', { smooth: false, shade: true, opacity: 0.5 });
  } else if (s.time === 'dusk') {
    emit(c, 'fill', rectPts(-30, top, w + 60, fy - top), day === 'sky2' ? 'sky1' : 'sky2', 'wall', { smooth: false, shade: true });
  } else {
    emit(c, 'fill', rectPts(-30, top, w + 60, fy - top), day, 'wall', { smooth: false, shade: true });
  }
  if (s.place === 'cafe') {
    // wood panelling on the lower wall
    const wy = P(c, 0, -92)[1];
    if (wy < fy) {
      emit(c, 'fill', rectPts(-30, wy, w + 60, fy - wy), 'wood', 'wainscot', { smooth: false, shade: true });
      emit(c, 'line', [[-30, wy], [w + 30, wy]], undefined, 'wainscot.rail', { closed: false, smooth: false, weight: FAR });
    }
  }
  const floorRole = s.place === 'garage' || s.place === 'server-room' ? 'white' : s.place === 'classroom' ? 'wood' : 'wood';
  const pts = rectPts(-30, fy, w + 60, h + 40 - fy);
  if (s.place === 'garage' || s.place === 'server-room') emit(c, 'shape', pts, floorRole, 'floor', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
  else {
    emit(c, 'fill', pts, floorRole, 'floor', { smooth: false, shade: true });
    if (isNight(s)) emit(c, 'fill', pts, 'navy', 'floor.night', { smooth: false, shade: true, opacity: 0.35 });
    emit(c, 'line', [[-30, fy], [w + 30, fy]], undefined, 'floor.edge', { closed: false, smooth: false, weight: MID });
  }
  if (s.place === 'server-room') {
    // raised-floor tiles
    const x0 = Math.floor(((0 - c.cam.tx) / c.cam.s) / 60) * 60;
    for (let x = x0, i = 0; x < (w - c.cam.tx) / c.cam.s + 60; x += 60, i++)
      emit(c, 'line', [P(c, x, WALL_BASE), P(c, x + 14, 40)], undefined, `tile.${i}`, { closed: false, smooth: false, weight: FAR * 0.8 });
    for (const [i, y] of [-12, 14].entries()) emit(c, 'line', [P(c, -4000, y), P(c, 4000, y)], undefined, `tile.row.${i}`, { closed: false, smooth: false, weight: FAR * 0.8 });
  }
  emit(c, 'line', [[-30, fy - 5 * c.cam.s], [w + 30, fy - 5 * c.cam.s]], undefined, 'skirting', { closed: false, smooth: false, weight: FAR });
}

/** Light through a window onto the back wall: one patch per pane, offset down and into the room. */
function sunbeam(c: Ctx, s: Setting, x: number, ww: number): void {
  if (s.time === 'night' || s.time === 'day') return;
  const dir = x > 0 ? -1 : 1;
  const [dx, dy] = s.time === 'dusk' ? [150 * dir, 46] : [120 * dir, 84];
  const role = s.time === 'dusk' ? 'sky2' : 'white';
  const y0 = -178, y1 = -98, ym = (y0 + y1) / 2;
  const g = 4;
  const panes: [number, number, number, number][] = [
    [x - ww / 2, x - g, y0, ym - g], [x + g, x + ww / 2, y0, ym - g],
    [x - ww / 2, x - g, ym + g, y1], [x + g, x + ww / 2, ym + g, y1],
  ];
  panes.forEach(([a, b, t, u], i) => {
    const hex: Pt[] = dir > 0
      ? [[a, t], [b, t], [b + dx, t + dy], [b + dx, u + dy], [a + dx, u + dy], [a, u]]
      : [[a, t], [b, t], [b, u], [b + dx, u + dy], [a + dx, u + dy], [a + dx, t + dy]];
    const pts = clipBelow(hex.map(([px, py]) => P(c, px, py)), P(c, 0, WALL_BASE)[1]);
    if (pts.length >= 3) emit(c, 'fill', pts, role, `beam.${i}`, { smooth: false, shade: s.time === 'dusk', opacity: s.time === 'dusk' ? 1 : 0.85 });
  });
}

// ---------------------------------------------------------------- pieces

function windowPiece(c: Ctx, s: Setting, x: number, w = 96, y0 = -178, y1 = -98): void {
  emit(c, 'shape', R(c, x - w / 2 - 6, y0 - 6, x + w / 2 + 6, y1 + 6), 'white', 'window.frame', { smooth: false, weight: MID });
  const [px0, py0] = P(c, x - w / 2, y0);
  const [px1, py1] = P(c, x + w / 2, y1);
  if (isNight(s)) {
    // solid night sky, a moon and a few stars, placed in the part of the pane that is on screen
    emit(c, 'fill', rectPts(px0, py0, px1 - px0, py1 - py0), 'navy', 'window.sky', { smooth: false });
    const vx0 = Math.max(px0, 0), vx1 = Math.min(px1, c.cam.w);
    if (vx1 - vx0 > 8) {
      const r = Math.min(vx1 - vx0, py1 - py0) * 0.14;
      const mx = vx0 + (vx1 - vx0) * (x > 0 ? 0.62 : 0.38);
      emit(c, 'shape', ellipsePts(mx, py0 + (py1 - py0) * 0.28, r, r, 22), 'lamp', 'window.moon', { weight: FAR });
      const rng = mulberry32(seedOf('winstars', c.key, Math.round(x)));
      for (let i = 0; i < 5; i++) {
        const sx = vx0 + rng() * (vx1 - vx0), sy = py0 + (0.1 + rng() * 0.8) * (py1 - py0);
        if (Math.hypot(sx - mx, sy - (py0 + (py1 - py0) * 0.28)) < r * 2) continue;
        const k = Math.max(1.2, c.cam.s * 1.1);
        emit(c, 'fill', [[sx, sy - k * 2], [sx + k * 0.5, sy - k * 0.5], [sx + k * 2, sy], [sx + k * 0.5, sy + k * 0.5], [sx, sy + k * 2], [sx - k * 0.5, sy + k * 0.5], [sx - k * 2, sy], [sx - k * 0.5, sy - k * 0.5]], 'white', `window.star.${i}`, { smooth: false });
      }
    }
  } else {
    const bands = SKIES[s.time];
    for (let i = 0; i < bands.length; i++) {
      const [role, f] = bands[i]!;
      if (role === 'white') continue;
      const a = py0 + (py1 - py0) * f;
      const b = i + 1 < bands.length ? py0 + (py1 - py0) * bands[i + 1]![1] : py1;
      emit(c, 'fill', rectPts(px0, a, px1 - px0, b - a), role, `window.sky.${i}`, { smooth: false, shade: true });
    }
  }
  emit(c, 'line', [P(c, x, y0), P(c, x, y1)], undefined, 'window.mullion', { closed: false, smooth: false, weight: MID });
  emit(c, 'line', [P(c, x - w / 2, (y0 + y1) / 2), P(c, x + w / 2, (y0 + y1) / 2)], undefined, 'window.transom', { closed: false, smooth: false, weight: MID });
  emit(c, 'line', [P(c, x - w / 2, y0), P(c, x + w / 2, y0), P(c, x + w / 2, y1), P(c, x - w / 2, y1)], undefined, 'window.pane', { smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x - w / 2 - 12, y1 + 6, x + w / 2 + 12, y1 + 12), 'white', 'window.sill', { smooth: false, weight: MID });
}

function fridge(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 36, -182, x + 36, 0), 'white', 'fridge', { smooth: false, weight: NEAR, shade: true });
  emit(c, 'line', [P(c, x - 36, -128), P(c, x + 36, -128)], undefined, 'fridge.split', { closed: false, smooth: false, weight: MID });
  // handles on both sides so either edge reads as a fridge when only a corner is in frame
  for (const s of [-1, 1]) {
    emit(c, 'shape', T(c, [[x + s * 27, -160], [x + s * 27, -140]], 3.5), 'metal', `fridge.handle.${s}.0`, { weight: MID });
    emit(c, 'shape', T(c, [[x + s * 27, -116], [x + s * 27, -84]], 3.5), 'metal', `fridge.handle.${s}.1`, { weight: MID });
  }
  emit(c, 'shape', R(c, x - 14, -170, x + 4, -154), 'red', 'fridge.note', { smooth: false, weight: FAR });
}

function counter(c: Ctx, x0: number, x1: number): void {
  emit(c, 'shape', R(c, x0, -58, x1, 0), 'wood', 'counter', { smooth: false, weight: NEAR, shade: true });
  for (let x = x0 + 58, i = 0; x < x1 - 10; x += 58, i++) emit(c, 'line', [P(c, x, -52), P(c, x, -6)], undefined, `counter.door.${i}`, { closed: false, smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x0 - 6, -64, x1 + 6, -57), 'white', 'counter.top', { smooth: false, weight: NEAR });
  surface(c, 'counter', x0 - 4, x1 + 4, -64);
  emit(c, 'shape', [P(c, x0 + 30, -64), P(c, x0 + 62, -64), P(c, x0 + 58, -84), P(c, x0 + 34, -84)], 'red', 'counter.pot', { weight: MID, shade: true });
  // wall cabinets above the counter
  // wall cabinets above the far end of the counter (clear of the window beside it)
  emit(c, 'shape', R(c, x0 + 162, -224, x1 - 6, -164), 'wood', 'counter.cabinet', { smooth: false, weight: MID, shade: true });
  for (let x = x0 + 162 + 41, i = 0; x < x1 - 20; x += 41, i++) emit(c, 'line', [P(c, x, -222), P(c, x, -166)], undefined, `counter.cabinet.door.${i}`, { closed: false, smooth: false, weight: FAR });
}

function shelf(c: Ctx, x: number): void {
  surface(c, 'shelf', x - 56, x + 56, -78);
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

/** A bike in side view centred at (x, y); `hung` stands it on its back wheel, hanging from a hook. */
function bike(c: Ctx, x: number, y: number, hung = false): void {
  const r = 21;
  // local frame: dx along the bike, dy down; a hung bike turns the frame 90 degrees (front wheel up)
  const L = (dx: number, dy: number): Pt => P(c, ...(hung ? ([x + dy, y - dx] as Pt) : ([x + dx, y + dy] as Pt)));
  const a = L(-34, 0);
  const b = L(34, 0);
  const rs = r * c.cam.s;
  // black tyres (a keyhole ring) so the bike reads at a glance, plus hubs
  const ring = (q: Pt): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i <= 32; i++) out.push([q[0] + rs * Math.cos((i * Math.PI) / 16), q[1] + rs * Math.sin((i * Math.PI) / 16)]);
    for (let i = 32; i >= 0; i--) out.push([q[0] + rs * 0.84 * Math.cos((i * Math.PI) / 16), q[1] + rs * 0.84 * Math.sin((i * Math.PI) / 16)]);
    return out;
  };
  emit(c, 'ink', ring(a), undefined, 'bike.wheel.0', { smooth: false });
  emit(c, 'ink', ring(b), undefined, 'bike.wheel.1', { smooth: false });
  for (const [i, q] of [a, b].entries()) emit(c, 'ink', ellipsePts(q[0], q[1], rs * 0.12, rs * 0.12, 10), undefined, `bike.hub.${i}`);
  emit(c, 'line', [a, L(-4, 2), L(-10, -30), a], undefined, 'bike.rear', { smooth: false, weight: MID });
  emit(c, 'line', [L(-10, -30), L(20, -26), L(-4, 2)], undefined, 'bike.front', { smooth: false, weight: MID });
  emit(c, 'line', [L(20, -26), b], undefined, 'bike.fork', { closed: false, smooth: false, weight: MID });
  emit(c, 'line', [L(20, -26), L(24, -34), L(32, -36)], undefined, 'bike.bars', { closed: false, smooth: false, weight: MID });
  emit(c, 'shape', [L(-20, -33), L(-2, -33), L(-6, -29), L(-18, -29)], 'dark', 'bike.saddle', { weight: FAR });
  if (hung) {
    const top = L(34 + r, 0);
    emit(c, 'line', [top, [top[0], top[1] - 7 * c.cam.s]], undefined, 'bike.hook', { closed: false, smooth: false, weight: FAR });
  }
}

function garageDoor(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 90, -196, x + 90, 0), 'white', 'garage-door', { smooth: false, weight: MID, shade: true, shadeDir: 'top' });
  for (let y = -170, i = 0; y < 0; y += 26, i++) emit(c, 'line', [P(c, x - 90, y), P(c, x + 90, y)], undefined, `garage-door.rib.${i}`, { closed: false, smooth: false, weight: FAR });
}

function bed(c: Ctx, x: number): void {
  // headboard against the wall at the outer end, mattress, blanket, pillow
  const hb = x > 0 ? x + 92 : x - 92;
  emit(c, 'shape', R(c, Math.min(hb, hb + (x > 0 ? 8 : -8)), -98, Math.max(hb, hb + (x > 0 ? 8 : -8)), 0), 'wood', 'bed.head', { smooth: false, weight: NEAR, shade: true });
  emit(c, 'shape', R(c, x - 96, -24, x + 96, -6), 'wood', 'bed.frame', { smooth: false, weight: NEAR });
  for (const s of [-1, 1]) emit(c, 'shape', R(c, x + s * 88 - 4, -8, x + s * 88 + 4, 0), 'wood', `bed.leg.${s}`, { smooth: false, weight: NEAR });
  emit(c, 'shape', R(c, x - 92, -46, x + 92, -24), 'white', 'bed.mattress', { smooth: false, weight: NEAR });
  surface(c, 'bed', x - 92, x + 92, -46);
  const px = x > 0 ? x + 62 : x - 62;
  emit(c, 'shape', E(c, px, -52, 24, 10, 20), 'white', 'bed.pillow', { weight: MID });
  const bx0 = x > 0 ? x - 96 : x - 30, bx1 = x > 0 ? x + 30 : x + 96;
  emit(c, 'shape', [P(c, bx0, -50), P(c, bx1, -54), P(c, bx1 + 4, -14), P(c, bx0 - 4, -16)], 'denim', 'bed.blanket', { weight: NEAR, shade: true });
}

function nightstand(c: Ctx, x: number, s: Setting): void {
  emit(c, 'shape', R(c, x - 22, -48, x + 22, 0), 'wood', 'nightstand', { smooth: false, weight: NEAR, shade: true });
  surface(c, 'nightstand', x - 22, x + 22, -48);
  emit(c, 'line', [P(c, x - 22, -26), P(c, x + 22, -26)], undefined, 'nightstand.drawer', { closed: false, smooth: false, weight: FAR });
  emit(c, 'shape', T(c, [[x, -48], [x, -80]], 3), 'metal', 'nightstand.lamp.stem', { weight: MID });
  emit(c, 'shape', [P(c, x - 16, -78), P(c, x + 16, -78), P(c, x + 10, -104), P(c, x - 10, -104)], lampsOn(s) ? 'lamp' : 'white', 'nightstand.lamp.shade', { weight: MID });
}

function poster(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 28, -200, x + 28, -128), 'white', 'poster', { smooth: false, weight: FAR });
  emit(c, 'shape', [P(c, x - 18, -146), P(c, x, -186), P(c, x + 18, -146)], 'teal', 'poster.peak', { smooth: false, weight: FAR });
  emit(c, 'shape', E(c, x + 12, -182, 6, 6, 14), 'red', 'poster.sun', { weight: FAR });
}

function pendant(c: Ctx, x: number, s: Setting): void {
  const on = lampsOn(s);
  emit(c, 'line', [P(c, x, -600), P(c, x, -232)], undefined, 'pendant.cord', { closed: false, smooth: false, weight: FAR });
  emit(c, 'shape', [P(c, x - 6, -234), P(c, x + 6, -234), P(c, x + 18, -210), P(c, x - 18, -210)], 'dark', 'pendant.shade', { smooth: false, weight: MID });
  emit(c, 'shape', E(c, x, -208, 7, 4, 14), on ? 'lamp' : 'white', 'pendant.bulb', { weight: FAR });
  // a lit lamp is the room's light cue: keep balloons off it (an unlit one may be covered)
  if (on) avoidWorld(c, x - 20, -240, x + 20, -200);
}

function menuBoard(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 62, -232, x + 62, -152), 'dark', 'menu', { smooth: false, weight: MID });
  emit(c, 'line', [P(c, x - 62, -232), P(c, x + 62, -232), P(c, x + 62, -152), P(c, x - 62, -152)], undefined, 'menu.frame', { smooth: false, weight: MID });
  const rng = mulberry32(seedOf('menu', c.key));
  for (let i = 0; i < 5; i++) {
    const y = -218 + i * 13;
    const l = 34 + rng() * 40;
    detail(c, 'fill', T(c, [[x - 52, y], [x - 52 + l, y]], 2.2), 'white', `menu.line.${i}`);
    detail(c, 'fill', T(c, [[x + 38, y], [x + 50, y]], 2.2), 'white', `menu.price.${i}`);
  }
}

function espressoBar(c: Ctx, x: number): void {
  const x0 = x - 110, x1 = x + 110;
  emit(c, 'shape', R(c, x0, -58, x1, 0), 'wood', 'bar', { smooth: false, weight: NEAR, shade: true });
  emit(c, 'shape', R(c, x0 - 6, -64, x1 + 6, -57), 'white', 'bar.top', { smooth: false, weight: NEAR });
  surface(c, 'bar', x0, x1, -64);
  const mx = x - 40;
  emit(c, 'shape', R(c, mx - 34, -116, mx + 34, -64), 'metal', 'espresso', { smooth: false, weight: MID, shade: true });
  emit(c, 'shape', R(c, mx - 26, -108, mx + 26, -96), 'white', 'espresso.panel', { smooth: false, weight: FAR });
  for (const s of [-1, 1]) {
    emit(c, 'shape', R(c, mx + s * 13 - 6, -96, mx + s * 13 + 6, -86), 'dark', `espresso.group.${s}`, { smooth: false, weight: FAR });
    emit(c, 'shape', [P(c, mx + s * 13 - 6, -76), P(c, mx + s * 13 + 6, -76), P(c, mx + s * 13 + 5, -64), P(c, mx + s * 13 - 5, -64)], 'white', `espresso.cup.${s}`, { smooth: false, weight: FAR });
  }
  for (let i = 0; i < 3; i++) emit(c, 'shape', R(c, x + 20 + i * 16, -78, x + 32 + i * 16, -64), i === 1 ? 'red' : 'white', `bar.cup.${i}`, { smooth: false, weight: FAR });
}

function board(c: Ctx, x: number, role: 'dark' | 'white', pen: 'chalk' | 'marker'): void {
  const hw = role === 'dark' ? 120 : 90;
  const y0 = role === 'dark' ? -214 : -206, y1 = role === 'dark' ? -110 : -118;
  emit(c, 'shape', R(c, x - hw - 5, y0 - 5, x + hw + 5, y1 + 5), 'wood', 'board.frame', { smooth: false, weight: MID });
  emit(c, 'shape', R(c, x - hw, y0, x + hw, y1), role, 'board', { smooth: false, weight: FAR });
  emit(c, 'shape', R(c, x - hw - 4, y1 + 5, x + hw + 4, y1 + 10), 'wood', 'board.tray', { smooth: false, weight: FAR });
  const ink = pen === 'chalk' ? 'white' : 'navy';
  const thick = pen === 'chalk' ? 1.6 : 1.4;
  const draw = (pts: Pt[], part: string, role2 = ink) => detail(c, 'fill', T(c, pts, thick), role2, `board.${part}`);
  const rng = mulberry32(seedOf('board', c.key, pen));
  /** A handwritten-looking line: a small zigzag with word gaps. */
  const scribble = (x0: number, y: number, len: number, part: string, role2 = ink) => {
    let x = x0, k = 0;
    while (x < x0 + len - 6) {
      const wl = Math.min(8 + rng() * 14, x0 + len - x);
      const pts: Pt[] = [];
      for (let t = 0; t <= wl; t += 2.2) pts.push([x + t, y + (Math.floor(t / 2.2) % 2 ? -2.2 : 1.4) * (0.7 + rng() * 0.5)]);
      if (pts.length > 1) draw(pts, `${part}.${k++}`, role2);
      x += wl + 4;
    }
  };
  // a block of "working" on the left, a boxed result, and a little graph on the right
  const lx = x - hw + 12;
  const rows = Math.floor((y1 - y0 - 16) / 13);
  for (let i = 0; i < rows; i++) scribble(lx, y0 + 14 + i * 13, (hw * 2 - 30) * (0.5 + rng() * 0.15), `line.${i}`);
  const gx = x + hw * 0.32, gy = y0 + 14, gw = hw * 0.55, gh = (y1 - y0) * 0.55;
  draw([[gx, gy], [gx, gy + gh], [gx + gw, gy + gh]], 'axes');
  const curve: Pt[] = [];
  for (let k = 0; k <= 10; k++) curve.push([gx + 3 + (k * (gw - 6)) / 10, gy + gh - 4 - (gh - 10) * (k / 10) ** 2]);
  draw(curve, 'curve', pen === 'marker' ? 'red' : ink);
  const bx = gx, by = gy + gh + 8;
  if (by + 14 < y1) {
    scribble(bx + 4, by + 7, gw - 8, 'result', ink);
    draw([[bx, by], [bx + gw, by], [bx + gw, by + 13], [bx, by + 13], [bx, by]], 'box', pen === 'marker' ? 'teal' : ink);
  }
}

function clock(c: Ctx, x: number, s: Setting): void {
  const cy = -231;
  emit(c, 'shape', E(c, x, cy, 15, 15, 28), 'white', 'clock', { weight: MID });
  const hour = s.time === 'night' ? 11.5 : s.time === 'dusk' ? 6.5 : s.time === 'morning' || s.time === 'dawn' ? 8 : 2;
  const ha = (hour / 12) * 2 * Math.PI;
  emit(c, 'line', [P(c, x, cy), P(c, x + 7 * Math.sin(ha), cy - 7 * Math.cos(ha))], undefined, 'clock.hour', { closed: false, smooth: false, weight: MID });
  const ma = ((hour % 1) * 2 * Math.PI);
  emit(c, 'line', [P(c, x, cy), P(c, x + 11 * Math.sin(ma), cy - 11 * Math.cos(ma))], undefined, 'clock.minute', { closed: false, smooth: false, weight: FAR });
  avoidWorld(c, x - 16, cy - 16, x + 16, cy + 16);
}

function bookcase(c: Ctx, x: number): void {
  emit(c, 'shape', R(c, x - 52, -196, x + 52, 0), 'wood', 'bookcase', { smooth: false, weight: NEAR, shade: true });
  const roles = ['red', 'teal', 'denim', 'mustard', 'white', 'navy'];
  const rng = mulberry32(seedOf('books', c.key));
  for (const [i, y] of [-150, -104, -58].entries()) {
    emit(c, 'shape', R(c, x - 46, y - 40, x + 46, y), 'brown2', `bookcase.back.${i}`, { smooth: false, weight: FAR });
    let bx = x - 44;
    let k = 0;
    while (bx < x + 36) {
      const bw = 6 + rng() * 6;
      const bh = 24 + rng() * 12;
      detail(c, 'shape', R(c, bx, y - bh, bx + bw, y), roles[Math.floor(rng() * roles.length)], `bookcase.book.${i}.${k++}`, { smooth: false, weight: FAR * 0.8 });
      bx += bw + 1;
    }
  }
}

function plant(c: Ctx, x: number): void {
  for (let i = 0; i < 5; i++) {
    const a = -1.1 + i * 0.55;
    const tip: Pt = [x + Math.sin(a) * 30, -60 - Math.cos(a) * 30];
    emit(c, 'shape', [P(c, x, -40), P(c, (x + tip[0]) / 2 - 7, (-40 + tip[1]) / 2), P(c, ...tip), P(c, (x + tip[0]) / 2 + 7, (-40 + tip[1]) / 2)], 'leaf', `plant.leaf.${i}`, { weight: FAR, shade: true });
  }
  emit(c, 'shape', [P(c, x - 18, -42), P(c, x + 18, -42), P(c, x + 13, 0), P(c, x - 13, 0)], 'red', 'plant.pot', { smooth: false, weight: MID, shade: true });
}

function racks(c: Ctx, s: Setting): void {
  // a continuous row of racks along the back wall, with a cable tray above
  const vx0 = (0 - c.cam.tx) / c.cam.s, vx1 = (c.cam.w - c.cam.tx) / c.cam.s;
  const pitch = 74;
  const y0 = -236;
  for (let i = Math.floor(vx0 / pitch) - 1; i <= Math.ceil(vx1 / pitch); i++) {
    const x = i * pitch;
    emit(c, 'shape', R(c, x + 3, y0, x + pitch - 3, WALL_BASE + 2), 'denim', `rack.${i}`, { smooth: false, weight: MID, shade: true });
    for (let u = 0, k = 0; y0 + 14 + u < WALL_BASE - 14; u += 17, k++) {
      const uy = y0 + 12 + u;
      emit(c, 'line', [P(c, x + 9, uy + 13), P(c, x + pitch - 9, uy + 13)], undefined, `rack.${i}.u.${k}`, { closed: false, smooth: false, weight: FAR * 0.7 });
      const rng = mulberry32(seedOf('led', i, k));
      for (let l = 0; l < 3; l++) {
        if (rng() < 0.55) continue;
        const lx = x + 14 + l * 7;
        const role = rng() < 0.75 ? 'leaf' : rng() < 0.5 ? 'red' : 'lamp';
        detail(c, 'ink', E(c, lx, uy + 6, 1.8, 1.8, 8), undefined, `rack.${i}.led.${k}.${l}.ink`);
        detail(c, 'fill', E(c, lx, uy + 6, 1.3, 1.3, 8), isNight(s) || role !== 'leaf' ? role : 'leaf', `rack.${i}.led.${k}.${l}`);
      }
    }
  }
  emit(c, 'shape', R(c, vx0 - 40, y0 - 20, vx1 + 40, y0 - 14), 'white', 'tray', { smooth: false, weight: FAR });
  for (let x = Math.floor(vx0 / 40) * 40, i = 0; x < vx1 + 40; x += 40, i++) emit(c, 'line', [P(c, x, y0 - 14), P(c, x, y0)], undefined, `tray.hanger.${i}`, { closed: false, smooth: false, weight: FAR * 0.7 });
}

// ---------------------------------------------------------------- the set

export interface InteriorInput {
  setting: Setting;
  /** The camera the set is drawn through (the shot camera, or a wider set camera for close-ups). */
  cam: Camera;
  shot: ShotSize;
}

/** Draw the back wall, floor and wall pieces into `c` (whose camera must be `input.cam`). */
export function buildInterior(c: Ctx, input: InteriorInput): void {
  const s = input.setting;
  const fy = P(c, 0, WALL_BASE)[1];
  wallAndFloor(c, s, fy);
  const placed = arrangeSet(c, s, input.shot);
  // window light first, so pieces stand in it
  for (const p of placed) if (p.name === 'window') sunbeam(c, s, p.x, windowW(s));
  for (const p of placed) p.def.glow?.(c, p.x, s);
  if (s.pieces.includes('rack')) racks(c, s);
  // back to front: wall-hung pieces, then floor-standing ones
  const wallHung = (p: Placed) => p.def.ext[3] < -60;
  for (const p of placed.filter(wallHung)) p.def.draw(c, p.x, s);
  for (const p of placed.filter((q) => !wallHung(q))) p.def.draw(c, p.x, s);
}

/** Panel boxes, for tests and debugging: where each set piece ended up. */
export function setPieceBoxes(c: Ctx, s: Setting, shot: ShotSize): { name: PieceName; box: PanelBox }[] {
  return arrangeSet(c, s, shot).map((p) => ({ name: p.name, box: panelBox(c, p) }));
}

