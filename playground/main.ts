// Panelscript playground: textarea in, SVG strip out, entirely in the browser.
// The strip is shown as an <img> from a blob: URL, so rendered SVG can never run script
// in the page, whatever a script's props contain.
// Rendering is explicit (Render button or Ctrl/Cmd+Enter; also on load, gallery click and style
// change): a render takes ~100 ms, so typing does no rendering work at all.
// A carousel shows its slides in a row and downloads them as separate files. A book shows one page
// at a time (buttons, swipe, arrow keys): each page is drawn only when it is first shown (the
// engine's `page` option, ~0.2-0.7 s a page instead of ~2 s for a whole book), the next one in idle
// time, and the rest when the book is downloaded (one file per page).
import { FORMATS, renderScript, builtinStyles } from '../src/index.ts';
import type { Diagnostic, Format, RenderOptions } from '../src/index.ts';
import { decodeScript, encodeScript } from './share.ts';
import { arrowDelta, bookKey, looksLikeBook, PageBook, swipeDelta } from './pager.ts';
import type { PageEntry } from './pager.ts';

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
const outputPane = $<HTMLElement>('output-pane');
const bookBox = $<HTMLDivElement>('book');
const pageImg = $<HTMLImageElement>('page');
const btnPrev = $<HTMLButtonElement>('page-prev');
const btnNext = $<HTMLButtonElement>('page-next');
const pageLabel = $<HTMLSpanElement>('page-indicator');

let lastSvg = '';
/** The images to download: carousel slides, otherwise just the strip (a book downloads its pages). */
let lastSvgs: string[] = [];
let slideUrls: string[] = [];
/** The book on show: its pages (drawn on demand) and what to draw them from. Null for other formats. */
interface Book {
  pages: PageBook;
  text: string;
  opts: RenderOptions;
  diagnostics: Diagnostic[];
  title: string;
}
let book: Book | null = null;
let pageUrl = '';
/** Bumped by every page turn: a page that decodes after a later turn is not shown. */
let pageSeq = 0;
/** The page the latest turn is heading for (turns pile up while a page decodes). */
let pageWanted: number | undefined;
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
  bookBox.hidden = true;
  return true;
}

/** Show carousel slides in a row, once they have all decoded. */
async function showSlides(svgs: string[], seq: number): Promise<boolean> {
  const urls = svgs.map((svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
  const imgs = urls.map((url, i) => {
    const img = new Image();
    img.src = url;
    img.alt = `Slide ${i + 1} of ${urls.length}`;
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
  bookBox.hidden = true;
  return true;
}

// ---------- book: one page at a time ----------
/** Draw one page of the book (synchronous: ~0.2-0.7 s) and keep it. */
function drawPage(b: Book, page: number): PageEntry {
  let entry: PageEntry;
  try {
    const r = renderScript(b.text, { ...b.opts, page });
    entry = { svg: r.svg, warnings: r.warnings };
  } catch (e) {
    entry = { svg: '', warnings: [`page ${page}: internal error: ${e instanceof Error ? e.message : String(e)}`] };
  }
  b.pages.set(page, entry);
  return entry;
}

/** Show a drawn page once it has decoded, unless another render or page turn came since. */
async function showPage(b: Book, page: number, entry: PageEntry, seq: number, ps: number): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([entry.svg], { type: 'image/svg+xml' }));
  const pre = new Image();
  pre.src = url;
  await pre.decode().catch(() => undefined);
  if (seq !== renderSeq || ps !== pageSeq || book !== b) {
    URL.revokeObjectURL(url);
    return false;
  }
  pageImg.src = url;
  pageImg.alt = `Page ${page} of ${b.pages.pages}`;
  if (pageUrl) URL.revokeObjectURL(pageUrl);
  pageUrl = url;
  b.pages.current = page;
  pageWanted = undefined;
  bookBox.hidden = false;
  stripImg.hidden = true;
  slidesBox.hidden = true;
  if (!busy) stripBox.classList.remove('busy');
  updatePageNav();
  // a new page starts at its top
  stripBox.scrollTop = 0;
  if (bookBox.getBoundingClientRect().top < 0) bookBox.scrollIntoView({ block: 'start' });
  return true;
}

function updatePageNav(): void {
  const b = book;
  if (!b) return;
  btnPrev.disabled = busy || !b.pages.canPrev;
  btnNext.disabled = busy || !b.pages.canNext;
  const label = b.pages.label();
  if (pageLabel.textContent !== label) pageLabel.textContent = label;
}

/** Turn `delta` pages (drawing the page first if needed). Ignored during a render and past either end. */
async function turnPage(delta: number): Promise<void> {
  const b = book;
  if (!b || busy || bookBox.hidden) return;
  const from = pageWanted ?? b.pages.current;
  const page = from + delta;
  if (delta === 0 || page < 1 || page > b.pages.pages) return;
  const seq = renderSeq;
  const ps = ++pageSeq;
  pageWanted = page;
  let entry = b.pages.get(page);
  let ms: number | undefined;
  if (!entry) {
    stripBox.classList.add('busy');
    setStatus(`Rendering page ${page}\u2026`);
    await nextPaint();
    if (seq !== renderSeq || ps !== pageSeq || book !== b) return;
    const t0 = performance.now();
    entry = drawPage(b, page);
    ms = Math.round(performance.now() - t0);
    stripBox.classList.remove('busy');
  }
  if (!(await showPage(b, page, entry, seq, ps))) return;
  showDiagnostics(b.diagnostics, b.pages.warnings());
  if (ms !== undefined) setStatus(`Rendered page ${page} in ${ms} ms`);
  schedulePrefetch();
}

const idle = (fn: () => void): void => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 3000 });
  else setTimeout(fn, 250);
};

