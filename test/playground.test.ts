import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// playground/share.ts uses browser globals (CompressionStream, btoa, Blob) that Node also has.
// Imported by a computed path so the root typecheck (no DOM lib) doesn't pull it in.
const sharePath = '../playground/share.ts';
const share = async (): Promise<{ encodeScript(t: string): Promise<string>; decodeScript(h: string): Promise<string | null> }> =>
  import(sharePath);

test('playground share link: script round-trips through the URL hash, unicode included', async () => {
  const { encodeScript, decodeScript } = await share();
  const text = readFileSync('examples/absolutely-right.panel', 'utf8') + '\n# café ☕ 日本 — ✓\n';
  const enc = await encodeScript(text);
  assert.match(enc, /^z=[A-Za-z0-9_-]+$/);
  assert.ok(enc.length < text.length, 'deflate should shrink a script');
  assert.equal(await decodeScript('#' + enc), text);
  assert.equal(await decodeScript('t=aGk'), 'hi');
  assert.equal(await decodeScript('#z=!!!garbage'), null);
  assert.equal(await decodeScript(''), null);
  assert.equal(await decodeScript('#something-else'), null);
});

test('playground page: strict CSP, no external origins, no innerHTML', () => {
  const html = readFileSync('playground/index.html', 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
  assert.match(html, /Claude does the pencils\. Panelscript inks and letters\./);
  // Only the GitHub repo link may point off-site; no CDN scripts, styles or fonts.
  const external = [...html.matchAll(/(?:src|href)="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(external, ['https://github.com/tareqmahmood/Panelscript']);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'no inline scripts');
  const main = readFileSync('playground/main.ts', 'utf8');
  assert.doesNotMatch(main, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test('playground build leaves out jeff-dean-facts', () => {
  const build = readFileSync('scripts/build-playground.ts', 'utf8');
  assert.match(build, /EXCLUDED = new Set\(\['jeff-dean-facts'\]\)/);
});

test('playground renders on demand: typing does no rendering work', () => {
  const html = readFileSync('playground/index.html', 'utf8');
  assert.match(html, /<button[^>]*id="render"[^>]*aria-keyshortcuts="Control\+Enter Meta\+Enter"/);
  const main = readFileSync('playground/main.ts', 'utf8');
  // the editor's input handler only refreshes the "edited" state
  assert.match(main, /editor\.addEventListener\('input', refreshEdited\)/);
  assert.doesNotMatch(main, /DEBOUNCE|setTimeout\(render/);
  assert.match(main, /e\.key === 'Enter' && \(e\.ctrlKey \|\| e\.metaKey\)/);
  // the new strip replaces the old one only once it has decoded (no flicker)
  assert.match(main, /await pre\.decode\(\)/);
});

test('playground gallery uses small PNG thumbnails made at build time', () => {
  const build = readFileSync('scripts/build-playground.ts', 'utf8');
  assert.match(build, /new Resvg\(/);
  assert.match(build, /gallery', `\$\{ex\.name\}\.png`/);
  const main = readFileSync('playground/main.ts', 'utf8');
  assert.match(main, /gallery\/\$\{ex\.name\}\.png/);
  assert.match(main, /img\.loading = 'lazy'/);
});

test('playground: format picker, carousel slides, save and open script, responsive layout', () => {
  const html = readFileSync('playground/index.html', 'utf8');
  assert.match(html, /<select id="format">/);
  assert.match(html, /<button[^>]*id="save-script"/);
  assert.match(html, /<input type="file" id="open-file" accept="\.panel,\.txt,text\/plain" hidden>/);
  // the strip comes before the editor in the DOM (narrow screens and screen readers get it first)
  assert.ok(html.indexOf('output-pane') < html.indexOf('editor-pane'));
  const main = readFileSync('playground/main.ts', 'utf8');
  assert.match(main, /&format=/);
  assert.match(main, /'script\.panel'/);
  assert.match(main, /text\/plain;charset=utf-8/);
  const css = readFileSync('playground/style.css', 'utf8');
  assert.match(css, /grid-template-columns: minmax\(300px, 2fr\) 3fr/);
  assert.match(css, /\.output-pane \{ grid-column: 2; grid-row: 1; position: sticky/);
});

// playground/pager.ts: the book viewer's logic, without the DOM.
type Pager = typeof import('../playground/pager.ts');
const pagerPath = '../playground/pager.ts';
const pager = async (): Promise<Pager> => import(pagerPath);

test('playground book viewer: pages, turning, cache, prefetch and download order', async () => {
  const { PageBook, bookKey, clampPage } = await pager();
  const b = new PageBook(bookKey('text', '', ''), 5, 9);
  assert.equal(b.current, 5, 'clamped to the last page');
  assert.equal(new PageBook('k', 5, 0).current, 1);
  assert.equal(clampPage(Number.NaN, 3), 1);
  b.current = 1;
  assert.equal(b.label(), 'Page 1 / 5');
  assert.equal(b.canPrev, false);
  assert.equal(b.canNext, true);
  assert.equal(b.target(-1), undefined);
  assert.equal(b.target(1), 2);
  b.set(1, { svg: '<svg>1</svg>', warnings: ['panel 1: a', 'plan'] });
  assert.equal(b.prefetchTarget(), 2, 'the next page first');
  b.set(2, { svg: '<svg>2</svg>', warnings: ['panel 4: b', 'plan'] });
  assert.equal(b.prefetchTarget(), undefined, 'only the neighbours are prefetched');
  b.current = 3;
  assert.equal(b.prefetchTarget(), 4);
  b.set(4, { svg: '<svg>4</svg>', warnings: [] });
  assert.equal(b.prefetchTarget(), undefined, 'the previous page is drawn already');
  b.set(9, { svg: 'x', warnings: [] });
  assert.equal(b.has(9), false, 'pages past the end are not kept');
  assert.deepEqual(b.missing(), [3, 5]);
  assert.equal(b.all(), undefined);
  assert.deepEqual(b.warnings(), ['panel 1: a', 'plan', 'panel 4: b'], 'page order, each once');
  b.set(3, { svg: '<svg>3</svg>', warnings: [] });
  b.set(5, { svg: '<svg>5</svg>', warnings: [] });
  assert.deepEqual(b.all(), [1, 2, 3, 4, 5].map((i) => `<svg>${i}</svg>`));
  b.current = 5;
  assert.equal(b.canNext, false);
  assert.equal(b.target(1), undefined);
  // another text, style or format is another book
  assert.notEqual(bookKey('a', 'loose', ''), bookKey('a', '', 'loose'));
  assert.notEqual(bookKey('a', '', ''), bookKey('a ', '', ''));
});

test('playground book viewer: swipes, arrow keys and book detection', async () => {
  const { swipeDelta, arrowDelta, looksLikeBook } = await pager();
  assert.equal(swipeDelta(-120, 10), 1, 'swipe left: next page');
  assert.equal(swipeDelta(120, -5), -1, 'swipe right: previous page');
  assert.equal(swipeDelta(-20, 0), 0, 'too short');
  assert.equal(swipeDelta(-80, 120), 0, 'mostly vertical: a scroll');
  assert.equal(arrowDelta('ArrowRight', 'DIV'), 1);
  assert.equal(arrowDelta('ArrowLeft', 'BUTTON'), -1);
  assert.equal(arrowDelta('ArrowLeft', 'TEXTAREA'), 0, 'the editor keeps its arrows');
  assert.equal(arrowDelta('ArrowRight', 'select'), 0);
  assert.equal(arrowDelta('ArrowRight', 'DIV', { alt: true }), 0, 'Alt+Arrow is browser history');
  assert.equal(arrowDelta('ArrowUp', 'DIV'), 0);
  const book = readFileSync('examples/pride-and-tupperware.panel', 'utf8');
  const strip = readFileSync('examples/absolutely-right.panel', 'utf8');
  assert.equal(looksLikeBook(book, ''), true);
  assert.equal(looksLikeBook(strip, ''), false);
  assert.equal(looksLikeBook(strip, 'book'), true);
  assert.equal(looksLikeBook(strip, 'comic'), true);
  assert.equal(looksLikeBook(strip, 'carousel'), false);
  assert.equal(looksLikeBook('format: comic\npanel wide: park\n', ''), true);
  assert.equal(looksLikeBook('format: carousel\npanel wide: park\n', ''), false);
});

test('playground shows a book one page at a time', () => {
  const html = readFileSync('playground/index.html', 'utf8');
  assert.match(html, /id="page-prev" aria-label="Previous page"/);
  assert.match(html, /id="page-next" aria-label="Next page"/);
  assert.match(html, /id="page-indicator"[^>]*aria-live="polite"/);
  const main = readFileSync('playground/main.ts', 'utf8');
  assert.match(main, /renderScript\(b\.text, \{ \.\.\.b\.opts, page \}\)/, 'pages are drawn one at a time');
  assert.match(main, /requestIdleCallback/);
  assert.doesNotMatch(main, /classList\.toggle\('pages'/, 'no stacked pages');
  const css = readFileSync('playground/style.css', 'utf8');
  assert.match(css, /\.book \{[^}]*touch-action: pan-y/);
  assert.match(css, /\.gallery img\.page \{ object-fit: cover; \}/);
});
