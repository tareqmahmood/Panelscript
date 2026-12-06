/** A deep copy of an AST without `loc` fields, for comparing parses of differently laid-out text. */
export function stripLocations<T>(node: T): T {
  if (Array.isArray(node)) return node.map(stripLocations) as T;
  if (node === null || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) if (k !== 'loc') out[k] = stripLocations(v);
  return out as T;
}
