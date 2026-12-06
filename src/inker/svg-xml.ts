/**
 * A tiny, strict XML reader for imported SVG (no DOM, no entities beyond the five predefined
 * ones and numeric references). Imported SVG is untrusted: anything that could execute, load
 * external content or smuggle markup is rejected with a clear error.
 */

export class SvgImportError extends Error {
  constructor(message: string, line?: number) {
    super(line ? `SVG import, line ${line}: ${message}` : `SVG import: ${message}`);
    this.name = 'SvgImportError';
  }
}

export interface XmlEl {
  tag: string;
  attrs: Record<string, string>;
  children: XmlEl[];
  line: number;
}

const MAX_SOURCE = 200_000;
const MAX_ELEMENTS = 5_000;
const MAX_DEPTH = 64;

const FORBIDDEN_TAGS: Record<string, string> = {
  script: 'scripts are not allowed in imported SVG',
  foreignobject: '<foreignObject> can embed HTML and is not allowed',
  text: '<text> is not supported: the Letterer draws all lettering. Fix: remove the text, or draw the shape of the letters as paths',
  tspan: '<tspan> is not supported: the Letterer draws all lettering',
  textpath: '<textPath> is not supported: the Letterer draws all lettering',
  image: '<image> is not supported: raster and external images are not allowed. Fix: draw it with shapes',
  use: '<use> is not supported. Fix: copy the referenced shape inline',
  style: '<style> sheets are not supported. Fix: use attributes such as fill="#c0392b" or a style="" attribute',
  iframe: '<iframe> is not allowed',
  embed: '<embed> is not allowed',
  object: '<object> is not allowed',
  animate: 'animation is not supported',
  animatetransform: 'animation is not supported',
  animatemotion: 'animation is not supported',
  animatecolor: 'animation is not supported',
  set: '<set> (animation) is not supported',
  handler: '<handler> is not allowed',
  listener: '<listener> is not allowed',
};

function decodeEntities(s: string, line: number): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);?/g, (m, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) throw new SvgImportError(`bad character reference '${m}'`, line);
      return String.fromCodePoint(code);
    }
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    const v = named[body];
    if (v === undefined) throw new SvgImportError(`unknown entity '${m}'. Only &amp; &lt; &gt; &quot; &apos; are allowed`, line);
    return v;
  });
}

/** Check one attribute for anything active or external. */
function checkAttr(tag: string, name: string, value: string, line: number): void {
  const lname = name.toLowerCase();
  if (lname.startsWith('on')) {
    throw new SvgImportError(`event-handler attribute '${name}' on <${tag}> is not allowed in imported SVG. Fix: remove it`, line);
  }
  const compact = value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
  if (compact.includes('javascript:') || compact.includes('vbscript:') || compact.includes('data:') || compact.includes('expression(') || compact.includes('@import')) {
    throw new SvgImportError(`attribute ${name}="${value.slice(0, 60)}" on <${tag}> contains active or external content, which is not allowed`, line);
  }
  if (lname === 'href' || lname === 'xlink:href' || lname.endsWith(':href')) {
    if (!/^#[\w.-]+$/.test(value.trim())) {
      throw new SvgImportError(`external reference ${name}="${value.slice(0, 60)}" on <${tag}> is not allowed; only local '#id' references are. Fix: inline the content`, line);
    }
  }
  for (const m of compact.matchAll(/url\(([^)]*)\)/g)) {
    if (!/^['"]?#[\w.-]+['"]?$/.test(m[1]!)) {
      throw new SvgImportError(`url(${m[1]}) in ${name} on <${tag}> is not allowed; only url(#id) references to gradients in the same SVG are`, line);
    }
  }
}

