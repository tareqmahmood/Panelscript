/**
 * noir: a style pack. Mono ink with crushed blacks (the palette is chosen dark, so the mono
 * mapping lands most roles near ink while skin stays light enough for faces to read), heavy
 * brush line, rain streaks for shading and skies, white balloons, and typewriter captions:
 * paper boxes, lower case, every glyph in a fixed cell.
 */
import type { Pack } from '../types.ts';

export const noir: Pack = {
  id: 'noir',
  version: '1',
  description: 'Film noir: mono with heavy blacks, rain-streak screens instead of dots, typewriter captions; rainy night settings.',
  styles: {
    noir: {
      extends: 'bold',
      description: 'Film noir: heavy ink, mono with crushed blacks, rain-streak screens, typewriter captions.',
      line: { tool: 'brush', weight: 3, contrast: 0.9, taper: 0.3, wobble: 0.5 },
      color: {
        mode: 'mono',
        palette: {
          paper: '#f2efe8', ink: '#0e0e10', white: '#f2efe8',
          // faces stay in the light: skin roles map to light-to-mid greys
          skin: '#efe4da', 'skin-light': '#f3e9df', 'skin-fair': '#eadbcc', 'skin-olive': '#d7c4ac', 'skin-tan': '#cdb39b', 'skin-brown': '#b39a85', 'skin-deep': '#a08876',
          // everything else falls toward the dark
          teal: '#3c4446', mustard: '#6e6a60', navy: '#17181b', denim: '#2a2d33', brown: '#2a2421', brown2: '#1a1716', dark: '#0e0e10', red: '#4a3a3a',
          sky1: '#2b2e35', sky2: '#24272d', sky3: '#1d1f24', sun: '#d8d4cc', hill: '#1c1d20', ground: '#2a2b2e',
          wood: '#3a3532', metal: '#24262b', leaf: '#33373a', trunk: '#1c1a19', lamp: '#f4f0e0', blush: '#cfc3b8', mouth: '#1a1414',
          'hair-black': '#121214', 'hair-dark-brown': '#1d1a19', 'hair-brown': '#2e2826', 'hair-auburn': '#3a302d', 'hair-blonde': '#9a958c',
          'hair-grey': '#7d7a75', 'hair-white': '#e6e2da', 'hair-pink': '#8a7f80', 'hair-blue': '#4a4f58', 'hair-purple': '#4a4450', sheen: '#8c8780',
        },
      },
      shading: { method: 'halftone', screen: 'rain', spacing: 4.2, fillSpacing: 4.4, darken: 0.55, start: 0.3, levels: 5 },
      figure: { limbScale: 1.15 },
      face: { eyes: 'dot' },
      balloon: { roundness: 2.4, fill: 'white', tail: 'straight' },
      type: { family: 'comic-clean', weight: 700, size: 15 },
      caption: { fill: 'paper', case: 'as-written', pitch: 0.62 },
      panel: { border: 2.4, gutter: 14 },
    },
  },
  settings: {
    'rainy street': 'street, night',
    'back alley': 'street, night',
    'detective office': 'office, night',
    stakeout: 'street, night',
  },
};
