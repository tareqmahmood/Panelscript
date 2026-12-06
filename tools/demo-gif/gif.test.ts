import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ColorHistogram, GifWriter, decodeGif, lzwDecode, lzwEncode } from './gif.ts';
import { decodePng, encodePng } from './png.ts';

/** A tiny deterministic RGBA image: a few flat colours with a moving square. */
function frame(w: number, h: number, sq: number): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inSq = x >= sq && x < sq + 4 && y >= 2 && y < 6;
      const c = inSq ? [200, 40, 30] : (x + y) % 7 === 0 ? [27, 26, 25] : [255, 253, 248];
      px.set([...c, 255], i);
    }
  }
  return px;
}

test('gif: LZW round-trips, including dictionary resets and every code size', () => {
  let seed = 7;
  const rnd = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const [n, min, colours] of [[1, 2, 2], [10, 2, 3], [5000, 8, 256], [70000, 4, 16], [200000, 8, 3]] as const) {
    const px = new Uint8Array(n);
    for (let i = 0; i < n; i++) px[i] = rnd() < 0.7 && i ? px[i - 1]! : Math.floor(rnd() * colours);
    assert.deepEqual(lzwDecode(lzwEncode(px, min), min, n), px, `n=${n} min=${min}`);
  }
});

test('gif: frames, delays, loop and differencing survive a decode', () => {
  const w = 16, h = 10;
  const frames = [frame(w, h, 0), frame(w, h, 0), frame(w, h, 5), frame(w, h, 9)];
  const hist = new ColorHistogram();
  for (const f of frames) hist.add(f);
  const pal = hist.palette();
  assert.equal(pal.length, 3);
  const gw = new GifWriter(w, h, pal);
  for (const f of frames) gw.addFrame(f, 100);
  const gif = gw.finish();
  assert.equal(String.fromCharCode(...gif.subarray(0, 6)), 'GIF89a');
  assert.equal(gif[gif.length - 1], 0x3b);
  const d = decodeGif(gif);
  assert.equal(d.width, w);
  assert.equal(d.height, h);
  assert.equal(d.loop, 0);
  // the repeated frame is merged into the first one's delay
  assert.deepEqual(d.frames.map((f) => f.delayMs), [200, 100, 100]);
  assert.equal(gw.durationMs, 400);
  // later frames encode only the changed rectangle
  assert.deepEqual(d.frames[1]!.rect, [0, 2, 9, 4]);
  assert.deepEqual(d.frames[0]!.rgba, frames[0]);
  assert.deepEqual(d.frames[2]!.rgba, frames[3]);
});

test('gif: palette quantises many colours down to the limit', () => {
  const w = 64, h = 64;
  const px = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([i & 255, (i >> 4) & 255, (i * 7) & 255, 255], i * 4);
  const hist = new ColorHistogram();
  hist.add(px);
  const pal = hist.palette(255);
  assert.ok(pal.length <= 255 && pal.length > 200, `palette has ${pal.length} colours`);
  const gw = new GifWriter(w, h, pal);
  gw.addFrame(px, 50);
  const d = decodeGif(gw.finish());
  assert.equal(d.paletteSize, 256);
  assert.equal(d.frames.length, 1);
});

test('png: encode then decode is lossless', () => {
  const img = { width: 16, height: 10, data: frame(16, 10, 3) };
  const back = decodePng(encodePng(img));
  assert.equal(back.width, 16);
  assert.deepEqual(back.data, img.data);
});
