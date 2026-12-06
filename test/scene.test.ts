import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAST, MIA, REX, parseSetting, specFromShorthand, stageStrip } from '../src/pencils/index.ts';
import type { CastEntry, CharPlan, PanelPlan, ShotAngle, ShotSize } from '../src/pencils/index.ts';

const cast: Record<string, CastEntry> = {
  mia: { kind: 'human', spec: MIA, warnings: [] },
  rex: { kind: 'human', spec: REX, warnings: [] },
};
const ch = (id: string, poses: string[], extra: Partial<CharPlan> = {}): CharPlan => ({ id, poses, emotions: [], speaks: true, ...extra });
const panel = (size: ShotSize, chars: CharPlan[], o: Omit<Partial<PanelPlan>, 'setting'> & { angle?: ShotAngle; setting?: string } = {}): PanelPlan => ({
  shot: { size, angle: o.angle },
  setting: parseSetting(o.setting ?? 'park bench, dusk'),
  w: o.w ?? 400,
  h: o.h ?? 400,
  chars,
  subjects: o.subjects,
  lettered: o.lettered,
});

test('the camera never cuts a head, in every shot size and angle', () => {
  const sizes: ShotSize[] = ['wide', 'medium', 'close-up', 'extreme close-up'];
  const angles: (ShotAngle | undefined)[] = [undefined, 'low angle', 'high angle'];
  const casts: CharPlan[][] = [
    [ch('mia', ['sitting', 'slumped']), ch('rex', ['sitting', 'pointing'], { pointAt: 'mia' })],
    [ch('mia', ['standing', 'arms raised'])],
    [ch('rex', ['standing', 'waving']), ch('mia', ['standing'])],
    [ch('rex', ['standing'])],
  ];
  const dims: [number, number][] = [[500, 400], [270, 400], [350, 400], [900, 300], [200, 420]];
  for (const size of sizes)
    for (const angle of angles)
      for (const chars of casts)
        for (const [w, h] of dims)
          for (const lettered of [true, false]) {
            const [st] = stageStrip([panel(size, chars, { angle, w, h, lettered })], cast, { order: ['mia', 'rex'] });
            const what = `${size} ${angle ?? ''} ${chars.map((c) => c.id).join('+')} ${w}x${h}`;
            assert.ok(st!.characters.length > 0, what);
            for (const c of st!.characters) {
              const top = c.anchors.headTop[1];
              assert.ok(top >= 0, `${what}: ${c.id} head top ${top.toFixed(1)} is above the panel`);
              assert.ok(c.anchors.head.cy <= h, `${what}: ${c.id} head below the panel`);
              assert.ok(c.anchors.head.cx > 0 && c.anchors.head.cx < w, `${what}: ${c.id} head outside the panel sideways`);
              if (size === 'wide' || size === 'medium') assert.ok(top >= h * 0.2, `${what}: ${c.id} head top ${top.toFixed(1)} leaves no balloon headroom`);
            }
          }
});

test('a close-up of one character frames head and shoulders', () => {
  const [st] = stageStrip([panel('close-up', [ch('mia', ['sitting'])], { w: 280, h: 400 })], cast, { order: ['mia'] });
  const a = st!.characters[0]!.anchors;
  assert.ok(a.head.r * 2 > 400 * 0.3 && a.head.r * 2 < 400 * 0.6, `head diameter ${a.head.r * 2}`);
  assert.ok(a.head.cy + a.head.r < 400 * 0.85, 'shoulders visible below the chin');
});

test('staging: order of first mention, both seated on the bench, Rex points at Mia', () => {
  const [st] = stageStrip(
    [panel('wide', [ch('mia', ['sitting', 'slumped'], { emotions: [['tired', 0.8]] }), ch('rex', ['sitting', 'pointing'], { pointAt: 'mia' })], { w: 500 })],
    cast,
    { order: ['mia', 'rex'] },
  );
  const mia = st!.characters.find((c) => c.id === 'mia')!;
  const rex = st!.characters.find((c) => c.id === 'rex')!;
  assert.ok(mia.anchors.head.cx < rex.anchors.head.cx, 'mia left of rex');
  // seated: hips at bench height, so heads are well below standing height
  const seat = st!.backdrop.find((p) => p.id === 'scene.bench.seat')!;
  const seatTop = Math.min(...seat.pts.map((p) => p[1]));
  for (const c of [mia, rex]) {
    const torso = c.prims.find((p) => p.id === `${c.id}.torso`)!;
    const bottom = Math.max(...torso.pts.map((p) => p[1]));
    assert.ok(Math.abs(bottom - seatTop) < 20 * st!.cam.s, `${c.id} sits on the seat (torso bottom ${bottom.toFixed(0)}, seat ${seatTop.toFixed(0)})`);
  }
  // the pointing finger is between rex and mia, at about head height
  const finger = rex.prims.find((p) => p.id?.endsWith('.finger'))!;
  const fx = finger.pts.reduce((s, p) => s + p[0], 0) / finger.pts.length;
  assert.ok(fx < rex.anchors.head.cx && fx > mia.anchors.head.cx, 'finger points from rex toward mia');
  // auto-facing: each face is turned toward the other
  assert.ok(mia.anchors.faceBox!.x + mia.anchors.faceBox!.w / 2 > mia.anchors.head.cx, 'mia faces right');
  assert.ok(rex.anchors.faceBox!.x + rex.anchors.faceBox!.w / 2 < rex.anchors.head.cx, 'rex faces left');
});

