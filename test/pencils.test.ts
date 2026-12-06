import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedOf } from '../src/core/prng.ts';
import { buildCharacter, MIA, REX, VIEW_NAMES, blend, composePose, EMOTIONS, resolveYaw, withFace, CAT_POSE_NAMES, DEFAULT_CAT, DEFAULT_ROBOT, eyeGlyph } from '../src/pencils/index.ts';
import type { BuildOptions, CharacterSpec } from '../src/pencils/index.ts';

const ids = (spec: CharacterSpec, o: BuildOptions) => buildCharacter(spec, o).prims.map((p) => p.id!);
const has = (list: string[], id: string) => list.includes(id);
const swapLR = (id: string) => id.replace(/\.(L|R)(?=\.|$)/g, (_, s: string) => (s === 'L' ? '.R' : '.L'));

test('determinism: same input, same output', () => {
  for (const spec of [MIA, REX])
    for (const view of VIEW_NAMES) {
      const o: BuildOptions = { view, poses: ['sitting', 'pointing'], target: [80, -90], emotions: [['smug', 0.6], ['tired', 0.4]] };
      assert.deepEqual(buildCharacter(spec, o), buildCharacter(spec, o));
    }
});

test('every prim has a stable id and seed', () => {
  const { prims } = buildCharacter(MIA, { view: 'facing left' });
  for (const p of prims) {
    assert.ok(p.id?.startsWith('mia.'), p.id);
    assert.equal(p.seed, seedOf('mia', p.id!.slice(4)));
  }
  assert.ok(prims.some((p) => p.id === 'mia.hair.bun'));
});

test('prims are sorted back to front', () => {
  const { prims } = buildCharacter(REX, { view: 'back right', poses: ['waving'] });
  for (let i = 1; i < prims.length; i++) assert.ok(prims[i]!.depth! >= prims[i - 1]!.depth!);
});

test('mirror symmetry: left views are right views mirrored', () => {
  const pairs = [['facing right', 'facing left'], ['profile right', 'profile left'], ['back right', 'back left']] as const;
  for (const spec of [MIA, REX])
    for (const [r, l] of pairs) {
      const opts: BuildOptions = { poses: ['pointing'], target: [90, -100], emotions: [['smug', 1]] };
      const a = buildCharacter(spec, { ...opts, view: r });
      const b = buildCharacter(spec, { ...opts, view: l, target: [-90, -100] });
      assert.equal(a.prims.length, b.prims.length);
      a.prims.forEach((p, i) => {
        const q = b.prims[i]!;
        assert.equal(swapLR(p.id!), q.id);
        p.pts.forEach(([x, y], j) => {
          assert.ok(Math.abs(x + q.pts[j]![0]) < 1e-6 && Math.abs(y - q.pts[j]![1]) < 1e-6, `${p.id} point ${j}`);
        });
      });
      assert.ok(Math.abs(a.anchors.mouth[0] + b.anchors.mouth[0]) < 1e-6);
    }
});

test('features hidden or visible per view', () => {
  const front = ids(MIA, { view: 'front' });
  for (const id of ['mia.face.eye.L', 'mia.face.eye.R', 'mia.face.mouth', 'mia.glasses.lens.L', 'mia.glasses.lens.R', 'mia.face.nose'])
    assert.ok(has(front, id), id);

  const prof = ids(MIA, { view: 'profile right' });
  assert.equal(prof.filter((i) => i.startsWith('mia.face.eye.')).length, 1, 'one eye in profile');
  assert.ok(!has(prof, 'mia.face.nose'), 'nose is part of the outline in profile');
  assert.ok(has(prof, 'mia.face.mouth'));
  assert.equal(prof.filter((i) => i.startsWith('mia.glasses.lens')).length, 1);
  assert.ok(buildCharacter(MIA, { view: 'profile right' }).anchors.mouthVisible);

  for (const view of ['back', 'back right', 'back left'] as const) {
    const b = buildCharacter(MIA, { view });
    const list = b.prims.map((p) => p.id!);
    assert.ok(!list.some((i) => i.startsWith('mia.face.eye') || i.startsWith('mia.glasses') || i === 'mia.face.mouth'), view);
    assert.equal(b.anchors.mouthVisible, false);
    assert.ok(has(list, 'mia.hair.bun') && has(list, 'mia.hair.cap'));
  }
  assert.equal(buildCharacter(MIA, { view: 'back' }).anchors.faceBox, null);
  assert.ok(has(ids(REX, { view: 'back' }), 'rex.hood'));
  assert.ok(has(ids(REX, { view: 'front' }), 'rex.beard'));
});

