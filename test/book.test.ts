// The book format: `page` lines in the parser, pagination, the page grid, rendering and the CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { format as formatScript, layoutFormat, parse, renderScript } from '../src/index.ts';
import type { ShotSize } from '../src/index.ts';
import { BOOK_AUTO_PER_PAGE, bookAspect, bookPages, bookRows, FORMAT_SPECS } from '../src/render/formats.ts';
import { readStrip } from './strips.ts';

const measure = (t: string, size: number) => t.length * size * 0.6;
const P = (shot = 'medium', who = 'mia') => `panel ${shot}: park\n  ${who} (standing): "Hi."\n`;

// ---- parser

test('book parser: page lines break pages, carry headings and round-trip through format()', () => {
  const text = `title: T\npage: Chapter I: The Start\n${P()}${P('wide')}page\n${P()}page: "Quoted Heading"\n${P('close-up')}`;
  const r = parse(text);
  assert.deepEqual(r.diagnostics, []);
  const pages = r.ast.panels.map((p) => p.page);
  assert.equal(pages[0]?.title?.value, 'Chapter I: The Start');
  assert.equal(pages[0]?.title?.loc.col, 7);
  assert.equal(pages[1], undefined);
  assert.ok(pages[2] && !pages[2].title, 'a bare page line has no heading');
  assert.equal(pages[3]?.title?.value, 'Quoted Heading');
  const out = formatScript(r.ast);
  assert.match(out, /^page: Chapter I: The Start$/m);
  assert.match(out, /^page$/m);
  const again = parse(out);
  assert.deepEqual(again.diagnostics, []);
  assert.deepEqual(again.ast.panels.map((p) => p.page?.title?.value ?? !!p.page), ['Chapter I: The Start', false, true, 'Quoted Heading']);
});

test('book parser: bad page lines get line:col diagnostics with fixes', () => {
  // no colon before the heading
  const a = parse(`page Chapter II\n${P()}`);
  const e = a.diagnostics.find((d) => d.code === 'E-MISSING-COLON')!;
  assert.ok(e, JSON.stringify(a.diagnostics));
  assert.equal(e.line, 1);
  assert.equal(e.col, 6);
  assert.match(e.fix ?? '', /page: Chapter II/);
  assert.equal(a.ast.panels[0]!.page?.title?.value, 'Chapter II', 'still read as the heading');
  // indented under a panel
  const b = parse(`${P()}  page: Two\n${P()}`);
  const ind = b.diagnostics.find((d) => d.code === 'E-UNEXPECTED-INDENT')!;
  assert.ok(ind && ind.line === 3, JSON.stringify(b.diagnostics));
  assert.match(ind.fix ?? '', /remove the indentation/);
  // indented lines under a page line
  assert.ok(parse(`page: One\n  mia: "x"\n${P()}`).diagnostics.some((d) => d.code === 'E-UNEXPECTED-INDENT' && d.line === 2));
  // two page lines in a row, and one at the end
  const c = parse(`${P()}page: A\npage: B\n${P()}page\n`);
  const empty = c.diagnostics.filter((d) => d.code === 'W-EMPTY-PAGE');
  assert.deepEqual(empty.map((d) => [d.severity, d.line]), [['warning', 3], ['warning', 7]]);
  assert.equal(c.ast.panels[1]!.page?.title?.value, 'B');
  // a script with page lines is a book: another format: header is an error on that line
  const f = parse(`format: strip\n${P()}page\n${P()}`);
  const pf = f.diagnostics.find((d) => d.code === 'E-PAGE-FORMAT')!;
  assert.ok(pf && pf.line === 1 && pf.col === 9, JSON.stringify(f.diagnostics));
  assert.match(pf.fix ?? '', /format: book/);
  assert.deepEqual(parse(`format: book\n${P()}page\n${P()}`).diagnostics, []);
  // `page` is a keyword now
  assert.ok(parse(`character page: short\n${P()}`).diagnostics.some((d) => d.code === 'E-RESERVED-ID'));
});

test('book parser: comic is another name for book', () => {
  const r = parse(`format: comic\n${P()}`);
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.ast.format?.value, 'book');
  assert.match(formatScript(r.ast), /^format: book$/m);
  assert.match(parse('format: boook\n').diagnostics[0]?.fix ?? '', /did you mean 'book'/);
});

// ---- pagination and grid

