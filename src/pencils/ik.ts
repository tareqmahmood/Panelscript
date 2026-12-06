import type { Vec3 } from './types.ts';
import { clamp, vadd, vnorm, vscale, vsub } from './space.ts';

/**
 * Two-bone IK: the middle and end joints for a root reaching toward `target`, with the middle
 * joint bending toward `pole`. Out-of-reach targets are approached along the line (limb nearly
 * straight). Shared by arms (elbows), cat legs (elbows back, knees forward) and robots.
 */
export function ik(sh: Vec3, target: Vec3, a: number, b: number, pole: Vec3): [Vec3, Vec3] {
  const d = vsub(target, sh);
  const L = Math.hypot(d[0], d[1], d[2]) || 1;
  const u = vscale(d, 1 / L);
  const Lc = clamp(L, Math.abs(a - b) + 0.5, (a + b) * 0.995);
  const x = (a * a - b * b + Lc * Lc) / (2 * Lc);
  const y = Math.sqrt(Math.max(0, a * a - x * x));
  const pd = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2];
  let perp = vsub(pole, vscale(u, pd));
  if (Math.hypot(perp[0], perp[1], perp[2]) < 1e-6) perp = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  perp = vnorm(perp);
  const el = vadd(vadd(sh, u, x), perp, y);
  return [el, vadd(sh, u, Lc)];
}
