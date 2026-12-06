import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedOf } from '../src/core/prng.ts';
import { buildCharacter, MIA, REX, VIEW_NAMES, blend, composePose, EMOTIONS, resolveYaw, withFace } from '../src/pencils/index.ts';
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
