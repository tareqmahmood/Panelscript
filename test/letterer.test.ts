import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Pt } from '../src/core/geom.ts';
import type { Prim } from '../src/core/prim.ts';
import { resolveStyle } from '../src/inker/index.ts';
import { FONT_DATA } from '../src/letterer/font-data.ts';
import type { BalloonRequest, LetterInput, LetterOutput, Speaker } from '../src/letterer/index.ts';
import { letter } from '../src/letterer/index.ts';
import { metrics, raggedness, shapeWords, wrapCandidates } from '../src/letterer/text.ts';
import { sfxLook } from '../src/letterer/sfx.ts';

function spk(id: string, x: number, y: number, r = 26, back = false): Speaker {
  return {
    id,
    mouth: [x, y + r * 0.45] as Pt,
    mouthVisible: !back,
    headTop: [x, y - r] as Pt,
    faceBox: back ? null : { x: x - r, y: y - r, w: 2 * r, h: 2 * r },
  };
}

interface Case { w: number; h: number; speakers: Speaker[]; reqs: Omit<BalloonRequest, 'order'>[] }

const CASES: Record<string, Case> = {
  two: {
    w: 480, h: 260, speakers: [spk('mia', 150, 150, 28), spk('rex', 330, 128, 30)],
    reqs: [{ kind: 'speech', who: 'mia', text: 'Another Monday.' }, { kind: 'speech', who: 'rex', text: "It's Sunday." }],
  },
  three: {
    w: 640, h: 300, speakers: [spk('mia', 120, 190), spk('rex', 320, 170, 28), spk('pip', 520, 200, 24)],
    reqs: [
      { kind: 'speech', who: 'mia', text: 'Has anyone seen the remote? I swear I left it right here.' },
      { kind: 'thought', who: 'rex', text: 'Not my problem.' },
      { kind: 'whisper', who: 'pip', text: 'It is in the fridge.' },
    ],
  },
  kinds: {
    w: 560, h: 320, speakers: [spk('mia', 140, 220), spk('rex', 420, 210, 30, true)],
    reqs: [
      { kind: 'caption', text: 'Later...' },
      { kind: 'shout', who: 'mia', text: 'Hey!' },
      { kind: 'speech', who: 'rex', text: "Don't turn around." },
      { kind: 'sfx', text: 'Bonk' },
    ],
  },
  linked: {
    w: 480, h: 300, speakers: [spk('mia', 330, 200, 30)],
    reqs: [{ kind: 'speech', who: 'mia', text: 'Okay.' }, { kind: 'speech', who: 'mia', text: 'This is fine. Everything is fine.' }],
  },
};

function run(c: Case, style = 'hybrid', seed = 3): LetterOutput {
  const input: LetterInput = {
    requests: c.reqs.map((r, order) => ({ ...r, order, loc: { line: order + 1, col: 1 } })),
    speakers: Object.fromEntries(c.speakers.map((s) => [s.id, s])),
    panel: { w: c.w, h: c.h },
    style: resolveStyle(style),
    seed,
  };
  return letter(input);
}

const bodyOf = (out: LetterOutput, order: number): Prim => {
  const p = out.prims.find((q) => q.id?.startsWith(`letter.${order}.`) && !/\.(dash|bubble|link)/.test(q.id));
  assert.ok(p, `no balloon prim for order ${order}`);
  return p!;
};
const top = (p: Prim): number => Math.min(...p.pts.map((q) => q[1]));

test('letterer is deterministic', () => {
  for (const c of Object.values(CASES)) {
    assert.equal(JSON.stringify(run(c)), JSON.stringify(run(c)));
  }
});

