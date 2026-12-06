import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_PACKS, parse, renderScript, resolveStyle, validatePack } from '../src/index.ts';
import type { Pack } from '../src/index.ts';
import { checkPack } from '../src/packs/index.ts';
import { poseDef } from '../src/pencils/index.ts';
import { builtinStyles } from '../src/inker/index.ts';

const codes = (r: { diagnostics: { code: string }[] }) => r.diagnostics.map((d) => d.code);

test('built-in packs validate cleanly', () => {
  for (const [id, p] of Object.entries(BUILTIN_PACKS)) {
    const { issues } = validatePack(p);
    assert.deepEqual(issues, [], `${id}: ${issues.map((i) => i.message).join('; ')}`);
  }
});

test('pack validation: bad style values, bad SVG, bad poses and name clashes are reported', () => {
  const bad = {
    id: 'broken',
    description: 'everything wrong',
    styles: { murky: { extends: 'bold', line: { weight: -4 } } },
    props: { blob: { svg: '<div>not svg</div>' }, laptop: { svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' } },
    poses: { flail: { layer: 'gesture', limbs: { 'forelimb.primary': { screen: { upper: 900, lower: 0 } } } } },
    emotions: { glum: { mix: { nonsense: 1 } } },
    characters: { zed: 'tall, sparkly' },
  };
  const { issues } = validatePack(bad);
  const fields = issues.map((i) => i.field);
  assert.ok(fields.some((f) => f.includes('murky')), 'style value');
  assert.ok(fields.some((f) => f.includes('blob')), 'prop svg');
  assert.ok(fields.some((f) => f.includes('flail')), 'pose angle');
  assert.ok(fields.some((f) => f.includes('glum')), 'emotion mix');
  assert.ok(fields.some((f) => f.includes('zed')), 'character word');
  assert.ok(issues.some((i) => /laptop/.test(i.field) && /built-in/.test(i.message)), 'collides with built-in prop laptop');
  // an invalid pack can't be loaded: the script gets one clear error
  const r = renderScript('use: broken\ncharacter mia: short\npanel wide: park\n  mia (standing)\n', { packs: [bad as unknown as Pack] });
  assert.ok(codes(r).includes('E-PACK-INVALID'), codes(r).join());
});

test('use: unknown pack names get a did-you-mean', () => {
  const { diagnostics } = parse('use: offce\ncharacter mia: short\npanel wide: park\n  mia (standing)\n');
  const d = diagnostics.find((x) => x.code === 'E-UNKNOWN-PACK');
  assert.ok(d && /office/.test(`${d.message} ${d.fix ?? ''}`), JSON.stringify(d));
});

test('pack names resolve only when the pack is used; the hint says which pack has it', () => {
  const text = 'character mia: short\npanel medium: office\n  mia (standing, presenting, deadpan)\n';
  const without = parse(text);
  assert.ok(without.diagnostics.some((d) => d.code.startsWith('E-') && /use: office/.test(`${d.message} ${d.fix ?? ''}`)));
  const r = renderScript(`use: office\n${text}`);
  assert.deepEqual(r.diagnostics.filter((d) => d.code.startsWith('E-')), []);
  assert.ok(r.svg.includes('panel-1-mia'));
});

test('built-in packs: office prop and setting, pets characters and dogs, noir style', () => {
  const office = renderScript('use: office\ncharacter mia: short\npanel wide: war room\n  prop coffee-machine on table, near mia\n  mia (standing, on phone, holding phone)\n');
  assert.deepEqual(office.diagnostics.filter((d) => d.code.startsWith('E-')), []);
  assert.deepEqual(office.warnings, []);
  const pets = renderScript('use: pets\npanel wide: park\n  mochi (standing, profile right)\n  pixel (sitting, front, joyful)\n');
  assert.deepEqual(pets.diagnostics.filter((d) => d.code.startsWith('E-')), []);
  assert.ok(pets.svg.includes('panel-1-mochi') && pets.svg.includes('panel-1-pixel'));
  assert.ok(!pets.svg.includes('not drawn yet'));
  const noir = renderScript('use: noir\nstyle: noir\ncharacter mia: short\npanel wide: rainy street\n  caption: "It was a dark and stormy deploy."\n  mia (standing)\n');
  assert.deepEqual(noir.diagnostics.filter((d) => d.code.startsWith('E-')), []);
  // the rain screen is a pattern of slanted streaks, not dots
  assert.match(noir.svg, /<pattern[^>]*><g fill="none" stroke=/);
});

test('the noir style resolves: mono, rain screen, typewriter captions', () => {
  const p = checkPack(BUILTIN_PACKS.noir!).pack;
  const s = resolveStyle('noir', { ...builtinStyles, ...p.styles });
  assert.equal(s.shading.screen, 'rain');
  assert.equal(s.caption.case, 'as-written');
  assert.ok(s.caption.pitch >= 0.5 && s.caption.pitch <= 0.8);
  assert.equal(resolveStyle('hybrid', builtinStyles).caption.pitch, 0);
});

test('renderScript({ packs }) takes user packs, and they do not leak into the next render', () => {
  const mine: Pack = {
    id: 'mine',
    description: 'a test pack',
    poses: { dabbing: { layer: 'gesture', limbs: { 'forelimb.primary': { screen: { upper: 150, lower: 170 } } } } },
    emotions: { 'ship-it': { mix: { joyful: 0.6, smug: 0.4 } } },
    props: { 'tiny-box': { svg: '<svg viewBox="0 0 20 20"><rect x="1" y="1" width="18" height="18" fill="#c8553d"/></svg>', height: 0.4 } },
    characters: { 'dev-dan': { look: 'tall, skin tan, buzz cut, hoodie, palette teal' } },
    settings: { 'server closet': 'garage, night' },
  };
  const text = 'use: mine\npanel wide: server closet\n  dev-dan (standing, dabbing, ship-it, holding tiny-box): "Shipped."\n';
  const r = renderScript(text, { packs: [mine] });
  assert.deepEqual(r.diagnostics.filter((d) => d.code.startsWith('E-')), [], JSON.stringify(r.diagnostics));
  assert.deepEqual(r.warnings, []);
  assert.ok(r.svg.includes('panel-1-dev-dan'));
  // same text without the pack: the name is unknown, with a hint at the API
  const again = renderScript(text);
  assert.ok(codes(again).includes('E-UNKNOWN-PACK'));
  // and the overlay is gone outside the render
  assert.equal(poseDef('dabbing'), undefined);
  // deterministic
  assert.equal(renderScript(text, { packs: [mine] }).svg, r.svg);
});

test('a script definition overrides a pack name, with a warning', () => {
  const r = parse('use: office\npose presenting:\n  layer: gesture\ncharacter mia: short\npanel wide: park\n  mia (standing, presenting)\n');
  assert.ok(r.diagnostics.some((d) => d.code === 'W-OVERRIDES-PACK'), codes(r).join());
});
