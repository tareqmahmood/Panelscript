/**
 * Pass 2: with every definition known, check names and references, and classify each
 * parenthetical item as pose, view, emotion, look target or raw channel.
 */
import type { CharacterBeat, EmotionBlock, Field, Item, Loc, PoseBlock, PoseLayer, PropBeat, Script, SizeWord, Source, Token, Words } from './ast.ts';
import { loadPropView } from '../props/index.ts';
import { CAST } from '../pencils/cast.ts';
import { Diags, didYouMean, suggest } from './diag.ts';
import { IDENT, NUMBER } from './lines.ts';
import { checkStyleValues } from './style-check.ts';
import { EMPTY_PACKS, loadPacks, providerOf } from '../packs/index.ts';
import type { Pack, PackKind, PackSet } from '../packs/index.ts';
import {
  BALLOON_WORDS, BUILTIN_EMOTIONS, BUILTIN_POSES, BUILTIN_PROPS, BUILTIN_STYLES, builtinPoseInfo, CHARACTER_KEYS, EMOTION_KEYS,
  expandLimbs, FACE_CHANNELS, LOOK_DIRECTIONS, PLANNED_EMOTIONS, PLANNED_POSES, POSE_CHANNELS, POSE_LAYERS,
  RESERVED, RIGS, STYLE_GROUPS, SURFACES, VIEW_ALIASES, VIEWS,
} from './vocab.ts';

interface PoseInfo {
  source: Source;
  layer?: PoseLayer;
  limbs: string[];
}

export interface Ctx {
  d: Diags;
  poses: Map<string, PoseInfo>;
  emotions: Map<string, Source>;
  chars: Set<string>;
  props: Set<string>;
  /** Packs in use (validated, merged). */
  packs: PackSet;
  /** Pack ids in use, and packs passed by the caller (for "add 'use: x'" hints). */
  using: string[];
  extra: readonly Pack[];
}

export interface ResolveOptions {
  /** The caller's own packs (renderScript(text, { packs })), available to `use:` alongside the built-ins. */
  packs?: readonly Pack[];
}

export function resolve(ast: Script, d: Diags, opts: ResolveOptions = {}): void {
  const extra = opts.packs ?? [];
  const using = ast.use.map((u) => u.value);
  const loaded = using.length ? loadPacks(using, extra) : { set: EMPTY_PACKS, problems: [] };
  for (const p of loaded.problems) {
    const at = ast.use[p.index]!.loc;
    if (p.code.startsWith('W-')) d.warn(p.code, at, p.message, p.fix);
    else d.error(p.code, at, p.message, p.fix);
  }
  const packs = loaded.set;
  const ctx: Ctx = { d, poses: new Map(), emotions: new Map(), chars: new Set(), props: new Set(BUILTIN_PROPS), packs, using, extra };
  for (const n of BUILTIN_POSES) {
    const info = builtinPoseInfo(n);
    ctx.poses.set(n, { source: 'builtin', layer: info?.layer, limbs: info?.limbs ?? [] });
  }
  for (const [n, layer] of Object.entries(PLANNED_POSES)) ctx.poses.set(n, { source: 'planned', layer, limbs: [] });
  for (const n of BUILTIN_EMOTIONS) ctx.emotions.set(n, 'builtin');
  for (const n of PLANNED_EMOTIONS) ctx.emotions.set(n, 'planned');
  for (const [n, def] of Object.entries(packs.poses)) ctx.poses.set(n, { source: 'pack', layer: def.layer, limbs: expandLimbs(Object.keys(def.limbs ?? {})) });
  for (const n of Object.keys(packs.emotions)) ctx.emotions.set(n, 'pack');
  for (const n of Object.keys(packs.props)) ctx.props.add(n);
  for (const n of Object.keys(packs.characters)) ctx.chars.add(n);
  // the built-in cast (mia, rex, grace ...) can appear without a `character` line
  for (const n of Object.keys(CAST)) ctx.chars.add(n);

  definitions(ast, ctx);
  styles(ast, ctx);
  // values, checked with the Inker's own rules once names and keys are known to be good
  if (!d.list.some((x) => x.severity === 'error' && /^E-(UNKNOWN-STYLE|STYLE-CYCLE|DUPLICATE-STYLE|MISSING-VALUE)/.test(x.code)))
    checkStyleValues(ast.styles, d, packs.styles);
  for (const p of ast.poses) poseBlock(p, ctx);
  for (const e of ast.emotions) emotionBlock(e, ctx);
  for (const c of ast.characters) {
    if (c.traits.length === 0 && c.fields.length === 0 && !(c.id.value in CAST))
      d.warn('W-EMPTY-CHARACTER', c.id.loc, `character '${c.id.value}' has no traits`, `e.g. 'character ${c.id.value}: short, messy bun, palette teal'`);
    for (const f of c.fields)
      if (!CHARACTER_KEYS.includes(f.key))
        d.warn('W-UNKNOWN-CHARACTER-KEY', keyLoc(f), `'${f.key}' is not a known character key`, didYouMean(f.key, CHARACTER_KEYS));
  }
  for (const p of ast.panels) {
    if (p.style) styleRef(p.style, ast, ctx);
    if (p.subject) beat(p.subject, ctx);
    for (const b of p.beats) if (b.kind === 'character') beat(b, ctx);
      else if (b.kind === 'prop') propBeat(b, ctx);
      else if (!b.text.value.trim()) d.warn('W-EMPTY-TEXT', b.text.loc, `empty ${b.kind}`, `write the ${b.kind} text, or remove the line`);
  }
  if (ast.style) styleRef(ast.style, ast, ctx);
  if (ast.panels.length === 0 && (ast.characters.length > 0 || ast.title))
    d.warn('W-NO-PANELS', ast.title?.loc ?? ast.characters[0]!.loc, 'the script has no panels, so nothing will be drawn',
      "add one: 'panel wide: park bench, dusk' with indented dialogue lines");
}

