/**
 * Clothes as body parts: details on the torso front (tie, blazer lapels, cardigan opening, tee
 * neckline), and skirts and dresses as a projected cone from the waist to the hem that follows
 * the thighs (standing, sitting, running). Short sleeves and bare legs are flags the figure reads.
 */
import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import type { BodyCtx, PartDef } from './part-kit.ts';
import type { Item } from './items.ts';
import { BAND } from './items.ts';
import type { Vec3 } from './types.ts';
import { D2R, hull, project, vadd } from './space.ts';

const colorOr = (c: BodyCtx, role: 'top' | 'bottom' | 'accent' | 'skin'): string => {
  const p = c.part.params?.color;
  return typeof p === 'string' ? p : c.color(role);
};

/**
 * A point on the torso front: x lateral px (+ = character's left), f = fraction down from the
 * neck to the pelvis. The front bulges forward as a half ellipse across the chest.
 */
function front(c: BodyCtx, x: number, f: number, lift = 0.6): { p: Pt; d: number } {
  const W = c.shoulder + 3 - f * (c.shoulder - c.P.hip) * 0.6;
  const z = c.depth * Math.sqrt(Math.max(0.05, 1 - (x / W) ** 2)) + lift;
  const base = vadd(c.neck, c.up, -f * c.torso);
  return project([base[0] + x, base[1], base[2] + z], c.yaw);
}

/** Front details only read when the chest faces the viewer. */
const facing = (c: BodyCtx) => Math.cos(c.yaw * D2R);

function frontShape(c: BodyCtx, xf: [number, number][], id: string, role: string, depth: number, closed = true): Item[] {
  if (facing(c) < 0.2) return [];
  const pts = xf.map(([x, f]) => front(c, x, f).p);
  const prim = closed ? c.mk('shape', pts, id, { role }) : c.mk('line', pts, id, { closed: false, weight: 0.75 });
  return [{ prim, band: BAND.body, depth }];
}

/** Waist-to-hem cone; the hem follows the thighs so it covers the lap when sitting. */
function skirt(c: BodyCtx, id: string, role: string, length: number): Item[] {
  const { yaw, pelvis, P } = c;
  const pts: Pt[] = [];
  const waistY = pelvis[1] - 0.14 * c.torso;
  const rx = P.hip + 5 + (P.belly ?? 0) * 3;
  const rz = 0.8 * rx;
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * 2 * Math.PI;
    pts.push(project([pelvis[0] + rx * Math.cos(t), waistY, pelvis[2] + rz * Math.sin(t)], yaw).p);
  }
  const hem: Vec3[] = [];
  for (const s of ['L', 'R'] as const) {
    const { hip, knee } = c.legs[s];
    hem.push([hip[0] + (knee[0] - hip[0]) * length, hip[1] + (knee[1] - hip[1]) * length, hip[2] + (knee[2] - hip[2]) * length]);
  }
  const mid: Vec3 = [(hem[0]![0] + hem[1]![0]) / 2, (hem[0]![1] + hem[1]![1]) / 2, (hem[0]![2] + hem[1]![2]) / 2];
  const flare = rx * 1.35;
  const sitting = c.support === 'sit';
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * 2 * Math.PI;
    for (const h of [...hem, mid]) {
      const r = h === mid && !sitting ? flare : P.legW * 0.95 + (sitting ? 2 : 4);
      pts.push(project([h[0] + r * Math.cos(t), h[1] + 1.5, h[2] + r * 0.8 * Math.sin(t)], yaw).p);
    }
  }
  // over the thighs when they come forward (sitting, a running stride), else just over the hips
  const forward = (['L', 'R'] as const).some((s) => c.legs[s].knee[2] - c.legs[s].hip[2] > 0.4 * P.thigh);
  return [{ prim: c.mk('shape', hull(pts), id, { role, shade: true }), band: BAND.body, depth: forward ? 98 : 1 }];
}

export const CLOTHES: Record<string, PartDef> = {
  tie: {
    body: (c) => {
      const k = c.shoulder / 14;
      const role = colorOr(c, 'accent');
      return [
        ...frontShape(c, [[-2.2 * k, 0.03], [2.2 * k, 0.03], [1.5 * k, 0.1], [-1.5 * k, 0.1]], 'tie.knot', role, 8),
        ...frontShape(c, [[-1.4 * k, 0.1], [1.4 * k, 0.1], [2.9 * k, 0.48], [0, 0.57], [-2.9 * k, 0.48]], 'tie', role, 7.5),
      ];
    },
  },
  blazer: {
    torsoExt: 7,
    body: (c) => {
      const k = c.shoulder / 14;
      return [
        // shirt V at the open neck, lapels, the front edge and two buttons
        ...frontShape(c, [[-4.5 * k, 0.0], [4.5 * k, 0.0], [0, 0.4]], 'blazer.shirt', 'white', 6.5),
        ...frontShape(c, [[-4.5 * k, 0.0], [-7 * k, 0.14], [-3.5 * k, 0.17], [0, 0.4]], 'blazer.lapel.R', '', 9, false),
        ...frontShape(c, [[4.5 * k, 0.0], [7 * k, 0.14], [3.5 * k, 0.17], [0, 0.4]], 'blazer.lapel.L', '', 9, false),
        ...frontShape(c, [[0, 0.4], [0, 1.08]], 'blazer.edge', '', 9, false),
        ...[0.6, 0.8].flatMap((f, i) => {
          if (facing(c) < 0.2) return [];
          const q = front(c, 1.6 * k, f);
          return [{ prim: c.mk('ink', ellipsePts(q.p[0], q.p[1], 0.9, 0.9, 8), `blazer.button.${i}`), band: BAND.body, depth: 9 }];
        }),
      ];
    },
  },
  cardigan: {
    torsoExt: 6,
    body: (c) => {
      const k = c.shoulder / 14;
      const inner = typeof c.part.params?.inner === 'string' ? c.part.params.inner : 'white';
      return [
        ...frontShape(c, [[-4 * k, 0.0], [4 * k, 0.0], [2.2 * k, 0.32], [2.2 * k, 1.04], [-2.2 * k, 1.04], [-2.2 * k, 0.32]], 'cardigan.shirt', inner, 6.5),
        ...[0.45, 0.65, 0.85].flatMap((f, i) => {
          if (facing(c) < 0.2) return [];
          const q = front(c, -2.2 * k, f);
          return [{ prim: c.mk('ink', ellipsePts(q.p[0], q.p[1], 0.85, 0.85, 8), `cardigan.button.${i}`), band: BAND.body, depth: 9 }];
        }),
      ];
    },
  },
  tshirt: {
    sleeves: 'short',
    body: (c) => frontShape(c, [[-3.8, 0.0], [-2, 0.07], [0, 0.09], [2, 0.07], [3.8, 0.0]], 'tshirt.neck', '', 7, false),
  },
  skirt: { bareLegs: true, body: (c) => skirt(c, 'skirt', colorOr(c, 'bottom'), 0.78) },
  dress: { bareLegs: true, torsoExt: 0, body: (c) => skirt(c, 'dress', colorOr(c, 'top'), 0.88) },
};
