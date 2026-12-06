// Throwaway, zero-dependency SVG -> PNG rasterizer for the style study's own output ONLY.
// Supports: nested <svg viewBox>, <g transform="translate()" clip-path>, <path d="M L Z"> (fill, fill-rule,
// stroke, stroke-width, opacity), <circle>, <rect>, <clipPath>. Text is drawn "greeked" as blocks.
// Usage: node studies/raster.mjs in.svg out.png [scale]
import fs from 'node:fs';
import zlib from 'node:zlib';

const [, , inFile, outFile, scaleArg] = process.argv;
const SS = 2; // supersampling
const scale = Number(scaleArg || 1);
const src = fs.readFileSync(inFile, 'utf8');

// ---------- tiny XML tokenizer
function parse(xml) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<(\/?)([\w:-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined) { if (m[5].trim()) top.children.push({ tag: '#text', text: m[5] }); continue; }
    if (m[1]) { stack.pop(); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const node = { tag: m[2], attrs, children: [] };
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
const doc = parse(src);
const svgRoot = doc.children.find((n) => n.tag === 'svg');
const [, , VW, VH] = svgRoot.attrs.viewBox.split(/\s+/).map(Number);
const W = Math.round(VW * scale * SS), H = Math.round(VH * scale * SS);
const buf = new Float32Array(W * H * 3).fill(1);

const defs = {};
(function collect(n) {
  if (n.tag === 'clipPath') defs[n.attrs.id] = n;
  for (const c of n.children || []) collect(c);
})(doc);

// ---------- geometry
// matrix [a,b,c,d,e,f] x' = a x + c y + e, y' = b x + d y + f (only scale+translate used)
const mul = (m, n) => [m[0] * n[0], 0, 0, m[3] * n[3], m[0] * n[4] + m[4], m[3] * n[5] + m[5]];
const apply = (m, [x, y]) => [m[0] * x + m[4], m[3] * y + m[5]];

function pathPolys(d) {
  const polys = [];
  let cur = null;
  const toks = d.match(/[MLZ]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
  let cmd = null;
  for (let i = 0; i < toks.length;) {
    const t = toks[i];
    if (/[MLZ]/.test(t)) { cmd = t; i++; if (cmd === 'Z') { if (cur) cur.closed = true; } continue; }
    const p = [Number(toks[i]), Number(toks[i + 1])]; i += 2;
    if (cmd === 'M') { cur = { pts: [p], closed: false }; polys.push(cur); cmd = 'L'; } else cur.pts.push(p);
  }
  return polys;
}
const circlePoly = (cx, cy, r) => {
  const n = Math.max(8, Math.min(48, Math.ceil(r * 2)));
  return { pts: Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]), closed: true };
};
function strokePolys(polys, w) {
  // union of segment quads + round joins; fill with nonzero
  const out = [], h = w / 2;
  for (const { pts, closed } of polys) {
    const n = pts.length, segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      const nx = (-dy / L) * h, ny = (dx / L) * h;
      // orient consistently (counter-clockwise) for nonzero union
      out.push({ pts: [[a[0] + nx, a[1] + ny], [a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny]], closed: true });
    }
    for (const p of pts) out.push(circlePoly(p[0], p[1], h));
  }
  // normalize orientation so overlapping pieces don't cancel
  for (const p of out) if (area(p.pts) < 0) p.pts.reverse();
  return out;
}
const area = (pts) => { let s = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// coverage mask for polygons (device coords), rule nonzero|evenodd; returns {x0,y0,w,h,data} or null
function rasterMask(polys, rule) {
  const edges = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { pts } of polys) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (a[1] !== b[1]) edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1], 1] : [b[0], b[1], a[0], a[1], -1]);
      minX = Math.min(minX, a[0]); maxX = Math.max(maxX, a[0]); minY = Math.min(minY, a[1]); maxY = Math.max(maxY, a[1]);
    }
  }
  const x0 = Math.max(0, Math.floor(minX)), x1 = Math.min(W - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(H - 1, Math.ceil(maxY));
  if (x1 < x0 || y1 < y0) return null;
  const mw = x1 - x0 + 1, mh = y1 - y0 + 1;
  const data = new Uint8Array(mw * mh);
  edges.sort((p, q) => p[1] - q[1]);
  let active = [], ei = 0;
  for (let y = y0; y <= y1; y++) {
    const sy = y + 0.5;
    while (ei < edges.length && edges[ei][1] <= sy) active.push(edges[ei++]);
    active = active.filter((e) => e[3] > sy);
    const xs = [];
    for (const e of active) if (e[1] <= sy) xs.push([e[0] + ((sy - e[1]) * (e[2] - e[0])) / (e[3] - e[1]), e[4]]);
    xs.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let k = 0; k < xs.length - 1; k++) {
      wind += rule === 'evenodd' ? 1 : xs[k][1];
      const inside = rule === 'evenodd' ? wind % 2 === 1 : wind !== 0;
      if (!inside) continue;
      const a = Math.max(x0, Math.round(xs[k][0])), b = Math.min(x1 + 1, Math.round(xs[k + 1][0]));
      for (let x = a; x < b; x++) data[(y - y0) * mw + (x - x0)] = 1;
    }
  }
  return { x0, y0, w: mw, h: mh, data };
}
function intersect(m, c) {
  if (!c) return m;
  if (!m) return null;
  const out = { ...m, data: new Uint8Array(m.data) };
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const gx = x + m.x0 - c.x0, gy = y + m.y0 - c.y0;
    if (gx < 0 || gy < 0 || gx >= c.w || gy >= c.h || !c.data[gy * c.w + gx]) out.data[y * m.w + x] = 0;
  }
  return out;
}
function paint(mask, color, alpha) {
  if (!mask) return;
  const [r, g, b] = color;
  for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) {
    if (!mask.data[y * mask.w + x]) continue;
    const i = ((y + mask.y0) * W + (x + mask.x0)) * 3;
    buf[i] += (r - buf[i]) * alpha; buf[i + 1] += (g - buf[i + 1]) * alpha; buf[i + 2] += (b - buf[i + 2]) * alpha;
  }
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const tx = (m, polys) => polys.map((p) => ({ pts: p.pts.map((q) => apply(m, q)), closed: p.closed }));

