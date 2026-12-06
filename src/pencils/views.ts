import type { Pt } from '../core/geom.ts';
import type { ViewName } from './types.ts';
import { unknown } from './vocab.ts';
import { clamp, wrap180 } from './space.ts';

/** Named views (doc section 5). Yaw in degrees; + = turned toward screen right. */
export const VIEWS: Readonly<Record<ViewName, number>> = {
  front: 0,
  'facing right': 45,
  'facing left': -45,
  'profile right': 90,
  'profile left': -90,
  'back right': 135,
  'back left': -135,
  back: 180,
};
export const VIEW_NAMES = Object.keys(VIEWS) as ViewName[];
const ALIASES: Record<string, ViewName> = { 'back view': 'back' };

export function viewYaw(name: string): number {
  const v = (ALIASES[name] ?? name) as ViewName;
  if (!(v in VIEWS)) unknown('view', name, VIEW_NAMES);
  return VIEWS[v];
}

/** Head yaw relative to the body is a joint channel limited to +-90. */
export const HEAD_YAW_LIMIT = 90;

/**
 * Body yaw resolution: explicit yaw > named view > auto-facing (3/4 toward target, else toward
 * lookAt) > front. Target and lookAt are character-local points (origin at the feet).
 */
export function resolveYaw(opts: { view?: ViewName; yaw?: number; target?: Pt; lookAt?: Pt; pointing?: boolean }): number {
  if (opts.yaw !== undefined) return wrap180(opts.yaw);
  if (opts.view !== undefined) return viewYaw(opts.view);
  const toward = opts.target ?? opts.lookAt;
  if (toward && Math.abs(toward[0]) > 1e-6) return toward[0] > 0 ? 45 : -45;
  if (opts.pointing) return 45;
  return 0;
}

/**
 * Head yaw (relative) that turns the face toward a look-at point. If the body already faces that
 * side, the head stays; otherwise it turns to a 3/4 toward the point, within the joint limit.
 */
export function lookYaw(bodyYaw: number, head: Pt, lookAt: Pt): number {
  const dx = lookAt[0] - head[0];
  if (Math.abs(dx) < 1e-6) return clamp(-bodyYaw, -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT);
  const side = Math.sign(dx);
  const s = Math.sin((bodyYaw * Math.PI) / 180);
  const frontish = Math.abs(bodyYaw) <= 100;
  if (frontish && Math.sign(s) === side && Math.abs(s) > 0.3) return 0;
  return clamp(wrap180(45 * side - bodyYaw), -HEAD_YAW_LIMIT, HEAD_YAW_LIMIT);
}