test('draw order: far arm behind torso, near arm over it; bun behind head from the front, over it from the back', () => {
  const at = (list: string[], id: string) => list.indexOf(id);
  const r = ids(MIA, { view: 'facing right' }); // +x (L) side turns away
  assert.ok(at(r, 'mia.arm.L') < at(r, 'mia.torso') && at(r, 'mia.torso') < at(r, 'mia.arm.R'));
  const l = ids(MIA, { view: 'facing left' });
  assert.ok(at(l, 'mia.arm.R') < at(l, 'mia.torso') && at(l, 'mia.torso') < at(l, 'mia.arm.L'));
  const f = ids(MIA, { view: 'front' });
  assert.ok(at(f, 'mia.hair.bun') < at(f, 'mia.head'));
  const b = ids(MIA, { view: 'back' });
  assert.ok(at(b, 'mia.hair.bun') > at(b, 'mia.hair.cap') && at(b, 'mia.hair.cap') > at(b, 'mia.head'));
  const rb = ids(REX, { view: 'back' });
  assert.ok(at(rb, 'rex.hood') > at(rb, 'rex.torso'));
  const rf = ids(REX, { view: 'front' });
  assert.ok(at(rf, 'rex.hood') < at(rf, 'rex.torso'));
});

test('pose composition is order-independent', () => {
  const sets = [
    ['sitting', 'slumped', 'pointing'],
    ['standing', 'arms crossed', 'slumped'],
    ['sitting', 'shrugging'],
  ];
  for (const s of sets) {
    const a = buildCharacter(MIA, { poses: s, view: 'facing right', target: [60, -80] });
    const b = buildCharacter(MIA, { poses: [...s].reverse(), view: 'facing right', target: [60, -80] });
    assert.deepEqual(a, b, s.join(', '));
  }
  const p = composePose(['slumped', 'sitting']);
  assert.equal(p.support, 'sit');
  assert.ok(p.add['spine.lean'] > 0);
  // slumped never writes arms: sitting arms stay in the lap
  assert.deepEqual(p.limbs['forelimb.primary'], composePose(['sitting']).limbs['forelimb.primary']);
});

test('unknown names throw with valid names and the closest suggestion', () => {
  assert.throws(() => buildCharacter(MIA, { poses: ['sittin'] }), (e: unknown) => /Did you mean "sitting"/.test((e as Error).message) && /standing/.test((e as Error).message));
  assert.throws(() => buildCharacter(MIA, { poses: ['arms crosed'] }), /Did you mean "arms crossed"/);
  assert.throws(() => buildCharacter(MIA, { emotions: [['horified', 1]] }), (e: unknown) => /Did you mean "horrified"/.test((e as Error).message) && /joyful/.test((e as Error).message));
  assert.throws(() => buildCharacter(MIA, { poses: ['sitting', 'standing'] }), /base poses/);
  assert.throws(() => buildCharacter(MIA, { poses: ['pointing', 'waving'] }), /both move forelimb.primary/);
  assert.throws(() => buildCharacter({ ...MIA, parts: [{ kind: 'hair.bunn' }] }), /Did you mean "hair.bun"/);
});

test('auto-facing: 3/4 toward the target when no view is given; explicit view wins', () => {
  assert.equal(resolveYaw({ target: [50, -80] }), 45);
  assert.equal(resolveYaw({ target: [-50, -80] }), -45);
  assert.equal(resolveYaw({ lookAt: [-50, -80] }), -45);
  assert.equal(resolveYaw({}), 0);
  assert.equal(resolveYaw({ view: 'back', target: [50, -80] }), 180);
  const auto = buildCharacter(REX, { poses: ['sitting', 'pointing'], target: [-120, -60] });
  const explicit = buildCharacter(REX, { poses: ['sitting', 'pointing'], target: [-120, -60], view: 'facing left' });
  assert.deepEqual(auto, explicit);
  // the pointing hand ends up on the target's side
  const finger = auto.prims.find((p) => p.id?.endsWith('.finger'))!;
  assert.ok(Math.min(...finger.pts.map((q) => q[0])) < -40);
});

