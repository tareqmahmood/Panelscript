/**
 * office: the props, poses and faces of office life. Props are plain SVG facing right, like the
 * built-ins; poses are the engine's PoseDef data; emotions are a mix plus face values.
 */
import type { Pack } from '../types.ts';

export const office: Pack = {
  id: 'office',
  version: '1',
  description: 'Office life: a whiteboard marker, a sticky-note wall and a coffee machine; presenting and on-phone poses; deadpan and burnt-out faces; meeting-room settings.',
  props: {
    'whiteboard-marker': {
      description: 'a fat whiteboard marker, cap on; held mid-barrel',
      height: 0.48,
      grip: [20, 58],
      svg: `<svg viewBox="0 0 40 100">
  <rect x="9" y="2" width="22" height="30" rx="5" fill="#2c2f36"/>
  <rect x="7" y="28" width="26" height="66" rx="6" fill="#ffffff"/>
  <rect x="7" y="44" width="26" height="14" fill="#c8553d"/>
  <path d="M14 94 H26 L24 99 H16 Z" fill="#2c2f36"/>
</svg>`,
    },
    'sticky-wall': {
      description: 'a board on legs, covered in sticky notes: the retro wall; stands on the floor',
      height: 2.1,
      grip: [80, 120],
      svg: `<svg viewBox="0 0 160 200">
  <path d="M26 150 L18 198 M134 150 L142 198" fill="none" stroke="#5a4030" stroke-width="6"/>
  <rect x="6" y="4" width="148" height="150" rx="3" fill="#b9814f"/>
  <rect x="13" y="11" width="134" height="136" fill="#f3ead8"/>
  <path d="M80 14 V144" fill="none" stroke="#5a4030" stroke-width="2"/>
  <rect x="20" y="18" width="24" height="22" fill="#dcae52"/>
  <rect x="50" y="20" width="24" height="22" fill="#ec7fb0"/>
  <rect x="88" y="18" width="24" height="22" fill="#4a9a94"/>
  <rect x="117" y="21" width="24" height="22" fill="#dcae52"/>
  <rect x="22" y="50" width="24" height="22" fill="#4a9a94"/>
  <rect x="52" y="48" width="24" height="22" fill="#dcae52"/>
  <rect x="90" y="50" width="24" height="22" fill="#ec7fb0"/>
  <rect x="118" y="52" width="24" height="22" fill="#dcae52"/>
  <rect x="19" y="82" width="24" height="22" fill="#ec7fb0"/>
  <rect x="49" y="80" width="24" height="22" fill="#dcae52"/>
  <rect x="87" y="84" width="24" height="22" fill="#dcae52"/>
  <rect x="116" y="82" width="24" height="22" fill="#4a9a94"/>
  <rect x="24" y="114" width="24" height="22" fill="#dcae52"/>
  <rect x="91" y="116" width="24" height="22" fill="#ec7fb0"/>
</svg>`,
    },
    'coffee-machine': {
      description: 'an office bean-to-cup coffee machine with a cup under the spout; stands on a counter or table',
      height: 1.05,
      grip: [50, 70],
      svg: `<svg viewBox="0 0 100 120">
  <rect x="10" y="4" width="80" height="112" rx="6" fill="#2c2f36"/>
  <rect x="18" y="12" width="64" height="26" rx="3" fill="#9db8d6"/>
  <path d="M24 22 H52 M24 29 H44" fill="none" stroke="#ffffff" stroke-width="3"/>
  <circle cx="70" cy="25" r="4" fill="#c8553d"/>
  <rect x="18" y="46" width="64" height="58" rx="3" fill="#4d5566"/>
  <rect x="40" y="46" width="20" height="12" fill="#a9a7a3"/>
  <rect x="38" y="78" width="24" height="24" rx="3" fill="#ffffff"/>
  <rect x="18" y="102" width="64" height="8" fill="#a9a7a3"/>
</svg>`,
    },
  },
  poses: {
    // the near arm sweeps out to the side, open palm toward the board; a little lean back
    presenting: {
      layer: 'gesture',
      limbs: {
        'forelimb.primary': {
          screen: { upper: 72, lower: 96 },
          side: { near: { upper: 64, lower: 84 }, far: { upper: 64, lower: 84 } },
          hand: 'open',
        },
      },
      add: { 'spine.lean': -3, 'head.roll': -3 },
    },
    // a hand at the ear, head tipped toward it; holding a phone puts it in that hand
    'on phone': {
      layer: 'gesture',
      limbs: { 'forelimb.primary': { reach: { at: 'ear', pole: [0.55, 1, -0.1] }, hand: 'fist' } },
      add: { 'head.roll': 7, 'head.pitch': 3 },
    },
  },
  emotions: {
    // nothing moves: level brows, half lids, straight at you, mouth a flat line
    deadpan: { face: { brow: 0, browH: -0.1, lid: 0.5, wide: 0, happy: 0, px: 0, py: 0, mc: 0, mo: 0, skew: 0, blush: 0, mw: -0.05 } },
    // past tired: lids nearly shut, gaze on the floor, a wobbly frown, a bead of sweat
    'burnt-out': { mix: { tired: 0.75, sad: 0.25 }, face: { lid: 0.3, py: 0.7, browH: -0.5, mc: -0.4, wob: 0.45, sweat: 0.3, blush: 0 } },
  },
  settings: {
    'war room': 'meeting room, whiteboard, clock',
    standup: 'open office',
    'break room': 'kitchen',
    'all hands': 'lecture hall',
  },
};