/** Once the page on show has settled, draw the next one (or the previous) so turning to it is instant. */
function schedulePrefetch(): void {
  const b = book;
  const seq = renderSeq;
  const ps = pageSeq;
  idle(() => {
    if (book !== b || !b || seq !== renderSeq || ps !== pageSeq || busy) return;
    const page = b.pages.prefetchTarget();
    if (page === undefined) return;
    drawPage(b, page);
    showDiagnostics(b.diagnostics, b.pages.warnings());
  });
}

/** Every page of the book, drawing the missing ones (a page per frame, so the status can say how far). */
async function allPages(b: Book): Promise<string[] | null> {
  const missing = b.pages.missing();
  if (missing.length) {
    const before = statusText;
    const seq = renderSeq;
    for (const [k, page] of missing.entries()) {
      setStatus(`Rendering page ${page} for download (${k + 1} of ${missing.length})\u2026`);
      await nextPaint();
      if (seq !== renderSeq || book !== b) return null;
      if (!b.pages.has(page)) drawPage(b, page);
    }
    showDiagnostics(b.diagnostics, b.pages.warnings());
    setStatus(before);
  }
  return b.pages.all() ?? null;
}

btnPrev.addEventListener('click', () => void turnPage(-1));
btnNext.addEventListener('click', () => void turnPage(1));
// Left and right arrows turn pages while the strip side has focus (the editor keeps its arrows)
outputPane.addEventListener('keydown', (e) => {
  const d = arrowDelta(e.key, (e.target as HTMLElement).tagName, { alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey });
  if (!d || !book || bookBox.hidden) return;
  e.preventDefault();
  void turnPage(d);
});
// Swipe left for the next page, right for the previous (touch-action: pan-y keeps vertical scrolling)
let swipeFrom: { id: number; x: number; y: number } | null = null;
bookBox.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || (e.target as HTMLElement).closest('button')) return;
  swipeFrom = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
bookBox.addEventListener('pointerup', (e) => {
  const from = swipeFrom;
  swipeFrom = null;
  if (!from || from.id !== e.pointerId) return;
  const d = swipeDelta(e.clientX - from.x, e.clientY - from.y);
  if (d) void turnPage(d);
});
bookBox.addEventListener('pointercancel', () => (swipeFrom = null));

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

/**
 * Render the editor's script. A book shows one page: `first` starts at page 1 (a new script: an
 * example, a file, a link); `keep` stays on the page shown, if the book still has it (Render,
 * Ctrl/Cmd+Enter, a style or format change while editing).
 */
