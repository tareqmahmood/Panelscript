// Dev only: rasterise SVG files to PNG for the render -> look -> fix loop.
// Usage: node scripts/render.ts file.svg [more.svg ...]   (writes file.png next to each)
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('usage: node scripts/render.ts <file.svg>...');
  process.exit(1);
}
for (const f of files) {
  const svg = readFileSync(f, 'utf8');
  const png = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: true }, background: 'white' }).render().asPng();
  const out = f.replace(/\.svg$/, '.png');
  writeFileSync(out, png);
  console.log('wrote', out);
}
