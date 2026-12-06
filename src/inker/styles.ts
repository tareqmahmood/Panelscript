import type { ResolvedStyle, StyleDef } from './style-types.ts';

/**
 * The root every style extends. It defines every field (so a derived style names only what
 * differs) and carries the clean-line look, which is the most neutral of the five.
 */
export const BASE_STYLE: ResolvedStyle = {
  id: 'base',
  description: 'Root style: thin even line, calm flat colour, no shading.',
  line: { tool: 'pen', weight: 1.35, contrast: 0.75, taper: 0.2, wobble: 0, wobbleFreq: 0.56 },
  color: {
    mode: 'full',
    palette: {
      paper: '#fbfaf6', ink: '#23262b', skin: '#f6d8bf', white: '#ffffff',
      // character skin tones (pencils maps 'skin light' .. 'skin deep' to these)
      'skin-light': '#f8dfc8', 'skin-fair': '#e6bb98', 'skin-olive': '#c79c6e', 'skin-tan': '#b3794b', 'skin-brown': '#945b3d', 'skin-deep': '#6e4330', teal: '#4a9a94', mustard: '#dcae52',
      navy: '#3d4b6e', denim: '#6f8fb3', brown: '#8a5a3c', brown2: '#5a4030', dark: '#2c2f36', red: '#c8553d',
      sky1: '#f6c89f', sky2: '#e9a08b', sky3: '#9fa6c8', sun: '#fbe3a8', hill: '#8fae9a', ground: '#b7c49a',
      wood: '#b9814f', metal: '#4d5566', leaf: '#6f9e72', trunk: '#8a5a3c', lamp: '#fbe3a8', blush: '#ef9a8a',
      mouth: '#7a2e2e',
      'hair-black': '#2b2a2e', 'hair-dark-brown': '#4b3428', 'hair-brown': '#7e5436', 'hair-auburn': '#a24a2c', 'hair-blonde': '#e2bf72',
      'hair-grey': '#a9a7a3', 'hair-white': '#efece5', 'hair-pink': '#ec7fb0', 'hair-blue': '#4f86d9', 'hair-purple': '#8a5bbf', sheen: '#7c7470',
    },
    snap: ['white', 'skin', 'teal', 'mustard', 'navy', 'denim', 'brown', 'red', 'leaf', 'dark'],
  },
  shading: { method: 'none', spacing: 3.6, fillSpacing: 3.2, darken: 0.3, start: 0.42, levels: 6, screen: 'dots' },
  print: { misregistration: [0, 0] },
  figure: { limbScale: 1, headScale: 1 },
  face: { eyes: 'dot' },
  balloon: { roundness: 2, padding: 0.9, borderScale: 1, tail: 'curved', fill: 'white' },
  type: {
    family: 'comic-clean', weight: 700, size: 14, minSize: 11, case: 'upper',
    letterSpacing: 0.4, lineHeight: 1.18, advance: 0.64,
  },
  caption: { fill: 'lamp', case: 'upper', pitch: 0 },
  panel: { border: 1.5, gutter: 16, corner: 0 },
};

const loose: StyleDef = {
  id: 'loose',
  description: 'Brush line that swells and tapers, seeded wobble, black and white with one spot colour per character.',
  line: { tool: 'brush', weight: 1.9, wobble: 1.0 },
  color: {
    mode: 'spot',
    palette: {
      paper: '#fffdf8', ink: '#1b1a19', skin: '#fffdf8', white: '#fffdf8',
      'skin-light': '#fdf1e4', 'skin-fair': '#ebd0b8', 'skin-olive': '#dab084', 'skin-tan': '#bd946c', 'skin-brown': '#a97450', 'skin-deep': '#8c5a3e', teal: '#2a9d8f', mustard: '#e2a42b',
      navy: '#1b1a19', denim: '#fffdf8', brown: '#1b1a19', brown2: '#1b1a19', dark: '#1b1a19', red: '#d1495b',
      sky1: '#fffdf8', sky2: '#fffdf8', sky3: '#fffdf8', sun: '#f4a259', hill: '#fffdf8', ground: '#fffdf8',
      wood: '#fffdf8', metal: '#1b1a19', leaf: '#fffdf8', trunk: '#fffdf8', lamp: '#f4d35e', blush: '#f28b82',
      mouth: '#7d2a2a',
      'hair-black': '#262321', 'hair-dark-brown': '#4a3226', 'hair-brown': '#86593a', 'hair-auburn': '#b0532f', 'hair-blonde': '#ecc878',
      'hair-grey': '#b0ada8', 'hair-white': '#f4f1ea', 'hair-pink': '#f08cb8', 'hair-blue': '#4f8fdc', 'hair-purple': '#8f63c2', sheen: '#7d746d',
    },
  },
  balloon: { roundness: 2 },
  type: { family: 'comic-hand', size: 15 },
};