test('head yaw is limited to +-90 and lookAt turns the head', () => {
  assert.deepEqual(buildCharacter(MIA, { headYaw: 150 }), buildCharacter(MIA, { headYaw: 90 }));
  const front = buildCharacter(MIA, { view: 'front' }).anchors.mouth;
  const look = buildCharacter(MIA, { view: 'front', lookAt: [200, -100] }).anchors.mouth;
  assert.ok(look[0] > front[0] + 5);
});

test('blend matches the prototype: weights below 1 top up with neutral', () => {
  const b = blend([['tired', 0.8]]);
  for (const k of Object.keys(b) as (keyof typeof b)[]) assert.ok(Math.abs(b[k] - (0.8 * EMOTIONS.tired![k] + 0.2 * EMOTIONS.neutral![k])) < 1e-12);
  for (const n of ['worried', 'annoyed', 'surprised']) assert.ok(EMOTIONS[n]);
});

test('sitting puts the hips at the seat; Mia is shorter than Rex', () => {
  const mia = buildCharacter(MIA, {});
  const rex = buildCharacter(REX, {});
  assert.ok(mia.anchors.headTop[1] > rex.anchors.headTop[1]);
  assert.ok(mia.anchors.head.r >= rex.anchors.head.r, 'Mia has the bigger head');
  const sit = buildCharacter(MIA, { poses: ['sitting'], seatY: -40 });
  const leg = sit.prims.find((p) => p.id === 'mia.leg.L')!;
  const top = Math.min(...leg.pts.map((q) => q[1]));
  assert.ok(top > -52 && top < -40, `hip near the seat: ${top}`);
});

test('face overrides set clamped values on top of the blend', () => {
  const p = withFace(blend([['neutral', 1]]), { blush: 0.8, wide: 3, nope: 1 });
  assert.equal(p.blush, 0.8);
  assert.equal(p.wide, 1);
  const plain = buildCharacter(MIA, {}).prims.map((q) => q.id);
  const blushed = buildCharacter(MIA, { face: { blush: 0.8 } }).prims.map((q) => q.id);
  assert.ok(!plain.some((id) => id?.includes('blush')) && blushed.some((id) => id?.includes('blush')));
});

test('brows draw over the hair cap so a fringe never hides them', () => {
  for (const spec of [MIA, REX]) {
    const ids = buildCharacter(spec, { view: 'facing right', emotions: [['horrified', 1]] }).prims.map((q) => q.id!);
    const cap = ids.indexOf(`${spec.id}.hair.cap`);
    const brow = ids.findIndex((id) => id.includes('face.brow'));
    assert.ok(cap >= 0 && brow > cap, `${spec.id}: brow after hair`);
  }
});

test('horrified mixed with amused gives a teeth grimace, not a smile', () => {
  const ids = buildCharacter(MIA, { view: 'facing right', emotions: [['horrified', 0.6], ['amused', 0.4]] }).prims.map((q) => q.id!);
  assert.ok(ids.includes('mia.face.teeth'));
  assert.ok(!ids.includes('mia.face.tongue'));
});

test('arms crossed in profile: the far hand stays in front of the back', () => {
  for (const spec of [MIA, REX])
    for (const view of ['profile right', 'profile left'] as const) {
      const b = buildCharacter(spec, { poses: ['arms crossed'], view });
      const torso = b.prims.find((p) => p.id === `${spec.id}.torso`)!;
      const xs = torso.pts.map((p) => p[0]);
      const back = view === 'profile right' ? Math.min(...xs) : Math.max(...xs);
      for (const h of b.prims.filter((p) => /\.hand\.[LR]$/.test(p.id ?? ''))) {
        const hx = h.pts.reduce((s, p) => s + p[0], 0) / h.pts.length;
        const behind = view === 'profile right' ? hx < back + 2 : hx > back - 2;
        assert.ok(!behind, `${spec.id} ${view}: ${h.id} at ${hx.toFixed(1)}, back edge ${back.toFixed(1)}`);
      }
    }
});

// ---- milestone 4: expressions, poses, parts, cast

import { CAST, PARTS, POSES, specFromShorthand } from '../src/pencils/index.ts';

const NEW_POSES = [['running'], ['standing', 'crouched'], ['standing', 'leaning'], ['facepalm'], ['typing'], ['thinking'], ['hands on hips']];
const bbox = (pts: [number, number][]) => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

