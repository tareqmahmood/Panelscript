// Output formats: layout geometry, the `format:` header, the API and CLI, and determinism.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { FORMATS, format as formatScript, layoutFormat, parse, renderScript } from '../src/index.ts';
import type { Format, FormatLayout, ShotSize } from '../src/index.ts';
import { gridRows, specFor, STORY_SAFE_PX } from '../src/render/formats.ts';
import { frame, headsInside } from '../src/pencils/scene/camera.ts';
import type { ShotAngle, Subject } from '../src/pencils/scene/camera.ts';
import { readStrip } from './strips.ts';

const measure = (t: string, size: number) => t.length * size * 0.6;
const lay = (f: Format, n: number, title = 'A Title', titleCard?: boolean): FormatLayout =>
  layoutFormat(f, Array<ShotSize>(n).fill('medium'), { gutter: 16, title, ...(titleCard !== undefined ? { titleCard } : {}) }, measure);

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('formats: every format puts every panel on a page, inside it, without overlaps', () => {
  for (const f of FORMATS)
    for (let n = 1; n <= 7; n++) {
      const l = lay(f, n);
      assert.equal(l.rects.length, n, `${f} ${n}`);
      for (const p of l.pages) {
        for (const { rect: r } of p.panels) {
          assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= p.width && r.y + r.h <= p.height, `${f} ${n}: panel inside page`);
          assert.ok(r.w > 40 && r.h > 40, `${f} ${n}: panel has room`);
          if (p.title) assert.ok(r.y > p.title.y, `${f} ${n}: panels below the title`);
        }
        for (let i = 0; i < p.panels.length; i++)
          for (let j = i + 1; j < p.panels.length; j++) assert.ok(!overlaps(p.panels[i]!.rect, p.panels[j]!.rect), `${f} ${n}: no overlap`);
        // reading order: left to right, then top to bottom
        for (let i = 1; i < p.panels.length; i++) {
          const a = p.panels[i - 1]!.rect, b = p.panels[i]!.rect;
          assert.ok(b.y > a.y || (b.y === a.y && b.x > a.x), `${f} ${n}: panel ${i + 1} reads after panel ${i}`);
        }
      }
    }
});

test('formats: page sizes and aspect ratios', () => {
  const r = (l: FormatLayout) => l.pages[0]!.height / l.pages[0]!.width;
  // vertical: 4:5 panels, one column, 1080 out
  const v = lay('vertical', 4);
  assert.equal(v.pages.length, 1);
  assert.equal(v.outWidth, 1080);
  for (const p of v.rects) assert.ok(Math.abs(p.h / p.w - 1.25) < 0.01);
  assert.equal(new Set(v.rects.map((p) => p.x)).size, 1);
  // square: exactly square, title included
  for (let n = 1; n <= 6; n++) assert.equal(r(lay('square', n)), 1);
  assert.deepEqual(gridRows(4, 'square'), [2, 2]);
  assert.deepEqual(gridRows(3, 'square'), [1, 2]);
  assert.deepEqual(gridRows(2, 'square'), [1, 1]);
  // mobile: exactly 4:5 (1080 x 1350), title included; portrait grids
  for (let n = 1; n <= 7; n++) {
    const l = lay('mobile', n);
    assert.equal(l.pages.length, 1);
    assert.equal(r(l), 1.25, `mobile ${n}`);
    assert.equal(l.outWidth, 1080);
  }
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => gridRows(n, 'mobile')), [[1], [1, 1], [1, 2], [2, 2], [2, 3], [2, 2, 2]]);
  assert.deepEqual(gridRows(7, 'mobile'), [1, 3, 3]);
  // the same grid as square for four panels, with taller panels (the extra height is balloon room)
  const sq4 = lay('square', 4).rects, mo4 = lay('mobile', 4).rects;
  for (let i = 0; i < 4; i++) {
    assert.equal(mo4[i]!.w, sq4[i]!.w);
    assert.ok(mo4[i]!.h > sq4[i]!.h * 1.25, `mobile panel ${i + 1} is taller`);
  }
  // 6 panels: two columns of three rows; every panel the same size
  const mo6 = lay('mobile', 6).rects;
  assert.equal(new Set(mo6.map((q) => q.x)).size, 2);
  assert.equal(new Set(mo6.map((q) => q.y)).size, 3);
  // story: 9:16, panels between the safe bands
  for (let n = 1; n <= 6; n++) {
    const s = lay('story', n);
    const pg = s.pages[0]!;
    assert.ok(Math.abs(r(s) - 16 / 9) < 0.01);
    const safe = (STORY_SAFE_PX * pg.width) / specFor('story', n).out;
    assert.equal(pg.safe?.top, safe);
    for (const p of s.rects) assert.ok(p.y >= safe && p.y + p.h <= pg.height - safe, `story ${n}: panel in the safe area`);
    assert.ok(pg.title!.y - pg.title!.size >= safe, 'story title below the top safe band');
  }
  assert.deepEqual(gridRows(3, 'story'), [1, 1, 1]);
  assert.deepEqual(gridRows(5, 'story'), [1, 2, 2]);
  // carousel: 4:5 slides, a title card first unless turned off or untitled
  const c = lay('carousel', 3);
  assert.equal(c.pages.length, 4);
  for (const p of c.pages) assert.equal(p.height / p.width, 1.25);
  assert.ok(c.pages[0]!.card && c.pages[0]!.panels.length === 0);
  assert.equal(lay('carousel', 3, 'T', false).pages.length, 3);
  assert.equal(layoutFormat('carousel', ['wide'], { gutter: 16 }, measure).pages.length, 1);
});

