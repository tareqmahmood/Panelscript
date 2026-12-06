// Panelscript playground: textarea in, SVG strip out, entirely in the browser.
// The strip is shown as an <img> from a blob: URL, so rendered SVG can never run script
// in the page, whatever a script's props contain.
// Rendering is explicit (Render button or Ctrl/Cmd+Enter; also on load, gallery click and style
// change): a render takes ~100 ms, so typing does no rendering work at all.
// A carousel shows its slides in a row and downloads them as separate files; so does a book its pages.
import { FORMATS, renderScript, builtinStyles } from '../src/index.ts';
import type { Diagnostic, Format } from '../src/index.ts';
import { decodeScript, encodeScript } from './share.ts';

interface Example { name: string; title: string; text: string }
/** Injected at build time by scripts/build-playground.ts. */
declare const __EXAMPLES__: Example[];
const EXAMPLES: Example[] = __EXAMPLES__;
const START = 'absolutely-right';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`playground: missing #${id}`);
  return el as T;
};

const editor = $<HTMLTextAreaElement>('script');
const styleSel = $<HTMLSelectElement>('style');
const formatSel = $<HTMLSelectElement>('format');
const slidesBox = $<HTMLDivElement>('slides');
const diagList = $<HTMLUListElement>('diagnostics');
const status = $<HTMLParagraphElement>('status');
const stripImg = $<HTMLImageElement>('strip');
const stripBox = $<HTMLDivElement>('strip-box');
const gallery = $<HTMLUListElement>('gallery');
const btnSvg = $<HTMLButtonElement>('download-svg');
const btnPng = $<HTMLButtonElement>('download-png');
const btnLink = $<HTMLButtonElement>('copy-link');
const btnRender = $<HTMLButtonElement>('render');
const btnSave = $<HTMLButtonElement>('save-script');
const btnOpen = $<HTMLButtonElement>('open-script');
const fileInput = $<HTMLInputElement>('open-file');

let lastSvg = '';
/** The images to download: carousel slides, otherwise just the strip. */
let lastSvgs: string[] = [];
let slideUrls: string[] = [];
let lastTitle = 'panelscript';
let stripUrl = '';
let hashSeq = 0;
let renderSeq = 0;
let busy = false;
/** What the strip and the diagnostics currently show: the text and style of the last render. */
let rendered: { text: string; style: string; format: string } | null = null;
let statusText = '';

if (/Mac|iPhone|iPad/.test(navigator.platform)) $('render-key').textContent = '\u2318 Enter';

// ---------- styles ----------
for (const name of Object.keys(builtinStyles)) {
  const o = document.createElement('option');
  o.value = name;
  o.textContent = name;
  styleSel.append(o);
}

// ---------- formats ----------
for (const name of FORMATS) {
  const o = document.createElement('option');
  o.value = name;
  o.textContent = name;
  formatSel.append(o);
}
const isFormat = (v: string): v is Format => (FORMATS as readonly string[]).includes(v);

// ---------- render ----------
const titleOf = (text: string): string => {
  const m = /^\s*title:\s*(.+)$/m.exec(text);
  return m?.[1]?.trim() || 'panelscript';
};
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'panelscript';

/** Show an SVG once it has decoded, so the old strip stays up until the new one can be drawn. */
async function showSvg(svg: string, seq: number): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const pre = new Image();
  pre.src = url;
  try {
    await pre.decode();
  } catch {
    // a decode failure still gets shown (the broken-image state is the honest answer)
  }
  if (seq !== renderSeq) {
    URL.revokeObjectURL(url);
    return false;
  }
  stripImg.src = url;
  if (stripUrl) URL.revokeObjectURL(stripUrl);
  stripUrl = url;
  stripImg.hidden = false;
  slidesBox.hidden = true;
  return true;
}

