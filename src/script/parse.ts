/**
 * Line-structured parser. Pass 1 (here) builds the AST shape and reports syntax problems;
 * pass 2 (resolve.ts) classifies parenthetical items and checks names, once every definition
 * in the script is known. Never throws on bad input.
 */
import type {
  BalloonKind, Beat, CharacterBeat, CharacterDef, Diagnostic, EmotionBlock, Field, Loc, PageBreak, Panel, PoseBlock,
  PropBeat, PropDef, Script, ShotAngle, ShotSize, StyleBlock, Token, Words,
} from './ast.ts';
import { Diags, didYouMean, locAt, suggest } from './diag.ts';
import { findTop, IDENT, NUMBER, splitItems, splitLines, words } from './lines.ts';
import type { SrcLine, Tok } from './lines.ts';
import { resolve } from './resolve.ts';
import type { Pack } from '../packs/index.ts';
import { BALLOON_VERBS, FORMATS, formatName, KEYWORDS, SHOT_ANGLES, SHOT_SIZES } from './vocab.ts';

export interface ParseResult {
  ast: Script;
  diagnostics: Diagnostic[];
}

export function emptyScript(): Script {
  return { use: [], styles: [], poses: [], emotions: [], characters: [], props: [], panels: [] };
}

export interface ParseOptions {
  /** Your own packs, available to the script's `use:` line alongside the built-in packs. */
  packs?: readonly Pack[];
}

export function parse(text: string, opts: ParseOptions = {}): ParseResult {
  const d = new Diags();
  let ast = emptyScript();
  try {
    const src = typeof text === 'string' ? text : String(text);
    new Pass1(splitLines(src), d, ast).run();
    resolve(ast, d, opts);
  } catch (e) {
    ast = ast ?? emptyScript();
    d.error('E-INTERNAL', locAt(1, 1, 2), `internal parser error: ${e instanceof Error ? e.message : String(e)}`,
      'this is a Panelscript bug; simplify the script around the last edit and report it');
  }
  const diagnostics = d.list.sort((a, b) => a.line - b.line || a.col - b.col);
  return { ast, diagnostics };
}

const KEYWORD_SET = new Set<string>(KEYWORDS);
const TOP_LINE = /^(title|style|format|use|character|pose|emotion|prop|panel|page)\b/i;

class Pass1 {
  lines: SrcLine[];
  d: Diags;
  ast: Script;
  knownChars = new Set<string>();
  lastPanel: Panel | undefined;
  /** A `page` line waiting for the panel it comes before. */
  pendingPage: PageBreak | undefined;

  constructor(lines: SrcLine[], d: Diags, ast: Script) {
    this.lines = lines;
    this.d = d;
    this.ast = ast;
    for (const L of lines) {
      const m = /^character\s+([A-Za-z_][\w-]*)/.exec(L.text);
      if (L.indent === 0 && m) this.knownChars.add(m[1]!);
    }
  }

  /** Loc of text[s..e) on line L (0-based indices into L.text). */
  at(L: SrcLine, s: number, e: number): Loc {
    return locAt(L.line, L.start + s + 1, L.start + Math.max(e, s + 1) + 1);
  }
  whole(L: SrcLine): Loc {
    return this.at(L, 0, L.text.length);
  }
  tok(L: SrcLine, value: string, s: number, e = s + value.length): Token {
    return { value, loc: this.at(L, s, e) };
  }

  checkTab(L: SrcLine): void {
    if (L.tabAt >= 0 && L.text)
      this.d.warn('W-TAB', locAt(L.line, L.tabAt + 1, L.tabAt + 2), 'tab in indentation; it counts as 2 spaces',
        'indent with spaces, two per level');
  }

