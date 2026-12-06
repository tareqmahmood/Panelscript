// Sound effects: big hand-drawn lettering, set letter by letter. Each glyph gets its own size,
// tilt and baseline shift (a crescendo that grows towards the end, or a bounce that rocks from
// letter to letter), the letters overlap so their outlines fuse into one shape, and the look
// (fill, outline weight, extrusion or offset shadow) comes from the panel style.
import { mulberry32 } from '../core/prng.ts';
import type { ResolvedStyle } from '../inker/index.ts';
import { colorOf } from '../inker/index.ts';
import { fmt } from '../inker/stroke.ts';
import type { GlyphRef } from './font.ts';
import { face, glyphId, kernOf, UPM } from './font.ts';
import type { Word } from './text.ts';

export interface SfxGlyph {
  g: GlyphRef;
  /** Glyph centre relative to the block centre, px. */
  x: number;
  y: number;
  /** px per font unit for this glyph. */
  s: number;
  /** Tilt, degrees. */
  rot: number;
}

export interface SfxSet {
  glyphs: SfxGlyph[];
  /** Ink box of the letters (before outline and shadow), px, centred on 0,0. */
  w: number;
  h: number;
}

export interface SfxLook {
  /** Letter fill colour role. */
  fill: string;
  /** Outline stroke width as a fraction of the letter size. */
  outline: number;
  /** Extrusion or offset shadow, as a fraction of the letter size; null for none. */
  shadow: { role: string; dx: number; dy: number } | null;
}

/**
 * The SFX treatment for a style, read from its data: brush styles without shading letter hollow
 * (paper fill), heavy pens fill red, print misregistration gets a red offset shadow, brush and
 * heavy-pen styles get an ink extrusion, light pens stay flat. Heavier lines, heavier outline.
 */
export function sfxLook(style: ResolvedStyle): SfxLook {
  const heavy = style.line.tool === 'pen' && style.line.weight >= 3;
  const brush = style.line.tool === 'brush';
  const hollow = brush && style.shading.method === 'none';
  const [mx, my] = style.print.misregistration;
  const outline = 0.12 + 0.025 * Math.min(4, style.line.weight);
  let shadow: SfxLook['shadow'] = null;
  if (mx || my) shadow = { role: 'red', dx: 0.07, dy: 0.06 };
  else if (brush || heavy) shadow = { role: 'ink', dx: 0.06, dy: 0.1 };
  return { fill: hollow ? 'paper' : heavy ? 'red' : 'mustard', outline, shadow };
}

/** Extra room around the letters for the outline and shadow, px. */
export const sfxPad = (look: SfxLook, size: number): number =>
  size * (look.outline / 2 + (look.shadow ? Math.max(look.shadow.dx, look.shadow.dy) : 0) + 0.04);

/** Set the lines of an SFX letter by letter. Deterministic for a seed. */
export function setSfx(lines: readonly (readonly Word[])[], size: number, seed: number): SfxSet {
  const rnd = mulberry32(seed);
  const k = size / UPM;
  const capH = face('bold').data.capHeight;
  const crescendo = rnd() < 0.6;
  const arc = (rnd() < 0.5 ? -1 : 1) * (0.05 + 0.07 * rnd());
  const total = lines.reduce((a, l) => a + l.reduce((b, w) => b + w.glyphs.length, 0), 0);
  const glyphs: SfxGlyph[] = [];
  let gi = 0;
  let baseY = 0;
  for (const line of lines) {
    const row: SfxGlyph[] = [];
    let x = 0;
    let prev: GlyphRef | null = null;
    for (const [wi, w] of line.entries()) {
      if (wi) x += size * 0.32;
      for (const { g } of w.glyphs) {
        const t = total > 1 ? gi / (total - 1) : 0.5;
        const s = k * (crescendo ? 0.8 + 0.4 * t : gi % 2 ? 1.07 : 0.95);
        if (prev) x += kernOf(prev, g) * s;
        const adv = g.adv * s;
        const h = capH * s;
        // Letters share a baseline (so a crescendo grows upwards); a bounce rocks them up and down.
        const lift = crescendo ? 0 : (gi % 2 ? -1 : 1) * size * 0.05;
        const rot = crescendo ? (rnd() - 0.5) * 9 : (gi % 2 ? 1 : -1) * (5 + 4 * rnd());
        row.push({ g, x: x + adv / 2, y: baseY - h / 2 + lift, s, rot });
        // Overlap a little, so the outlines fuse into one shape.
        x += adv - size * 0.05;
        prev = g;
        gi++;
      }
    }
    const lw = x + size * 0.05;
    for (const q of row) {
      q.x -= lw / 2;
      const u = lw > 0 ? (2 * q.x) / lw : 0;
      q.y += arc * size * (u * u - 0.5);
    }
    glyphs.push(...row);
    baseY += size * 1.02;
  }
  // Ink box of the rotated glyph boxes, then recentre on it.
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of glyphs) {
    const a = (q.rot * Math.PI) / 180;
    const hw = (q.g.adv * q.s) / 2, hh = (capH * q.s) / 2;
    const ex = hw * Math.abs(Math.cos(a)) + hh * Math.abs(Math.sin(a));
    const ey = hw * Math.abs(Math.sin(a)) + hh * Math.abs(Math.cos(a));
    x0 = Math.min(x0, q.x - ex); x1 = Math.max(x1, q.x + ex);
    y0 = Math.min(y0, q.y - ey); y1 = Math.max(y1, q.y + ey);
  }
  if (!glyphs.length) return { glyphs, w: 0, h: 0 };
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  for (const q of glyphs) {
    q.x -= mx;
    q.y -= my;
  }
  return { glyphs, w: x1 - x0, h: y1 - y0 };
}

/** SVG for a set SFX centred at (cx, cy), rotated by angle: shadow, then outline, then fill. */
export function drawSfx(set: SfxSet, cx: number, cy: number, angle: number, size: number, look: SfxLook, style: ResolvedStyle, used: Map<string, GlyphRef>): string {
  const capH = face('bold').data.capHeight;
  let uses = '';
  for (const q of set.glyphs) {
    if (!q.g.d) continue;
    const id = glyphId(q.g);
    used.set(id, q.g);
    uses += `<use href="#${id}" x="${Math.round(-q.g.adv / 2)}" y="${Math.round(capH / 2)}" transform="translate(${fmt(q.x)} ${fmt(q.y)}) rotate(${fmt(q.rot)}) scale(${+q.s.toFixed(5)})"/>`;
  }
  const k = size / UPM;
  const sw = Math.round((look.outline * size) / k);
  const ink = colorOf('ink', style);
  const stroke = (c: string): string => `fill="${c}" stroke="${c}" stroke-width="${sw}" stroke-linejoin="round"`;
  let s = `<g transform="translate(${fmt(cx)} ${fmt(cy)}) rotate(${fmt(angle)})">`;
  if (look.shadow) {
    const c = colorOf(look.shadow.role, style);
    s += `<g transform="translate(${fmt(look.shadow.dx * size)} ${fmt(look.shadow.dy * size)})" ${stroke(c)}>${uses}</g>`;
  }
  s += `<g ${stroke(ink)}>${uses}</g><g fill="${colorOf(look.fill, style)}">${uses}</g></g>`;
  return s;
}
