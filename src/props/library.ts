/**
 * Built-in props, written as plain SVG strings so they go through exactly the same importer and
 * Inker as a prop Claude draws inside a script. Every drawing faces right (a holder facing left
 * gets it mirrored), uses ordinary colours (the Inker snaps them to the style's palette) and may
 * use a gradient to ask for halftone shading.
 *
 * - height: natural height in head heights of an average character (a head is 48 world units).
 *   Props are drawn larger than life, as comics do, so they read at strip size.
 * - grip: where the hand holds it, in the drawing's own (viewBox) units. Placed on a surface the
 *   prop stands on the bottom centre of its drawing instead.
 */

export interface BuiltinProp {
  svg: string;
  height: number;
  grip: [number, number];
  /** Optional profile drawing (facing right), used when the holder is seen side on. */
  side?: string;
  /**
   * For props held up over the head (balloon, umbrella): the y (viewBox units) of the bottom of
   * the part that must clear the holder's head. The prop grows (up to 1.8x) until it does.
   */
  over?: number;
  /** One line for docs and suggestions. */
  about: string;
}

export const BUILTIN_PROPS: Readonly<Record<string, BuiltinProp>> = {
  'coffee-mug': {
    about: 'a red mug with a heart; held by the handle',
    height: 0.42,
    grip: [15, 52],
    svg: `<svg viewBox="0 0 100 90">
  <path d="M34 34 C10 32 10 72 34 70" fill="none" stroke="#ffffff" stroke-width="10"/>
  <rect x="30" y="16" width="56" height="70" rx="7" fill="#c8553d"/>
  <ellipse cx="58" cy="19" rx="26" ry="5" fill="#5a4030"/>
  <path d="M47 46 C47 39 57 38 58 45 C59 38 69 39 69 46 C69 54 58 59 58 64 C58 59 47 54 47 46 Z" fill="#ffffff"/>
</svg>`,
  },
  laptop: {
    about: 'an open laptop with code on the screen',
    height: 0.72,
    grip: [60, 84],
    svg: `<svg viewBox="0 0 120 90">
  <rect x="14" y="4" width="92" height="64" rx="5" fill="#2c2f36"/>
  <rect x="21" y="11" width="78" height="50" fill="#4a9a94"/>
  <path d="M28 21 H56 M35 30 H72 M35 39 H64 M28 48 H46" fill="none" stroke="#ffffff" stroke-width="3"/>
  <path d="M4 68 H116 L108 84 H12 Z" fill="#dcdcdc"/>
  <path d="M48 76 H72" fill="none" stroke="#2c2f36" stroke-width="2"/>
</svg>`,
  },
  phone: {
    about: 'a smartphone, screen lit',
    height: 0.42,
    grip: [25, 64],
    svg: `<svg viewBox="0 0 50 90">
  <rect x="4" y="4" width="42" height="82" rx="7" fill="#2c2f36"/>
  <rect x="9" y="13" width="32" height="60" rx="2" fill="#9db8d6"/>
  <circle cx="25" cy="80" r="2.6" fill="#ffffff"/>
</svg>`,
  },
  'rubber-duck': {
    about: 'a yellow rubber duck, facing right',
    height: 0.5,
    grip: [46, 76],
    svg: `<svg viewBox="0 0 100 90">
  <path d="M6 44 C14 46 22 52 30 54 L58 50 C84 48 98 58 92 72 C86 86 28 90 14 76 C6 68 4 56 6 44 Z" fill="#e8c040"/>
  <circle cx="64" cy="32" r="20" fill="#e8c040"/>
  <path d="M80 30 C90 25 99 29 98 34 C97 39 88 39 81 38 Z" fill="#d06030"/>
  <circle cx="70" cy="26" r="3.4" fill="#23262b"/>
  <path d="M32 62 C42 54 60 56 64 64 C56 74 40 72 32 62 Z" fill="#dcae52"/>
</svg>`,
  },
  book: {
    about: 'a closed hardback book',
    height: 0.52,
    grip: [36, 70],
    svg: `<svg viewBox="0 0 84 96">
  <path d="M68 8 L80 13 L80 94 L68 90 Z" fill="#ffffff"/>
  <rect x="4" y="4" width="66" height="88" rx="3" fill="#3d4b6e"/>
  <rect x="18" y="20" width="40" height="16" rx="2" fill="#dcae52"/>
  <path d="M12 6 V90" fill="none" stroke="#23262b" stroke-width="2"/>
</svg>`,
  },
  'coffee-to-go': {
    about: 'a takeaway coffee cup with a sleeve and lid',
    height: 0.56,
    grip: [50, 64],
    svg: `<svg viewBox="0 0 100 100">
  <path d="M19 22 L81 22 L73 97 L27 97 Z" fill="#ffffff"/>
  <path d="M23 46 L77 46 L74 74 L26 74 Z" fill="#8a5a3c"/>
  <path d="M12 23 L88 23 L84 11 L16 11 Z" fill="#2c2f36"/>
  <rect x="24" y="4" width="52" height="8" rx="3" fill="#2c2f36"/>
</svg>`,
  },
  plant: {
    about: 'a potted plant',
    height: 1.0,
    grip: [50, 96],
    svg: `<svg viewBox="0 0 100 120">
  <path d="M50 72 C30 62 12 42 16 18 C34 26 46 46 50 72 Z" fill="#6f9e72"/>
  <path d="M50 72 C70 60 90 44 88 20 C68 28 54 48 50 72 Z" fill="#6f9e72"/>
  <path d="M50 72 C40 50 42 22 54 2 C66 24 62 50 50 72 Z" fill="#7fb48a"/>
  <path d="M25 70 L75 70 L67 117 L33 117 Z" fill="#c8553d"/>
  <rect x="20" y="64" width="60" height="12" rx="2" fill="#c8553d"/>
</svg>`,
  },
  'sticky-note': {
    about: 'a yellow sticky note with scribbles',
    height: 0.32,
    grip: [40, 64],
    svg: `<svg viewBox="0 0 80 80">
  <path d="M4 4 H76 V62 L62 76 H4 Z" fill="#e8c547"/>
  <path d="M76 62 L62 62 L62 76 Z" fill="#c99a2e"/>
  <path d="M14 22 H62 M14 36 H54 M14 50 H42" fill="none" stroke="#23262b" stroke-width="2.5"/>
</svg>`,
  },
  'pizza-slice': {
    about: 'a slice of pepperoni pizza, tip forward; held by the crust',
    height: 0.5,
    grip: [10, 40],
    svg: `<svg viewBox="0 0 100 80">
  <path d="M12 6 L96 40 L12 74 Z" fill="#e8c040"/>
  <path d="M6 3 C17 2 21 28 19 40 C21 52 17 78 6 77 C-1 60 -1 20 6 3 Z" fill="#b9814f"/>
  <circle cx="44" cy="30" r="7" fill="#c8553d"/>
  <circle cx="64" cy="45" r="6" fill="#c8553d"/>
  <circle cx="36" cy="54" r="6.5" fill="#c8553d"/>
</svg>`,
  },
  trophy: {
    about: 'a gold trophy cup with a star',
    height: 0.95,
    grip: [50, 78],
    svg: `<svg viewBox="0 0 100 120">
  <defs><linearGradient id="gold" x1="0" x2="1"><stop offset="0" stop-color="#f2cf6b"/><stop offset="1" stop-color="#c69432"/></linearGradient></defs>
  <path d="M25 20 C3 18 4 52 32 56" fill="none" stroke="#dcae52" stroke-width="8"/>
  <path d="M75 20 C97 18 96 52 68 56" fill="none" stroke="#dcae52" stroke-width="8"/>
  <path d="M20 8 H80 C80 50 66 66 50 66 C34 66 20 50 20 8 Z" fill="url(#gold)"/>
  <rect x="44" y="64" width="12" height="22" fill="#dcae52"/>
  <rect x="28" y="86" width="44" height="10" rx="2" fill="#dcae52"/>
  <rect x="22" y="96" width="56" height="20" rx="2" fill="#5a4030"/>
  <path d="M50 18 L54.5 28 L65 29 L57 36 L59.5 46 L50 40.5 L40.5 46 L43 36 L35 29 L45.5 28 Z" fill="#ffffff"/>
</svg>`,
  },
  umbrella: {
    about: 'an open umbrella; held by the handle, the canopy over the head',
    height: 3.1,
    grip: [61, 186],
    over: 62,
    svg: `<svg viewBox="0 0 120 200">
  <path d="M60 60 V184 C60 198 44 198 44 186" fill="none" stroke="#2c2f36" stroke-width="5"/>
  <path d="M4 62 C4 8 116 8 116 62 C106 54 94 54 88 62 C78 54 70 54 60 62 C50 54 42 54 32 62 C26 54 14 54 4 62 Z" fill="#3d4b6e"/>
  <path d="M60 14 C48 28 36 44 32 62 M60 14 C72 28 84 44 88 62 M60 14 V62" fill="none" stroke="#23262b" stroke-width="2"/>
  <path d="M60 3 V14" fill="none" stroke="#2c2f36" stroke-width="4"/>
</svg>`,
  },
  balloon: {
    about: 'a red party balloon on a string; held by the string, floating over the head',
    height: 2.9,
    grip: [30, 196],
    over: 72,
    svg: `<svg viewBox="0 0 60 200">
  <path d="M30 72 C22 100 38 128 28 158 C24 174 33 186 30 198" fill="none" stroke="#23262b" stroke-width="1.5"/>
  <path d="M25 70 L35 70 L30 63 Z" fill="#c8553d"/>
  <ellipse cx="30" cy="34" rx="26" ry="32" fill="#c8553d"/>
  <ellipse cx="20" cy="22" rx="5" ry="9" fill="#ffffff"/>
</svg>`,
  },
};

export const BUILTIN_PROP_NAMES: readonly string[] = Object.keys(BUILTIN_PROPS);
