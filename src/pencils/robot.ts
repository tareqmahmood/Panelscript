/**
 * Robots reuse the human rig and every human pose (character.ts solves the joints); this module
 * draws the mechanical parts on that skeleton: a boxy chest and hip block, segmented limbs with
 * ball joints, a box or round head with a screen face (or a visor, or two LED eyes), an antenna,
 * and an optional wheel base instead of legs.
 *
 * Expressions are pixel/LED glyphs read from the same emotion vector as people's faces:
 *   ^^  happy (joyful, amused)        ><  squeezed (scared, embarrassed)
 *   ..  heavy-lidded (tired, unimpressed)          O O  wide (surprised)
 *   -_- half-lidded, glancing aside (smug), with a one-sided smirk
 *   \ / cross (annoyed)               X X  error (horrified)
 *   a loading spinner while `thinking`
 * plus a mouth line that smiles, frowns, wobbles or opens.
 */
import type { Pt } from '../core/geom.ts';
import { ellipsePts, tube } from '../core/geom.ts';
import type { FaceParams } from './emotions.ts';
import type { Make } from './items.ts';
import type { Vec3 } from './types.ts';
import { D2R, clamp, hull, rotX, rotY, rotZ, wrap180 } from './space.ts';

export interface RobotLook {
  head: 'box' | 'round';
  /** Face kit: a screen with LED glyphs, a visor band, or two LED eyes on the shell. */
  eyes: 'screen' | 'visor' | 'led';
  antenna: boolean;
  /** A tracked wheel base instead of legs. */
  wheels: boolean;
}

export const DEFAULT_ROBOT: RobotLook = { head: 'box', eyes: 'screen', antenna: true, wheels: false };

/** Palette roles: the shell takes the character's spot colour; limbs are light metal, joints dark. */
export const ROBOT_ROLES = { limb: 'hair-grey', joint: 'metal', screen: 'dark', led: 'lamp', dim: 'sheen' } as const;

export interface BoxFace {
  pts: Pt[];
  /** 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' */
  name: string;
  facing: number;
  centre: Pt;
}

/**
 * Visible faces of a box: centre plus three half-axis vectors in some 3D frame, `view` maps that
 * frame to view space (x right, y down, z toward the viewer). Back faces are dropped.
 */
