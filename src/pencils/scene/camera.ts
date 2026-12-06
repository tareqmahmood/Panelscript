/**
 * Camera: frames the staged scene in a panel. Characters keep their world positions (ground at
 * world y = 0, y down, units = character px); the camera only picks a scale and an offset.
 *
 * Framing rules (panel fractions of height h):
 * - wide:   whole figures, ground near the bottom, heads at or below 30% (balloon headroom)
 * - medium: heads at 30%, cut around the knees; frame widens if the group doesn't fit
 * - close-up: head and shoulders of the subject, head about 40% of the height, lead room
 * - extreme close-up: the face fills the panel; the top of the head stays inside
 * - low / high angle: a modest scale and vertical shift, and the horizon moves down / up
 * Hard rule for every shot: no subject's head is cut by the top edge.
 */
import type { Pt } from '../../core/geom.ts';

export type ShotSize = 'wide' | 'medium' | 'close-up' | 'extreme close-up';
export type ShotAngle = 'low angle' | 'high angle';

export interface Camera {
  /** world -> panel: p * s + (tx, ty) */
  s: number;
  tx: number;
  ty: number;
  /** Panel y of the horizon (outdoors) or of the base of the back wall (indoors). */
  horizonY: number;
  w: number;
  h: number;
}

export interface Subject {
  id: string;
  /** World box of everything drawn for the character. */
  box: { x0: number; y0: number; x1: number; y1: number };
  /** World y of the top of the head (hair included). */
  headTop: number;
  head: { cx: number; cy: number; r: number };
  /** -1 facing screen left, 1 facing right, 0 front or back. */
  facing: number;
  /** World x range of set dressing the shot should include with the subject (a desk sitter's monitor); wide and medium shots. */
  reach?: { x0: number; x1: number };
  /** World y a close-up should show down to: the hands of a chest-level gesture (arms crossed, holding, thinking). */
  showTo?: number;
}

export const toPanel = (cam: Camera, p: Pt): Pt => [p[0] * cam.s + cam.tx, p[1] * cam.s + cam.ty];
export const toWorld = (cam: Camera, p: Pt): Pt => [(p[0] - cam.tx) / cam.s, (p[1] - cam.ty) / cam.s];

/** Headroom kept free for balloons in wide and medium shots. */
export const HEADROOM = 0.3;
/** Minimum gap between the top edge and any subject's head, as a fraction of panel height. */
export const MIN_TOP = 0.04;

export interface FrameOpts {
  indoor?: boolean;
  /** False when the panel has no balloons or captions: close-ups may then fill more of it. */
  lettered?: boolean;
  /**
   * Room the lettering needs above the heads, as a fraction of the panel height (wide and medium
   * shots). Below HEADROOM it changes nothing; above it the heads come down (up to MAX_HEADROOM),
   * so a narrow panel with two stacked balloons keeps them off the figures.
   */
  headroom?: number;
  /** Cap on `headroom` (default MAX_HEADROOM). A tall format (mobile) lets heads come further down. */
  maxHeadroom?: number;
  /** Wide shots: the ground line as a fraction of the panel height (default 0.86). */
  ground?: number;
  /**
   * 0..1, default 0. How far a wide shot favours the figures over showing the whole place. The
   * strip uses 0; the social formats use 1, because their panels are smaller or taller relative
   * to the lettering: the set is cropped (more so in a portrait panel) so figures stay legible.
   */
  fill?: number;
}

/** The most headroom lettering may claim: heads never drop below the middle of the panel. */
export const MAX_HEADROOM = 0.46;

