/**
 * Canonical pretty printer. Sections come out in a fixed order (header, styles, poses, emotions,
 * characters, props, panels), two-space indentation, straight quotes, one blank line between
 * blocks. parse(format(ast)) reproduces ast, apart from locations. Comments are not kept.
 */
import type { Beat, CharacterBeat, Field, Panel, PropBeat, PropDef, Script, Words } from './ast.ts';
import { itemText, num } from './resolve.ts';

const VERB = { speech: '', thought: ' thinks', whisper: ' whispers', shout: ' shouts' } as const;

export function format(ast: Script): string {
  const blocks: string[] = [];
  const head: string[] = [];
  if (ast.title) head.push(`title: ${ast.title.value}`);
  if (ast.style) head.push(`style: ${ast.style.value}`);
  if (ast.format) head.push(`format: ${ast.format.value}`);
  if (ast.use.length) head.push(`use: ${ast.use.map((u) => u.value).join(', ')}`);
  if (head.length) blocks.push(head.join('\n'));

  for (const s of ast.styles) blocks.push(block(`style ${s.id.value}${s.extends ? ` extends ${s.extends.value}` : ''}:`, s.fields));
  for (const p of ast.poses)
    blocks.push(block(`pose ${p.id.value}${p.rig ? ` for ${p.rig.value}` : ''}:${p.layer ? ' ' + p.layer.value : ''}`, p.fields));
  for (const e of ast.emotions) blocks.push(block(`emotion ${e.id.value}:${tail(e.inline)}`, e.fields));
  // one-line characters sit together; block-form ones get their own paragraph
  let run: string[] = [];
  for (const c of ast.characters) {
    const line = `character ${c.id.value}:${tail(c.traits)}`;
    if (c.fields.length === 0) run.push(line);
    else {
      if (run.length) blocks.push(run.join('\n'));
      run = [];
      blocks.push(block(line, c.fields));
    }
  }
  if (run.length) blocks.push(run.join('\n'));
  for (const p of ast.props) blocks.push(`${propHeader(p)}: ${p.svg.value}`);
  for (const p of ast.panels) {
    if (p.page) blocks.push(p.page.title ? `page: ${p.page.title.value}` : 'page');
    blocks.push(panel(p));
  }
  return blocks.length ? blocks.join('\n\n') + '\n' : '';
}

function items(ws: Words[]): string {
  // A part starting with a lone `#` must not follow a space, or it would re-parse as a comment.
  return ws
    .map((w) => w.words.join(' '))
    .reduce((acc, t, i) => (i === 0 ? t : acc + (/^#(\s|$)/.test(t) ? ',' : ', ') + t), '');
}
function tail(ws: Words[]): string {
  return ws.length ? ' ' + items(ws) : '';
}
function block(header: string, fields: Field[]): string {
  return [header, ...fields.map((f) => `  ${f.key}${f.name ? ' ' + f.name : ''}: ${items(f.items)}`)].join('\n');
}

function panel(p: Panel): string {
  const shot = p.shot.size + (p.shot.angle ? `, ${p.shot.angle}` : '');
  const style = p.style ? ` (style ${p.style.value})` : '';
  const after = p.subject ? ' ' + beat(p.subject) : p.setting ? ' ' + p.setting.value : '';
  return [`panel ${shot}${style}:${after}`, ...p.beats.map((b) => '  ' + beat(b))].join('\n');
}

function propHeader(p: PropDef): string {
  const parts = [`prop ${p.id.value}`];
  if (p.view) parts.push(p.view);
  if (p.height !== undefined) parts.push(`height ${num(p.height)}`);
  if (p.grip) parts.push(`grip ${num(p.grip[0])} ${num(p.grip[1])}`);
  return parts.join(' ');
}

function propBeat(b: PropBeat): string {
  if (b.off) return `prop ${b.prop.value} off`;
  const opts: string[] = [];
  if (b.near) opts.push(`near ${b.near.value}`);
  if (b.facing) opts.push(`facing ${b.facing}`);
  if (b.sizeWord) opts.push(b.sizeWord);
  else if (b.size !== undefined) opts.push(`size ${num(b.size)}`);
  return [`prop ${b.prop.value}${b.on ? ` on ${b.on.value}` : ''}`, ...opts].join(', ');
}

function beat(b: Beat): string {
  if (b.kind === 'prop') return propBeat(b);
  if (b.kind === 'sfx') return `sfx: "${b.text.value}"${b.near ? ` near ${b.near.value}` : ''}`;
  if (b.kind !== 'character') return `${b.kind}: "${b.text.value}"`;
  return characterBeat(b);
}

function characterBeat(b: CharacterBeat): string {
  const parens = b.items.length ? ` (${b.items.map(itemText).join(', ')})` : '';
  const line = b.text ? `${VERB[b.balloon ?? 'speech']}: "${b.text.value}"` : '';
  return `${b.who.value}${parens}${line}`;
}