export function parseXml(src: string): XmlEl {
  if (src.length > MAX_SOURCE) throw new SvgImportError(`source is ${src.length} characters; the limit is ${MAX_SOURCE}. Fix: simplify the drawing`);
  let i = 0;
  let line = 1;
  let count = 0;
  const stack: XmlEl[] = [];
  let root: XmlEl | undefined;
  const advanceTo = (j: number): void => {
    for (let k = i; k < j; k++) if (src.charCodeAt(k) === 10) line++;
    i = j;
  };
  const need = (s: string, what: string): number => {
    const j = src.indexOf(s, i);
    if (j < 0) throw new SvgImportError(`unterminated ${what}`, line);
    return j;
  };

  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      if (src.slice(i).trim()) throw new SvgImportError('text outside the root element', line);
      break;
    }
    const text = src.slice(i, lt);
    if (text.trim() && !stack.length) throw new SvgImportError('text outside the root element', line);
    advanceTo(lt);
    if (src.startsWith('<!--', i)) {
      advanceTo(need('-->', 'comment') + 3);
    } else if (src.startsWith('<?', i)) {
      advanceTo(need('?>', 'processing instruction') + 2);
    } else if (src.startsWith('<![CDATA[', i)) {
      advanceTo(need(']]>', 'CDATA section') + 3);
    } else if (src.startsWith('<!', i)) {
      throw new SvgImportError('<!DOCTYPE> and <!ENTITY> declarations are not allowed in imported SVG. Fix: remove the declaration', line);
    } else if (src.startsWith('</', i)) {
      const m = /^<\/\s*([\w:.-]+)\s*>/.exec(src.slice(i, i + 200));
      if (!m) throw new SvgImportError('malformed closing tag', line);
      const open = stack.pop();
      if (!open || open.tag !== m[1]!.toLowerCase().replace(/^svg:/, '')) throw new SvgImportError(`closing </${m[1]}> does not match <${open?.tag ?? '(nothing)'}>`, line);
      advanceTo(i + m[0].length);
    } else {
      const startLine = line;
      const nm = /^<([\w:.-]+)/.exec(src.slice(i, i + 200));
      if (!nm) throw new SvgImportError(`malformed tag near '${src.slice(i, i + 20)}'`, line);
      const tag = nm[1]!;
      const ltag = tag.toLowerCase().replace(/^svg:/, '');
      const forbidden = FORBIDDEN_TAGS[ltag];
      if (forbidden) throw new SvgImportError(`${forbidden}.`, line);
      let j = i + nm[0].length;
      const attrs: Record<string, string> = {};
      let selfClose = false;
      for (;;) {
        while (j < src.length && /\s/.test(src[j]!)) j++;
        if (src.startsWith('/>', j)) {
          selfClose = true;
          j += 2;
          break;
        }
        if (src[j] === '>') {
          j += 1;
          break;
        }
        const am = /^([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/.exec(src.slice(j, j + 100_000));
        if (!am) throw new SvgImportError(`malformed attribute in <${tag}> near '${src.slice(j, j + 20)}'`, startLine);
        const name = am[1]!;
        const raw = am[3] ?? am[4] ?? '';
        if (raw.includes('<')) throw new SvgImportError(`'<' inside attribute ${name} of <${tag}>`, startLine);
        const value = decodeEntities(raw, startLine);
        checkAttr(tag, name, value, startLine);
        attrs[name] = value;
        j += am[0].length;
      }
      advanceTo(j);
      if (++count > MAX_ELEMENTS) throw new SvgImportError(`more than ${MAX_ELEMENTS} elements. Fix: simplify the drawing`);
      const el: XmlEl = { tag: ltag, attrs, children: [], line: startLine };
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(el);
      else if (root) throw new SvgImportError('more than one root element', startLine);
      else root = el;
      if (!selfClose) {
        stack.push(el);
        if (stack.length > MAX_DEPTH) throw new SvgImportError(`elements nested deeper than ${MAX_DEPTH}`, startLine);
      }
    }
  }
  if (stack.length) throw new SvgImportError(`<${stack[stack.length - 1]!.tag}> is never closed`, line);
  if (!root) throw new SvgImportError('no root element found. Fix: wrap the drawing in <svg>...</svg>');
  if (root.tag !== 'svg') throw new SvgImportError(`root element is <${root.tag}>; expected <svg>`, root.line);
  return root;
}
