import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { format, parse, stripLocations } from '../src/script/index.ts';
import type { Diagnostic } from '../src/script/index.ts';

const EXAMPLES = ['sunday-scaries', 'deadline', 'the-first-bike', 'firmware-update'];
const read = (name: string) => readFileSync(join(process.cwd(), 'examples', `${name}.panel`), 'utf8');
const errors = (ds: Diagnostic[]) => ds.filter((d) => d.severity === 'error');
const show = (ds: Diagnostic[]) => ds.map((d) => `${d.line}:${d.col} ${d.code} ${d.message}`).join('\n');

/** Exercises every construct: header, styles, poses, emotions, block characters, multi-line props, balloons. */
const KITCHEN_SINK = [
  'title: Kitchen Sink: the Movie',
  'style: night',
  'use: pets',
  '',
  'style night extends hybrid:',
  '  line: weight 2.1, wobble 1.1',
  '  color: mode spot, paper #f3ead8',
  '',
  'pose facepalm: gesture',
  '  forelimb.primary: reach face',
  '',
  'emotion sheepish: embarrassed 0.6, amused 0.4',
  '  blush: 0.8',
  '',
  'character mia: short, round glasses, messy bun, palette teal',
  'character bolt: robot, tall',
  '  part antenna: attach head.top, kind antenna.ball',
  '',
  'prop mug: <svg viewBox="0 0 10 10">',
  '  <rect x="1" y="1" width="8" height="8" fill="#e2a42b"/>',
  '</svg>',
  '',
  'panel wide, low angle (style loose): kitchen, night',
  '  mia (sitting, slumped, facing right, tired 0.7, sheepish 0.3) thinks: "Coffee."',
  '  bolt (standing, pointing at mia, head turn -40, wide 1) shouts: "GOOD MORNING."',
  '  mia (looking at bolt) whispers: "too loud"',
  '  sfx: "BEEP"',
  '  caption: "Later, "they" said."',
  '',
  'panel extreme close-up: mia (turn 30, looking down, horrified)',
  '  mia',
  '',
].join('\n');

test('examples parse with no errors', () => {
  for (const name of EXAMPLES) {
    const { ast, diagnostics } = parse(read(name));
    assert.deepEqual(errors(diagnostics), [], `${name}:\n${show(diagnostics)}`);
    assert.ok(ast.panels.length >= 2, name);
  }
});

test('brief example: AST shape', () => {
  const { ast } = parse(read('sunday-scaries'));
  assert.equal(ast.title?.value, 'Sunday Scaries');
  assert.deepEqual(ast.characters.map((c) => c.id.value), ['mia', 'rex']);
  assert.deepEqual(ast.characters[0]!.traits.map((t) => t.words.join(' ')), ['short', 'round glasses', 'messy bun', 'palette teal']);
  const [p1, p2, p3] = ast.panels;
  assert.equal(p1!.shot.size, 'wide');
  assert.equal(p1!.setting?.value, 'park bench, dusk');
  const mia = p1!.beats[0]!;
  assert.equal(mia.kind, 'character');
  if (mia.kind !== 'character') return;
  assert.deepEqual(stripLocations(mia.items), [
    { kind: 'pose', name: 'sitting', source: 'builtin' },
    { kind: 'pose', name: 'slumped', source: 'builtin' },
    { kind: 'emotion', name: 'tired', source: 'builtin', weight: 0.8 },
  ]);
  assert.equal(mia.text?.value, 'Another Monday.');
  assert.equal(mia.balloon, 'speech');
  assert.deepEqual(mia.loc, { line: 7, col: 3, endLine: 7, endCol: 55 });
  assert.deepEqual(mia.items[2]!.loc, { line: 7, col: 26, endLine: 7, endCol: 35 });
  const rex = p1!.beats[1]!;
  if (rex.kind !== 'character') throw new Error('expected a character beat');
  const pointing = rex.items[1]!;
  assert.equal(pointing.kind, 'pose');
  if (pointing.kind === 'pose') assert.deepEqual(pointing.target, { value: 'mia', loc: { line: 8, col: 29, endLine: 8, endCol: 32 } });
  assert.equal(p2!.shot.size, 'close-up');
  assert.equal(p2!.subject?.who.value, 'mia');
  assert.equal(p2!.setting, undefined);
  assert.equal(p3!.beats[1]!.kind, 'caption');
});

