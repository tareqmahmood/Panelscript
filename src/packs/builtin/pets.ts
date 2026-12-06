/**
 * pets: more coats as data (each a word that sets the fur, pattern and eye colour), a few
 * ready-made cats and two dogs. Coats name palette roles, so every style colours them its own way;
 * they work on cats and dogs alike (dogs keep brown eyes).
 */
import type { Pack } from '../types.ts';

export const pets: Pack = {
  id: 'pets',
  version: '1',
  description: 'More coats (siamese, bengal, russian-blue, cow, dalmatian), four ready-made cats (mochi, biscuit, void, moo) and two dogs (byte, pixel).',
  coats: {
    // cream body, dark ears, mask, stockings and tail; blue eyes
    siamese: { fur: 'hair-blonde', pattern: 'points', marks: 'hair-dark-brown', eyes: 'hair-blue' },
    // golden with dark rosettes; green eyes
    bengal: { fur: 'mustard', pattern: 'spotted', marks: 'hair-dark-brown', eyes: 'leaf' },
    // plain blue-grey; green eyes
    'russian-blue': { fur: 'hair-grey', pattern: 'plain', eyes: 'leaf' },
    // white with black patches
    cow: { fur: 'white', pattern: 'calico', patches: ['hair-black', 'hair-black'], eyes: 'mustard' },
    // white with small black spots (dogs keep brown eyes)
    dalmatian: { fur: 'white', pattern: 'spotted', marks: 'hair-black', eyes: 'hair-dark-brown' },
  },
  characters: {
    mochi: { look: 'cat, siamese, fluffy', fields: { tail: 'long, curl 0.5' }, description: 'a fluffy Siamese with opinions' },
    biscuit: { look: 'cat, bengal, big', fields: { ears: 'pointed' }, description: 'a big spotted Bengal' },
    void: { look: 'cat, black, chonky', fields: { eyes: 'yellow, round' }, description: 'a round black cat' },
    moo: { look: 'cat, cow, kitten', description: 'a black-and-white kitten' },
    // dogs are drawn on the cat rig: a longer muzzle, hanging ears, a dark nose, no whiskers
    byte: { look: 'dog, golden', fields: { tail: 'curl 0.3' }, description: 'a golden dog who has read the docs' },
    pixel: { look: 'dog, dalmatian, puppy', description: 'a dalmatian puppy' },
  },
};