test('balloons and tails never cover a face box in the generated cases', () => {
  for (const [name, c] of Object.entries(CASES)) {
    for (const style of ['hybrid', 'clean', 'bold']) {
      const out = run(c, style);
      assert.deepEqual(out.warnings.filter((w) => w.includes('no clear spot')), [], `${name}/${style}`);
      for (const p of out.prims) {
        for (const s of c.speakers) {
          const b = s.faceBox;
          if (!b) continue;
          const inside = p.pts.some(([x, y]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
          assert.ok(!inside, `${name}/${style}: ${p.id} covers ${s.id}'s face`);
        }
      }
    }
  }
});

test('balloons stay inside the panel', () => {
  for (const [name, c] of Object.entries(CASES)) {
    const out = run(c);
    for (const p of out.prims) {
      for (const [x, y] of p.pts) assert.ok(x >= 0 && y >= 0 && x <= c.w && y <= c.h, `${name}: ${p.id} at ${x},${y}`);
    }
  }
});

test('reading order: an earlier balloon sits higher', () => {
  for (const name of ['two', 'three', 'linked']) {
    const c = CASES[name]!;
    const out = run(c);
    for (let i = 1; i < c.reqs.length; i++) {
      assert.ok(top(bodyOf(out, i - 1)) < top(bodyOf(out, i)), `${name}: balloon ${i - 1} should be above ${i}`);
    }
  }
});

test('every balloon kind renders; linked balloons get a connector and no second tail', () => {
  const out = run(CASES.kinds!);
  assert.ok(out.prims.some((p) => p.id === 'letter.0.caption'));
  assert.ok(out.prims.some((p) => p.id === 'letter.1.shout'));
  assert.ok(out.svg.includes('rotate('), 'sfx is rotated');
  const three = run(CASES.three!);
  assert.ok(three.prims.some((p) => p.id?.includes('.bubble')), 'thought trail');
  assert.ok(three.prims.filter((p) => p.id?.includes('.dash')).length > 10, 'whisper dashes');
  const linked = run(CASES.linked!);
  assert.ok(linked.prims.some((p) => p.id === 'letter.1.link'));
  assert.ok(linked.prims[0]!.id!.startsWith('letter.1.link'), 'connector drawn under the balloons');
});

test('glyphs are paths placed with <use>, defined once', () => {
  const out = run(CASES.two!);
  assert.ok(!out.svg.includes('<text'));
  const ids = out.defs.map((d) => /id="([^"]+)"/.exec(d)![1]!);
  assert.equal(new Set(ids).size, ids.length);
  for (const m of out.svg.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(m[1]!), `missing def ${m[1]}`);
  // 'ANOTHER MONDAY.' repeats N, O and A: fewer defs than uses.
  assert.ok(ids.length < (out.svg.match(/<use/g) ?? []).length);
});

test('upper-case by default, as-written when the style says so; *emphasis* uses bold italic', () => {
  const c: Case = { w: 400, h: 240, speakers: [spk('mia', 200, 170)], reqs: [{ kind: 'speech', who: 'mia', text: 'a *big* deal' }] };
  const up = run(c);
  assert.ok(up.defs.some((d) => d.includes('id="ps-gb41"')), 'A');
  assert.ok(!up.defs.some((d) => d.includes('id="ps-gb61"')), 'no lower-case a');
  assert.ok(up.defs.some((d) => d.includes('id="ps-ge42"')), 'emphasised B');
  const st = resolveStyle({ extends: 'hybrid', type: { case: 'as-written' } });
  const low = letter({ requests: [{ kind: 'speech', who: 'mia', text: 'a deal', order: 0 }], speakers: { mia: spk('mia', 200, 170) }, panel: { w: 400, h: 240 }, style: st, seed: 1 });
  assert.ok(low.defs.some((d) => d.includes('id="ps-gb61"')));
});

test('wrap: long text forms a lozenge (longest lines in the middle)', () => {
  const st = resolveStyle('hybrid');
  const m = metrics(st, 15);
  const words = shapeWords("I've been thinking about it all week and honestly? I still don't know what a Sunday is for.", true);
  const out = run({ w: 320, h: 380, speakers: [spk('mia', 180, 290, 30)], reqs: [{ kind: 'speech', who: 'mia', text: "I've been thinking about it all week and honestly? I still don't know what a Sunday is for." }] });
  // Line widths from the glyph uses: group by y.
  const rows = new Map<number, number[]>();
  for (const u of out.svg.matchAll(/x="(-?\d+)" y="(-?\d+)"/g)) {
    const y = Number(u[2]);
    rows.set(y, [...(rows.get(y) ?? []), Number(u[1])]);
  }
  const widths = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([, xs]) => Math.max(...xs) - Math.min(...xs));
  assert.ok(widths.length >= 3, `lines: ${widths.length}`);
  const mid = Math.max(...widths.slice(1, -1));
  assert.ok(mid >= widths[0]! && mid >= widths[widths.length - 1]!, `widths ${widths.join(',')}`);
  // Every candidate wrap keeps all words, in order.
  for (const lay of wrapCandidates(words, m, 300, ['lozenge', 'rect'])) {
    assert.equal(lay.lines.flatMap((l) => l.words).length, words.length);
  }
});