test('kitchen sink: every construct parses', () => {
  const { ast, diagnostics } = parse(KITCHEN_SINK);
  assert.deepEqual(errors(diagnostics), [], show(diagnostics));
  assert.equal(ast.title?.value, 'Kitchen Sink: the Movie');
  assert.equal(ast.props[0]!.svg.value.split('\n').length, 3);
  assert.deepEqual(ast.props[0]!.svg.loc, { line: 19, col: 11, endLine: 21, endCol: 7 });
  const p = ast.panels[0]!;
  assert.deepEqual([p.shot.size, p.shot.angle, p.style?.value], ['wide', 'low angle', 'loose']);
  const kinds = p.beats.map((b) => (b.kind === 'character' ? b.balloon : b.kind));
  assert.deepEqual(kinds, ['thought', 'shout', 'whisper', 'sfx', 'caption']);
  const bolt = p.beats[1]!;
  if (bolt.kind !== 'character') throw new Error('expected a character beat');
  assert.deepEqual(bolt.items.map((i) => i.kind), ['pose', 'pose', 'raw', 'raw']);
  assert.deepEqual(stripLocations(bolt.items[2]), { kind: 'raw', channel: 'head turn', value: -40 });
  assert.equal(ast.panels[1]!.shot.size, 'extreme close-up');
  assert.deepEqual(ast.panels[1]!.subject?.items.map((i) => i.kind), ['raw', 'look', 'emotion']);
  assert.equal(ast.emotions[0]!.inline.length, 2);
  assert.equal(ast.characters[1]!.fields[0]!.name, 'antenna');
});

test('round trip: parse(format(parse(x).ast)) is the same AST, and format is idempotent', () => {
  for (const src of [...EXAMPLES.map(read), KITCHEN_SINK]) {
    const a = parse(src).ast;
    const text = format(a);
    const b = parse(text);
    assert.deepEqual(stripLocations(b.ast), stripLocations(a));
    assert.equal(format(b.ast), text);
  }
});

test('whitespace: CRLF, BOM, tabs, trailing spaces, blank lines and comments', () => {
  const base = parse(read('sunday-scaries')).ast;
  const crlf = '\ufeff' + read('sunday-scaries').replace(/\n/g, '   \r\n\r\n');
  const r = parse(crlf);
  assert.deepEqual(errors(r.diagnostics), []);
  assert.deepEqual(stripLocations(r.ast), stripLocations(base));
  const tabbed = parse(read('sunday-scaries').replace(/\n  /g, '\n\t'));
  assert.deepEqual(stripLocations(tabbed.ast), stripLocations(base));
  assert.ok(tabbed.diagnostics.every((d) => d.code === 'W-TAB' && d.col === 1));
  assert.equal(tabbed.diagnostics.length, 4);
  const commented = parse('# a strip\n' + read('sunday-scaries').replace('dusk\n', 'dusk  # golden hour\n'));
  assert.deepEqual(stripLocations(commented.ast), stripLocations(base));
  const hex = parse('style x extends hybrid:\n  color: paper #f3ead8 # note');
  assert.deepEqual(hex.ast.styles[0]!.fields[0]!.items[0]!.words, ['paper', '#f3ead8']);
});

test('smart quotes are accepted with a warning', () => {
  const r = parse('character mia: short\npanel wide: x\n  mia: \u201cHi.\u201d');
  const b = r.ast.panels[0]!.beats[0]!;
  assert.equal(b.kind === 'character' && b.text?.value, 'Hi.');
  assert.deepEqual(r.diagnostics.map((d) => [d.code, d.severity]), [['W-SMART-QUOTES', 'warning']]);
});

// ---- broken scripts: exact code, line and column, and a fix ---------------------------------------

const H = 'title: T\ncharacter mia: short\ncharacter rex: tall\n'; // panels start on line 4
const P = H + 'panel wide: park\n'; // panel lines start on line 5