function shapePolys(n) {
  const a = n.attrs;
  if (n.tag === 'path') return pathPolys(a.d);
  if (n.tag === 'circle') return [circlePoly(+a.cx, +a.cy, +a.r)];
  if (n.tag === 'rect') { const x = +(a.x || 0), y = +(a.y || 0), w = +a.width, h = +a.height; return [{ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }]; }
  return [];
}
function clipMask(id, m) {
  const cp = defs[id];
  const polys = cp.children.flatMap((c) => tx(m, shapePolys(c)));
  return rasterMask(polys, 'nonzero');
}

// ---------- walk
function walk(n, m, clip, inh) {
  if (n.tag === 'defs' || n.tag === 'clipPath' || n.tag === '#text') return;
  const a = n.attrs || {};
  const st = { ...inh };
  for (const k of ['fill', 'stroke', 'stroke-width', 'fill-rule', 'opacity', 'font-size', 'text-anchor']) if (a[k] !== undefined) st[k] = a[k];
  if (a.transform) {
    const t = a.transform.match(/translate\(([-\d.]+)[ ,]+([-\d.]+)\)/);
    if (t) m = mul(m, [1, 0, 0, 1, +t[1], +t[2]]);
  }
  if (n.tag === 'svg' && n !== svgRoot) {
    const x = +(a.x || 0), y = +(a.y || 0), w = +a.width, h = +a.height;
    const [vx, vy, vw, vh] = a.viewBox.split(/\s+/).map(Number);
    const vp = rasterMask(tx(m, [{ pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }]), 'nonzero');
    clip = intersect(vp, clip) || { x0: 0, y0: 0, w: 1, h: 1, data: new Uint8Array(1) };
    const s = Math.min(w / vw, h / vh);
    const ox = x + (w - vw * s) / 2, oy = y + (h - vh * s) / 2;
    m = mul(m, [s, 0, 0, s, ox - vx * s, oy - vy * s]);
  }
  if (a['clip-path']) {
    const id = a['clip-path'].match(/#([^)]+)/)[1];
    clip = intersect(clipMask(id, m), clip) || { x0: 0, y0: 0, w: 1, h: 1, data: new Uint8Array(1) };
  }
  if (['path', 'circle', 'rect'].includes(n.tag)) {
    const polys = tx(m, shapePolys(n));
    const op = st.opacity !== undefined ? +st.opacity : 1;
    if (st.fill !== 'none' && st.fill) paint(intersect(rasterMask(polys, st['fill-rule'] || 'nonzero'), clip), hex(st.fill), op);
    if (st.stroke && st.stroke !== 'none') paint(intersect(rasterMask(strokePolys(polys, +(st['stroke-width'] || 1) * m[0]), 'nonzero'), clip), hex(st.stroke), op);
    return;
  }
  if (n.tag === 'text') {
    // greeked: one block per character, so balloon fit and placement can be judged
    const fsz = +(st['font-size'] || 12);
    const spans = n.children.some((c) => c.tag === 'tspan') ? n.children.filter((c) => c.tag === 'tspan') : [n];
    for (const sp of spans) {
      const str = sp.children.map((c) => c.text || '').join('').replace(/&[a-z#0-9]+;/g, "'");
      const x = +(sp.attrs.x || a.x || 0), y = +(sp.attrs.y || a.y || 0);
      const cw = fsz * 0.6, total = str.length * cw;
      let sx = st['text-anchor'] === 'middle' ? x - total / 2 : x;
      const blocks = [];
      for (const ch of str) {
        if (ch !== ' ') blocks.push({ pts: [[sx + cw * 0.12, y - fsz * 0.7], [sx + cw * 0.88, y - fsz * 0.7], [sx + cw * 0.88, y], [sx + cw * 0.12, y]], closed: true });
        sx += cw;
      }
      paint(intersect(rasterMask(tx(m, blocks), 'nonzero'), clip), hex(st.fill || '#000000'), 0.55);
    }
    return;
  }
  for (const c of n.children) walk(c, m, clip, st);
}
walk(svgRoot, [scale * SS, 0, 0, scale * SS, 0, 0], null, { fill: '#000000' });

// ---------- downsample + PNG
const w = W / SS | 0, h = H / SS | 0;
const raw = Buffer.alloc((w * 3 + 1) * h);
for (let y = 0; y < h; y++) {
  raw[y * (w * 3 + 1)] = 0;
  for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let s = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) s += buf[((y * SS + dy) * W + (x * SS + dx)) * 3 + c];
    raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.round((s / (SS * SS)) * 255);
  }
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
fs.writeFileSync(outFile, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', outFile, w + 'x' + h);
