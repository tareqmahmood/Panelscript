/**
 * Staging: world positions, facing, seating and pointing for every character in every panel of
 * a strip, then the camera and the backdrop. Pure data in, prims out; the renderer inks them.
 *
 * - Panels that share a setting share one stage: each character keeps the same world x in all of
 *   them (left to right in order of first mention in the script), so the scene stays consistent.
 * - Spacing follows character size. Sitters snap onto a fixed seat (a bench) or get a seat
 *   drawn under them (chair, stool, crate).
 * - With no view given, a character turns 3/4 toward the nearest other character in the panel
 *   (speakers first); a lone character in a close-up turns toward their last conversation partner.
 * - `pointing at X` aims at X's head.
 */
import type { Pt } from '../../core/geom.ts';
import { ellipsePts, rectPts } from '../../core/geom.ts';
import { place, prim } from '../../core/prim.ts';
import type { Prim } from '../../core/prim.ts';
import { seedOf } from '../../core/prng.ts';
import { buildCharacter } from '../character.ts';
import type { BuiltCharacter } from '../character.ts';
import { poseDef, poseSupport } from '../poses.ts';
import { catDims, DEFAULT_CAT } from '../cat.ts';
import { proportionsOf } from '../rig.ts';
import type { BuildOptions, CharacterAnchors, CharacterSpec, EyeKit } from '../types.ts';
import { resolveYaw, viewYaw } from '../views.ts';
import type { ShorthandResult } from '../shorthand.ts';
import { frame } from './camera.ts';
import type { Camera, ShotAngle, ShotSize, Subject } from './camera.ts';
import { buildScenery } from './pieces.ts';
import type { PanelBox, Surface } from './draw.ts';
import type { Sitter } from './pieces.ts';
import type { Setting } from './settings.ts';
import type { PropAsset } from '../../props/index.ts';
import { primsBox } from '../../props/index.ts';
import { attachHeld, placeProps } from './props.ts';
import type { HeldProp, PropPlacement, StagedProp } from './props.ts';

export type CastEntry = ShorthandResult;

export interface CharPlan {
  id: string;
  /** Built-in pose names (already filtered by the caller). */
  poses: string[];
  /** Named view or numeric yaw. */
  view?: string;
  yaw?: number;
  headYaw?: number;
  look?: { toward?: 'left' | 'right' | 'front' | 'up' | 'down'; target?: string };
  /** Built-in emotions with weights. */
  emotions: [string, number][];
  /** Face values on top of the blend (`wide 1`, `blush 0.8`). */
  face?: Record<string, number>;
  pointAt?: string;
  speaks: boolean;
  /** Order of this character's first line in the panel (0 = speaks first). */
  firstLine?: number;
  /** Props in hand (at most two). */
  hold?: HeldProp[];
}

export interface PanelPlan {
  shot: { size: ShotSize; angle?: ShotAngle };
  setting: Setting;
  w: number;
  h: number;
  chars: CharPlan[];
  /** For close-ups: who the shot is of (defaults to every character in the panel). */
  subjects?: string[];
  /** Whether the panel has balloons or captions (close-ups without text frame tighter). */
  lettered?: boolean;
  /** Fraction of the panel height the lettering needs above the heads (wide and medium shots). */
  headroom?: number;
  /** Cap on `headroom`; see FrameOpts.maxHeadroom. */
  maxHeadroom?: number;
  /** Wide shots' ground line; see FrameOpts.ground. */
  ground?: number;
  /** Props standing on surfaces or the floor. */
  props?: PropPlacement[];
  /** Camera `fill` (0..1): social formats crop wide shots closer; see FrameOpts.fill. */
  fill?: number;
}

export interface StagedCharacter {
  id: string;
  /** Panel coordinates, ready for the Inker. */
  prims: Prim[];
  /** Panel coordinates. */
  anchors: CharacterAnchors;
  placeholder?: { label: string; at: Pt };
  /** Panel boxes of held props (balloons keep clear of them). */
  propBoxes?: PanelBox[];
}

export interface StagedPanel {
  cam: Camera;
  backdrop: Prim[];
  /** Panel boxes balloons should keep clear of: key set pieces (lamp heads, clocks). */
  avoid: PanelBox[];
  characters: StagedCharacter[];
  /** Props standing on set pieces or the floor, drawn after the backdrop and before the characters. */
  props: StagedProp[];
  warnings: string[];
}

export interface StageOptions {
  eyes?: EyeKit;
  limbScale?: number;
  /** Order of first mention in the script (character ids). */
  order: readonly string[];
  /** Prop drawings by id (built-ins and the script's own). */
  props?: ReadonlyMap<string, PropAsset>;
}

interface Slot {
  x: number;
  r: number;
}

const DEFAULT_HEAD_R = 24;
/** Body yaw of a lone character whose partner is off panel: a slight turn, the face toward the camera. */
const LONE_YAW = 22;
/** World distance from the desk sitter to the desk's centre (its near edge is just past the knees). */
const DESK_OFFSET = 95;
/** Body yaw of the desk sitter toward the desk: near profile, so the hands reach the keyboard. */
const DESK_YAW = 70;

