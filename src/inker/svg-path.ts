import type { Pt } from '../core/geom.ts';
import { SvgImportError } from './svg-xml.ts';

export interface SubPath {
  pts: Pt[];
  closed: boolean;
}

/** 2D affine matrix [a b c d e f] as in SVG: x' = a x + c y + e, y' = b x + d y + f. */
export type Mat = readonly [number, number, number, number, number, number];
export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
export const apply = (m: Mat, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
export const scaleOf = (m: Mat): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

export function parseNumbers(s: string, what: string, line: number): number[] {
  const out: number[] = [];
  let rest = s.trim();
  while (rest.length) {
    const m = NUM.exec(rest);
    if (!m) throw new SvgImportError(`bad number in ${what}: '${rest.slice(0, 20)}'`, line);
    out.push(parseFloat(m[0]));
    rest = rest.slice(m[0].length).replace(/^[\s,]+/, '');
  }
  return out;
}

export function parseTransform(s: string, line: number): Mat {
  let m: Mat = IDENTITY;
  const re = /\s*,?\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gy;
  let pos = 0;
  const src = s.trim();
  for (;;) {
    re.lastIndex = pos;
    const t = re.exec(src);
    if (!t) break;
    pos = re.lastIndex;
    const v = parseNumbers(t[2]!, `transform ${t[1]}()`, line);
    const deg = (a: number): number => (a * Math.PI) / 180;
    let n: Mat;
    switch (t[1]) {
      case 'matrix':
        if (v.length !== 6) throw new SvgImportError(`matrix() needs 6 numbers, got ${v.length}`, line);
        n = v as unknown as Mat;
        break;
      case 'translate':
        n = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0];
        break;
      case 'scale':
        n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0];
        break;
      case 'rotate': {
        const a = deg(v[0] ?? 0);
        const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
        const r: Mat = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
        n = mul(mul([1, 0, 0, 1, cx, cy], r), [1, 0, 0, 1, -cx, -cy]);
        break;
      }
      case 'skewX':
        n = [1, 0, Math.tan(deg(v[0] ?? 0)), 1, 0, 0];
        break;
      default:
        n = [1, Math.tan(deg(v[0] ?? 0)), 0, 1, 0, 0];
    }
    m = mul(m, n);
  }
  if (src.slice(pos).trim()) throw new SvgImportError(`unsupported transform '${src.slice(pos, pos + 30)}'; use translate, scale, rotate, skewX, skewY or matrix`, line);
  return m;
}

const segs = (est: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.ceil(est / 4)));
const dist = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

function cubic(out: Pt[], a: Pt, b: Pt, c: Pt, d: Pt): void {
  const n = segs(dist(a, b) + dist(b, c) + dist(c, d), 4, 32);
  for (let j = 1; j <= n; j++) {
    const t = j / n;
    const u = 1 - t;
    out.push([
      u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
      u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
    ]);
  }
}

function quad(out: Pt[], a: Pt, b: Pt, c: Pt): void {
  const n = segs(dist(a, b) + dist(b, c), 4, 32);
  for (let j = 1; j <= n; j++) {
    const t = j / n;
    const u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]]);
  }
}

/** Elliptical arc, endpoint parameterisation (SVG 1.1 appendix F.6.5). */
function arc(out: Pt[], p0: Pt, rxIn: number, ryIn: number, phiDeg: number, large: boolean, sweep: boolean, p1: Pt): void {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (p0[0] === p1[0] && p0[1] === p1[1])) {
    out.push(p1);
    return;
  }
  const phi = (phiDeg * Math.PI) / 180;
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2;
  const dy = (p0[1] - p1[1]) / 2;
  const x1 = cp * dx + sp * dy;
  const y1 = -sp * dx + cp * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let co = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) co = -co;
  const cx1 = (co * rx * y1) / ry;
  const cy1 = (-co * ry * x1) / rx;
  const cx = cp * cx1 - sp * cy1 + (p0[0] + p1[0]) / 2;
  const cy = sp * cx1 + cp * cy1 + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = segs(Math.abs(dt) * Math.max(rx, ry), 4, 48);
  for (let j = 1; j <= n; j++) {
    const t = t1 + (dt * j) / n;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push(j === n ? p1 : [cp * ex - sp * ey + cx, sp * ex + cp * ey + cy]);
  }
}

