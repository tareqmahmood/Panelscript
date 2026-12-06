/**
 * Script AST -> what Pencils needs: the cast (shorthand mapped to specs), the order of first
 * mention, and one PanelPlan per panel (filtered poses, built-in emotions, look and view).
 * Everything the engine can't draw yet becomes a warning, never an exception.
 */
import { CAST, EMOTIONS, POSES, parseSetting, specFromShorthand } from '../pencils/index.ts';
import type { CastEntry, CharPlan, Setting } from '../pencils/index.ts';
import type { CharacterBeat, EmotionBlock, Panel, Script } from '../script/index.ts';

export interface PlannedPanel {
  panel: Panel;
  setting: Setting;
  chars: CharPlan[];
  subjects?: string[];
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

/** Expand script emotions (`emotion sheepish: mix embarrassed 0.6, amused 0.4`) into built-ins. */
function emotionExpander(blocks: readonly EmotionBlock[], warn: (m: string) => void) {
  const byId = new Map(blocks.map((b) => [b.id.value, b]));
  const warned = new Set<string>();
  const expand = (name: string, w: number, depth: number, out: [string, number][]): void => {
    if (EMOTIONS[name]) {
      out.push([name, w]);
      return;
    }
    const b = byId.get(name);
    if (!b || depth > 4) return; // planned emotions: the parser already warned
    const mix = [...b.inline, ...b.fields.filter((f) => f.key === 'mix').flatMap((f) => f.items)];
    for (const it of mix) {
      const [n, v] = it.words;
      if (n) expand(n, w * (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : 1), depth + 1, out);
    }
    const extra = b.fields.filter((f) => f.key !== 'mix').map((f) => f.key);
    if (extra.length && !warned.has(name)) {
      warned.add(name);
      warn(`emotion '${name}': ${extra.join(', ')} isn't applied yet (only 'mix' is); the mix is used`);
    }
  };
  return (name: string, w: number): [string, number][] => {
    const out: [string, number][] = [];
    expand(name, w, 0, out);
    return out;
  };
}

export function planScript(ast: Script): Plan {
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
    const r = specFromShorthand(c.id.value, c.traits.map((t) => t.words));
    for (const w of r.warnings) warnOnce(w);
    if (r.kind === 'human' && c.fields.length)
      warnOnce(`character '${c.id.value}': detail lines (${c.fields.map((f) => f.key).join(', ')}) aren't applied yet`);
    cast[c.id.value] = r;
  }
  const order: string[] = [];
  for (const p of ast.panels) for (const b of beatsOf(p)) if (!order.includes(b.who.value)) order.push(b.who.value);
  for (const id of order) {
    if (cast[id]) continue;
    const ref = CAST[id];
    if (ref) cast[id] = { kind: 'human', spec: ref, warnings: [] };
  }

  const emotionsOf = emotionExpander(ast.emotions, warnOnce);
  const customPoses = new Set(ast.poses.map((p) => p.id.value));

  // ---- panels (a panel without a setting stays where the previous one was)
  let lastSetting: string | undefined;
  const lastByStyle = new Map<string, string>();
  // a character with no pose keeps their base pose (sitting, standing) from their last panel in
  // the same place, so a reaction close-up doesn't stand them up
  const lastBase = new Map<string, string>();
  const panels = ast.panels.map((panel, pi): PlannedPanel => {
    // a panel without a setting stays where the last panel in the same style was (so a
    // flashback panel in another style doesn't drag the present-day scene along)
    const styleKey = panel.style?.value ?? '';
    const text = panel.setting?.value ?? lastByStyle.get(styleKey) ?? lastSetting;
    lastSetting = text;
    if (text !== undefined) lastByStyle.set(styleKey, text);
    const setting = parseSetting(text);
    for (const w of setting.warnings) warnOnce(`panel ${pi + 1}: ${w}`);
    const chars: CharPlan[] = [];
    for (const b of beatsOf(panel)) {
      const id = b.who.value;
      let c = chars.find((x) => x.id === id);
      if (c) {
        if (b.text) c.speaks = true;
        if (b.items.length) warnOnce(`panel ${pi + 1}: ${id} appears twice; the first line's poses are used`);
        continue;
      }
      c = { id, poses: [], emotions: [], speaks: !!b.text };
      for (const it of b.items) {
        if (it.kind === 'pose') {
          if (POSES[it.name]) {
            c.poses.push(it.name);
            if (it.target) c.pointAt = it.target.value;
          } else if (customPoses.has(it.name)) {
            warnOnce(`pose '${it.name}' is defined in the script but custom poses aren't drawn yet; skipped`);
          } // planned poses: the parser already warned (they render as standing)
        } else if (it.kind === 'view') c.view = it.name;
        else if (it.kind === 'emotion') c.emotions.push(...emotionsOf(it.name, it.weight ?? 1));
        else if (it.kind === 'look') c.look = { toward: it.toward, target: it.target?.value };
        else if (it.kind === 'raw') {
          if (it.channel === 'turn') c.yaw = it.value;
          else if (it.channel === 'head turn') c.headYaw = it.value;
          else warnOnce(`panel ${pi + 1}: '${it.channel} ${it.value}' isn't applied yet (raw face and emanata channels come later); skipped`);
        }
      }
      const key = `${setting.key}#${id}`;
      const base = c.poses.find((n) => POSES[n]?.layer === 'base');
      if (base) lastBase.set(key, base);
      else if (!b.items.some((it) => it.kind === 'pose') && lastBase.has(key)) c.poses.unshift(lastBase.get(key)!);
      chars.push(c);
    }
    return { panel, setting, chars, subjects: panel.subject ? [panel.subject.who.value] : undefined };
  });
  return { cast, order, panels, warnings };
}
