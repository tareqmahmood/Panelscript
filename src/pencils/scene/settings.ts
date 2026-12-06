/**
 * Setting text -> a parametric backdrop description. `park bench, dusk` becomes
 * { place: park, time: dusk, pieces: hills, ground, lamp, tree, bench }. Unknown words become
 * warnings and are skipped, so a script never fails because of its scenery.
 */
import { activeOverlay } from '../overlay.ts';

export type Place =
  | 'park' | 'office' | 'kitchen' | 'garage' | 'street' | 'room' | 'bedroom' | 'cafe' | 'server-room' | 'classroom'
  | 'outdoors' | 'none';
export type TimeOfDay = 'dawn' | 'morning' | 'day' | 'dusk' | 'night';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type PieceName =
  | 'sky' | 'sun' | 'moon' | 'hills' | 'ground' | 'bench' | 'lamp' | 'tree' | 'wall' | 'floor' | 'window'
  | 'desk' | 'fridge' | 'counter' | 'shelf' | 'bike' | 'garage-door' | 'houses' | 'kerb'
  | 'bed' | 'nightstand' | 'poster' | 'pendant' | 'menu' | 'espresso' | 'rack' | 'chalkboard' | 'whiteboard' | 'clock'
  | 'bookcase' | 'plant';

/** Places with walls and a floor (drawn by the interior set builder). */
export const INDOOR_PLACES: readonly Place[] = ['office', 'kitchen', 'garage', 'room', 'bedroom', 'cafe', 'server-room', 'classroom'];

/** How sitters are supported: a fixed seat range (bench), a seat made per sitter, or a kerb. */
export interface SeatRule {
  kind: 'bench' | 'chair' | 'side-chair' | 'stool' | 'kerb' | 'crate';
  height: number;
  /** For a fixed seat: the world x range a sitter's pelvis may occupy. */
  range?: [number, number];
}

export interface Setting {
  /** Normalised text, used to recognise the same place across panels. */
  key: string;
  /** Like key without the time of day: the same room at night is the same stage. */
  room: string;
  /** True when the text named a time of day (otherwise `time` is the default, day). */
  timeGiven: boolean;
  text: string;
  place: Place;
  indoor: boolean;
  time: TimeOfDay;
  season?: Season;
  pieces: PieceName[];
  seat: SeatRule;
  warnings: string[];
}