test('book pages: written breaks, overflow of a long page, and auto-pagination', () => {
  assert.deepEqual(bookPages(1), [{ start: 0 }]);
  assert.deepEqual(bookPages(6).map((p) => p.start), [0]);
  assert.deepEqual(bookPages(7).map((p) => p.start), [0, 4], 'even pages, not 6 + 1');
  assert.deepEqual(bookPages(13).map((p) => p.start), [0, 5, 9]);
  for (let n = 1; n <= 30; n++) {
    const ps = bookPages(n);
    const sizes = ps.map((p, i) => (ps[i + 1]?.start ?? n) - p.start);
    assert.ok(sizes.every((s) => s >= 1 && s <= BOOK_AUTO_PER_PAGE), `${n}: ${sizes}`);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${n}: balanced`);
  }
  // written pages are kept, headings too; page 1 takes a heading written before the first panel
  assert.deepEqual(bookPages(5, [{ start: 0, title: 'One' }, { start: 3, title: 'Two' }]), [{ start: 0, title: 'One' }, { start: 3, title: 'Two' }]);
  // a written page with more than nine panels overflows onto a page without a heading
  assert.deepEqual(bookPages(14, [{ start: 2, title: 'Big' }]), [{ start: 0 }, { start: 2, title: 'Big' }, { start: 8 }]);
});

test('book grid: wide shots get a row, close-ups share one, rows fill the page', () => {
  const box = { w: 592, h: 860 };
  const rows = (shots: ShotSize[]) => bookRows(shots, [], box, 16).rows;
  assert.deepEqual(rows(['wide', 'close-up', 'close-up', 'close-up']), [1, 3]);
  assert.deepEqual(rows(['wide', 'medium', 'medium', 'wide']), [1, 2, 1]);
  assert.deepEqual(rows(Array<ShotSize>(6).fill('close-up')), [2, 2, 2]);
  assert.deepEqual(rows(Array<ShotSize>(9).fill('close-up')), [3, 3, 3]);
  // every page of 1 to 9 panels: 1 to 4 tiers, rows of at most three
  const kinds: ShotSize[] = ['wide', 'medium', 'close-up', 'extreme close-up'];
  for (let n = 1; n <= 9; n++) {
    const shots = Array.from({ length: n }, (_v, i) => kinds[(i * 7 + n) % 4]!);
    const r = bookRows(shots, [], box, 16).rows;
    assert.equal(r.reduce((a, b) => a + b, 0), n);
    assert.ok(r.every((c) => c >= 1 && c <= 3), `${n}: ${r}`);
    assert.ok(r.length <= Math.max(4, Math.ceil(n / 2)), `${n}: ${r}`);
  }
  assert.ok(bookAspect('wide') > bookAspect('medium') && bookAspect('medium') > bookAspect('close-up'));
  assert.ok(bookAspect('medium', 2) > bookAspect('medium', 1), 'a two-shot wants more width');
});

test('book layout: 2:3 pages, panels inside the margins, flush to the bottom, reading order, headings and folios', () => {
  const shots: ShotSize[] = ['wide', 'close-up', 'medium', 'close-up', 'medium', 'wide', 'close-up', 'close-up'];
  const l = layoutFormat('book', shots, { gutter: 16, title: 'The Title', pages: [{ start: 0, title: 'Chapter I' }, { start: 4, title: 'Chapter II' }] }, measure);
  assert.equal(l.outWidth, 1080);
  assert.equal(l.pages.length, 2);
  assert.equal(FORMAT_SPECS.book.height! / FORMAT_SPECS.book.base, 1.5);
  assert.equal(l.rects.length, shots.length);
  l.pages.forEach((p, pi) => {
    assert.equal(p.width, 640);
    assert.equal(p.height, 960);
    assert.equal(p.folio?.text, String(pi + 1));
    const bottom = Math.max(...p.panels.map((q) => q.rect.y + q.rect.h));
    const right = Math.max(...p.panels.map((q) => q.rect.x + q.rect.w));
    assert.ok(p.folio!.y - p.folio!.size > bottom, 'the page number sits under the panels');
    assert.equal(right, 640 - 24, 'rows reach the right margin');
    for (const { rect: r } of p.panels) {
      assert.ok(r.x >= 24 && r.y >= 24 && r.w >= 110 && r.h >= 100, JSON.stringify(r));
      if (p.title) assert.ok(r.y > p.title.y);
      if (p.heading) assert.ok(r.y > p.heading.y);
    }
    for (let i = 1; i < p.panels.length; i++) {
      const a = p.panels[i - 1]!.rect, b = p.panels[i]!.rect;
      assert.ok(b.y > a.y || (b.y === a.y && b.x > a.x), `page ${pi + 1}: reading order`);
    }
  });
  assert.equal(l.pages[0]!.title?.text, 'The Title');
  assert.equal(l.pages[0]!.heading?.text, 'Chapter I');
  assert.ok(l.pages[0]!.heading!.y > l.pages[0]!.title!.y);
  assert.equal(l.pages[1]!.title, undefined, 'the title heads page 1 only');
  assert.equal(l.pages[1]!.heading?.text, 'Chapter II');
  // one page: no page number
  const one = layoutFormat('book', ['wide', 'medium'], { gutter: 16 }, measure);
  assert.equal(one.pages.length, 1);
  assert.equal(one.pages[0]!.folio, undefined);
  // a long heading shrinks to fit the page
  const long = layoutFormat('book', ['wide'], { gutter: 16, pages: [{ start: 0, title: 'A Very Long Chapter Heading That Goes On And On Forever' }] }, measure);
  assert.ok(measure(long.pages[0]!.heading!.text, long.pages[0]!.heading!.size) <= 592 || long.pages[0]!.heading!.size === 12);
});

// ---- rendering

test('book render: a page script is a book; pages in svgs, contact sheet in svg', () => {
  const text = readStrip('the-last-cookie');
  const r = renderScript(text);
  assert.equal(r.format, 'book');
  assert.equal(r.svgs.length, 2);
  for (const s of r.svgs) assert.match(s, /^<svg [^>]*viewBox="0 0 640 960" width="1080" height="1620"/);
  assert.equal(r.svgs.reduce((n, s) => n + (s.match(/<svg x="/g) ?? []).length, 0), 7);
  assert.equal((r.svg.match(/<svg x="/g) ?? []).length, 7 + 2, 'the contact sheet wraps each page');
  for (const s of [...r.svgs, r.svg]) {
    assert.ok(!/clip-path=|NaN|undefined|Infinity/.test(s));
    const ids = [...s.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, 'ids unique');
  }
  // the page line implies the format; the header and the comic alias agree
  const noHeader = renderScript(text.replace('format: book\n', ''));
  assert.deepEqual(noHeader.svgs, r.svgs);
  assert.deepEqual(renderScript(text, { format: 'comic' as 'book' }).svgs, r.svgs);
  // another format for a page script: an error sheet with a diagnostic, not a conversion
  const strip = renderScript(text, { format: 'strip' });
  const e = strip.diagnostics.find((d) => d.code === 'E-PAGE-FORMAT')!;
  assert.ok(e, JSON.stringify(strip.diagnostics));
  assert.equal(e.line, 6);
  assert.equal(strip.svgs.length, 1);
  assert.match(strip.svg, /E-PAGE-FORMAT/);
  // a script without page lines can be rendered as a book
  const one = renderScript(readStrip('absolutely-right'), { format: 'book' });
  assert.equal(one.format, 'book');
  assert.equal(one.svgs.length, 1);
  assert.equal(one.svg, one.svgs[0]);
  assert.ok(!one.svg.includes('>1</'), 'no page number on a one-page book');
});

test('book cli: one file per page; another --format for a page script is an error', () => {
  const dir = 'out/test-cli-book';
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const run = (...args: string[]) => spawnSync(process.execPath, ['src/cli.ts', ...args], { encoding: 'utf8' });
  writeFileSync(`${dir}/b.panel`, `title: B\n${P()}page: Two\n${P('close-up', 'mia')}`);
  const b = run('render', `${dir}/b.panel`);
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stderr, /book, 2 pages/);
  for (const i of [1, 2]) assert.match(readFileSync(`${dir}/b-${i}.svg`, 'utf8'), /height="1620"/);
  assert.equal(existsSync(`${dir}/b.svg`), false);
  const s = run('render', `${dir}/b.panel`, '--format', 'strip');
  assert.equal(s.status, 1);
  assert.match(s.stdout, /E-PAGE-FORMAT/);
  assert.equal(run('check', `${dir}/b.panel`).status, 0);
  assert.equal(run('render', `${dir}/b.panel`, '-o', `${dir}/c.svg`, '--format', 'comic').status, 0);
  assert.ok(existsSync(`${dir}/c-2.svg`));
});

test('book render one page: byte-identical to that page of a full render (times logged)', () => {
  for (const name of ['pride-and-tupperware', 'the-last-cookie']) {
    const text = readStrip(name);
    const t0 = Date.now();
    const full = renderScript(text);
    const fullMs = Date.now() - t0;
    assert.equal(full.format, 'book');
    assert.equal(full.pages, full.svgs.length);
    assert.ok(full.pages >= 2, `${name} has ${full.pages} pages`);
    assert.equal(full.page, undefined);
    const times: string[] = [];
    for (let p = 1; p <= full.pages; p++) {
      const t1 = Date.now();
      const one = renderScript(text, { page: p });
      times.push(String(Date.now() - t1));
      assert.equal(one.pages, full.pages);
      assert.equal(one.page, p);
      assert.equal(one.svgs.length, 1);
      assert.equal(one.svg, one.svgs[0]);
      assert.ok(one.svg === full.svgs[p - 1], `${name} page ${p} differs from the full render`);
    }
    console.log(`# ${name}: full ${fullMs} ms, per page ${times.join(' / ')} ms`);
  }
  // carousel slides work the same way
  const car = readStrip('all-green');
  const slides = renderScript(car, { format: 'carousel' }).svgs;
  slides.forEach((svg, i) => assert.ok(renderScript(car, { format: 'carousel', page: i + 1 }).svg === svg, `carousel slide ${i + 1}`));
  // clamped to the pages there are; a strip is one page
  const two = readStrip('the-last-cookie');
  assert.equal(renderScript(two, { page: 99 }).page, 2);
  assert.equal(renderScript(two, { page: 0 }).page, 1);
  const strip = renderScript(`${P()}${P('wide')}`, { page: 1 });
  assert.equal(strip.pages, 1);
  assert.equal(strip.svg, renderScript(`${P()}${P('wide')}`).svg);
});
