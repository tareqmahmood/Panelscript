import { contrastRatio, isHex } from './color.ts';
import type { ResolvedStyle, StyleDef } from './style-types.ts';
import {
  BALLOON_FILLS, CAPTION_FILLS, COLOR_MODES, SCREENS, EYE_KITS, FONT_STACK_IDS, FONT_WEIGHTS, LINE_TOOLS, PALETTE_ROLES,
  SHADING_METHODS, TAIL_KINDS, TEXT_CASES,
} from './style-types.ts';
import { BASE_STYLE, builtinStyles } from './styles.ts';

export interface StyleIssue {
  /** Dotted field path, e.g. 'line.weight'. */
  field: string;
  value: unknown;
  message: string;
}

/** Thrown by resolveStyle. `message` lists every issue, one per line, each with a suggested fix. */
export class StyleError extends Error {
  readonly issues: StyleIssue[];
  constructor(styleId: string, issues: StyleIssue[]) {
    super(`style '${styleId}' is invalid:\n` + issues.map((i) => `  - ${i.message}`).join('\n'));
    this.name = 'StyleError';
    this.issues = issues;
  }
}

const MAX_EXTENDS_DEPTH = 4;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const show = (v: unknown): string => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length]!;
}

export function closest(word: string, options: readonly string[]): string | undefined {
  let best: string | undefined;
  let bd = Infinity;
  for (const o of options) {
    const dist = editDistance(word.toLowerCase(), o.toLowerCase());
    if (dist < bd) {
      bd = dist;
      best = o;
    }
  }
  return bd <= Math.max(2, Math.floor(word.length / 3)) ? best : undefined;
}

/** Report keys in an authored def that don't exist in the schema (typos), with a nearest match. */
function checkKeys(def: unknown, shape: unknown, path: string, issues: StyleIssue[]): void {
  if (!isObj(def) || !isObj(shape)) return;
  for (const key of Object.keys(def)) {
    const field = path ? `${path}.${key}` : key;
    if (!path && (key === 'id' || key === 'extends')) continue;
    if (!(key in shape)) {
      const guess = closest(key, Object.keys(shape));
      issues.push({
        field,
        value: def[key],
        message: `unknown field '${field}'.` + (guess ? ` Fix: did you mean '${path ? `${path}.` : ''}${guess}'?` : ` Fix: remove it; valid fields here are ${Object.keys(shape).join(', ')}.`),
      });
      continue;
    }
    if (isObj(shape[key])) {
      if (!isObj(def[key])) {
        issues.push({ field, value: def[key], message: `${field} = ${show(def[key])} must be an object with fields ${Object.keys(shape[key] as Obj).join(', ')}.` });
      } else checkKeys(def[key], shape[key], field, issues);
    }
  }
}

/** Objects merge; scalars and arrays replace. Inputs are not mutated. */
function deepMerge(base: unknown, over: unknown): unknown {
  if (!isObj(base) || !isObj(over)) return over === undefined ? clone(base) : clone(over);
  const out: Obj = {};
  for (const k of Object.keys(base)) out[k] = clone(base[k]);
  for (const k of Object.keys(over)) {
    if (over[k] === undefined) continue;
    out[k] = k in base ? deepMerge(base[k], over[k]) : clone(over[k]);
  }
  return out;
}

const clone = (v: unknown): unknown => (Array.isArray(v) ? v.map(clone) : isObj(v) ? deepMerge(v, {}) : v);

function get(obj: unknown, path: string): unknown {
  let cur = obj;
  for (const k of path.split('.')) cur = typeof cur === 'object' && cur !== null ? (cur as Obj)[k] : undefined;
  return cur;
}

const r2 = (x: number): number => Math.round(x * 100) / 100;