export const PLACES: Record<string, { place: Place; pieces: PieceName[] }> = {
  park: { place: 'park', pieces: ['hills', 'ground', 'lamp', 'tree'] },
  garden: { place: 'park', pieces: ['hills', 'ground', 'tree'] },
  outdoors: { place: 'outdoors', pieces: ['hills', 'ground'] },
  outside: { place: 'outdoors', pieces: ['hills', 'ground'] },
  field: { place: 'outdoors', pieces: ['hills', 'ground'] },
  office: { place: 'office', pieces: ['wall', 'floor', 'window', 'desk', 'plant'] },
  'open office': { place: 'office', pieces: ['wall', 'floor', 'window', 'desk', 'plant', 'whiteboard'] },
  'meeting room': { place: 'office', pieces: ['wall', 'floor', 'window', 'whiteboard', 'clock'] },
  'conference room': { place: 'office', pieces: ['wall', 'floor', 'window', 'whiteboard', 'clock'] },
  'server room': { place: 'server-room', pieces: ['wall', 'floor', 'rack'] },
  'data center': { place: 'server-room', pieces: ['wall', 'floor', 'rack'] },
  'data centre': { place: 'server-room', pieces: ['wall', 'floor', 'rack'] },
  datacenter: { place: 'server-room', pieces: ['wall', 'floor', 'rack'] },
  'server farm': { place: 'server-room', pieces: ['wall', 'floor', 'rack'] },
  cafe: { place: 'cafe', pieces: ['wall', 'floor', 'window', 'espresso', 'menu', 'pendant', 'plant'] },
  'coffee shop': { place: 'cafe', pieces: ['wall', 'floor', 'window', 'espresso', 'menu', 'pendant', 'plant'] },
  coffeeshop: { place: 'cafe', pieces: ['wall', 'floor', 'window', 'espresso', 'menu', 'pendant', 'plant'] },
  classroom: { place: 'classroom', pieces: ['wall', 'floor', 'window', 'chalkboard', 'clock'] },
  'lecture hall': { place: 'classroom', pieces: ['wall', 'floor', 'chalkboard', 'clock'] },
  'lecture theatre': { place: 'classroom', pieces: ['wall', 'floor', 'chalkboard', 'clock'] },
  'seminar room': { place: 'classroom', pieces: ['wall', 'floor', 'window', 'whiteboard', 'clock'] },
  school: { place: 'classroom', pieces: ['wall', 'floor', 'window', 'chalkboard', 'clock'] },
  library: { place: 'room', pieces: ['wall', 'floor', 'window', 'bookcase'] },
  study: { place: 'room', pieces: ['wall', 'floor', 'window', 'bookcase'] },
  kitchen: { place: 'kitchen', pieces: ['wall', 'floor', 'window', 'fridge', 'counter', 'pendant'] },
  garage: { place: 'garage', pieces: ['wall', 'floor', 'shelf', 'bike', 'garage-door'] },
  street: { place: 'street', pieces: ['houses', 'kerb', 'tree'] },
  road: { place: 'street', pieces: ['houses', 'kerb'] },
  suburban: { place: 'street', pieces: ['houses', 'kerb', 'tree'] },
  suburbs: { place: 'street', pieces: ['houses', 'kerb', 'tree'] },
  neighbourhood: { place: 'street', pieces: ['houses', 'kerb', 'tree'] },
  neighborhood: { place: 'street', pieces: ['houses', 'kerb', 'tree'] },
  room: { place: 'room', pieces: ['wall', 'floor', 'window'] },
  bedroom: { place: 'bedroom', pieces: ['wall', 'floor', 'window', 'bed', 'nightstand', 'poster'] },
  'living room': { place: 'room', pieces: ['wall', 'floor', 'window', 'bookcase', 'plant'] },
  home: { place: 'room', pieces: ['wall', 'floor', 'window'] },
};

export const PIECE_WORDS: Record<string, PieceName> = {
  bench: 'bench', lamp: 'lamp', lamppost: 'lamp', 'lamp post': 'lamp', streetlight: 'lamp', tree: 'tree', trees: 'tree',
  desk: 'desk', window: 'window', fridge: 'fridge', counter: 'counter', shelf: 'shelf', shelves: 'shelf', bike: 'bike',
  bicycle: 'bike', hills: 'hills', hill: 'hills', houses: 'houses', house: 'houses', kerb: 'kerb', curb: 'kerb',
  pavement: 'kerb', sidewalk: 'kerb', sun: 'sun', moon: 'moon', grass: 'ground',
  bed: 'bed', nightstand: 'nightstand', 'bedside table': 'nightstand', poster: 'poster', pendant: 'pendant',
  'pendant lamp': 'pendant', menu: 'menu', 'menu board': 'menu', espresso: 'espresso', 'coffee machine': 'espresso',
  'espresso machine': 'espresso', rack: 'rack', racks: 'rack', 'server rack': 'rack', 'server racks': 'rack', servers: 'rack',
  server: 'rack', chalkboard: 'chalkboard', blackboard: 'chalkboard', whiteboard: 'whiteboard', clock: 'clock',
  bookcase: 'bookcase', bookshelf: 'bookcase', books: 'bookcase', plant: 'plant', plants: 'plant',
};

export const TIMES: Record<string, TimeOfDay> = {
  dawn: 'dawn', sunrise: 'dawn', morning: 'morning', day: 'day', daytime: 'day', noon: 'day', midday: 'day',
  afternoon: 'day', dusk: 'dusk', sunset: 'dusk', evening: 'dusk', twilight: 'dusk', night: 'night', midnight: 'night',
  'late night': 'night', nighttime: 'night',
};
export const SEASONS: Record<string, Season> = { spring: 'spring', summer: 'summer', autumn: 'autumn', fall: 'autumn', winter: 'winter' };
const FILLER = new Set(['a', 'an', 'the', 'at', 'in', 'on', 'of', 'with', 'near', 'by', 'late', 'early', 'old', 'small', 'big', 'quiet']);