test('new poses build in all 8 views and with a head turn, compose with emotions, and mirror', () => {
  for (const poses of NEW_POSES) {
    for (const view of VIEW_NAMES)
      for (const headYaw of [0, 40]) {
        const b = buildCharacter(REX, { poses, view, headYaw, emotions: [['horrified', 0.7], ['worried', 0.3]] });
        for (const p of b.prims) for (const q of p.pts) assert.ok(Number.isFinite(q[0]) && Number.isFinite(q[1]), `${poses} ${view} ${p.id}`);
      }
    const a = buildCharacter(MIA, { poses, view: 'facing right', emotions: [['sad', 1]] });
    const m = buildCharacter(MIA, { poses, view: 'facing left', emotions: [['sad', 1]] });
    a.prims.forEach((p, i) => assert.ok(Math.abs(p.pts[0]![0] + m.prims[i]!.pts[0]![0]) < 1e-6, `${poses} mirror ${p.id}`));
  }
});

test('reach gestures put the hand where they say', () => {
  for (const view of ['front', 'facing right', 'profile right'] as const) {
    const fp = buildCharacter(MIA, { poses: ['facepalm'], view });
    const hand = fp.prims.find((p) => /\.hand\.[LR]$/.test(p.id!) && bbox(p.pts as [number, number][]).y0 < fp.anchors.head.cy)!;
    assert.ok(hand, `${view}: a hand at the face`);
    const hb = bbox(hand.pts as [number, number][]);
    assert.ok(Math.abs((hb.y0 + hb.y1) / 2 - fp.anchors.head.cy) < fp.anchors.head.r * 0.8, `${view}: hand at eye height`);
    // drawn over the head, not hidden behind it
    const ids = fp.prims.map((p) => p.id);
    assert.ok(ids.indexOf(hand.id) > ids.indexOf('mia.head'), `${view}: hand over the head`);
  }
  const hips = buildCharacter(REX, { poses: ['hands on hips'], view: 'front' });
  const torso = bbox(hips.prims.find((p) => p.id === 'rex.torso')!.pts as [number, number][]);
  for (const h of hips.prims.filter((p) => /\.hand\.[LR]$/.test(p.id!))) {
    const b = bbox(h.pts as [number, number][]);
    assert.ok(b.y1 > torso.y1 - 25 && b.y0 < torso.y1, 'hands at the hips');
  }
  // typing sits when no base is given
  assert.equal(composePose(['typing']).support, 'sit');
  assert.equal(composePose(['standing', 'typing']).support, 'stand');
  // crouching lowers the head
  assert.ok(buildCharacter(MIA, { poses: ['standing', 'crouched'] }).anchors.head.cy > buildCharacter(MIA, {}).anchors.head.cy + 10);
  for (const n of ['running', 'crouched', 'leaning', 'facepalm', 'typing', 'thinking', 'hands on hips']) assert.ok(POSES[n], n);
});

