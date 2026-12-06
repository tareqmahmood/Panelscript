// Make Panelscript's docs/img/demo.gif: a comic coming to life as its script is typed into the
// real playground. Lives outside the repo; see README.md next to this file.
//
// How: serve the repo's playground/dist on localhost, drive a headless Chromium over CDP (cdp.ts),
// type the script in steps with Input.insertText, press Render, screenshot the editor and strip
// after each step, then encode the frames with the zero-dependency GIF writer (gif.ts).
// Frame timing is assigned, not recorded, so the GIF is the same on any machine.
//   node demo-gif.ts [--repo path] [--out file.gif] [--frames dir]   (--frames writes every frame as PNG)
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { Browser, sleep } from './cdp.ts';
import { ColorHistogram, GifWriter } from './gif.ts';
import { decodePng, encodePng } from './png.ts';

declare const Buffer: { from(s: string, enc: 'base64'): Uint8Array };

const arg = (name: string): string | undefined => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const REPO = resolve(arg('--repo') ?? process.env.PANELSCRIPT_REPO ?? process.cwd());
const ROOT = join(REPO, 'playground/dist');
const OUT = arg('--out') ?? join(REPO, 'docs/img/demo.gif');
const FRAMES_DIR = arg('--frames');
/** The capture: the editor and the strip side by side, in CSS px at device scale 1. */
const W = 1000, H = 560;

/** The finished script is the example itself, so the GIF ends on exactly what the README shows. */
const FINAL = readFileSync(join(REPO, 'examples/absolutely-right.panel'), 'utf8').trimEnd();

// Layout for the capture: the playground's own page, trimmed to the editor and strip. The editor
// soft-wraps so whole lines stay in view at GIF size; the strip gets the wider column.
const DEMO_CSS = `
  header.site, .examples, footer.site, .output-pane .actions, .editor-pane .style-pick { display: none !important; }
  .workspace { grid-template-columns: 346px 1fr !important; gap: 14px !important; padding: 12px !important; }
  textarea { height: 444px !important; min-height: 0 !important; resize: none !important; white-space: pre-wrap !important;
    overflow-wrap: anywhere; font-size: 11px !important; line-height: 1.5 !important; padding: 8px 10px !important; }
  .strip-box { min-height: 250px; }
  .output-pane .strip-box { max-height: none !important; overflow: visible !important; }
  .diagnostics button { font-size: 12.5px !important; }
  #demo-cursor { position: fixed; z-index: 9; width: 18px; height: 24px; pointer-events: none; display: none; }
`;
const CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 24" width="18" height="24"><path d="M1.5 1.5v18l4.6-4.3 3 6.8 3.2-1.4-3-6.7h6.3z" fill="#fff" stroke="#1b1a19" stroke-width="1.6" stroke-linejoin="round"/></svg>`;