/** Show carousel slides (or book pages) in a row, once they have all decoded. */
async function showSlides(svgs: string[], seq: number, unit = 'Slide'): Promise<boolean> {
  const urls = svgs.map((svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
  const imgs = urls.map((url, i) => {
    const img = new Image();
    img.src = url;
    img.alt = `${unit} ${i + 1} of ${urls.length}`;
    img.setAttribute('role', 'listitem');
    return img;
  });
  await Promise.all(imgs.map((img) => img.decode().catch(() => undefined)));
  if (seq !== renderSeq) {
    for (const u of urls) URL.revokeObjectURL(u);
    return false;
  }
  slidesBox.replaceChildren(...imgs);
  for (const u of slideUrls) URL.revokeObjectURL(u);
  slideUrls = urls;
  slidesBox.hidden = false;
  stripImg.hidden = true;
  return true;
}

const nextPaint = (): Promise<void> => new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));

function setStatus(text: string): void {
  statusText = text;
  refreshEdited();
}

/** Mark the strip as out of date while the editor differs from what was last rendered. */
function refreshEdited(): void {
  const edited = !busy && !!rendered && (rendered.text !== editor.value || rendered.style !== styleSel.value || rendered.format !== formatSel.value);
  stripBox.classList.toggle('edited', edited);
  status.classList.toggle('edited', edited);
  status.textContent = edited ? 'Edited: press Render to update' : statusText;
}

async function render(): Promise<void> {
  const seq = ++renderSeq;
  busy = true;
  stripBox.classList.add('busy');
  btnRender.disabled = true;
  setStatus('Rendering\u2026');
  await nextPaint(); // let "Rendering..." paint before the main thread is busy
  if (seq !== renderSeq) return;
  const text = editor.value;
  const style = styleSel.value;
  const fmt = formatSel.value;
  const t0 = performance.now();
  let svg = '';
  let svgs: string[] = [];
  let format: Format = 'strip';
  let diagnostics: Diagnostic[] = [];
  let warnings: string[] = [];
  try {
    ({ svg, svgs, format, diagnostics, warnings } = renderScript(text, { style: style || undefined, format: isFormat(fmt) ? fmt : undefined }));
  } catch (e) {
    warnings = [`internal error: ${e instanceof Error ? e.message : String(e)}`];
    diagnostics = [{ severity: 'error', line: 1, col: 1, endCol: 1, code: 'internal', message: 'The renderer crashed on this script. Please report it.' }];
  }
  const ms = Math.round(performance.now() - t0);
  rendered = { text, style, format: fmt };
  showDiagnostics(diagnostics, warnings);
  void updateHash(text);
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  let msg: string;
  if (!errors && svg) {
    lastSvg = svg;
    // a carousel's slides and a book's pages are shown in a row and downloaded one file each
    const many = (format === 'carousel' || format === 'book') && svgs.length > 1;
    lastSvgs = many ? svgs : [svg];
    lastTitle = titleOf(text);
    if (!(await (many ? showSlides(svgs, seq, format === 'book' ? 'Page' : 'Slide') : showSvg(svg, seq)))) return;
    stripBox.classList.remove('stale');
    msg = `Rendered in ${ms} ms${many ? `: ${svgs.length} ${format === 'book' ? 'pages' : 'slides'}` : ''}`;
  } else if (!lastSvg && svg) {
    // No good render yet (e.g. a broken shared link): show the library's error sheet.
    if (!(await showSvg(svg, seq))) return;
    stripBox.classList.remove('stale');
    msg = `${errors} error${errors === 1 ? '' : 's'}`;
  } else {
    stripBox.classList.add('stale');
    msg = `${errors} error${errors === 1 ? '' : 's'}: showing the last good render`;
  }
  busy = false;
  stripBox.classList.remove('busy');
  btnRender.disabled = false;
  btnSvg.disabled = btnPng.disabled = !lastSvg;
  setStatus(msg);
}