function headR(entry: CastEntry | undefined): number {
  if (!entry) return DEFAULT_HEAD_R;
  if (entry.kind === 'placeholder') return entry.size === 'small' ? 18 : 26;
  if (entry.spec.rig === 'cat') return catDims(entry.spec.cat ?? DEFAULT_CAT).head[0];
  return proportionsOf(entry.spec).headR;
}

const isCat = (e: CastEntry | undefined): boolean => e?.kind === 'figure' && e.spec.rig === 'cat';
/** Sitting: a sitting base, or a gesture that prefers sitting (`typing`) with no base given. */
const sits = (c: CharPlan) => c.poses.includes('sitting') || (!c.poses.includes('standing') && poseSupport(c.poses) === 'sit');
/** Sitters that need a seat: people and legged robots (cats sit on the floor; a wheel base is its own seat). */
const seated = (c: CharPlan, e: CastEntry | undefined): boolean =>
  sits(c) && e?.kind === 'figure' && e.spec.rig !== 'cat' && !(e.spec.rig === 'robot' && e.spec.robot?.wheels);
/** Cat poses that settle on a surface: a resting cat on a counter or desk beside its spot gets up there. */
const PERCH_POSES = ['sitting', 'loaf', 'lying'];
const PERCH_ON = ['counter', 'desk', 'table', 'bar', 'nightstand', 'bed'];

/** World slots for every character on one stage (all panels sharing a setting). */
/** `a` must stand on the `side` (-1 left, 1 right) of `b`: from explicit facing plus a target. */
interface SideRule {
  a: string;
  b: string;
  side: number;
}

function facingOf(c: CharPlan): number {
  let yaw = c.yaw;
  if (yaw === undefined && c.view !== undefined) {
    try {
      yaw = viewYaw(c.view);
    } catch {
      return 0;
    }
  }
  if (yaw === undefined) return 0;
  const s = Math.sin((yaw * Math.PI) / 180);
  return Math.abs(s) < 0.3 ? 0 : Math.sign(s);
}

/** Order of first mention, adjusted so that someone facing right while pointing at X has X on their right. */
function applySideRules(ids: string[], rules: readonly SideRule[]): void {
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const r of rules) {
      const ia = ids.indexOf(r.a);
      const ib = ids.indexOf(r.b);
      if (ia < 0 || ib < 0) continue;
      if (Math.sign(ia - ib) !== r.side) {
        ids.splice(ia, 1);
        const nb = ids.indexOf(r.b);
        ids.splice(r.side > 0 ? nb + 1 : nb, 0, r.a);
        moved = true;
      }
    }
    if (!moved) return;
  }
}

function layoutStage(ids: readonly string[], cast: Readonly<Record<string, CastEntry>>, setting: Setting, sitters: Set<string>): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  const rs = ids.map((id) => headR(cast[id]));
  const xs: number[] = [0];
  for (let i = 1; i < ids.length; i++) {
    const gap = 3.05 * (rs[i - 1]! + rs[i]!);
    xs.push(xs[i - 1]! + gap);
  }
  const mid = ((xs[0] ?? 0) + (xs[xs.length - 1] ?? 0)) / 2;
  for (let i = 0; i < xs.length; i++) xs[i] = xs[i]! - mid;
  const range = setting.seat.range;
  if (range && setting.seat.kind === 'bench') {
    // squeeze sitters onto the bench, then push standers out of their way
    const si = ids.map((id, i) => (sitters.has(id) ? i : -1)).filter((i) => i >= 0);
    if (si.length > 1) {
      const span = xs[si[si.length - 1]!]! - xs[si[0]!]!;
      const room = range[1] - range[0];
      if (span > room) {
        const k = room / span;
        const c0 = (xs[si[0]!]! + xs[si[si.length - 1]!]!) / 2;
        for (const i of si) xs[i] = (xs[i]! - c0) * k;
      }
    }
    for (const i of si) xs[i] = Math.max(range[0], Math.min(range[1], xs[i]!));
    for (let i = 1; i < xs.length; i++) if (xs[i]! < xs[i - 1]! + 2.4 * (rs[i]! + rs[i - 1]!)) xs[i] = xs[i - 1]! + 2.4 * (rs[i]! + rs[i - 1]!);
  }
  ids.forEach((id, i) => slots.set(id, { x: xs[i]!, r: rs[i]! }));
  return slots;
}

function boxOf(prims: readonly Prim[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of prims)
    for (const [x, y] of p.pts) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (!Number.isFinite(x0)) return { x0: -20, y0: -100, x1: 20, y1: 0 };
  return { x0, y0, x1, y1 };
}