function keyLoc(f: Field): Loc {
  return { line: f.loc.line, col: f.loc.col, endLine: f.loc.line, endCol: f.loc.col + f.key.length };
}

/** Duplicate and colliding names across definitions. */
function definitions(ast: Script, ctx: Ctx): void {
  const { d } = ctx;
  const dup = (kind: string, list: { id: Token }[], builtin: readonly string[] = [], overridable = false) => {
    const seen = new Set<string>();
    for (const { id } of list) {
      // poses and emotions: a script definition overrides a built-in of the same name, so old
      // scripts keep working when the built-in vocabulary grows
      if (builtin.includes(id.value) && overridable && !seen.has(id.value))
        d.warn('W-OVERRIDES-BUILTIN', id.loc, `'${id.value}' is also a built-in ${kind}; this script's definition overrides it`,
          `remove this definition to use the built-in '${id.value}', or rename it, e.g. '${id.value}-2'`);
      else if (builtin.includes(id.value))
        d.error(`E-DUPLICATE-${kind.toUpperCase()}`, id.loc, `'${id.value}' is already a built-in ${kind}`, `pick another name, e.g. '${id.value}-2'`);
      else if (seen.has(id.value))
        d.error(`E-DUPLICATE-${kind.toUpperCase()}`, id.loc, `${kind} '${id.value}' is defined twice`, `rename it or remove one of the definitions`);
      seen.add(id.value);
    }
  };
  dup('character', ast.characters);
  dup('pose', ast.poses, BUILTIN_POSES, true);
  dup('emotion', ast.emotions, BUILTIN_EMOTIONS, true);
  dup('style', ast.styles, BUILTIN_STYLES);
  // a script definition with a pack's name wins over the pack (characters refine, like the cast)
  const fromPack = (kind: PackKind, list: { id: Token }[]) => {
    for (const { id } of list) {
      const owner = ctx.packs.owner.get(`${kind}:${id.value}`);
      if (owner)
        d.warn('W-OVERRIDES-PACK', id.loc, `'${id.value}' is also a ${kind} in pack '${owner}'; this script's definition overrides it`,
          `remove this definition to use the pack's '${id.value}', or rename it, e.g. '${id.value}-2'`);
    }
  };
  fromPack('pose', ast.poses);
  fromPack('emotion', ast.emotions);
  fromPack('style', ast.styles);
  fromPack('prop', ast.props.filter((p, i, a) => a.findIndex((q) => q.id.value === p.id.value) === i));
  props(ast, ctx);
  for (const c of ast.characters) {
    if (RESERVED.has(c.id.value.toLowerCase()))
      d.error('E-RESERVED-ID', c.id.loc, `'${c.id.value}' is a keyword and can't name a character`, `use another name, e.g. '${c.id.value}-1'`);
    ctx.chars.add(c.id.value);
  }
  const isView = (n: string) => VIEWS.includes(n) || n in VIEW_ALIASES;
  for (const p of ast.poses) {
    const n = p.id.value;
    if (!BUILTIN_POSES.includes(n) && (ctx.emotions.has(n) || ast.emotions.some((e) => e.id.value === n) || isView(n)))
      d.error('E-AMBIGUOUS-NAME', p.id.loc, `pose '${n}' has the same name as ${isView(n) ? 'a view' : 'an emotion'}, so '(${n})' would be ambiguous`,
        `rename the pose, e.g. 'pose ${n}-pose: ...'`);
    const layer = POSE_LAYERS.find((l) => l === p.layer?.value);
    ctx.poses.set(n, { source: 'script', layer, limbs: expandLimbs(p.fields.map((f) => f.key)) });
  }
  for (const e of ast.emotions) {
    const n = e.id.value;
    if (BUILTIN_EMOTIONS.includes(n)) {
      ctx.emotions.set(n, 'script'); // overrides the built-in (warned above)
      continue;
    }
    if ((ctx.poses.has(n) && ctx.poses.get(n)!.source !== 'script') || isView(n))
      d.error('E-AMBIGUOUS-NAME', e.id.loc, `emotion '${n}' has the same name as ${isView(n) ? 'a view' : 'a pose'}, so '(${n})' would be ambiguous`,
        `rename the emotion, e.g. 'emotion ${n}-face:'`);
    ctx.emotions.set(n, 'script');
  }
}