/** Render unless the strip already shows the editor's text and style. */
async function renderIfEdited(): Promise<void> {
  if (!rendered || rendered.text !== editor.value || rendered.style !== styleSel.value || rendered.format !== formatSel.value) await render();
}

function showDiagnostics(diags: Diagnostic[], warnings: string[]): void {
  diagList.replaceChildren();
  const sorted = [...diags].sort((a, b) => (a.severity === b.severity ? a.line - b.line : a.severity === 'error' ? -1 : 1));
  for (const d of sorted) {
    const li = document.createElement('li');
    li.className = d.severity;
    const btn = document.createElement('button');
    btn.type = 'button';
    const loc = document.createElement('span');
    loc.className = 'loc';
    loc.textContent = `${d.line}:${d.col}`;
    const msg = document.createElement('span');
    msg.className = 'msg';
    msg.textContent = d.message;
    btn.append(loc, msg);
    if (d.fix) {
      const fix = document.createElement('span');
      fix.className = 'fix';
      fix.textContent = `fix: ${d.fix}`;
      btn.append(fix);
    }
    btn.title = `${d.severity} ${d.code}: go to line ${d.line}`;
    btn.addEventListener('click', () => selectLine(d.line));
    li.append(btn);
    diagList.append(li);
  }
  for (const w of warnings) {
    const li = document.createElement('li');
    li.className = 'note';
    li.textContent = w;
    diagList.append(li);
  }
  diagList.hidden = !diagList.childElementCount;
}

function selectLine(line: number): void {
  const lines = editor.value.split('\n');
  const n = Math.max(1, Math.min(line, lines.length));
  let start = 0;
  for (let i = 0; i < n - 1; i++) start += lines[i]!.length + 1;
  const end = start + (lines[n - 1]?.length ?? 0);
  editor.focus();
  editor.setSelectionRange(start, end);
  const lh = parseFloat(getComputedStyle(editor).lineHeight) || 20;
  editor.scrollTop = Math.max(0, (n - 1) * lh - editor.clientHeight / 3);
}

// ---------- share ----------
/** The format was picked for this phone, not by the user: keep it out of the share link. */
let phoneDefault = false;

async function updateHash(text: string): Promise<void> {
  const seq = ++hashSeq;
  const enc = await encodeScript(text);
  if (seq !== hashSeq) return;
  const params =
    (styleSel.value ? `&style=${encodeURIComponent(styleSel.value)}` : '') +
    (formatSel.value && !phoneDefault ? `&format=${encodeURIComponent(formatSel.value)}` : '');
  history.replaceState(null, '', `#${enc}${params}`);
}