// ---------- server ----------
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};
if (!existsSync(join(ROOT, 'index.html'))) throw new Error(`no playground build in ${ROOT}: run \`npm run build:playground\` in the repo first`);
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split(/[?#]/)[0] ?? '/');
  let file = resolve(join(ROOT, path));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return void res.writeHead(403).end();
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise<void>((res) => server.listen(0, '127.0.0.1', () => res()));
const addr = server.address();
const port = typeof addr === 'object' && addr ? addr.port : 0;

// ---------- browser ----------
const browser = await Browser.launch();
const page = browser;
await page.send('Page.enable');
await page.send('Page.setBypassCSP', { enabled: true }); // to add the capture's <style>
await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await page.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

const waitFor = async (expr: string, what: string): Promise<void> => {
  for (let i = 0; i < 300; i++) {
    if (await page.eval<boolean>(expr).catch(() => false)) return;
    await sleep(50);
  }
  throw new Error(`timed out waiting for ${what}`);
};
const RENDER_DONE = `(() => { const b = document.getElementById('render'); const s = document.getElementById('status');
  return !!b && !b.disabled && !!s && !/Rendering/.test(s.textContent ?? '') && (s.textContent ?? '') !== ''; })()`;
await waitFor(RENDER_DONE, 'the first render');

// Start from an empty editor and an empty strip box (the first render showed the example).
await page.eval(`(() => {
  const st = document.createElement('style'); st.textContent = ${JSON.stringify(DEMO_CSS)}; document.head.append(st);
  const c = document.createElement('div'); c.id = 'demo-cursor'; c.innerHTML = ${JSON.stringify(CURSOR_SVG)}; document.body.append(c);
  const ed = document.getElementById('script'); ed.value = ''; ed.dispatchEvent(new Event('input'));
  const img = document.getElementById('strip'); img.hidden = true; img.removeAttribute('src');
  ed.focus(); ed.setSelectionRange(0, 0);
})()`);
await sleep(100);

// ---------- frames ----------
interface Frame { png: Uint8Array; delayMs: number }
const frames: Frame[] = [];
const clip = await page.eval<{ x: number; y: number }>(`(() => { const r = document.querySelector('.workspace').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);

/** Two animation frames, so the last change has painted. */
const settle = (): Promise<unknown> => page.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');

async function snap(delayMs: number): Promise<void> {
  await settle();
  const r = (await page.send('Page.captureScreenshot', { format: 'png', clip: { x: clip.x, y: clip.y, width: W, height: H, scale: 1 } })) as { data: string };
  const png = Buffer.from(r.data, 'base64');
  const last = frames[frames.length - 1];
  if (last && last.png.length === png.length && last.png.every((v, i) => v === png[i])) last.delayMs += delayMs;
  else frames.push({ png, delayMs });
}

// Typing rhythm from a seeded PRNG, so the GIF is reproducible.
let seed = 20261206;
const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

const caretTo = (index: number): Promise<unknown> =>
  page.eval(`(() => { const ed = document.getElementById('script'); ed.focus(); ed.setSelectionRange(${index}, ${index}); })()`);
const editorText = (): Promise<string> => page.eval<string>(`document.getElementById('script').value`);

/**
 * Type `text` at the caret a few characters per frame. `speed` is roughly characters per frame;
 * a line break pauses a little longer, as a typist does.
 */
async function type(text: string, speed = 4, msPerFrame = 50): Promise<void> {
  await hideCursor();
  let i = 0;
  while (i < text.length) {
    const nl = text.indexOf('\n', i);
    let n = Math.max(1, Math.round(speed * (0.6 + 0.8 * rnd())));
    if (nl === i) n = 1;
    else if (nl > i) n = Math.min(n, nl - i);
    const chunk = text.slice(i, i + n);
    await page.send('Input.insertText', { text: chunk });
    i += n;
    await snap(chunk === '\n' ? msPerFrame + 90 : msPerFrame);
  }
}

/** Put the caret right after the first occurrence of `anchor` (after `after` if given). */
async function caretAfter(anchor: string, after = ''): Promise<void> {
  const text = await editorText();
  const from = after ? text.indexOf(after) : 0;
  const at = text.indexOf(anchor, from);
  if (from < 0 || at < 0) throw new Error(`demo: '${anchor}' not found in the editor`);
  await caretTo(at + anchor.length);
}

async function hideCursor(): Promise<void> {
  await page.eval(`document.getElementById('demo-cursor').style.display = 'none'`);
}

/** Move the pointer to Render, click it, wait for the render, and hold on the result. */
async function render(holdMs: number): Promise<void> {
  const b = await page.eval<{ x: number; y: number }>(`(() => { const r = document.getElementById('render').getBoundingClientRect(); return { x: r.left + r.width * 0.35, y: r.top + r.height * 0.6 }; })()`);
  await page.eval(`(() => { const c = document.getElementById('demo-cursor'); c.style.display = 'block'; c.style.left = '${b.x - 2}px'; c.style.top = '${b.y - 2}px'; })()`);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b.x, y: b.y });
  await snap(250);
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 });
  await sleep(50);
  await waitFor(RENDER_DONE, 'a render');
  await snap(holdMs);
  // the pointer leaves, so the editor gets the focus back for typing
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: H - 5 });
}

// ---------- the story ----------
const lines = FINAL.split('\n');
const at = (prefix: string): string => {
  const l = lines.find((s) => s.trimStart().startsWith(prefix));
  if (!l) throw new Error(`demo: no line starting '${prefix}' in the example`);
  return l;
};
const header = lines.slice(0, lines.findIndex((l) => l.startsWith('panel'))).join('\n'); // title + characters
const panels = FINAL.slice(FINAL.indexOf('panel')).split('\n\n');
if (panels.length !== 4) throw new Error('demo: expected four panels in absolutely-right.panel');
const [p1, p2, p3, p4] = panels as [string, string, string, string];
const amara1 = at('amara (standing, pointing at rex');
const rex1 = p1.split('\n')[2]!;

await snap(500);

// 1. title, cast, and panel 1 with Amara alone (before she points)
const header0 = header.split('\n');
await type(header0[0]! + '\n\n', 9);
for (const l of header0.slice(2)) await type(l + '\n', l ? 11 : 1);
await type(p1.split('\n')[0]! + '\n', 8);
await type(amara1.replace('pointing at rex, ', ''), 6);
await render(1200);

// 2. Rex answers (not joyful yet)
await type('\n' + rex1.replace(', joyful', ''), 6);
await render(1000);

// 3. direction: Amara points at Rex, Rex is delighted
await caretAfter('standing, ', 'amara (');
await type('pointing at rex, ', 4);
await caretAfter('(sitting', 'rex (');
await type(', joyful', 4);
await render(1400);

// 4. panel 2, with a typo
const text3 = await editorText();
await caretTo(text3.length);
const p2typo = p2.replace('rex (sitting', 'rex (sittin');
if (p2typo === p2) throw new Error('demo: panel 2 has no "rex (sitting" for the typo');
await type('\n\n' + p2typo, 8);
await render(2000);
await caretAfter('rex (sittin', 'Wait.');
await type('g', 1);
await snap(250);
await render(1100);

// 5. the close-ups and the punchline
const text4 = await editorText();
await caretTo(text4.length);
await type('\n\n' + p3 + '\n\n' + p4, 7);
await render(3000);

if ((await editorText()) !== FINAL) throw new Error('demo: the editor does not end on the example script');
await browser.close();
server.close();

// ---------- encode ----------
console.log(`demo: ${frames.length} frames captured; building the palette`);
const hist = new ColorHistogram();
for (const f of frames) hist.add(decodePng(f.png).data);
const palette = hist.palette(255);
const gif = new GifWriter(W, H, palette);
if (FRAMES_DIR) mkdirSync(FRAMES_DIR, { recursive: true });
frames.forEach((f, i) => {
  const img = decodePng(f.png);
  if (img.width !== W || img.height !== H) throw new Error(`demo: frame ${i} is ${img.width}x${img.height}`);
  gif.addFrame(img.data, f.delayMs);
  if (FRAMES_DIR) writeFileSync(join(FRAMES_DIR, `frame-${String(i).padStart(3, '0')}.png`), encodePng(img));
});
const bytes = gif.finish();
writeFileSync(OUT, bytes);
console.log(`demo: wrote ${OUT}: ${(bytes.length / 1024 / 1024).toFixed(2)} MB, ${gif.frames} frames, ` +
  `${(gif.durationMs / 1000).toFixed(1)} s, ${hist.counts.size} colours -> ${palette.length}`);