function styles(ast: Script, ctx: Ctx): void {
  const { d } = ctx;
  const parent = new Map<string, Token | undefined>(ast.styles.map((s) => [s.id.value, s.extends]));
  for (const s of ast.styles) {
    if (s.extends) styleRef(s.extends, ast, ctx);
    // cycle: follow extends within the script
    const chain = [s.id.value];
    for (let p = s.extends; p && parent.has(p.value); p = parent.get(p.value)) {
      chain.push(p.value);
      if (p.value === s.id.value) {
        d.error('E-STYLE-CYCLE', s.extends!.loc, `styles extend each other in a loop: ${chain.join(' -> ')}`, `make one of them extend a built-in style, e.g. 'extends hybrid'`);
        break;
      }
      if (chain.length > 16) break;
    }
    for (const f of s.fields) {
      const keys = STYLE_GROUPS[f.key];
      if (!keys) {
        d.error('E-UNKNOWN-STYLE-GROUP', keyLoc(f), `'${f.key}' is not a style group`, didYouMean(f.key, Object.keys(STYLE_GROUPS)));
        continue;
      }
      if (f.key === 'description') continue;
      for (const it of f.items) {
        const k = it.words[0]!;
        if (!keys.includes(k)) d.error('E-UNKNOWN-STYLE-KEY', wordLoc(it, 0), `'${k}' is not a key of '${f.key}'`, didYouMean(k, keys, 16));
        else if (it.words.length < 2) d.error('E-MISSING-VALUE', it.loc, `'${f.key}: ${k}' has no value`, `write '${k} <value>', e.g. '${f.key}: ${k} 1'`);
      }
    }
  }
}

function styleRef(t: Token, ast: Script, ctx: Ctx): void {
  const packStyles = Object.keys(ctx.packs.styles);
  if (BUILTIN_STYLES.includes(t.value) || packStyles.includes(t.value) || ast.styles.some((s) => s.id.value === t.value)) return;
  const all = [...BUILTIN_STYLES, ...packStyles, ...ast.styles.map((s) => s.id.value)];
  const guess = suggest(t.value, all);
  ctx.d.error('E-UNKNOWN-STYLE', t.loc, `unknown style '${t.value}'`,
    guess ? `did you mean '${guess}'?` : packHint(ctx, 'style', t.value) ?? `use one of: ${all.join(', ')}, or define 'style ${t.value} extends hybrid:'`);
}

/** "pack 'noir' has it: add 'use: noir'", when an available pack that isn't in use provides the name. */
function packHint(ctx: Ctx, kind: PackKind, name: string): string | undefined {
  const id = providerOf(kind, name, ctx.using, ctx.extra);
  return id ? `pack '${id}' has ${kind} '${name}': add 'use: ${id}' at the top of the script` : undefined;
}

/** Loc of word i of an item (approximate if the source had runs of spaces). */
function wordLoc(w: Words, i: number): Loc {
  const before = w.words.slice(0, i).join(' ').length + (i > 0 ? 1 : 0);
  const col = w.loc.col + before;
  return { line: w.loc.line, col, endLine: w.loc.line, endCol: col + w.words[i]!.length };
}

