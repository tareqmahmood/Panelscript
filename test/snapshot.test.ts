// Snapshot tests: every strip in examples/ and test/fixtures/ renders to an SVG whose SHA-256 must match
// test/snapshots/<name>.sha256. A hash says only "the picture changed", so after any visual change:
// run `npm run render`, look at the PNGs in out/examples/, then `npm run test:update`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderScript } from '../src/index.ts';
import type { Format } from '../src/index.ts';
import { allStrips, readStrip } from './strips.ts';

const DIR = 'test/snapshots';
const update = process.env.UPDATE_SNAPSHOTS === '1';
const examples = allStrips();
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

if (update) mkdirSync(DIR, { recursive: true });

for (const f of examples) {
  const name = f.replace(/\.panel$/, '');
  test(`snapshot: ${name}`, () => {
    const svg = renderScript(readStrip(f)).svg;
    const hash = sha(svg);
    const file = `${DIR}/${name}.sha256`;
    if (update) {
      writeFileSync(file, `${hash}\n`);
      return;
    }
    assert.ok(existsSync(file), `${file} is missing. Run \`npm run render\`, look at out/examples/${name}.png, then \`npm run test:update\`.`);
    const want = readFileSync(file, 'utf8').trim();
    assert.equal(
      hash,
      want,
      `${name}: the rendered SVG changed. Run \`npm run render\` and look at out/examples/${name}.png ` +
        `(balloons off faces, tails at speakers, natural poses, nothing clipped). If it looks right, ` +
        `run \`npm run test:update\` to accept it.`,
    );
  });
}

// Social formats: a few strips, hashed per format (`name.vertical.sha256`). A carousel hashes all
// its slides in order. Look at `npm run render -- <name> --format <f>` before updating.
const FORMAT_SNAPSHOTS: [string, Format][] = [
  ['absolutely-right', 'vertical'],
  ['whos-working', 'vertical'],
  ['naming-things', 'carousel'],
  ['absolutely-right', 'mobile'],
];
for (const [name, format] of FORMAT_SNAPSHOTS) {
  test(`snapshot: ${name} (${format})`, () => {
    const hash = sha(renderScript(readStrip(name), { format }).svgs.join('\n<!-- slide -->\n'));
    const file = `${DIR}/${name}.${format}.sha256`;
    if (update) {
      writeFileSync(file, `${hash}\n`);
      return;
    }
    assert.ok(existsSync(file), `${file} is missing. Run \`npm run render -- ${name} --format ${format}\`, look at the PNGs, then \`npm run test:update\`.`);
    assert.equal(hash, readFileSync(file, 'utf8').trim(),
      `${name} (${format}): the rendered SVG changed. Run \`npm run render -- ${name} --format ${format}\`, look at out/examples/${name}-${format}*.png; if it looks right, run \`npm run test:update\`.`);
  });
}

test('snapshots: no stale snapshot files for deleted examples', () => {
  if (update || !existsSync(DIR)) return;
  const names = new Set([...examples.map((f) => f.replace(/\.panel$/, '')), ...FORMAT_SNAPSHOTS.map(([n, f]) => `${n}.${f}`)]);
  const stale = readdirSync(DIR).filter((f) => f.endsWith('.sha256') && !names.has(f.replace(/\.sha256$/, '')));
  assert.deepEqual(stale, [], `remove stale snapshots: ${stale.join(', ')}`);
});
