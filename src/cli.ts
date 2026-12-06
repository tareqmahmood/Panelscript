#!/usr/bin/env node
/**
 * The `panelscript` command (bin/panelscript.js, built by scripts/build.ts). Zero dependencies.
 *
 *   panelscript render strip.panel [-o out.svg] [--style retro] [--width 1200] [--format vertical]
 *   panelscript check strip.panel
 *
 * Diagnostics print as `file:line:col severity CODE: message (fix: ...)`; render warnings (things
 * the engine skipped) as `file: warning message`. Exits 1 when the script has errors.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { FORMATS, formatName, renderScript } from './index.ts';
import type { Diagnostic, Format } from './index.ts';
import { didYouMean } from './script/diag.ts';

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : 'dev';

const USAGE = `panelscript ${VERSION}: comics written as code

Usage:
  panelscript render <file.panel> [-o out.svg] [--style <id>] [--width <px>] [--format <f>]
      Render the script to SVG (default: <file>.svg next to the script) and print diagnostics.
      --format: ${FORMATS.join(', ')} (overrides the script's format: line; comic = book).
      A carousel writes one file per slide, a book one per page: out-1.svg, out-2.svg, ...
      A script with page lines is a book.
  panelscript check <file.panel> [--style <id>]
      Print diagnostics and render warnings only; write nothing.

Exit status: 0 ok (warnings allowed), 1 errors in the script, 2 bad usage.
To look at the result, open the SVG in a browser, or convert it to PNG with any SVG tool.`;

interface Args {
  cmd: string;
  file: string;
  out?: string;
  style?: string;
  width?: number;
  format?: Format;
}

function fail(msg: string): never {
  console.error(`panelscript: ${msg}\n\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv: string[]): Args {
  if (argv.includes('-h') || argv.includes('--help') || argv.length === 0) {
    console.log(USAGE);
    process.exit(0);
  }
  if (argv.includes('-v') || argv.includes('--version')) {
    console.log(VERSION);
    process.exit(0);
  }
  const [cmd, ...rest] = argv;
  if (cmd !== 'render' && cmd !== 'check') fail(`unknown command '${cmd}'`);
  const a: Partial<Args> = { cmd };
  for (let i = 0; i < rest.length; i++) {
    const t = rest[i]!;
    const value = (): string => {
      const v = rest[++i];
      if (v === undefined || v.startsWith('-')) fail(`${t} needs a value`);
      return v;
    };
    if (t === '-o' || t === '--out') a.out = value();
    else if (t === '--style') a.style = value();
    else if (t === '--format') {
      const f = value();
      const name = formatName(f);
      if (!name) fail(`unknown format '${f}': ${didYouMean(f, FORMATS)}`);
      a.format = name;
    }
    else if (t === '--width') {
      const w = Number(value());
      if (!Number.isFinite(w) || w < 320 || w > 4000) fail('--width takes a number of pixels, 320 to 4000');
      a.width = w;
    } else if (t.startsWith('-')) fail(`unknown option '${t}'`);
    else if (a.file === undefined) a.file = t;
    else fail(`unexpected argument '${t}'`);
  }
  if (a.file === undefined) fail(`'${cmd}' needs a .panel file`);
  if (cmd === 'check' && a.out !== undefined) fail("'check' writes nothing; use 'render' with -o");
  return a as Args;
}

function formatDiagnostic(file: string, d: Diagnostic): string {
  return `${file}:${d.line}:${d.col} ${d.severity} ${d.code}: ${d.message}${d.fix ? ` (fix: ${d.fix})` : ''}`;
}

function main(argv: string[]): number {
  const a = parseArgs(argv);
  let text: string;
  try {
    text = readFileSync(a.file, 'utf8');
  } catch {
    console.error(`panelscript: can't read '${a.file}'`);
    return 2;
  }
  const opts: { style?: string; width?: number; format?: Format } = {};
  if (a.style !== undefined) opts.style = a.style;
  if (a.format !== undefined) opts.format = a.format;
  if (a.width !== undefined) opts.width = a.width;
  let r: ReturnType<typeof renderScript>;
  try {
    r = renderScript(text, opts);
  } catch (e) {
    // a bad --style (or a style the script defines badly) is reported by the Inker
    console.error(`${a.file}: error ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  for (const d of r.diagnostics) console.log(formatDiagnostic(a.file, d));
  for (const w of r.warnings) console.log(`${a.file}: warning ${w}`);
  const errors = r.diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = r.diagnostics.length - errors + r.warnings.length;
  if (errors) {
    console.error(`${a.file}: ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}; nothing written`);
    return 1;
  }
  if (a.cmd === 'render') {
    const out = a.out ?? a.file.replace(/\.panel$/i, '') + '.svg';
    const w = `${warnings} warning${warnings === 1 ? '' : 's'}`;
    if (r.format === 'carousel' || r.format === 'book') {
      // one file per slide or page: out-1.svg, out-2.svg, ...
      const stem = out.replace(/\.svg$/i, '');
      const names = r.svgs.map((svg, i) => {
        const name = `${stem}-${i + 1}.svg`;
        writeFileSync(name, svg);
        return name;
      });
      const unit = r.format === 'book' ? 'page' : 'slide';
      console.error(`wrote ${names.join(', ')} (${r.format}, ${names.length} ${unit}${names.length === 1 ? '' : 's'}, ${w})`);
    } else {
      writeFileSync(out, r.svg);
      const panels = (r.svg.match(/<svg x="/g) ?? []).length;
      console.error(`wrote ${out} (${r.format === 'strip' ? '' : `${r.format}, `}${panels} panel${panels === 1 ? '' : 's'}, ${Math.round(r.svg.length / 1024)} KB, ${w})`);
    }
  } else console.error(`${a.file}: ok, ${warnings} warning${warnings === 1 ? '' : 's'}`);
  return 0;
}

process.exit(main(process.argv.slice(2)));
