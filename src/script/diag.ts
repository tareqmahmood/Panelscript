import type { Diagnostic, Loc } from './ast.ts';

/** Collects diagnostics; one per (code, line, col) so recovery paths never duplicate a report. */
export class Diags {
  readonly list: Diagnostic[] = [];
  private seen = new Set<string>();

  add(severity: Diagnostic['severity'], code: string, loc: Loc, message: string, fix?: string): void {
    const key = `${code}@${loc.line}:${loc.col}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    const endCol = loc.endLine === loc.line ? Math.max(loc.endCol, loc.col + 1) : loc.col + 1;
    const d: Diagnostic = { severity, line: loc.line, col: loc.col, endCol, code, message };
    if (fix !== undefined) d.fix = fix;
    this.list.push(d);
  }
  error(code: string, loc: Loc, message: string, fix?: string): void {
    this.add('error', code, loc, message, fix);
  }
  warn(code: string, loc: Loc, message: string, fix?: string): void {
    this.add('warning', code, loc, message, fix);
  }
}

export function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let prev2 = prev;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      // a swapped pair of letters ("mai" -> "mia") counts as one edit
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur.push(v);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Nearest candidate within a typo-sized distance, or undefined. */
export function suggest(word: string, candidates: Iterable<string>): string | undefined {
  const q = word.toLowerCase();
  const limit = Math.max(1, Math.floor(q.length / 3));
  let best: string | undefined;
  let bd = Infinity;
  for (const c of candidates) {
    let d = distance(q, c);
    // "arms" -> "arms crossed": a whole-word prefix counts as close
    if (q.length >= 3 && c.startsWith(q + ' ')) d = Math.min(d, 1);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return bd <= limit ? best : undefined;
}

/** "did you mean 'x'?" or a short list of valid choices. */
export function didYouMean(word: string, candidates: readonly string[], max = 12): string {
  const s = suggest(word, candidates);
  if (s) return `did you mean '${s}'?`;
  const shown = candidates.slice(0, max).map((c) => `'${c}'`).join(', ');
  return `use one of: ${shown}${candidates.length > max ? ', ...' : ''}`;
}

export function locAt(line: number, col: number, endCol: number): Loc {
  return { line, col, endLine: line, endCol };
}