test('formats: the carousel title card wraps a long title and keeps it inside the card', () => {
  const c = lay('carousel', 1, 'The Extremely Long Title Of A Comic About Naming Things');
  const t = c.pages[0]!.title!;
  assert.ok(t.lines.length >= 2 && t.lines.length <= 3, t.lines.join('|'));
  for (const l of t.lines) assert.ok(measure(l, t.size) <= c.pages[0]!.card!.w);
});

test('parser: format header validates with did-you-mean and round-trips through format()', () => {
  const ok = parse('title: T\nformat: vertical\npanel wide: park\n  mia: "Hi."\n');
  assert.deepEqual(ok.diagnostics, []);
  assert.equal(ok.ast.format?.value, 'vertical');
  const text = formatScript(ok.ast);
  assert.match(text, /^format: vertical$/m);
  assert.equal(parse(text).ast.format?.value, 'vertical');

  const bad = parse('format: vertica\npanel wide: park\n  mia: "Hi."\n');
  const e = bad.diagnostics.find((d) => d.code === 'E-UNKNOWN-FORMAT')!;
  assert.ok(e, JSON.stringify(bad.diagnostics));
  assert.equal(e.line, 1);
  assert.equal(e.col, 9);
  assert.match(e.fix ?? '', /did you mean 'vertical'/);
  assert.ok(parse('format: banana\n').diagnostics[0]!.fix!.includes("'carousel'"));
  const mob = parse('format: mobile\npanel wide: park\n  mia: "Hi."\n');
  assert.deepEqual(mob.diagnostics, []);
  assert.equal(mob.ast.format?.value, 'mobile');
  assert.match(formatScript(mob.ast), /^format: mobile$/m);
  assert.equal(parse(formatScript(mob.ast)).ast.format?.value, 'mobile');
  assert.match(parse('format: mobil\n').diagnostics.find((d) => d.code === 'E-UNKNOWN-FORMAT')?.fix ?? '', /did you mean 'mobile'/);
  assert.ok(parse('format: square\nformat: story\n').diagnostics.some((d) => d.code === 'E-DUPLICATE-FORMAT'));
  assert.ok(parse('format:\n').diagnostics.some((d) => d.code === 'E-MISSING-FORMAT'));
  assert.ok(parse('formt: square\n').diagnostics.some((d) => d.code === 'E-UNKNOWN-KEYWORD' && d.fix?.includes("'format'")));
  assert.equal(parse('format: Square\n').ast.format?.value, 'square');
});

