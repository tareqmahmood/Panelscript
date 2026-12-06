/**
 * Props in a staged panel: held props attach to a hand (scaled to the holder), placed props stand
 * on a set-piece surface or the floor, clear of the characters' bodies and of each other.
 *
 * Held props go in front of the arm and body and under the hand, so the fist closes over the
 * grip point and the prop reads as held. A prop held in the far hand is behind the body, like the
 * hand. Placed props draw after the set and before the characters (they stand on pieces behind
 * them).
 */
import type { Pt } from '../../core/geom.ts';
import type { Prim } from '../../core/prim.ts';
import { HEAD_UNITS, placeProp, primsBox } from '../../props/index.ts';
import type { PropAsset, PropView } from '../../props/index.ts';
import { poseDef } from '../poses.ts';
import type { BuiltCharacter } from '../character.ts';
import type { Camera } from './camera.ts';
import { boxesOverlap, NEAR } from './draw.ts';
import type { PanelBox, Surface } from './draw.ts';
import { sideTable } from './pieces.ts';

/** A prop held by a character in one panel. */
export interface HeldProp {
  prop: string;
  /** Multiplier on the prop's natural size (small 0.7, large 1.4). */
  size: number;
}

/** A prop standing somewhere in one panel. */
export interface PropPlacement {
  prop: string;
  /** Surface word (desk, table, counter, bar, shelf, nightstand, bed, bench, floor). Default floor. */
  on?: string;
  near?: string;
  facing?: 'left' | 'right';
  size: number;
  /** Placed by a line in this panel (not carried over from an earlier panel): warn if it can't be shown. */
  explicit: boolean;
}

export interface StagedProp {
  id: string;
  prims: Prim[];
  box: PanelBox;
}

/** Natural size of a prop for a holder with head radius r (world units). */
const heightFor = (a: PropAsset, size: number, headR: number): number => a.height * HEAD_UNITS * (headR / 24) * size;

/** Which arms the gestures in a pose list use. */
function busyArms(poses: readonly string[]): { primary: boolean; other: boolean } {
  let primary = false;
  let other = false;
  for (const n of poses) {
    const d = poseDef(n);
    if (!d || d.layer !== 'gesture' || n === 'holding') continue;
    for (const [k, lp] of Object.entries(d.limbs ?? {})) {
      if (lp?.reach?.at === 'ear') continue; // a hand at the ear holds the phone
      if (k === 'forelimb.primary' || k === 'forelimb.both') primary = true;
      if (k === 'forelimb.other' || k === 'forelimb.both') other = true;
    }
  }
  return { primary, other };
}

function centroid(pts: readonly Pt[]): Pt {
  let x = 0, y = 0;
  for (const p of pts) {
    x += p[0];
    y += p[1];
  }
  return [x / pts.length, y / pts.length];
}

export interface HoldInput {
  id: string;
  /** Character-local build (world units, x relative to the character). */
  built: BuiltCharacter;
  poses: readonly string[];
  handed: 'L' | 'R';
  /** Resolved body yaw (degrees). */
  yaw: number;
  headR: number;
  hold: readonly HeldProp[];
  props: ReadonlyMap<string, PropAsset>;
  warnings: string[];
}

/**
 * Put held props in the character's hands. Returns the new build and the world top of the held
 * props (for framing), in the same character-local space.
 */