function poseBlock(b: PoseBlock, ctx: Ctx): void {
  const { d } = ctx;
  const { fields, layer, rig } = b;
  if (!layer) d.error('E-MISSING-LAYER', { ...b.loc, col: b.loc.endCol - 1 }, 'a pose needs a layer after its colon', "write 'pose <id>: gesture' (layers: base, modifier, gesture)");
  else if (!POSE_LAYERS.includes(layer.value as PoseLayer))
    d.error('E-UNKNOWN-LAYER', layer.loc, `'${layer.value}' is not a pose layer (base, modifier, gesture)`, didYouMean(layer.value, POSE_LAYERS));
  if (rig && !RIGS.includes(rig.value)) d.warn('W-UNKNOWN-RIG', rig.loc, `'${rig.value}' is not a known rig or rig class`, didYouMean(rig.value, RIGS));
  for (const f of fields)
    if (!POSE_CHANNELS.includes(f.key))
      d.warn('W-UNKNOWN-CHANNEL', keyLoc(f), `'${f.key}' is not a known pose channel`, didYouMean(f.key, POSE_CHANNELS, 14));
}

function emotionBlock(b: EmotionBlock, ctx: Ctx): void {
  const { d } = ctx;
  const { inline, fields } = b;
  const id = b.id.value;
  const mixItem = (w: Words) => {
    const name = w.words[0]!;
    const num = w.words[1];
    if (name === id) d.error('E-EMOTION-CYCLE', w.loc, `emotion '${id}' mixes itself`, 'mix other emotions, e.g. \'mix: embarrassed 0.6, amused 0.4\'');
    else emotionName(name, wordLoc(w, 0), ctx);
    if (w.words.length > 2 || (num !== undefined && !NUMBER.test(num)))
      d.error('E-BAD-NUMBER', w.loc, `a mix item is '<emotion> <weight>'`, `write '${name} 0.5'`);
    else if (num !== undefined && !inRange(Number(num)))
      d.error('E-WEIGHT-RANGE', w.loc, `weight ${num} is outside 0..1`, `write '${name} ${clamp01(Number(num))}'`);
  };
  inline.forEach(mixItem);
  if (inline.length === 0 && fields.length === 0)
    d.warn('W-EMPTY-EMOTION', b.id.loc, `emotion '${id}' sets nothing`, "add '  mix: embarrassed 0.6, amused 0.4'");
  for (const f of fields) {
    if (!EMOTION_KEYS.includes(f.key)) {
      d.error('E-UNKNOWN-EMOTION-KEY', keyLoc(f), `'${f.key}' is not an emotion setting`, didYouMean(f.key, EMOTION_KEYS, 16));
      continue;
    }
    if (f.key === 'mix') f.items.forEach(mixItem);
    else if (f.items.length !== 1 || f.items[0]!.words.length !== 1 || !NUMBER.test(f.items[0]!.words[0]!))
      d.error('E-BAD-NUMBER', f.items[0]?.loc ?? f.loc, `'${f.key}:' takes one number`, `write '${f.key}: 0.5'`);
  }
}

/** Checks an emotion name used in a mix; returns false when unknown. */
function emotionName(name: string, loc: Loc, ctx: Ctx): void {
  const src = ctx.emotions.get(name);
  if (src === 'planned') notDrawn('emotion', name, loc, ctx);
  if (src) return;
  unknownWord(name, loc, ctx, 'emotion');
}

function notDrawn(kind: string, name: string, loc: Loc, ctx: Ctx): void {
  ctx.d.warn('W-NOT-YET-DRAWN', loc, `${kind} '${name}' is planned but not drawn yet; it renders as ${kind === 'pose' ? 'standing' : 'neutral'} for now`,
    `define it in the script ('${kind} ${name}:${kind === 'pose' ? ' base' : ''}') or use a built-in ${kind}`);
}

const inRange = (n: number) => n >= 0 && n <= 1;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function vocabulary(ctx: Ctx): { name: string; kind: 'pose' | 'emotion' | 'view' }[] {
  return [
    ...[...ctx.poses.keys()].map((name) => ({ name, kind: 'pose' as const })),
    ...[...ctx.emotions.keys()].map((name) => ({ name, kind: 'emotion' as const })),
    ...VIEWS.map((name) => ({ name, kind: 'view' as const })),
  ];
}