export function frame(shot: { size: ShotSize; angle?: ShotAngle }, panel: { w: number; h: number }, subjects: readonly Subject[], opts: FrameOpts = {}): Camera {
  const { w, h } = panel;
  const room = Math.min(opts.maxHeadroom ?? MAX_HEADROOM, Math.max(HEADROOM, opts.headroom ?? HEADROOM));
  let cam: Camera;
  if (subjects.length === 0) {
    const s = (h * 0.55) / 160;
    cam = { s, tx: w / 2, ty: h * 0.86, horizonY: 0, w, h };
  } else if (shot.size === 'wide') cam = wide(w, h, subjects, opts.indoor ?? false, room, opts.fill ?? 0, opts.ground);
  else if (shot.size === 'medium') cam = medium(w, h, subjects, room);
  else cam = closeUp(w, h, subjects, shot.size === 'extreme close-up', opts.lettered ?? true);

  if (shot.angle === 'low angle') cam = scaleAbout(cam, w / 2, h, 1.1);
  else if (shot.angle === 'high angle') cam = scaleAbout(cam, w / 2, h * 0.35, 0.88);

  const close = shot.size === 'close-up' || shot.size === 'extreme close-up';
  cam = keepHeads(cam, subjects, close ? MIN_TOP : shot.angle === 'low angle' ? room - 0.06 : room - 0.02, close);

  // Horizon: outdoors it sits a little above the ground line, never off the bottom of the panel,
  // so a close-up still shows the same hills behind the shoulders. Indoors it is the back wall base.
  const groundY = cam.ty;
  let horizonY: number;
  if (opts.indoor) horizonY = groundY - 34 * cam.s;
  else horizonY = Math.min(groundY - 40 * cam.s, h * (close ? 0.78 : 0.8));
  if (shot.angle === 'low angle') horizonY += h * 0.1;
  else if (shot.angle === 'high angle') horizonY -= h * 0.12;
  return { ...cam, horizonY };
}

function union(subjects: readonly Subject[]) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, top = Infinity;
  for (const s of subjects) {
    x0 = Math.min(x0, s.box.x0, s.reach?.x0 ?? Infinity);
    x1 = Math.max(x1, s.box.x1, s.reach?.x1 ?? -Infinity);
    y0 = Math.min(y0, s.box.y0);
    top = Math.min(top, s.headTop);
  }
  return { x0, x1, y0, top };
}

function wide(w: number, h: number, subjects: readonly Subject[], indoor: boolean, room = HEADROOM, fill = 0, ground = 0.86): Camera {
  const u = union(subjects);
  const height = Math.max(-u.top, 60);
  const groundP = h * ground;
  let s = (groundP - h * room) / height;
  // A wide shot shows the place: at least ~380 world px across outdoors (a room reads at ~280),
  // and the whole group with margin. With `fill`, the place may shrink to the group, and further
  // in a portrait panel (a 4:5 panel shows about 0.8 of the width a square one would).
  const portrait = Math.max(0.55, Math.min(1, w / h));
  const k = 1 - fill * (1 - 0.7 * portrait);
  const minWorld = indoor ? Math.max(280 * k, u.x1 - u.x0 + 110 * (1 - 0.45 * fill)) : Math.max(380 * k, u.x1 - u.x0 + 140 * (1 - 0.45 * fill));
  s = Math.min(s, w / minWorld);
  const cx = (u.x0 + u.x1) / 2;
  return { s, tx: w / 2 - cx * s, ty: groundP, horizonY: 0, w, h };
}

function medium(w: number, h: number, subjects: readonly Subject[], room = HEADROOM): Camera {
  const u = union(subjects);
  const height = Math.max(-u.top, 60);
  // heads at the headroom line, the panel bottom cuts about a fifth of the figure height above the ground
  let s = (h * (1 - room)) / (height * 0.8);
  // heads (with shoulder room) must fit; hands and feet may be cropped at the sides
  const r = Math.max(...subjects.map((q) => q.head.r));
  const hx0 = Math.min(...subjects.map((q) => q.head.cx));
  const hx1 = Math.max(...subjects.map((q) => q.head.cx));
  // set dressing that belongs to the beat (a desk sitter's monitor) stays in the frame
  const ex0 = Math.min(hx0 - 2 * r, ...subjects.map((q) => q.reach?.x0 ?? Infinity));
  const ex1 = Math.max(hx1 + 2 * r, ...subjects.map((q) => q.reach?.x1 ?? -Infinity));
  const reach = subjects.some((q) => q.reach) ? ex1 - ex0 : 0;
  const span = Math.max(hx1 - hx0 + 3.6 * r, reach, (u.x1 - u.x0) * 0.85) + 20;
  s = Math.min(s, (w * 0.9) / span);
  const cx = (Math.max(u.x0, ex0) + Math.min(u.x1, ex1)) / 2;
  // (a width-limited group in a tall panel keeps its heads at the headroom line: dropping it to a
  // knee cut was tried and left the Letterer a big empty wall to throw balloons across)
  const headP = h * room;
  return { s, tx: w / 2 - cx * s, ty: headP - u.top * s, horizonY: 0, w, h };
}