export function attachHeld(o: HoldInput): { built: BuiltCharacter; top: number } {
  const { built, id } = o;
  const prims = [...built.prims];
  let top = Infinity;
  const hands = (['L', 'R'] as const)
    .map((side) => ({ side, i: prims.findIndex((p) => p.id === `${id}.hand.${side}`) }))
    .filter((h) => h.i >= 0)
    .map((h) => {
      const p = prims[h.i]!;
      const b = primsBox([p])!;
      return { side: h.side, at: centroid(p.pts), r: Math.max(b.w, b.h) / 2, depth: p.depth ?? 0, pointing: prims.some((q) => q.id === `${id}.hand.${h.side}.finger`) };
    });
  if (!hands.length) {
    o.warnings.push(`${id} can't hold ${o.hold.map((h) => h.prop).join(' and ')}: no hands drawn`);
    return { built, top };
  }
  // the hand order: a free hand first (a gesture's hand is busy; the gesturing hand is the raised one)
  const busy = busyArms(o.poses);
  const primary = hands.find((h) => h.side === o.handed) ?? hands[0]!;
  const other = hands.find((h) => h !== primary);
  let order = [primary, ...(other ? [other] : [])];
  // one arm gesturing: the free hand is the lower one; otherwise the nearer hand (the far one is
  // behind the body) unless both are about as near (front view), then the primary hand
  if (other && busy.primary !== busy.other) order = [...order].sort((a, b) => b.at[1] - a.at[1]);
  else if (other && Math.abs(primary.depth - other.depth) > 20) order = [...order].sort((a, b) => b.depth - a.depth);
  order = [...order.filter((h) => !h.pointing), ...order.filter((h) => h.pointing)];
  // hands the builder put in the holding pose (forearm forward at chest height) take the props first
  const held = built.anchors.holdOrder ?? [];
  if (held.length) {
    const rank = (h: (typeof hands)[number]) => {
      const i = held.indexOf(`${id}.hand.${h.side}`);
      return i < 0 ? held.length + order.indexOf(h) : i;
    };
    order = [...order].sort((a, b) => rank(a) - rank(b));
  }
  const s = Math.sin((o.yaw * Math.PI) / 180);
  const headX = built.anchors.head.cx;
  o.hold.slice(0, order.length).forEach((h, k) => {
    const asset = o.props.get(h.prop);
    if (!asset) {
      o.warnings.push(`${id} holds '${h.prop}', which isn't a known prop; skipped`);
      return;
    }
    const hand = order[k]!;
    const view: PropView = Math.abs(s) > 0.86 && asset.side ? asset.side : asset.front;
    // drawings face right: face the way the holder faces, or (seen from the front) outward from the body
    const outward = hand.at[0] < headX ? -1 : 1;
    let dir = Math.abs(s) > 0.3 ? Math.sign(s) : outward;
    let height = heightFor(asset, h.size, o.headR);
    let tilt = 0;
    if (view.over !== undefined && view.grip[1] > view.over) {
      // held up over the head: lean outward so the shaft or string passes beside the head, and
      // grow until the top part clears it (within reason)
      const head = built.anchors.head;
      dir = outward;
      const lateral = head.r * 1.25 - Math.abs(hand.at[0] - head.cx);
      const a = lateral > 0 ? Math.min(22, (Math.atan2(lateral, Math.max(1, hand.at[1] - head.cy)) * 180) / Math.PI) : 0;
      tilt = outward * a;
      const need = (hand.at[1] - built.anchors.headTop[1] + 0.3 * o.headR) / ((view.grip[1] - view.over) * Math.cos((a * Math.PI) / 180));
      height = Math.min(Math.max(height, need), height * 1.8);
    }
    // the far hand is behind the body: bring the prop (and the hand over it) in front of the torso,
    // under the near arm, so it still reads
    const far = hand.depth < 1000;
    const placed = placeProp(view, {
      at: hand.at,
      anchor: 'grip',
      height,
      mirror: dir < 0,
      tilt,
      weight: 0.9,
      id: `${id}.prop.${h.prop}`,
      depth: far ? 1040 : hand.depth - 0.0005,
    });
    const b = primsBox(placed);
    if (b) top = Math.min(top, b.y);
    const handIdx = prims.findIndex((p) => p.id === `${id}.hand.${hand.side}`);
    if (far) {
      let at = prims.findIndex((p) => (p.depth ?? 0) >= 1050);
      if (at < 0) at = prims.length;
      prims.splice(at, 0, ...placed, { ...prims[handIdx]!, id: `${id}.hand.${hand.side}.grip`, depth: 1040 });
    } else prims.splice(handIdx, 0, ...placed);
  });
  if (o.hold.length > order.length) o.warnings.push(`${id} has only ${order.length} hand${order.length === 1 ? '' : 's'} free; '${o.hold[order.length]!.prop}' skipped`);
  return { built: { ...built, prims }, top };
}

export interface PlaceInput {
  placements: readonly PropPlacement[];
  surfaces: readonly Surface[];
  cam: Camera;
  /** Visible characters: panel x of the head, head radius, facing (-1, 0, 1), panel box. */
  /** reach: the side (-1/+1) an arm stretches out to, 0 if none; a prop near them goes there. */
  people: readonly { id: string; x: number; r: number; facing: number; reach?: number; box: PanelBox }[];
  props: ReadonlyMap<string, PropAsset>;
  /** Seed key for drawn side tables. */
  key: string;
  warnings: string[];
}

const TABLE_TOPS = ['desk', 'counter', 'bar', 'nightstand', 'table'];

