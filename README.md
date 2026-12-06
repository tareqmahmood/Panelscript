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
[script](examples/whos-working.panel)

![All Green](docs/img/all-green.png)
[script](examples/all-green.panel)

More in [`examples/`](examples/).

## Built in

### Cast
Eleven people ready to use by id (`mia (waving)`), plus cats, dogs and robots from a few words
(`character pip: cat, ginger tabby`); see [docs/cast.md](docs/cast.md).

![The built-in cast](docs/img/cast.png)

### Characters turn
Eight views plus a head turn, from the same character spec.

![Mia in all eight views and a head turn](docs/img/turnaround.png)

### Expressions
Fourteen emotions that blend by weight (`horrified 0.6, amused 0.4`).

![Head close-ups of the built-in emotions](docs/img/expressions.png)

### Poses
Body poses and gestures that combine (`sitting, slumped`, `standing, pointing at rex`).

![The built-in poses](docs/img/poses.png)

### Styles
One panel in each built-in style, plus `noir` from the noir pack.

![One panel in every style](docs/img/styles.png)

### Props
Twelve built-in props. A prop Claude draws as plain SVG goes through the Inker, which restrokes it
and snaps it to the style's palette.

![The built-in props and a drawn prop before and after inking](docs/img/props.png)

### Settings
A place and a time of day (`kitchen, night`); the set, sky and light follow.

![Six settings](docs/img/settings.png)

`npm run readme:images` regenerates these.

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

## Use it

Not on npm yet: build from source. The easiest way to try it is the
[playground](https://tareqmahmood.github.io/Panelscript/).

```
git clone https://github.com/tareqmahmood/Panelscript.git
cd Panelscript
npm ci            # dev tools only; install scripts are disabled
npm run build     # dist/panelscript.js (library) and bin/panelscript.js (CLI)
```

```ts
import { renderScript } from './dist/panelscript.js';
const { svg, diagnostics, warnings } = renderScript(text, { style: 'retro' });
```

Zero runtime dependencies; runs in browsers and Node 20+. The CLI:

```
node bin/panelscript.js render strip.panel -o strip.svg [--style retro]   # write the SVG
node bin/panelscript.js check strip.panel                                 # diagnostics only
```

Diagnostics print as `file:line:col severity CODE: message (fix: ...)`, and the exit code is 1 when
the script has errors.

## Using with Claude Code

The repo includes a Claude Code skill in [`skill/panelscript/`](skill/panelscript/): `SKILL.md`
(the syntax, how to write a strip that lands, how to draw props, and the render, look, fix loop)
and `reference.md` (every built-in word, generated from the source). To install it, copy the
folder into your skills directory:

```
cp -r skill/panelscript ~/.claude/skills/              # for you, everywhere
cp -r skill/panelscript /path/to/project/.claude/skills/  # for one project
```

Then ask Claude for a comic. The skill teaches it to:
- write 3 or 4 panels: setup, turn, then the punchline in the last panel, with 12 words or
  fewer per balloon and 2 balloons or fewer per panel;
- let a pose or an expression land the joke, and vary the shots (wide, medium, close-up);
- cast diversely, share the roles fairly and avoid stereotypes;
- draw new props as simple SVG (closed shapes, a `viewBox`, no text) with `height`, `grip` and
  an optional side view;
- render with the CLI, convert the SVG to PNG and look at it, then check that balloons are off
  faces, tails point at speakers, the reading order is right, nothing is clipped, and the joke
  reads from the picture. Then fix it (reorder lines, change the shot, shorten text, set a
  facing) and render again.

## Development

```
npm ci            # install dev tools (install scripts disabled)
npm test
npm run render    # examples/*.panel -> out/examples/*.svg and .png
npm run build     # dist/ (library + .d.ts) and bin/panelscript.js
```

Releases are published from GitHub Actions only (npm trusted publishing with provenance); see
[CHANGELOG.md](CHANGELOG.md).

## License

MIT. The bundled Comic Neue font (lettered as paths) is under the SIL Open Font License 1.1,
included as `src/letterer/fonts/OFL.txt`.
