/**
 * Strip layout: a horizontal row of panels (wrapping after 4), widths weighted by shot size,
 * gutters from the strip style, and a title line.
 */
import type { ShotSize } from '../script/index.ts';

export const SHOT_WEIGHT: Record<ShotSize, number> = { wide: 1.45, medium: 1, 'close-up': 0.8, 'extreme close-up': 0.72 };
export const MAX_PER_ROW = 4;

export interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StripLayout {
  width: number;
  height: number;
  margin: number;
  title?: { x: number; y: number; size: number };
  panels: PanelRect[];
}

/** Panels with more people get a little more width (a two-shot needs room). */
const CROWD: Record<ShotSize, number> = { wide: 0.12, medium: 0.3, 'close-up': 0.35, 'extreme close-up': 0.35 };

export function panelWeight(shot: ShotSize, people: number): number {
  return SHOT_WEIGHT[shot] * (1 + CROWD[shot] * Math.max(0, Math.min(3, people - 1)));
}

export function layoutStrip(shots: readonly ShotSize[], opts: { width: number; gutter: number; title: boolean; people?: readonly number[] }): StripLayout {
  const width = Math.round(opts.width);
  const margin = Math.round(Math.max(12, Math.min(28, width * 0.018)));
  const gutter = opts.gutter;
  const titleSize = Math.round(Math.max(18, Math.min(30, width * 0.021)));
  let y = margin;
  const title = opts.title ? { x: margin, y: y + titleSize, size: titleSize } : undefined;
  if (title) y += Math.round(titleSize * 1.75);
  const panelH = Math.round(Math.max(220, Math.min(560, width * 0.34)));
  const panels: PanelRect[] = [];
  for (let i = 0; i < shots.length; i += MAX_PER_ROW) {
    const row = shots.slice(i, i + MAX_PER_ROW);
    const weights = row.map((k, j) => panelWeight(k, opts.people?.[i + j] ?? 1));
    const avail = width - 2 * margin - gutter * (row.length - 1);
    const total = weights.reduce((s, k) => s + k, 0);
    let x = margin;
    row.forEach((_k, j) => {
      const w = j === row.length - 1 ? width - margin - x : Math.round((avail * weights[j]!) / total);
      panels.push({ x, y, w, h: panelH });
      x += w + gutter;
    });
    y += panelH + gutter;
  }
  const height = (shots.length ? y - gutter : y) + margin;
  return { width, height, margin, title, panels };
}
