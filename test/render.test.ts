import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { allStrips, readStrip } from './strips.ts';
import { format, parse, renderAst, renderScript } from '../src/index.ts';

const examples = allStrips();
const read = readStrip;

test('determinism: the same script renders a byte-identical SVG', () => {
  const text = read('sunday-scaries.panel');
  assert.equal(renderScript(text).svg, renderScript(text).svg);
  assert.equal(renderScript(text, { style: 'retro', width: 900 }).svg, renderScript(text, { style: 'retro', width: 900 }).svg);
});

test('every example renders without throwing, one clipped viewport per panel', () => {
  assert.ok(examples.length >= 4);
  for (const f of examples) {
    const r = renderScript(read(f));
    assert.ok(r.svg.startsWith('<svg'), f);
    assert.ok(r.svg.trimEnd().endsWith('</svg>'), f);
    assert.equal(r.diagnostics.filter((d) => d.severity === 'error').length, 0, f);
    const panels = (read(f).match(/^panel /gm) ?? []).length;
    // a book's contact sheet wraps each page in its own viewport too: count the pages' panels
    assert.equal(r.svgs.reduce((n, s) => n + (s.match(/<svg x="/g) ?? []).length, 0), panels, f);
    assert.ok(!/clip-path=/.test(r.svg), `${f}: no clipPaths (resvg 2.6 can crash on them)`);
    assert.ok(!/NaN|undefined|Infinity/.test(r.svg), `${f}: no NaN/undefined in the SVG`);
  }
});

test('every built-in style renders the brief example', () => {
  for (const style of ['hybrid', 'loose', 'retro', 'bold', 'clean']) {
    const r = renderScript(read('sunday-scaries.panel'), { style });
    assert.ok(r.svg.includes('<svg x="'), style);
  }
});

test('parse errors render as an error panel instead of throwing', () => {
  const r = renderScript('title: Broken\npanel wide: park\n  mia (sitting: "hi"\n');
  assert.ok(r.diagnostics.some((d) => d.severity === 'error'));
  assert.match(r.svg, /^<svg/);
  assert.match(r.svg, /error/);
  assert.match(r.svg, /line \d+:\d+/);
  assert.ok(!r.svg.includes('<svg x="'), 'no panels drawn');
});

test('error text is escaped', () => {
  const r = renderScript('panel wide: park\n  <script> (x): "y"\n');
  assert.ok(!r.svg.includes('<script>'));
});

test('per-panel style override uses that style', () => {
  const r = renderScript(read('the-first-bike.panel'));
  // style memory sets paper #f3ead8; the strip style (clean) does not
  assert.match(r.svg, /fill="#f3ead8"/);
  // the parser now rejects bad style values (E-STYLE-VALUE), so the example is clean; renderAst
  // (no parser in front) still drops an invalid field with a warning and keeps the parent's value
  assert.ok(!r.warnings.some((w) => w.includes('style')), r.warnings.join('\n'));
  const bad = parse(read('the-first-bike.panel').replace('method halftone', 'method hatch')).ast;
  assert.ok(renderAst(bad).warnings.some((w) => w.includes("shading.method = 'hatch'")), 'invalid style field warns');
});

test('unknown setting words warn and are skipped', () => {
  const r = renderScript('character mia: short\npanel wide: park, volcano lair, dusk\n  mia (standing): "Hm."\n');
  assert.ok(r.warnings.some((w) => w.includes("'volcano'")), r.warnings.join('\n'));
  assert.ok(r.svg.includes('<svg x="'));
});

test('rigs not drawn yet render as a labelled placeholder with a warning; cats, dogs and robots are drawn', () => {
  const r = renderScript('character tweet: bird, small\npanel wide: park\n  tweet (standing): "Tweet."\n');
  assert.ok(r.warnings.some((w) => w.includes('bird characters')), r.warnings.join('\n'));
  assert.ok(r.svg.includes('tweet: bird (not drawn yet)'));
  const d = renderScript('character rufus: dog, small\npanel wide: park\n  rufus (standing): "Woof."\n');
  assert.deepEqual(d.warnings, []);
  assert.ok(!d.svg.includes('not drawn yet') && d.svg.includes('panel-1-rufus'));
  const f = renderScript(read('firmware-update.panel'));
  assert.ok(!f.svg.includes('not drawn yet'));
  assert.ok(f.svg.includes('panel-1-pip') && f.svg.includes('panel-1-bolt'));
});

test('width option sets the strip width', () => {
  const r = renderScript(read('sunday-scaries.panel'), { width: 900 });
  assert.match(r.svg, /^<svg[^>]* width="900"/);
});

test('width is a pure scale: the same picture at any width', () => {
  const strip = (w: number) => renderScript(read('git-blame.panel'), { width: w }).svg.replace(/ width="\d+" height="\d+"/, '');
  assert.equal(strip(2400), strip(1200));
  assert.equal(strip(640), strip(1200));
});

test('renderAst falls back for characters missing from the AST cast', () => {
  const { ast } = parse('character mia: short\ncharacter zed: tall\npanel medium: kitchen\n  mia (standing, waving, joyful): "Morning!"\n  zed (standing)\n');
  ast.characters = [];
  const r = renderAst(ast);
  assert.ok(r.svg.includes('panel-1-mia'), 'mia comes from the reference cast');
  assert.ok(r.svg.includes('panel-1-zed'));
  assert.ok(r.warnings.some((w) => w.includes("'zed' has no definition")));
});

test('raw face values and emotion-block face fields reach the drawing', () => {
  const base = 'character mia: short, messy bun, palette teal\npanel close-up: mia (worried)\n';
  const a = renderScript(base).svg;
  const b = renderScript(base.replace('(worried)', '(worried, wide 1, blush 0.9)'));
  assert.notEqual(a, b.svg);
  assert.ok(!b.warnings.some((w) => w.includes('wide')), b.warnings.join('\n'));
  const r = renderScript(read('deadline.panel'));
  assert.ok(!r.warnings.some((w) => w.includes("'sheepish'")), 'blush field is applied, not warned');
});

test('props: inked between the set and the characters, in the panel style', () => {
  const src = 'character mia: short, palette teal\n\npanel wide: office\n  mia (sitting, typing): "Hi."\n  prop rubber-duck on desk, near mia\n';
  const svg = renderScript(src).svg;
  const at = (s: string) => svg.indexOf(s);
  assert.ok(at('<g id="panel-1-backdrop">') < at('<g id="panel-1-props">'));
  assert.ok(at('<g id="panel-1-props">') < at('<g id="panel-1-mia">'));
  const props = svg.slice(at('<g id="panel-1-props">'), at('<g id="panel-1-mia">'));
  // re-inked: palette colours, not the drawing's raw hex
  assert.ok(!/#e8c040|#d06030/i.test(props));
  assert.equal(renderScript(src, { style: 'retro' }).svg.includes('panel-1-props'), true);
});

test('sfx near <who|prop>: parsed, formatted back, and lettered by its source', () => {
  const src = (near: string) =>
    `character mia: short, palette teal\ncharacter rex: tall, palette mustard\n\npanel wide: park\n  mia (standing)\n  rex (standing)\n  sfx: "BONK"${near}\n`;
  const { ast, diagnostics } = parse(src(' near rex'));
  assert.deepEqual(diagnostics.filter((d) => d.severity === 'error'), []);
  const beat = ast.panels[0]!.beats.at(-1)!;
  assert.ok(beat.kind === 'sfx' && beat.near?.value === 'rex');
  assert.match(format(ast), /sfx: "BONK" near rex/);
  // The SFX group is the only lettering that is rotated as a whole.
  const sfxX = (svg: string) => Number(/translate\(([\d.]+) [\d.]+\) rotate\(/.exec(svg)![1]);
  const byMia = sfxX(renderScript(src(' near mia')).svg);
  const byRex = sfxX(renderScript(src(' near rex')).svg);
  assert.ok(byRex > byMia + 100, `near rex (${byRex}) should be right of near mia (${byMia})`);
  const missing = renderScript(src(' near pip'));
  assert.ok(missing.warnings.some((w) => w.includes("sfx near 'pip'")), missing.warnings.join('\n'));
  assert.ok(parse(src(' near')).diagnostics.some((d) => d.code === 'E-MISSING-NEAR'));
});

test('lettering: pronoun I keeps its crossbar, other capital Is are plain strokes', () => {
  const svg = renderScript('character mia: short, palette teal\n\npanel medium: office\n  mia (standing): "I think it is fine."\n').svg;
  const uses = [...svg.matchAll(/href="#ps-g[be]([0-9a-f]+)"/g)].map((m) => String.fromCodePoint(parseInt(m[1]!, 16)));
  assert.equal(uses.filter((c) => c === 'I').length, 1, 'one crossbar I (the pronoun)');
  assert.equal(uses.filter((c) => c === 'l').length, 4, 'THINK, IT, IS and FINE use the plain stem');
});
