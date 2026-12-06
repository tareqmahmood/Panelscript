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
