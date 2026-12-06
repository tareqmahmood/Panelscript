// Dev only: a small zero-dependency GIF89a encoder (and a decoder to check it), for the README demo.
//   - one global palette, built by median cut over every frame's colours, refined by a few k-means
//     passes; no dithering, so lettering and UI text stay crisp
//   - LZW with variable code size and dictionary resets
//   - frame differencing: each frame after the first encodes only the rectangle that changed, with
//     unchanged pixels transparent; identical frames just lengthen the previous frame's delay
//   - frame delays and an infinite loop (NETSCAPE2.0)

/** Counts every colour seen; feed it all the frames, then build a palette. */
export class ColorHistogram {
  readonly counts = new Map<number, number>();

  add(rgba: Uint8Array): void {
    const counts = this.counts;
    let last = -1, run = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      const c = (rgba[i]! << 16) | (rgba[i + 1]! << 8) | rgba[i + 2]!;
      if (c === last) {
        run++;
        continue;
      }
      if (run) counts.set(last, (counts.get(last) ?? 0) + run);
      last = c;
      run = 1;
    }
    if (run) counts.set(last, (counts.get(last) ?? 0) + run);
  }

  /** A palette of at most `max` colours as packed 0xRRGGBB numbers. */
  palette(max = 255): number[] {
    const n = this.counts.size;
    const rgb = new Float64Array(n * 3);
    const w = new Float64Array(n);
    let k = 0;
    for (const [c, cnt] of this.counts) {
      rgb[k * 3] = c >> 16;
      rgb[k * 3 + 1] = (c >> 8) & 255;
      rgb[k * 3 + 2] = c & 255;
      w[k++] = cnt;
    }
    if (n <= max) return [...this.counts.keys()];
    const centres = medianCut(rgb, w, max);
    kmeans(rgb, w, centres, 4);
    const out = new Set<number>();
    for (let i = 0; i < centres.length; i += 3) {
      out.add((Math.round(centres[i]!) << 16) | (Math.round(centres[i + 1]!) << 8) | Math.round(centres[i + 2]!));
    }
    return [...out];
  }
}

interface Box { items: number[]; sse: number }

function boxStats(items: number[], rgb: Float64Array, w: Float64Array): { sse: number; axis: number } {
  let sw = 0;
  const s = [0, 0, 0], s2 = [0, 0, 0];
  for (const i of items) {
    const wi = w[i]!;
    sw += wi;
    for (let a = 0; a < 3; a++) {
      const v = rgb[i * 3 + a]!;
      s[a]! += wi * v;
      s2[a]! += wi * v * v;
    }
  }
  let sse = 0, axis = 0, best = -1;
  for (let a = 0; a < 3; a++) {
    const v = s2[a]! - (s[a]! * s[a]!) / sw;
    sse += v;
    if (v > best) {
      best = v;
      axis = a;
    }
  }
  return { sse, axis };
}

/** Split the box with the largest weighted squared error at its weighted median, until `max` boxes. */
function medianCut(rgb: Float64Array, w: Float64Array, max: number): number[] {
  const all = Array.from({ length: w.length }, (_v, i) => i);
  const boxes: Box[] = [{ items: all, sse: boxStats(all, rgb, w).sse }];
  while (boxes.length < max) {
    let bi = -1;
    for (let i = 0; i < boxes.length; i++) if (boxes[i]!.items.length > 1 && (bi < 0 || boxes[i]!.sse > boxes[bi]!.sse)) bi = i;
    if (bi < 0) break;
    const box = boxes[bi]!;
    const { axis } = boxStats(box.items, rgb, w);
    box.items.sort((p, q) => rgb[p * 3 + axis]! - rgb[q * 3 + axis]!);
    const total = box.items.reduce((t, i) => t + w[i]!, 0);
    let acc = 0, cut = 1;
    for (let j = 0; j < box.items.length - 1; j++) {
      acc += w[box.items[j]!]!;
      if (acc >= total / 2) {
        cut = j + 1;
        break;
      }
      cut = j + 1;
    }
    const a = box.items.slice(0, cut), b = box.items.slice(cut);
    boxes.splice(bi, 1, { items: a, sse: boxStats(a, rgb, w).sse }, { items: b, sse: boxStats(b, rgb, w).sse });
  }
  const centres: number[] = [];
  for (const box of boxes) {
    let sw = 0, r = 0, g = 0, b = 0;
    for (const i of box.items) {
      sw += w[i]!;
      r += w[i]! * rgb[i * 3]!;
      g += w[i]! * rgb[i * 3 + 1]!;
      b += w[i]! * rgb[i * 3 + 2]!;
    }
    centres.push(r / sw, g / sw, b / sw);
  }
  return centres;
}

