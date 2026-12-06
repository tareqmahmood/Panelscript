import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ellipsePts, rectPts, tube } from '../src/core/geom.ts';
import type { Prim } from '../src/core/prim.ts';
import { prim } from '../src/core/prim.ts';
import {
  builtinStyles, colorOf, createInkContext, DEFAULT_STYLE, ink, nearestRole, resolveStyle, StyleError, svgToPrims,
} from '../src/inker/index.ts';
import type { StyleDef } from '../src/inker/index.ts';

function samplePrims(): Prim[] {
  return [
    prim('fill', rectPts(0, 0, 400, 120), { role: 'sky1', smooth: false, shade: true, shadeDir: 'top' }),
    prim('shape', tube([[20, 20], [40, 90], [30, 160]], 14), { role: 'teal', shade: true, seed: 3 }),
    prim('shape', ellipsePts(200, 100, 50, 45, 32), { role: 'skin', seed: 4 }),
    prim('ink', ellipsePts(190, 100, 4, 6, 12), { seed: 5 }),
    prim('line', [[170, 130], [200, 140], [230, 130]], { closed: false, seed: 6 }),
    prim('shape', ellipsePts(300, 200, 90, 50, 30), { role: '#e74c3c', shade: true, shadeDir: 'br', seed: 7 }),
    prim('fill', ellipsePts(220, 120, 8, 4, 12), { role: 'blush', shade: true, opacity: 0.6, seed: 8 }),
  ];
}

test('DEFAULT_STYLE is hybrid and every built-in resolves', () => {
  assert.equal(DEFAULT_STYLE, 'hybrid');
  for (const name of ['hybrid', 'loose', 'retro', 'bold', 'clean']) {
    assert.ok(builtinStyles[name], name);
    const st = resolveStyle(name);
    assert.equal(st.id, name);
  }
  const h = resolveStyle('hybrid');
  assert.equal(h.shading.method, 'halftone');
  assert.equal(h.line.tool, 'brush'); // inherited from loose
  assert.equal(h.color.palette.ink, '#1b1a19');
  assert.equal(h.color.palette.sky1, '#f6b26b');
  assert.equal(resolveStyle('bold').face.eyes, 'oval');
  assert.equal(resolveStyle('bold').figure.limbScale, 1.3);
  assert.deepEqual(resolveStyle('retro').print.misregistration, [1.3, 0.9]);
});

test('ink output is deterministic and uses 1-decimal coordinates', () => {
  for (const name of Object.keys(builtinStyles)) {
    const st = resolveStyle(name);
    const run = (): string => {
      const ctx = createInkContext('t');
      return ink(samplePrims(), st, ctx) + ctx.defs.join('');
    };
    const a = run();
    assert.equal(a, run(), name);
    assert.ok(a.length > 500);
    for (const m of a.matchAll(/ d="([^"]*)"/g)) assert.ok(!/\.\d\d/.test(m[1]!), `${name}: more than 1 decimal`);
  }
});

test('different seeds give different wobble; same seed the same', () => {
  const st = resolveStyle('loose');
  const draw = (seed: number): string => ink([prim('shape', ellipsePts(50, 50, 30, 30, 24), { role: 'teal', seed })], st, createInkContext('a'));
  assert.equal(draw(1), draw(1));
  assert.notEqual(draw(1), draw(2));
});

test('extends deep-merges onto the base and later fields win', () => {
  const registry: Record<string, StyleDef> = {
    'ink-night': { extends: 'hybrid', line: { weight: 2.1, wobble: 1.1 }, color: { palette: { teal: '#115577' } }, shading: { spacing: 4 } },
    memory: { extends: 'ink-night', color: { mode: 'mono', palette: { paper: '#f3ead8', ink: '#4a3b2a' } } },
  };
  const st = resolveStyle('memory', registry);
  assert.equal(st.id, 'memory');
  assert.equal(st.line.weight, 2.1);
  assert.equal(st.line.tool, 'brush');
  assert.equal(st.shading.spacing, 4);
  assert.equal(st.shading.method, 'halftone');
  assert.equal(st.color.palette.teal, '#115577');
  assert.equal(st.color.palette.sky1, '#f6b26b'); // from hybrid
  assert.equal(st.color.palette.paper, '#f3ead8');
  // Built-ins are not mutated by merging.
  assert.equal(resolveStyle('hybrid').color.palette.paper, '#fffdf8');
  // Inline def without extends sits on base.
  const inline = resolveStyle({ id: 'thin', line: { weight: 1 } });
  assert.equal(inline.line.tool, 'pen');
  assert.equal(inline.line.weight, 1);
});

