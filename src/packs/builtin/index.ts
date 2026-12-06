/**
 * Built-in packs: plain data bundled with the library (no file reads, so they work in the
 * browser). Each is its own module; `use: office` in a script turns one on.
 */
import type { Pack } from '../types.ts';
import { noir } from './noir.ts';
import { office } from './office.ts';
import { pets } from './pets.ts';

export const BUILTIN_PACKS: Readonly<Record<string, Pack>> = { office, pets, noir };
