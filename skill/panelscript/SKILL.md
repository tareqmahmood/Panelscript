---
name: panelscript
description: Write, render and fix comic strips with Panelscript, a library that turns a short screenplay-like `.panel` script into an SVG comic strip. Use this when the user asks for a comic, comic strip, webcomic, cartoon or gag strip, or mentions a `.panel` file, Panelscript, `renderScript`, or rendering or fixing a comic.
---

# Panelscript

You write a short `.panel` script: who is there, what they say and how they feel. Panelscript does
the rest: staging, facing, camera, inking in a house style, balloons and tails. Your job is the
pencils (script, characters, props) and the review: render, look at the picture, fix, repeat.

- Full built-in vocabulary (poses, emotions, cast, character words, settings, props, styles,
  packs): [reference.md](reference.md). Look words up there; don't guess.
- Unknown names are errors with a did-you-mean, so a typo never renders silently.

## 1. A complete script

```
title: Merge Conflict
style: hybrid                # optional: hybrid (default), loose, retro, bold, clean
use: office                  # optional packs: office, pets, noir

character amara: tall, skin deep, box braids, palette red
character kenji: average, slim, fair skin, fade, blazer, palette navy

panel wide: office, night
  amara (sitting, typing, tired 0.7): "One last merge."
  kenji (standing, holding coffee-mug, curious): "Conflicts?"

panel medium: office, night
  amara (sitting, facing right, smug): "None. I resolved them all."

panel medium: office, night
  kenji (standing, pointing at amara, worried): "By deleting my branch?"

panel close-up: amara (looking front, embarrassed 0.6, amused 0.4): "...Conflicts resolved."
```

Rules: top-level lines start at column 1; panel lines are indented two spaces. `#` starts a
comment (outside quotes; `#f3ead8` hex colours are fine). Text goes in straight double quotes.

## 2. Syntax

**Header** (before characters and panels): `title: <text>` (drawn above the strip),
`style: <id>`, `format: <layout>`, `use: <pack>, <pack>`.

**Formats** (`format: vertical`; the default is `strip`). Pick one when the user says where the
comic will be posted:
| format | output | for |
|---|---|---|
| `strip` | one row of panels, 1200 wide | blogs, READMEs, desktop |
| `vertical` | one column of 4:5 panels, 1080 wide, title on top | scroll feeds, LinkedIn, webtoon-style reading |
| `square` | a grid in 1080 x 1080 (2 x 2 for four panels) | X and Instagram feed posts |
| `mobile` | the whole comic in one 1080 x 1350 (4:5) image, title on top (2 x 2 for four panels) | **the default choice for a single social post**: 4:5 is the tallest a phone feed shows (Instagram, X, LinkedIn) |
| `carousel` | one 1080 x 1350 slide per panel, after a title card | Instagram and LinkedIn carousels |
| `story` | 1080 x 1920, the top and bottom 250 px left empty for the app's UI | Instagram/TikTok stories |
| `book` (or `comic`) | comic-book pages, 1080 x 1620 (2:3) each, one SVG per page; panels in a grid of rows | longer stories, chapters, anything "like a comic book" |

When the user wants one image for a social post and names no platform, use `mobile`. The camera
and balloons adapt to each format's panel shape; mobile's taller panels leave room to stack two
balloons above the heads. Square, mobile and story (four or more panels) have small panels:
keep those balloons to about 8 words, and prefer `medium` over `wide` for two speakers.

**Multi-page stories (book).** Put a `page` line between panels to start a new page, or
`page: Chapter II: The Crumble` to give the page a heading; `title:` heads page 1. A script with
page lines is always a book (no `format:` line needed; another format is an error). Without page
lines, `format: book` paginates six panels to a page. Write a page like a comic page: 4 to 6
panels, open with a `wide` establishing shot (it gets its own row), let `close-up` reactions share
a row (two or three across), and end the page on a beat that makes the reader turn it. A page
of only one or two panels makes them very tall, so give every page at least three.
```
title: The Last Cookie
page: Chapter I: The Discovery
panel wide: kitchen, night
  caption: "11:58 PM. The house is asleep."
  diego (standing, curious): "Just a glass of water..."
panel close-up: mia (looking left, smug)
  mia: "Mine."

page: Chapter II: Negotiations
panel medium: kitchen, night
  diego (shrugging): "We could split it?"
  mia (arms crossed, smug): "Cookies don't split. They crumble."
```