/** A simple inked stand-in for rigs Pencils can't draw yet (cat, robot). */
function placeholder(entry: Extract<CastEntry, { kind: 'placeholder' }>, facing: number): BuiltCharacter {
  const mk = (kind: Prim['kind'], pts: Pt[], role: string | undefined, part: string, o: Partial<Prim> = {}) =>
    prim(kind, pts, { role, id: `${entry.id}.${part}`, seed: seedOf(entry.id, part), ...o });
  const out: Prim[] = [];
  const f = facing < 0 ? -1 : 1;
  let head: { cx: number; cy: number; r: number };
  if (entry.rig === 'cat' || entry.rig === 'dog' || entry.rig === 'quadruped') {
    const k = entry.size === 'small' ? 1 : 1.4;
    out.push(mk('shape', [[-30 * k * f, -12 * k], [-40 * k * f, -40 * k], [-34 * k * f, -46 * k], [-26 * k * f, -16 * k]], entry.color, 'tail', { closed: true }));
    out.push(mk('shape', ellipsePts(0, -17 * k, 30 * k, 17 * k, 28), entry.color, 'body', { shade: true }));
    head = { cx: 24 * k * f, cy: -34 * k, r: 14 * k };
    for (const s of [-1, 1]) out.push(mk('shape', [[head.cx + (s * 4 - 9) * k, head.cy - 8 * k], [head.cx + (s * 9 - 2) * k, head.cy - 22 * k], [head.cx + (s * 11 + 2) * k, head.cy - 6 * k]], entry.color, `ear.${s}`, { smooth: false }));
    out.push(mk('shape', ellipsePts(head.cx, head.cy, head.r, head.r * 0.9, 24), entry.color, 'head'));
  } else {
    const k = entry.size === 'tall' ? 1.25 : entry.size === 'small' ? 0.6 : 1;
    for (const s of [-1, 1]) out.push(mk('shape', rectPts(s * 10 * k - 5 * k, -44 * k, 10 * k, 44 * k), 'metal', `leg.${s}`, { smooth: false }));
    out.push(mk('shape', rectPts(-26 * k, -112 * k, 52 * k, 70 * k), entry.color, 'body', { smooth: false, shade: true }));
    head = { cx: 0, cy: -132 * k, r: 20 * k };
    out.push(mk('line', [[0, -152 * k], [0, -166 * k]], undefined, 'antenna', { closed: false, smooth: false }));
    out.push(mk('shape', ellipsePts(0, -169 * k, 4 * k, 4 * k, 12), 'red', 'antenna.ball'));
    out.push(mk('shape', rectPts(-22 * k, -152 * k, 44 * k, 40 * k), entry.color, 'head', { smooth: false }));
    out.push(mk('shape', rectPts(-16 * k + f * 3 * k, -140 * k, 32 * k, 10 * k), 'dark', 'visor', { smooth: false }));
  }
  let top = Infinity;
  for (const p of out) for (const q of p.pts) top = Math.min(top, q[1]);
  return {
    prims: out,
    anchors: { mouth: [head.cx + f * head.r * 0.4, head.cy + head.r * 0.4], mouthVisible: true, headTop: [head.cx, top], head, faceBox: null },
  };
}

function mapAnchors(a: CharacterAnchors, x: number, cam: Camera): CharacterAnchors {
  const m = (p: Pt): Pt => [(p[0] + x) * cam.s + cam.tx, p[1] * cam.s + cam.ty];
  return {
    mouth: m(a.mouth),
    mouthVisible: a.mouthVisible,
    headTop: m(a.headTop),
    head: { cx: (a.head.cx + x) * cam.s + cam.tx, cy: a.head.cy * cam.s + cam.ty, r: a.head.r * cam.s },
    faceBox: a.faceBox ? { x: (a.faceBox.x + x) * cam.s + cam.tx, y: a.faceBox.y * cam.s + cam.ty, w: a.faceBox.w * cam.s, h: a.faceBox.h * cam.s } : null,
  };
}

/** Speakers of a panel in the order of their first line. */
function speakersOf(p: PanelPlan): string[] {
  return p.chars
    .map((c, i) => ({ id: c.id, k: c.speaks ? (c.firstLine ?? i) : Infinity }))
    .filter((c) => c.k !== Infinity)
    .sort((a, b) => a.k - b.k)
    .map((c) => c.id);
}

/** Gestures whose hands a close-up should show (a hand at the face shows anyway). */
const CHEST_GESTURES = ['arms crossed', 'thinking', 'shrugging', 'holding', 'pointing', 'waving', 'presenting', 'on phone'];

/**
 * For a close-up: the lowest hand (or held prop) of a chest-level gesture, so the camera can pull
 * back and show it. Hands down at the hips don't count; that is a medium shot.
 */
function showTo(c: CharPlan, b: BuiltCharacter): { showTo?: number } {
  if (!c.hold?.length && !c.poses.some((p) => CHEST_GESTURES.includes(p))) return {};
  const { cy, r } = b.anchors.head;
  let y = -Infinity;
  for (const p of b.prims) {
    const id = p.id ?? '';
    if (!id.startsWith(`${c.id}.hand.`) && !id.startsWith(`${c.id}.prop.`)) continue;
    for (const q of p.pts) y = Math.max(y, q[1]);
  }
  if (!Number.isFinite(y) || y > cy + 4 * r) return {};
  return { showTo: y + 0.35 * r };
}