function errorOf(fn: () => unknown): StyleError {
  try {
    fn();
  } catch (e) {
    if (e instanceof StyleError) return e;
    throw e;
  }
  throw new Error('expected a StyleError');
}

test('validation errors name the field, the bad value, the range and a fix', () => {
  const e = errorOf(() => resolveStyle({ id: 'heavy', extends: 'hybrid', line: { weight: 9 } }));
  assert.match(e.message, /style 'heavy'/);
  assert.match(e.message, /line\.weight = 9 is out of range: allowed 0\.8 to 4\.5/);
  assert.match(e.message, /Fix: use 4\.5/);
  assert.equal(e.issues[0]!.field, 'line.weight');
  assert.equal(e.issues[0]!.value, 9);

  const w = errorOf(() => resolveStyle({ extends: 'clean', line: { weight: 1, wobble: 2 } }));
  assert.match(w.message, /line\.wobble = 2 is out of range: allowed 0 to 0\.8/);

  const many = errorOf(() => resolveStyle({ line: { tool: 'crayon' as never }, shading: { spacing: 1, levels: 3.5 }, face: { eyes: 'ovl' as never } }));
  assert.equal(many.issues.length, 4);
  assert.match(many.message, /line\.tool = 'crayon' is not allowed: use one of 'pen', 'brush'/);
  assert.match(many.message, /shading\.spacing = 1 is out of range: allowed 2\.5 to 12/);
  assert.match(many.message, /shading\.levels = 3\.5 .*whole number/);
  assert.match(many.message, /did you mean 'oval'/);
});

