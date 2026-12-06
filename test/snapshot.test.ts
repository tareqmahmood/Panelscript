// Snapshot tests: every examples/*.panel renders to an SVG whose SHA-256 must match
// test/snapshots/<name>.sha256. A hash says only "the picture changed", so after any visual change:
// run `npm run render`, look at the PNGs in out/examples/, then `npm run test:update`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderScript } from '../src/index.ts';

const DIR = 'test/snapshots';
const update = process.env.UPDATE_SNAPSHOTS === '1';
const examples = readdirSync('examples').filter((f) => f.endsWith('.panel')).sort();
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

if (update) mkdirSync(DIR, { recursive: true });

for (const f of examples) {
  const name = f.replace(/\.panel$/, '');
  test(`snapshot: ${name}`, () => {
    const svg = renderScript(readFileSync(`examples/${f}`, 'utf8')).svg;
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

test('snapshots: no stale snapshot files for deleted examples', () => {
  if (update || !existsSync(DIR)) return;
  const names = new Set(examples.map((f) => f.replace(/\.panel$/, '')));
  const stale = readdirSync(DIR).filter((f) => f.endsWith('.sha256') && !names.has(f.replace(/\.sha256$/, '')));
  assert.deepEqual(stale, [], `remove stale snapshots: ${stale.join(', ')}`);
});