test('scene continuity: a character keeps their world position across panels in one place', () => {
  const sts = stageStrip(
    [
      panel('wide', [ch('mia', ['sitting']), ch('rex', ['sitting'])]),
      panel('medium', [ch('mia', ['standing', 'arms raised'])]),
    ],
    cast,
    { order: ['mia', 'rex'] },
  );
  const worldX = (i: number, id: string) => {
    const s = sts[i]!;
    const c = s.characters.find((x) => x.id === id)!;
    const torso = c.prims.find((p) => p.id === `${id}.torso`)!;
    const cx = torso.pts.reduce((a, p) => a + p[0], 0) / torso.pts.length;
    return (cx - s.cam.tx) / s.cam.s;
  };
  assert.ok(Math.abs(worldX(0, 'mia') - worldX(1, 'mia')) < 12);
  // and the bench is at the same world place behind her
  const benchX = (i: number) => {
    const p = sts[i]!.backdrop.find((q) => q.id === 'scene.bench.seat')!;
    const xs = p.pts.map((q) => q[0]);
    return ((Math.min(...xs) + Math.max(...xs)) / 2 - sts[i]!.cam.tx) / sts[i]!.cam.s;
  };
  assert.ok(Math.abs(benchX(0) - benchX(1)) < 1);
});

test('explicit facing plus a target puts the target in front', () => {
  const [st] = stageStrip(
    [panel('wide', [ch('kid', ['standing'], { view: 'profile right' }), ch('dad', ['standing', 'pointing'], { pointAt: 'kid', view: 'facing right' })], { setting: 'suburban street, summer' })],
    { kid: { kind: 'human', spec: { ...CAST.rex!, id: 'kid' }, warnings: [] }, dad: { kind: 'human', spec: { ...CAST.rex!, id: 'dad' }, warnings: [] } },
    { order: ['kid', 'dad'] },
  );
  const x = (id: string) => st!.characters.find((c) => c.id === id)!.anchors.head.cx;
  assert.ok(x('dad') < x('kid'), 'dad faces right and points at kid, so kid is on his right');
});

test('settings: known words, time of day, seats, unknown words warn', () => {
  const s = parseSetting('park bench, dusk');
  assert.equal(s.place, 'park');
  assert.equal(s.time, 'dusk');
  for (const p of ['bench', 'hills', 'ground', 'sky', 'lamp', 'tree', 'sun']) assert.ok(s.pieces.includes(p as never), p);
  assert.equal(s.seat.kind, 'bench');
  assert.equal(s.warnings.length, 0);
  assert.equal(parseSetting('office, night').indoor, true);
  assert.ok(parseSetting('office, night').pieces.includes('desk'));
  assert.ok(parseSetting('kitchen, morning').pieces.includes('fridge'));
  assert.ok(parseSetting('garage').pieces.includes('bike'));
  assert.ok(parseSetting('suburban street, summer').pieces.includes('houses'));
  const bad = parseSetting('moon base, night');
  assert.equal(bad.warnings.length, 1);
  assert.match(bad.warnings[0]!, /'base'/);
  assert.equal(parseSetting(undefined).place, 'none');
});

test('shorthand: reference cast stays canonical, new characters map words, unknown words warn', () => {
  const mia = specFromShorthand('mia', [['short'], ['round', 'glasses'], ['messy', 'bun'], ['palette', 'teal']]);
  assert.equal(mia.kind, 'human');
  if (mia.kind === 'human') assert.deepEqual(mia.spec, MIA);
  const rex = specFromShorthand('rex', [['tall'], ['scruffy', 'beard'], ['hoodie'], ['palette', 'mustard']]);
  if (rex.kind === 'human') assert.deepEqual(rex.spec, REX);
  const dad = specFromShorthand('dad', [['tall'], ['moustache'], ['flat', 'cap'], ['palette', 'navy']]);
  assert.equal(dad.kind, 'human');
  if (dad.kind === 'human') {
    assert.equal(dad.spec.build, 'tall');
    assert.equal(dad.spec.colors.top, 'navy');
    assert.notEqual(dad.spec.colors.bottom, 'navy');
  }
  assert.equal(dad.warnings.length, 2);
  const kid = specFromShorthand('kid-rex', [['kid'], ['shaggy', 'hair'], ['palette', 'mustard']]);
  if (kid.kind === 'human') assert.ok(kid.spec.parts!.some((p) => p.kind === 'hair.shaggy'));
  const cat = specFromShorthand('pip', [['cat'], ['small'], ['ginger', 'tabby']]);
  assert.equal(cat.kind, 'placeholder');
  assert.equal(cat.warnings.length, 1);
});

test('staging is deterministic', () => {
  const plans = [panel('wide', [ch('mia', ['sitting']), ch('rex', ['sitting', 'pointing'], { pointAt: 'mia' })])];
  assert.deepEqual(stageStrip(plans, cast, { order: ['mia', 'rex'] }), stageStrip(plans, cast, { order: ['mia', 'rex'] }));
});

test('a seated close-up crops at the chest: head over shoulders, hands out of frame', () => {
  for (const [w, h] of [[263, 408], [350, 400], [200, 420]] as const) {
    const [st] = stageStrip([panel('close-up', [ch('mia', ['sitting'], { speaks: false })], { w, h, lettered: false })], cast, { order: ['mia'] });
    const c = st!.characters[0]!;
    const chin = c.anchors.head.cy + c.anchors.head.r;
    assert.ok(chin > h * 0.7 && chin < h * 0.9, `${w}x${h}: chin at ${(chin / h).toFixed(2)}h`);
    for (const p of c.prims.filter((q) => /\.hand\.[LR]$/.test(q.id ?? ''))) {
      const y = p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length;
      assert.ok(y > h, `${w}x${h}: ${p.id} visible at y ${y.toFixed(0)}`);
    }
  }
});