**Characters.** `character <id>: <comma-separated words>`. Ids are lowercase words with `-`.
- People: height, body shape, skin, hair (+ colour), face, head covering, clothes and
  `palette <colour>` (the top's colour). `character diego: average, broad, skin tan, locs, moustache, t-shirt, palette red`
- Built-in cast ids (`mia rex amara kenji priya diego noor sam grace zuri arjun`) need no
  `character` line; a line with one of those ids refines that look.
- Cats and dogs: `character pip: cat, small, ginger tabby` / `character rufus: dog, golden`.
- Robots: `character bolt: robot, tall, palette metal teal`.
- Cats, dogs and robots take an indented block (people don't yet):
  ```
  character bolt: robot, tall, palette metal teal
    head: box, size 1.1
    eyes: visor
  ```
  The block is the same as the inline words: `robot, tall, box head, visor, palette metal teal`
  draws the identical robot. Use the block only for what has no inline word (`size 1.1`, `part` lines).
- Words it can't draw are warnings and get skipped, never errors.

**Panels.** `panel <shot>[, <angle>] [(style <id>)]: <setting>`
- Shots: `wide`, `medium`, `close-up`, `extreme close-up`. Angles: `low angle`, `high angle`.
  Framing adapts to who is in the panel: panels with more people get more width in the strip, a
  medium or close two-shot cheats the pair closer together, and a close-up of someone with a
  chest-level gesture (`arms crossed`, `thinking`, `shrugging`, `pointing`, `holding ...`) pulls back
  to head and chest so the hands show. A desk worker's medium or wide shot keeps the monitor in.
- Setting: comma words, such as `office, night` or `park, bench, dusk` or `server room`. If you
  leave it out, the panel stays where the last one was.
- A close-up can put its subject on the panel line: `panel close-up: rex (smug): "Told you."`
- `(style memory)` switches one panel to another style (flashbacks).

**Panel lines** (indented):
```
  <who> (<items>): "dialogue"            speech balloon
  <who> (<items>) whispers: "..."        also: says, shouts, thinks
  <who> (<items>)                        in the shot, silent
  caption: "Meanwhile..."                caption box
  sfx: "CRASH" near <who|prop>           sound effect next to its source (a preference: it
                                         never covers a face, so it may land a little away)
  prop <id> on desk, near mia, facing left, small
  prop <id> off                          take a placed prop away
```
- The line order is the reading order. In each place, characters stand left to right in the
  order they speak, and they keep those spots in every panel there (continuity). A panel where
  the right-hand character speaks first gets the warning `X speaks before Y but stands to their
  right`: the spots were kept for continuity, so the balloons stack top to bottom instead of left
  to right. It is safe to ignore if the render shows X's balloon above Y's with tails that don't
  cross; otherwise swap the lines, or make the panel's speaking order match the first panel there.
  The same speaker twice in a row gives linked balloons.
- At most 2 or 3 characters per panel reads well. Everyone in the panel needs a line, even a
  silent one.

**Items in the parentheses** (comma-separated, any order):
| kind | examples |
|---|---|
| base pose (one) | `standing`, `sitting`, `running` (cats: `loaf`, `walking`...) |
| modifier | `slumped`, `crouched`, `leaning` |
| gesture (one per arm) | `pointing at rex`, `waving`, `arms crossed`, `facepalm`, `thinking`, `shrugging`, `hands on hips`, `typing`, `arms raised` |
| view (one) | `front`, `facing left/right`, `profile left/right`, `back left/right`, `back`, or `turn 30` |
| look | `looking at mia`, `looking front/up/down/left/right`, `head turn -40` |
| emotions, weights 0..1 | `joyful`, `worried 0.6, annoyed 0.4` (weights should sum to about 1; a bare word counts as 1; under 1 the rest is neutral, over 1 they are scaled down to 1) |
| face values | `wide 1`, `blush 0.8`, `sweat 0.6`, `mo 1` (mouth open), `happy 0.4` |
| props | `holding coffee-mug`, `holding a large trophy`, `holding phone size 0.8` (two at most) |

- **Staging defaults** (with no view written):
  - Two or more people in a panel turn three-quarter toward the nearest other character (speakers
    first), so they face each other.
  - A lone character in the panel faces the camera: front, or a slight turn toward where their
    last partner stood. Never a back view.
  - The first sitter in an office who is `typing` works at the desk: the desk and monitor stand on
    the side away from the others in the room (the same side in every panel there), the body faces
    it, and the head turns toward a partner in the panel. A sitter who never types gets the desk
    centred behind them.
  - Write a view only to override these. An explicit view is honoured as written, with no head
    turn. Views are screen directions: `facing left` turns toward the left edge of the panel,
    whatever the furniture is doing.
- A character with no base pose keeps the one from their last panel in the same place.

**Emotions you define** (they mix the built-ins and then set face values):
```
emotion sheepish:
  mix: embarrassed 0.6, amused 0.4
  blush: 0.8
```
or on one line: `emotion sheepish: embarrassed 0.6, amused 0.4`.

**Styles you define** (only what differs from the parent):
```
style memory extends loose:
  color: mode mono, paper #f3ead8, ink #4a3b2a
  line: wobble 1.5
```
Then use `style: memory` or `panel wide (style memory): ...`. The keys and allowed values are in
reference.md. Out-of-range values are errors that give the range.

**Packs.** `use: office` adds that pack's props, poses (`presenting`, `on phone`), emotions and
setting phrases (`war room`). Pack names only resolve when the pack is in use; the error tells you
which `use:` to add. A pack you use nothing from is harmless and silent (plain `office` is a
built-in setting and needs no pack).

**Don't:** write custom `pose` blocks (they parse but aren't drawn yet), or raw limb channels
such as `forelimb.primary.upper 120` (skipped). Pick a built-in or pack pose.

## 3. Writing a good strip

- **3 or 4 panels.** Panel 1 sets up the situation, the middle panel turns it, and the **last
  panel lands the punchline**. Nothing should come after the punchline.
- **12 words or fewer per balloon, 2 balloons or fewer per panel.** Cut words until it hurts. A
  caption is for time or place ("Three hours later."), not for explaining the joke.
- **Let the picture do the work.** The punchline panel is often silent or one word, and the
  reader gets it from a pose or a face (`horrified`, `facepalm`, `smug, arms crossed`). If the joke
  only works in the text, rethink the beat.
- **Vary the shots.** Open `wide` to set the scene, use `medium` for the exchange, and go `close-up`
  for the reaction. Don't use the same shot four times.
- **Contrast emotions.** Two characters with the same face read flat. Blends (`worried 0.6,
  amused 0.4`) give more nuance than one strong emotion.
- **Cast.** Make the cast diverse in skin tone, build, age, hair and dress. Share the roles
  fairly: who is the expert, who makes the mistake and who gets the punchline should rotate,
  not follow gender, age or ethnicity. No stereotypes: no accents written out phonetically,
  no jokes about who someone is. Built-in cast ids are a quick way to get there. Don't name or
  depict real people.
- **Pick distinct silhouettes.** Characters who share a panel should differ in height, hair or
  palette, so the reader tells them apart at strip size.

## 4. Inventing props

Use a built-in prop if one fits (`coffee-mug laptop phone rubber-duck book coffee-to-go plant
sticky-note pizza-slice trophy umbrella balloon`, plus pack props). Otherwise draw one as SVG in
the script, and the Inker restrokes it in the house style:

```
prop gpu height 0.62 grip 80 54:
  <svg viewBox="0 0 160 64">
    <rect x="4" y="6" width="152" height="46" rx="6" fill="#2c2f36"/>
    <circle cx="48" cy="29" r="18" fill="#9db8d6"/>
    <circle cx="112" cy="29" r="18" fill="#9db8d6"/>
    <rect x="16" y="50" width="96" height="9" fill="#dcae52"/>
  </svg>
```

- **Header words:** `height <n>` is the natural height in head heights (a mug is 0.4, a laptop
  0.7, a plant 1, a person 2.7). `grip <x> <y>` is where the hand holds it, in viewBox units.
  `side` marks a profile drawing.
- **Shapes:** use `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon` and `path`, plus `g`
  and `transform`. Keep to simple closed shapes with plain hex fills, about 3 to 12 of them. Big
  shapes first, details on top. Hairline details vanish at strip size, so make every part bold.
- **Always give a `viewBox`.** Draw it facing right; a holder facing left mirrors it.
- **Never use** `<text>` (lettering belongs to the Letterer), `<script>`, `<image>`, `<use>`,
  `<style>`, `on*` handlers, external `href`s, or `<foreignObject>`. These are rejected with an
  error at the line inside the SVG.
- **Colours** snap to the style's palette, so pick clear, different hues for parts that must read
  apart. A `linearGradient` fill asks for halftone shading.
- **Strokes:** thick strokes (4 or more) become filled tubes (handles, cables); thin ones are
  redrawn at house weight.
- **Side view:** if the prop looks different in profile, define a second drawing with the same
  id: `prop laptop side height 0.7: <svg>...`. Held props use it when the holder is near
  profile.
- **Sets come furnished.** An `office` desk already has a monitor and a mug, a `kitchen` has a
  counter and a fridge (see the settings table in reference.md). Place a prop only when the joke
  needs it. A crowded desk gives a "no free spot" warning.
- **Placing:** `prop gpu on table, near diego` puts it on a set piece (if the set has no table, a
  small side table is drawn). `near X` puts it on the side X faces (or the side an outstretched
  arm reaches), so `prop laptop on desk, near X` lands in front of a typer's hands, and a laptop
  on the desk replaces the monitor. `holding gpu` puts it in a hand. A placed prop stays put in later
  panels in the same room until `prop gpu off` or someone picks it up.

## 5. Render, look, fix

**Set up (once).** Panelscript isn't on npm; it lives in a clone of the repo, by default at
`~/.panelscript`. If `~/.panelscript/bin/panelscript.js` doesn't exist, set it up:
```
git clone https://github.com/tareqmahmood/Panelscript.git ~/.panelscript
cd ~/.panelscript && npm ci && npm run build    # npm ci runs no install scripts (.npmrc)
```
To update later: `cd ~/.panelscript && git pull && npm ci && npm run build`. If you are
already inside the Panelscript repo, use it instead of `~/.panelscript`.

**Render.** The CLI has no dependencies (Node 20 or later):
```
node ~/.panelscript/bin/panelscript.js check strip.panel                # diagnostics only
node ~/.panelscript/bin/panelscript.js render strip.panel -o strip.svg  # SVG + diagnostics
node ~/.panelscript/bin/panelscript.js render strip.panel --style retro
node ~/.panelscript/bin/panelscript.js render strip.panel --format vertical  # overrides format:
node ~/.panelscript/bin/panelscript.js render strip.panel --format carousel  # strip-1.svg, strip-2.svg, ...
node ~/.panelscript/bin/panelscript.js render story.panel                    # a book: story-1.svg, story-2.svg, one per page
node ~/.panelscript/scripts/render.ts strip.svg                         # -> strip.png, to look at
```
The PNG step needs Node 22.18 or later. Write the user's `.panel` and image files in their
working folder, not in `~/.panelscript`.

`--width <px>` (or `width` in the API) only scales the picture: the strip is always laid out at
1200 (the social formats at their own base size, 1080 px out) and the SVG is scaled, so every
width shows the same layout, balloons and tails. For a carousel or a book, look at every slide or page.

Or use the API:
```ts
import { renderScript } from '/home/you/.panelscript/dist/panelscript.js';   // absolute path; ~ doesn't work in imports
const { svg, diagnostics, warnings } = renderScript(text, { style: 'retro', width: 1200 });
const { svgs } = renderScript(text, { format: 'carousel' });   // one SVG per slide (or book page); svg is a contact sheet
const { svg: page2, pages } = renderScript(text, { page: 2 });   // just page 2 of a book (faster); pages = how many
```

**Read the diagnostics.** Each one is
`file:line:col severity CODE: message (fix: suggestion)`, for example
`strip.panel:7:12 error E-UNKNOWN-POSE: unknown pose 'sittin' (fix: did you mean 'sitting'?)`.
Apply the fix it suggests. Errors stop the render (exit code 1, nothing written). Warnings
without a line number (`strip.panel: warning panel 2: setting word 'cubicle' isn't drawn yet`)
are things the engine skipped. Read them, because a skipped word may be the one your joke needs.
Common slips:
- `happy` is a face value, not an emotion, so it needs a number (`happy 0.5`). You probably
  meant `joyful`.
- `holding coffee mug`: prop names are one word, so write `holding coffee-mug`.
- `mia whispering: "..."` is wrong. Write the verb before the colon: `mia whispers: "..."`.
- A dialogue line at column 1 has to be indented under its panel.

**Look at the picture.** The CLI writes SVG. Convert it to PNG with
`node ~/.panelscript/scripts/render.ts strip.svg` (or `rsvg-convert`, `magick`, a headless
browser screenshot) and open the PNG. Render the PNG at the width
you will publish (text that reads at 2400 px may not at 600 px). Always look; a clean run only
means the script parsed. Check:
1. **Faces:** no balloon, caption or SFX covers a face.
2. **Tails:** each tail points at the mouth of the right speaker.
3. **Reading order:** balloons read left to right, then top to bottom, in script order. The
   first speaker should be on the left.
4. **Clipping:** no balloon, head, hand or prop is cut off by a panel edge, and no prop sits
   out of frame.
5. **Poses and faces:** each pose reads as intended, and the emotion is visible at strip size.
6. **The joke:** cover the text. Does the last panel still land from the picture alone? Then
   read just the text. Is it short?

**Common fixes:**
| problem | fix |
|---|---|
| balloons cross or read in the wrong order | swap the panel's lines so the left-hand character speaks first (spots are kept per place, so check the first panel there too) |
| balloon covers a face or is squeezed | shorten the text; use a wider shot (`medium` to `wide`); move an `sfx` line last |
| tail points the wrong way or a speaker faces away | give an explicit view: `facing left`, `profile right` |
| the reaction doesn't read | go `close-up` and strengthen the emotion (`horrified`, `wide 1`) |
| prop cut off or tiny | `small` / `large` / `size 1.3`; place it `on desk, near <who>` |
| a balloon is pushed below the heads, over bodies | use `wide` for two-person panels with long lines, or shorten the text |
| too crowded | split the panel in two, or drop a character from it |
| panels look the same | change the shot sizes or add an angle (`low angle` for triumph) |

Render again after each fix, and stop when all six checks pass.
