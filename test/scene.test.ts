import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScenery, CAST, EMOTIONS, eyeGlyph, MIA, REX, parseSetting, specFromShorthand, stageStrip } from '../src/pencils/index.ts';
import type { CastEntry, CharPlan, PanelPlan, ShotAngle, ShotSize } from '../src/pencils/index.ts';

const cast: Record<string, CastEntry> = {
  mia: { kind: 'figure', spec: MIA, warnings: [] },
  rex: { kind: 'figure', spec: REX, warnings: [] },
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
    { kid: { kind: 'figure', spec: { ...CAST.rex!, id: 'kid' }, warnings: [] }, dad: { kind: 'figure', spec: { ...CAST.rex!, id: 'dad' }, warnings: [] } },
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
  assert.equal(mia.kind, 'figure');
  if (mia.kind === 'figure') assert.deepEqual(mia.spec, MIA);
  const rex = specFromShorthand('rex', [['tall'], ['scruffy', 'beard'], ['hoodie'], ['palette', 'mustard']]);
  if (rex.kind === 'figure') assert.deepEqual(rex.spec, REX);
  const dad = specFromShorthand('dad', [['tall'], ['moustache'], ['flat', 'cap'], ['palette', 'navy']]);
  assert.equal(dad.kind, 'figure');
  if (dad.kind === 'figure') {
    assert.equal(dad.spec.build, 'tall');
    assert.equal(dad.spec.colors.top, 'navy');
    assert.notEqual(dad.spec.colors.bottom, 'navy');
  }
  // moustache and flat cap are drawn now (milestone 4)
  assert.equal(dad.warnings.length, 0);
  if (dad.kind === 'figure') assert.deepEqual(dad.spec.parts!.map((p) => p.kind), ['moustache', 'flat cap']);
  const kid = specFromShorthand('kid-rex', [['kid'], ['shaggy', 'hair'], ['palette', 'mustard']]);
  if (kid.kind === 'figure') assert.ok(kid.spec.parts!.some((p) => p.kind === 'hair.shaggy'));
  // cats and robots are drawn now (milestone 7); other non-humans are still placeholders
  const cat = specFromShorthand('pip', [['cat'], ['small'], ['ginger', 'tabby']], [{ key: 'tail', items: [['long'], ['curl', '0.6']] }]);
  assert.equal(cat.kind, 'figure');
  assert.equal(cat.warnings.length, 0);
  if (cat.kind === 'figure') {
    assert.equal(cat.spec.rig, 'cat');
    assert.equal(cat.spec.cat!.fur, 'mustard');
    assert.equal(cat.spec.cat!.pattern, 'tabby');
    assert.equal(cat.spec.cat!.tail.curl, 0.6);
  }
  const bolt = specFromShorthand('bolt', [['robot'], ['tall'], ['wheels'], ['palette', 'metal', 'teal']], [{ key: 'eyes', items: [['visor']] }]);
  assert.equal(bolt.kind, 'figure');
  if (bolt.kind === 'figure') {
    assert.equal(bolt.spec.rig, 'robot');
    assert.equal(bolt.spec.build, 'tall');
    assert.equal(bolt.spec.colors.top, 'teal');
    assert.equal(bolt.spec.robot!.eyes, 'visor');
    assert.equal(bolt.spec.robot!.wheels, true);
  }
  const bird = specFromShorthand('tweet', [['bird'], ['small']]);
  assert.equal(bird.kind, 'placeholder');
  assert.equal(bird.warnings.length, 1);
  // dogs are drawn on the cat rig: floppy ears, brown eyes whatever the coat
  const dog = specFromShorthand('rufus', [['dog'], ['white']]);
  assert.equal(dog.kind, 'figure');
  if (dog.kind === 'figure') {
    assert.equal(dog.spec.rig, 'cat');
    assert.equal(dog.spec.cat!.species, 'dog');
    assert.equal(dog.spec.cat!.ears, 'floppy');
    assert.equal(dog.spec.cat!.fur, 'white');
    assert.equal(dog.spec.cat!.eyeColor, 'hair-dark-brown');
  }
  const odd = specFromShorthand('pip', [['cat'], ['sparkly', 'hat']]);
  assert.equal(odd.warnings.length, 1);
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

const backdropIds = (st: { backdrop: { id?: string }[] }) => st.backdrop.map((p) => p.id ?? '');

test('indoor close-ups keep recognisable set pieces from the same room', () => {
  const plans = [
    panel('wide', [ch('mia', ['sitting']), ch('rex', ['standing'])], { setting: 'kitchen, night', w: 480 }),
    panel('close-up', [ch('mia', ['sitting'])], { setting: 'kitchen, night', w: 250, h: 410, subjects: ['mia'] }),
  ];
  const [, cu] = stageStrip(plans, cast, { order: ['mia', 'rex'] });
  const ids = backdropIds(cu!);
  const pieces = ['scene.fridge', 'scene.window.frame', 'scene.counter'].filter((p) => ids.includes(p));
  assert.ok(pieces.length >= 1, `close-up shows set pieces, got ${ids.filter((i) => !i.includes('glow')).slice(0, 12).join(', ')}`);
});

test('time of day indoors: night darkens the wall and puts a moon in the window; dusk and morning differ', () => {
  const at = (t: string) => stageStrip([panel('wide', [ch('mia', ['standing'])], { setting: `kitchen, ${t}`, w: 480 })], cast, { order: ['mia'] })[0]!;
  const night = backdropIds(at('night'));
  assert.ok(night.includes('scene.wall.night'), 'night wall screen');
  assert.ok(night.includes('scene.window.moon'), 'moon in the window');
  assert.ok(night.some((i) => i.startsWith('scene.pendant.glow')), 'a lamp is lit');
  const roleOf = (st: ReturnType<typeof at>) => st.backdrop.find((p) => p.id === 'scene.wall')!.role;
  assert.notEqual(roleOf(at('dusk')), roleOf(at('day')));
  assert.ok(backdropIds(at('morning')).some((i) => i.startsWith('scene.beam')), 'morning light through the window');
  assert.ok(!backdropIds(at('day')).some((i) => i.startsWith('scene.beam')));
});

test('busy set pieces never sit right behind a head (garage bike)', () => {
  for (const size of ['wide', 'medium', 'close-up'] as ShotSize[])
    for (const w of [260, 330, 480]) {
      const [st] = stageStrip([panel(size, [ch('rex', ['standing'])], { setting: 'garage', w, h: 410, subjects: ['rex'] })], cast, { order: ['rex'] });
      const a = st!.characters[0]!.anchors;
      const r = a.head.r;
      const hb = { x0: a.head.cx - r, x1: a.head.cx + r, y0: a.headTop[1], y1: a.head.cy + r };
      for (const p of st!.backdrop.filter((q) => q.id?.startsWith('scene.bike.wheel'))) {
        const xs = p.pts.map((q) => q[0]), ys = p.pts.map((q) => q[1]);
        const hit = Math.min(...xs) < hb.x1 && Math.max(...xs) > hb.x0 && Math.min(...ys) < hb.y1 && Math.max(...ys) > hb.y0;
        assert.ok(!hit, `${size} ${w}: ${p.id} behind the head`);
      }
    }
});

test('set pieces give balloons keep-out boxes (lamp head outdoors)', () => {
  const [st] = stageStrip([panel('wide', [ch('mia', ['sitting']), ch('rex', ['sitting'])], { setting: 'park bench, dusk', w: 500 })], cast, { order: ['mia', 'rex'] });
  assert.ok(st!.avoid.length >= 1, 'lamp head is avoided');
  for (const b of st!.avoid) assert.ok(b.w > 0 && b.h > 0 && b.x < 500 && b.x + b.w > 0);
});

test('new settings: cafe, server room, classroom, bedroom; unknown words still warn', () => {
  const cases: [string, string, string, string][] = [
    ['cafe, morning', 'cafe', 'espresso', 'scene.espresso'],
    ['café', 'cafe', 'menu', 'scene.menu'],
    ['server room', 'server-room', 'rack', 'scene.rack.0'],
    ['data center, night', 'server-room', 'rack', 'scene.tray'],
    ['classroom', 'classroom', 'chalkboard', 'scene.board'],
    ['lecture hall', 'classroom', 'chalkboard', 'scene.board'],
    ['bedroom, night', 'bedroom', 'bed', 'scene.bed'],
  ];
  for (const [text, place, piece, prim] of cases) {
    const s = parseSetting(text);
    assert.equal(s.place, place, text);
    assert.ok(s.indoor, text);
    assert.ok(s.pieces.includes(piece as never), `${text}: ${piece}`);
    assert.deepEqual(s.warnings, [], text);
    const [st] = stageStrip([panel('wide', [ch('mia', ['standing']), ch('rex', ['sitting'])], { setting: text, w: 520 })], cast, { order: ['mia', 'rex'] });
    assert.ok(backdropIds(st!).some((i) => i.startsWith(prim)), `${text}: draws ${prim}`);
  }
  const s = parseSetting('spaceship bridge, night');
  assert.ok(s.warnings.length >= 1);
  assert.equal(s.time, 'night');
});

test('the same room at another time of day is the same stage', () => {
  const plans = [
    panel('wide', [ch('mia', ['standing']), ch('rex', ['standing'])], { setting: 'office, morning' }),
    panel('wide', [ch('mia', ['standing']), ch('rex', ['standing'])], { setting: 'office, night' }),
  ];
  const st = stageStrip(plans, cast, { order: ['mia', 'rex'] });
  const xs = st.map((p) => p.characters.map((c) => c.anchors.head.cx - p.cam.tx).map((x) => Math.round(x / p.cam.s)));
  assert.deepEqual(xs[0], xs[1]);
});

test('the first speaker stands on the left', () => {
  // rex is mentioned first in the script, but mia speaks first in the panel
  const plans = [panel('wide', [ch('mia', ['standing'], { firstLine: 0 }), ch('rex', ['standing'], { firstLine: 1 })], { setting: 'office' })];
  const [st] = stageStrip(plans, cast, { order: ['rex', 'mia'] });
  const x = (id: string) => st!.characters.find((c) => c.id === id)!.anchors.head.cx;
  assert.ok(x('mia') < x('rex'));
  assert.ok(!st!.warnings.some((w) => w.includes('reading order')));
});

test('pointing with no target aims at the other character', () => {
  const [st] = stageStrip([panel('wide', [ch('mia', ['standing']), ch('rex', ['standing', 'pointing'])], { setting: 'office' })], cast, { order: ['mia', 'rex'] });
  const rex = st!.characters.find((c) => c.id === 'rex')!;
  const hand = rex.prims.filter((p) => /hand|forearm|arm/.test(p.id ?? ''));
  const minX = Math.min(...hand.flatMap((p) => p.pts.map((q) => q[0])));
  assert.ok(minX < rex.anchors.head.cx - rex.anchors.head.r * 2, 'an arm reaches toward mia on the left');
});

test('set pieces report the tops props can stand on, in panel space, plus the floor', () => {
  const cam = { s: 1.5, tx: 300, ty: 380, horizonY: 300, w: 600, h: 400 };
  const names = (setting: string, shot: ShotSize = 'wide') => buildScenery({ setting: parseSetting(setting), cam, sitters: [], shot }).surfaces;
  const office = names('office');
  const desk = office.find((s) => s.name === 'desk')!;
  assert.ok(desk && desk.x1 > desk.x0 && Math.abs(desk.y - (380 - 57 * 1.5)) < 1e-9 && desk.s === 1.5);
  assert.deepEqual(office.find((s) => s.name === 'floor'), { name: 'floor', x0: -40, x1: 640, y: 380, s: 1.5 });
  assert.ok(names('kitchen').some((s) => s.name === 'counter'));
  assert.ok(names('park bench, dusk').some((s) => s.name === 'bench'));
  assert.ok(names('bedroom').some((s) => s.name === 'bed'));
  // close-ups see the set through a smaller set camera: its surfaces carry that scale
  const close = names('kitchen', 'close-up').find((s) => s.name === 'counter');
  if (close) assert.ok(close.s < 1.5);
});

test('cats and robots stage: a resting cat hops onto the counter beside it; robots stand like people', () => {
  const pip = specFromShorthand('pip', [['cat'], ['small'], ['ginger', 'tabby']]);
  const bolt = specFromShorthand('bolt', [['robot'], ['tall']]);
  const c2: Record<string, CastEntry> = { pip, bolt };
  const plan = panel('wide', [ch('bolt', ['standing', 'waving']), ch('pip', ['loaf'], { speaks: false })], { setting: 'kitchen, morning', w: 500, h: 420 });
  const [st] = stageStrip([plan], c2, { order: ['bolt', 'pip'] });
  assert.deepEqual(st!.warnings, []);
  const cat = st!.characters.find((c) => c.id === 'pip')!;
  const robot = st!.characters.find((c) => c.id === 'bolt')!;
  assert.ok(!cat.placeholder && !robot.placeholder);
  const bottom = (c: typeof cat) => Math.max(...c.prims.flatMap((p) => p.pts.map((q) => q[1])));
  assert.ok(bottom(cat) < bottom(robot) - 20, 'the cat is up on the counter');
  // determinism
  assert.deepEqual(stageStrip([plan], c2, { order: ['bolt', 'pip'] }), stageStrip([plan], c2, { order: ['bolt', 'pip'] }));
});

test('a lone character with no partner in the panel faces the camera, front or three-quarter (close-up and medium, every gesture)', () => {
  const gestures = [[], ['facepalm'], ['arms crossed'], ['thinking'], ['shrugging'], ['pointing'], ['waving'], ['hands on hips']];
  for (const size of ['close-up', 'medium'] as ShotSize[])
    for (const g of gestures) {
      // a two-shot first, so the close-up has a last conversation partner off panel
      const plans = [
        panel('medium', [ch('mia', ['standing']), ch('rex', ['standing'])], { setting: 'server room' }),
        panel(size, [ch('mia', ['standing', ...g])], { setting: 'server room', w: 300 }),
      ];
      const st = stageStrip(plans, cast, { order: ['mia', 'rex'] })[1]!;
      const a = st.characters[0]!.anchors;
      const what = `${size} ${g.join(',') || 'no gesture'}`;
      assert.ok(a.faceBox, `${what}: the face is drawn`);
      const fx = a.faceBox!.x + a.faceBox!.w / 2;
      assert.ok(Math.abs(fx - a.head.cx) < a.head.r * 0.8, `${what}: face centre ${fx} vs head ${a.head.cx}`);
    }
});

test('a typer at an office desk works at it: the monitor is in front of them, away from the partner', () => {
  const plans = [
    panel('wide', [ch('mia', ['sitting', 'typing']), ch('rex', ['standing'])], { setting: 'office', w: 500 }),
    panel('medium', [ch('mia', ['sitting', 'typing'])], { setting: 'office', w: 350 }),
  ];
  for (const st of stageStrip(plans, cast, { order: ['mia', 'rex'] })) {
    const mia = st.characters.find((c) => c.id === 'mia')!;
    const mon = st.backdrop.find((p) => p.id === 'scene.desk.monitor');
    assert.ok(mon, 'the monitor is in the shot');
    const mx = mon!.pts.reduce((a, q) => a + q[0], 0) / mon!.pts.length;
    assert.ok(mx < mia.anchors.head.cx, `monitor at ${mx}, left of the typer at ${mia.anchors.head.cx} (rex is on the right)`);
  }
});

test('a close-up with arms crossed pulls back so the arms show', () => {
  for (const g of ['arms crossed', 'thinking']) {
    const [st] = stageStrip([panel('close-up', [ch('rex', ['standing', g])], { w: 280, h: 400 })], cast, { order: ['rex'] });
    const hands = st!.characters[0]!.prims.filter((p) => p.id?.startsWith('rex.hand.'));
    assert.ok(hands.length, g);
    for (const hnd of hands) for (const q of hnd.pts) assert.ok(q[1] < 400, `${g}: hand at y ${q[1]} is in the panel`);
  }
});

test('robot screens: smug is a half-lidded glance, not the tired dots', () => {
  assert.equal(eyeGlyph(EMOTIONS.smug!, false), 'halflid');
  assert.equal(eyeGlyph(EMOTIONS.tired!, false), 'dots');
});