const BROKEN: [name: string, src: string, code: string, line: number, col: number, fixHas?: string][] = [
  ['typo in a pose', P + '  mia (slumpt): "hi"', 'E-UNKNOWN-POSE', 5, 8, "'slumped'"],
  ['typo in a weighted emotion', P + '  mia (sitting, tird 0.8): "hi"', 'E-UNKNOWN-EMOTION', 5, 17, "'tired'"],
  ['undefined speaker', P + '  mai (sitting): "hi"', 'E-UNKNOWN-CHARACTER', 5, 3, "'mia'"],
  ['undefined target', P + '  mia (pointing at rexx)', 'E-UNKNOWN-CHARACTER', 5, 20, "'rex'"],
  ['dialogue not indented', P + 'mia (sitting): "hi"', 'E-NOT-INDENTED', 5, 1, 'two spaces'],
  ['unknown shot', H + 'panel closeup: mia (smug)', 'E-UNKNOWN-SHOT', 4, 7, 'close-up'],
  ['missing shot', H + 'panel: park', 'E-MISSING-SHOT', 4, 1, 'panel wide:'],
  ['panel without colon', H + 'panel wide park', 'E-MISSING-COLON', 4, 10, "'panel wide: park'"],
  ['unclosed paren', P + '  mia (sitting: "hi"', 'E-UNCLOSED-PAREN', 5, 7, 'mia (sitting): "hi"'],
  ['unclosed quote', P + '  mia (sitting): "hi', 'E-UNCLOSED-QUOTE', 5, 18, '"hi"'],
  ['unquoted dialogue', P + '  mia (sitting): hi there', 'E-UNQUOTED-TEXT', 5, 18, '"hi there"'],
  ['unquoted caption', P + '  caption: Later that day', 'E-UNQUOTED-TEXT', 5, 12, '"Later that day"'],
  ['quote without colon', P + '  mia (sitting) "hi"', 'E-MISSING-COLON', 5, 17, 'mia (sitting): "hi"'],
  ['weight out of range', P + '  mia (tired 1.5)', 'E-WEIGHT-RANGE', 5, 8, 'tired 1'],
  ['two base poses', P + '  mia (sitting, standing)', 'E-TWO-BASES', 5, 17, 'sitting 0.6, standing 0.4'],
  ['two gestures on one arm', P + '  mia (pointing at rex, arms crossed)', 'E-GESTURE-CONFLICT', 5, 25, 'keep one'],
  ['two views', P + '  mia (facing left, back)', 'E-TWO-VIEWS', 5, 21, 'keep one'],
  ['view with a weight', P + '  mia (back 0.5)', 'E-VIEW-WEIGHT', 5, 8, 'turn'],
  ['balloon word in parens', P + '  mia (whispering): "psst"', 'E-BALLOON-IN-PARENS', 5, 8, 'whispers:'],
  ['wrong balloon verb', P + '  mia (sitting) whisper: "psst"', 'E-UNKNOWN-BALLOON', 5, 17, 'mia whispers:'],
  ['bad look', P + '  mia (looking sideways)', 'E-UNKNOWN-LOOK', 5, 8, 'looking left'],
  ['raw channel without number', P + '  mia (blush)', 'E-MISSING-VALUE', 5, 8, 'blush 0.5'],
  ['empty item', P + '  mia (sitting, , smug)', 'E-EMPTY-ITEM', 5, 16, 'comma'],
  ['unknown panel style', H + 'panel wide (style memroy): park', 'E-UNKNOWN-STYLE', 4, 19, 'style'],
  ['unknown global style', H + 'style: retor\npanel wide: park', 'E-UNKNOWN-STYLE', 4, 8, "'retro'"],
  ['keyword typo', H + 'charcter bob: tall', 'E-UNKNOWN-KEYWORD', 4, 1, "'character'"],
  ['style group typo', 'style x extends hybrid:\n  lnie: weight 2', 'E-UNKNOWN-STYLE-GROUP', 2, 3, "'line'"],
  ['style key typo', 'style x extends hybrid:\n  line: wieght 2', 'E-UNKNOWN-STYLE-KEY', 2, 9, "'weight'"],
  ['style extends cycle', 'style a extends b:\n  line: weight 2\nstyle b extends a:\n  line: weight 2', 'E-STYLE-CYCLE', 1, 17, 'built-in'],
  ['pose layer typo', 'pose p: gestrue\n  head: tilt 4', 'E-UNKNOWN-LAYER', 1, 9, "'gesture'"],
  ['emotion key typo', 'emotion e:\n  bluhs: 0.5', 'E-UNKNOWN-EMOTION-KEY', 2, 3, "'blush'"],
  ['name clash pose/emotion', 'pose tired: gesture\n  head: tilt 3', 'E-AMBIGUOUS-NAME', 1, 6, 'rename'],
  ['character named like a keyword', 'character panel: tall', 'E-RESERVED-ID', 1, 11, 'another name'],
  ['duplicate character', H + 'character mia: tall', 'E-DUPLICATE-CHARACTER', 4, 11, 'rename'],
  ['unclosed svg', 'prop cup: <svg viewBox="0 0 1 1">\n  <circle/>\npanel wide: x', 'E-UNCLOSED-SVG', 1, 11, '</svg>'],
  ['prop without svg', 'prop cup: a picture', 'E-MISSING-SVG', 1, 9, '<svg'],
  ['stray indentation', '  title: T', 'E-UNEXPECTED-INDENT', 1, 3, 'remove the indentation'],
  ['field without colon', 'character bolt: robot\n  eyes visor', 'E-MISSING-COLON', 2, 3, "'eyes: visor'"],
  ['duplicate title', H + 'title: again', 'E-DUPLICATE-TITLE', 4, 1, 'one title'],
  ['missing pose layer', 'pose p:\n  head: tilt 4', 'E-MISSING-LAYER', 1, 7, 'gesture'],
  ['target on a base pose', P + '  mia (sitting at rex)', 'E-BAD-TARGET', 5, 8, 'pointing at rex'],
  ['empty dialogue colon', P + '  mia (sitting):', 'E-MISSING-DIALOGUE', 5, 16, 'remove the colon'],
];