test('typos, colours, contrast and extends problems give suggestions', () => {
  assert.match(errorOf(() => resolveStyle({ line: { wobbel: 1 } as never })).message, /unknown field 'line\.wobbel'.*did you mean 'line\.wobble'/);
  assert.match(errorOf(() => resolveStyle({ colour: {} } as never)).message, /did you mean 'color'/);
  assert.match(errorOf(() => resolveStyle({ color: { palette: { teal: 'teal' as never } } })).message, /color\.palette\.teal = 'teal' is not a colour: use #rrggbb/);
  assert.match(errorOf(() => resolveStyle({ color: { palette: { tael: '#000000' } as never } })).message, /unknown field 'color\.palette\.tael'\. Fix: did you mean 'color\.palette\.teal'/);
  assert.match(errorOf(() => resolveStyle({ color: { palette: { ink: '#cccccc', paper: '#ffffff' } } })).message, /contrast 1\.\d\d:1; at least 4\.5:1/);
  assert.match(errorOf(() => resolveStyle({ extends: 'hybird' })).message, /extends 'hybird': no such style\. Fix: did you mean 'hybrid'/);
  assert.match(errorOf(() => resolveStyle('retor')).message, /unknown style 'retor'\. Fix: did you mean 'retro'/);
  const cyc = { a: { extends: 'b' }, b: { extends: 'a' } };
  assert.match(errorOf(() => resolveStyle('a', cyc)).message, /extends cycle: a -> b -> a/);
  const deep = { s1: { extends: 's2' }, s2: { extends: 's3' }, s3: { extends: 's4' }, s4: { extends: 's5' }, s5: { extends: 'hybrid' } };
  assert.match(errorOf(() => resolveStyle('s1', deep)).message, /deeper than 4/);
  assert.match(errorOf(() => resolveStyle({ id: 'Bad Id!' })).message, /id = 'Bad Id!'/);
});

test('palette snapping uses redmean distance over the snap roles', () => {
  const clean = resolveStyle('clean');
  assert.equal(nearestRole('#e74c3c', clean), 'red');
  assert.equal(nearestRole('#3a4a78', clean), 'navy');
  assert.equal(nearestRole('#fdfefe', clean), 'white');
  assert.equal(nearestRole('#6fa070', clean), 'leaf');
  assert.equal(colorOf('#e74c3c', clean), clean.color.palette.red);
  const hybrid = resolveStyle('hybrid');
  assert.equal(colorOf('#4a2c1a', hybrid), hybrid.color.palette.ink); // dark coffee -> ink in a spot palette
  assert.equal(colorOf(undefined, hybrid), hybrid.color.palette.ink);
  assert.throws(() => colorOf('tael', hybrid), /unknown colour role 'tael'/);
  // Snap roles are restricted by the style.
  const st = resolveStyle({ color: { snap: ['white', 'dark'] } });
  assert.equal(nearestRole('#e74c3c', st), 'dark');
  // Mono: duotone between ink and paper.
  const mono = resolveStyle({ color: { mode: 'mono' } });
  const c = colorOf('teal', mono);
  assert.notEqual(c, mono.color.palette.teal);
});

test('halftone keeps a full sheet small: patterns, not thousands of circles', () => {
  const st = resolveStyle('hybrid');
  const ctx = createInkContext('h');
  const prims: Prim[] = [];
  // A 1000 x 1400 sheet: three panels of dotted sky plus 60 shaded shapes.
  for (let p = 0; p < 3; p++) {
    const y = p * 460;
    prims.push(prim('fill', rectPts(0, y, 1000, 150), { role: 'sky3', smooth: false, shade: true, shadeDir: 'top' }));
    prims.push(prim('fill', rectPts(0, y + 150, 1000, 150), { role: 'sky2', smooth: false, shade: true, shadeDir: 'top' }));
    prims.push(prim('shape', rectPts(0, y + 300, 1000, 150), { role: 'ground', smooth: false, shade: true, seed: p }));
    for (let i = 0; i < 20; i++) {
      prims.push(prim('shape', ellipsePts(40 + i * 48, y + 200, 22, 60, 24), { role: i % 2 ? 'teal' : 'mustard', shade: true, seed: p * 100 + i }));
    }
  }
  const svg = ink(prims, st, ctx) + ctx.defs.join('');
  const plain = ink(prims, resolveStyle('loose'), createInkContext('p')); // same line, no halftone
  const circles = (svg.match(/<circle/g) ?? []).length;
  assert.ok(circles < 300, `${circles} circles`);
  assert.ok(svg.length - plain.length < 60_000, `halftone adds ${svg.length - plain.length} bytes`);
  assert.ok(svg.length < 400_000, `sheet fragment is ${svg.length} bytes`);
  // Dot size really ramps: several distinct radii for one colour.
  const radii = new Set([...svg.matchAll(/r="([\d.]+)"/g)].map((m) => m[1]));
  assert.ok(radii.size >= 5, `only ${radii.size} dot sizes`);
});

test('importer output inks deterministically in every style', () => {
  const mug = svgToPrims('<svg viewBox="0 0 10 10"><rect x="1" y="1" width="8" height="8" rx="2" fill="#c0392b"/></svg>', 1);
  for (const name of Object.keys(builtinStyles)) {
    const a = ink(mug, resolveStyle(name), createInkContext('m'));
    assert.equal(a, ink(mug, resolveStyle(name), createInkContext('m')));
  }
});

test('every built-in style has the six skin tones, light to deep', async () => {
  const { resolveStyle, builtinStyles } = await import('../src/inker/index.ts');
  const { luminance } = await import('../src/inker/color.ts');
  const tones = ['skin-light', 'skin-fair', 'skin-olive', 'skin-tan', 'skin-brown', 'skin-deep'] as const;
  for (const name of Object.keys(builtinStyles)) {
    const pal = resolveStyle(name).color.palette;
    const lum = tones.map((t) => luminance(pal[t]));
    for (let i = 1; i < lum.length; i++) assert.ok(lum[i]! < lum[i - 1]!, `${name}: ${tones[i]} darker than ${tones[i - 1]}`);
  }
});