function kmeans(rgb: Float64Array, w: Float64Array, centres: number[], iterations: number): void {
  const k = centres.length / 3;
  for (let it = 0; it < iterations; it++) {
    const acc = new Float64Array(k * 4);
    for (let i = 0; i < w.length; i++) {
      const j = nearest(centres, rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!);
      acc[j * 4]! += w[i]! * rgb[i * 3]!;
      acc[j * 4 + 1]! += w[i]! * rgb[i * 3 + 1]!;
      acc[j * 4 + 2]! += w[i]! * rgb[i * 3 + 2]!;
      acc[j * 4 + 3]! += w[i]!;
    }
    for (let j = 0; j < k; j++) {
      const sw = acc[j * 4 + 3]!;
      if (sw > 0) for (let a = 0; a < 3; a++) centres[j * 3 + a] = acc[j * 4 + a]! / sw;
    }
  }
}

function nearest(pal: ArrayLike<number>, r: number, g: number, b: number): number {
  let best = 0, bd = Infinity;
  for (let j = 0; j < pal.length; j += 3) {
    // weighted RGB distance: the eye is most sensitive to green, least to blue
    const dr = r - pal[j]!, dg = g - pal[j + 1]!, db = b - pal[j + 2]!;
    const d = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
    if (d < bd) {
      bd = d;
      best = j / 3;
      if (d === 0) break;
    }
  }
  return best;
}

interface Pending { x: number; y: number; w: number; h: number; px: Uint8Array; transparent: boolean; delayMs: number }

/** Streams frames into a looping GIF89a with a global palette. */
export class GifWriter {
  private readonly parts: Uint8Array[] = [];
  private readonly pal: number[];
  private readonly flat: number[];
  private readonly cache = new Map<number, number>();
  private readonly transparentIndex: number;
  private readonly bits: number;
  private prev: Uint8Array | null = null;
  private pending: Pending | null = null;
  /** Rounding carried between frames so the total duration stays exact. */
  private carryMs = 0;
  readonly width: number;
  readonly height: number;
  frames = 0;
  durationMs = 0;

