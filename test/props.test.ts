import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST, parseSetting, stageStrip } from '../src/pencils/index.ts';
import type { CastEntry, CharPlan, PanelPlan, PropPlacement, ShotSize } from '../src/pencils/index.ts';
import { BUILTIN_PROPS, BUILTIN_PROP_NAMES, builtinProp, loadPropView, placeProp, primsBox, propBook } from '../src/props/index.ts';
import type { PropAsset } from '../src/props/index.ts';
import { renderScript } from '../src/render/index.ts';
import { format, parse, stripLocations } from '../src/script/index.ts';
import type { Item, PropBeat } from '../src/script/index.ts';

const codes = (src: string) => parse(src).diagnostics.map((d) => d.code);
const errors = (src: string) => parse(src).diagnostics.filter((d) => d.severity === 'error');
const HEAD = 'character mia: short, palette teal\ncharacter rex: tall, palette mustard\n';

// ---- library ------------------------------------------------------------------------------------

test('the built-in library: about a dozen props, each imports and normalises to a unit drawing', () => {
  assert.ok(BUILTIN_PROP_NAMES.length >= 12);
  for (const id of ['coffee-mug', 'laptop', 'phone', 'rubber-duck', 'book', 'coffee-to-go', 'plant', 'sticky-note', 'pizza-slice', 'trophy', 'umbrella', 'balloon'])
    assert.ok(BUILTIN_PROPS[id], id);
  for (const id of BUILTIN_PROP_NAMES) {
    const a = builtinProp(id)!;
    const b = primsBox(a.front.prims)!;
    assert.ok(Math.abs(b.h - 1) < 1e-9, `${id}: unit height`);
    assert.ok(Math.abs(b.y + 1) < 1e-9 && Math.abs(b.x + b.w / 2) < 1e-9, `${id}: origin at the bottom centre`);
    const [gx, gy] = a.front.grip;
    assert.ok(gx >= b.x - 0.05 && gx <= b.x + b.w + 0.05 && gy >= -1.05 && gy <= 0.05, `${id}: grip inside the drawing`);
    assert.ok(a.front.prims.every((p) => p.role === undefined || /^#[0-9a-f]{6}$/.test(p.role)), `${id}: colours stay hex until the Inker snaps them`);
    assert.ok(a.front.prims.some((p) => p.shade), `${id}: the body takes the style's shading`);
  }
});

test('placeProp: the anchor lands on the target point, mirrored, tilted and scaled', () => {
  const v = builtinProp('coffee-mug')!.front;
  for (const mirror of [false, true])
    for (const tilt of [0, 15, -20]) {
      const ps = placeProp(v, { at: [100, 200], anchor: 'grip', height: 50, mirror, tilt, weight: 0.9, id: 'x' });
      // the grip is where the hand is: placing the grip itself must map to `at`
      const g = placeProp({ ...v, prims: [{ ...v.prims[0]!, pts: [v.grip, [v.grip[0] + 1, v.grip[1]]] }] }, { at: [100, 200], anchor: 'grip', height: 50, mirror, tilt, weight: 1, id: 'g' });
      assert.ok(Math.hypot(g[0]!.pts[0]![0] - 100, g[0]!.pts[0]![1] - 200) < 1e-9);
      assert.ok(ps.every((p) => Math.abs(p.weight - (p.kind === 'line' ? 0.72 : 0.9)) < 1e-9 || p.weight > 0));
    }
  const base = placeProp(v, { at: [0, 0], anchor: 'base', height: 40, weight: 1, id: 'b' });
  const b = primsBox(base)!;
  assert.ok(Math.abs(b.y + b.h) < 1e-9 && Math.abs(b.h - 40) < 1e-9, 'stands on the point, 40 px tall');
  // details too small to read at strip size are dropped, never drawn as specks
  assert.ok(placeProp(builtinProp('sticky-note')!.front, { at: [0, 0], anchor: 'base', height: 8, weight: 1, id: 's' }).every((p) => p.kind !== 'line'));
});

test('a script drawing goes through the safe importer and can override a built-in', () => {
  const { props, warnings } = propBook([
    { id: 'coffee-mug', svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="teal"/></svg>' },
    { id: 'box', svg: '<svg viewBox="0 0 10 20"><rect width="10" height="20" fill="red"/></svg>', height: 2, grip: [5, 20] },
    { id: 'box', view: 'side', svg: '<svg viewBox="0 0 4 20"><rect width="4" height="20" fill="red"/></svg>' },
    { id: 'bad', svg: '<svg><script>alert(1)</script></svg>' },
  ]);
  assert.equal(props.get('coffee-mug')!.source, 'script');
  assert.equal(props.get('coffee-mug')!.front.prims.length, 1);
  const box = props.get('box')!;
  assert.equal(box.height, 2);
  assert.deepEqual(box.front.grip, [0, 0]);
  assert.ok(box.side && Math.abs(box.side.aspect - 0.2) < 1e-9);
  assert.ok(!props.has('bad'));
  assert.match(warnings.join('\n'), /prop 'bad'.*script/);
  assert.throws(() => loadPropView('empty', '<svg><rect width="0" height="1"/></svg>'), /no visible shapes/);
});

// ---- script syntax ------------------------------------------------------------------------------

test('holding: `holding [a] [small|large] <prop> [size n]` in the parenthetical', () => {
  const { ast, diagnostics } = parse(`${HEAD}panel wide: office\n  mia (standing, holding a large trophy, holding phone size 0.8, joyful): "Won!"\n`);
  assert.deepEqual(diagnostics, []);
  const b = ast.panels[0]!.beats[0]!;
  assert.equal(b.kind, 'character');
  const holds = (b as { items: Item[] }).items.filter((i) => i.kind === 'hold') as Extract<Item, { kind: 'hold' }>[];
  assert.deepEqual(holds.map((h) => [h.prop.value, h.sizeWord, h.size]), [['trophy', 'large', undefined], ['phone', undefined, 0.8]]);
  assert.equal(holds[0]!.prop.loc.col, 34, 'the prop name is located for editors');
  assert.match(format(ast), /mia \(standing, holding large trophy, holding phone size 0\.8, joyful\): "Won!"/);
});

test('prop lines: placement, persistence words, and canonical formatting', () => {
  const src = `${HEAD}panel wide: office\n  mia (sitting, typing)\n  prop rubber-duck on desk, near mia, facing left, small\n  prop plant, size 1.5\n  prop laptop on table\n\npanel wide: office\n  prop rubber-duck off\n`;
  const { ast, diagnostics } = parse(src);
  assert.deepEqual(diagnostics, []);
  const beats = ast.panels[0]!.beats.filter((b) => b.kind === 'prop') as PropBeat[];
  assert.deepEqual(beats.map((b) => [b.prop.value, b.on?.value, b.near?.value, b.facing, b.sizeWord, b.size]), [
    ['rubber-duck', 'desk', 'mia', 'left', 'small', undefined],
    ['plant', undefined, undefined, undefined, undefined, 1.5],
    ['laptop', 'table', undefined, undefined, undefined, undefined],
  ]);
  assert.equal((ast.panels[1]!.beats[0] as PropBeat).off, true);
  const out = format(ast);
  assert.match(out, /^ {2}prop rubber-duck on desk, near mia, facing left, small$/m);
  assert.match(out, /^ {2}prop plant, size 1\.5$/m);
  assert.match(out, /^ {2}prop rubber-duck off$/m);
  assert.deepEqual(stripLocations(parse(out).ast), stripLocations(ast));
});

test('prop definitions: side views, height and grip in the header; formatting round-trips', () => {
  const src = `prop gpu height 0.6 grip 80 54: <svg viewBox="0 0 160 64"><rect width="160" height="60" fill="#222"/></svg>\nprop gpu side: <svg viewBox="0 0 20 64"><rect width="20" height="60" fill="#222"/></svg>\n`;
  const { ast, diagnostics } = parse(src);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(ast.props.map((p) => [p.id.value, p.view, p.height, p.grip]), [['gpu', undefined, 0.6, [80, 54]], ['gpu', 'side', undefined, undefined]]);
  assert.deepEqual(stripLocations(parse(format(ast)).ast), stripLocations(ast));
  assert.ok(codes('prop gpu height -1: <svg><rect width="1" height="1"/></svg>').includes('E-BAD-NUMBER'));
  assert.ok(codes('prop gpu grip 3: <svg><rect width="1" height="1"/></svg>').includes('E-BAD-NUMBER'));
  assert.ok(codes('prop gpu shiny: <svg><rect width="1" height="1"/></svg>').includes('E-BAD-HEADER'));
});

test('diagnostics: unknown props and surfaces suggest the nearest name; one-word names; two sizes', () => {
  let e = errors(`${HEAD}panel wide: office\n  mia (standing, holding coffe-mug)\n`);
  assert.equal(e[0]!.code, 'E-UNKNOWN-PROP');
  assert.equal(e[0]!.fix, "did you mean 'coffee-mug'?");
  assert.deepEqual([e[0]!.line, e[0]!.col], [4, 26]);
  e = errors(`${HEAD}panel wide: office\n  mia (standing, holding coffee mug)\n`);
  assert.equal(e[0]!.code, 'E-UNKNOWN-PROP');
  assert.equal(e[0]!.fix, "write 'holding coffee-mug'");
  e = errors(`${HEAD}panel wide: office\n  prop laptop on deks\n`);
  assert.deepEqual([e[0]!.code, e[0]!.fix], ['E-UNKNOWN-SURFACE', "did you mean 'desk'?"]);
  e = errors(`${HEAD}panel wide: office\n  prop time-machine on floor\n`);
  assert.equal(e[0]!.code, 'E-UNKNOWN-PROP');
  assert.match(e[0]!.fix!, /prop time-machine: <svg/);
  assert.ok(codes(`${HEAD}panel wide: office\n  prop coffee mug on desk\n`).includes('E-UNEXPECTED-TEXT'));
  assert.ok(codes(`${HEAD}panel wide: office\n  prop laptop small, size 2\n`).includes('E-TWO-SIZES'));
  assert.ok(codes(`${HEAD}panel wide: office\n  prop laptop on desk, near bob\n`).includes('E-UNKNOWN-CHARACTER'));
  assert.ok(codes(`${HEAD}panel wide: office\n  mia (holding phone, holding book, holding plant)\n`).includes('E-TOO-MANY-PROPS'));
  assert.ok(codes(`${HEAD}panel wide: office\n  mia (holding)\n`).includes('E-MISSING-VALUE'));
  // a placement written at column 1 is a misplaced panel line, not a broken definition
  assert.ok(codes(`${HEAD}prop laptop on desk\n`).includes('E-NOT-INDENTED'));
  // packs are loaded, so an unknown pack and an unknown prop are both errors with a fix
  assert.ok(codes(`use: office-pack\n${HEAD}panel wide: office\n  mia (holding stapler)\n`).includes('E-UNKNOWN-PACK'));
  e = errors(`use: office\n${HEAD}panel wide: office\n  mia (holding stapler)\n`);
  assert.deepEqual(e.map((x) => x.code), ['E-UNKNOWN-PROP']);
  // a prop an unused pack provides: the fix says which pack
  e = errors(`${HEAD}panel wide: office\n  mia (holding coffee-machine)\n`);
  assert.equal(e[0]!.fix, "pack 'office' has prop 'coffee-machine': add 'use: office' at the top of the script");
});

test('definitions: a script prop overrides a built-in with a warning; unsafe SVG is an error at its line', () => {
  const svg = '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="red"/></svg>';
  assert.deepEqual(codes(`prop coffee-mug: ${svg}\nprop coffee-mug side: ${svg}\n`), ['W-OVERRIDES-BUILTIN']);
  assert.ok(codes(`prop gizmo: ${svg}\nprop gizmo: ${svg}\n`).includes('E-DUPLICATE-PROP'));
  const d = parse(`prop evil:\n  <svg viewBox="0 0 10 10">\n    <rect width="10" height="10" onclick="x()"/>\n  </svg>\n`).diagnostics;
  assert.equal(d.length, 1);
  assert.equal(d[0]!.code, 'E-PROP-SVG');
  assert.equal(d[0]!.line, 3, 'the line of the offending element inside the SVG');
  assert.match(d[0]!.message, /event handler|onclick/i);
  for (const bad of ['<svg><script>x</script></svg>', '<svg><foreignObject/></svg>', '<svg><image href="http://x/y.png"/></svg>', '<svg><text>hi</text></svg>'])
    assert.ok(codes(`prop bad: ${bad}\n`).includes('E-PROP-SVG'), bad);
});

// ---- staging ------------------------------------------------------------------------------------

const cast: Record<string, CastEntry> = {
  priya: { kind: 'figure', spec: CAST.priya!, warnings: [] },
  kenji: { kind: 'figure', spec: CAST.kenji!, warnings: [] },
};
const lib = (...ids: string[]): Map<string, PropAsset> => new Map(ids.map((id) => [id, builtinProp(id)!]));
const ch = (id: string, poses: string[], extra: Partial<CharPlan> = {}): CharPlan => ({ id, poses, emotions: [], speaks: true, ...extra });
const panel = (size: ShotSize, chars: CharPlan[], setting: string, props: PropPlacement[] = []): PanelPlan => ({
  shot: { size }, setting: parseSetting(setting), w: 420, h: 400, chars, props,
});

test('a held prop sits on the hand: under the fist, over the arm, scaled to the holder', () => {
  for (const view of [undefined, 'facing left', 'profile right', 'three-quarter left']) {
    const [st] = stageStrip([panel('wide', [ch('kenji', ['standing'], { hold: [{ prop: 'coffee-mug', size: 1 }], ...(view ? { view } : {}) })], 'office')], cast, { order: ['kenji'], props: lib('coffee-mug') });
    const c = st!.characters[0]!;
    const i = c.prims.findIndex((p) => p.id?.startsWith('kenji.prop.coffee-mug'));
    assert.ok(i > 0, `${view}: the mug is drawn`);
    const mug = c.prims.filter((p) => p.id?.startsWith('kenji.prop.coffee-mug'));
    const after = c.prims[i + mug.length]!;
    assert.match(after.id!, /^kenji\.hand\.[LR](\.grip)?$/, `${view}: the hand draws right over the mug`);
    // the hand's centre is the mug's grip (the handle)
    const hb = primsBox([after])!;
    const mb = primsBox(mug)!;
    const hc: [number, number] = [hb.x + hb.w / 2, hb.y + hb.h / 2];
    assert.ok(hc[0] > mb.x - 2 && hc[0] < mb.x + mb.w + 2 && hc[1] > mb.y && hc[1] < mb.y + mb.h, `${view}: hand on the mug`);
    assert.ok(mb.h > hb.h * 1.2 && mb.h < hb.h * 5, `${view}: mug in proportion to the hand (${mb.h.toFixed(1)} vs ${hb.h.toFixed(1)})`);
    assert.ok(c.propBoxes?.length === 1, 'balloons get a keep-out box for it');
  }
});

test('the free hand holds: a gesture keeps its hand; two props use both hands; overhead props clear the head', () => {
  const [st] = stageStrip([panel('wide', [
    ch('kenji', ['standing', 'pointing'], { pointAt: 'priya', hold: [{ prop: 'phone', size: 1 }] }),
    ch('priya', ['standing'], { hold: [{ prop: 'balloon', size: 1 }, { prop: 'book', size: 1 }] }),
  ], 'park')], cast, { order: ['kenji', 'priya'], props: lib('phone', 'balloon', 'book') });
  const k = st!.characters.find((c) => c.id === 'kenji')!;
  const phone = primsBox(k.prims.filter((p) => p.id?.startsWith('kenji.prop.phone')))!;
  const finger = primsBox(k.prims.filter((p) => /hand\.[LR]\.finger/.test(p.id ?? '')))!;
  assert.ok(Math.hypot(phone.x - finger.x, phone.y - finger.y) > 15, 'the pointing hand stays free');
  const p = st!.characters.find((c) => c.id === 'priya')!;
  assert.ok(p.prims.some((q) => q.id?.startsWith('priya.prop.book')), 'second prop in the other hand');
  const balloon = primsBox(p.prims.filter((q) => q.id?.startsWith('priya.prop.balloon')))!;
  assert.ok(balloon.y < p.anchors.headTop[1] - 5, 'the balloon floats above the head');
  assert.ok(balloon.y > 0, 'and stays in the panel');
});

test('placed props stand on the surface, clear of the sitter; the desk mug makes way', () => {
  const plan = panel('wide', [ch('priya', ['sitting', 'typing'])], 'office', [
    { prop: 'rubber-duck', on: 'desk', near: 'priya', size: 1, explicit: true },
    { prop: 'sticky-note', on: 'desk', size: 1, explicit: true },
    { prop: 'plant', size: 1, explicit: true },
  ]);
  const [st] = stageStrip([plan], cast, { order: ['priya'], props: lib('rubber-duck', 'sticky-note', 'plant') });
  assert.deepEqual(st!.warnings, []);
  assert.deepEqual(st!.props.map((p) => p.id), ['rubber-duck', 'sticky-note', 'plant']);
  const deskTop = st!.backdrop.find((p) => p.id === 'scene.desk.top')!;
  const top = Math.min(...deskTop.pts.map((q) => q[1]));
  const a = st!.characters[0]!.anchors;
  for (const p of st!.props.slice(0, 2)) {
    assert.ok(Math.abs(p.box.y + p.box.h - top) < 1.5, `${p.id} stands on the desk top`);
    assert.ok(p.box.x > a.head.cx + a.head.r || p.box.x + p.box.w < a.head.cx - a.head.r, `${p.id} is beside the sitter, not behind her`);
  }
  const [d, l] = st!.props;
  assert.ok(d!.box.x >= l!.box.x + l!.box.w || l!.box.x >= d!.box.x + d!.box.w, 'props on one surface do not overlap');
  assert.ok(Math.abs(st!.props[2]!.box.y + st!.props[2]!.box.h - st!.cam.ty) < 1.5, 'no surface: on the floor');
  assert.ok(!st!.backdrop.some((p) => p.id === 'scene.desk.mug'), "the desk's own mug is gone");
  for (const p of st!.props) assert.ok(p.box.x >= 0 && p.box.x + p.box.w <= 420 && p.box.y >= 0, `${p.id} is not clipped`);
});

test('a surface the set lacks gets a small table, with a warning naming the fix', () => {
  const [st] = stageStrip([panel('wide', [ch('kenji', ['standing'])], 'park', [{ prop: 'laptop', on: 'desk', near: 'kenji', size: 1, explicit: true }])], cast, { order: ['kenji'], props: lib('laptop') });
  assert.ok(st!.backdrop.some((p) => p.id?.startsWith('scene.table.')));
  assert.match(st!.warnings.join('\n'), /no desk in this setting.*add 'desk'/);
  assert.equal(st!.props.length, 1);
});

// ---- rendering ----------------------------------------------------------------------------------

test('render: placed props persist in the same place until picked up or taken off; balloons keep clear', () => {
  const src = `title: Props\n${HEAD}\npanel wide: office\n  mia (sitting, typing): "Hi."\n  prop rubber-duck on desk, near mia\n\npanel wide: office\n  mia (sitting): "Still here."\n\npanel wide: office\n  mia (sitting, holding rubber-duck): "Got you."\n\npanel wide: park\n  rex (standing, holding balloon): "Hello."\n`;
  const r = renderScript(src);
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.warnings, []);
  assert.match(r.svg, /<g id="panel-1-props">/);
  assert.match(r.svg, /<g id="panel-2-props">/, 'still on the desk in the next panel');
  assert.ok(!/<g id="panel-3-props">/.test(r.svg), 'picked up');
  assert.ok(!/NaN|undefined|Infinity/.test(r.svg));
  assert.equal(renderScript(src).svg, r.svg, 'deterministic');
});

test('render: both prop examples parse cleanly and render without warnings', () => {
  for (const name of ['rubber-duck', 'scaling-laws']) {
    const r = renderScript(readExample(name));
    assert.deepEqual(r.diagnostics.filter((d) => d.severity === 'error'), [], name);
    assert.deepEqual(r.warnings, [], name);
  }
});

import { readFileSync } from 'node:fs';
function readExample(n: string): string {
  return readFileSync(`examples/${n}.panel`, 'utf8');
}
