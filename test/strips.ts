// Strips used by the tests: the public examples/ plus test/fixtures/ (coverage-only strips:
// cats, robots, packs, noir, parser edge cases). Names are unique across both folders.
import { existsSync, readdirSync, readFileSync } from 'node:fs';

export const STRIP_DIRS = ['examples', 'test/fixtures'];

/** File names (`x.panel`) of every strip, sorted. */
export const allStrips = (): string[] =>
  STRIP_DIRS.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.panel'))).sort();

export function stripPath(nameOrFile: string): string {
  const f = nameOrFile.endsWith('.panel') ? nameOrFile : `${nameOrFile}.panel`;
  for (const d of STRIP_DIRS) if (existsSync(`${d}/${f}`)) return `${d}/${f}`;
  throw new Error(`no strip named ${f} in ${STRIP_DIRS.join(' or ')}`);
}

export const readStrip = (nameOrFile: string): string => readFileSync(stripPath(nameOrFile), 'utf8');
