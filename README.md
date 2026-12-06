# Panelscript

**Claude does the pencils. Panelscript inks and letters.**

Comics written as code. A zero-dependency TypeScript library that turns a short,
screenplay-like `.panel` script into a finished SVG comic strip.

## Using with Claude Code

Paste this into a Claude Code session:

```
Set up Panelscript, a comic-strip library: if ~/.panelscript doesn't exist, clone
https://github.com/tareqmahmood/Panelscript.git there, then run `npm ci && npm run build` in it.
Copy ~/.panelscript/skill/panelscript to ~/.claude/skills/panelscript. Read that SKILL.md and
follow it to write a 3-4 panel comic strip about: <your topic>. Render it, look at the PNG,
and fix it until the joke reads from the picture. Save the .panel and the PNG here.
```

After that, the skill is installed for every session: just ask for a comic. It teaches Claude
the script syntax and the built-in vocabulary ([reference.md](skill/panelscript/reference.md)),
how to write a strip that lands (setup, turn, punchline; short balloons; a diverse cast), how to
draw new props as SVG, and the render, look, fix loop.

To install the skill by hand instead: `cp -r skill/panelscript ~/.claude/skills/` from a clone
built with `npm ci && npm run build`, kept at `~/.panelscript`.

## Examples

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

![Typing the Absolutely Right script into the playground: each Render redraws the strip, a typo shows an error with a did-you-mean fix, and the comic ends on its punchline](docs/img/demo.gif)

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

### Formats
<img src="docs/img/format-mobile.png" width="360" align="right" alt="Absolutely Right in the mobile format: four panels in one 4:5 image">

One script, laid out for where it's posted: `format: mobile` in the script, or
`--format` / `{ format }`.

- `strip` – one row, 1200 wide (the default)
- `vertical` – one column of 4:5 panels, 1080 wide: feeds, LinkedIn, webtoon-style scrolling
- `square` – a grid in 1080 × 1080: X and Instagram posts
- `mobile` – the whole comic in one 1080 × 1350 (4:5) image, the tallest a phone feed shows: the best single-image social post
- `carousel` – one 1080 × 1350 slide per panel, after a title card (`renderScript` returns `svgs`)
- `story` – 1080 × 1920, with the top and bottom 250 px kept clear for the app's UI

The camera and the balloons adapt to each panel's shape.

<br clear="right">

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
node bin/panelscript.js render strip.panel --format carousel              # strip-1.svg, strip-2.svg, ...
```

Diagnostics print as `file:line:col severity CODE: message (fix: ...)`, and the exit code is 1 when
the script has errors.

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