test(`broken scripts (${BROKEN.length}): exact code, position and a fix`, () => {
  assert.ok(BROKEN.length >= 20);
  for (const [name, src, code, line, col, fixHas] of BROKEN) {
    const { diagnostics } = parse(src);
    const d = diagnostics.find((x) => x.code === code);
    if (!d) throw new Error(`${name}: expected ${code}, got:\n${show(diagnostics)}`);
    assert.deepEqual([d.line, d.col], [line, col], `${name}: position of ${code}`);
    assert.equal(d.severity, code.startsWith('E-') ? 'error' : 'warning', name);
    assert.ok(d.endCol > d.col, `${name}: endCol`);
    assert.ok(d.fix && d.fix.length > 0, `${name}: has a fix`);
    if (fixHas) assert.ok((d.fix ?? '').includes(fixHas), `${name}: fix "${d.fix}" should mention ${fixHas}`);
  }
});

test('packs: names resolve against the loaded packs; anything else is an error with a fix', () => {
  // office provides 'presenting' and 'deadpan'; 'zoomies' is nowhere
  let r = parse('use: office\ncharacter mia: short\npanel wide: x\n  mia (presenting, deadpan, zoomies): "Q3."');
  assert.deepEqual(errors(r.diagnostics).map((d) => d.code), ['E-UNKNOWN-WORD']);
  // without the pack, the fix names it
  r = parse('character mia: short\npanel wide: x\n  mia (presenting)');
  assert.equal(errors(r.diagnostics)[0]!.fix, "pack 'office' has pose 'presenting': add 'use: office' at the top of the script");
  // pack names get did-you-mean
  r = parse('use: offce\npanel wide: x');
  assert.deepEqual([errors(r.diagnostics)[0]!.code, errors(r.diagnostics)[0]!.fix], ['E-UNKNOWN-PACK', "did you mean 'office'?"]);
});

test('planned vocabulary warns; script definitions resolve', () => {
  const r = parse('character mia: short\npose flop: base\n  root: height 0.3\npanel wide: x\n  mia (kneeling, flop 0.5, wistful)');
  assert.deepEqual(r.diagnostics.map((d) => d.code), ['W-NOT-YET-DRAWN', 'W-NOT-YET-DRAWN']);
  const b = r.ast.panels[0]!.beats[0]!;
  if (b.kind !== 'character') throw new Error('expected a character beat');
  assert.deepEqual(b.items.map((i) => (i.kind === 'pose' || i.kind === 'emotion' ? i.source : i.kind)), ['planned', 'script', 'planned']);
});