/** The default house style: loose ink plus Ben-Day dots for shading and sky. */
const hybrid: StyleDef = {
  id: 'hybrid',
  extends: 'loose',
  description: 'Loose brush line plus Ben-Day dots for shading and sky in a small spot palette. No plate offset.',
  color: {
    palette: {
      skin: '#fdf1e4', sky1: '#f6b26b', sky2: '#ee8f84', sky3: '#a99bd0', hill: '#fffdf8', ground: '#c9c27f',
      leaf: '#7fb48a', wood: '#e2b383', blush: '#e86a6a', red: '#d1495b', denim: '#9db8d6', trunk: '#fffdf8',
    },
  },
  shading: { method: 'halftone' },
};

const retro: StyleDef = {
  id: 'retro',
  description: 'Firm outlines, six-ink flat palette on newsprint, Ben-Day dot shading, slight plate misregistration.',
  line: { weight: 2.5, wobble: 0.45 },
  color: {
    palette: {
      paper: '#f2e8cf', ink: '#2a1f1d', skin: '#f3c4a0', white: '#fbf5e6',
      'skin-light': '#f6d6b6', 'skin-fair': '#e3b592', 'skin-olive': '#c69a69', 'skin-tan': '#b17b49', 'skin-brown': '#975e38', 'skin-deep': '#75472e', teal: '#23877e', mustard: '#eaa83a',
      navy: '#2c3654', denim: '#46658a', brown: '#6a3d27', brown2: '#3a2a20', dark: '#2a1f1d', red: '#d2462f',
      sky1: '#f1b45c', sky2: '#e2694a', sky3: '#a9566c', sun: '#fbe8b0', hill: '#23877e', ground: '#8a9a5b',
      wood: '#c47a3c', metal: '#2c3654', leaf: '#2f6e5e', trunk: '#6a3d27', lamp: '#fbe8b0', blush: '#d2462f',
      mouth: '#6a1f1a',
      'hair-black': '#2e2422', 'hair-dark-brown': '#4a2f22', 'hair-brown': '#7a4a2c', 'hair-auburn': '#a8432a', 'hair-blonde': '#e8bf6a',
      'hair-grey': '#a59d92', 'hair-white': '#f3ecdc', 'hair-pink': '#e3789f', 'hair-blue': '#46658a', 'hair-purple': '#7d4f8f', sheen: '#7a6b5f',
    },
  },
  shading: { method: 'halftone' },
  print: { misregistration: [1.3, 0.9] },
  figure: { limbScale: 1.05 },
  balloon: { roundness: 3.2 },
  type: { family: 'comic-rounded', size: 15 },
};

const bold: StyleDef = {
  id: 'bold',
  description: 'Thick even outline, chunky limbs, big white eyes, saturated flat colour, no shading at all.',
  line: { weight: 3.4, wobble: 0 },
  color: {
    palette: {
      paper: '#ffffff', ink: '#161616', skin: '#ffcf9e', white: '#ffffff',
      'skin-light': '#ffe0c2', 'skin-fair': '#ecbd8d', 'skin-olive': '#cf9d66', 'skin-tan': '#b77c43', 'skin-brown': '#9c5d32', 'skin-deep': '#774428', teal: '#00b3a7', mustard: '#ffbe0b',
      navy: '#22315e', denim: '#3a86ff', brown: '#7a3e1d', brown2: '#4a2c1a', dark: '#161616', red: '#ef3e36',
      sky1: '#ff9e4f', sky2: '#ff5e78', sky3: '#6a4c93', sun: '#ffe066', hill: '#7c4dab', ground: '#3f8f5a',
      wood: '#d0763a', metal: '#22315e', leaf: '#2f9e6a', trunk: '#7a3e1d', lamp: '#ffe066', blush: '#ff8fa3',
      mouth: '#6b1d2a',
      'hair-black': '#232025', 'hair-dark-brown': '#4a2c1a', 'hair-brown': '#7a3e1d', 'hair-auburn': '#b8442a', 'hair-blonde': '#ffd166',
      'hair-grey': '#a8a8a8', 'hair-white': '#f2f2f2', 'hair-pink': '#ff70a6', 'hair-blue': '#3a86ff', 'hair-purple': '#8e44ad', sheen: '#77737c',
    },
  },
  figure: { limbScale: 1.3 },
  face: { eyes: 'oval' },
  balloon: { roundness: 4.5 },
  type: { family: 'comic-rounded', weight: 800, size: 15 },
};

const clean: StyleDef = {
  id: 'clean',
  description: 'Ligne claire: thin even outline everywhere (figures and background), calm flat colour, no shading.',
};

export const builtinStyles: Record<string, StyleDef> = { hybrid, loose, retro, bold, clean };
export const DEFAULT_STYLE = 'hybrid';
