/**
 * Robot body parts on the human skeleton: a boxy chest with a front panel, a hip block, and the
 * optional tracked wheel base. Boxes are real 3D boxes (robot.ts boxFaces), so they turn with the
 * body and show their side faces in three-quarter views.
 */
import type { Pt } from '../core/geom.ts';
import { ellipsePts } from '../core/geom.ts';
import type { Item, Make } from './items.ts';
import { BAND } from './items.ts';
import type { Proportions, Vec3 } from './types.ts';
import type { Proj } from './space.ts';
import { clamp, hull, vadd, vnorm, vscale } from './space.ts';
import { boxFaces, ROBOT_ROLES } from './robot.ts';

type Projector = (v: Vec3) => Proj;

const viewOf = (proj: Projector) => (v: Vec3): Vec3 => {
  const q = proj(v);
  return [q.p[0], q.p[1], q.d];
};

/** Chest box (spot colour) with a front panel, and a hip block (metal). */
export function robotTorso(mk: Make, proj: Projector, pelvis: Vec3, neck: Vec3, up: Vec3, S: number, D: number, P: Proportions, yaw: number, shell: string, accent: string): Item[] {
  void yaw;
  const out: Item[] = [];
  const view = viewOf(proj);
  const down = vscale(up, -1);
  const fwd = vnorm([0, up[2], -up[1]]);
  const torsoLen = Math.hypot(neck[0] - pelvis[0], neck[1] - pelvis[1], neck[2] - pelvis[2]);
  // chest: from just above the shoulders down to a third of the way to the hips
  const top = vadd(neck, up, 3);
  const bot = vadd(pelvis, up, torsoLen * 0.3);
  const hh = Math.hypot(top[0] - bot[0], top[1] - bot[1], top[2] - bot[2]) / 2;
  const c: Vec3 = [(top[0] + bot[0]) / 2, (top[1] + bot[1]) / 2, (top[2] + bot[2]) / 2];
  const hw = S + 3.5;
  const hd = D * 0.82;
  const faces = boxFaces(c, [hw, 0, 0], vscale(down, hh), vscale(fwd, hd), view);
  for (const f of faces)
    out.push({ prim: mk('shape', f.pts, `torso.${f.name}`, { role: shell, smooth: false, shade: f.name !== 'front' }), band: BAND.body, depth: 0 });
  const front = faces.find((f) => f.name === 'front');
  if (front && front.facing > 0.25) {
    // a control panel, kept asymmetric so it never reads as a second face: a narrow dark panel
    // off to one side with a column of square buttons, and a dial knob beside it
    const at = (u: number, v: number): Pt => {
      const q = view(vadd(vadd(vadd(c, [u * hw, 0, 0]), down, v * hh), fwd, hd + 0.3));
      return [q[0], q[1]];
    };
    const panel = [at(-0.62, -0.68), at(-0.12, -0.68), at(-0.12, -0.02), at(-0.62, -0.02)];
    out.push({ prim: mk('shape', panel, 'torso.panel', { role: ROBOT_ROLES.screen, smooth: false, weight: 0.8 }), band: BAND.body, depth: 0.01 });
    for (const [i, [v, role]] of ([[-0.53, ROBOT_ROLES.led], [-0.35, accent], [-0.17, 'red']] as const).entries()) {
      const b = 0.09;
      const sq = [at(-0.37 - b * 1.3, v - b), at(-0.37 + b * 1.3, v - b), at(-0.37 + b * 1.3, v + b), at(-0.37 - b * 1.3, v + b)];
      out.push({ prim: mk('shape', sq, `torso.button.${i}`, { role, smooth: false, weight: 0.5 }), band: BAND.body, depth: 0.02 });
    }
    if (front.facing > 0.45) {
      const k = clamp(front.facing, 0.3, 1);
      const d = at(0.33, -0.4);
      const r = hw * 0.16;
      out.push({ prim: mk('shape', ellipsePts(d[0], d[1], r * k, r, 14), 'torso.dial', { role: ROBOT_ROLES.limb, weight: 0.7 }), band: BAND.body, depth: 0.02 });
      const tip = at(0.33 + 0.1, -0.4 - 0.12);
      out.push({ prim: mk('line', [d, tip], 'torso.dial.tick', { closed: false, weight: 0.7 }), band: BAND.body, depth: 0.03 });
    }
  }
  // hip block, under the chest
  const hc = vadd(pelvis, up, 2);
  const hipFaces = boxFaces(hc, [P.hip + 3, 0, 0], vscale(down, 6.5), vscale(fwd, hd * 0.78), view);
  for (const f of hipFaces)
    out.push({ prim: mk('shape', f.pts, `hips.${f.name}`, { role: ROBOT_ROLES.limb, smooth: false, shade: true }), band: BAND.body, depth: -0.5 });
  return out;
}

/** A tracked base: a column under the hips and two treads with hub wheels on their outer sides. */
export function robotBase(mk: Make, proj: Projector, pelvis: Vec3, P: Proportions, yaw: number, R: number, shell: string): Item[] {
  void yaw;
  void shell;
  const out: Item[] = [];
  const view = viewOf(proj);
  const topY = -2 * R + 1;
  const colTop = pelvis[1] + 3;
  const ch = (topY - colTop) / 2;
  const col = boxFaces([0, colTop + ch, 0], [P.hip + 1, 0, 0], [0, ch, 0], [0, 0, P.hip * 0.9], view);
  for (const f of col) out.push({ prim: mk('shape', f.pts, `base.${f.name}`, { role: ROBOT_ROLES.limb, smooth: false, shade: true }), band: BAND.body, depth: -1 });
  const tw = P.legW * 0.55;
  const Lz = R * 0.95;
  const c0 = view([0, 0, 0]);
  for (const sx of [1, -1]) {
    const xc = sx * (P.hip + 2 + tw);
    const pts: Pt[] = [];
    for (const x of [xc - tw, xc + tw])
      for (let i = 0; i < 16; i++) {
        // the tread loop in the y-z plane: round ends over the two hub wheels
        const a = (i / 16) * 2 * Math.PI;
        for (const z of [-Lz, Lz]) pts.push(proj([x, -R + R * Math.sin(a), z + R * Math.cos(a)]).p);
      }
    const d = proj([xc, -R, 0]).d;
    const depth = d > 0.5 ? 20 + d : -20 + d;
    const side = sx > 0 ? 'L' : 'R';
    out.push({ prim: mk('shape', hull(pts), `tread.${side}`, { role: ROBOT_ROLES.screen, shade: true }), band: BAND.body, depth });
    // hub wheels on the outer face, when it faces the viewer
    const n = view([sx, 0, 0]);
    const facing = (n[2] - c0[2]) / (Math.hypot(n[0] - c0[0], n[1] - c0[1], n[2] - c0[2]) || 1);
    if (facing > 0.15) {
      for (const [i, z] of [-Lz, Lz].entries()) {
        const q = proj([xc + sx * tw, -R, z]).p;
        out.push({ prim: mk('shape', ellipsePts(q[0], q[1], R * 0.58 * facing, R * 0.58, 14), `tread.${side}.hub.${i}`, { role: ROBOT_ROLES.limb, weight: 0.8 }), band: BAND.body, depth: depth + 0.01 + i * 0.001 });
      }
    }
  }
  return out;
}
