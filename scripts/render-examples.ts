// Dev only: render every examples/*.panel to out/examples/<name>.svg and .png, printing
// diagnostics and warnings. Usage: node scripts/render-examples.ts [name ...] [--style x] [--width n]
// [--format strip|vertical|square|mobile|carousel|story|book|all]. A format other than strip adds a suffix
// (`name-vertical.png`); a carousel (or a book) also writes each slide (page): `name-carousel-1.png`, ...
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { FORMATS, renderScript } from '../src/index.ts';
import type { Format } from '../src/index.ts';

const args = process.argv.slice(2);
const opt = (k: string): string | undefined => {
  const i = args.indexOf(k);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const style = opt('--style');
const width = opt('--width');
const formatArg = opt('--format');
const formats: (Format | undefined)[] =
  formatArg === undefined ? [undefined] : formatArg === 'all' ? [...FORMATS] : formatArg.split(',').map((f) => f as Format);
const only = args.filter((a) => a !== '--all');
const outDir = 'out/examples';
mkdirSync(outDir, { recursive: true });
// examples/ plus the coverage-only strips in test/fixtures/ (rendered for review with --all)
const dirs = args.includes('--all') ? ['examples', 'test/fixtures'] : ['examples'];
const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.panel')).map((f) => `${d}/${f}`)).sort((a, b) => a.split('/').pop()!.localeCompare(b.split('/').pop()!));
let failed = 0;
for (const f of files) {
  const name = f.split('/').pop()!.replace(/\.panel$/, '');
  if (only.length && !only.includes(name)) continue;
  const text = readFileSync(f, 'utf8');
  for (const format of formats) {
    try {
      const r = renderScript(text, { style, width: width ? Number(width) : undefined, format });
      const suffix = (style ? `-${style}` : '') + (format && format !== 'strip' ? `-${format}` : '');
      const toPng = (svg: string): Uint8Array =>
        new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: true }, background: 'white' }).render().asPng();
      writeFileSync(`${outDir}/${name}${suffix}.svg`, r.svg);
      writeFileSync(`${outDir}/${name}${suffix}.png`, toPng(r.svg));
      if (r.format === 'carousel' || (r.format === 'book' && r.svgs.length > 1))
        r.svgs.forEach((svg, i) => {
          writeFileSync(`${outDir}/${name}${suffix}-${i + 1}.svg`, svg);
          writeFileSync(`${outDir}/${name}${suffix}-${i + 1}.png`, toPng(svg));
        });
      const extra = r.svgs.length > 1 ? ` + ${r.svgs.length} slides` : '';
      console.log(`${name}: wrote ${outDir}/${name}${suffix}.svg and .png${extra} (${Math.round(r.svg.length / 1024)} KB)`);
      for (const d of r.diagnostics) console.log(`  ${d.severity} ${d.line}:${d.col} ${d.code}: ${d.message}${d.fix ? ` (fix: ${d.fix})` : ''}`);
      for (const w of r.warnings) console.log(`  warning: ${w}`);
    } catch (e) {
      failed++;
      console.error(`${name}: FAILED`, e instanceof Error ? e.stack : e);
    }
  }
}
if (failed) process.exit(1);