  run(): void {
    const { lines } = this;
    let i = 0;
    while (i < lines.length) {
      const L = lines[i]!;
      if (!L.text) {
        i++;
        continue;
      }
      this.checkTab(L);
      if (L.indent > 0) {
        this.d.error('E-UNEXPECTED-INDENT', this.whole(L), "this line is indented, but it isn't under a panel or a definition block",
          "remove the indentation, or move the line under a 'panel <shot>: <setting>' line");
        i++;
        continue;
      }
      const kw = IDENT.exec(L.text)?.[0].toLowerCase() ?? '';
      if (kw === 'prop') {
        i = this.prop(i);
        continue;
      }
      const kids: SrcLine[] = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const K = lines[j]!;
        if (K.text && K.indent === 0) break;
        if (K.text) kids.push(K);
      }
      // trailing blank lines are not part of the block; harmless either way
      i = j;
      this.top(L, kw, kids);
    }
    if (this.pendingPage)
      this.d.warn('W-EMPTY-PAGE', this.pendingPage.loc, 'this page line has no panels after it; it is ignored',
        "remove it, or add 'panel <shot>:' lines after it");
    const f = this.ast.format;
    const paged = this.ast.panels.find((p) => p.page);
    if (f && paged && f.value !== 'book')
      this.d.error('E-PAGE-FORMAT', f.loc, `this script has page lines (line ${paged.page!.loc.line}), so it is a book; it can't be rendered as ${f.value}`,
        "write 'format: book' (or leave format: out), or remove the page lines");
  }

  top(L: SrcLine, kw: string, kids: SrcLine[]): void {
    const text = L.text;
    const colonForm = /^[A-Za-z_][\w-]*\s*:/.test(text);
    let block: { fields: Field[] } | undefined;
    if (kw === 'title' && colonForm) this.title(L);
    else if (kw === 'use' && colonForm) this.use(L);
    else if (kw === 'style' && colonForm) this.globalStyle(L);
    else if (kw === 'format' && colonForm) this.format(L);
    else if (kw === 'style') block = this.styleBlock(L);
    else if (kw === 'character') block = this.character(L);
    else if (kw === 'pose') block = this.pose(L);
    else if (kw === 'emotion') block = this.emotion(L);
    else if (kw === 'page') this.page(L);
    else if (kw === 'panel') {
      const p = this.panel(L);
      for (const K of kids) {
        this.checkTab(K);
        if (/^page\s*(:|$)/i.test(K.text)) {
          this.d.error('E-UNEXPECTED-INDENT', this.whole(K), 'a page line starts a new page, so it is not part of a panel',
            `remove the indentation: '${K.text}' at the start of the line, before the next panel`);
          continue;
        }
        const b = this.beat(K, K.text, 0);
        if (b) p.beats.push(b);
      }
      return;
    } else this.stray(L, kw);

    for (const K of kids) {
      this.checkTab(K);
      if (block) {
        const f = this.field(K);
        if (f) block.fields.push(f);
      } else
        this.d.error('E-UNEXPECTED-INDENT', this.whole(K), `a '${kw || 'line'}:' line can't have indented lines under it`,
          'remove the indentation, or move the line under a panel or definition block');
    }
  }

  // ---- header lines -------------------------------------------------------------------------

  /** Colon index of a header line; reports and assumes end of line when missing. */
  colon(L: SrcLine, example: string): number {
    const c = findTop(L.text, ':');
    if (c >= 0) return c;
    this.d.error('E-MISSING-COLON', this.at(L, L.text.length - 1, L.text.length), 'this line needs a colon after its header',
      `add ':' like this: '${example}'`);
    return L.text.length;
  }

  title(L: SrcLine): void {
    const c = L.text.indexOf(':');
    const rest = L.text.slice(c + 1);
    const value = rest.trim();
    const s = c + 1 + (rest.length - rest.trimStart().length);
    if (this.ast.title) {
      this.d.error('E-DUPLICATE-TITLE', this.whole(L), 'the script already has a title', 'keep one title: line');
      return;
    }
    if (!value) this.d.warn('W-EMPTY-TITLE', this.whole(L), 'the title is empty', "write 'title: Sunday Scaries'");
    this.ast.title = this.tok(L, value, s);
  }

  use(L: SrcLine): void {
    const c = L.text.indexOf(':');
    for (const p of splitItems(L.text.slice(c + 1), c + 1)) {
      if (!this.isIdent(L, p.text, p.start, 'pack name', 'use: pets')) continue;
      this.ast.use.push(this.tok(L, p.text, p.start, p.end));
    }
  }

  globalStyle(L: SrcLine): void {
    const c = L.text.indexOf(':');
    const rest = L.text.slice(c + 1);
    const s = c + 1 + (rest.length - rest.trimStart().length);
    const id = rest.trim();
    if (this.ast.style) {
      this.d.error('E-DUPLICATE-STYLE', this.whole(L), "the script already sets 'style:'", 'keep one style: line; switch style per panel with (style <id>)');
      return;
    }
    if (!this.isIdent(L, id, s, 'style id', 'style: hybrid')) return;
    this.ast.style = this.tok(L, id, s);
  }

  format(L: SrcLine): void {
    const c = L.text.indexOf(':');
    const rest = L.text.slice(c + 1);
    const s = c + 1 + (rest.length - rest.trimStart().length);
    const v = rest.trim();
    if (this.ast.format) {
      this.d.error('E-DUPLICATE-FORMAT', this.whole(L), "the script already sets 'format:'", 'keep one format: line');
      return;
    }
    if (!v) {
      this.d.error('E-MISSING-FORMAT', this.at(L, c, c + 1), 'missing format name', `write one of: ${FORMATS.map((f) => `'format: ${f}'`).join(', ')}`);
      return;
    }
    const id = formatName(v);
    if (!id) {
      this.d.error('E-UNKNOWN-FORMAT', this.at(L, s, s + v.length), `'${v}' is not a format`, didYouMean(v.toLowerCase(), FORMATS));
      return;
    }
    this.ast.format = this.tok(L, id, s, s + v.length);
  }

  /** `page` or `page: <heading>`: the next panel starts a new page (format book). */
  page(L: SrcLine): void {
    const text = L.text;
    const after = text.slice(4);
    const lead = after.length - after.trimStart().length;
    let title: Token | undefined;
    if (after.trim()) {
      let rest: string;
      let s: number;
      if (after.trimStart().startsWith(':')) {
        const c = text.indexOf(':');
        rest = text.slice(c + 1);
        s = c + 1;
      } else {
        // `page Chapter II` without the colon: report it, then read it as the heading
        rest = after;
        s = 4;
        this.d.error('E-MISSING-COLON', this.at(L, 4 + lead, text.length), "a page heading goes after a colon",
          `write 'page: ${after.trim()}', or just 'page' for a page without a heading`);
      }
      const v = rest.trim();
      const vs = s + (rest.length - rest.trimStart().length);
      if (/^["“].*["”]$/.test(v) && v.length >= 2)
        title = this.tok(L, v.slice(1, -1).trim(), vs + 1, vs + v.length - 1);
      else if (v) title = this.tok(L, v, vs, vs + v.length);
    }
    if (this.pendingPage)
      this.d.warn('W-EMPTY-PAGE', this.pendingPage.loc, 'this page has no panels: another page line follows it',
        'remove one of the page lines, or put panels between them');
    this.pendingPage = { ...(title && title.value ? { title } : {}), loc: this.whole(L) };
  }

  isIdent(L: SrcLine, v: string, s: number, what: string, example: string): boolean {
    if (v && IDENT.exec(v)?.[0] === v) return true;
    const loc = v ? this.at(L, s, s + v.length) : this.at(L, s - 1, s);
    this.d.error(v ? 'E-BAD-ID' : 'E-MISSING-ID', loc,
      v ? `'${v}' is not a valid ${what}: use letters, digits, '-' or '_', starting with a letter` : `missing ${what}`,
      v ? `write it as '${v.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[^A-Za-z_]+/, '') || 'name'}'` : `e.g. '${example}'`);
    return false;
  }

  /** Header words before the colon, after the keyword. */
  head(L: SrcLine, c: number) {
    return words(L.text.slice(0, c)).slice(1);
  }

  styleBlock(L: SrcLine): StyleBlock | undefined {
    const c = this.colon(L, 'style night extends hybrid:');
    const hw = this.head(L, c);
    const id = hw[0];
    if (!id || !this.isIdent(L, id.value, id.start, 'style id', 'style night extends hybrid:')) return undefined;
    const b: StyleBlock = { id: this.tok(L, id.value, id.start), fields: [], loc: this.whole(L) };
    const ext = hw[1];
    if (ext) {
      const parent = hw[2];
      if (ext.value !== 'extends' || !parent || hw.length > 3) {
        this.d.error('E-BAD-HEADER', this.at(L, ext.start, hw[hw.length - 1]!.end), `a style header is 'style <id> extends <parent>:'`,
          `write 'style ${id.value} extends ${parent?.value ?? 'hybrid'}:'`);
      } else if (this.isIdent(L, parent.value, parent.start, 'style id', 'extends hybrid')) b.extends = this.tok(L, parent.value, parent.start);
    }
    this.noTail(L, c, 'style');
    this.ast.styles.push(b);
    return b;
  }

  noTail(L: SrcLine, c: number, kind: string): void {
    const tail = L.text.slice(c + 1);
    if (!tail.trim()) return;
    const s = c + 1 + (tail.length - tail.trimStart().length);
    this.d.error('E-UNEXPECTED-TEXT', this.at(L, s, L.text.length), `a ${kind} header has nothing after its colon`,
      'move these settings to indented lines like \'  line: weight 1.4\'');
  }

  character(L: SrcLine): CharacterDef | undefined {
    const c = this.colon(L, 'character mia: short, round glasses, palette teal');
    const hw = this.head(L, c);
    const id = hw[0];
    if (!id) {
      this.d.error('E-MISSING-ID', this.at(L, 0, 'character'.length), 'missing character name', "write 'character mia: short, round glasses, palette teal'");
      return undefined;
    }
    if (!this.isIdent(L, id.value, id.start, 'character name', 'character mia: ...')) return undefined;
    if (hw.length > 1)
      this.d.error('E-BAD-HEADER', this.at(L, hw[1]!.start, hw[hw.length - 1]!.end), 'a character header is \'character <id>: <traits>\'',
        `put traits after the colon: 'character ${id.value}: ${hw.slice(1).map((w) => w.value).join(' ')}'`);
    const def: CharacterDef = { id: this.tok(L, id.value, id.start), traits: this.items(L, c), fields: [], loc: this.whole(L) };
    this.ast.characters.push(def);
    return def;
  }

  pose(L: SrcLine): PoseBlock | undefined {
    const c = this.colon(L, 'pose facepalm: gesture');
    const hw = this.head(L, c);
    const id = hw[0];
    if (!id) {
      this.d.error('E-MISSING-ID', this.at(L, 0, 4), 'missing pose name', "write 'pose facepalm: gesture' with indented channel lines");
      return undefined;
    }
    if (!this.isIdent(L, id.value, id.start, 'pose name', 'pose facepalm: gesture')) return undefined;
    const b: PoseBlock = { id: this.tok(L, id.value, id.start), fields: [], loc: this.whole(L) };
    if (hw.length > 1) {
      const rig = hw[2];
      if (hw[1]!.value !== 'for' || !rig || hw.length > 3)
        this.d.error('E-BAD-HEADER', this.at(L, hw[1]!.start, hw[hw.length - 1]!.end), "a pose header is 'pose <id> [for <rig>]: <layer>'",
          `write 'pose ${id.value} for ${rig?.value ?? 'quadruped'}: base'`);
      else b.rig = this.tok(L, rig.value, rig.start);
    }
    const tail = words(L.text.slice(c + 1), c + 1);
    const layer = tail[0];
    if (layer) b.layer = this.tok(L, tail.map((t) => t.value).join(' '), layer.start, tail[tail.length - 1]!.end);
    this.ast.poses.push(b);
    return b;
  }

  emotion(L: SrcLine): EmotionBlock | undefined {
    const c = this.colon(L, 'emotion sheepish:');
    const hw = this.head(L, c);
    const id = hw[0];
    if (!id) {
      this.d.error('E-MISSING-ID', this.at(L, 0, 7), 'missing emotion name', "write 'emotion sheepish:' with indented lines like '  mix: embarrassed 0.6, amused 0.4'");
      return undefined;
    }
    if (!this.isIdent(L, id.value, id.start, 'emotion name', 'emotion sheepish:')) return undefined;
    if (hw.length > 1)
      this.d.error('E-BAD-HEADER', this.at(L, hw[1]!.start, hw[hw.length - 1]!.end), "an emotion header is 'emotion <id>:'",
        `write 'emotion ${id.value}:' and put settings on indented lines`);
    const b: EmotionBlock = { id: this.tok(L, id.value, id.start), inline: this.items(L, c), fields: [], loc: this.whole(L) };
    this.ast.emotions.push(b);
    return b;
  }

  /** Comma items after column c, as word lists. */
  items(L: SrcLine, c: number): Words[] {
    const tail = L.text.slice(c + 1);
    if (!tail.trim()) return [];
    const out: Words[] = [];
    for (const p of splitItems(tail, c + 1)) {
      if (!p.text) {
        this.d.error('E-EMPTY-ITEM', this.at(L, p.start - 1, p.start), 'empty item between commas', 'remove the extra comma');
        continue;
      }
      out.push({ words: p.text.split(' '), loc: this.at(L, p.start, p.end) });
    }
    return out;
  }

  field(L: SrcLine): Field | undefined {
    const c = findTop(L.text, ':');
    const hw = words(L.text.slice(0, c < 0 ? L.text.length : c));
    if (c < 0) {
      const [k, ...rest] = hw.map((w) => w.value);
      this.d.error('E-MISSING-COLON', this.whole(L), 'an indented definition line is \'<key>: <word value>, ...\'',
        `write '${k ?? 'key'}: ${rest.join(' ') || 'value'}'`);
      return undefined;
    }
    const key = hw[0];
    if (!key || !/^[A-Za-z_][\w.-]*$/.test(key.value) || hw.length > 2) {
      this.d.error('E-BAD-FIELD', this.at(L, 0, c), 'expected a key (and at most one name) before the colon, like \'line:\' or \'part cape:\'',
        `write '${key?.value ?? 'key'}: ...'`);
      return undefined;
    }
    const f: Field = { key: key.value.toLowerCase(), items: this.items(L, c), loc: this.whole(L) };
    if (hw[1]) f.name = hw[1].value;
    if (f.items.length === 0)
      this.d.error('E-MISSING-VALUE', this.at(L, key.start, c + 1), `'${f.key}:' has no values`, `add values after the colon, e.g. '${f.key}: ${f.key === 'mix' ? 'tired 0.5, amused 0.5' : 'weight 1.4'}'`);
    return f;
  }

  // ---- props ------------------------------------------------------------------------------------

  prop(i: number): number {
    const L = this.lines[i]!;
    const content = L.raw.slice(L.start).trimEnd();
    const c = findTop(content, ':');
    const hw = words(content.slice(0, c < 0 ? content.length : c)).slice(1);
    const id = hw[0];
    if (c < 0 || !id) {
      if (c < 0 && id && /\s(on|off|near)\b/i.test(content)) {
        this.d.error('E-NOT-INDENTED', this.whole(L), 'placing a prop is a panel line',
          `indent it under a panel with two spaces: '  ${content}'; a prop definition is 'prop ${id.value}: <svg ...>...</svg>'`);
        return this.skipIndented(i + 1);
      }
      this.d.error(c < 0 ? 'E-MISSING-COLON' : 'E-MISSING-ID', this.whole(L), "a prop is 'prop <id>: <svg ...>...</svg>'",
        `write 'prop ${id?.value ?? 'mug'}: <svg viewBox="0 0 100 100">...</svg>'`);
      return this.skipIndented(i + 1);
    }
    const valid = this.isIdent(L, id.value, id.start, 'prop name', 'prop mug: <svg>...</svg>');
    const opts = this.propHeader(L, id.value, hw.slice(1));
    // find '<svg' on this line after the colon, or at the start of the next non-blank line
    let li = i;
    let col = content.toLowerCase().indexOf('<svg', c);
    const between = content.slice(c + 1, col < 0 ? content.length : col);
    if (col >= 0 && between.trim()) {
      const s = c + 1 + (between.length - between.trimStart().length);
      this.d.error('E-UNEXPECTED-TEXT', this.at(L, s, s + between.trim().length), 'only SVG markup goes after a prop\'s colon',
        `start the SVG right after the colon: 'prop ${id.value}: <svg ...>'`);
    }
    if (col < 0) {
      let k = i + 1;
      while (k < this.lines.length && !this.lines[k]!.text) k++;
      const N = this.lines[k];
      if (N && N.raw.trimStart().toLowerCase().startsWith('<svg')) {
        li = k;
        col = N.raw.length - N.raw.trimStart().length;
      } else {
        this.d.error('E-MISSING-SVG', this.at(L, c, content.length), `prop '${id.value}' has no <svg> markup`,
          `write 'prop ${id.value}: <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>'`);
        return this.skipIndented(i + 1);
      }
    } else col += L.start;
    // scan for the matching </svg>, counting nested <svg> opens
    const startLine = this.lines[li]!;
    const parts: string[] = [];
    let depth = 0;
    let end: { li: number; col: number } | undefined;
    let k = li;
    for (; k < this.lines.length; k++) {
      const S = this.lines[k]!;
      if (k > li && depth > 0 && S.indent === 0 && TOP_LINE.test(S.text) && !S.text.startsWith('<')) break;
      const from = k === li ? col : 0;
      const seg = S.raw.slice(from);
      const re = /<svg\b|<\/svg\s*>/gi;
      let stop = -1;
      for (let m = re.exec(seg); m; m = re.exec(seg)) {
        depth += m[0][1] === '/' ? -1 : 1;
        if (depth === 0) {
          stop = m.index + m[0].length;
          break;
        }
      }
      if (stop >= 0) {
        parts.push(seg.slice(0, stop));
        end = { li: k, col: from + stop };
        const after = S.raw.slice(from + stop);
        if (after.trim()) {
          const s = from + stop + (after.length - after.trimStart().length);
          this.d.error('E-TRAILING-TEXT', locAt(S.line, s + 1, S.raw.trimEnd().length + 1), 'text after the closing </svg>',
            'remove it, or move it to its own line');
        }
        break;
      }
      parts.push(seg);
    }
    const svgStart = { line: startLine.line, col: col + 1 };
    let svgText: string;
    let next: number;
    let loc: Loc;
    if (end) {
      svgText = parts.join('\n');
      const E = this.lines[end.li]!;
      loc = { line: svgStart.line, col: svgStart.col, endLine: E.line, endCol: end.col + 1 };
      next = end.li + 1;
    } else {
      while (parts.length > 1 && !parts[parts.length - 1]!.trim()) parts.pop();
      svgText = parts.join('\n').trimEnd();
      const lastLine = startLine.line + parts.length - 1;
      loc = { line: svgStart.line, col: svgStart.col, endLine: lastLine, endCol: (this.lines[lastLine - 1]?.raw.length ?? 0) + 1 };
      this.d.error('E-UNCLOSED-SVG', locAt(svgStart.line, svgStart.col, svgStart.col + 4), `prop '${id.value}': <svg> is never closed`,
        "end the markup with '</svg>' before the next definition");
      next = k;
    }
    if (valid) this.ast.props.push({ id: this.tok(L, id.value, id.start), ...opts, svg: { value: svgText, loc }, loc: this.whole(L) } satisfies PropDef);
    return next;
  }

  /** Header words after a prop's id: `side`, `height 0.8`, `grip 50 80`. */
  propHeader(L: SrcLine, id: string, hw: Tok[]): Pick<PropDef, 'view' | 'height' | 'grip'> {
    const out: Pick<PropDef, 'view' | 'height' | 'grip'> = {};
    const fix = `write 'prop ${id} [side] [height 0.8] [grip 50 80]: <svg ...>'`;
    const num = (t: Tok | undefined): number | undefined => (t && NUMBER.test(t.value) ? Number(t.value) + 0 : undefined);
    for (let k = 0; k < hw.length; ) {
      const t = hw[k]!;
      const w = t.value.toLowerCase();
      if ((w === 'front' || w === 'side') && !out.view) {
        out.view = w;
        k++;
      } else if (w === 'height' && out.height === undefined) {
        const v = num(hw[k + 1]);
        if (v === undefined || v <= 0 || v > 10) {
          this.d.error('E-BAD-NUMBER', this.at(L, t.start, (hw[k + 1] ?? t).end), `'height' takes a number of head heights, more than 0 and at most 10`,
            `write 'height 0.8' (a mug is about 0.4, a laptop 0.7, a person about 2.7)`);
          k += v === undefined && hw[k + 1] && !NUMBER.test(hw[k + 1]!.value) ? 1 : 2;
          continue;
        }
        out.height = v;
        k += 2;
      } else if (w === 'grip' && !out.grip) {
        const x = num(hw[k + 1]);
        const y = num(hw[k + 2]);
        if (x === undefined || y === undefined) {
          this.d.error('E-BAD-NUMBER', this.at(L, t.start, (hw[k + 2] ?? hw[k + 1] ?? t).end), "'grip' takes two numbers: where the hand holds the prop, in the drawing's viewBox units",
            `write 'grip 50 80'`);
          break;
        }
        out.grip = [x, y];
        k += 3;
      } else {
        this.d.error('E-BAD-HEADER', this.at(L, t.start, hw[hw.length - 1]!.end), "a prop header is 'prop <id> [side] [height <n>] [grip <x> <y>]: <svg>'", fix);
        break;
      }
    }
    return out;
  }

  /** An indented `prop <id> [on <surface>], [near <who>], [facing left|right], [small|large|size n]` or `prop <id> off`. */
  propBeat(L: SrcLine, s: string, off: number): PropBeat | undefined {
    const toks: Tok[] = [];
    const re = /[^\s,]+/g;
    re.lastIndex = 4;
    for (let m = re.exec(s); m; m = re.exec(s)) toks.push({ value: m[0], start: m.index, end: m.index + m[0].length });
    const at = (t: Tok, u: Tok = t) => this.at(L, off + t.start, off + u.end);
    const example = "prop coffee-mug on desk, near mia, small";
    let id: Tok | undefined;
    const b: Omit<PropBeat, 'prop'> & { prop?: Token } = { kind: 'prop', loc: this.at(L, off, off + s.length) };
    const sizeTaken = (t: Tok): boolean => {
      if (b.sizeWord === undefined && b.size === undefined) return false;
      this.d.error('E-TWO-SIZES', at(t), 'a prop takes one size', "keep one of 'small', 'large' or 'size <n>'");
      return true;
    };
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i]!;
      const w = t.value.toLowerCase();
      const next = toks[i + 1];
      if (w === 'on' || w === 'near') {
        if (!next || !IDENT.test(next.value) || IDENT.exec(next.value)![0] !== next.value) {
          this.d.error('E-MISSING-VALUE', at(t, next ?? t), w === 'on' ? "'on' needs a surface" : "'near' needs a character",
            w === 'on' ? "write 'on desk' (surfaces: desk, table, counter, bar, shelf, nightstand, bed, bench, floor)" : "write 'near mia'");
          if (next) i++;
          continue;
        }
        if (w === 'on') b.on = this.tok(L, next.value.toLowerCase(), off + next.start, off + next.end);
        else b.near = this.tok(L, next.value, off + next.start, off + next.end);
        i++;
      } else if (w === 'facing') {
        const v = next?.value.toLowerCase();
        if (v !== 'left' && v !== 'right') {
          this.d.error('E-MISSING-VALUE', at(t, next ?? t), "'facing' takes 'left' or 'right'", "write 'facing left'");
          if (next) i++;
          continue;
        }
        b.facing = v;
        i++;
      } else if (w === 'small' || w === 'large') {
        if (!sizeTaken(t)) b.sizeWord = w;
      } else if (w === 'size') {
        if (!next || !NUMBER.test(next.value) || Number(next.value) <= 0 || Number(next.value) > 5) {
          this.d.error('E-BAD-NUMBER', at(t, next ?? t), "'size' takes a multiplier more than 0 and at most 5", "write 'size 0.5' (half size) or 'size 2'");
          if (next && NUMBER.test(next.value)) i++;
          continue;
        }
        if (!sizeTaken(t)) b.size = Number(next.value) + 0;
        i++;
      } else if (w === 'off') b.off = true;
      else if (!id && (w === 'a' || w === 'an' || w === 'the')) continue;
      else if (!id && IDENT.exec(t.value)?.[0] === t.value) id = t;
      else if (id && IDENT.exec(t.value)?.[0] === t.value && toks[i - 1] === id)
        this.d.error('E-UNEXPECTED-TEXT', at(id, t), 'a prop name is one word', `write '${id.value}-${t.value}', e.g. '${example}'`);
      else this.d.error('E-UNEXPECTED-TEXT', at(t), `'${t.value}' can't go here`, `a prop line is '${example}' or 'prop ${id?.value ?? 'coffee-mug'} off'`);
    }
    if (!id) {
      this.d.error('E-MISSING-ID', this.at(L, off, off + Math.min(s.length, 4)), 'missing prop name', `write '${example}'`);
      return undefined;
    }
    b.prop = this.tok(L, id.value, off + id.start, off + id.end);
    if (b.off && (b.on || b.near || b.facing || b.sizeWord || b.size !== undefined))
      this.d.error('E-UNEXPECTED-TEXT', b.loc, "'off' takes the prop away and takes no other options", `write 'prop ${id.value} off'`);
    return b as PropBeat;
  }

  /** Report and skip indented lines (used after a broken prop). */
  skipIndented(k: number): number {
    for (; k < this.lines.length; k++) {
      const K = this.lines[k]!;
      if (K.text && K.indent === 0) break;
    }
    return k;
  }

  // ---- panels -----------------------------------------------------------------------------------

  panel(L: SrcLine): Panel {
    const text = L.text;
    let c = findTop(text, ':');
    if (c < 0) {
      const m = /^panel\s+(extreme close-up|close-up|wide|medium)(\s*,?\s*(low|high) angle)?(\s*\([^)]*\))?/i.exec(text);
      c = m ? m[0].length : text.length;
      const rest = text.slice(c).trim();
      this.d.error('E-MISSING-COLON', this.at(L, c - 1, c), 'a panel line needs a colon after the shot',
        `write '${text.slice(0, c)}:${rest ? ' ' + rest : ''}'`);
    }
    let headEnd = c;
    const p: Panel = { shot: { size: 'medium', loc: this.at(L, 0, 5) }, beats: [], loc: this.whole(L) };
    if (this.pendingPage) {
      p.page = this.pendingPage;
      this.pendingPage = undefined;
    }
    // optional (style <id>)
    const open = text.indexOf('(', 5);
    if (open >= 0 && open < c) {
      headEnd = open;
      const close = text.indexOf(')', open);
      const innerEnd = close < 0 || close > c ? c : close;
      if (close < 0 || close > c)
        this.d.error('E-UNCLOSED-PAREN', this.at(L, open, innerEnd), "the panel's '(' is never closed", `write '(style ${text.slice(open + 1, innerEnd).trim().split(/\s+/)[1] ?? 'memory'})'`);
      else if (text.slice(close + 1, c).trim())
        this.d.error('E-UNEXPECTED-TEXT', this.at(L, close + 1, c), 'unexpected text between ) and :', 'remove it');
      const inner = words(text.slice(open + 1, innerEnd), open + 1);
      if (inner[0]?.value === 'style' && inner.length === 2) {
        const id = inner[1]!;
        if (this.isIdent(L, id.value, id.start, 'style id', '(style memory)')) p.style = this.tok(L, id.value, id.start);
      } else
        this.d.error('E-BAD-PANEL-OPTION', this.at(L, open, innerEnd + 1), "the only panel option is a style switch: '(style <id>)'",
          "write '(style memory)', or remove the parentheses");
    }
    this.shot(L, p, 5, headEnd);
    // after the colon: a setting, or an inline subject for close-ups
    const tail = text.slice(c + 1);
    const s = c + 1 + (tail.length - tail.trimStart().length);
    const t = tail.trim();
    if (t) {
      const m = /^([A-Za-z_][\w-]*)\s*(\(|:|$|(says|thinks|whispers|shouts)\s*:)/.exec(t);
      if (m && (m[2] === '(' || this.knownChars.has(m[1]!))) {
        const b = this.beat(L, t, s);
        if (b?.kind === 'character') p.subject = b;
        else if (b) p.beats.push(b);
      } else p.setting = this.tok(L, t, s);
    }
    this.ast.panels.push(p);
    this.lastPanel = p;
    return p;
  }

  shot(L: SrcLine, p: Panel, from: number, to: number): void {
    const raw = L.text.slice(from, to);
    const t = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    const s = from + (raw.length - raw.trimStart().length);
    const loc = this.at(L, s, s + raw.trim().length);
    p.shot.loc = loc;
    if (!t) {
      this.d.error('E-MISSING-SHOT', this.at(L, 0, 5), 'a panel needs a shot type', `write 'panel wide:' (shots: ${SHOT_SIZES.join(', ')})`);
      return;
    }
    const m = /^(.*?)(?:\s*,\s*|\s+)(low angle|high angle)$/.exec(t);
    const size = (m ? m[1]! : t).replace(/\s*,\s*$/, '');
    const angle = m?.[2] as ShotAngle | undefined;
    if ((SHOT_SIZES as readonly string[]).includes(size)) p.shot.size = size as ShotSize;
    else {
      const guess = suggest(size, SHOT_SIZES) ?? suggest(size.replace(/[\s_]+/g, '-'), SHOT_SIZES);
      this.d.error('E-UNKNOWN-SHOT', loc, `'${size}' is not a shot type (shots: ${SHOT_SIZES.join(', ')}; angles: ${SHOT_ANGLES.join(', ')})`,
        guess ? `did you mean 'panel ${guess}${angle ? ', ' + angle : ''}:'?` : `write 'panel wide:', or add an angle: 'panel wide, low angle:'`);
      if (guess) p.shot.size = guess as ShotSize;
    }
    if (angle) p.shot.angle = angle;
  }

  /** A panel line: `who (items) [verb]: "text"`, `caption: "..."` or `sfx: "..."`. `off` = index of s in L.text. */
  beat(L: SrcLine, s: string, off: number): Beat | undefined {
    if (/^prop(\s|$)/i.test(s)) return this.propBeat(L, s, off);
    const cap = /^(caption|sfx)\s*:/i.exec(s);
    if (cap) {
      const kind = cap[1]!.toLowerCase() as 'caption' | 'sfx';
      // `sfx: "SQUEAK" near rubber-duck`: the source hint follows the closing quote.
      let body = s;
      let near: Token | undefined;
      if (kind === 'sfx') {
        const nm = /(["”])\s*,?\s*near\s+([A-Za-z_][\w-]*)\s*$/i.exec(s);
        if (nm) {
          body = s.slice(0, nm.index + 1);
          near = this.tok(L, nm[2]!, off + nm.index + nm[0].trimEnd().length - nm[2]!.length);
        } else if (/["”]\s*,?\s*near\s*$/i.test(s)) {
          const at = s.search(/near\s*$/i);
          this.d.error('E-MISSING-NEAR', this.at(L, off + at, off + s.length), "'near' needs a character or prop", `write '${s.trimEnd()} rubber-duck' with the id of the sound's source`);
          body = s.slice(0, s.search(/["”]\s*,?\s*near\s*$/i) + 1);
        }
      }
      const text = this.quoted(L, body, cap[0].length, off, `${kind}: "..."`) ?? this.tok(L, '', off + s.length);
      if (kind === 'sfx') return near ? { kind, text, near, loc: this.at(L, off, off + s.length) } : { kind, text, loc: this.at(L, off, off + s.length) };
      return { kind, text, loc: this.at(L, off, off + s.length) };
    }
    const idm = IDENT.exec(s);
    if (!idm) {
      this.d.error('E-BAD-LINE', this.at(L, off, off + s.length), 'this panel line should be a character, a caption or an sfx',
        'write \'mia (sitting, tired): "Hello."\', \'caption: "Later..."\' or \'sfx: "CRASH"\'');
      return undefined;
    }
    const who = idm[0];
    const b: CharacterBeat = { kind: 'character', who: this.tok(L, who, off), items: [], loc: this.at(L, off, off + s.length) };
    let p = skipWs(s, who.length);
    if (s[p] === '(') {
      const close = s.indexOf(')', p);
      // unclosed: assume the parenthetical ends where the dialogue colon starts
      const colonAt = close < 0 ? s.indexOf(':', p) : -1;
      const innerEnd = close >= 0 ? close : colonAt >= 0 ? colonAt : s.length;
      if (close < 0)
        this.d.error('E-UNCLOSED-PAREN', this.at(L, off + p, off + s.length), "'(' is never closed",
          `close the parenthetical: '${who} (${s.slice(p + 1).replace(/:.*$/, '').trim()})${/:.*$/.exec(s.slice(p))?.[0] ?? ''}'`);
      const inner = s.slice(p + 1, innerEnd);
      if (!inner.trim()) this.d.warn('W-EMPTY-PARENS', this.at(L, off + p, off + innerEnd + 1), 'empty parentheses', 'remove them, or add poses and emotions');
      else
        for (const piece of splitItems(inner, off + p + 1)) {
          if (!piece.text) {
            this.d.error('E-EMPTY-ITEM', this.at(L, piece.start - 1, piece.start), 'empty item between commas', 'remove the extra comma');
            continue;
          }
          b.items.push({ kind: 'unknown', text: piece.text, loc: this.at(L, piece.start, piece.end) });
        }
      p = close >= 0 ? skipWs(s, close + 1) : innerEnd;
    }
    let balloon: BalloonKind | undefined;
    const vm = /^[A-Za-z_][\w-]*(\s+[A-Za-z_][\w-]*)*/.exec(s.slice(p));
    if (vm && s[p] !== ':' && s[p] !== '"' && s[p] !== '“') {
      const verb = vm[0].toLowerCase();
      if (verb in BALLOON_VERBS) balloon = BALLOON_VERBS[verb as keyof typeof BALLOON_VERBS];
      else {
        const loc = this.at(L, off + p, off + p + vm[0].length);
        const guess = suggest(verb, Object.keys(BALLOON_VERBS));
        if (guess) this.d.error('E-UNKNOWN-BALLOON', loc, `'${vm[0]}' is not a balloon verb (says, thinks, whispers, shouts)`, `did you mean '${who} ${guess}:'?`);
        else
          this.d.error('E-UNEXPECTED-TEXT', loc, `'${vm[0]}' can't go here: poses and emotions go in parentheses after the name`,
            `write '${who} (${vm[0]})${s.slice(p + vm[0].length)}'`);
      }
      p = skipWs(s, p + vm[0].length);
    }
    if (p >= s.length) {
      if (balloon) this.d.error('E-MISSING-DIALOGUE', this.at(L, off + s.length - 1, off + s.length), `'${who}' has a balloon verb but no line`, `add the line: '${s}: "..."'`);
      return b;
    }
    let q = p;
    if (s[p] === ':') q = p + 1;
    else if (s[p] === '"' || s[p] === '“')
      this.d.error('E-MISSING-COLON', this.at(L, off + p, off + p + 1), 'dialogue needs a colon before the quote', `write '${s.slice(0, p).trimEnd()}: ${s.slice(p)}'`);
    else {
      this.d.error('E-UNEXPECTED-TEXT', this.at(L, off + p, off + s.length), `unexpected '${s.slice(p)}'`,
        `write '${who} (pose, emotion): "dialogue"'`);
      return b;
    }
    if (!s.slice(q).trim()) {
      this.d.error('E-MISSING-DIALOGUE', this.at(L, off + p, off + p + 1), `'${who}:' has a colon but no dialogue`,
        `add the line in quotes, e.g. '${s.trimEnd()} "..."', or remove the colon`);
      return b;
    }
    const text = this.quoted(L, s, q, off, `${who}: "..."`);
    if (text) {
      b.text = text;
      b.balloon = balloon ?? 'speech';
    }
    return b;
  }

  /** Quoted text starting at or after s[p]. Accepts smart quotes (warning) and recovers unquoted text. */
  quoted(L: SrcLine, s: string, p: number, off: number, example: string): Token | undefined {
    p = skipWs(s, p);
    if (p >= s.length) {
      this.d.error('E-MISSING-TEXT', this.at(L, off + s.length - 1, off + s.length), 'missing quoted text after the colon', `write '${example}'`);
      return undefined;
    }
    const open = s[p];
    if (open !== '"' && open !== '“') {
      const rest = s.slice(p);
      this.d.error('E-UNQUOTED-TEXT', this.at(L, off + p, off + s.length), 'dialogue, captions and sfx go in double quotes',
        `write '${s.slice(0, p)}"${rest.replace(/^["“]|["”]$/g, '')}"'`);
      return this.tok(L, rest.replace(/^["“]|["”]$/g, ''), off + p, off + s.length);
    }
    const close = Math.max(s.lastIndexOf('"'), s.lastIndexOf('”'));
    if (close <= p) {
      this.d.error('E-UNCLOSED-QUOTE', this.at(L, off + p, off + s.length), 'the quote is never closed', `end the line with a quote: '${s}"'`);
      return this.tok(L, s.slice(p + 1), off + p, off + s.length);
    }
    if (open === '“' || s[close] === '”')
      this.d.warn('W-SMART-QUOTES', this.at(L, off + p, off + close + 1), 'curly quotes accepted; straight quotes are the canonical form',
        `write "${s.slice(p + 1, close)}" with straight quotes`);
    const after = s.slice(close + 1);
    if (after.trim()) {
      const a = close + 1 + (after.length - after.trimStart().length);
      this.d.error('E-TRAILING-TEXT', this.at(L, off + a, off + s.length), 'text after the closing quote',
        'move it inside the quotes, or onto its own line');
    }
    return this.tok(L, s.slice(p + 1, close), off + p, off + close + 1);
  }

  // ---- anything else at column 1 ----------------------------------------------------------------

  stray(L: SrcLine, kw: string): void {
    const text = L.text;
    const looksLikeBeat = /^(caption|sfx)\s*:/i.test(text) || /^[A-Za-z_][\w-]*\s*\(/.test(text)
      || /^[A-Za-z_][\w-]*(\s+(says|thinks|whispers|shouts))?\s*:\s*["“]/.test(text) || this.knownChars.has(IDENT.exec(text)?.[0] ?? '');
    if (looksLikeBeat) {
      this.d.error('E-NOT-INDENTED', this.whole(L), 'dialogue, captions and sfx belong to a panel',
        `indent dialogue lines under a panel with two spaces: '  ${text}'`);
      if (this.lastPanel) {
        const b = this.beat(L, text, 0);
        if (b) this.lastPanel.beats.push(b);
      }
      return;
    }
    const guess = kw ? suggest(kw, KEYWORDS) : undefined;
    if (kw && KEYWORD_SET.has(kw)) {
      const rest = text.slice(kw.length).trim();
      this.d.error('E-MISSING-COLON', this.whole(L), `'${kw}' needs a colon after it`, `write '${kw}: ${rest}'`);
      return;
    }
    this.d.error('E-UNKNOWN-KEYWORD', this.at(L, 0, kw ? kw.length : text.length),
      kw ? `'${kw}' is not a keyword` : 'this line does not start with a keyword',
      guess ? `did you mean '${guess}'?` : `${didYouMean(kw, KEYWORDS)}; panel lines are indented under 'panel <shot>:'`);
  }
}

function skipWs(s: string, p: number): number {
  while (p < s.length && /\s/.test(s[p]!)) p++;
  return p;
}