/** Reports an unknown word with the nearest match. `only` limits suggestions to one vocabulary. */
function unknownWord(name: string, loc: Loc, ctx: Ctx, only?: 'pose' | 'emotion'): void {
  const vocab = vocabulary(ctx).filter((v) => !only || v.kind === only);
  const guess = suggest(name, vocab.map((v) => v.name));
  const kind = guess ? vocab.find((v) => v.name === guess)!.kind : only;
  const hint = guess ? undefined : (only !== 'emotion' ? packHint(ctx, 'pose', name) : undefined) ?? (only !== 'pose' ? packHint(ctx, 'emotion', name) : undefined);
  const fix = guess
    ? `did you mean '${guess}'?`
    : hint
      ? hint
      : /^[a-z_][\w-]*( [a-z_][\w-]*)*$/.test(name)
      ? `define it first ('emotion ${name}:' or 'pose ${name}: gesture' with indented lines), or use a built-in: ${[...BUILTIN_POSES, ...BUILTIN_EMOTIONS].join(', ')}`
      : `items are a pose, view or emotion with an optional weight 0..1, e.g. 'tired 0.8'; built-ins: ${[...BUILTIN_POSES, ...BUILTIN_EMOTIONS].join(', ')}`;
  const code = kind === 'pose' ? 'E-UNKNOWN-POSE' : kind === 'emotion' ? 'E-UNKNOWN-EMOTION' : kind === 'view' ? 'E-UNKNOWN-VIEW' : 'E-UNKNOWN-WORD';
  ctx.d.error(code, loc, `unknown ${kind ?? 'word'} '${name}'`, fix);
}

/** Prop definitions: duplicates, built-in overrides, and the SVG itself (imported here, so errors have a line). */
function props(ast: Script, ctx: Ctx): void {
  const { d } = ctx;
  const seen = new Set<string>();
  for (const p of ast.props) {
    const id = p.id.value;
    const key = `${id}#${p.view ?? 'front'}`;
    if (seen.has(key)) d.error('E-DUPLICATE-PROP', p.id.loc, `prop '${id}'${p.view === 'side' ? ' (side view)' : ''} is defined twice`, 'rename it or remove one of the definitions');
    else if (BUILTIN_PROPS.includes(id) && ![...seen].some((k) => k.startsWith(`${id}#`)))
      d.warn('W-OVERRIDES-BUILTIN', p.id.loc, `'${id}' is also a built-in prop; this script's drawing overrides it`,
        `remove this definition to use the built-in '${id}', or rename it, e.g. '${id}-2'`);
    seen.add(key);
    if (RESERVED.has(id.toLowerCase())) d.error('E-RESERVED-ID', p.id.loc, `'${id}' is a keyword and can't name a prop`, `use another name, e.g. '${id}-1'`);
    ctx.props.add(id);
    try {
      loadPropView(id, p.svg.value, p.grip);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const m = /^SVG import(?:, line (\d+))?: (.*)$/s.exec(msg);
      const rel = m?.[1] ? Number(m[1]) : 1;
      const line = p.svg.loc.line + rel - 1;
      const col = rel === 1 ? p.svg.loc.col : 1;
      const [what, fix] = (m?.[2] ?? msg).split(/\.? Fix: /);
      d.error('E-PROP-SVG', { line, col, endLine: line, endCol: col + 4 }, `prop '${id}': ${what}`, fix ?? 'draw it with rect, circle, ellipse, line, polyline, polygon and path, in plain colours');
    }
  }
}

/** Checks a prop name used in a beat. */
function propRef(t: Token, ctx: Ctx): void {
  if (ctx.props.has(t.value)) return;
  const guess = suggest(t.value, ctx.props);
  ctx.d.error('E-UNKNOWN-PROP', t.loc, `unknown prop '${t.value}'`,
    guess ? `did you mean '${guess}'?` : packHint(ctx, 'prop', t.value) ?? `define it first ('prop ${t.value}: <svg viewBox="0 0 100 100">...</svg>'), or use a built-in: ${BUILTIN_PROPS.join(', ')}`);
}

function propBeat(b: PropBeat, ctx: Ctx): void {
  propRef(b.prop, ctx);
  if (b.on && !SURFACES.includes(b.on.value))
    ctx.d.error('E-UNKNOWN-SURFACE', b.on.loc, `'${b.on.value}' is not a surface a prop can stand on`, didYouMean(b.on.value, SURFACES));
  if (b.near) charRef(b.near, ctx, "the prop's 'near' character");
}