/** Stand props on surfaces. Returns the props plus any side tables drawn for them (backdrop prims). */
export function placeProps(o: PlaceInput): { props: StagedProp[]; tables: Prim[] } {
  const out: StagedProp[] = [];
  const tables: Prim[] = [];
  const surfaces = [...o.surfaces];
  const { cam } = o;
  const taken: { s: Surface; x0: number; x1: number }[] = [];
  for (const pl of o.placements) {
    const asset = o.props.get(pl.prop);
    if (!asset) {
      if (pl.explicit) o.warnings.push(`prop '${pl.prop}' isn't a known prop; skipped`);
      continue;
    }
    const near = pl.near ? o.people.find((p) => p.id === pl.near) : undefined;
    if (pl.near && !near && pl.explicit) o.warnings.push(`prop '${pl.prop}' is near '${pl.near}', who isn't in this panel; placed anyway`);
    const want = pl.on === 'ground' || !pl.on ? 'floor' : pl.on;
    let surf = want === 'table' ? TABLE_TOPS.map((n) => surfaces.find((s) => s.name === n)).find(Boolean) : surfaces.find((s) => s.name === want);
    // `on table, near X`: a table-top across the room won't do; a side table beside X will
    if (surf && want === 'table' && near) {
      const gap = Math.max(surf.x0 - near.x, near.x - surf.x1, 0);
      if (gap > near.r * 4) surf = undefined;
    }
    if (!surf) {
      // no such piece here: a small side table beside the character (or mid-panel)
      // beside the character (the side they face first), clear of everyone else and inside the panel
      const half = 38 * cam.s;
      const free = (x: number) => x - half > 4 && x + half < cam.w - 4 && !o.people.some((p) => p !== near && Math.abs(p.x - x) < p.r * 1.3 + half);
      let px = cam.w / 2;
      if (near) {
        const f = near.reach || near.facing || (near.x < cam.w / 2 ? 1 : -1);
        const cands = [f, -f].map((d) => near.x + d * (near.r * 1.4 + half));
        px = cands.find(free) ?? cands[0]!;
      } else {
        for (let k = 0; k <= 20; k++) {
          const c = cam.w / 2 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * cam.w * 0.04;
          if (free(c) && !o.people.some((p) => Math.abs(p.x - c) < p.r * 1.3 + half)) {
            px = c;
            break;
          }
        }
      }
      const wx = (px - cam.tx) / cam.s;
      const t = sideTable(cam, wx, `${o.key}.${pl.prop}`);
      tables.push(...t.prims);
      surfaces.push(t.surface);
      surf = t.surface;
      if (want !== 'table' && pl.explicit) o.warnings.push(`prop '${pl.prop}': there's no ${want} in this setting, so it stands on a small table (add '${want}' to the setting)`);
    }
    const h = heightFor(asset, pl.size, 24) * surf.s;
    const view = asset.front;
    const w = h * view.aspect;
    const y = surf.y;
    // a prop near someone sits on the side their arm reaches to (they're showing it), else the side
    // they face (where they can see it), else mid-surface on screen
    const lo = Math.max(surf.x0 + w / 2, Math.min(surf.x1 - w / 2, w / 2 + 4));
    const hi = Math.min(surf.x1 - w / 2, Math.max(surf.x0 + w / 2, cam.w - w / 2 - 4));
    let desired = near ? near.x + (near.reach || near.facing || (near.x < cam.w / 2 ? 1 : -1)) * (near.r * 1.5 + w / 2) : (lo + hi) / 2;
    const vertical = (b: PanelBox) => b.y < y && b.y + b.h > y - h;
    const blocked = (x: number): boolean => {
      for (const p of o.people) {
        if (!vertical(p.box)) continue;
        const hw = p.r * 1.25;
        if (x + w / 2 > p.x - hw && x - w / 2 < p.x + hw) return true;
      }
      return taken.some((t) => t.s === surf && x + w / 2 + 3 > t.x0 && x - w / 2 - 3 < t.x1);
    };
    let x = Math.max(Math.min(desired, hi), lo);
    if (lo > hi) x = (surf.x0 + surf.x1) / 2;
    else if (blocked(x)) {
      let best: number | undefined;
      for (let cx = lo; cx <= hi; cx += 2) if (!blocked(cx) && (best === undefined || Math.abs(cx - desired) < Math.abs(best - desired))) best = cx;
      if (best !== undefined) x = best;
      else if (pl.explicit) o.warnings.push(`prop '${pl.prop}': no free spot on the ${surf.name}; it overlaps a character`);
    }
    desired = x;
    const faceLeft = pl.facing ? pl.facing === 'left' : near ? near.x < x : false;
    const prims = placeProp(view, { at: [x, y], anchor: 'base', height: h, mirror: faceLeft, weight: NEAR, id: `prop.${pl.prop}` });
    const box = primsBox(prims);
    if (!box) continue;
    const visW = Math.max(0, Math.min(cam.w, box.x + box.w) - Math.max(0, box.x));
    const visH = Math.max(0, Math.min(cam.h, box.y + box.h) - Math.max(0, box.y));
    if (visW * visH < 0.6 * box.w * box.h) {
      if (pl.explicit) o.warnings.push(`prop '${pl.prop}' on the ${surf.name} is out of frame in this shot; not drawn`);
      continue;
    }
    taken.push({ s: surf, x0: x - w / 2, x1: x + w / 2 });
    out.push({ id: pl.prop, prims, box });
  }
  return { props: out, tables };
}

/** True if a box overlaps any of the others (tests and staging checks). */
export const overlapsAny = (b: PanelBox, others: readonly PanelBox[], m = 0): boolean => others.some((o) => boxesOverlap(b, o, m));
