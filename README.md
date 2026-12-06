# Panelscript

**Claude does the pencils. Panelscript inks and letters.**

Comics written as code. A zero-dependency TypeScript library that turns a short,
screenplay-like `.panel` script into a finished SVG comic strip.

![Sunday Scaries](docs/img/sunday-scaries.png)

```
title: Sunday Scaries

character mia: short, round glasses, messy bun, palette teal
character rex: tall, scruffy beard, hoodie, palette mustard

panel wide: park bench, dusk
  mia (sitting, slumped, tired 0.8): "Another Monday."
  rex (sitting, pointing at mia, smug): "It's Sunday."

panel close-up: mia (horrified 0.6, amused 0.4)

panel medium: park bench, dusk
  mia (standing, arms raised, joyful): "I GET A WHOLE EXTRA DAY?!"
  caption: "Reader, she did not."
```

You write who is there, what they say and how they feel. Panelscript works out the
rest: staging, seating, who faces whom, camera framing, balloon placement and tails.

![All Green](docs/img/all-green.png)

## What's in it

- **Script** – forgiving parser; mistakes come back as `line:col` with a suggested fix
  (`'sittin'` → did you mean `'sitting'`?).
- **Pencils** – rigged characters that turn (8 views plus head turn), composable poses,
  blended emotions, settings and a camera (wide, medium, close-up, low/high angle).
- **Inker** – a library of styles as data (hybrid, loose, retro, bold, clean); scripts can
  extend them. Restrokes any SVG in the house style: wobble, palette snap, halftone dots.
- **Letterer** – speech, thought, whisper, shout, captions and SFX, lettered as paths in
  Comic Neue; balloons never cover faces and tails point at the speaker.

## Status

Early and moving fast; not on npm yet. See `examples/` for scripts.

```
npm ci            # install dev tools (install scripts disabled)
npm test
npm run render    # examples/*.panel -> out/examples/*.svg and .png
```

```ts
import { renderScript } from './src/index.ts';
const { svg, diagnostics } = renderScript(text);
```

## License

MIT. The bundled Comic Neue font is under the SIL Open Font License 1.1.