function closeUp(w: number, h: number, subjects: readonly Subject[], extreme: boolean, lettered: boolean): Camera {
  const r = Math.max(...subjects.map((s) => s.head.r));
  const hx0 = Math.min(...subjects.map((s) => s.head.cx));
  const hx1 = Math.max(...subjects.map((s) => s.head.cx));
  const cy = subjects.reduce((a, s) => a + s.head.cy, 0) / subjects.length;
  // close-up: head and shoulders, cropped at the upper chest (chin about 0.8 of the height)
  let s = ((extreme ? 0.36 : lettered ? 0.21 : 0.25) * h) / r;
  // shoulders (close-up) or the face (extreme) must fit across
  s = Math.min(s, (w * 0.96) / (hx1 - hx0 + r * (extreme ? 2.3 : subjects.length > 1 ? 2.7 : 3.1)));
  // lead room: a lone subject sits a little off-centre, away from where they look
  const facing = subjects.length === 1 ? subjects[0]!.facing : 0;
  const cx = (hx0 + hx1) / 2;
  const px = w * (0.5 - 0.07 * facing);
  // the chin sits at a fixed height, so a narrow panel (smaller head) still crops at the chest
  // When the panel is narrow (smaller head) the head sits lower, so the cut stays about one head
  // radius below the chin and seated hands stay out of frame.
  let py = extreme ? h * 0.52 : Math.min(h * 0.7, Math.max(h * (lettered ? 0.8 : 0.81) - r * s, h - 2.05 * r * s));
  // a chest-level gesture is the point of the shot: pull back to head and chest so the hands show
  // at the bottom edge, keeping room above the head for a balloon
  const show = extreme ? -Infinity : Math.max(...subjects.map((q) => q.showTo ?? -Infinity));
  if (Number.isFinite(show) && (show - cy) * s + py > h * 0.95) {
    const top = h * (lettered ? 0.26 : 0.1);
    const d = Math.max(0, show - cy) + 1.3 * r;
    s = Math.min(s, (h * 0.95 - top) / d);
    py = top + 1.3 * r * s;
  }
  return { s, tx: px - cx * s, ty: py - cy * s, horizonY: 0, w, h };
}

function scaleAbout(cam: Camera, px: number, py: number, k: number): Camera {
  return { ...cam, s: cam.s * k, tx: px + (cam.tx - px) * k, ty: py + (cam.ty - py) * k };
}

/** Never cut a head: scale down about the bottom centre (wide, medium) or slide down (close-ups). */
function keepHeads(cam: Camera, subjects: readonly Subject[], limitFrac: number, slide: boolean): Camera {
  if (!subjects.length) return cam;
  const limit = cam.h * limitFrac;
  const topP = Math.min(...subjects.map((s) => s.headTop * cam.s + cam.ty));
  if (topP >= limit) return cam;
  if (slide) {
    const next = { ...cam, ty: cam.ty + (limit - topP) };
    // sliding must not push the chin out of the bottom; shrink instead if it would
    const chin = Math.max(...subjects.map((s) => (s.head.cy + s.head.r) * next.s + next.ty));
    if (chin <= cam.h * 0.97) return next;
    const f = (cam.h * 0.95 - limit) / (chin - (topP + (limit - topP)));
    return keepHeads(scaleAbout(next, cam.w / 2, limit, Math.max(0.5, Math.min(1, f))), subjects, limitFrac, true);
  }
  const f = (cam.h - limit) / (cam.h - topP);
  return scaleAbout(cam, cam.w / 2, cam.h, f);
}

/** True if every subject's head top is inside the panel (the camera never cuts a head). */
export function headsInside(cam: Camera, subjects: readonly Subject[]): boolean {
  return subjects.every((s) => s.headTop * cam.s + cam.ty >= 0 && s.head.cy * cam.s + cam.ty <= cam.h);
}