/** `holding [a|the] [small|large] <prop> [size n]`. */
function holdItem(rest: string, loc: Loc, ctx: Ctx): Item {
  const { d } = ctx;
  const text = `holding ${rest}`.trim();
  const unknown: Item = { kind: 'unknown', text, loc };
  const ws = rest.split(' ').filter(Boolean);
  let sizeWord: SizeWord | undefined;
  let size: number | undefined;
  const names: string[] = [];
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]!;
    const lw = w.toLowerCase();
    if (lw === 'a' || lw === 'an' || lw === 'the') continue;
    if ((lw === 'small' || lw === 'large') && !names.length) sizeWord = lw;
    else if (lw === 'size' && NUMBER.test(ws[i + 1] ?? '')) {
      size = Number(ws[++i]) + 0;
      if (size <= 0 || size > 5) {
        d.error('E-BAD-NUMBER', loc, `'size ${ws[i]}' is outside 0..5`, `write 'size 0.5' (half size) or 'size 2'`);
        return unknown;
      }
    } else names.push(w);
  }
  if (sizeWord && size !== undefined) {
    d.error('E-TWO-SIZES', loc, 'a prop takes one size', `keep one of '${sizeWord}' and 'size ${size}'`);
    return unknown;
  }
  if (!names.length) {
    d.error('E-MISSING-VALUE', loc, "'holding' needs a prop", `write 'holding coffee-mug' (built-ins: ${BUILTIN_PROPS.join(', ')})`);
    return unknown;
  }
  const name = names.join('-');
  const start = loc.col + text.toLowerCase().lastIndexOf(names[0]!.toLowerCase());
  const prop: Token = { value: name, loc: { line: loc.line, col: start, endLine: loc.line, endCol: start + names.join(' ').length } };
  if (names.length > 1 || IDENT.exec(name)?.[0] !== name) {
    const hint = ctx.props.has(name.toLowerCase()) ? `write 'holding ${name.toLowerCase()}'` : `prop names are one word, e.g. 'holding coffee-mug'`;
    d.error('E-UNKNOWN-PROP', prop.loc, `'${names.join(' ')}' is not a prop name`, hint);
    return unknown;
  }
  propRef(prop, ctx);
  const r: Extract<Item, { kind: 'hold' }> = { kind: 'hold', prop, loc };
  if (sizeWord) r.sizeWord = sizeWord;
  if (size !== undefined) r.size = size;
  return r;
}

function charRef(t: Token, ctx: Ctx, role: string): void {
  if (ctx.chars.has(t.value)) return;
  const guess = suggest(t.value, ctx.chars);
  ctx.d.error('E-UNKNOWN-CHARACTER', t.loc, `${role} '${t.value}' is not defined`,
    guess ? `did you mean '${guess}'?` : packHint(ctx, 'character', t.value) ?? `define it before the panels: 'character ${t.value}: short, palette teal'`);
}

// ---- parenthetical items ------------------------------------------------------------------------

function beat(b: CharacterBeat, ctx: Ctx): void {
  charRef(b.who, ctx, 'character');
  b.items = b.items.map((it) => (it.kind === 'unknown' ? classify(it.text, it.loc, ctx) : it));
  combos(b, ctx);
  if (b.text && !b.text.value.trim()) ctx.d.warn('W-EMPTY-TEXT', b.text.loc, 'empty dialogue', `remove the colon and quotes, or write the line`);
}

const NUM = String.raw`([-+]?(?:\d+(?:\.\d*)?|\.\d+))`;

