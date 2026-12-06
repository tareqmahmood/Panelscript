/** Collects <defs> (clip paths, halftone patterns) and hands out ids unique within one document. */
export interface InkContext {
  idPrefix: string;
  defs: string[];
  nextId(): string;
}

export function createInkContext(idPrefix: string): InkContext {
  if (!/^[A-Za-z_][\w-]{0,40}$/.test(idPrefix)) {
    throw new Error(`createInkContext: idPrefix '${idPrefix}' must be a letter or _ followed by letters, digits, _ or - (max 41 chars).`);
  }
  let n = 0;
  return {
    idPrefix,
    defs: [],
    nextId() {
      n += 1;
      return `${idPrefix}${n}`;
    },
  };
}
