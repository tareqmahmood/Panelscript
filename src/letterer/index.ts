// Placeholder until the Letterer lands: the contract is in types.ts.
import type { LetterInput, LetterOutput } from './types.ts';
export type * from './types.ts';

export function letter(input: LetterInput): LetterOutput {
  return { prims: [], svg: '', defs: [], warnings: input.requests.length ? ['letterer not implemented yet'] : [] };
}
