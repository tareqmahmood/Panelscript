// Dev only: gallery proof sheets, one per built-in style and one per built-in pack. Each sheet is
// a stack of strips, one strip per row of the grid, every panel labelled with a caption: the cast,
// every emotion, pose and prop, lettering, cats and robots (styles); everything a pack offers
// (packs, plus its styles' own sheets). Writes out/gallery/<name>.svg and .png.
// Usage: node scripts/gallery.ts [name ...]   (names: hybrid, loose, ..., office, pets, noir)
import { mkdirSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { renderScript } from '../src/index.ts';
import { builtinStyles } from '../src/inker/index.ts';
import { BUILTIN_PACKS, checkPack } from '../src/packs/index.ts';
import type { Pack } from '../src/packs/index.ts';
import { CAT_POSE_NAMES, EMOTION_NAMES, POSE_NAMES } from '../src/pencils/index.ts';
import { BUILTIN_PROPS } from '../src/props/index.ts';

const WIDTH = 1200;
const CAST = ['mia', 'rex', 'amara', 'kenji', 'priya', 'diego', 'noor', 'sam', 'grace', 'zuri', 'arjun'];
const PER_ROW = 4;

interface Cell {
  shot: string;
  setting?: string;
  label: string;
  lines: string[];
}
interface Row {
  title: string;
  cells: Cell[];
  /** Character, prop or other definitions the row needs. */
  defs?: string[];
}

const chunk = <T,>(xs: readonly T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};
const who = (i: number): string => CAST[i % CAST.length]!;

/** Where a prop goes in a proof panel: small ones in a hand, mid ones on a table, big ones on the floor. */
function propCell(id: string, height: number, i: number): Cell {
  const c = who(i);
  // each cell its own room, so a placed prop doesn't carry over into the next panel
  const room = ['office', 'kitchen', 'living room', 'cafe', 'garage', 'bedroom', 'classroom', 'park'][i % 8]!;
  if (height <= 0.8) return { shot: 'medium', setting: room, label: `prop: ${id}`, lines: [`${c} (standing, holding ${id}, amused)`] };
  if (height <= 1.4) return { shot: 'wide', setting: room, label: `prop: ${id}`, lines: [`prop ${id} on table, near ${c}`, `${c} (standing, curious)`] };
  return { shot: 'wide', setting: room, label: `prop: ${id}`, lines: [`prop ${id}, near ${c}`, `${c} (standing, pointing at ${who(i + 1)})`, `${who(i + 1)} (standing)`] };
}

function styleRows(): Row[] {
  const rows: Row[] = [];
  rows.push({
    title: 'cast',
    cells: chunk(CAST, 4).map((g, i) => ({ shot: 'wide', setting: 'park', label: `cast ${i + 1}: ${g.join(', ')}`, lines: g.map((c) => `${c} (standing)`) })),
  });
  rows.push({ title: 'emotions', cells: EMOTION_NAMES.map((e, i) => ({ shot: 'close-up', label: `emotion: ${e}`, lines: [`${who(i)} (${e})`] })) });
  const human = POSE_NAMES.filter((p) => p !== 'holding');
  rows.push({
    title: 'poses',
    cells: human.map((p, i) => {
      const targeted = p === 'pointing';
      const lines = [`${who(i + 3)} (${p}${targeted ? ` at ${who(i + 4)}` : ''}${p === 'typing' ? ', facing right' : ''})`];
      if (targeted) lines.push(`${who(i + 4)} (standing)`);
      return { shot: 'medium', setting: p === 'typing' ? 'office' : 'park', label: `pose: ${p}`, lines };
    }),
  });
  rows.push({ title: 'props', cells: Object.entries(BUILTIN_PROPS).map(([id, p], i) => propCell(id, p.height, i)) });
  rows.push({
    title: 'lettering',
    cells: [
      { shot: 'medium', setting: 'park', label: 'speech and thought', lines: ['mia (standing): "A short line."', 'rex (standing) thinks: "A longer thought that wraps over a few lines."'] },
      { shot: 'medium', setting: 'park', label: 'whisper and shout', lines: ['amara (standing) whispers: "Psst. Over here."', 'diego (standing, arms raised) shouts: "WHAT?!"'] },
      { shot: 'wide', setting: 'street', label: 'caption and sfx', lines: ['caption: "Meanwhile, three blocks away..."', 'noor (standing, surprised)', 'sfx: "CRASH!"'] },
    ],
  });
  rows.push({
    title: 'cats and robots',
    defs: ['character pip: cat, small, ginger tabby', 'character bolt: robot, tall, palette teal'],
    cells: [
      ...CAT_POSE_NAMES.slice(0, 4).map((p) => ({ shot: 'medium', setting: 'kitchen', label: `cat: ${p}`, lines: [`pip (${p}, profile right)`] })),
      { shot: 'medium', setting: 'kitchen', label: 'robot: waving', lines: ['bolt (standing, waving, joyful)'] },
    ],
  });
  return rows;
}

function packRows(pack: Pack): Row[] {
  const { pack: p } = checkPack(pack);
  const rows: Row[] = [];
  const chars = Object.keys(p.characters);
  if (chars.length) rows.push({ title: 'characters', cells: chars.map((c) => ({ shot: 'medium', setting: 'room', label: `character: ${c}`, lines: [`${c} (standing, facing right, curious)`] })) });
  if (Object.keys(p.coats).length)
    rows.push({
      title: 'coats',
      defs: Object.keys(p.coats).map((w) => `character ${w.replace(/[^a-z0-9]/g, '')}-cat: cat, ${w}`),
      cells: Object.keys(p.coats).flatMap((w) => [
        { shot: 'medium', setting: 'room', label: `coat: ${w}`, lines: [`${w.replace(/[^a-z0-9]/g, '')}-cat (standing, profile right)`] },
        { shot: 'close-up', setting: 'room', label: `coat: ${w}, face`, lines: [`${w.replace(/[^a-z0-9]/g, '')}-cat (sitting, front, curious)`] },
      ]),
    });
  const poses = Object.keys(p.poses);
  if (poses.length)
    rows.push({
      title: 'poses',
      cells: poses.flatMap((n, i) => [
        { shot: 'medium', setting: 'office', label: `pose: ${n}`, lines: [`${who(i + 2)} (${n}${n === 'on phone' ? ', holding phone' : ''})`] },
        { shot: 'medium', setting: 'office', label: `pose: ${n}, profile`, lines: [`${who(i + 5)} (${n}, profile right${n === 'on phone' ? ', holding phone' : ''})`] },
      ]),
    });
  const emos = Object.keys(p.emotions);
  if (emos.length)
    rows.push({ title: 'emotions', cells: emos.flatMap((e, i) => [0, 6].map((k) => ({ shot: 'close-up', label: `emotion: ${e}`, lines: [`${who(i + k)} (${e})`] }))) });
  const props = Object.entries(p.props);
  if (props.length) rows.push({ title: 'props', cells: props.map(([id, x], i) => propCell(id, x.height ?? 0.6, i + 1)) });
  const settings = Object.keys(p.settings);
  if (settings.length)
    rows.push({ title: 'settings', cells: settings.map((s, i) => ({ shot: 'wide', setting: s, label: `setting: ${s}`, lines: [`${who(i)} (standing, facing right)`, `${who(i + 3)} (standing)`] })) });
  return rows;
}

/** One strip per row chunk; returns SVG strings. */
function renderRows(name: string, rows: Row[], header: string[]): { svgs: string[]; problems: string[] } {
  const svgs: string[] = [];
  const problems: string[] = [];
  for (const row of rows) {
    const parts = chunk(row.cells, PER_ROW);
    parts.forEach((cells, k) => {
      const used = new Set(cells.flatMap((c) => c.lines.join(' ').match(/[a-z][\w-]*/g) ?? []));
      // the reference cast, declared bare so each keeps the canonical look
      const castDefs = CAST.filter((c) => used.has(c)).map((c) => `character ${c}:`);
      const lines = [`title: ${name}: ${row.title}${parts.length > 1 ? ` (${k + 1}/${parts.length})` : ''}`, ...header, ...castDefs, ...(row.defs ?? []), ''];
      for (const c of cells) {
        lines.push(`panel ${c.shot}: ${c.setting ?? 'room'}`);
        lines.push(`  caption: "${c.label}"`);
        for (const l of c.lines) lines.push(`  ${l}`);
      }
      const text = lines.join('\n') + '\n';
      const r = renderScript(text, { width: WIDTH });
      for (const d of r.diagnostics) if (d.code !== 'W-EMPTY-CHARACTER') problems.push(`${row.title}: ${d.code} ${d.message} (${text.split('\n')[d.line - 1]})`);
      for (const w of r.warnings) problems.push(`${row.title}: ${w}`);
      svgs.push(r.svg);
    });
  }
  return { svgs, problems };
}

/** Stack strips into one sheet; ids are prefixed per strip so their <defs> can't collide. */
function stack(svgs: string[]): string {
  let y = 0;
  const body: string[] = [];
  svgs.forEach((s, i) => {
    const m = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/.exec(s)!;
    const h = Number(m[2]);
    const inner = s
      .replace(/^<svg[^>]*>/, '')
      .replace(/<\/svg>\s*$/, '')
      .replace(/\bid="/g, `id="s${i}-`)
      .replace(/url\(#/g, `url(#s${i}-`)
      .replace(/href="#/g, `href="#s${i}-`);
    body.push(`<svg x="0" y="${y}" width="${WIDTH}" height="${h}" viewBox="0 0 ${WIDTH} ${h}">${inner}</svg>`);
    y += h;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${WIDTH} ${y}" width="${WIDTH}" height="${y}">\n${body.join('\n')}\n</svg>\n`;
}

const only = process.argv.slice(2);
const want = (n: string) => !only.length || only.includes(n);
const outDir = 'out/gallery';
mkdirSync(outDir, { recursive: true });
const sheets: { name: string; rows: Row[]; header: string[] }[] = [];
for (const s of Object.keys(builtinStyles)) sheets.push({ name: s, rows: styleRows(), header: [`style: ${s}`] });
for (const [id, pack] of Object.entries(BUILTIN_PACKS)) {
  const { pack: p } = checkPack(pack);
  sheets.push({ name: id, rows: packRows(pack), header: [`use: ${id}`] });
  // a pack's styles get the full style sheet too
  for (const s of Object.keys(p.styles)) sheets.push({ name: s === id ? `${id}-style` : `${id}-${s}`, rows: styleRows(), header: [`use: ${id}`, `style: ${s}`] });
}
let bad = 0;
for (const sh of sheets) {
  if (!want(sh.name)) continue;
  const { svgs, problems } = renderRows(sh.name, sh.rows, sh.header);
  const svg = stack(svgs);
  writeFileSync(`${outDir}/${sh.name}.svg`, svg);
  const png = new Resvg(svg, { fitTo: { mode: 'original' }, font: { loadSystemFonts: true }, background: 'white' }).render().asPng();
  writeFileSync(`${outDir}/${sh.name}.png`, png);
  console.log(`${sh.name}: ${outDir}/${sh.name}.svg and .png (${svgs.length} strips, ${Math.round(svg.length / 1024)} KB)`);
  for (const p of problems) console.log(`  ${p}`);
  if (problems.some((p) => / E-/.test(p))) bad++;
}
if (bad) process.exit(1);