/** Validate a fully merged style. Returns every problem found (not just the first). */
export function validateStyle(s: ResolvedStyle): StyleIssue[] {
  const issues: StyleIssue[] = [];
  const range = (field: string, lo: number, hi: number, why: string, integer = false): void => {
    const v = get(s, field);
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      issues.push({ field, value: v, message: `${field} = ${show(v)} is not a number. Fix: use a number between ${lo} and ${hi}.` });
      return;
    }
    if (v < lo || v > hi || (integer && !Number.isInteger(v))) {
      const fix = integer ? Math.round(Math.min(hi, Math.max(lo, v))) : r2(Math.min(hi, Math.max(lo, v)));
      issues.push({
        field,
        value: v,
        message: `${field} = ${v} is out of range: allowed ${lo} to ${hi}${integer ? ' (whole number)' : ''} (${why}). Fix: use ${fix}.`,
      });
    }
  };
  const oneOf = (field: string, allowed: readonly (string | number)[]): void => {
    const v = get(s, field);
    if (!allowed.includes(v as never)) {
      const guess = typeof v === 'string' ? closest(v, allowed.map(String)) : undefined;
      issues.push({
        field,
        value: v,
        message: `${field} = ${show(v)} is not allowed: use one of ${allowed.map(show).join(', ')}.` + (guess ? ` Fix: did you mean '${guess}'?` : ''),
      });
    }
  };

  if (typeof s.id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(s.id)) {
    issues.push({ field: 'id', value: s.id, message: `id = ${show(s.id)} must be lowercase letters, digits and '-', starting with a letter (max 32). Fix: e.g. 'ink-night'.` });
  }
  if (typeof s.description !== 'string' || s.description.length > 300) {
    issues.push({ field: 'description', value: s.description, message: `description must be a string of at most 300 characters. Fix: shorten it.` });
  }

  oneOf('line.tool', LINE_TOOLS);
  range('line.weight', 0.8, 4.5, 'faces stay readable at close-up and wide');
  const maxWobble = r2(Math.min(2.5, 0.8 * (typeof s.line.weight === 'number' ? s.line.weight : 0)));
  range('line.wobble', 0, maxWobble, `at most min(2.5, 0.8 x line.weight) so wobble can't detach eyes or open shapes`);
  range('line.wobbleFreq', 0.2, 3, 'cycles per 100px; higher becomes zig-zag noise');
  range('line.contrast', 0, 1, 'brush swell on the shadow side');
  range('line.taper', 0, 0.5, 'fraction of an open stroke that tapers at each end');

  oneOf('color.mode', COLOR_MODES);
  const pal = s.color.palette as unknown;
  if (!isObj(pal)) {
    issues.push({ field: 'color.palette', value: pal, message: `color.palette must be an object of role: #rrggbb.` });
  } else {
    for (const role of PALETTE_ROLES) {
      const v = pal[role];
      if (!isHex(v)) {
        issues.push({ field: `color.palette.${role}`, value: v, message: `color.palette.${role} = ${show(v)} is not a colour: use #rrggbb (6 hex digits; no names, rgb() or url()). Fix: e.g. '#2a9d8f'.` });
      }
    }
    for (const role of Object.keys(pal)) {
      if (!(PALETTE_ROLES as readonly string[]).includes(role)) {
        const guess = closest(role, PALETTE_ROLES);
        issues.push({ field: `color.palette.${role}`, value: pal[role], message: `color.palette.${role} is not a palette role.` + (guess ? ` Fix: did you mean '${guess}'?` : ` Valid roles: ${PALETTE_ROLES.join(', ')}.`) });
      }
    }
    if (isHex(pal.ink) && isHex(pal.paper)) {
      const cr = contrastRatio(pal.ink, pal.paper);
      if (cr < 4.5) {
        issues.push({ field: 'color.palette.ink', value: pal.ink, message: `color.palette.ink ${pal.ink} on paper ${pal.paper} has contrast ${cr.toFixed(2)}:1; at least 4.5:1 is required so lines and text stay legible. Fix: make ink darker or paper lighter.` });
      }
    }
  }
  const snap = s.color.snap as unknown;
  if (!Array.isArray(snap) || snap.length === 0 || snap.length > PALETTE_ROLES.length) {
    issues.push({ field: 'color.snap', value: snap, message: `color.snap must be a non-empty list of palette roles. Fix: e.g. ['white', 'skin', 'red', 'dark'].` });
  } else {
    for (const r of snap) {
      if (!(PALETTE_ROLES as readonly unknown[]).includes(r)) {
        const guess = typeof r === 'string' ? closest(r, PALETTE_ROLES) : undefined;
        issues.push({ field: 'color.snap', value: r, message: `color.snap contains ${show(r)}, which is not a palette role.` + (guess ? ` Fix: did you mean '${guess}'?` : ` Valid roles: ${PALETTE_ROLES.join(', ')}.`) });
      }
    }
  }

  oneOf('shading.method', SHADING_METHODS);
  range('shading.spacing', 2.5, 12, 'halftone dot pitch; smaller looks like grey noise');
  range('shading.fillSpacing', 2.5, 12, 'dot pitch of shaded fills such as skies');
  range('shading.darken', 0, 0.6, 'dot colour darkening; more turns dots into black');
  range('shading.start', 0, 0.9, 'where on the shade ramp dots begin');
  range('shading.levels', 2, 10, 'dot-size steps across the ramp', true);
  oneOf('shading.screen', SCREENS);

  const mr = s.print.misregistration as unknown;
  if (!Array.isArray(mr) || mr.length !== 2) {
    issues.push({ field: 'print.misregistration', value: mr, message: `print.misregistration must be [dx, dy]. Fix: e.g. [1.3, 0.9], or [0, 0] for none.` });
  } else {
    range('print.misregistration.0', 0, 3, 'fills stay inside outlines');
    range('print.misregistration.1', 0, 3, 'fills stay inside outlines');
  }

  range('figure.limbScale', 0.7, 1.5, 'rig anchors stay valid');
  range('figure.headScale', 0.8, 1.4, 'Letterer face boxes stay valid');
  oneOf('face.eyes', EYE_KITS);

  range('balloon.roundness', 1.6, 6, 'superellipse exponent; the tail search needs a usable edge');
  range('balloon.padding', 0.5, 1.5, 'em; text never touches the border');
  range('balloon.borderScale', 0.5, 2, 'balloon border weight relative to line.weight');
  oneOf('balloon.tail', TAIL_KINDS);
  oneOf('balloon.fill', BALLOON_FILLS);

  oneOf('type.family', FONT_STACK_IDS);
  oneOf('type.weight', FONT_WEIGHTS);
  range('type.size', 12, 22, 'px; legibility');
  range('type.minSize', 11, typeof s.type.size === 'number' ? Math.max(11, s.type.size) : 22, 'px; at least 11 and not above type.size');
  oneOf('type.case', TEXT_CASES);
  range('type.letterSpacing', 0, 2, 'px');
  range('type.lineHeight', 1, 1.6, 'em');
  range('type.advance', 0.45, 0.75, 'average glyph width in em; keeps text measurement within ~10%');

  oneOf('caption.fill', CAPTION_FILLS);
  oneOf('caption.case', TEXT_CASES);
  const pitch = s.caption.pitch as unknown;
  if (pitch !== 0) range('caption.pitch', 0.5, 0.8, 'em per glyph cell; 0 = proportional');

  range('panel.border', 0, 3, 'border weight relative to line.weight');
  range('panel.gutter', 0, 60, 'px between panels');
  range('panel.corner', 0, 24, 'px corner radius');
  return issues;
}

