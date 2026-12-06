/** Nearest-name suggestions for vocabulary errors. */
function distance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur.push(Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost));
    }
    prev = cur;
  }
  return prev[n]!;
}

export function closest(name: string, valid: readonly string[]): string {
  const q = name.toLowerCase().trim();
  let best = valid[0] ?? '';
  let bd = Infinity;
  for (const v of valid) {
    // prefix matches ("arms" -> "arms raised") count as close
    const d = v.startsWith(q) || q.startsWith(v) ? Math.abs(v.length - q.length) * 0.3 : distance(q, v);
    if (d < bd) {
      bd = d;
      best = v;
    }
  }
  return best;
}

/** Throws an Error naming the valid choices and the closest one. */
export function unknown(kind: string, name: string, valid: readonly string[]): never {
  throw new Error(
    `Unknown ${kind} "${name}". Did you mean "${closest(name, valid)}"? Valid ${kind}s: ${valid.join(', ')}.`,
  );
}