test('diagnostics are sorted and positions are inside the text', () => {
  const src = P + '  mia (slumpt, tird): "hi\n  rex (back 2)\nbob: "x"';
  const { diagnostics } = parse(src);
  const lines = src.split('\n');
  for (const d of diagnostics) {
    assert.ok(d.line >= 1 && d.line <= lines.length);
    assert.ok(d.col >= 1 && d.col <= lines[d.line - 1]!.length + 1, `${d.code} col ${d.col}`);
  }
  const keys = diagnostics.map((d) => d.line * 1e4 + d.col);
  assert.deepEqual(keys, [...keys].sort((a, b) => a - b));
});

test('format keeps a "#" description word from turning into a comment', () => {
  const src = 'character kid: kid,# shaggy hair\n\npanel wide: park\n  kid (standing): "Hi."\n';
  const a = stripLocations(parse(src).ast);
  assert.deepEqual(stripLocations(parse(format(parse(src).ast)).ast), a);
});

test('new poses and emotions are built in, not planned', () => {
  const r = parse('character mia: short\npanel wide: x\n  mia (running, scared 0.5, curious 0.5)\n  mia (sitting, typing, sad)\n  mia (crouched, thinking, embarrassed)\n  mia (leaning, hands on hips, facepalm)');
  assert.ok(!r.diagnostics.some((d) => d.code === 'W-NOT-YET-DRAWN'), show(r.diagnostics));
  // hands on hips and facepalm both move the primary arm
  assert.deepEqual(r.diagnostics.map((d) => d.code), ['E-GESTURE-CONFLICT']);
});

test('a script definition with a built-in name overrides it with a warning, not an error', () => {
  const src = 'pose facepalm: gesture\n  forelimb.primary: reach face\nemotion sad: tired 0.5, worried 0.5\ncharacter mia: short\npanel wide: x\n  mia (sitting, facepalm, sad)';
  const r = parse(src);
  assert.deepEqual(errors(r.diagnostics), [], show(r.diagnostics));
  assert.deepEqual(r.diagnostics.map((d) => `${d.line}:${d.col} ${d.code}`), ['1:6 W-OVERRIDES-BUILTIN', '3:9 W-OVERRIDES-BUILTIN']);
  const b = r.ast.panels[0]!.beats[0]!;
  if (b.kind !== 'character') throw new Error('expected a character beat');
  assert.deepEqual(b.items.map((i) => (i.kind === 'pose' || i.kind === 'emotion' ? i.source : i.kind)), ['builtin', 'script', 'script']);
  // deadline.panel keeps its own facepalm and still parses cleanly
  assert.deepEqual(errors(parse(read('deadline')).diagnostics), []);
});

test('style values are checked with the Inker rules, on the offending value, with a fix', () => {
  const src = 'style memory extends loose:\n  line: wobble 1.6\n  shading: method hatch, spacing 5\n  color: paper #f3ead8, ink #f0f0f0\n  type: size 30\nstyle soft extends memory:\n  line: weight 1.2\n';
  const r = parse(src);
  const got = r.diagnostics.filter((d) => d.code === 'E-STYLE-VALUE').map((d) => `${d.line}:${d.col}-${d.endCol} ${d.fix}`);
  assert.ok(got.includes('2:16-19 use 1.52'), got.join('\n'));
  assert.ok(got.includes('3:19-24 one of: none, halftone'), got.join('\n'));
  assert.ok(got.some((g) => g.startsWith('4:') && /ink darker/.test(g)), got.join('\n'));
  assert.ok(got.includes('5:14-16 use 22'), got.join('\n'));
  // inherited values are reported once, where they were written; a valid style is clean
  assert.equal(got.filter((g) => g.startsWith('2:16')).length, 1);
  assert.deepEqual(parse('style night extends hybrid:\n  line: weight 2.1, wobble 1.1\n  shading: method halftone, spacing 4\n').diagnostics, []);
});
