import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mulberry32, seedOf } from '../src/core/prng.ts';
import { format, parse, stripLocations } from '../src/script/index.ts';

const EXAMPLES = ['sunday-scaries', 'deadline', 'the-first-bike', 'firmware-update', 'rubber-duck', 'scaling-laws'].map((n) =>
  readFileSync(join(process.cwd(), 'examples', `${n}.panel`), 'utf8'),
);
const NOISE = ['(', ')', '"', '\u201c', '\u201d', ':', ',', '\t', '  ', '#', ' # ', '<svg>', '</svg>', 'at ', '0.5', '-', '\r\n', '\n', 'panel', 'x'];

type Rand = () => number;
const pick = <T>(r: Rand, a: readonly T[]): T => a[Math.floor(r() * a.length)]!;

function mutate(r: Rand, src: string): string {
  const lines = src.split('\n');
  switch (Math.floor(r() * 5)) {
    case 0: // shuffle lines
      for (let i = lines.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [lines[i], lines[j]] = [lines[j]!, lines[i]!];
      }
      return lines.join('\n');
    case 1: // truncate anywhere
      return src.slice(0, Math.floor(r() * src.length));
    case 2: // drop some lines
      return lines.filter(() => r() > 0.3).join('\n');
    case 3: { // splice noise in
      let s = src;
      for (let k = 0; k < 1 + Math.floor(r() * 6); k++) {
        const at = Math.floor(r() * (s.length + 1));
        s = s.slice(0, at) + pick(r, NOISE) + s.slice(at);
      }
      return s;
    }
    default: { // mix two examples, then truncate a line
      const other = pick(r, EXAMPLES).split('\n');
      const mixed = lines.flatMap((l, i) => (r() < 0.5 ? [l] : [l, other[i % other.length]!]));
      const i = Math.floor(r() * mixed.length);
      mixed[i] = mixed[i]!.slice(0, Math.floor(r() * mixed[i]!.length));
      return mixed.join('\n');
    }
  }
}

test('never throws: 2000 seeded mutations of the examples', () => {
  const r = mulberry32(seedOf('script-fuzz'));
  let roundTrips = 0;
  for (let n = 0; n < 2000; n++) {
    const src = mutate(r, pick(r, EXAMPLES));
    const res = parse(src);
    const lines = src.replace(/^\ufeff/, '').split(/\r\n|\r|\n/);
    for (const d of res.diagnostics) {
      assert.notEqual(d.code, 'E-INTERNAL', `${d.message}\n--- input ---\n${src}`);
      assert.ok(d.line >= 1 && d.line <= lines.length, `${d.code} line ${d.line}`);
      assert.ok(d.col >= 1 && d.col <= lines[d.line - 1]!.length + 1, `${d.code} at ${d.line}:${d.col}\n${src}`);
      assert.ok(d.endCol > d.col && d.message && d.fix, d.code);
    }
    const text = format(res.ast);
    const again = parse(text);
    assert.ok(!again.diagnostics.some((d) => d.code === 'E-INTERNAL'));
    // clean scripts must survive formatting unchanged
    if (!res.diagnostics.some((d) => d.severity === 'error')) {
      assert.deepEqual(stripLocations(again.ast), stripLocations(res.ast), `round trip\n--- input ---\n${src}\n--- formatted ---\n${text}`);
      roundTrips++;
    }
  }
  assert.ok(roundTrips > 100, `only ${roundTrips} clean mutations`);
});

test('never throws: hostile inputs', () => {
  const inputs = ['', '\n\n\n', '\ufeff', ':', '(', '"', 'panel', 'panel:', 'panel wide:', '  ', '\t\t', 'prop', 'prop x:', 'prop x: <svg',
    'prop x:\n\n', 'prop x: <svg><svg></svg>', 'style', 'style:', 'style x extends', 'pose', 'emotion', 'character', 'character :',
    'use:', 'use: ,,', 'title:', 'panel wide:\n  ()', 'panel wide:\n  x (,)', 'panel wide:\n  x (at y)', 'panel wide:\n  x ( at )',
    'panel wide:\n  x (looking)', 'panel wide:\n  x (turn)', 'panel wide:\n  x (head turn)', 'panel wide:\n  caption:', 'panel wide:\n  :',
    'panel wide:\n  x says', 'panel wide:\n  x (a 1e5)', 'panel wide:\n  x (tired 00000.1)', '\u201c\u201d', '#', 'a'.repeat(10000),
    '(((((((', 'panel wide (style:', 'panel wide (style x', 'panel close-up: x (', 'emotion e: , ,', 'pose p for: base'];
  for (const s of inputs) {
    const res = parse(s);
    assert.ok(!res.diagnostics.some((d) => d.code === 'E-INTERNAL'), JSON.stringify(s));
    parse(format(res.ast));
  }
});