async function loadFromHash(): Promise<boolean> {
  const [body = '', ...rest] = location.hash.replace(/^#/, '').split('&');
  const text = await decodeScript(body);
  if (text === null) return false;
  const style = rest.find((p) => p.startsWith('style='))?.slice(6);
  styleSel.value = style && Object.hasOwn(builtinStyles, decodeURIComponent(style)) ? decodeURIComponent(style) : '';
  const format = decodeURIComponent(rest.find((p) => p.startsWith('format='))?.slice(7) ?? '');
  formatSel.value = isFormat(format) ? format : '';
  phoneDefault = false;
  editor.value = text;
  return true;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** File names for the images: `title.svg`, or `title-1.svg`, `title-2.svg`, ... for carousel slides. */
const names = (ext: string): string[] =>
  lastSvgs.length > 1 ? lastSvgs.map((_s, i) => `${slug(lastTitle)}-${i + 1}.${ext}`) : [`${slug(lastTitle)}.${ext}`];

btnSvg.addEventListener('click', async () => {
  await renderIfEdited();
  const files = names('svg');
  lastSvgs.forEach((svg, i) => download(new Blob([svg], { type: 'image/svg+xml' }), files[i]!));
});

async function toPng(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // 2x for a strip; social formats are already 1080 px wide, their native size
    const scale = img.naturalWidth >= 1080 && img.naturalWidth < 1200 ? 1 : 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
    if (!png) throw new Error('PNG encoding failed');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

btnPng.addEventListener('click', async () => {
  await renderIfEdited();
  if (!lastSvgs.length) return;
  try {
    const files = names('png');
    for (let i = 0; i < lastSvgs.length; i++) download(await toPng(lastSvgs[i]!), files[i]!);
  } catch (e) {
    setStatus(`PNG export failed: ${e instanceof Error ? e.message : String(e)}`);
  }
});

// Save the editor text as a .panel file: no render needed, works with errors in the script.
btnSave.addEventListener('click', () => {
  const m = /^\s*title:\s*(.+)$/m.exec(editor.value);
  const name = m?.[1]?.trim() ? `${slug(m[1].trim())}.panel` : 'script.panel';
  download(new Blob([editor.value], { type: 'text/plain;charset=utf-8' }), name);
});

btnOpen.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const f = fileInput.files?.[0];
  fileInput.value = '';
  if (!f) return;
  editor.value = await f.text();
  editor.scrollTop = 0;
  void render();
});

btnLink.addEventListener('click', async () => {
  // the link carries the editor's text as it is now, rendered or not
  await updateHash(editor.value);
  const label = btnLink.textContent;
  try {
    await navigator.clipboard.writeText(location.href);
    btnLink.textContent = 'Copied';
  } catch {
    window.prompt('Copy this link:', location.href);
  }
  setTimeout(() => (btnLink.textContent = label), 1500);
});

// ---------- editor ----------
// Typing only compares strings (to show "edited"); rendering waits for Render or Ctrl/Cmd+Enter.
editor.addEventListener('input', refreshEdited);
styleSel.addEventListener('change', () => void render());
formatSel.addEventListener('change', () => {
  phoneDefault = false;
  void render();
});
btnRender.addEventListener('click', () => void render());

// Tab indents (indentation matters in .panel scripts). Press Esc first to Tab out of the editor.
let tabEscapes = false;
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    void render();
    return;
  }
  if (e.key === 'Escape') {
    tabEscapes = true;
    return;
  }
  if (e.key === 'Tab' && !e.shiftKey && !tabEscapes && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    const { selectionStart: s, selectionEnd: end } = editor;
    editor.setRangeText('  ', s, end, 'end');
    refreshEdited();
  }
  tabEscapes = false;
});

// ---------- gallery ----------
function loadExample(ex: Example): void {
  editor.value = ex.text;
  editor.scrollTop = 0;
  void render();
  editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

for (const ex of EXAMPLES) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  const img = document.createElement('img');
  img.src = `gallery/${ex.name}.png`; // small PNG made at build time; the script is inlined
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  const cap = document.createElement('span');
  cap.textContent = ex.title;
  btn.append(img, cap);
  btn.title = `Load "${ex.title}" into the editor`;
  btn.addEventListener('click', () => loadExample(ex));
  li.append(btn);
  gallery.append(li);
}

window.addEventListener('hashchange', async () => {
  if (await loadFromHash()) void render();
});

// ---------- start ----------
/** A phone: a narrow screen, or a touch screen up to a large phone in landscape. */
const isPhone = (): boolean => window.matchMedia('(max-width: 600px), (pointer: coarse) and (max-width: 860px)').matches;

void (async () => {
  if (!(await loadFromHash())) {
    const start = EXAMPLES.find((e) => e.name === START) ?? EXAMPLES[0];
    editor.value = start?.text ?? '';
  }
  // On a phone the first render is the whole comic in one 4:5 image, and the picker says so.
  // Only when nothing chose a format: not the link's &format=, not the script's own format: line.
  // Nothing is stored; changing the picker always wins. A script with page lines is a book.
  if (!formatSel.value && isPhone() && !/^\s*format\s*:/m.test(editor.value) && !/^page\b/m.test(editor.value)) {
    formatSel.value = 'mobile';
    phoneDefault = true;
  }
  void render();
})();
