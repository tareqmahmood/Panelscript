// Dev only: a minimal PNG decoder and encoder (8-bit RGB / RGBA, non-interlaced), enough for
// Chromium screenshots and for writing frames out to look at. Zero dependencies: node:zlib only.
import { deflateSync, inflateSync } from 'node:zlib';

export interface Rgba { width: number; height: number; data: Uint8Array }

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

const u32 = (b: Uint8Array, i: number): number => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;

/** Decode an 8-bit, non-interlaced RGB or RGBA PNG to RGBA. */
export function decodePng(png: Uint8Array): Rgba {
  for (let i = 0; i < 8; i++) if (png[i] !== SIG[i]) throw new Error('png: bad signature');
  let width = 0, height = 0, colorType = 0;
  const idat: Uint8Array[] = [];
  for (let p = 8; p < png.length; ) {
    const len = u32(png, p);
    const type = String.fromCharCode(png[p + 4]!, png[p + 5]!, png[p + 6]!, png[p + 7]!);
    const body = png.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = u32(body, 0);
      height = u32(body, 4);
      colorType = body[9]!;
      if (body[8] !== 8) throw new Error(`png: bit depth ${body[8]} not supported`);
      if (colorType !== 2 && colorType !== 6) throw new Error(`png: colour type ${colorType} not supported`);
      if (body[12] !== 0) throw new Error('png: interlaced images not supported');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const raw = inflateSync(concat(idat));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const pix = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pix[row + x - bpp]! : 0;
      const b = y > 0 ? pix[up + x]! : 0;
      const c = x >= bpp && y > 0 ? pix[up + x - bpp]! : 0;
      let v = raw[src + x]!;
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (f !== 0) throw new Error(`png: bad filter ${f}`);
      pix[row + x] = v & 255;
    }
  }
  if (bpp === 4) return { width, height, data: pix };
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < pix.length; i += 3, j += 4) {
    data[j] = pix[i]!;
    data[j + 1] = pix[i + 1]!;
    data[j + 2] = pix[i + 2]!;
    data[j + 3] = 255;
  }
  return { width, height, data };
}

/** Encode RGBA as an 8-bit RGBA PNG (filter 0; fine for looking at frames). */
export function encodePng(img: Rgba): Uint8Array {
  const { width, height, data } = img;
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const ihdr = new Uint8Array(13);
  put32(ihdr, 0, width);
  put32(ihdr, 4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return concat([new Uint8Array(SIG), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))]);
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  put32(out, 0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  put32(out, 8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

function put32(b: Uint8Array, i: number, v: number): void {
  b[i] = (v >>> 24) & 255;
  b[i + 1] = (v >>> 16) & 255;
  b[i + 2] = (v >>> 8) & 255;
  b[i + 3] = v & 255;
}

let CRC: Uint32Array | undefined;
function crc32(b: Uint8Array): number {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