  /** `palette`: at most 255 colours as 0xRRGGBB (one index is kept for transparency). */
  constructor(width: number, height: number, palette: number[]) {
    this.width = width;
    this.height = height;
    if (palette.length > 255) throw new Error('gif: at most 255 colours');
    this.pal = palette;
    this.flat = palette.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255]);
    this.transparentIndex = palette.length;
    this.bits = Math.max(2, Math.ceil(Math.log2(palette.length + 1)));
    const head = new ByteWriter();
    head.str('GIF89a');
    head.u16(width);
    head.u16(height);
    head.byte(0x80 | ((this.bits - 1) << 4) | (this.bits - 1)); // global table, colour resolution, size
    head.byte(0); // background colour index
    head.byte(0); // aspect ratio
    for (let i = 0; i < 1 << this.bits; i++) {
      const c = this.pal[i] ?? 0;
      head.byte(c >> 16);
      head.byte((c >> 8) & 255);
      head.byte(c & 255);
    }
    // NETSCAPE2.0: loop forever
    head.bytes([0x21, 0xff, 11]);
    head.str('NETSCAPE2.0');
    head.bytes([3, 1, 0, 0, 0]);
    this.parts.push(head.done());
  }

  private index(rgba: Uint8Array): Uint8Array {
    const n = this.width * this.height;
    if (rgba.length !== n * 4) throw new Error('gif: frame size does not match');
    const out = new Uint8Array(n);
    let lastC = -1, lastI = 0;
    for (let p = 0; p < n; p++) {
      const c = (rgba[p * 4]! << 16) | (rgba[p * 4 + 1]! << 8) | rgba[p * 4 + 2]!;
      if (c !== lastC) {
        let i = this.cache.get(c);
        if (i === undefined) {
          i = nearest(this.flat, c >> 16, (c >> 8) & 255, c & 255);
          this.cache.set(c, i);
        }
        lastC = c;
        lastI = i;
      }
      out[p] = lastI;
    }
    return out;
  }

  addFrame(rgba: Uint8Array, delayMs: number): void {
    const cur = this.index(rgba);
    const W = this.width, H = this.height;
    const prev = this.prev;
    this.prev = cur;
    if (!prev) {
      this.pending = { x: 0, y: 0, w: W, h: H, px: cur, transparent: false, delayMs };
      return;
    }
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        if (cur[row + x] !== prev[row + x]) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          y1 = y;
        }
      }
    }
    if (x1 < 0) {
      // nothing changed: hold the previous frame longer
      this.pending!.delayMs += delayMs;
      return;
    }
    this.flush();
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const px = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y0 + y) * W + x0 + x;
        px[y * w + x] = cur[p] === prev[p] ? this.transparentIndex : cur[p]!;
      }
    }
    this.pending = { x: x0, y: y0, w, h, px, transparent: true, delayMs };
  }

  private flush(): void {
    const f = this.pending;
    if (!f) return;
    this.pending = null;
    const exact = f.delayMs + this.carryMs;
    const cs = Math.max(2, Math.round(exact / 10));
    this.carryMs = exact - cs * 10;
    this.durationMs += cs * 10;
    this.frames++;
    const b = new ByteWriter();
    // graphic control extension: disposal 1 (leave in place), optional transparency, delay
    b.bytes([0x21, 0xf9, 4, (1 << 2) | (f.transparent ? 1 : 0)]);
    b.u16(cs);
    b.byte(f.transparent ? this.transparentIndex : 0);
    b.byte(0);
    // image descriptor, no local table
    b.byte(0x2c);
    b.u16(f.x);
    b.u16(f.y);
    b.u16(f.w);
    b.u16(f.h);
    b.byte(0);
    b.byte(this.bits);
    const data = lzwEncode(f.px, this.bits);
    for (let i = 0; i < data.length; i += 255) {
      const n = Math.min(255, data.length - i);
      b.byte(n);
      b.bytes(data.subarray(i, i + n));
    }
    b.byte(0);
    this.parts.push(b.done());
  }

  finish(): Uint8Array {
    this.flush();
    this.parts.push(new Uint8Array([0x3b]));
    const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

class ByteWriter {
  private buf = new Uint8Array(1024);
  private n = 0;
  private grow(k: number): void {
    if (this.n + k <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k));
    b.set(this.buf.subarray(0, this.n));
    this.buf = b;
  }
  byte(v: number): void {
    this.grow(1);
    this.buf[this.n++] = v & 255;
  }
  u16(v: number): void {
    this.byte(v & 255);
    this.byte(v >> 8);
  }
  bytes(a: ArrayLike<number>): void {
    this.grow(a.length);
    for (let i = 0; i < a.length; i++) this.buf[this.n++] = a[i]!;
  }
  str(s: string): void {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  done(): Uint8Array {
    return this.buf.slice(0, this.n);
  }
}

/** GIF LZW: variable-width codes (up to 12 bits), packed LSB first, reset when the table fills. */
export function lzwEncode(px: Uint8Array, minCodeSize: number): Uint8Array {
  const out = new ByteWriter();
  let acc = 0, nbits = 0;
  const emit = (code: number, size: number): void => {
    acc |= code << nbits;
    nbits += size;
    while (nbits >= 8) {
      out.byte(acc & 255);
      acc >>>= 8;
      nbits -= 8;
    }
  };
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let size = minCodeSize + 1;
  let next = eoi + 1;
  // dictionary: (prefix code << 8 | pixel) -> code
  const dict = new Map<number, number>();
  emit(clear, size);
  if (!px.length) {
    emit(eoi, size);
    if (nbits) out.byte(acc & 255);
    return out.done();
  }
  let prefix = px[0]!;
  for (let i = 1; i < px.length; i++) {
    const k = px[i]!;
    const key = (prefix << 8) | k;
    const code = dict.get(key);
    if (code !== undefined) {
      prefix = code;
      continue;
    }
    emit(prefix, size);
    if (next === 4096) {
      emit(clear, size);
      dict.clear();
      size = minCodeSize + 1;
      next = eoi + 1;
    } else {
      if (next >= 1 << size) size++;
      dict.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix, size);
  // the decoder would add one more entry here; follow it so EOI is sent at the size it expects
  if (next < 4096 && next >= 1 << size) size++;
  emit(eoi, size);
  if (nbits) out.byte(acc & 255);
  return out.done();
}

export function lzwDecode(data: Uint8Array, minCodeSize: number, pixels: number): Uint8Array {
  const out = new Uint8Array(pixels);
  const clear = 1 << minCodeSize, eoi = clear + 1;
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Int32Array(4096);
  for (let i = 0; i < clear; i++) {
    suffix[i] = i;
    first[i] = i;
    len[i] = 1;
  }
  let size = minCodeSize + 1, next = eoi + 1, old = -1, o = 0;
  let acc = 0, nbits = 0, p = 0;
  for (;;) {
    while (nbits < size && p < data.length) {
      acc |= data[p++]! << nbits;
      nbits += 8;
    }
    if (nbits < size) break;
    const code = acc & ((1 << size) - 1);
    acc >>>= size;
    nbits -= size;
    if (code === clear) {
      size = minCodeSize + 1;
      next = eoi + 1;
      old = -1;
      continue;
    }
    if (code === eoi) break;
    let c = code;
    if (old >= 0) {
      if (code > next || (code === next && next >= 4096)) throw new Error('gif: bad LZW code');
      const firstByte = code < next ? first[code]! : first[old]!;
      if (next < 4096) {
        prefix[next] = old;
        suffix[next] = firstByte;
        first[next] = first[old]!;
        len[next] = len[old]! + 1;
        next++;
        if (next === 1 << size && size < 12) size++;
      }
    } else if (code >= clear) throw new Error('gif: bad first LZW code');
    // write the string for c, back to front
    const l = len[c]!;
    if (o + l > pixels) throw new Error('gif: too much LZW data');
    for (let j = l - 1; j >= 0; j--) {
      out[o + j] = suffix[c]!;
      c = prefix[c]!;
    }
    o += l;
    old = code;
  }
  if (o !== pixels) throw new Error(`gif: LZW gave ${o} pixels, expected ${pixels}`);
  return out;
}

export interface DecodedGif {
  width: number;
  height: number;
  loop: number | null;
  paletteSize: number;
  frames: { rgba: Uint8Array; delayMs: number; rect: [number, number, number, number] }[];
}

/** Decode a GIF made by GifWriter (global palette; disposal 0/1/2), compositing every frame. */
export function decodeGif(gif: Uint8Array): DecodedGif {
  const sig = String.fromCharCode(...gif.subarray(0, 6));
  if (sig !== 'GIF89a' && sig !== 'GIF87a') throw new Error('gif: bad signature');
  const u16 = (i: number): number => gif[i]! | (gif[i + 1]! << 8);
  const width = u16(6), height = u16(8), flags = gif[10]!;
  let p = 13;
  let gct: Uint8Array = new Uint8Array(0);
  if (flags & 0x80) {
    const n = 1 << ((flags & 7) + 1);
    gct = gif.subarray(p, p + n * 3);
    p += n * 3;
  }
  const canvas = new Uint8Array(width * height * 4);
  const frames: DecodedGif['frames'] = [];
  let loop: number | null = null;
  let delay = 0, transparent = -1, disposal = 0;
  const subBlocks = (): Uint8Array => {
    const parts: number[] = [];
    for (;;) {
      const n = gif[p++]!;
      if (n === 0) break;
      for (let i = 0; i < n; i++) parts.push(gif[p + i]!);
      p += n;
    }
    return new Uint8Array(parts);
  };
  while (p < gif.length) {
    const t = gif[p++]!;
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = gif[p++]!;
      if (label === 0xf9) {
        const b = subBlocks();
        disposal = (b[0]! >> 2) & 7;
        delay = (b[1]! | (b[2]! << 8)) * 10;
        transparent = b[0]! & 1 ? b[3]! : -1;
      } else if (label === 0xff) {
        const app = String.fromCharCode(...gif.subarray(p + 1, p + 12));
        const b = subBlocks();
        if (app === 'NETSCAPE2.0') loop = b[12]! | (b[13]! << 8);
      } else subBlocks();
    } else if (t === 0x2c) {
      const x = u16(p), y = u16(p + 2), w = u16(p + 4), h = u16(p + 6), f = gif[p + 8]!;
      p += 9;
      let table = gct;
      if (f & 0x80) {
        const n = 1 << ((f & 7) + 1);
        table = gif.subarray(p, p + n * 3);
        p += n * 3;
      }
      if (f & 0x40) throw new Error('gif: interlaced frames not supported');
      const min = gif[p++]!;
      const px = lzwDecode(subBlocks(), min, w * h);
      const before = disposal === 2 ? null : undefined;
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const ci = px[j * w + i]!;
          if (ci === transparent) continue;
          const q = ((y + j) * width + x + i) * 4;
          canvas[q] = table[ci * 3]!;
          canvas[q + 1] = table[ci * 3 + 1]!;
          canvas[q + 2] = table[ci * 3 + 2]!;
          canvas[q + 3] = 255;
        }
      }
      frames.push({ rgba: canvas.slice(), delayMs: delay, rect: [x, y, w, h] });
      if (before === null) {
        for (let j = 0; j < h; j++) canvas.fill(0, ((y + j) * width + x) * 4, ((y + j) * width + x + w) * 4);
      }
      delay = 0;
      transparent = -1;
      disposal = 0;
    } else throw new Error(`gif: unexpected block 0x${t.toString(16)} at ${p - 1}`);
  }
  return { width, height, loop, paletteSize: gct.length / 3, frames };
}
