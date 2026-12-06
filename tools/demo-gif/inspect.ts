// Check a GIF with our own reader: header, frame count, delays, loop; optionally dump frames as PNG.
//   node inspect.ts file.gif [outdir idx,idx,...]
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeGif } from './gif.ts';
import { encodePng } from './png.ts';
const bytes = readFileSync(process.argv[2]!);
const g = decodeGif(bytes);
const total = g.frames.reduce((t, f) => t + f.delayMs, 0);
console.log(`${process.argv[2]}: ${(bytes.length / 1048576).toFixed(2)} MB, ${g.width}x${g.height}, palette ${g.paletteSize}, loop ${g.loop}, ${g.frames.length} frames, ${(total / 1000).toFixed(2)} s`);
let t = 0;
g.frames.forEach((f, i) => { if (f.delayMs >= 300) console.log(`  #${i} at ${(t / 1000).toFixed(2)} s holds ${f.delayMs} ms, rect ${f.rect.join(',')}`); t += f.delayMs; });
const [dir, list] = process.argv.slice(3);
if (dir) for (const i of (list ?? '').split(',').filter(Boolean).map(Number)) {
  const idx = i < 0 ? g.frames.length + i : i;
  writeFileSync(`${dir}/gif-${idx}.png`, encodePng({ width: g.width, height: g.height, data: g.frames[idx]!.rgba }));
}
