// Panelscript playground: textarea in, SVG strip out, entirely in the browser.
// The strip is shown as an <img> from a blob: URL, so rendered SVG can never run script
// in the page, whatever a script's props contain.
import { renderScript, builtinStyles } from '../src/index.ts';
import type { Diagnostic } from '../src/index.ts';
import { decodeScript, encodeScript } from './share.ts';

interface Example { name: string; title: string; text: string }
/** Injected at build time by scripts/build-playground.ts. */
declare const __EXAMPLES__: Example[];
const EXAMPLES: Example[] = __EXAMPLES__;
const START = 'absolutely-right';
const DEBOUNCE_MS = 150;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`playground: missing #${id}`);
  return el as T;
};

const editor = $<HTMLTextAreaElement>('script');
const styleSel = $<HTMLSelectElement>('style');
const diagList = $<HTMLUListElement>('diagnostics');
const status = $<HTMLParagraphElement>('status');
const stripImg = $<HTMLImageElement>('strip');
const stripBox = $<HTMLDivElement>('strip-box');
const gallery = $<HTMLUListElement>('gallery');
const btnSvg = $<HTMLButtonElement>('download-svg');
const btnPng = $<HTMLButtonElement>('download-png');
const btnLink = $<HTMLButtonElement>('copy-link');

let lastSvg = '';
let lastTitle = 'panelscript';
let stripUrl = '';
let timer: ReturnType<typeof setTimeout> | undefined;
let hashSeq = 0;

// ---------- styles ----------
for (const name of Object.keys(builtinStyles)) {
  const o = document.createElement('option');
  o.value = name;
  o.textContent = name;
  styleSel.append(o);
}

// ---------- render ----------
const titleOf = (text: string): string => {
  const m = /^\s*title:\s*(.+)$/m.exec(text);
  return m?.[1]?.trim() || 'panelscript';
};
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'panelscript';

function showSvg(svg: string): void {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  stripImg.src = url;
  if (stripUrl) URL.revokeObjectURL(stripUrl);
  stripUrl = url;
}

function render(): void {
  const text = editor.value;
  const style = styleSel.value || undefined;
  const t0 = performance.now();
  let svg = '';
  let diagnostics: Diagnostic[] = [];
  let warnings: string[] = [];
  try {
    ({ svg, diagnostics, warnings } = renderScript(text, { style }));
  } catch (e) {
    warnings = [`internal error: ${e instanceof Error ? e.message : String(e)}`];
    diagnostics = [{ severity: 'error', line: 1, col: 1, endCol: 1, code: 'internal', message: 'The renderer crashed on this script. Please report it.' }];
  }
  const ms = Math.round(performance.now() - t0);
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  if (!errors && svg) {
    lastSvg = svg;
    lastTitle = titleOf(text);
    showSvg(svg);
    stripBox.classList.remove('stale');
    status.textContent = `Rendered in ${ms} ms`;
  } else if (!lastSvg && svg) {
    // No good render yet (e.g. a broken shared link): show the library's error sheet.
    showSvg(svg);
    stripBox.classList.remove('stale');
    status.textContent = `${errors} error${errors === 1 ? '' : 's'}`;
  } else {
    stripBox.classList.add('stale');
    status.textContent = `${errors} error${errors === 1 ? '' : 's'}: showing the last good render`;
  }
  btnSvg.disabled = btnPng.disabled = !lastSvg;
  showDiagnostics(diagnostics, warnings);
  void updateHash(text);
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

const schedule = (): void => {
  clearTimeout(timer);
  timer = setTimeout(render, DEBOUNCE_MS);
};

// ---------- share ----------
async function updateHash(text: string): Promise<void> {
  const seq = ++hashSeq;
  const enc = await encodeScript(text);
  if (seq !== hashSeq) return;
  const params = styleSel.value ? `&style=${encodeURIComponent(styleSel.value)}` : '';
  history.replaceState(null, '', `#${enc}${params}`);
}

async function loadFromHash(): Promise<boolean> {
  const [body = '', ...rest] = location.hash.replace(/^#/, '').split('&');
  const text = await decodeScript(body);
  if (text === null) return false;
  const style = rest.find((p) => p.startsWith('style='))?.slice(6);
  styleSel.value = style && Object.hasOwn(builtinStyles, decodeURIComponent(style)) ? decodeURIComponent(style) : '';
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

btnSvg.addEventListener('click', () => {
  if (lastSvg) download(new Blob([lastSvg], { type: 'image/svg+xml' }), `${slug(lastTitle)}.svg`);
});

btnPng.addEventListener('click', async () => {
  if (!lastSvg) return;
  const url = URL.createObjectURL(new Blob([lastSvg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = 2;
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
    download(png, `${slug(lastTitle)}.png`);
  } catch (e) {
    status.textContent = `PNG export failed: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    URL.revokeObjectURL(url);
  }
});

btnLink.addEventListener('click', async () => {
  clearTimeout(timer);
  render();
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
editor.addEventListener('input', schedule);
styleSel.addEventListener('change', render);

// Tab indents (indentation matters in .panel scripts). Press Esc first to Tab out of the editor.
let tabEscapes = false;
editor.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    tabEscapes = true;
    return;
  }
  if (e.key === 'Tab' && !e.shiftKey && !tabEscapes && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    const { selectionStart: s, selectionEnd: end } = editor;
    editor.setRangeText('  ', s, end, 'end');
    schedule();
  }
  tabEscapes = false;
});

// ---------- gallery ----------
function loadExample(ex: Example): void {
  editor.value = ex.text;
  editor.scrollTop = 0;
  clearTimeout(timer);
  render();
  editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

for (const ex of EXAMPLES) {
  const li = document.createElement('li');
  const btn = document.createElement('button');
  btn.type = 'button';
  const img = document.createElement('img');
  img.src = `gallery/${ex.name}.svg`;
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
  if (await loadFromHash()) render();
});

// ---------- start ----------
void (async () => {
  if (!(await loadFromHash())) {
    const start = EXAMPLES.find((e) => e.name === START) ?? EXAMPLES[0];
    editor.value = start?.text ?? '';
  }
  render();
})();