test('crowded: balloons shrink, the lettering never does; what cannot fit warns with a fix', () => {
  const st = resolveStyle('hybrid');
  const scale = (o: LetterOutput): number[] => [...o.svg.matchAll(/scale\(([\d.]+)\)/g)].map((m) => Number(m[1]));
  const roomy = run(CASES.two!);
  assert.deepEqual(roomy.warnings, []);
  const k0 = st.type.size / FONT_DATA.bold.upm;
  assert.ok(scale(roomy).every((k) => Math.abs(k - k0) < 1e-4), 'normal size when it fits');
  const text = 'This is a very long speech that cannot possibly fit into a tiny panel at the normal lettering size, no matter how the lines wrap.';
  const tiny = run({ w: 230, h: 170, speakers: [spk('mia', 115, 140, 16)], reqs: [{ kind: 'speech', who: 'mia', text }] });
  assert.ok(scale(tiny).every((k) => Math.abs(k - k0) < 1e-4), 'the font is not shrunk');
  assert.ok(tiny.warnings.some((w) => w.includes('line 1:1') && /fix: split the panel/.test(w)), tiny.warnings.join('\n'));
});

test('crowded: four lines from three speakers keep reading order, linking a speaker\'s consecutive lines', () => {
  const c: Case = {
    w: 640, h: 320, speakers: [spk('mia', 110, 230), spk('rex', 320, 220, 28), spk('pip', 530, 235, 24)],
    reqs: [
      { kind: 'speech', who: 'mia', text: 'Who ate the last slice?' },
      { kind: 'speech', who: 'rex', text: 'Not me.' },
      { kind: 'speech', who: 'rex', text: 'I was at the gym. All day.' },
      { kind: 'speech', who: 'pip', text: 'There was pizza?' },
    ],
  };
  for (const style of ['hybrid', 'clean']) {
    const out = run(c, style);
    assert.deepEqual(out.warnings, [], `${style}: ${out.warnings.join('; ')}`);
    assert.ok(out.prims.some((p) => p.id === 'letter.2.link'), `${style}: rex's two lines are linked`);
    const box = (i: number) => {
      const p = bodyOf(out, i);
      const xs = p.pts.map((q) => q[0]);
      return { top: top(p), cx: (Math.min(...xs) + Math.max(...xs)) / 2 };
    };
    // The follow-on sits below or right of the first, never lower-left.
    const a = box(1), b = box(2);
    assert.ok(b.top >= a.top - 0.5, `${style}: follow-on starts no higher`);
    assert.ok(b.cx >= a.cx - 20, `${style}: follow-on is not to the lower left`);
  }
});

test('impossible placement returns the best placement with a warning naming the loc', () => {
  const speakers = [spk('a', 60, 60, 50), spk('b', 160, 60, 50)];
  const out = run({ w: 220, h: 130, speakers, reqs: [{ kind: 'speech', who: 'a', text: 'Hello there, how are you doing today?' }] });
  assert.ok(out.prims.length > 0);
  assert.ok(out.warnings.some((w) => w.includes('line 1:1') && w.includes('no clear spot')), out.warnings.join('\n'));
});

test('font data: every printable ASCII glyph with sane advances; kerning parses', () => {
  for (const key of ['bold', 'emph'] as const) {
    const f = FONT_DATA[key];
    for (let c = 0x20; c < 0x7f; c++) {
      const ch = String.fromCharCode(c);
      const g = f.glyphs[ch]!;
      assert.ok(g, `${key}: missing '${ch}'`);
      assert.ok(g[0] > 0 && g[0] <= f.upm * 1.2, `${key}: advance of '${ch}' = ${g[0]}`);
      if (ch !== ' ') assert.match(g[1], /^M-?\d/, `${key}: path of '${ch}'`);
    }
    for (const ch of '…—–’‘“”¡¿éÑü') assert.ok(f.glyphs[ch], `${key}: missing ${ch}`);
    assert.ok(f.glyphs['M']![0] > f.glyphs['I']![0], 'M wider than I');
    const pairs = f.kern.split(' ');
    assert.ok(pairs.length > 100);
    for (const p of pairs) assert.match(p, /^..-?\d+$/su);
  }
  const size = readFileSync('src/letterer/font-data.ts').length;
  assert.ok(size < 150 * 1024, `font-data.ts is ${size} bytes`);
});

