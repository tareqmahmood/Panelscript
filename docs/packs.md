# Packs

A pack is vocabulary a script can load: styles, characters, poses, emotions, props, setting
words and animal coats. It is **plain data** (a JSON-compatible object, no functions), so it can
live in a `.ts` module, a `.json` file, or be built at runtime. Packs work in the browser: built-in
packs are bundled modules, and the library never reads files or the network.

```
use: office, pets
```

`use:` goes at the top of a script, before the definitions. Pack names resolve only when the
pack is used. Without `use: office`, `presenting` is an error with a hint:
`pack 'office' has pose 'presenting': add 'use: office' at the top of the script`. A misspelt
pack name gets a did-you-mean (`use: offce` → `did you mean 'office'?`).

## Built-in packs

| pack | provides | example |
|---|---|---|
| `office` | props `whiteboard-marker`, `sticky-wall`, `coffee-machine`; poses `presenting`, `on phone` (hand at the ear; `holding phone` puts the phone there); emotions `deadpan`, `burnt-out`; settings `war room`, `standup`, `break room`, `all hands` | `test/fixtures/quick-sync.panel` |
| `pets` | coats `siamese`, `bengal`, `russian-blue`, `cow`, `dalmatian`; cats `mochi`, `biscuit`, `void`, `moo`; dogs `byte`, `pixel` | `test/fixtures/code-review.panel` |
| `noir` | style `noir` (extends bold: mono, heavy blacks, rain-streak screen instead of dots, typewriter-spaced lower-case captions on paper); settings `rainy street`, `back alley`, `detective office`, `stakeout` | `test/fixtures/the-last-commit.panel` |

Pack characters can be used without a `character` line (`mochi (loaf, smug)`). A script
`character mochi: ...` line builds on the pack's look; its words come after the pack's.

Dogs are core, not part of `pets`: `character rufus: dog, golden` (`dog`, `puppy`, `pup`).
They're drawn on the cat rig with a longer muzzle, hanging ears, a dark nose and no whiskers,
and they take the same pose names as cats. `pets` coats work on dogs too, and dogs keep brown eyes.

## Format

```ts
import type { Pack } from './dist/panelscript.js';  // not on npm yet: build from source

export const myPack: Pack = {
  id: 'devrel',                       // lowercase; what `use:` names
  description: 'Conference life',
  version: '1',
  styles: {                           // StyleDef, as a script `style` block (data-model.md §1)
    keynote: { extends: 'clean', color: { palette: { teal: '#5b3cc4' } } },
  },
  characters: {                       // shorthand words, exactly as a script writes them
    'dev-dan': 'tall, skin tan, buzz cut, hoodie, palette teal',
    sparky: { look: 'robot, small, palette teal', fields: { eyes: 'visor' } },
  },
  poses: {                            // the engine's PoseDef (src/pencils/poses.ts)
    dabbing: { layer: 'gesture', limbs: { 'forelimb.primary': { screen: { upper: 150, lower: 170 } } } },
  },
  emotions: {                         // a mix of emotions, then face values on top
    'ship-it': { mix: { joyful: 0.6, smug: 0.4 }, face: { blush: 0.3 } },
  },
  props: {                            // SVG facing right; height in head heights; grip in viewBox units
    lanyard: { svg: '<svg viewBox="0 0 20 60">...</svg>', height: 0.5, grip: [10, 4] },
  },
  settings: { 'expo hall': 'lecture hall, evening' }, // phrase -> built-in setting words
  coats: { merle: { fur: 'hair-grey', pattern: 'spotted', marks: 'hair-black' } },
};
```

- **Styles** may `extends` a built-in or another style in the same pack.
- **Poses** and **emotions** use the same channels and ranges as script `pose:` and
  `emotion:` blocks (data-model.md §4). Pose `reach.at` adds `'ear'`. Pack poses apply to people
  and robots; cats and dogs use their own poses.
- **Coats** set `fur`, `pattern` (`plain`, `tabby`, `calico`, `tuxedo`, `points`, `spotted`),
  `marks`, `patches` and `eyes` as palette roles, so every style colours them its own way.
- **Settings** expand a phrase into built-in setting words before the setting is parsed, so
  `panel wide: war room, night` works.

## API

```ts
import { renderScript, validatePack, BUILTIN_PACKS } from './dist/panelscript.js';  // not on npm yet: build from source

const { issues } = validatePack(myPack);          // [] when valid; else { field, message, fix }
const r = renderScript(text, { packs: [myPack] }); // the script still opts in with `use: devrel`
parse(text, { packs: [myPack] });                  // the parser resolves names the same way
```

Packs passed in options sit beside the built-ins and are loaded only when a script `use:`s them.
A render is pure: pack poses, emotions and coats are visible only inside that render, and
nothing leaks into the next.

## Validation

Packs are checked with the same rules as scripts, and results are cached per pack object:

- style values via the style resolver (ranges, enums, `extends`);
- prop SVG through the same SVG reader as Claude-drawn props;
- pose channels, angle ranges, hands, reach targets;
- emotion mixes, which must resolve with no cycles, and face value ranges;
- character words, where any word the shorthand can't draw is an error rather than a warning;
- setting words;
- names that clash with a built-in (pose, emotion, view, prop, style, cast id, keyword, coat or
  setting word).

| code | when |
|---|---|
| `E-UNKNOWN-PACK` | `use:` names no built-in or passed pack (did-you-mean, or how to pass one) |
| `E-PACK-INVALID` | the pack fails validation: first issue shown, plus a count of the rest |
| `W-PACK-CONFLICT` | two used packs define the same name; the later one wins |
| `W-DUPLICATE-PACK` | the same pack is used twice |
| `W-OVERRIDES-PACK` | the script defines a name a used pack also has; the script wins |

## Gallery sheets

`npm run gallery [name ...]` writes proof sheets to `out/gallery/<name>.svg` and `.png`. You get
one per built-in style and one per built-in pack, plus a full style sheet for each style a pack
ships (`noir-style`). Every cell is labelled: cast, emotions, poses, props, lettering, cats and
robots for styles; characters, coats, poses (front and profile), emotions, props and settings for
packs. The sheets are for looking, not shipped and not checked automatically.
