/**
 * Style blocks checked with the Inker's own rules (resolveStyle / validateStyle), so a script
 * hears about `line: wobble 1.6` or `shading: method hatch` at parse time, on the offending value,
 * with the Inker's fix ("use 1.52", "one of: none, halftone"), instead of a warning at render.
 */
import type { Loc, StyleBlock, Words } from './ast.ts';
import type { Diags } from './diag.ts';
import { PALETTE_ROLES, resolveStyle, StyleError } from '../inker/index.ts';
import type { StyleDef, StyleIssue } from '../inker/index.ts';

type Obj = Record<string, unknown>;

const num = (s: string): number | string => (/^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s);

/** Loc of word i of an item (approximate if the source had runs of spaces). */
function wordLoc(w: Words, i: number): Loc {
  const before = w.words.slice(0, i).join(' ').length + (i > 0 ? 1 : 0);
  const col = w.loc.col + before;
  return { line: w.loc.line, col, endLine: w.loc.line, endCol: col + (w.words[i]?.length ?? 1) };
}
const span = (w: Words, i: number): Loc => {
  const a = wordLoc(w, i);
  const b = wordLoc(w, w.words.length - 1);
  return { ...a, endCol: b.endCol };
};

/**
 * Script style block -> Inker StyleDef (the same reading the renderer uses), plus where each
 * field path was written: the value's position, so a diagnostic points at '1.6', not the line.
 */
export function styleDefWithLocs(b: StyleBlock): { def: StyleDef; locs: Map<string, Loc> } {
  const def: Obj = { id: b.id.value };
  const locs = new Map<string, Loc>();
  if (b.extends) def.extends = b.extends.value;
  for (const f of b.fields) {
    if (f.key === 'description') {
      def.description = f.items.map((i) => i.words.join(' ')).join(', ');
      if (f.items[0]) locs.set('description', f.items[0].loc);
      continue;
    }
    const group = (def[f.key] ?? {}) as Obj;
    for (const it of f.items) {
      const [k, ...rest] = it.words;
      if (k === undefined) continue;
      const at = rest.length ? span(it, 1) : it.loc;
      if (f.key === 'color' && (PALETTE_ROLES as readonly string[]).includes(k)) {
        const pal = (group.palette ?? {}) as Obj;
        pal[k] = rest[0];
        group.palette = pal;
        locs.set(`color.palette.${k}`, at);
      } else if (f.key === 'color' && k === 'snap') {
        group.snap = rest;
        locs.set('color.snap', at);
      } else {
        if (rest.length > 1) {
          group[k] = rest.map(num);
          rest.forEach((_, i) => locs.set(`${f.key}.${k}.${i}`, wordLoc(it, i + 1)));
        } else group[k] = rest.length ? num(rest[0]!) : true;
        locs.set(`${f.key}.${k}`, at);
      }
    }
    def[f.key] = group;
  }
  return { def: def as StyleDef, locs };
}

/** "... Fix: use 1.52." -> message and fix; one-of lists become "one of: a, b". */
function split(issue: StyleIssue): { message: string; fix: string } {
  const m = /^(.*?)\s*Fix:\s*(.*?)\.?$/.exec(issue.message);
  const oneOf = /use one of (.*?)\.(?:\s|$)/.exec(issue.message);
  const choices = oneOf ? `one of: ${oneOf[1]!.replace(/'/g, '')}` : undefined;
  if (m) {
    const fix = m[2]!;
    return { message: m[1]!.replace(/\.$/, ''), fix: choices && /did you mean/.test(fix) ? `${fix.replace(/\?$/, '')}? (${choices})` : fix };
  }
  return { message: issue.message.replace(/\.$/, ''), fix: choices ?? 'see the style reference in docs/design/data-model.md' };
}

/**
 * Check every script style with the Inker's rules. Issues are reported on the block that wrote
 * the offending value; inherited values are reported where they were written.
 */
export function checkStyleValues(blocks: readonly StyleBlock[], d: Diags, packStyles: Readonly<Record<string, StyleDef>> = {}): void {
  const read = blocks.map((b) => ({ b, ...styleDefWithLocs(b) }));
  const registry: Record<string, StyleDef> = { ...packStyles };
  for (const r of read) registry[r.b.id.value] = r.def;
  for (const r of read) {
    let issues: StyleIssue[] = [];
    try {
      resolveStyle(r.b.id.value, registry);
    } catch (e) {
      if (!(e instanceof StyleError)) throw e;
      issues = e.issues;
    }
    for (const issue of issues) {
      // unknown parents, cycles and unknown keys are reported by the name checks already
      if (issue.field === 'extends' || issue.field === 'style' || issue.message.startsWith('unknown field')) continue;
      const loc = r.locs.get(issue.field) ?? r.locs.get(issue.field.replace(/\.\d+$/, ''));
      if (!loc) continue;
      const { message, fix } = split(issue);
      d.error('E-STYLE-VALUE', loc, `style '${r.b.id.value}': ${message}`, fix);
    }
  }
}