test('render: the option overrides the header; svgs and format in the result', () => {
  const text = readStrip('absolutely-right');
  const strip = renderScript(text);
  assert.equal(strip.format, 'strip');
  assert.deepEqual(strip.svgs, [strip.svg]);
  const header = renderScript(text.replace('title: Absolutely Right', 'title: Absolutely Right\nformat: square'));
  assert.equal(header.format, 'square');
  assert.match(header.svg, /viewBox="0 0 540 540" width="1080" height="1080"/);
  assert.equal(renderScript(text.replace('title: Absolutely Right', 'title: Absolutely Right\nformat: square'), { format: 'story' }).format, 'story');

  const v = renderScript(text, { format: 'vertical' });
  assert.match(v.svg, /width="1080" height="\d+"/);
  assert.equal((v.svg.match(/<svg x="/g) ?? []).length, 4);
  const story = renderScript(text, { format: 'story' });
  assert.match(story.svg, /width="1080" height="1920"/);
  const mobile = renderScript(text, { format: 'mobile' });
  assert.equal(mobile.svgs.length, 1);
  assert.match(mobile.svg, /viewBox="0 0 540 675" width="1080" height="1350"/);
  assert.equal((mobile.svg.match(/<svg x="/g) ?? []).length, 4);
  assert.deepEqual(mobile.warnings, [], 'mobile letters Absolutely Right without a collision');

  const c = renderScript(text, { format: 'carousel' });
  assert.equal(c.svgs.length, 5, 'title card + 4 panels');
  for (const s of c.svgs) assert.match(s, /^<svg [^>]*width="1080" height="1350"/);
  assert.ok(!c.svgs[0]!.includes('<svg x="'), 'the title card has no panel');
  for (const s of c.svgs.slice(1)) assert.equal((s.match(/<svg x="/g) ?? []).length, 1);
  // the contact sheet holds every slide
  assert.equal((c.svg.match(/<svg x="/g) ?? []).length, 5 + 4);
  assert.equal(renderScript(text, { format: 'carousel', titleCard: false }).svgs.length, 4);
  for (const s of [...c.svgs, c.svg, v.svg, story.svg, mobile.svg]) {
    assert.ok(!/clip-path=|NaN|undefined|Infinity/.test(s));
    // ids are unique within each document
    const ids = [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
  }
  assert.throws(() => renderScript(text, { format: 'vertica' as Format }), /did you mean 'vertical'/);
});

test('render: width is a pure scale in every format', () => {
  const text = readStrip('all-green');
  for (const f of FORMATS) {
    const a = renderScript(text, { format: f });
    const b = renderScript(text, { format: f, width: 540 });
    const vb = (s: string) => /viewBox="([^"]+)"/.exec(s)![1];
    assert.equal(vb(a.svgs[0]!), vb(b.svgs[0]!), f);
    assert.match(b.svgs[0]!, /^<svg [^>]*width="540"/, f);
    const strip = (s: string) => s.replace(/^<svg [^>]*>/, '');
    assert.equal(strip(a.svgs[0]!), strip(b.svgs[0]!), `${f}: same picture`);
  }
});

test('render: determinism in every format', () => {
  const text = readStrip('safety-eval');
  for (const f of FORMATS) assert.deepEqual(renderScript(text, { format: f }).svgs, renderScript(text, { format: f }).svgs, f);
});

test('render: parse errors give one error sheet in any format', () => {
  const r = renderScript('format: vertical\npanel wide: park\n  mia (sittin): "x"\n', { format: 'carousel' });
  assert.equal(r.svgs.length, 1);
  assert.equal(r.svgs[0], r.svg);
  assert.match(r.svg, /error/);
});

// ---- camera at 4:5 and 9:16

const person = (id: string, x: number): Subject => ({
  id, box: { x0: x - 38, x1: x + 38, y0: -176, y1: 0 }, headTop: -176, head: { cx: x, cy: -146, r: 26 }, facing: 0,
});
const SHOTS: ShotSize[] = ['wide', 'medium', 'close-up', 'extreme close-up'];
const ANGLES: (ShotAngle | undefined)[] = [undefined, 'low angle', 'high angle'];

test('camera: every shot type keeps heads in and the group across a 4:5 and a 9:16 panel', () => {
  for (const [w, h] of [[408, 510], [408, 725], [198, 352]] as const)
    for (const n of [1, 2, 3])
      for (const size of SHOTS)
        for (const angle of ANGLES)
          for (const fill of [0, 1]) {
            const subs = Array.from({ length: n }, (_x, i) => person(`p${i}`, (i - (n - 1) / 2) * 120));
            const cam = frame({ size, ...(angle ? { angle } : {}) }, { w, h }, subs, { fill, headroom: 0.4 });
            const tag = `${w}x${h} ${n} ${size} ${angle ?? ''} fill ${fill}`;
            assert.ok(headsInside(cam, subs), `${tag}: heads inside`);
            for (const s of subs) {
              const cx = s.head.cx * cam.s + cam.tx;
              const r = s.head.r * cam.s;
              if (size !== 'extreme close-up') assert.ok(cx - r >= -1 && cx + r <= w + 1, `${tag}: ${s.id}'s head across`);
            }
            if (size === 'wide') {
              const top = Math.min(...subs.map((s) => s.headTop * cam.s + cam.ty));
              assert.ok(top >= h * 0.25, `${tag}: room above the heads for balloons`);
              assert.ok(cam.ty <= h, `${tag}: feet on the panel`);
            }
          }
});

test('camera: fill makes wide shots in tall panels bigger, and leaves fill 0 (the strip) alone', () => {
  const subs = [person('a', -60), person('b', 60)];
  const strip = frame({ size: 'wide' }, { w: 408, h: 510 }, subs);
  const social = frame({ size: 'wide' }, { w: 408, h: 510 }, subs, { fill: 1 });
  assert.deepEqual(frame({ size: 'wide' }, { w: 408, h: 510 }, subs, { fill: 0 }), strip);
  assert.ok(social.s > strip.s * 1.2, `${social.s} vs ${strip.s}`);
});

test('camera: maxHeadroom lets heads come further down for stacked balloons; ground keeps the figures their size', () => {
  const subs = [person('a', -60), person('b', 60)];
  const top = (c: { s: number; ty: number }) => -176 * c.s + c.ty;
  const box = { w: 250, h: 300 };
  const capped = frame({ size: 'wide' }, box, subs, { fill: 1, headroom: 0.6 });
  const tall = frame({ size: 'wide' }, box, subs, { fill: 1, headroom: 0.6, maxHeadroom: 0.56 });
  assert.ok(top(capped) < 0.47 * 300 && top(tall) > 0.53 * 300, `${top(capped)} ${top(tall)}`);
  const grounded = frame({ size: 'wide' }, box, subs, { fill: 1, headroom: 0.6, maxHeadroom: 0.56, ground: 0.92 });
  assert.ok(grounded.s > tall.s * 1.1);
  assert.ok(headsInside(grounded, subs) && grounded.ty <= 300);
  // defaults unchanged
  assert.deepEqual(frame({ size: 'wide' }, box, subs, { fill: 1, headroom: 0.6, ground: 0.86 }), capped);
  const med = frame({ size: 'medium' }, box, subs, { headroom: 0.6, maxHeadroom: 0.56 });
  assert.ok(top(med) > 0.5 * 300);
});

// ---- CLI

test('cli: --format writes one file, or one per carousel slide; a bad format is a usage error', () => {
  const dir = 'out/test-cli-formats';
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const run = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' });
  writeFileSync(`${dir}/s.panel`, 'title: Two\npanel wide: park\n  mia (standing): "Hi."\npanel close-up: mia (joyful): "Bye."\n');
  const v = run('render', `${dir}/s.panel`, '--format', 'vertical');
  assert.equal(v.status, 0, v.stderr);
  assert.match(readFileSync(`${dir}/s.svg`, 'utf8'), /^<svg [^>]*width="1080"/);
  const c = run('render', `${dir}/s.panel`, '-o', `${dir}/c.svg`, '--format', 'carousel');
  assert.equal(c.status, 0, c.stderr);
  for (const i of [1, 2, 3]) assert.match(readFileSync(`${dir}/c-${i}.svg`, 'utf8'), /height="1350"/);
  assert.equal(existsSync(`${dir}/c-4.svg`), false);
  assert.equal(existsSync(`${dir}/c.svg`), false);
  assert.match(c.stderr, /carousel, 3 slides/);
  const bad = run('render', `${dir}/s.panel`, '--format', 'vertica');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /did you mean 'vertical'/);
  // the header works from the CLI too
  writeFileSync(`${dir}/h.panel`, 'format: story\npanel wide: park\n  mia (standing): "Hi."\n');
  assert.equal(run('render', `${dir}/h.panel`).status, 0);
  assert.match(readFileSync(`${dir}/h.svg`, 'utf8'), /height="1920"/);
  const m = run('render', `${dir}/s.panel`, '-o', `${dir}/m.svg`, '--format', 'mobile');
  assert.equal(m.status, 0, m.stderr);
  assert.match(readFileSync(`${dir}/m.svg`, 'utf8'), /^<svg [^>]*width="1080" height="1350"/);
  assert.match(run('render', `${dir}/s.panel`, '--format', 'mobil').stderr, /did you mean 'mobile'/);
});