export function classify(text: string, loc: Loc, ctx: Ctx): Item {
  const { d } = ctx;
  const t = text.toLowerCase();
  const unknown: Item = { kind: 'unknown', text, loc };

  const hold = /^holding(?: (.*))?$/i.exec(text);
  if (hold) return holdItem(hold[1] ?? '', loc, ctx);

  const at = /^(.+?) at ([A-Za-z_][\w-]*)$/.exec(text);
  if (at) {
    const base = at[1]!.toLowerCase();
    const id = at[2]!;
    const target: Token = { value: id, loc: { line: loc.line, col: loc.endCol - id.length, endLine: loc.line, endCol: loc.endCol } };
    const baseLoc: Loc = { ...loc, endCol: loc.col + at[1]!.length };
    if (base === 'looking') {
      charRef(target, ctx, 'look target');
      return { kind: 'look', target, loc };
    }
    const r = classify(at[1]!, baseLoc, ctx);
    if (r.kind === 'pose' && ctx.poses.get(r.name)?.layer !== 'base' && ctx.poses.get(r.name)?.layer !== 'modifier') {
      charRef(target, ctx, 'target');
      return { ...r, target, loc };
    }
    if (r.kind !== 'unknown')
      d.error('E-BAD-TARGET', loc, `only gestures and 'looking' take 'at <character>'`, `write 'pointing at ${id}' or 'looking at ${id}'`);
    return unknown;
  }

  const look = /^looking(?: (.*))?$/.exec(t);
  if (look) {
    const dir = look[1] ?? '';
    if ((LOOK_DIRECTIONS as readonly string[]).includes(dir)) return { kind: 'look', toward: dir as (typeof LOOK_DIRECTIONS)[number], loc };
    const opts = [...LOOK_DIRECTIONS.map((x) => `looking ${x}`), 'looking at <character>'];
    d.error('E-UNKNOWN-LOOK', loc, `'${text}' is not a look direction`, didYouMean(t, opts));
    return unknown;
  }

  const head = new RegExp(`^(head turn|turn)(?: ${NUM})?$`).exec(t);
  if (head) {
    if (head[2] === undefined) {
      d.error('E-MISSING-VALUE', loc, `'${head[1]}' needs an angle in degrees`, `write '${head[1]} 30'`);
      return unknown;
    }
    const value = Number(head[2]) + 0;
    if (head[1] === 'head turn' && Math.abs(value) > 90)
      d.warn('W-CLAMP', loc, `head turn is limited to -90..90; ${value} will be clamped`, `write 'head turn ${value > 0 ? 90 : -90}', or turn the body: 'turn ${value}'`);
    else if (Math.abs(value) > 180) d.warn('W-CLAMP', loc, `turn ${value} is outside -180..180`, `write 'turn ${((((value + 180) % 360) + 360) % 360) - 180}'`);
    return { kind: 'raw', channel: head[1]!, value, loc };
  }

  const nm = new RegExp(`^(.+?) ${NUM}$`).exec(t);
  const name = nm ? nm[1]! : t;
  const num = nm ? Number(nm[2]) + 0 : undefined;
  const nameLoc: Loc = nm ? { ...loc, endCol: loc.col + name.length } : loc;

  const view = VIEW_ALIASES[name] ?? (VIEWS.includes(name) ? name : undefined);
  if (view) {
    if (num !== undefined) d.error('E-VIEW-WEIGHT', loc, `views take no number`, `write '${view}', or 'turn ${num}' for an in-between angle`);
    return { kind: 'view', name: view, loc };
  }
  const pose = ctx.poses.get(name);
  if (pose) {
    if (pose.source === 'planned') notDrawn('pose', name, nameLoc, ctx);
    const r: Extract<Item, { kind: 'pose' }> = { kind: 'pose', name, source: pose.source, loc };
    if (num !== undefined) {
      if (!inRange(num)) d.error('E-WEIGHT-RANGE', loc, `pose weight ${nm![2]} is outside 0..1`, `write '${name} ${clamp01(num)}'`);
      r.weight = num;
    }
    return r;
  }
  const emo = ctx.emotions.get(name);
  if (emo) {
    if (emo === 'planned') notDrawn('emotion', name, nameLoc, ctx);
    const r: Extract<Item, { kind: 'emotion' }> = { kind: 'emotion', name, source: emo, loc };
    if (num !== undefined) {
      if (!inRange(num)) d.error('E-WEIGHT-RANGE', loc, `emotion weight ${nm![2]} is outside 0..1`, `write '${name} ${clamp01(num)}'`);
      r.weight = num;
    }
    return r;
  }
  if (FACE_CHANNELS.map((c) => c.toLowerCase()).includes(name) || /^[a-z]+(\.[a-z]+)+$/.test(name)) {
    const channel = FACE_CHANNELS.find((c) => c.toLowerCase() === name) ?? name;
    if (num === undefined) {
      d.error('E-MISSING-VALUE', loc, `'${channel}' is a raw channel and needs a number`, `write '${channel} 0.5'`);
      return unknown;
    }
    if (name.includes('.') && !POSE_CHANNELS.some((c) => name.startsWith(c + '.') || name === c))
      d.warn('W-UNKNOWN-CHANNEL', nameLoc, `'${name}' is not a known channel`, didYouMean(name, POSE_CHANNELS, 14));
    return { kind: 'raw', channel, value: num, loc };
  }
  const verb = BALLOON_WORDS[name];
  if (verb) {
    d.error('E-BALLOON-IN-PARENS', loc, `'${text}' is a balloon type, not a pose or emotion`, `put it before the colon: '<name> (…) ${verb}: "..."'`);
    return unknown;
  }
  unknownWord(name, nameLoc, ctx);
  return unknown;
}

