/**
 * Pack validation: the same rules a script's own definitions go through. Styles resolve with the
 * Inker's validateStyle (via resolveStyle), props import through svgToPrims, characters through the
 * shorthand reader (any word it can't draw is an error here, not a warning), poses and emotions
 * against the engine's channel lists and ranges, setting phrases through parseSetting. Every issue
 * names its field and, where there is one, a fix.
 */
import { resolveStyle, StyleError, PALETTE_ROLES } from '../inker/index.ts';
import type { StyleDef } from '../inker/index.ts';
import {
  ADD_CHANNELS, BUILTIN_COAT_WORDS, CAST, CAT_POSE_NAMES, EMOTION_NAMES, FACE_PARAM_NAMES, FACE_RANGE, POSE_NAMES, SETTING_WORDS,
  VIEW_NAMES, blend, parseSetting, specFromShorthand, withFace, withOverlay,
} from '../pencils/index.ts';
import type { CatCoat, FaceParams, Overlay, PoseDef } from '../pencils/index.ts';
import { BUILTIN_PROP_NAMES, loadPropView } from '../props/index.ts';
import type { Pack, PackCharacter, PackIssue, PackProp } from './types.ts';

/** A pack after validation: every entry checked and in the form the engine uses. */
export interface LoadedPack {
  id: string;
  description: string;
  styles: Record<string, StyleDef>;
  characters: Record<string, { traits: string[][]; fields: { key: string; name?: string; items: string[][] }[]; description?: string }>;
  poses: Record<string, PoseDef>;
  emotions: Record<string, FaceParams>;
  props: Record<string, PackProp>;
  settings: Record<string, string>;
  coats: Record<string, CatCoat>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const PACK_ID = /^[a-z][a-z0-9-]{0,31}$/;
const IDENT = /^[a-z][a-z0-9-]{0,39}$/;
/** Pose and emotion names may be several words (`on phone`), like `arms crossed`. */
const PHRASE = /^[a-z][a-z0-9-]*( [a-z][a-z0-9-]*){0,3}$/;

const BUILTIN_STYLE_NAMES = ['base', 'hybrid', 'loose', 'retro', 'bold', 'clean'];
const BUILTIN_POSES: readonly string[] = [...new Set([...POSE_NAMES, ...CAT_POSE_NAMES, 'hovering', 'kneeling'])];
const BUILTIN_EMOTIONS: readonly string[] = [...EMOTION_NAMES, 'wistful', 'angry', 'confused'];
const PATTERNS: readonly CatCoat['pattern'][] = ['plain', 'tabby', 'calico', 'tuxedo', 'points', 'spotted'];
const LIMB_KEYS = ['forelimb.primary', 'forelimb.other', 'forelimb.both', 'hindlimb'];
const LIMB_POSE_KEYS = ['upper', 'lower', 'aim', 'screen', 'side', 'hand', 'reach', 'alt'];
const HANDS = ['fist', 'point', 'open'];
const REACH = ['face', 'chin', 'ear', 'hip', 'desk', 'elbow', 'present', 'present-low'];
/** Additive channel ranges: big enough for any readable pose, small enough that a rig can't fold. */
const ADD_RANGE: Readonly<Record<string, [number, number]>> = {
  'spine.lean': [-30, 40], 'spine.side': [-20, 20], 'head.pitch': [-30, 30], 'head.roll': [-20, 20], 'head.drop': [-6, 8],
  'shoulders.lift': [-6, 8], 'hips.crouch': [0, 1], 'legs.cross': [0, 1],
};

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

/** Nearest option within a typo-sized distance. */
export function nearest(word: string, options: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bd = Infinity;
  for (const o of options) {
    const dist = editDistance(word.toLowerCase(), o.toLowerCase());
    if (dist < bd) {
      bd = dist;
      best = o;
    }
  }
  return bd <= Math.max(1, Math.floor(word.length / 3)) ? best : undefined;
}

const dym = (w: string, opts: readonly string[]): string => {
  const g = nearest(w, opts);
  return g ? `did you mean '${g}'?` : `use one of: ${opts.join(', ')}`;
};

/** Split shorthand text the way the script reader does: comma items, then words. */
function shorthandItems(text: string): string[][] {
  return text.split(',').map((i) => i.trim().split(/\s+/).filter(Boolean)).filter((w) => w.length);
}

class Checker {
  readonly issues: PackIssue[] = [];
  readonly pack: string;
  constructor(pack: string) {
    this.pack = pack;
  }
  add(field: string, message: string, fix?: string): void {
    const i: PackIssue = { pack: this.pack, field, message };
    if (fix) i.fix = fix;
    this.issues.push(i);
  }
  num(field: string, v: unknown, lo: number, hi: number, why = ''): boolean {
    if (!isNum(v)) {
      this.add(field, `${field} = ${JSON.stringify(v)} is not a number`, `use a number from ${lo} to ${hi}`);
      return false;
    }
    if (v < lo || v > hi) {
      this.add(field, `${field} = ${v} is out of range ${lo}..${hi}${why ? ` (${why})` : ''}`, `use ${Math.min(hi, Math.max(lo, v))}`);
      return false;
    }
    return true;
  }
  keys(field: string, v: Obj, allowed: readonly string[]): void {
    for (const k of Object.keys(v))
      if (!allowed.includes(k)) this.add(`${field}.${k}`, `'${k}' is not a field of ${field}`, dym(k, allowed));
  }
  /** A record of named entries; returns its entries (or none if it isn't an object). */
  record(field: string, v: unknown): [string, unknown][] {
    if (v === undefined) return [];
    if (!isObj(v)) {
      this.add(field, `${field} must be an object of name: entry`);
      return [];
    }
    return Object.entries(v);
  }
  name(field: string, name: string, re: RegExp, what: string, taken: readonly string[], takenWhat: string): boolean {
    if (!re.test(name)) {
      this.add(field, `'${name}' is not a valid ${what} name: lowercase letters, digits and '-'${re === PHRASE ? ', up to four words' : ', one word'}`,
        `e.g. '${name.toLowerCase().replace(/[^a-z0-9 -]/g, '').trim() || 'my-' + what}'`);
      return false;
    }
    if (taken.includes(name)) {
      this.add(field, `'${name}' is already ${takenWhat}, so a script couldn't tell them apart`, `rename it, e.g. '${name}-2'`);
      return false;
    }
    return true;
  }
}

const STRUCT_KEYS = ['id', 'description', 'version', 'styles', 'characters', 'poses', 'emotions', 'props', 'settings', 'coats'];

/** Validate a pack. Returns the loaded form (entries with problems are dropped) and every issue found. */
export function validatePack(input: unknown): { pack: LoadedPack; issues: PackIssue[] } {
  const raw: Obj = isObj(input) ? input : {};
  const id = typeof raw.id === 'string' ? raw.id : '?';
  const c = new Checker(id);
  const out: LoadedPack = { id, description: '', styles: {}, characters: {}, poses: {}, emotions: {}, props: {}, settings: {}, coats: {} };
  if (!isObj(input)) {
    c.add('', 'a pack must be an object: { id, description, styles?, characters?, poses?, emotions?, props?, settings?, coats? }');
    return { pack: out, issues: c.issues };
  }
  if (!PACK_ID.test(id)) c.add('id', `pack id ${JSON.stringify(raw.id)} must be lowercase letters, digits and '-', starting with a letter`, "e.g. 'office-extras'");
  if (typeof raw.description !== 'string' || !raw.description.trim() || raw.description.length > 300)
    c.add('description', 'a pack needs a description of at most 300 characters', "say what it adds, e.g. 'Office props and poses'");
  else out.description = raw.description;
  c.keys('pack', raw, STRUCT_KEYS);

  // ---- coats first: characters may use them
  for (const [w, v] of c.record('coats', raw.coats)) {
    const f = `coats.${w}`;
    if (!c.name(f, w, IDENT, 'coat', BUILTIN_COAT_WORDS, 'a built-in cat word')) continue;
    if (!isObj(v)) {
      c.add(f, `${f} must be { fur, pattern, marks?, patches?, eyes? }`);
      continue;
    }
    c.keys(f, v, ['fur', 'pattern', 'marks', 'patches', 'eyes', 'description']);
    const n0 = c.issues.length;
    const role = (k: string, r: unknown) => {
      if (typeof r !== 'string' || !(PALETTE_ROLES as readonly string[]).includes(r)) c.add(`${f}.${k}`, `${JSON.stringify(r)} is not a palette role`, typeof r === 'string' ? dym(r, PALETTE_ROLES) : `e.g. 'hair-brown'`);
    };
    role('fur', v.fur);
    if (!PATTERNS.includes(v.pattern as CatCoat['pattern'])) c.add(`${f}.pattern`, `${JSON.stringify(v.pattern)} is not a coat pattern`, dym(String(v.pattern), PATTERNS));
    if (v.marks !== undefined) role('marks', v.marks);
    if (v.eyes !== undefined) role('eyes', v.eyes);
    if (v.patches !== undefined) {
      if (!Array.isArray(v.patches) || v.patches.length !== 2) c.add(`${f}.patches`, 'patches must be two palette roles', "e.g. ['mustard', 'hair-black']");
      else v.patches.forEach((r, i) => role(`patches.${i}`, r));
    }
    if (c.issues.length === n0) {
      const coat: CatCoat = { fur: v.fur as string, pattern: v.pattern as CatCoat['pattern'] };
      if (v.marks !== undefined) coat.marks = v.marks as string;
      if (v.eyes !== undefined) coat.eyes = v.eyes as string;
      if (v.patches !== undefined) coat.patches = [...(v.patches as [string, string])];
      out.coats[w] = coat;
    }
  }

  // ---- styles
  const styleDefs: Record<string, StyleDef> = {};
  const styleEntries = c.record('styles', raw.styles);
  for (const [sid, v] of styleEntries) {
    const f = `styles.${sid}`;
    if (!c.name(f, sid, IDENT, 'style', BUILTIN_STYLE_NAMES, 'a built-in style')) continue;
    if (!isObj(v)) {
      c.add(f, `${f} must be a style object ({ extends, line, color, shading, ... })`);
      continue;
    }
    if (v.id !== undefined && v.id !== sid) c.add(`${f}.id`, `${f}.id is '${String(v.id)}' but the entry is named '${sid}'`, `remove id, or name the entry '${String(v.id)}'`);
    styleDefs[sid] = { ...(v as StyleDef), id: sid };
  }
  for (const sid of Object.keys(styleDefs)) {
    try {
      resolveStyle(sid, styleDefs);
      out.styles[sid] = styleDefs[sid]!;
    } catch (e) {
      if (!(e instanceof StyleError)) throw e;
      for (const iss of e.issues) {
        const [msg, fix] = iss.message.split(/\.? Fix: /);
        c.add(`styles.${sid}.${iss.field}`, msg ?? iss.message, fix);
      }
    }
  }

  // ---- poses
  const viewish = [...VIEW_NAMES, 'back view'];
  for (const [n, v] of c.record('poses', raw.poses)) {
    const f = `poses.${n}`;
    if (!c.name(f, n, PHRASE, 'pose', [...BUILTIN_POSES, ...BUILTIN_EMOTIONS, ...viewish], 'a built-in pose, emotion or view')) continue;
    const n0 = c.issues.length;
    checkPose(c, f, v);
    if (c.issues.length === n0) out.poses[n] = v as PoseDef;
  }

  // ---- emotions (mixes may name built-ins or earlier-resolved emotions of this pack)
  const emoRaw = new Map(c.record('emotions', raw.emotions));
  const resolving = new Set<string>();
  const resolveEmotion = (n: string): FaceParams | undefined => {
    if (out.emotions[n]) return out.emotions[n];
    const v = emoRaw.get(n);
    const f = `emotions.${n}`;
    if (resolving.has(n)) {
      c.add(f, `emotion '${n}' mixes itself (through ${[...resolving].join(' -> ')})`, 'mix built-in emotions instead');
      return undefined;
    }
    if (!isObj(v)) {
      c.add(f, `${f} must be { mix?, face? }`, "e.g. { mix: { tired: 0.7 }, face: { lid: 0.4 } }");
      return undefined;
    }
    resolving.add(n);
    const n0 = c.issues.length;
    c.keys(f, v, ['mix', 'face', 'description']);
    const mix: [string, number][] = [];
    for (const [m, w] of c.record(`${f}.mix`, v.mix)) {
      if (!c.num(`${f}.mix.${m}`, w, 0, 1, 'a weight')) continue;
      if (EMOTION_NAMES.includes(m)) mix.push([m, w as number]);
      else if (emoRaw.has(m) && m !== n) {
        const sub = resolveEmotion(m);
        if (sub) mix.push([m, w as number]);
      } else if (m === n) c.add(`${f}.mix.${m}`, `emotion '${n}' mixes itself`, 'mix other emotions');
      else c.add(`${f}.mix.${m}`, `'${m}' is not a built-in emotion or one in this pack`, dym(m, [...EMOTION_NAMES, ...emoRaw.keys()]));
    }
    const face: Record<string, number> = {};
    for (const [k, x] of c.record(`${f}.face`, v.face)) {
      if (!(FACE_PARAM_NAMES as readonly string[]).includes(k)) {
        c.add(`${f}.face.${k}`, `'${k}' is not a face value`, dym(k, FACE_PARAM_NAMES));
        continue;
      }
      const [lo, hi] = FACE_RANGE[k as keyof FaceParams];
      if (c.num(`${f}.face.${k}`, x, lo, hi)) face[k] = x as number;
    }
    if (v.mix === undefined && v.face === undefined) c.add(f, `emotion '${n}' sets nothing`, 'give it a mix, face values, or both');
    resolving.delete(n);
    if (c.issues.length !== n0) return undefined;
    const vec = withOverlay(overlayOf(out), () => withFace(blend(mix.length ? mix : [['neutral', 1]]), face));
    out.emotions[n] = vec;
    return vec;
  };
  for (const n of emoRaw.keys()) {
    if (!c.name(`emotions.${n}`, n, PHRASE, 'emotion', [...BUILTIN_EMOTIONS, ...BUILTIN_POSES, ...viewish, ...Object.keys(out.poses)], 'a built-in emotion, a pose or a view')) continue;
    resolveEmotion(n);
  }

  // ---- props
  for (const [n, v] of c.record('props', raw.props)) {
    const f = `props.${n}`;
    if (!c.name(f, n, IDENT, 'prop', BUILTIN_PROP_NAMES, 'a built-in prop')) continue;
    if (!isObj(v) || typeof v.svg !== 'string') {
      c.add(f, `${f} must be { svg, side?, height?, grip? }`, `e.g. { svg: '<svg viewBox="0 0 100 100">...</svg>', height: 0.5 }`);
      continue;
    }
    const n0 = c.issues.length;
    c.keys(f, v, ['svg', 'side', 'height', 'grip', 'description']);
    if (v.height !== undefined) c.num(`${f}.height`, v.height, 0.1, 5, 'head heights');
    let grip: [number, number] | undefined;
    if (v.grip !== undefined) {
      if (!Array.isArray(v.grip) || v.grip.length !== 2 || !v.grip.every(isNum)) c.add(`${f}.grip`, 'grip must be [x, y] in the drawing\'s viewBox units', 'e.g. [40, 60]');
      else grip = [v.grip[0] as number, v.grip[1] as number];
    }
    for (const [view, svg] of [['svg', v.svg], ['side', v.side]] as const) {
      if (svg === undefined) continue;
      if (typeof svg !== 'string') {
        c.add(`${f}.${view}`, `${f}.${view} must be SVG text`);
        continue;
      }
      try {
        loadPropView(n, svg, grip);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const m = /^SVG import(?:, line (\d+))?: (.*)$/s.exec(msg);
        const [what, fix] = (m?.[2] ?? msg).split(/\.? Fix: /);
        c.add(`${f}.${view}`, `${m?.[1] ? `line ${m[1]} of the SVG: ` : ''}${what}`, fix ?? 'draw it with rect, circle, ellipse, line, polyline, polygon and path, in plain colours');
      }
    }
    if (c.issues.length === n0) out.props[n] = { ...(v as unknown as PackProp) };
  }

  // ---- setting phrases
  for (const [phrase, v] of c.record('settings', raw.settings)) {
    const f = `settings.${phrase}`;
    if (!c.name(f, phrase, PHRASE, 'setting', SETTING_WORDS, 'a built-in setting word')) continue;
    if (typeof v !== 'string' || !v.trim()) {
      c.add(f, `${f} must be built-in setting words, e.g. 'meeting room, whiteboard, clock'`);
      continue;
    }
    const s = parseSetting(v);
    if (s.warnings.length) c.add(f, `'${v}': ${s.warnings[0]}`, `use built-in setting words: ${SETTING_WORDS.filter((x) => !x.includes(' ')).slice(0, 12).join(', ')}, ...`);
    else if (s.place === 'none') c.add(f, `'${v}' names no place`, "start with a place, e.g. 'office, ...'");
    else out.settings[phrase] = v;
  }

  // ---- characters (last: they may use this pack's coats)
  for (const [n, v] of c.record('characters', raw.characters)) {
    const f = `characters.${n}`;
    if (!c.name(f, n, IDENT, 'character', [...Object.keys(CAST), 'caption', 'sfx', 'panel', 'prop', 'pose', 'emotion', 'style', 'title', 'use', 'character'], 'a built-in cast member or a keyword')) continue;
    const ch = v as PackCharacter;
    const look = typeof ch === 'string' ? ch : isObj(ch) && typeof ch.look === 'string' ? ch.look : undefined;
    if (look === undefined) {
      c.add(f, `${f} must be shorthand text or { look, fields? }`, "e.g. 'tall, skin deep, afro, palette red'");
      continue;
    }
    const fields: { key: string; name?: string; items: string[][] }[] = [];
    if (isObj(ch)) {
      c.keys(f, ch as Obj, ['look', 'fields', 'description']);
      for (const [k, t] of c.record(`${f}.fields`, (ch as Obj).fields)) {
        if (typeof t !== 'string') c.add(`${f}.fields.${k}`, 'a field is shorthand text', "e.g. tail: 'long, curl 0.6'");
        else {
          const [key, name] = k.split(/\s+/);
          fields.push({ key: key!, ...(name ? { name } : {}), items: shorthandItems(t) });
        }
      }
    }
    const traits = shorthandItems(look);
    const r = withOverlay(overlayOf(out), () => specFromShorthand(n, traits, fields));
    if (r.kind !== 'figure') {
      c.add(f, `'${look}': ${r.warnings[0] ?? 'this kind of character is not drawn yet'}`, 'packs may only ship characters Pencils can draw (people, cats, robots)');
      continue;
    }
    if (r.warnings.length) {
      c.add(f, r.warnings[0]!.replace(/^character '[^']*': /, ''), 'packs may only use words Pencils draws; see docs/cast.md');
      continue;
    }
    out.characters[n] = { traits, fields, ...(isObj(ch) && typeof ch.description === 'string' ? { description: ch.description } : {}) };
  }

  // ---- one name, one meaning, across the kinds a parenthetical reads
  for (const n of Object.keys(out.poses))
    if (out.emotions[n]) c.add(`emotions.${n}`, `'${n}' is both a pose and an emotion in this pack`, 'rename one of them');
  return { pack: out, issues: c.issues };
}

function checkPose(c: Checker, f: string, v: unknown): void {
  if (!isObj(v)) {
    c.add(f, `${f} must be a pose object { layer, support?, prefers?, limbs?, add? }`);
    return;
  }
  c.keys(f, v, ['layer', 'support', 'prefers', 'limbs', 'add', 'description']);
  if (!['base', 'modifier', 'gesture'].includes(v.layer as string)) c.add(`${f}.layer`, `layer ${JSON.stringify(v.layer)} must be base, modifier or gesture`, dym(String(v.layer), ['base', 'modifier', 'gesture']));
  if (v.support !== undefined && !['stand', 'sit'].includes(v.support as string)) c.add(`${f}.support`, `support must be 'stand' or 'sit'`);
  if (v.prefers !== undefined && !['standing', 'sitting'].includes(v.prefers as string)) c.add(`${f}.prefers`, `prefers must be 'standing' or 'sitting'`);
  const angles = (g: string, a: unknown) => {
    if (!isObj(a)) {
      c.add(g, `${g} must be { swing, spread } in degrees`);
      return;
    }
    c.keys(g, a, ['swing', 'spread']);
    c.num(`${g}.swing`, a.swing, -180, 360, 'degrees: 0 down, 90 forward, 180 up');
    c.num(`${g}.spread`, a.spread, -180, 180, 'degrees sideways from the body');
  };
  const pair = (g: string, a: unknown) => {
    if (!isObj(a)) {
      c.add(g, `${g} must be { upper, lower } in degrees`);
      return;
    }
    c.keys(g, a, ['upper', 'lower']);
    c.num(`${g}.upper`, a.upper, -360, 360);
    c.num(`${g}.lower`, a.lower, -360, 360);
  };
  const limbs = c.record(`${f}.limbs`, v.limbs);
  for (const [ch, lp] of limbs) {
    const g = `${f}.limbs.${ch}`;
    if (!LIMB_KEYS.includes(ch)) {
      c.add(g, `'${ch}' is not a limb channel`, dym(ch, LIMB_KEYS));
      continue;
    }
    if (!isObj(lp)) {
      c.add(g, `${g} must be a limb pose { upper?, lower?, screen?, reach?, hand? ... }`);
      continue;
    }
    c.keys(g, lp, LIMB_POSE_KEYS);
    if (lp.upper !== undefined) angles(`${g}.upper`, lp.upper);
    if (lp.lower !== undefined) angles(`${g}.lower`, lp.lower);
    if (lp.aim !== undefined && typeof lp.aim !== 'boolean') c.add(`${g}.aim`, 'aim must be true or false');
    if (lp.screen !== undefined) pair(`${g}.screen`, lp.screen);
    if (lp.side !== undefined) {
      if (!isObj(lp.side)) c.add(`${g}.side`, 'side must be { near: { upper, lower }, far: { upper, lower } }');
      else {
        c.keys(`${g}.side`, lp.side, ['near', 'far', 'farHandFront']);
        pair(`${g}.side.near`, lp.side.near);
        pair(`${g}.side.far`, lp.side.far);
      }
    }
    if (lp.hand !== undefined && !HANDS.includes(lp.hand as string)) c.add(`${g}.hand`, `hand ${JSON.stringify(lp.hand)} must be fist, point or open`, dym(String(lp.hand), HANDS));
    if (lp.reach !== undefined) {
      const r = lp.reach;
      if (!isObj(r)) c.add(`${g}.reach`, `reach must be { at, pole: [x, y, z] }`);
      else {
        c.keys(`${g}.reach`, r, ['at', 'pole']);
        if (!REACH.includes(r.at as string)) c.add(`${g}.reach.at`, `reach target ${JSON.stringify(r.at)} is not a body point`, dym(String(r.at), REACH));
        if (!Array.isArray(r.pole) || r.pole.length !== 3 || !r.pole.every((x) => isNum(x) && Math.abs(x) <= 1.5))
          c.add(`${g}.reach.pole`, 'pole is the elbow direction [x, y, z], each -1.5..1.5', 'e.g. [0.4, 1, 0.2]');
      }
    }
    if (lp.alt !== undefined) {
      if (ch !== 'hindlimb' || !isObj(lp.alt)) c.add(`${g}.alt`, 'alt is the other leg ({ upper, lower }) and only applies to hindlimb');
      else {
        if (lp.alt.upper !== undefined) angles(`${g}.alt.upper`, lp.alt.upper);
        if (lp.alt.lower !== undefined) angles(`${g}.alt.lower`, lp.alt.lower);
      }
    }
    if (ch === 'hindlimb' && v.layer === 'gesture') c.add(g, 'a gesture moves arms; legs belong to a base pose', "make it 'layer: base', or drop the hindlimb");
  }
  for (const [k, x] of c.record(`${f}.add`, v.add)) {
    if (!(ADD_CHANNELS as readonly string[]).includes(k)) {
      c.add(`${f}.add.${k}`, `'${k}' is not an additive channel`, dym(k, ADD_CHANNELS));
      continue;
    }
    const [lo, hi] = ADD_RANGE[k]!;
    c.num(`${f}.add.${k}`, x, lo, hi);
  }
  if (v.layer === 'gesture' && !limbs.length) c.add(f, 'a gesture needs limbs', "e.g. limbs: { 'forelimb.primary': { screen: { upper: 100, lower: 150 }, hand: 'open' } }");
  if (v.layer === 'modifier' && limbs.length) c.add(`${f}.limbs`, 'a modifier only adds to channels (add: ...); it never sets limbs', "make it a gesture, or move the change to 'add'");
  if (v.layer === 'base' && !limbs.some(([k]) => k === 'hindlimb')) c.add(`${f}.limbs`, 'a base pose sets the legs (hindlimb)', "add limbs.hindlimb, or make it a gesture");
}

/** The engine overlay of one or more loaded packs (later packs win on clashes; the loader reports them). */
export function overlayOf(...packs: LoadedPack[]): Overlay {
  const o = { poses: {} as Record<string, PoseDef>, emotions: {} as Record<string, FaceParams>, coats: {} as Record<string, CatCoat>, settings: {} as Record<string, string> };
  for (const p of packs) {
    Object.assign(o.poses, p.poses);
    Object.assign(o.emotions, p.emotions);
    Object.assign(o.coats, p.coats);
    Object.assign(o.settings, p.settings);
  }
  return o;
}