async function render(at: 'keep' | 'first' = 'keep'): Promise<void> {
  const seq = ++renderSeq;
  busy = true;
  updatePageNav();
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
  let pages = 1;
  let page: number | undefined;
  const opts: RenderOptions = { style: style || undefined, format: isFormat(fmt) ? fmt : undefined };
  try {
    // a book: draw just the page to show
    const want = at === 'first' ? 1 : (pageWanted ?? book?.pages.current ?? 1);
    let r = renderScript(text, looksLikeBook(text, fmt) ? { ...opts, page: want } : opts);
    // not a book after all (a carousel): draw every slide
    if (r.page !== undefined && r.format !== 'book' && r.pages > 1) r = renderScript(text, opts);
    ({ svg, svgs, format, diagnostics, warnings, pages, page } = r);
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
  if (!errors && svg && format === 'book') {
    // a book: one page at a time, the others drawn when turned to
    const pb = new PageBook(bookKey(text, style, fmt), pages, page ?? 1);
    if (page !== undefined) pb.set(page, { svg, warnings });
    else svgs.forEach((s, i) => pb.set(i + 1, { svg: s, warnings: i === 0 ? warnings : [] }));
    const b: Book = { pages: pb, text, opts, diagnostics, title: titleOf(text) };
    book = b;
    lastSvg = svg;
    lastSvgs = [];
    lastTitle = b.title;
    pageWanted = undefined;
    const ps = ++pageSeq;
    showDiagnostics(diagnostics, pb.warnings());
    if (!(await showPage(b, pb.current, pb.get(pb.current)!, seq, ps))) return;
    stripBox.classList.remove('stale');
    msg = `Rendered page ${pb.current} of ${pages} in ${ms} ms`;
    schedulePrefetch();
  } else if (!errors && svg) {
    lastSvg = svg;
    // a carousel's slides are shown in a row and downloaded one file each
    const many = format === 'carousel' && svgs.length > 1;
    lastSvgs = many ? svgs : [svg];
    lastTitle = titleOf(text);
    if (!(await (many ? showSlides(svgs, seq) : showSvg(svg, seq)))) return;
    book = null;
    stripBox.classList.remove('stale');
    msg = `Rendered in ${ms} ms${many ? `: ${svgs.length} slides` : ''}`;
  } else if (!lastSvg && svg) {
    // No good render yet (e.g. a broken shared link): show the library's error sheet.
    if (!(await showSvg(svg, seq))) return;
    book = null;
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
  updatePageNav();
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

/** File names for n images: `title.svg`, or `title-1.svg`, `title-2.svg`, ... for slides and pages. */
const names = (ext: string, n: number): string[] =>
  n > 1 ? Array.from({ length: n }, (_v, i) => `${slug(lastTitle)}-${i + 1}.${ext}`) : [`${slug(lastTitle)}.${ext}`];

/** The images to download: every page of a book (drawing the missing ones), else the last render's. */
async function imagesToDownload(): Promise<string[]> {
  await renderIfEdited();
  if (!book) return lastSvgs;
  btnSvg.disabled = btnPng.disabled = true;
  try {
    return (await allPages(book)) ?? [];
  } finally {
    btnSvg.disabled = btnPng.disabled = !lastSvg;
  }
}

btnSvg.addEventListener('click', async () => {
  const svgs = await imagesToDownload();
  const files = names('svg', svgs.length);
  svgs.forEach((svg, i) => download(new Blob([svg], { type: 'image/svg+xml' }), files[i]!));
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
  const svgs = await imagesToDownload();
  if (!svgs.length) return;
  try {
    const files = names('png', svgs.length);
    for (let i = 0; i < svgs.length; i++) download(await toPng(svgs[i]!), files[i]!);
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
  void render('first');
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
  void render('first');
  editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

for (const ex of EXAMPLES) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  const img = document.createElement('img');
  img.src = `gallery/${ex.name}.png`; // small PNG made at build time; the script is inlined
  img.alt = '';
  if (/^page\b/m.test(ex.text)) img.className = 'page'; // a book: show the top of page 1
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
  if (await loadFromHash()) void render('first');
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
  void render('first');
})();
