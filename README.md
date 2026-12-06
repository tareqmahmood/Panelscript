# Panelscript

**Claude does the pencils. Panelscript inks and letters.**

Comics written as code. A zero-dependency TypeScript library that turns a short,
screenplay-like `.panel` script into a finished SVG comic strip.

![Absolutely Right](docs/img/absolutely-right.png)

```
title: Absolutely Right

character amara: tall, skin deep, afro, palette red
character rex: tall, scruffy beard, hoodie, palette mustard

panel wide: office
  amara (standing, pointing at rex, annoyed): "Your fix broke the build."
  rex (sitting, joyful): "You're absolutely right! Great catch!"

panel wide: office
  amara (standing, arms crossed, worried 0.5, annoyed 0.5): "Wait. It was my commit."
  rex (sitting, arms raised, joyful): "You're absolutely right! Great catch!"

panel close-up: amara (annoyed 0.6, worried 0.4): "Rex... are you a chatbot?"

panel close-up: rex (joyful): "You're absolutely right!"
```

You write who is there, what they say and how they feel. Panelscript works out the
rest: staging, seating, who faces whom, camera framing, balloon placement and tails.

![Who's Working](docs/img/whos-working.png)
[script](examples/take-your-kid.panel)

![All Green](docs/img/all-green.png)
[script](examples/all-green.panel)

More in [`examples/`](examples/).

## Try it

**[Open the playground](https://tareqmahmood.github.io/Panelscript/)**: edit a script and watch the
strip redraw, switch styles, load the examples, and share a link (the script travels in the URL)
or download SVG/PNG. Everything runs in your browser. Locally: `npm run dev`.

## What's in it

- **Script** – forgiving parser; mistakes come back as `line:col` with a suggested fix
  (`'sittin'` → did you mean `'sitting'`?).
- **Pencils** – rigged characters that turn (8 views plus head turn), composable poses,
  blended emotions, settings and a camera (wide, medium, close-up, low/high angle).
- **Inker** – a library of styles as data (hybrid, loose, retro, bold, clean); scripts can
  extend them. Restrokes any SVG in the house style: wobble, palette snap, halftone dots.
- **Letterer** – speech, thought, whisper, shout, captions and SFX, lettered as paths in
  Comic Neue; balloons never cover faces and tails point at the speaker.
- **Packs** – vocabulary as data (`use: office`): styles, characters, poses, emotions, props; see [docs/packs.md](docs/packs.md).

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