/** World x range from a desk sitter at `x` to most of their monitor. */
function deskReach(x: number, dir: number): { x0: number; x1: number } {
  const far = x + dir * (DESK_OFFSET - 5);
  return { x0: Math.min(x, far), x1: Math.max(x, far) };
}

/** Stage every panel of a strip. Never throws for bad poses: falls back and warns. */
export function stageStrip(plans: readonly PanelPlan[], cast: Readonly<Record<string, CastEntry>>, opts: StageOptions): StagedPanel[] {
  return stagePanels(plans, cast, opts) as StagedPanel[];
}

/**
 * Stage the panels `only` picks (all when it is left out), exactly as stageStrip would stage them
 * in the whole strip: the cheap state later panels depend on (room layout, the desk, who a
 * close-up last talked to) is still worked out for every panel; the drawing is skipped. Skipped
 * panels are undefined.
 */
export function stagePanels(
  plans: readonly PanelPlan[],
  cast: Readonly<Record<string, CastEntry>>,
  opts: StageOptions & { only?: (index: number) => boolean },
): (StagedPanel | undefined)[] {
  const rank = (id: string) => {
    const i = opts.order.indexOf(id);
    return i < 0 ? 1e6 : i;
  };
  // ---- one stage per room (the same room at another time of day is the same stage)
  const stages = new Map<string, { ids: string[]; sitters: Set<string>; setting: Setting; rules: SideRule[]; votes: Map<string, number> }>();
  plans.forEach((p, pi) => {
    const st = stages.get(p.setting.room) ?? { ids: [], sitters: new Set<string>(), setting: p.setting, rules: [], votes: new Map<string, number>() };
    for (const c of p.chars) {
      if (!st.ids.includes(c.id)) st.ids.push(c.id);
      if (seated(c, cast[c.id])) st.sitters.add(c.id);
      const t = c.pointAt ?? c.look?.target;
      const f = facingOf(c);
      if (t && t !== c.id && f !== 0) st.rules.push({ a: t, b: c.id, side: f });
    }
    // reading order: whoever speaks first in a panel should stand to the left (earlier panels weigh a little more)
    const sp = speakersOf(p);
    for (let i = 0; i < sp.length; i++)
      for (let j = i + 1; j < sp.length; j++) {
        const k = `${sp[i]}|${sp[j]}`;
        st.votes.set(k, (st.votes.get(k) ?? 0) + 1 + 0.01 * (plans.length - pi));
      }
    stages.set(p.setting.room, st);
  });
  const slotsBy = new Map<string, Map<string, Slot>>();
  for (const [key, st] of stages) {
    st.ids.sort((a, b) => rank(a) - rank(b));
    const net = (a: string, b: string) => (st.votes.get(`${a}|${b}`) ?? 0) - (st.votes.get(`${b}|${a}`) ?? 0);
    // insertion sort by pairwise votes; characters with no vote between them keep mention order
    const ids: string[] = [];
    for (const id of st.ids) {
      let at = ids.length;
      for (let i = ids.length - 1; i >= 0; i--) if (net(id, ids[i]!) > 0) at = i;
      ids.splice(at, 0, id);
    }
    st.ids = ids;
    applySideRules(st.ids, st.rules);
    slotsBy.set(key, layoutStage(st.ids, cast, st.setting, st.sitters));
  }

  const deskRooms = new Set(plans.filter((p) => p.props?.some((q) => q.on === 'desk' || q.on === 'table')).map((p) => p.setting.room));
  const laptopRooms = new Set(plans.filter((p) => p.props?.some((q) => q.on === 'desk' && q.prop === 'laptop')).map((p) => p.setting.room));
  // ---- the desk sitter of each room with a desk. If they type in any panel there, the desk
  // stands to one side of them (the same side in every panel of the room) and they work at it: away
  // from the others in the room, so the desk never stands between people; alone, the side an
  // explicit facing on a typing line gives, else their right. If they never type (or
  // type in a back view), the desk is centred behind them as a backdrop, as before.
  const deskOf = new Map<string, { id: string; dir: number; side: boolean }>();
  for (const [room, st] of stages) {
    if (!st.setting.pieces.includes('desk')) continue;
    const id = st.ids.find((i) => st.sitters.has(i));
    if (id === undefined) continue;
    const typingLines = plans.filter((p) => p.setting.room === room).map((p) => p.chars.find((q) => q.id === id)).filter((c): c is CharPlan => !!c && c.poses.includes('typing'));
    if (!typingLines.length) {
      deskOf.set(room, { id, dir: 1, side: false });
      continue;
    }
    const given = typingLines.find((c) => c.view !== undefined || c.yaw !== undefined);
    if (given && facingOf(given) === 0) {
      // typing in a front or back view: the desk is a backdrop behind (or in front of) them
      deskOf.set(room, { id, dir: 1, side: false });
      continue;
    }
    const slots = slotsBy.get(room)!;
    const x = slots.get(id)!.x;
    const others = st.ids.filter((i) => i !== id).map((i) => slots.get(i)!.x);
    let dir: number;
    if (others.length) {
      const mean = others.reduce((a, b) => a + b, 0) / others.length;
      dir = mean > x ? -1 : 1;
    } else dir = given ? facingOf(given) : 1;
    deskOf.set(room, { id, dir, side: true });
  }
  const lastPartner = new Map<string, string>();
  return plans.map((plan, pi): StagedPanel | undefined => {
    const warnings: string[] = [];
    const slots = slotsBy.get(plan.setting.room)!;
    const st = stages.get(plan.setting.room)!;
    const close = plan.shot.size === 'close-up' || plan.shot.size === 'extreme close-up';
    const subjectIds = close && plan.subjects?.length ? plan.subjects : plan.chars.map((c) => c.id);
    // close-ups show only their subjects
    const visible = plan.chars.filter((c) => subjectIds.includes(c.id));
    // Close and medium two-shots cheat the subjects closer together (as film and comics do);
    // left-right order and the group's centre stay the same.
    const cheat = new Map<string, number>();
    const medium = plan.shot.size === 'medium';
    if ((close || medium) && visible.length > 1) {
      const ids = visible.map((c) => c.id).sort((a, b) => (slots.get(a)?.x ?? 0) - (slots.get(b)?.x ?? 0));
      const xs0 = ids.map((id) => slots.get(id)?.x ?? 0);
      const mean = xs0.reduce((a, b) => a + b, 0) / xs0.length;
      const xs: number[] = [0];
      // social formats (fill) cheat a medium pair tighter still: their panels are narrower for the lettering
      const k = close ? 2.3 : plan.fill ? 2.4 : 2.75;
      for (let i = 1; i < ids.length; i++) {
        const want = k * ((slots.get(ids[i - 1]!)?.r ?? 24) + (slots.get(ids[i]!)?.r ?? 24));
        xs.push(xs[i - 1]! + Math.min(want, xs0[i]! - xs0[i - 1]!));
      }
      const m2 = xs[xs.length - 1]! / 2;
      ids.forEach((id, i) => cheat.set(id, mean + xs[i]! - m2));
    }
    const xOf = (id: string) => cheat.get(id) ?? slots.get(id)?.x ?? 0;
    {
      const sp = speakersOf(plan).filter((id) => visible.some((c) => c.id === id));
      for (let i = 0; i + 1 < sp.length; i++)
        if (xOf(sp[i]!) > xOf(sp[i + 1]!))
          warnings.push(`${sp[i]} speaks before ${sp[i + 1]} but stands to their right (kept for continuity with other panels in this place); balloons stack top to bottom, so check the reading order`);
    }

    const partnerOf = (c: CharPlan): string | undefined => {
      const others = visible.filter((o) => o.id !== c.id);
      const pick = (list: CharPlan[]) =>
        list.sort((a, b) => Math.abs(xOf(a.id) - xOf(c.id)) - Math.abs(xOf(b.id) - xOf(c.id)) || rank(a.id) - rank(b.id))[0]?.id;
      const p = pick(others.filter((o) => o.speaks)) ?? pick(others);
      if (p) return p;
      if (close) {
        const lp = lastPartner.get(c.id);
        if (lp && slots.has(lp)) return lp;
      }
      return undefined;
    };
    if (opts.only && !opts.only(pi)) {
      // not drawn: only carry who each one last talked to on to the next close-up
      for (const c of visible) {
        const p = partnerOf(c);
        if (p) lastPartner.set(c.id, p);
      }
      return undefined;
    }

    // pass 1 with estimated heads, pass 2 with the real ones
    const heads = new Map<string, Pt>();
    const estimateHead = (id: string): Pt => {
      const e = cast[id];
      const r = headR(e);
      const plan2 = plan.chars.find((c) => c.id === id);
      const h = isCat(e) ? 3.3 * r : e && e.kind === 'figure' ? (plan2 && sits(plan2) ? 4.4 : 5.4) * r : 4 * r;
      return [xOf(id), -h];
    };
    const headOf = (id: string): Pt => heads.get(id) ?? estimateHead(id);

    const built = new Map<string, { b: BuiltCharacter; yaw: number; heldTop?: number }>();
    const deskFacing = new Set<string>();
    const buildOne = (c: CharPlan): { b: BuiltCharacter; yaw: number; heldTop?: number } => {
      const e = cast[c.id];
      const x = xOf(c.id);
      const partner = partnerOf(c);
      const local = (p: Pt): Pt => [p[0] - x, p[1]];
      // an explicit view is honoured as written: no automatic head turn toward the partner
      const explicit = c.view !== undefined || c.yaw !== undefined;
      const partnerHere = partner !== undefined && visible.some((o) => o.id === partner);
      // staging defaults for the body (the head still turns toward the partner):
      // - the desk sitter works at the desk: typing, or with nobody in the panel to talk to
      // - a lone character (the partner is off panel) cheats toward the camera, a slight turn
      //   toward where the partner was, so the face reads (never a back or a deep 3/4)
      let autoYaw: number | undefined;
      const dk = deskOf.get(plan.setting.room);
      const typing = c.poses.includes('typing');
      const deskSitter = !!dk?.side && dk.id === c.id && (sits(c) || typing);
      // a sitter busy with something else (holding a prop, a gesture) faces the camera instead
      const idle = !c.hold?.length && c.poses.every((p) => poseDef(p)?.layer !== 'gesture');
      const atDesk = deskSitter && !explicit && !c.pointAt && (typing || (!partnerHere && idle));
      // a close-up keeps more of the face: three-quarter instead of near profile
      if (atDesk) autoYaw = dk!.dir * (close ? 45 : DESK_YAW);
      else if (!explicit && !c.pointAt && partner !== undefined && !partnerHere) autoYaw = Math.sign(xOf(partner) - x || 1) * LONE_YAW;
      let lookAt: Pt | undefined = partner && !explicit ? local(headOf(partner)) : undefined;
      let target: Pt | undefined;
      if (c.pointAt) {
        if (c.pointAt === c.id) warnings.push(`${c.id} points at themself; pointing forward instead`);
        else if (slots.has(c.pointAt)) target = local(headOf(c.pointAt));
        else warnings.push(`${c.id} points at '${c.pointAt}', who isn't in this scene; pointing forward instead`);
      } else if (c.poses.includes('pointing') && partner) {
        // `pointing` with no target aims at the other character (if they're on the side being faced)
        const f = facingOf(c);
        if (!explicit || f === 0 || Math.sign(xOf(partner) - x) === f) target = local(headOf(partner));
      }
      let headYaw = c.headYaw;
      if (c.look?.target) {
        if (slots.has(c.look.target) && c.look.target !== c.id) lookAt = local(headOf(c.look.target));
        else warnings.push(`${c.id} looks at '${c.look.target}', who isn't in this scene; ignored`);
      }
      const view = c.view;
      let yaw = c.yaw ?? autoYaw;
      if (yaw === undefined && view !== undefined) {
        try {
          yaw = viewYaw(view);
        } catch {
          warnings.push(`${c.id}: unknown view '${view}'; using auto-facing`);
        }
      }
      const resolved = resolveYaw({ yaw, target, lookAt, pointing: !!c.pointAt || c.poses.includes('pointing') });
      if (c.look?.toward) {
        const hy = headOf(c.id)[1];
        const t = c.look.toward;
        if (t === 'front') headYaw = -resolved;
        else if (t === 'left') lookAt = [-600, hy];
        else if (t === 'right') lookAt = [600, hy];
        else lookAt = [Math.sign(Math.sin((resolved * Math.PI) / 180)) * 80, hy + (t === 'up' ? -400 : 400)];
      }
      // working at the desk (auto, or an explicit facing toward it): the shot keeps the monitor in
      if (deskSitter && (atDesk || (typing && Math.sign(Math.sin(((yaw ?? 0) * Math.PI) / 180)) === dk!.dir))) deskFacing.add(c.id);
      if (!e || e.kind === 'placeholder') {
        if (!e) warnings.push(`character '${c.id}' has no definition; drawing a placeholder`);
        const entry = e ?? { kind: 'placeholder' as const, id: c.id, rig: 'unknown', size: 'average' as const, color: 'teal', warnings: [] };
        return { b: placeholder(entry, Math.sign(Math.sin((resolved * Math.PI) / 180))), yaw: resolved };
      }
      const o: BuildOptions = {
        poses: c.poses.length ? c.poses : ['standing'],
        yaw,
        headYaw,
        lookAt,
        target,
        emotions: c.emotions.length ? c.emotions : [['neutral', 1]],
        face: c.face,
        eyes: opts.eyes,
        limbScale: opts.limbScale,
      };
      if (c.hold?.length) o.hold = Math.min(2, c.hold.length);
      if (sits(c)) o.seatY = plan.setting.seat.height;
      const b = safeBuild(e.spec, o, warnings, c.id);
      if (!c.hold?.length) return { b, yaw: resolved };
      const held = attachHeld({
        id: c.id, built: b, poses: o.poses ?? [], handed: e.spec.handed ?? 'R', yaw: resolved, headR: headR(e), hold: c.hold,
        props: opts.props ?? new Map(), warnings,
      });
      return { b: held.built, yaw: resolved, heldTop: held.top };
    };
    const order = [...visible].sort((a, b) => Number(!!a.pointAt) - Number(!!b.pointAt) || rank(a.id) - rank(b.id));
    for (let pass = 0; pass < 2; pass++) {
      const passWarnings = warnings.length;
      for (const c of order) {
        const r = buildOne(c);
        built.set(c.id, r);
        heads.set(c.id, [r.b.anchors.head.cx + xOf(c.id), r.b.anchors.head.cy]);
      }
      if (pass === 0) warnings.length = passWarnings; // keep one copy of each warning
    }
    for (const c of visible) {
      const p = partnerOf(c);
      if (p) lastPartner.set(c.id, p);
    }

    // ---- camera (the desk sitter's monitor belongs in the frame)
    const dkPanel = deskOf.get(plan.setting.room);
    const subjects: Subject[] = visible.map((c) => {
      const { b, yaw, heldTop } = built.get(c.id)!;
      const x = xOf(c.id);
      const bx = boxOf(b.prims);
      const s = Math.sin((yaw * Math.PI) / 180);
      return {
        id: c.id,
        box: { x0: bx.x0 + x, x1: bx.x1 + x, y0: bx.y0, y1: bx.y1 },
        // a balloon or umbrella held over the head stays in a wide or medium frame
        headTop: close || heldTop === undefined ? b.anchors.headTop[1] : Math.min(b.anchors.headTop[1], heldTop),
        head: { cx: b.anchors.head.cx + x, cy: b.anchors.head.cy, r: b.anchors.head.r },
        facing: Math.abs(s) < 0.3 || Math.abs(yaw) > 100 ? 0 : Math.sign(s),
        ...(dkPanel && deskFacing.has(c.id) ? { reach: deskReach(x, dkPanel.dir) } : {}),
        ...(close ? showTo(c, b) : {}),
      };
    });
    const cam = frame(plan.shot, { w: plan.w, h: plan.h }, subjects, { indoor: plan.setting.indoor, lettered: plan.lettered ?? true, ...(plan.headroom !== undefined ? { headroom: plan.headroom } : {}), ...(plan.maxHeadroom !== undefined ? { maxHeadroom: plan.maxHeadroom } : {}), ...(plan.ground !== undefined ? { ground: plan.ground } : {}), ...(plan.fill ? { fill: plan.fill } : {}) });

    // ---- backdrop
    const sitters: Sitter[] = visible.filter((c) => seated(c, cast[c.id])).map((c) => ({
      id: c.id,
      x: xOf(c.id),
      facing: subjects.find((s) => s.id === c.id)?.facing ?? 0,
      seat: plan.setting.seat,
    }));
    const dk = deskOf.get(plan.setting.room);
    const deskDir = dk?.dir ?? 1;
    const deskX = dk !== undefined ? xOf(dk.id) + (dk.side ? deskDir * DESK_OFFSET : 0) : 0;
    const headBoxes: PanelBox[] = visible.map((c) => {
      const { b } = built.get(c.id)!;
      const a = mapAnchors(b.anchors, xOf(c.id), cam);
      const r = a.head.r;
      const top = Math.min(a.headTop[1], a.head.cy - r);
      return { x: a.head.cx - r * 1.3, y: top, w: r * 2.6, h: a.head.cy + r * 1.15 - top };
    });
    // once a prop stands on this room's desk, the desk's own mug is gone in every panel of the room
    const deskProps = deskRooms.has(plan.setting.room) && plan.setting.pieces.includes('desk');
    const scenery = buildScenery({ setting: plan.setting, cam, sitters, deskX, deskDir, deskLaptop: laptopRooms.has(plan.setting.room), shot: plan.shot.size, heads: headBoxes, deskProps });
    const backdrop = scenery.prims;

    // ---- characters, back to front: earlier mentions first, pointers last so the gesture reads
    const wk = Math.min(1.5, Math.max(1, Math.sqrt(cam.s / 1.4)));
    const characters: StagedCharacter[] = order.map((c) => {
      const { b } = built.get(c.id)!;
      const x = xOf(c.id);
      let prims = place(b.prims, x * cam.s + cam.tx, cam.ty, cam.s);
      if (wk !== 1) prims = prims.map((p) => ({ ...p, weight: p.weight * wk }));
      const anchors = mapAnchors(b.anchors, x, cam);
      const e = cast[c.id];
      const sc: StagedCharacter = { id: c.id, prims, anchors };
      const held = prims.filter((p) => p.id?.startsWith(`${c.id}.prop.`));
      if (held.length) {
        const ids = [...new Set(held.map((p) => p.id!.split('.').slice(0, 3).join('.')))];
        sc.propBoxes = ids.map((k) => primsBox(held.filter((p) => p.id!.startsWith(k + '.')))!).filter(Boolean);
      }
      if (!e || e.kind === 'placeholder') {
        const bx = boxOf(prims);
        sc.placeholder = { label: `${c.id}: ${e ? e.rig : 'undefined'} (not drawn yet)`, at: [(bx.x0 + bx.x1) / 2, bx.y1 + 14] };
      }
      return sc;
    });
    // ---- a resting cat beside a counter or desk hops up onto it
    if (!close)
      for (const sc of characters) {
        const c = visible.find((v) => v.id === sc.id)!;
        if (!isCat(cast[sc.id]) || !c.poses.some((p) => PERCH_POSES.includes(p))) continue;
        const moved = perch(sc, characters, scenery.surfaces, cam);
        if (moved) Object.assign(sc, moved);
      }
    // ---- props standing on surfaces, clear of the characters
    let props: StagedProp[] = [];
    if (plan.props?.length) {
      const people = characters.map((sc) => {
        const bx = boxOf(sc.prims);
        // an arm stretched out to one side (presenting, gesturing): the figure's box reaches much
        // farther that way than the other
        const cx = sc.anchors.head.cx;
        const lean = (bx.x1 - cx) - (cx - bx.x0);
        const reach = Math.abs(lean) > sc.anchors.head.r * 1.2 ? Math.sign(lean) : 0;
        return {
          id: sc.id, x: cx, r: sc.anchors.head.r, facing: subjects.find((s) => s.id === sc.id)?.facing ?? 0, reach,
          box: { x: bx.x0, y: bx.y0, w: bx.x1 - bx.x0, h: bx.y1 - bx.y0 },
        };
      });
      // a close-up shows the set from afar: only props placed in this very panel are worth drawing
      const placements = close ? plan.props.filter((p) => p.explicit) : plan.props;
      const r = placeProps({ placements, surfaces: scenery.surfaces, cam, people, props: opts.props ?? new Map(), key: plan.setting.room, warnings });
      props = r.props;
      backdrop.push(...r.tables);
    }
    return { cam, backdrop, avoid: scenery.avoid, characters, props, warnings };
  });
}

