/**
 * The pack registry: built-in packs (bundled data, so they work in the browser with no file
 * reads) plus any packs the caller passes in. `loadPacks` validates the packs a script `use:`s
 * (cached per pack object) and merges them into one PackSet for the parser and the renderer.
 */
import type { StyleDef } from '../inker/index.ts';
import type { CatCoat, FaceParams, Overlay, PoseDef } from '../pencils/index.ts';
import { BUILTIN_PACKS } from './builtin/index.ts';
import type { Pack, PackIssue, PackKind, PackProp } from './types.ts';
import { nearest, overlayOf, validatePack } from './validate.ts';
import type { LoadedPack } from './validate.ts';

export interface PackSet {
  /** Packs in `use:` order (valid entries only). */
  packs: LoadedPack[];
  styles: Record<string, StyleDef>;
  characters: LoadedPack['characters'];
  poses: Record<string, PoseDef>;
  emotions: Record<string, FaceParams>;
  props: Record<string, PackProp>;
  settings: Record<string, string>;
  coats: Record<string, CatCoat>;
  /** `pose:presenting` -> 'office': which pack each name came from. */
  owner: Map<string, string>;
  overlay: Overlay;
}

export interface PackProblem {
  /** Index into the names passed to loadPacks (the `use:` item it belongs to). */
  index: number;
  code: 'E-UNKNOWN-PACK' | 'E-PACK-INVALID' | 'W-PACK-CONFLICT' | 'W-DUPLICATE-PACK';
  message: string;
  fix?: string;
}

export const EMPTY_PACKS: PackSet = {
  packs: [], styles: {}, characters: {}, poses: {}, emotions: {}, props: {}, settings: {}, coats: {}, owner: new Map(),
  overlay: { poses: {}, emotions: {}, coats: {}, settings: {} },
};

const cache = new WeakMap<object, { pack: LoadedPack; issues: PackIssue[] }>();

/** Validate one pack (cached by object identity, so built-ins are checked once per process). */
export function checkPack(p: Pack): { pack: LoadedPack; issues: PackIssue[] } {
  let hit = cache.get(p);
  if (!hit) cache.set(p, (hit = validatePack(p)));
  return hit;
}

/** Every pack a script can `use:`: the built-ins, then the caller's (a caller's pack can't reuse a built-in id). */
export function availablePacks(extra: readonly Pack[] = []): { byId: Map<string, Pack>; clashes: string[] } {
  const byId = new Map<string, Pack>(Object.entries(BUILTIN_PACKS));
  const clashes: string[] = [];
  for (const p of extra) {
    const id = typeof p?.id === 'string' ? p.id : '';
    if (byId.has(id)) clashes.push(id);
    else byId.set(id, p);
  }
  return { byId, clashes };
}

const KINDS: [PackKind, keyof LoadedPack][] = [
  ['style', 'styles'], ['character', 'characters'], ['pose', 'poses'], ['emotion', 'emotions'], ['prop', 'props'], ['setting', 'settings'], ['coat', 'coats'],
];

/** Load the packs named by a script's `use:` line. Problems name the `use:` item they belong to. */
export function loadPacks(names: readonly string[], extra: readonly Pack[] = []): { set: PackSet; problems: PackProblem[] } {
  const problems: PackProblem[] = [];
  if (!names.length && !extra.length) return { set: EMPTY_PACKS, problems };
  const { byId, clashes } = availablePacks(extra);
  const set: PackSet = { packs: [], styles: {}, characters: {}, poses: {}, emotions: {}, props: {}, settings: {}, coats: {}, owner: new Map(), overlay: EMPTY_PACKS.overlay };
  const seen = new Set<string>();
  names.forEach((name, index) => {
    if (seen.has(name)) {
      problems.push({ index, code: 'W-DUPLICATE-PACK', message: `pack '${name}' is already in use`, fix: 'remove the repeat' });
      return;
    }
    seen.add(name);
    if (clashes.includes(name))
      problems.push({ index, code: 'E-PACK-INVALID', message: `a pack passed in options is also called '${name}', the built-in pack; the built-in is used`, fix: `rename your pack, e.g. '${name}-2'` });
    const raw = byId.get(name);
    if (!raw) {
      const ids = [...byId.keys()];
      const g = nearest(name, ids);
      problems.push({
        index, code: 'E-UNKNOWN-PACK', message: `unknown pack '${name}'`,
        fix: g ? `did you mean '${g}'?` : `built-in packs: ${Object.keys(BUILTIN_PACKS).join(', ')}${extra.length ? `; passed in: ${extra.map((p) => p.id).join(', ')}` : ''}. Your own packs go in renderScript(text, { packs: [myPack] })`,
      });
      return;
    }
    const { pack, issues } = checkPack(raw);
    if (issues.length) {
      const first = issues[0]!;
      const more = issues.length > 1 ? ` (and ${issues.length - 1} more: ${issues.slice(1, 4).map((i) => i.field).join(', ')}${issues.length > 4 ? ', ...' : ''})` : '';
      problems.push({ index, code: 'E-PACK-INVALID', message: `pack '${name}' is invalid: ${first.field}: ${first.message}${more}`, ...(first.fix ? { fix: first.fix } : {}) });
    }
    for (const [kind, key] of KINDS) {
      for (const [n, v] of Object.entries(pack[key] as Record<string, unknown>)) {
        const prev = set.owner.get(`${kind}:${n}`);
        if (prev) problems.push({ index, code: 'W-PACK-CONFLICT', message: `packs '${prev}' and '${name}' both define ${kind} '${n}'; the later one ('${name}') is used`, fix: `use one of the two packs` });
        set.owner.set(`${kind}:${n}`, name);
        (set[key as keyof PackSet] as Record<string, unknown>)[n] = v;
      }
    }
    set.packs.push(pack);
  });
  set.overlay = overlayOf(...set.packs);
  return { set, problems };
}

/** Which available-but-unused pack provides a name (for "add 'use: office'" hints). */
export function providerOf(kind: PackKind, name: string, using: readonly string[], extra: readonly Pack[] = []): string | undefined {
  const key = KINDS.find(([k]) => k === kind)![1] as keyof Pack;
  for (const [id, p] of availablePacks(extra).byId) {
    if (using.includes(id)) continue;
    const rec = p[key];
    if (rec && typeof rec === 'object' && Object.prototype.hasOwnProperty.call(rec, name)) return id;
  }
  return undefined;
}