/** Parse path data (M L H V C S Q T A Z, absolute and relative) into sampled subpaths. */
export function parsePath(d: string, line: number): SubPath[] {
  const subs: SubPath[] = [];
  let cur: Pt[] = [];
  let pos: Pt = [0, 0];
  let start: Pt = [0, 0];
  let cmd = '';
  let lastCtrl: Pt | null = null; // reflected control point for S / T
  let lastKind = '';
  let i = 0;
  const skip = (): void => {
    while (i < d.length && /[\s,]/.test(d[i]!)) i++;
  };
  const num = (): number => {
    skip();
    const m = NUM.exec(d.slice(i, i + 64));
    if (!m) throw new SvgImportError(`path data: expected a number after '${cmd}' at '${d.slice(i, i + 16)}'`, line);
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const flag = (): boolean => {
    skip();
    const c = d[i];
    if (c !== '0' && c !== '1') throw new SvgImportError(`path data: arc flag must be 0 or 1 at '${d.slice(i, i + 16)}'`, line);
    i++;
    return c === '1';
  };
  const pt = (rel: boolean): Pt => {
    const x = num();
    const y = num();
    return rel ? [pos[0] + x, pos[1] + y] : [x, y];
  };
  const flush = (closed: boolean): void => {
    if (cur.length > 1) {
      if (closed && cur.length > 2) {
        const a = cur[0]!;
        const b = cur[cur.length - 1]!;
        if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) cur.pop();
      }
      subs.push({ pts: cur, closed });
    }
    cur = [];
  };

  for (;;) {
    skip();
    if (i >= d.length) break;
    const ch = d[i]!;
    if (/[A-Za-z]/.test(ch)) {
      if (!/[MmLlHhVvCcSsQqTtAaZz]/.test(ch)) throw new SvgImportError(`path data: unknown command '${ch}'`, line);
      cmd = ch;
      i++;
    } else if (cmd === 'Z' || cmd === 'z') {
      throw new SvgImportError(`path data: unexpected number after Z at '${d.slice(i, i + 16)}'`, line);
    } else if (!cmd) {
      throw new SvgImportError(`path data must start with M, got '${d.slice(i, i + 16)}'`, line);
    }
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C !== 'M' && C !== 'Z' && !cur.length) cur = [pos];
    let ctrl: Pt | null = null;
    switch (C) {
      case 'M':
        flush(false);
        pos = pt(rel);
        start = pos;
        cur = [pos];
        cmd = rel ? 'l' : 'L';
        break;
      case 'L':
        pos = pt(rel);
        cur.push(pos);
        break;
      case 'H':
        pos = [(rel ? pos[0] : 0) + num(), pos[1]];
        cur.push(pos);
        break;
      case 'V':
        pos = [pos[0], (rel ? pos[1] : 0) + num()];
        cur.push(pos);
        break;
      case 'C':
      case 'S': {
        const b: Pt = C === 'C' ? pt(rel) : lastKind === 'C' && lastCtrl ? [2 * pos[0] - lastCtrl[0], 2 * pos[1] - lastCtrl[1]] : pos;
        const c = pt(rel);
        const e = pt(rel);
        cubic(cur, pos, b, c, e);
        ctrl = c;
        pos = e;
        break;
      }
      case 'Q':
      case 'T': {
        const b: Pt = C === 'Q' ? pt(rel) : lastKind === 'Q' && lastCtrl ? [2 * pos[0] - lastCtrl[0], 2 * pos[1] - lastCtrl[1]] : pos;
        const e = pt(rel);
        quad(cur, pos, b, e);
        ctrl = b;
        pos = e;
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = flag();
        const sweep = flag();
        const e = pt(rel);
        arc(cur, pos, rx, ry, rot, large, sweep, e);
        pos = e;
        break;
      }
      case 'Z':
        flush(true);
        pos = start;
        break;
    }
    lastCtrl = ctrl;
    lastKind = C === 'S' ? 'C' : C === 'T' ? 'Q' : C;
  }
  flush(false);
  return subs;
}