/**
 * Lift a cat onto the nearest table-top surface (counter, desk ...) it is standing beside: within
 * about a body length, clear of the other characters, and with its head still in the panel.
 * Returns the moved prims and anchors, or undefined to leave it on the floor.
 */
function perch(sc: StagedCharacter, all: readonly StagedCharacter[], surfaces: readonly Surface[], cam: Camera): Pick<StagedCharacter, 'prims' | 'anchors'> | undefined {
  const bx = boxOf(sc.prims);
  const w = bx.x1 - bx.x0;
  const cx = (bx.x0 + bx.x1) / 2;
  const floor = bx.y1;
  let best: { dx: number; dy: number } | undefined;
  for (const sf of surfaces) {
    if (!PERCH_ON.includes(sf.name) || sf.x1 - sf.x0 < w * 1.05 || sf.y >= floor - 4) continue;
    const x = Math.max(sf.x0 + w / 2 + 2, Math.min(sf.x1 - w / 2 - 2, cx));
    const dx = x - cx;
    if (Math.abs(dx) > w * 1.1) continue;
    if (x - w / 2 < 2 || x + w / 2 > cam.w - 2) continue;
    const dy = sf.y - floor;
    if (bx.y0 + dy < cam.h * 0.06) continue;
    const box = { x0: bx.x0 + dx, x1: bx.x1 + dx, y0: bx.y0 + dy, y1: bx.y1 + dy };
    const hits = all.some((o) => {
      if (o === sc) return false;
      const b = boxOf(o.prims);
      return box.x0 < b.x1 - 4 && box.x1 > b.x0 + 4 && box.y0 < b.y1 && box.y1 > b.y0;
    });
    if (hits) continue;
    if (!best || Math.abs(dx) < Math.abs(best.dx)) best = { dx, dy };
  }
  if (!best) return undefined;
  const { dx, dy } = best;
  const m = (p: Pt): Pt => [p[0] + dx, p[1] + dy];
  const a = sc.anchors;
  return {
    prims: sc.prims.map((p) => ({ ...p, pts: p.pts.map(m) })),
    anchors: {
      ...a,
      mouth: m(a.mouth),
      headTop: m(a.headTop),
      head: { ...a.head, cx: a.head.cx + dx, cy: a.head.cy + dy },
      faceBox: a.faceBox ? { ...a.faceBox, x: a.faceBox.x + dx, y: a.faceBox.y + dy } : null,
    },
  };
}

/** buildCharacter, falling back to fewer poses (then standing) instead of throwing. */
function safeBuild(spec: CharacterSpec, o: BuildOptions, warnings: string[], id: string): BuiltCharacter {
  try {
    return buildCharacter(spec, o);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const poses = o.poses ?? [];
    const base = poses.find((p) => poseDef(p)?.layer === 'base');
    warnings.push(`${id}: ${msg} Drawing ${base ?? 'standing'} without gestures.`);
    try {
      return buildCharacter(spec, { ...o, poses: [base ?? 'standing'] });
    } catch (e2) {
      warnings.push(`${id}: ${e2 instanceof Error ? e2.message : String(e2)} Drawing a neutral standing figure.`);
      return buildCharacter(spec, { ...o, poses: ['standing'], emotions: [['neutral', 1]] });
    }
  }
}
