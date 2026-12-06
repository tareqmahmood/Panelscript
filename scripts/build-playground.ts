// Build the playground into playground/dist/ (a self-contained static site for GitHub Pages).
//   node scripts/build-playground.ts            build
//   node scripts/build-playground.ts --serve    build, then serve on http://localhost:5173 (PORT=... to change)
// Gallery thumbnails are pre-rendered here as small PNGs (resvg, build time only; the full SVGs
// were ~5.5 MB); the examples' scripts (~13 KB) are inlined into the bundle.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { Resvg } from '@resvg/resvg-js';
import { renderScript } from '../src/index.ts';

const SRC = 'playground';
const OUT = 'playground/dist';
/** Examples left out of the public gallery (jeff-dean-facts names a real person). */
const EXCLUDED = new Set(['jeff-dean-facts']);
const STATIC = ['index.html', 'style.css', 'favicon.svg'];
/** Thumbnail width in px: 2x the ~240 px gallery card, so it stays sharp on high-DPI screens. */
const THUMB_W = 480;

interface Example { name: string; title: string; text: string }

function loadExamples(dir = 'examples'): Example[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.panel'))
    .sort()
    .map((f) => f.replace(/\.panel$/, ''))
    .filter((name) => !EXCLUDED.has(name))
    .map((name) => {
      const text = readFileSync(join(dir, `${name}.panel`), 'utf8');
      const title = /^\s*title:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? name;
      return { name, title, text };
    });
}

async function buildSite(): Promise<void> {
  const t0 = Date.now();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(join(OUT, 'gallery'), { recursive: true });

  const examples = loadExamples();
  for (const ex of examples) {
    const r = renderScript(ex.text);
    if (r.diagnostics.some((d) => d.severity === 'error')) throw new Error(`example ${ex.name} has parse errors`);
    // a book's thumbnail is its first page (the contact sheet of every page is a thin sliver)
    const thumb = r.format === 'book' ? r.svgs[0]! : r.svg;
    const png = new Resvg(thumb, { fitTo: { mode: 'width', value: THUMB_W }, font: { loadSystemFonts: true }, background: 'white' }).render().asPng();
    writeFileSync(join(OUT, 'gallery', `${ex.name}.png`), png);
  }

  await build({
    entryPoints: [join(SRC, 'main.ts')],
    outfile: join(OUT, 'main.js'),
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    define: { __EXAMPLES__: JSON.stringify(examples) },
    legalComments: 'none',
    logLevel: 'warning',
  });
  for (const f of STATIC) copyFileSync(join(SRC, f), join(OUT, f));

  const kb = (p: string): string => `${Math.round(statSync(p).size / 1024)} KB`;
  const gallery = readdirSync(join(OUT, 'gallery')).reduce((n, f) => n + statSync(join(OUT, 'gallery', f)).size, 0);
  console.log(`playground: ${OUT}/ in ${Date.now() - t0} ms; main.js ${kb(join(OUT, 'main.js'))}, ` +
    `${examples.length} gallery thumbnails ${Math.round(gallery / 1024)} KB`);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

function serve(port: number): void {
  const root = resolve(OUT);
  createServer((req, res) => {
    let path = '/';
    try {
      path = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0] ?? '/');
    } catch {
      res.writeHead(400).end('bad request');
      return;
    }
    let file = resolve(join(root, path));
    if (file !== root && !file.startsWith(root + sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(readFileSync(file));
  }).listen(port, '127.0.0.1', () => console.log(`playground: http://localhost:${port}/`));
}

await buildSite();
if (process.argv.includes('--serve')) serve(Number(process.env.PORT) || 5173);