/** Cross-item rules for one character line. */
function combos(b: CharacterBeat, ctx: Ctx): void {
  const { d } = ctx;
  let base: Item | undefined;
  let view: Item | undefined;
  let look: Item | undefined;
  const limbs = new Map<string, string>();
  const names = new Set<string>();
  let emoSum = 0;
  let emoCount = 0;
  let holds = 0;
  for (const it of b.items) {
    if (it.kind === 'unknown') continue;
    const key = it.kind === 'raw' ? it.channel : it.kind === 'look' ? 'look' : it.kind === 'hold' ? `holding ${it.prop.value}` : it.name;
    if (names.has(key) && it.kind !== 'look') d.warn('W-DUPLICATE-ITEM', it.loc, `'${key}' appears twice`, 'remove the repeat');
    names.add(key);
    if (it.kind === 'pose') {
      const info = ctx.poses.get(it.name);
      if (info?.layer === 'base' && it.weight === undefined) {
        if (base) d.error('E-TWO-BASES', it.loc, `'${it.name}' and '${(base as { name: string }).name}' are both base poses`,
          `keep one, or blend them with weights: '${(base as { name: string }).name} 0.6, ${it.name} 0.4'`);
        else base = it;
      }
      if (info?.layer === 'gesture')
        for (const l of info.limbs) {
          const other = limbs.get(l);
          if (other && other !== it.name) {
            d.error('E-GESTURE-CONFLICT', it.loc, `'${it.name}' and '${other}' both move ${l}`, `keep one of '${other}' and '${it.name}'`);
            break;
          }
          limbs.set(l, it.name);
        }
      if (it.target?.value === b.who.value) d.warn('W-SELF-TARGET', it.target.loc, `'${b.who.value}' targets themselves`, 'target another character');
    } else if (it.kind === 'view' || (it.kind === 'raw' && it.channel === 'turn')) {
      if (view) d.error('E-TWO-VIEWS', it.loc, 'a character can face only one way per panel', `keep one of '${itemText(view)}' and '${itemText(it)}'`);
      else view = it;
    } else if (it.kind === 'look' || (it.kind === 'raw' && it.channel === 'head turn')) {
      if (look) d.error('E-TWO-LOOKS', it.loc, 'the head can look only one way', `keep one of '${itemText(look)}' and '${itemText(it)}'`);
      else look = it;
    } else if (it.kind === 'emotion') {
      emoSum += it.weight ?? 1;
      emoCount++;
    } else if (it.kind === 'hold') {
      holds++;
      if (holds === 3) d.error('E-TOO-MANY-PROPS', it.loc, 'a character has two hands, so at most two props', `remove '${itemText(it)}'`);
    }
  }
  if (emoCount > 1 && emoSum > 1.001) {
    const first = b.items.find((i) => i.kind === 'emotion')!;
    d.warn('W-EMOTION-SUM', first.loc, `emotion weights add up to ${+emoSum.toFixed(3)}; they blend as fractions of 1`,
      `scale them to sum to 1, e.g. ${b.items.filter((i) => i.kind === 'emotion').map((i) => `'${(i as { name: string }).name} ${+(((i as { weight?: number }).weight ?? 1) / emoSum).toFixed(2)}'`).join(', ')}`);
  }
}

/** Plain decimal, never exponent notation, so the text parses back to the same number. */
export function num(n: number): string {
  const s = String(n);
  return /e/i.test(s) ? n.toFixed(20).replace(/\.?0+$/, '') : s;
}

export function itemText(it: Item): string {
  switch (it.kind) {
    case 'pose':
      return `${it.name}${it.weight !== undefined ? ' ' + num(it.weight) : ''}${it.target ? ' at ' + it.target.value : ''}`;
    case 'emotion':
      return `${it.name}${it.weight !== undefined ? ' ' + num(it.weight) : ''}`;
    case 'view':
      return it.name;
    case 'look':
      return it.target ? `looking at ${it.target.value}` : `looking ${it.toward}`;
    case 'raw':
      return `${it.channel} ${num(it.value)}`;
    case 'hold':
      return `holding ${it.sizeWord ? it.sizeWord + ' ' : ''}${it.prop.value}${it.size !== undefined ? ' size ' + num(it.size) : ''}`;
    case 'unknown':
      return it.text;
  }
}
