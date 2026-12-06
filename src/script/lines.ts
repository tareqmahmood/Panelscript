/** Source lines: EOL-normalised, indentation measured, comments and trailing whitespace removed. */
export interface SrcLine {
  /** 1-based line number. */
  line: number;
  /** The line as written, without its line ending. */
  raw: string;
  /** Indentation width; a tab counts as two spaces. */
  indent: number;
  /** 0-based index in `raw` of the leading tab, or -1. */
  tabAt: number;
  /** 0-based index in `raw` where `text` starts. */
  start: number;
  /** Content without indentation, `#` comment or trailing whitespace. Empty for blank lines. */
  text: string;
}

export function splitLines(src: string): SrcLine[] {
  const body = src.charCodeAt(0) === 0xfeff ? src.slice(1) : src;
  return body.split(/\r\n|\r|\n/).map((raw, i) => {
    let indent = 0;
    let start = 0;
    let tabAt = -1;
    for (; start < raw.length; start++) {
      const ch = raw[start];
      if (ch === ' ') indent += 1;
      else if (ch === '\t') {
        indent += 2;
        if (tabAt < 0) tabAt = start;
      } else break;
    }
    const text = stripComment(raw.slice(start)).trimEnd();
    return { line: i + 1, raw, indent, tabAt, start, text };
  });
}

/**
 * `# note` comments: a `#` at the start of the content, or after whitespace and followed by
 * whitespace or end of line, outside quotes. `paper #f3ead8` keeps its hex colour.
 */
function stripComment(s: string): string {
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === '“') quoted = true;
    else if (ch === '”') quoted = false;
    else if (ch === '#' && !quoted) {
      if (i === 0) return '';
      const prev = s[i - 1]!;
      const next = s[i + 1];
      if (/\s/.test(prev) && (next === undefined || /\s/.test(next))) return s.slice(0, i);
    }
  }
  return s;
}

/** Index of the first `ch` outside parentheses and quotes, or -1. */
export function findTop(s: string, ch: string, from = 0): number {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (c === '"') quoted = !quoted;
    else if (c === '“') quoted = true;
    else if (c === '”') quoted = false;
    else if (quoted) continue;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ch && depth === 0) return i;
  }
  return -1;
}

export interface Piece {
  text: string;
  /** 0-based start/end (exclusive) of the trimmed text within the string that was split. */
  start: number;
  end: number;
}

/** Split on top-level commas; each piece is trimmed with whitespace runs collapsed to one space. */
export function splitItems(s: string, offset = 0): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (;;) {
    const at = findTop(s, ',', from);
    const end = at < 0 ? s.length : at;
    const seg = s.slice(from, end);
    const lead = seg.length - seg.trimStart().length;
    const trimmed = seg.trim();
    const start = offset + from + lead;
    out.push({ text: trimmed.replace(/\s+/g, ' '), start, end: start + trimmed.length });
    if (at < 0) return out;
    from = at + 1;
  }
}

export interface Tok {
  value: string;
  start: number;
  end: number;
}

/** Whitespace-separated words with 0-based positions (offset added). */
export function words(s: string, offset = 0): Tok[] {
  const out: Tok[] = [];
  const re = /\S+/g;
  for (let m = re.exec(s); m; m = re.exec(s)) out.push({ value: m[0], start: offset + m.index, end: offset + m.index + m[0].length });
  return out;
}

export const IDENT = /^[A-Za-z_][A-Za-z0-9_-]*/;
export const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;
