/**
 * Script `style` blocks -> Inker StyleDefs, resolved with graceful fallback: an invalid field
 * is dropped with a warning (so `shading: method hatch` falls back to the parent's shading),
 * and an unknown style falls back to the default.
 */
import { DEFAULT_STYLE, resolveStyle, StyleError } from '../inker/index.ts';
import type { ResolvedStyle, StyleDef } from '../inker/index.ts';
import { PALETTE_ROLES } from '../inker/index.ts';
import type { StyleBlock } from '../script/index.ts';

type Obj = Record<string, unknown>;

const num = (s: string): number | string => (/^-?\d+(\.\d+)?$/.test(s) ? Number(s) : s);

export function styleDefOf(b: StyleBlock): StyleDef {
  const def: Obj = { id: b.id.value };
  if (b.extends) def.extends = b.extends.value;
  for (const f of b.fields) {
    if (f.key === 'description') {
      def.description = f.items.map((i) => i.words.join(' ')).join(', ');
      continue;
    }
    const group = (def[f.key] ?? {}) as Obj;
    for (const it of f.items) {
      const [k, ...rest] = it.words;
      if (k === undefined) continue;
      if (f.key === 'color' && (PALETTE_ROLES as readonly string[]).includes(k)) {
        const pal = (group.palette ?? {}) as Obj;
        pal[k] = rest[0];
        group.palette = pal;
      } else if (f.key === 'color' && k === 'snap') group.snap = rest;
      else if (rest.length > 1) group[k] = rest.map(num);
      else group[k] = rest.length ? num(rest[0]!) : true;
    }
    def[f.key] = group;
  }
  return def as StyleDef;
}

function dropPath(def: Obj, path: string): boolean {
  const keys = path.split('.');
  let cur: unknown = def;
  for (let i = 0; i < keys.length - 1; i++) {
    if (typeof cur !== 'object' || cur === null) return false;
    cur = (cur as Obj)[keys[i]!];
  }
  if (typeof cur !== 'object' || cur === null) return false;
  const last = keys[keys.length - 1]!;
  if (Array.isArray(cur)) return false;
  if (!(last in (cur as Obj))) return false;
  delete (cur as Obj)[last];
  return true;
}

/** Resolves styles by name with script-defined styles first. Results and warnings are cached per name. */
export class StyleBook {
  private registry: Record<string, StyleDef> = {};
  private cache = new Map<string, ResolvedStyle>();
  readonly warnings: string[] = [];

  constructor(blocks: readonly StyleBlock[], packStyles: Readonly<Record<string, StyleDef>> = {}) {
    // pack styles are validated when the pack loads; copies, so dropping a bad field never edits a pack
    for (const [id, def] of Object.entries(packStyles)) this.registry[id] = JSON.parse(JSON.stringify(def)) as StyleDef;
    for (const b of blocks) this.registry[b.id.value] = styleDefOf(b);
  }

  get(name: string | undefined): ResolvedStyle {
    const key = name ?? DEFAULT_STYLE;
    const hit = this.cache.get(key);
    if (hit) return hit;
    let style: ResolvedStyle | undefined;
    for (let attempt = 0; attempt < 8 && !style; attempt++) {
      try {
        style = resolveStyle(key, this.registry);
      } catch (e) {
        if (!(e instanceof StyleError)) throw e;
        // drop offending fields from script-defined styles in the chain, then retry
        let dropped = false;
        for (const issue of e.issues) {
          for (const def of Object.values(this.registry)) {
            if (dropPath(def as Obj, issue.field)) {
              dropped = true;
              this.warnings.push(`style '${def.id}': ${issue.message} (ignored; using the inherited value)`);
            }
          }
        }
        if (!dropped) {
          this.warnings.push(`${e.message.split('\n').join(' ')} Using '${DEFAULT_STYLE}' instead.`);
          style = resolveStyle(DEFAULT_STYLE);
        }
      }
    }
    style ??= resolveStyle(DEFAULT_STYLE);
    this.cache.set(key, style);
    return style;
  }
}