export const SETTING_WORDS: readonly string[] = [...Object.keys(PLACES), ...Object.keys(PIECE_WORDS), ...Object.keys(TIMES), ...Object.keys(SEASONS)];

const EMPTY: Setting = { key: '', room: '', timeGiven: false, text: '', place: 'none', indoor: false, time: 'day', pieces: [], seat: { kind: 'crate', height: 34 }, warnings: [] };

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Replace comma items that are pack setting phrases with their built-in words (`war room` -> `meeting room, whiteboard`). */
export function expandSetting(text: string, aliases: Readonly<Record<string, string>> | undefined): string {
  if (!aliases || !Object.keys(aliases).length) return text;
  return text
    .split(',')
    .map((item) => {
      const hit = aliases[norm(item)];
      return hit ?? item;
    })
    .join(',');
}

/** Parse a panel's setting text. Never throws; unknown words are listed in `warnings`. */
export function parseSetting(text: string | undefined): Setting {
  const raw = (text ?? '').trim();
  if (!raw) return { ...EMPTY, pieces: [], warnings: [] };
  const words = expandSetting(raw, activeOverlay()?.settings).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[\s,;]+/).filter(Boolean).map((w) => w.replace(/[^a-z0-9-]/g, '')).filter(Boolean);
  let place = 'none' as Place;
  const pieces = new Set<PieceName>();
  let time: TimeOfDay | undefined;
  let season: Season | undefined;
  const warnings: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const two = i + 1 < words.length ? `${words[i]} ${words[i + 1]}` : '';
    const w = words[i]!;
    const hit = (k: string): boolean => {
      const p = PLACES[k];
      if (p) {
        if (place === 'none' || place === 'outdoors') place = p.place;
        for (const x of p.pieces) pieces.add(x);
        return true;
      }
      const pc = PIECE_WORDS[k];
      if (pc) {
        pieces.add(pc);
        return true;
      }
      const t = TIMES[k];
      if (t) {
        time = t;
        return true;
      }
      const s = SEASONS[k];
      if (s) {
        season = s;
        return true;
      }
      return false;
    };
    if (two && hit(two)) {
      i++;
      continue;
    }
    if (hit(w) || FILLER.has(w)) continue;
    warnings.push(`setting word '${w}' isn't drawn yet; skipped (known: ${SETTING_WORDS.filter((x) => !x.includes(' ')).slice(0, 18).join(', ')}, ...)`);
  }
  if (place === 'none' && pieces.size) {
    const outdoorish = ['bench', 'lamp', 'tree', 'hills', 'houses', 'kerb'].some((p) => pieces.has(p as PieceName));
    place = outdoorish ? 'outdoors' : 'room';
  }
  const indoor = INDOOR_PLACES.includes(place);
  if (indoor) {
    pieces.add('wall');
    pieces.add('floor');
  } else if (place !== 'none') {
    pieces.add('sky');
    if (!pieces.has('kerb')) pieces.add('ground');
  } else if (time) {
    pieces.add('sky');
  }
  const t: TimeOfDay = time ?? (season === 'summer' ? 'day' : 'day');
  if (!indoor && place !== 'none') {
    if (t === 'night') pieces.add('moon');
    else if (!pieces.has('houses') || t !== 'day') pieces.add('sun');
  }
  const seat: SeatRule = pieces.has('bench')
    ? { kind: 'bench', height: 40, range: [-86, 86] }
    : place === 'office' || place === 'server-room'
      ? { kind: 'chair', height: 40 }
      : place === 'room' || place === 'bedroom' || place === 'cafe' || place === 'classroom'
        ? { kind: 'side-chair', height: 40 }
      : place === 'kitchen'
        ? { kind: 'stool', height: 44 }
        : place === 'street'
          ? { kind: 'kerb', height: 12 }
          : { kind: 'crate', height: 34 };
  return {
    key: [place, [...pieces].sort().join('+'), t, season ?? ''].join('|'),
    room: [place, [...pieces].filter((p) => p !== 'sun' && p !== 'moon').sort().join('+'), season ?? ''].join('|'),
    timeGiven: time !== undefined,
    text: raw,
    place,
    indoor,
    time: t,
    season,
    pieces: [...pieces],
    seat,
    warnings,
  };
}