export function boxFaces(c: Vec3, ax: Vec3, ay: Vec3, az: Vec3, view: (v: Vec3) => Vec3, min = 0.02): BoxFace[] {
  const P = (kx: number, ky: number, kz: number): Vec3 => [
    c[0] + ax[0] * kx + ay[0] * ky + az[0] * kz,
    c[1] + ax[1] * kx + ay[1] * ky + az[1] * kz,
    c[2] + ax[2] * kx + ay[2] * ky + az[2] * kz,
  ];
  const defs: [string, Vec3, [number, number, number][]][] = [
    ['front', az, [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
    ['back', [-az[0], -az[1], -az[2]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]],
    ['left', ax, [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
    ['right', [-ax[0], -ax[1], -ax[2]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
    ['top', [-ay[0], -ay[1], -ay[2]], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
    ['bottom', ay, [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
  ];
  const o = view(c);
  const out: BoxFace[] = [];
  for (const [name, n, corners] of defs) {
    const nv = view([c[0] + n[0], c[1] + n[1], c[2] + n[2]]);
    const nn: Vec3 = [nv[0] - o[0], nv[1] - o[1], nv[2] - o[2]];
    const facing = nn[2] / (Math.hypot(nn[0], nn[1], nn[2]) || 1);
    if (facing <= min) continue;
    const pts = corners.map(([a, b, d]) => {
      const v = view(P(a, b, d));
      return [v[0], v[1]] as Pt;
    });
    const centre: Pt = [(pts[0]![0] + pts[2]![0]) / 2, (pts[0]![1] + pts[2]![1]) / 2];
    out.push({ pts, name, facing, centre });
  }
  return out;
}

/** Rounded rectangle in (u, v), as a polyline (closed). */
function roundRect(u0: number, v0: number, u1: number, v1: number, r: number, n = 4): Pt[] {
  const out: Pt[] = [];
  const corner = (cu: number, cv: number, a0: number) => {
    for (let i = 0; i <= n; i++) {
      const a = (a0 + (90 * i) / n) * D2R;
      out.push([cu + r * Math.cos(a), cv + r * Math.sin(a)]);
    }
  };
  corner(u1 - r, v0 + r, -90);
  corner(u1 - r, v1 - r, 0);
  corner(u0 + r, v1 - r, 90);
  corner(u0 + r, v0 + r, 180);
  return out;
}

export interface RobotHeadIn {
  cx: number;
  cy: number;
  r: number;
  aspect: number;
  /** Head yaw (body + turn), pitch and roll, degrees. */
  yaw: number;
  pitch: number;
  roll: number;
  look: RobotLook;
  face: FaceParams;
  /** Drawing the `thinking` gesture: the screen shows a loading spinner. */
  thinking: boolean;
  mk: Make;
  shell: string;
  accent: string;
  gaze: Pt;
}

export interface RobotHeadPiece {
  prim: ReturnType<Make>;
  rank: number;
  behind?: boolean;
}

export interface RobotHeadOut {
  pieces: RobotHeadPiece[];
  mouth: Pt;
  mouthVisible: boolean;
  featurePts: Pt[];
  top: number;
}

/**
 * The head turns like a person's, with the usual cartoon cheat near profile: the face stays a
 * little turned toward the reader (90 -> 62), so the screen still reads.
 */
export function robotHead(o: RobotHeadIn): RobotHeadOut {
  const { r, mk, look, face: e } = o;
  const y0 = wrap180(o.yaw);
  const near90 = Math.max(0, 1 - Math.abs(Math.abs(y0) - 90) / 45);
  const yaw = y0 - Math.sign(y0) * 28 * near90 * near90;
  const view = (v: Vec3): Vec3 => {
    const q = rotZ(rotY(rotX(v, o.pitch), yaw), o.roll);
    return [o.cx + q[0], o.cy + q[1], q[2]];
  };
  const toS = (v: Vec3): Pt => {
    const q = view(v);
    return [q[0], q[1]];
  };
  const pieces: RobotHeadPiece[] = [];
  const feat: Pt[] = [];
  const hx = r * 1.0;
  const hy = r * o.aspect * 0.92;
  const hz = r * 0.86;
  // face plane: (u, v) in -1..1 across the front; lift = distance out of the surface
  let facePt: (u: number, v: number, lift?: number) => Vec3;
  let faceFacing: number;
  if (look.head === 'box') {
    const faces = boxFaces([0, 0, 0], [hx, 0, 0], [0, hy, 0], [0, 0, hz], (v) => {
      const q = view(v);
      return [q[0], q[1], q[2]];
    });
    for (const f of faces)
      pieces.push({ prim: mk('shape', f.pts, `head.${f.name}`, { role: o.shell, smooth: false, shade: f.name !== 'front', weight: 1 }), rank: 0 });
    const front = faces.find((f) => f.name === 'front');
    faceFacing = front?.facing ?? -1;
    facePt = (u, v, lift = 0) => [u * hx * 0.98, v * hy * 0.98, hz + lift * r];
    // side bolts ("ears") and a back vent: so profile and back views still read as a robot head
    for (const f of faces) {
      if (f.name === 'left' || f.name === 'right') {
        const sx = f.name === 'left' ? 1 : -1;
        const c = toS([sx * (hx + 0.06 * r), 0.05 * hy, 0]);
        const k = clamp(f.facing, 0.25, 1);
        pieces.push({ prim: mk('shape', ellipsePts(c[0], c[1], 0.26 * r * k, 0.26 * r, 14), `head.bolt.${sx > 0 ? 'L' : 'R'}`, { role: ROBOT_ROLES.joint, weight: 0.8 }), rank: 2 });
      } else if (f.name === 'back') {
        for (let i = 0; i < 3; i++) {
          const v = -0.25 + i * 0.25;
          pieces.push({ prim: mk('line', [toS([-0.45 * hx, v * hy, -hz - 0.02 * r]), toS([0.45 * hx, v * hy, -hz - 0.02 * r])], `head.vent.${i}`, { closed: false, weight: 0.7 }), rank: 2 });
        }
      }
    }
  } else {
    // a round head: an ellipsoid with a curved screen on the front
    const pts: Pt[] = [];
    for (let i = 0; i < 24; i++)
      for (let j = -5; j <= 5; j++) {
        const lon = (i / 24) * 2 * Math.PI;
        const lat = (j / 5.5) * (Math.PI / 2);
        pts.push(toS([hx * Math.cos(lat) * Math.sin(lon), hy * Math.sin(lat), hz * 1.05 * Math.cos(lat) * Math.cos(lon)]));
      }
    pieces.push({ prim: mk('shape', hull(pts), 'head', { role: o.shell, shade: true }), rank: 0 });
    const n = view([0, 0, 1]);
    const c = view([0, 0, 0]);
    faceFacing = (n[2] - c[2]) / (Math.hypot(n[0] - c[0], n[1] - c[1], n[2] - c[2]) || 1);
    facePt = (u, v, lift = 0) => {
      const x = u * 0.7 * hx;
      const y = v * 0.6 * hy;
      const z = hz * 1.05 * Math.sqrt(Math.max(0.05, 1 - (x / hx) ** 2 - (y / hy) ** 2)) + lift * r;
      return [x, y, z];
    };
    // ear discs
    for (const sx of [1, -1]) {
      const sideN = view([sx, 0, 0]);
      const f = (sideN[2] - c[2]) / (Math.hypot(sideN[0] - c[0], sideN[1] - c[1], sideN[2] - c[2]) || 1);
      if (f < 0.05) continue;
      const q = toS([sx * hx * 1.02, 0.05 * hy, 0]);
      pieces.push({ prim: mk('shape', ellipsePts(q[0], q[1], 0.24 * r * clamp(f, 0.25, 1), 0.3 * r, 14), `head.bolt.${sx > 0 ? 'L' : 'R'}`, { role: ROBOT_ROLES.joint, weight: 0.8 }), rank: 2 });
    }
  }

  // antenna: a stalk from the top and a ball (the accent colour)
  let top = Infinity;
  for (const p of pieces) for (const q of p.prim.pts) top = Math.min(top, q[1]);
  if (look.antenna) {
    const base = toS([0, -hy, 0]);
    const tipV: Vec3 = [0.12 * r, -hy - 0.62 * r, 0];
    const tip = toS(tipV);
    pieces.push({ prim: mk('shape', tube([base, toS([0.04 * r, -hy - 0.3 * r, 0]), tip], 0.11 * r), 'antenna', { role: ROBOT_ROLES.joint, weight: 0.7 }), rank: 3 });
    pieces.push({ prim: mk('shape', ellipsePts(tip[0], tip[1], 0.17 * r, 0.17 * r, 12), 'antenna.ball', { role: o.accent, weight: 0.8 }), rank: 4 });
    top = Math.min(top, tip[1] - 0.17 * r);
  }

  const S = (u: number, v: number, lift = 0.03) => toS(facePt(u, v, lift));
  const mouthAt = S(0, 0.42);
  const visible = faceFacing > 0.15;
  if (!visible) return { pieces, mouth: mouthAt, mouthVisible: false, featurePts: feat, top };
  const kx = clamp(faceFacing, 0.35, 1);

  // the screen (or visor band, or nothing for LED eyes)
  const kit = look.eyes;
  if (kit === 'screen') {
    const rr = roundRect(-0.8, -0.66, 0.8, 0.7, 0.16).map(([u, v]) => S(u, v, 0.02));
    pieces.push({ prim: mk('shape', rr, 'face.screen', { role: ROBOT_ROLES.screen, smooth: false, weight: 0.85 }), rank: 10 });
    feat.push(...rr);
  } else if (kit === 'visor') {
    const band = roundRect(-0.9, -0.5, 0.9, 0.12, 0.2).map(([u, v]) => S(u, v, 0.02));
    pieces.push({ prim: mk('shape', band, 'face.visor', { role: ROBOT_ROLES.screen, smooth: false, weight: 0.85 }), rank: 10 });
    const slot = roundRect(-0.46, 0.28, 0.46, 0.62, 0.12).map(([u, v]) => S(u, v, 0.02));
    pieces.push({ prim: mk('shape', slot, 'face.grille', { role: ROBOT_ROLES.screen, smooth: false, weight: 0.8 }), rank: 10 });
    feat.push(...band, ...slot);
  }

  // ---- LED glyphs
  const w = 0.1 * r; // stroke width, px
  const led = (uv: readonly Pt[], id: string, role: string = ROBOT_ROLES.led, width = w) => {
    const pts = uv.map(([u, v]) => S(u, v, 0.05));
    if (pts.length < 2) return;
    const tb = tube(pts, width, 4);
    pieces.push({ prim: mk('fill', tb, id, { role, smooth: false }), rank: 20 });
    feat.push(...pts);
  };
  const pixel = (u: number, v: number, sz: number, id: string, role: string = ROBOT_ROLES.led) => {
    const pts = roundRect(u - sz, v - sz, u + sz, v + sz, sz * 0.3, 2).map(([a, b]) => S(a, b, 0.05));
    pieces.push({ prim: mk('fill', pts, id, { role, smooth: false }), rank: 20 });
    feat.push(...pts);
  };
  // LED-eyes kit: the lights themselves are round lamps on the shell
  const eyeU = kit === 'led' ? 0.42 : 0.38;
  const eyeV = kit === 'visor' ? -0.2 : kit === 'led' ? -0.12 : -0.18;
  const gx = clamp(e.px * 0.12 * Math.sign(Math.sin(yaw * D2R) || 1) + o.gaze[0] * 0.1, -0.15, 0.15);
  const gy = clamp(e.py * 0.08 + o.gaze[1] * 0.06, -0.1, 0.1);
  if (kit === 'led') {
    for (const sd of [-1, 1]) {
      const c = S(sd * eyeU, eyeV, 0.04);
      const rr = 0.2 * r;
      pieces.push({ prim: mk('shape', ellipsePts(c[0], c[1], rr * kx, rr, 14), `face.eye.${sd < 0 ? 'R' : 'L'}.lamp`, { role: ROBOT_ROLES.screen, weight: 0.8 }), rank: 10 });
    }
  }
  const glyph = eyeGlyph(e, o.thinking);
  const eu = (sd: number) => sd * eyeU + gx;
  const ev = eyeV + gy;
  const H = kit === 'visor' ? 0.22 : 0.26; // glyph half height in v
  const W = 0.15;
  for (const sd of [-1, 1]) {
    const tag = sd < 0 ? 'R' : 'L';
    const u = eu(sd);
    const id = `face.eye.${tag}`;
    switch (glyph) {
      case 'spinner':
        break;
      case 'happy':
        led([[u - W, ev + H * 0.4], [u, ev - H * 0.6], [u + W, ev + H * 0.4]], id);
        break;
      case 'squeeze': {
        // > <: the points face the middle
        const p = -sd;
        led([[u - p * W, ev - H * 0.7], [u + p * W, ev], [u - p * W, ev + H * 0.7]], id);
        break;
      }
      case 'x':
        led([[u - W, ev - H * 0.8], [u + W, ev + H * 0.8]], id);
        led([[u + W, ev - H * 0.8], [u - W, ev + H * 0.8]], `${id}.b`);
        break;
      case 'cross': {
        // \ /: inner ends low
        const inner = -sd;
        led([[u - inner * W * 1.1, ev - H * 0.55], [u + inner * W * 1.1, ev + H * 0.25]], id);
        pixel(u + inner * W * 0.2, ev + H * 0.55, 0.06, `${id}.pupil`);
        break;
      }
      case 'wide': {
        const ring: Pt[] = ellipsePts(u, ev, W * 1.15, H * 1.0, 10).map((q) => [q[0], q[1]] as Pt);
        led([...ring, ring[0]!], id, ROBOT_ROLES.led, w * 0.85);
        pixel(u, ev, 0.05, `${id}.pupil`);
        break;
      }
      case 'dots':
        // ".." low and small
        pixel(u, ev + H * 0.35, 0.075, id);
        break;
      case 'flat':
        led([[u - W, ev + H * 0.1], [u + W, ev + H * 0.1]], id);
        break;
      case 'halflid': {
        // -_- : a heavy lid bar with the pupil tucked under it, glancing to the facing side
        const side = Math.sign(Math.sin(yaw * D2R)) || 1;
        led([[u - W * 1.15, ev - H * 0.2], [u + W * 1.15, ev - H * 0.2]], id, ROBOT_ROLES.led, w * 1.2);
        pixel(u + side * W * 0.5, ev + H * 0.62, 0.06, `${id}.pupil`);
        break;
      }
      default: {
        // neutral: tall LED pills, one taller with a skeptical skew
        const k = 1 + (sd === Math.sign(Math.sin(yaw * D2R) || 1) ? 0.25 * e.skew : 0);
        led([[u, ev - H * 0.55 * k], [u, ev + H * 0.55]], id, ROBOT_ROLES.led, w * 1.5);
      }
    }
    // LED brows for worry and sadness (inner ends up)
    if (glyph !== 'spinner' && e.brow > 0.6 && glyph !== 'x' && glyph !== 'squeeze') {
      const inner = -sd;
      led([[u - inner * W, ev - H * 1.05], [u + inner * W, ev - H * 1.05 - 0.12 * e.brow]], `face.brow.${tag}`, ROBOT_ROLES.led, w * 0.8);
    }
  }
  if (glyph === 'spinner') {
    // loading: eight pixels in a ring, three lit (a tail fading out)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * Math.PI - Math.PI / 2;
      const lit = i < 3;
      pixel(gx + 0.3 * Math.cos(a), eyeV + 0.05 + 0.3 * Math.sin(a) * 1.05, lit ? 0.075 - i * 0.008 : 0.05, `face.spinner.${i}`, lit ? ROBOT_ROLES.led : ROBOT_ROLES.dim);
    }
  }
  // blush: two pink dashes under the eyes
  if (e.blush > 0.4 && kit !== 'visor')
    for (const sd of [-1, 1]) led([[eu(sd) - 0.1, ev + H + 0.14], [eu(sd) + 0.1, ev + H + 0.1]], `face.blush.${sd < 0 ? 'R' : 'L'}`, 'blush', w * 0.8);

  // mouth
  const mv = kit === 'visor' ? 0.45 : kit === 'led' ? 0.42 : 0.38;
  const mw = (0.34 + 0.08 * e.mw) * (kit === 'visor' ? 0.8 : 1);
  const smile = clamp(e.mc, -1, 1);
  let mouth = S(0, mv);
  if (glyph === 'x' || (e.mo > 0.5 && e.wob > 0.6)) {
    // a jagged error line
    const n = 6;
    const pts: Pt[] = [];
    for (let i = 0; i <= n; i++) pts.push([-mw + (2 * mw * i) / n, mv + (i % 2 ? -0.07 : 0.07)]);
    led(pts, 'face.mouth');
  } else if (e.mo > 0.45) {
    const h = 0.07 + 0.12 * e.mo;
    const top = mv - h * 0.6 + (smile > 0 ? 0 : 0.02);
    const shape: Pt[] = smile > 0.3
      ? [[-mw, top], [mw, top], [mw * 0.55, top + h * 1.6], [-mw * 0.55, top + h * 1.6], [-mw, top]]
      : [[-mw * 0.5, top], [mw * 0.5, top], [mw * 0.5, top + h * 1.5], [-mw * 0.5, top + h * 1.5], [-mw * 0.5, top]];
    led(shape, 'face.mouth');
    mouth = S(0, top + h * 0.75);
  } else if (e.wob > 0.4) {
    const n = 5;
    const pts: Pt[] = [];
    for (let i = 0; i <= n; i++) pts.push([-mw * 0.8 + (1.6 * mw * i) / n, mv + (i % 2 ? -0.045 : 0.045) - smile * 0.05]);
    led(pts, 'face.mouth');
  } else if (e.skew > 0.6 && smile > 0.2) {
    // a smirk: a flat line with one corner hooked up, on the facing side
    const side = Math.sign(Math.sin(yaw * D2R)) || 1;
    led([[-side * mw * 0.65, mv + 0.03], [side * mw * 0.3, mv + 0.03], [side * mw * 0.75, mv - 0.1 * Math.min(1, smile + 0.3)]], 'face.mouth');
  } else if (e.skew > 0.6) {
    // pulled to one side (curious, skeptical): a short flat line off-centre, tilted up a little
    const side = Math.sign(Math.sin(yaw * D2R)) || 1;
    led([[-side * mw * 0.35, mv + 0.01], [side * mw * 0.65, mv - 0.04 - smile * 0.04]], 'face.mouth');
  } else {
    // a three-segment curve: corners up for a smile, down for a frown; a skew lifts the corner on
    // the facing side only (two opposite corners read as a squiggle)
    const side = Math.sign(Math.sin(yaw * D2R)) || 1;
    const sk = e.skew * 0.1;
    const c = smile * 0.12;
    const lift = (u: number) => (Math.sign(u) === side ? sk : 0);
    led([[-mw, mv - c - lift(-1)], [-mw * 0.4, mv + c * 0.5], [mw * 0.4, mv + c * 0.5], [mw, mv - c - lift(1)]], 'face.mouth');
  }
  return { pieces, mouth, mouthVisible: true, featurePts: feat, top };
}

export type EyeGlyph = 'normal' | 'happy' | 'squeeze' | 'x' | 'cross' | 'wide' | 'dots' | 'flat' | 'halflid' | 'spinner';

/** Which LED glyph an emotion vector shows (thresholds, so blends pick the dominant reading). */
export function eyeGlyph(e: FaceParams, thinking: boolean): EyeGlyph {
  if (thinking) return 'spinner';
  if (e.wide > 0.8 && e.mo > 0.75) return 'x';
  if (e.happy > 0.5) return 'happy';
  if ((e.wob > 0.8 && e.wide > 0.5) || (e.blush > 0.7 && e.sweat > 0.3)) return 'squeeze';
  if (e.wide > 0.5) return 'wide';
  if (e.brow < -0.6) return 'cross';
  if (e.lid < 0.65 && e.skew > 0.7 && e.mc > 0.2) return 'halflid';
  if (e.lid < 0.6) return 'dots';
  if (e.lid < 0.8) return 'flat';
  return 'normal';
}