test('unknown speaker: warns and still letters the text', () => {
  const out = run({ w: 400, h: 240, speakers: [spk('mia', 200, 170)], reqs: [{ kind: 'speech', who: 'zed', text: 'Hi.' }] });
  assert.ok(out.warnings.some((w) => w.includes("'zed'")));
  assert.ok(out.svg.includes('<use'));
});

test('thought clouds trail three shrinking bubbles towards the thinker', () => {
  const out = run(CASES.three!);
  const bubbles = out.prims.filter((p) => /\.bubble\d$/.test(p.id ?? ''));
  assert.equal(bubbles.length, 3);
  const r = bubbles.map((p) => (Math.max(...p.pts.map((q) => q[0])) - Math.min(...p.pts.map((q) => q[0]))) / 2);
  assert.ok(r[0]! > r[1]! && r[1]! > r[2]! && r[2]! >= 1.5, `radii ${r.join(', ')}`);
});

test('shouts are lettered heavier; emphasis gets a stroke too', () => {
  const out = run(CASES.kinds!);
  assert.match(out.svg, /stroke-width="22"[^>]*transform/, 'shout text group has an ink stroke');
  const c: Case = { w: 400, h: 240, speakers: [spk('mia', 200, 170)], reqs: [{ kind: 'speech', who: 'mia', text: 'a *big* deal' }] };
  assert.match(run(c).svg, /href="#ps-ge42"[^>]*stroke-width="18"/);
});

test('wrap: no lone "I" line, no widowed last word when a balanced break exists', () => {
  const st = resolveStyle('hybrid');
  const m = metrics(st, 15);
  const best = (text: string): string => {
    const lays = wrapCandidates(shapeWords(text, true), m, 200, ['lozenge', 'rect']);
    const rag = (l: (typeof lays)[number]) => raggedness(l);
    const pick = lays.filter((l) => l.lines.length === 2).sort((a, b) => rag(a) - rag(b))[0]!;
    return pick.lines.map((l) => l.words.map((w) => w.glyphs.map((g) => g.g.ch).join('')).join(' ')).join(' / ');
  };
  assert.equal(best('Okay, duck. We load the config...'), 'OKAY, DUCK. / WE LOAD THE CONFlG…');
  assert.equal(best('One big one. Training starts now.'), 'ONE BlG ONE. / TRAlNlNG STARTS NOW.');
});

test('sfx look follows the style: hollow for loose, red fill for bold, offset shadow for retro', () => {
  assert.equal(sfxLook(resolveStyle('loose')).fill, 'paper');
  assert.equal(sfxLook(resolveStyle('bold')).fill, 'red');
  assert.equal(sfxLook(resolveStyle('retro')).shadow?.role, 'red');
  assert.equal(sfxLook(resolveStyle('clean')).shadow, null);
  assert.ok(sfxLook(resolveStyle('bold')).outline > sfxLook(resolveStyle('clean')).outline);
});

test('sfx near: lettered next to its source box, never over a face', () => {
  const c: Case = { w: 480, h: 300, speakers: [spk('mia', 120, 150, 28)], reqs: [{ kind: 'sfx', text: 'Squeak' }] };
  const input = (near?: { x: number; y: number; w: number; h: number }): LetterInput => ({
    requests: c.reqs.map((r, order) => ({ ...r, order, ...(near ? { near } : {}) })),
    speakers: { mia: c.speakers[0]! }, panel: { w: c.w, h: c.h }, style: resolveStyle('hybrid'), seed: 5,
  });
  const at = (o: LetterOutput) => /translate\(([\d.]+) ([\d.]+)\) rotate/.exec(o.svg)!.slice(1).map(Number) as [number, number];
  const duck = { x: 380, y: 220, w: 40, h: 36 };
  const [x, y] = at(letter(input(duck)));
  const [x0, y0] = at(letter(input()));
  const d = (px: number, py: number) => Math.hypot(px - 400, py - 238);
  assert.ok(d(x, y) < d(x0, y0) - 50, `with the hint at ${x},${y}; without at ${x0},${y0}`);
  const fb = c.speakers[0]!.faceBox!;
  assert.ok(!(x > fb.x && x < fb.x + fb.w && y > fb.y && y < fb.y + fb.h));
});