/**
 * Resolve a style name or inline def to a complete, validated style. `registry` holds
 * script- or pack-defined styles and is searched before the built-ins. Throws StyleError.
 */
export function resolveStyle(def: string | StyleDef, registry: Record<string, StyleDef> = {}): ResolvedStyle {
  const lookup = (name: string): StyleDef | undefined =>
    Object.prototype.hasOwnProperty.call(registry, name) ? registry[name] : Object.prototype.hasOwnProperty.call(builtinStyles, name) ? builtinStyles[name] : undefined;
  const known = (): string[] => ['base', ...Object.keys(registry), ...Object.keys(builtinStyles)];

  let start: StyleDef;
  let id: string;
  if (typeof def === 'string') {
    if (def === 'base') return clone(BASE_STYLE) as ResolvedStyle;
    const found = lookup(def);
    if (!found) {
      const guess = closest(def, known());
      throw new StyleError(def, [{ field: 'style', value: def, message: `unknown style '${def}'.` + (guess ? ` Fix: did you mean '${guess}'?` : ` Known styles: ${known().join(', ')}.`) }]);
    }
    start = found;
    id = found.id ?? def;
  } else {
    if (!isObj(def)) throw new StyleError('custom', [{ field: 'style', value: def, message: `a style must be a name or an object.` }]);
    start = def;
    id = def.id ?? 'custom';
  }

  // Walk the extends chain, collecting defs from leaf to root.
  const chain: StyleDef[] = [start];
  const seen: string[] = typeof def === 'string' ? [def] : def.id ? [def.id] : [];
  let cur = start;
  while (cur.extends !== undefined && cur.extends !== 'base') {
    const parentName = cur.extends;
    if (typeof parentName !== 'string') {
      throw new StyleError(id, [{ field: 'extends', value: parentName, message: `extends = ${show(parentName)} must be a style name.` }]);
    }
    if (seen.includes(parentName)) {
      throw new StyleError(id, [{ field: 'extends', value: parentName, message: `extends cycle: ${[...seen, parentName].join(' -> ')}. Fix: make one of these extend a built-in style instead.` }]);
    }
    const parent = lookup(parentName);
    if (!parent) {
      const guess = closest(parentName, known());
      throw new StyleError(id, [{ field: 'extends', value: parentName, message: `extends '${parentName}': no such style.` + (guess ? ` Fix: did you mean '${guess}'?` : ` Known styles: ${known().join(', ')}.`) }]);
    }
    seen.push(parentName);
    chain.push(parent);
    cur = parent;
    if (chain.length > MAX_EXTENDS_DEPTH + 1) {
      throw new StyleError(id, [{ field: 'extends', value: parentName, message: `extends chain is deeper than ${MAX_EXTENDS_DEPTH} (${seen.join(' -> ')}). Fix: extend a built-in style directly.` }]);
    }
  }

  const issues: StyleIssue[] = [];
  for (const d of chain) checkKeys(d, BASE_STYLE, '', issues);
  if (issues.length) throw new StyleError(id, issues);

  let merged: unknown = BASE_STYLE;
  for (let i = chain.length - 1; i >= 0; i--) {
    const { extends: _e, id: _i, ...rest } = chain[i]!;
    merged = deepMerge(merged, rest);
  }
  const style = merged as ResolvedStyle;
  style.id = id;
  const problems = validateStyle(style);
  if (problems.length) throw new StyleError(id, problems);
  return style;
}
