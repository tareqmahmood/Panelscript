/**
 * Script AST -> what Pencils needs: the cast (shorthand mapped to specs), the order of first
 * mention, and one PanelPlan per panel (filtered poses, built-in emotions, look and view).
 * Everything the engine can't draw yet becomes a warning, never an exception.
 */
import { CAST, CAT_POSES, FACE_PARAM_NAMES, emotionVec, parseSetting, poseDef, specFromShorthand } from '../pencils/index.ts';
import type { PackSet } from '../packs/index.ts';
import { EMPTY_PACKS } from '../packs/index.ts';
import type { CastEntry, CharPlan, PropPlacement, Setting } from '../pencils/index.ts';
import type { CharacterBeat, EmotionBlock, Panel, Script, SizeWord } from '../script/index.ts';

const SIZE: Record<SizeWord, number> = { small: 0.7, large: 1.4 };
const sizeOf = (it: { sizeWord?: SizeWord; size?: number }): number => (it.sizeWord ? SIZE[it.sizeWord] : (it.size ?? 1));

export interface PlannedPanel {
  panel: Panel;
  setting: Setting;
  chars: CharPlan[];
  subjects?: string[];
  /** Props standing in the panel (placed here or earlier in the same place). */
  props: PropPlacement[];
}

export interface Plan {
  cast: Record<string, CastEntry>;
  order: string[];
  panels: PlannedPanel[];
  warnings: string[];
}

function beatsOf(p: Panel): CharacterBeat[] {
  const out: CharacterBeat[] = [];
  if (p.subject) out.push(p.subject);
  for (const b of p.beats) if (b.kind === 'character') out.push(b);
  return out;
}

const isFace = (k: string): boolean => (FACE_PARAM_NAMES as readonly string[]).includes(k);

interface Expanded {
  emotions: [string, number][];
  /** Face values set by emotion blocks (`blush: 0.8`), scaled by the emotion's weight. */
  face: Record<string, number>;
}

/** Expand script emotions (`emotion sheepish: mix embarrassed 0.6, amused 0.4`) into built-ins plus face values. */
function emotionExpander(blocks: readonly EmotionBlock[], warn: (m: string) => void) {
  const byId = new Map(blocks.map((b) => [b.id.value, b]));
  const warned = new Set<string>();
  const expand = (name: string, w: number, depth: number, out: Expanded): void => {
    // a script emotion with a built-in's name overrides the built-in
    if (emotionVec(name) && !byId.has(name)) {
      out.emotions.push([name, w]);
      return;
    }
    const b = byId.get(name);
    if (!b || depth > 4) return; // planned emotions: the parser already warned
    const mix = [...b.inline, ...b.fields.filter((f) => f.key === 'mix').flatMap((f) => f.items)];
    for (const it of mix) {
      const [n, v] = it.words;
      if (n) expand(n, w * (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : 1), depth + 1, out);
    }
    const skipped: string[] = [];
    for (const f of b.fields) {
      if (f.key === 'mix') continue;
      const v = Number(f.items[0]?.words[0]);
      if (isFace(f.key) && Number.isFinite(v)) out.face[f.key] = v * Math.min(1, w);
      else skipped.push(f.key);
    }
    if (skipped.length && !warned.has(name)) {
      warned.add(name);
      warn(`emotion '${name}': ${skipped.join(', ')} isn't drawn yet (emanata come later); skipped`);
    }
  };
  return (name: string, w: number): Expanded => {
    const out: Expanded = { emotions: [], face: {} };
    expand(name, w, 0, out);
    return out;
  };
}