test('arms raised in profile stay clear of the chin', () => {
  for (const spec of [MIA, REX, CAST.kenji!, CAST.sam!]) {
    const b = buildCharacter(spec, { poses: ['arms raised'], view: 'profile right' });
    const head = b.prims.find((q) => q.id === `${spec.id}.head`)!.pts;
    const { cx } = b.anchors.head;
    const inside = (x: number, y: number) => {
      let c = false;
      for (let i = 0, j = head.length - 1; i < head.length; j = i++) {
        const [xi, yi] = head[i]!;
        const [xj, yj] = head[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    for (const p of b.prims.filter((q) => /\.(arm|hand)\.[LR]$/.test(q.id!)))
      for (const [x, y] of p.pts) {
        // nothing of the arm inside the face half of the head outline (chin, mouth, nose)
        assert.ok(!(x > cx && inside(x, y)), `${spec.id}: ${p.id} at ${x.toFixed(1)},${y.toFixed(1)}`);
      }
  }
});

test('expressions are distinct, and horrified is unmistakable', () => {
  const sig = ['annoyed', 'worried', 'surprised', 'smug', 'horrified', 'scared', 'sad', 'embarrassed', 'curious'];
  for (let i = 0; i < sig.length; i++)
    for (let j = i + 1; j < sig.length; j++) {
      const a = EMOTIONS[sig[i]!]!;
      const b = EMOTIONS[sig[j]!]!;
      const d = Math.hypot(...(Object.keys(a) as (keyof typeof a)[]).map((k) => a[k] - b[k]));
      assert.ok(d > 0.6, `${sig[i]} vs ${sig[j]}: ${d.toFixed(2)}`);
    }
  const area = (id: string, o: BuildOptions) => {
    const p = buildCharacter(MIA, o).prims.find((q) => q.id === id)!;
    const b = bbox(p.pts as [number, number][]);
    return (b.x1 - b.x0) * (b.y1 - b.y0);
  };
  const h: BuildOptions = { view: 'front', emotions: [['horrified', 1]] };
  const s: BuildOptions = { view: 'front', emotions: [['surprised', 1]] };
  assert.ok(area('mia.face.pupil.L', h) < area('mia.face.pupil.L', s) * 0.8, 'tiny pupils');
  assert.ok(area('mia.face.eye.L', h) > area('mia.face.eye.L', s), 'wider eyes');
  assert.ok(area('mia.face.mouth', h) > area('mia.face.mouth', s), 'bigger mouth');
  const ids = buildCharacter(REX, { ...h, poses: ['sitting', 'slumped'], emotions: [['horrified', 0.7], ['worried', 0.3]] }).prims.map((p) => p.id);
  assert.ok(ids.includes('rex.face.sweat.0') && ids.includes('rex.face.crease'), 'sweat and a worry crease at 0.7 / 0.3');
  // annoyed gets furrow lines between the brows
  assert.ok(buildCharacter(MIA, { view: 'front', emotions: [['annoyed', 1]] }).prims.some((p) => p.id === 'mia.face.furrow.L'));
});

test("a moustache never covers the open mouth (front and profile)", () => {
  for (const spec of [REX, CAST.diego!])
    for (const view of ['front', 'facing right', 'profile right'] as const)
      for (const emo of ['horrified', 'surprised', 'joyful']) {
        const b = buildCharacter(spec, { view, emotions: [[emo, 1]] });
        const mouth = b.prims.find((p) => p.id === `${spec.id}.face.mouth`)!;
        const mo = b.prims.find((p) => /mustache|moustache/.test(p.id!))!;
        const top = bbox(mouth.pts as [number, number][]).y0;
        // the moustache's lowest point sits at or above the middle of the mouth
        const ys = mo.pts.map((q) => q[1]);
        assert.ok(Math.max(...ys) < top + 0.5 * (bbox(mouth.pts as [number, number][]).y1 - top), `${spec.id} ${view} ${emo}`);
      }
});

test('every part draws in all 8 views; coverings hide what they cover', () => {
  for (const kind of Object.keys(PARTS))
    for (const view of VIEW_NAMES) {
      const spec: CharacterSpec = { id: 't', colors: { skin: 'skin-tan' }, parts: [{ kind }] };
      const b = buildCharacter(spec, { view, poses: ['sitting'] });
      assert.ok(b.prims.length > 10, `${kind} ${view}`);
    }
  const hij = buildCharacter({ id: 'n', colors: {}, parts: [{ kind: 'hair.long' }, { kind: 'hijab' }] }, { view: 'facing right' }).prims.map((p) => p.id!);
  assert.ok(hij.includes('n.hijab') && hij.includes('n.hijab.drape'));
  assert.ok(!hij.some((id) => id.startsWith('n.hair') || id.startsWith('n.ear')), 'no hair or ears under a hijab');
  // long hair hangs behind the body from the front and over the back from behind
  const front = buildCharacter(CAST.amara!, { view: 'front' }).prims.map((p) => p.id);
  assert.ok(front.indexOf('amara.hair.long') < front.indexOf('amara.torso'));
  const back = buildCharacter(CAST.amara!, { view: 'back' }).prims.map((p) => p.id);
  assert.ok(back.indexOf('amara.hair.long') > back.indexOf('amara.torso'));
  // short sleeves show skin; skirts and dresses show legs
  const sam = buildCharacter(CAST.sam!, {}).prims;
  assert.equal(sam.find((p) => p.id === 'sam.arm.L')!.role, 'skin-light');
  assert.ok(sam.some((p) => p.id === 'sam.sleeve.L'));
  assert.equal(buildCharacter(CAST.amara!, {}).prims.find((p) => p.id === 'amara.leg.L')!.role, 'skin-deep');
});

test('the cast: everyone builds in every view; deep tones get catchlights and tinted ears', () => {
  for (const [id, spec] of Object.entries(CAST))
    for (const view of VIEW_NAMES) assert.ok(buildCharacter(spec, { view }).prims.every((p) => p.id!.startsWith(`${id}.`)));
  assert.ok(Object.keys(CAST).length >= 8);
  const amara = buildCharacter(CAST.amara!, { view: 'front' }).prims;
  assert.ok(amara.some((p) => p.id === 'amara.face.eye.L.light'));
  assert.ok(!buildCharacter(MIA, { view: 'front' }).prims.some((p) => p.id?.endsWith('.light')));
  const grace = buildCharacter(CAST.grace!, { view: 'facing right' }).prims;
  assert.ok(grace.filter((p) => /^grace\.ear\.[LR]$/.test(p.id!)).every((p) => p.role === 'skin-deep'));
});

test('shorthand: skin tones, hair types, coverings, clothes and builds', () => {
  const r = specFromShorthand('ana', [['deep', 'skin'], ['long', 'wavy', 'black', 'hair'], ['red', 'skirt'], ['cardigan'], ['tall'], ['plus-size']]);
  assert.equal(r.kind, 'figure');
  if (r.kind !== 'figure') return;
  assert.deepEqual(r.warnings, []);
  assert.equal(r.spec.colors.skin, 'skin-deep');
  assert.equal(r.spec.colors.hair, 'hair-black');
  assert.deepEqual(r.spec.parts!.map((p) => p.kind), ['hair.wavy', 'skirt', 'cardigan']);
  assert.equal(r.spec.colors.bottom, 'red');
  assert.ok(typeof r.spec.build === 'object' && r.spec.build.base === 'tall' && r.spec.build.belly === 1);
  const o = specFromShorthand('oma', [['short'], ['elderly'], ['bun'], ['olive', 'skin'], ['navy', 'hijab']]);
  if (o.kind === 'figure') {
    assert.equal(o.spec.colors.hair, 'hair-grey', 'elderly goes grey by default');
    assert.ok(typeof o.spec.build === 'object' && (o.spec.build.stoop ?? 0) > 0);
    assert.deepEqual(o.spec.parts!.find((p) => p.kind === 'hijab')!.params, { color: 'navy' });
  }
  for (const words of [['afro'], ['coily', 'puffs'], ['box', 'braids'], ['locs'], ['fade'], ['buzz', 'cut'], ['pixie'], ['curly', 'bob'], ['bob'], ['ponytail'], ['balding'], ['turban'], ['headwrap'], ['beanie'], ['headphones'], ['blazer'], ['t-shirt'], ['dress'], ['tie'], ['slim'], ['broad']]) {
    const x = specFromShorthand('x', [words]);
    assert.deepEqual(x.warnings, [], words.join(' '));
  }
});

test('hair, beards and moustaches use natural hair colours, never the spot colour', () => {
  const hairOf = (items: string[][]) => {
    const r = specFromShorthand('h', items);
    assert.equal(r.kind, 'figure');
    return r.kind === 'figure' ? r : undefined!;
  };
  const cases: [string[][], string][] = [
    [[['black', 'hair']], 'hair-black'],
    [[['short', 'dark', 'hair']], 'hair-dark-brown'],
    [[['dark', 'brown', 'bob']], 'hair-dark-brown'],
    [[['brown', 'hair']], 'hair-brown'],
    [[['blonde']], 'hair-blonde'],
    [[['bob'], ['blonde']], 'hair-blonde'],
    [[['red', 'hair']], 'hair-auburn'],
    [[['ginger']], 'hair-auburn'],
    [[['grey', 'hair']], 'hair-grey'],
    [[['white', 'hair']], 'hair-white'],
    [[['pink', 'hair']], 'hair-pink'],
    [[['blue', 'locs']], 'hair-blue'],
    [[['purple', 'hair']], 'hair-purple'],
    [[['locs'], ['palette', 'red']], 'hair-brown'],
  ];
  for (const [items, role] of cases) assert.equal(hairOf(items).spec.colors.hair, role, items.map((w) => w.join(' ')).join(', '));
  // the cast: sam starts auburn and keeps it under new hair types; the spot colour stays on clothes
  const sam = specFromShorthand('sam', [['tall'], ['locs'], ['palette', 'mustard']]);
  assert.ok(sam.kind === 'figure' && sam.spec.colors.hair === 'hair-auburn' && sam.spec.colors.top === 'mustard');
  for (const spec of Object.values(CAST)) assert.match(spec.colors.hair ?? '', /^hair-(black|dark-brown|brown|auburn|blonde|grey|white)$/, spec.id);
  // a beard can have its own colour; otherwise it follows the hair
  const b = hairOf([['black', 'hair'], ['grey', 'beard']]);
  assert.deepEqual(b.spec.parts!.find((p) => p.kind === 'beard.scruffy')!.params, { color: 'hair-grey' });
  const beard = buildCharacter(b.spec).prims.find((p) => p.id === 'h.beard')!;
  assert.equal(beard.role, 'hair-grey');
  const rex = buildCharacter(CAST.rex!).prims;
  assert.ok(rex.filter((p) => /^rex\.(hair|beard)/.test(p.id!) && p.kind === 'shape').every((p) => p.role === 'hair-dark-brown'));
  // a spot/clothing colour word on hair warns instead of tinting it
  const t = specFromShorthand('t', [['teal', 'hair']]);
  assert.ok(t.warnings.some((w) => /not a hair colour/.test(w)));
  // older specs that name clothing roles for hair get the natural colour
  const old = buildCharacter({ id: 'o', colors: { hair: 'dark' }, parts: [{ kind: 'hair.bob' }] }).prims;
  assert.ok(old.filter((p) => p.id!.startsWith('o.hair') && p.kind === 'shape').every((p) => p.role === 'hair-black'));
});

// ---------------------------------------------------------------- milestone 7: holding, cats, robots

const PIP: CharacterSpec = { id: 'pip', rig: 'cat', colors: {}, cat: { ...DEFAULT_CAT, fur: 'mustard', pattern: 'tabby', stripe: 'hair-auburn' } };
const BOLT: CharacterSpec = { id: 'bolt', rig: 'robot', build: 'tall', colors: { top: 'teal', accent: 'red' }, robot: { ...DEFAULT_ROBOT, eyes: 'visor' } };
const BOLT_WHEELS: CharacterSpec = { ...BOLT, id: 'bot', robot: { ...DEFAULT_ROBOT, head: 'round', wheels: true } };

test('holding: the forearm comes forward at chest height; one or two hands, every view', () => {
  for (const view of VIEW_NAMES) {
    const one = buildCharacter(MIA, { view, poses: ['standing', 'holding'], hold: 1 });
    assert.equal(one.anchors.holdOrder?.length, 1, view);
    const two = buildCharacter(MIA, { view, poses: ['standing'], hold: 2 });
    assert.equal(two.anchors.holdOrder?.length, 2, view);
    // held hands sit between the shoulders and the hips
    const hand = (id: string) => {
      const ps = two.prims.filter((p) => p.id === id || p.id?.startsWith(id + '.'));
      return Math.max(...ps.flatMap((p) => p.pts.map((q) => q[1])));
    };
    for (const h of two.anchors.holdOrder!) assert.ok(hand(h) < -20 && hand(h) > two.anchors.headTop[1], `${view} ${h}`);
  }
  // an explicit gesture keeps its arm: pointing + holding puts the prop in the other hand
  const p = buildCharacter(REX, { view: 'facing right', poses: ['standing', 'pointing'], target: [90, -100], hold: 1 });
  assert.equal(p.anchors.holdOrder?.length, 1);
});

test('cats and robots: deterministic, stable ids, sorted, in every view', () => {
  for (const spec of [PIP, BOLT, BOLT_WHEELS])
    for (const view of VIEW_NAMES) {
      const o: BuildOptions = { view, poses: spec.rig === 'cat' ? ['sitting', 'tail up'] : ['standing', 'waving'], emotions: [['curious', 1]] };
      const a = buildCharacter(spec, o);
      assert.deepEqual(a, buildCharacter(spec, o));
      assert.ok(a.prims.length > 10, `${spec.id} ${view}`);
      for (const p of a.prims) {
        assert.ok(p.id?.startsWith(spec.id + '.'), p.id);
        for (const [x, y] of p.pts) assert.ok(Number.isFinite(x) && Number.isFinite(y), p.id);
      }
      for (let i = 1; i < a.prims.length; i++) assert.ok(a.prims[i]!.depth! >= a.prims[i - 1]!.depth!);
    }
});

test('cats and robots: left views are right views mirrored', () => {
  const pairs = [['facing right', 'facing left'], ['profile right', 'profile left'], ['back right', 'back left']] as const;
  for (const spec of [PIP, BOLT])
    for (const [r, l] of pairs) {
      const a = buildCharacter(spec, { view: r, poses: spec.rig === 'cat' ? ['walking'] : ['standing'], emotions: [['unimpressed', 1]] });
      const b = buildCharacter(spec, { view: l, poses: spec.rig === 'cat' ? ['walking'] : ['standing'], emotions: [['unimpressed', 1]] });
      assert.equal(a.prims.length, b.prims.length, `${spec.id} ${r}`);
      a.prims.forEach((p, i) => {
        const q = b.prims[i]!;
        assert.equal(swapLR(p.id!), q.id);
        p.pts.forEach(([x, y], j) => assert.ok(Math.abs(x + q.pts[j]![0]) < 1e-6 && Math.abs(y - q.pts[j]![1]) < 1e-6, `${p.id} ${j}`));
      });
    }
});

test('cat: every pose and emotion builds; faces show from the front and in profile, not from the back', () => {
  for (const pose of CAT_POSE_NAMES)
    for (const view of VIEW_NAMES) buildCharacter(PIP, { view, poses: pose === 'tail up' ? ['standing', pose] : [pose] });
  for (const e of Object.keys(EMOTIONS)) buildCharacter(PIP, { view: 'facing right', poses: ['sitting'], emotions: [[e, 1]] });
  const eyes = (view: BuildOptions['view']) => ids(PIP, { view, poses: ['sitting'] }).filter((i) => i.includes('eye')).length;
  assert.ok(eyes('front') > 0 && eyes('profile right') > 0);
  assert.equal(eyes('back'), 0);
  // loaf sits lower than sitting; human hand gestures that a cat can't do throw with a suggestion
  const top = (poses: string[]) => buildCharacter(PIP, { view: 'profile right', poses }).anchors.headTop[1];
  assert.ok(top(['loaf']) > top(['sitting']));
  assert.throws(() => buildCharacter(PIP, { poses: ['arms crossed'] }), /cat/);
});

test('cat words: coats, patterns and builds change the drawing', () => {
  const look = (o: Partial<typeof DEFAULT_CAT>): CharacterSpec => ({ ...PIP, cat: { ...DEFAULT_CAT, ...o } });
  const width = (s: CharacterSpec) => {
    // the fur outline only (whiskers stick out the same on every cat)
    const xs = buildCharacter(s, { view: 'front', poses: ['sitting'] }).prims.filter((p) => p.role === s.cat!.fur).flatMap((p) => p.pts.map((q) => q[0]));
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(width(look({ chonky: true })) > width(look({})) * 1.15);
  assert.ok(width(look({ kitten: true })) < width(look({})));
  const roles = (s: CharacterSpec) => new Set(buildCharacter(s, { view: 'facing right', poses: ['sitting'] }).prims.map((p) => p.role));
  assert.ok(roles(look({ pattern: 'tuxedo', fur: 'hair-black' })).has('white'));
});

test('robot: screen glyphs per emotion, a spinner for thinking, legs or a wheel base', () => {
  assert.equal(eyeGlyph(EMOTIONS.joyful!, false), 'happy');
  assert.equal(eyeGlyph(EMOTIONS.horrified!, false), 'x');
  assert.equal(eyeGlyph(EMOTIONS.neutral!, true), 'spinner');
  const legs = ids(BOLT, { view: 'front', poses: ['standing'] });
  const wheels = ids(BOLT_WHEELS, { view: 'front', poses: ['standing'] });
  assert.ok(legs.some((i) => i.includes('leg')));
  assert.ok(!wheels.some((i) => i.includes('leg.')) && wheels.some((i) => i.includes('wheel') || i.includes('tread')));
  // human poses and holding work on the robot
  for (const pose of ['pointing', 'sitting', 'arms crossed', 'thinking', 'crouched'])
    buildCharacter(BOLT, { view: 'facing right', poses: pose === 'pointing' || pose === 'thinking' || pose === 'arms crossed' ? ['standing', pose] : [pose], target: [80, -100] });
  assert.equal(buildCharacter(BOLT, { view: 'profile right', poses: ['standing'], hold: 2 }).anchors.holdOrder?.length, 2);
});
