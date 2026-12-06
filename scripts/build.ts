// Build the published package:
//   dist/panelscript.js  the library (ESM, no dependencies, runs in browsers and Node)
//   bin/panelscript.js   the CLI (Node >= 20); it imports ../dist/panelscript.js, not a second copy
// Type declarations (dist/*.d.ts) come from `tsc -p tsconfig.build.json` (npm run build runs both).
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/panelscript.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'info',
});

await build({
  entryPoints: ['src/cli.ts'],
  outfile: 'bin/panelscript.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  define: { __VERSION__: JSON.stringify(pkg.version) },
  logLevel: 'info',
  plugins: [
    {
      name: 'library-external',
      setup(b) {
        // the CLI's `import ... from './index.ts'` becomes the built library next door
        b.onResolve({ filter: /^\.\/index\.ts$/ }, (args) =>
          args.importer.endsWith('cli.ts') ? { path: '../dist/panelscript.js', external: true } : undefined);
      },
    },
  ],
});