export function planScript(ast: Script, packs: PackSet = EMPTY_PACKS): Plan {
  const warnings: string[] = [];
  const warnOnce = (() => {
    const seen = new Set<string>();
    return (m: string) => {
      if (!seen.has(m)) {
        seen.add(m);
        warnings.push(m);
      }
    };
  })();

  // ---- cast
  const cast: Record<string, CastEntry> = {};
  for (const c of ast.characters) {
    // a script character with a pack character's id starts from the pack's words, then refines them
    const base = packs.characters[c.id.value];
    const fields = [...(base?.fields ?? []), ...c.fields.map((f) => ({ key: f.key, name: f.name, items: f.items.map((w) => w.words) }))];
    const r = specFromShorthand(c.id.value, [...(base?.traits ?? []), ...c.traits.map((t) => t.words)], fields);
    for (const w of r.warnings) warnOnce(w);
    cast[c.id.value] = r;
  }
  const order: string[] = [];
  for (const p of ast.panels) for (const b of beatsOf(p)) if (!order.includes(b.who.value)) order.push(b.who.value);
  for (const id of order) {
    if (cast[id]) continue;
    const ref = CAST[id];
    const pc = packs.characters[id];
    if (ref) cast[id] = { kind: 'figure', spec: ref, warnings: [] };
    else if (pc) cast[id] = specFromShorthand(id, pc.traits, pc.fields);
  }

  const emotionsOf = emotionExpander(ast.emotions, warnOnce);
  const customPoses = new Set(ast.poses.map((p) => p.id.value));

  // ---- panels (a panel without a setting stays where the previous one was)
  let lastSetting: string | undefined;
  let prevSetting: Setting | undefined;
  const lastByStyle = new Map<string, string>();
  // a character with no pose keeps their base pose (sitting, standing) from their last panel in
  // the same place, so a reaction close-up doesn't stand them up
  const lastBase = new Map<string, string>();
  // placed props stay where they were put, per place, until taken away or picked up
  const placedBy = new Map<string, Map<string, PropPlacement>>();
  const panels = ast.panels.map((panel, pi): PlannedPanel => {
    // a panel without a setting stays where the last panel in the same style was (so a
    // flashback panel in another style doesn't drag the present-day scene along)
    const styleKey = panel.style?.value ?? '';
    const text = panel.setting?.value ?? lastByStyle.get(styleKey) ?? lastSetting;
    lastSetting = text;
    if (text !== undefined) lastByStyle.set(styleKey, text);
    let setting = parseSetting(text);
    // `kitchen` right after `kitchen, morning` is the same room at the same time
    if (!setting.timeGiven && prevSetting && prevSetting.room === setting.room && prevSetting.timeGiven)
      setting = parseSetting(`${text}, ${prevSetting.time}`);
    prevSetting = setting;
    for (const w of setting.warnings) warnOnce(`panel ${pi + 1}: ${w}`);
    const chars: CharPlan[] = [];
    let lineNo = 0;
    for (const b of beatsOf(panel)) {
      const id = b.who.value;
      const line = b.text ? lineNo++ : undefined;
      let c = chars.find((x) => x.id === id);
      if (c) {
        if (b.text) c.speaks = true;
        if (c.firstLine === undefined) c.firstLine = line;
        if (b.items.length) warnOnce(`panel ${pi + 1}: ${id} appears twice; the first line's poses are used`);
        continue;
      }
      c = { id, poses: [], emotions: [], speaks: !!b.text, firstLine: line };
      const entry = cast[id];
      const isCat = entry?.kind === 'figure' && entry.spec.rig === 'cat';
      for (const it of b.items) {
        if (it.kind === 'pose') {
          if (poseDef(it.name) || (isCat && CAT_POSES[it.name])) {
            c.poses.push(it.name);
            if (it.target) c.pointAt = it.target.value;
          } else if (CAT_POSES[it.name]) {
            warnOnce(`panel ${pi + 1}: '${it.name}' is a cat pose; ${id} isn't a cat, so it's skipped`);
          } else if (customPoses.has(it.name) && !poseDef(it.name)) {
            warnOnce(`pose '${it.name}' is defined in the script but custom poses aren't drawn yet; skipped`);
          } // planned poses: the parser already warned (they render as standing)
        } else if (it.kind === 'view') c.view = it.name;
        else if (it.kind === 'emotion') {
          const x = emotionsOf(it.name, it.weight ?? 1);
          c.emotions.push(...x.emotions);
          if (Object.keys(x.face).length) c.face = { ...c.face, ...x.face };
        }
        else if (it.kind === 'look') c.look = { toward: it.toward, target: it.target?.value };
        else if (it.kind === 'hold') (c.hold ??= []).push({ prop: it.prop.value, size: sizeOf(it) });
        else if (it.kind === 'raw') {
          if (it.channel === 'turn') c.yaw = it.value;
          else if (it.channel === 'head turn') c.headYaw = it.value;
          else if (isFace(it.channel)) c.face = { ...c.face, [it.channel]: it.value };
          else warnOnce(`panel ${pi + 1}: '${it.channel} ${it.value}' isn't drawn yet (emanata like steam and tears come later); skipped`);
        }
      }
      const key = `${setting.room}#${id}`;
      const base = c.poses.find((n) => (poseDef(n) ?? CAT_POSES[n])?.layer === 'base');
      if (base) lastBase.set(key, base);
      else if (!b.items.some((it) => it.kind === 'pose') && lastBase.has(key)) c.poses.unshift(lastBase.get(key)!);
      chars.push(c);
    }
    const placed = placedBy.get(setting.room) ?? new Map<string, PropPlacement>();
    placedBy.set(setting.room, placed);
    for (const p of placed.values()) p.explicit = false;
    for (const b of panel.beats) {
      if (b.kind !== 'prop') continue;
      const id = b.prop.value;
      placed.delete(id);
      if (b.off) continue;
      const pl: PropPlacement = { prop: id, size: sizeOf(b), explicit: true };
      if (b.on) pl.on = b.on.value;
      if (b.near) pl.near = b.near.value;
      if (b.facing) pl.facing = b.facing;
      placed.set(id, pl);
    }
    // a prop someone holds has been picked up
    for (const c of chars) for (const h of c.hold ?? []) placed.delete(h.prop);
    const props = [...placed.values()].map((p) => ({ ...p }));
    return { panel, setting, chars, subjects: panel.subject ? [panel.subject.who.value] : undefined, props };
  });
  return { cast, order, panels, warnings };
}
