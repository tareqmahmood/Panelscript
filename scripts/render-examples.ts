// Dev only: render every examples/*.panel to out/examples/<name>.svg and .png, printing
// diagnostics and warnings. Usage: node scripts/render-examples.ts [name ...] [--style x] [--width n]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { renderScript } from '../src/index.ts';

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
  try {
    const r = renderScript(text, { style, width: width ? Number(width) : undefined });
    const suffix = style ? `-${style}` : '';
    writeFileSync(`${outDir}/${name}${suffix}.svg`, r.svg);
    const png = new Resvg(r.svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: true }, background: 'white' }).render().asPng();
    writeFileSync(`${outDir}/${name}${suffix}.png`, png);
    console.log(`${name}: wrote ${outDir}/${name}${suffix}.svg and .png (${Math.round(r.svg.length / 1024)} KB)`);
    for (const d of r.diagnostics) console.log(`  ${d.severity} ${d.line}:${d.col} ${d.code}: ${d.message}${d.fix ? ` (fix: ${d.fix})` : ''}`);
    for (const w of r.warnings) console.log(`  warning: ${w}`);
  } catch (e) {
    failed++;
    console.error(`${name}: FAILED`, e instanceof Error ? e.stack : e);
  }
}
if (failed) process.exit(1);
