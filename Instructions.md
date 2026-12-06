# Panelscript

Comics written as code. A zero-dependency TypeScript library that turns a short screenplay-like script into a finished SVG comic strip, built so that Claude can write scripts, invent new characters and props, and check its own output.

Tagline: **"Claude does the pencils. Panelscript inks and letters."**

## How to use this file

This is the full project brief. Read it once at the start, then do these two things before any other work:

1. **Create a minimal `CLAUDE.md`** in the repo root to hold what every future session needs. Keep it short (about 40 lines or fewer):
   - the core idea and tagline in two or three sentences
   - the Pencils / Inker / Letterer architecture names and what each does, one line each
   - the chosen art style, once milestone 1 decides it (until then, write "undecided, see milestone 1")
   - the render → look → fix loop
   - the security rules, copied exactly
   - the commands
   - a pointer: "Full brief and milestones: instruction.md"

   Keep `CLAUDE.md` up to date as decisions are made (style chosen, script format changes, milestones finished). Don't copy this whole brief into it.
2. **Start milestone 1: decide the art style.** Don't build the engine yet.

## Goals

1. **Extensible, not a fixed asset pack.** Any pose, expression, character or prop can be described in text. Nothing should require hand-drawn assets to add.
2. **Looks good.** Output must hold up next to a real webcomic. Visual quality comes before features.
3. **Consistent.** The same character looks the same in every panel and every strip.
4. **Claude-native.** The script format is easy for an LLM to write, and the render → look → fix loop is a first-class workflow.
5. **Safe.** Zero runtime dependencies, minimal dev dependencies.

Non-goals for v1: animation, realistic art, raster image input, a GUI editor beyond the playground.

## Art style (decided in milestone 1)

**Decision (2026-12-06):** styles are a **library**, not one fixed house style. Each style is data
(see `docs/design/data-model.md` §1); scripts may define their own styles that `extend` a built-in
one, within validated limits, and a panel may switch style (e.g. a flashback).

**Default style: "hybrid" (loose ink + dots).** Seeded-wobble brush line whose weight swells on the
shadow side and tapers at open ends; black ink on warm paper (`#fffdf8` / `#1b1a19`); one spot colour
per character (teal `#2a9d8f`, mustard `#e2a42b`, ...); Ben-Day halftone dots for shading and sky in a
small spot palette; dot eyes. Font: to be chosen (a bundled open-licence comic hand, e.g. Comic Neue).
Exact parameters live in `src/inker/styles` once built; the study is `studies/` (comparison page in
`studies/out/comparison.html`).

Other built-ins carried over from the study: loose ink, retro print, bold flat, clean line.

Characters must also turn: front, 3/4, profile and back views (left = mirrored right), with the head
able to turn on its own. See `docs/design/data-model.md` §5.

Fixed constraints for every style:

- Simple, expressive characters with readable silhouettes. No realism.
- Must be achievable with code: stroked paths between rig joints, parametric faces, flat fills.
- Deterministic: any hand-drawn feel (wobble, jitter) comes from a seeded PRNG.
- Works for Claude-drawn props after Inker normalization.

Starting candidates to explore (add others if promising):

- **Loose ink:** xkcd-to-Calvin-and-Hobbes range. Wobbly line, varying stroke weight, mostly black and white with spot color.
- **Retro print:** bold outlines, flat limited palette, Ben-Day halftone shading, off-white paper.
- **Bold flat:** thick uniform outlines, chunky geometric shapes, saturated flat colors, no shading.
- **Clean line:** ligne claire style. Even thin outlines, flat colors, crisp and calm.

When in doubt, simplify. A stiff, detailed figure looks worse than a loose, simple one.

## Architecture

Named after the jobs in a comics studio:

```
src/
  script/     parser: Panelscript text -> scene AST (with line/column errors)
  pencils/    rigs, poses, faces, character specs, scene layout, camera
  inker/      style filter: line wobble, stroke weights, palette mapping, halftone
  letterer/   speech/thought balloons, captions, SFX text, tail routing
  render/     composes panels into an SVG strip; optional PNG export (dev only)
  index.ts    public API
playground/   static GitHub Pages site: live editor + rendered strip + gallery
examples/     .panel scripts and their rendered SVGs (also the gallery source)
test/         node:test unit tests and snapshot tests of rendered SVG
```

### Pencils

- **Rig:** each character is an SVG puppet with named joints (head, neck, torso, shoulders, elbows, wrists, hips, knees, ankles). Limbs are drawn as stroked paths between joints, so any angle works.
- **Poses:** named presets (`standing`, `sitting`, `slumped`, `arms crossed`, `pointing`, `shrugging`, `running`, ...) that compose (`sitting, pointing`). Raw joint angles are allowed as a fallback. Targeted poses resolve against the scene (`pointing at rex`).
- **Faces:** parametric (brow angle/height, eyelid openness, pupil position, mouth curve/openness, blush). Emotions are named parameter sets that blend by weight: `tired 0.7, amused 0.3`.
- **Character spec:** plain data (JSON or a `character` block in the script): proportions, palette, hair, clothing, accessories. A new character should take about 5 lines.
- **Camera:** shot types `wide`, `medium`, `close-up`, `extreme close-up`, plus `low angle` / `high angle`. The camera frames the scene; characters keep world positions.

### Inker

The key piece. Takes any SVG (built-in parts **or raw SVG Claude writes for a new prop**) and normalizes it to the house style: re-strokes with the house line weights, adds seeded wobble, maps colors to the nearest palette entry, replaces gradients and shading with halftone. A Claude-drawn prop must look native, not pasted in. Prototype and test this early.

### Letterer

- Places balloons so they never cover faces and follow reading order (left to right, top to bottom; earlier speaker higher).
- Tails point to the speaker's mouth anchor.
- Supports speech, thought, whisper (dashed), shout (spiky), captions and SFX.
- Wraps and sizes text automatically; shrinks the balloon, not the font, until a minimum size.

## Script format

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

prop time-machine: <svg>...</svg>
```

Rules:
- Indentation groups lines under a panel.
- `name (pose, pose, emotion weight, ...): "dialogue"`; the parenthetical and dialogue are both optional.
- `prop name: <svg>` registers a Claude-drawn prop; the Inker styles it.
- Parser errors must give line and column plus a suggested fix, because Claude reads them.

## Workflow: render, look, fix

After any change that affects visuals:

1. Render the relevant examples to PNG (`npm run render`).
2. Look at the PNGs.
3. Check: balloons not covering faces, tails pointing at the right speaker, poses reading naturally, props matching the house style, nothing clipped at panel edges.
4. Fix and re-render before calling the work done.

Update the snapshot tests only after visually confirming a change is an improvement.

## Milestones

1. **Decide the art style.** A style study, not the engine. Quick throwaway code is fine here, kept in `studies/`.
   - Render the same character (Mia) in each candidate style: neutral, two or three expressions, two or three poses, plus one Claude-drawn prop.
   - Render the first panel of the example script in each style, with a speech balloon.
   - Make sure each one is built the way the real engine would build it (rig joints, parametric face, flat fills), so the winner is actually buildable.
   - Put them side by side in one comparison page or image, show me, and give your honest recommendation with reasons.
   - **I make the final pick.** Iterate on it with me if needed, then record the decision (line treatment, stroke weights, palette hex values, shading method, font) in this file's Art style section and in `CLAUDE.md`.
   - Done 2026-12-06: default style "hybrid" chosen; styles become a library (see Art style).

Milestones 2+ were revised on 2026-12-06 for the style/character library and character turning:

2. **Foundations + turnaround.** Style schema and built-in styles as data; Inker in TypeScript; human rig as a joint graph with views (8 named views, head turn), poses as data, parametric faces and hair on yaw. Proof: a turnaround sheet of Mia and Rex at every view that would pass in a real webcomic. This is the riskiest part, so it comes first.
3. **Test strip.** Parser + layout + basic balloons rendering the three-panel example above in the default style. Judge it honestly: would someone post this? If not, fix it before adding features.
4. **Scene layout + camera shots + auto-facing**, more characters.
5. **Inker on arbitrary SVG props and parts**, including side/back views of Claude-drawn parts.
6. **Letterer polish:** speech, thought, whisper, shout, captions, SFX; never over faces; clear reading order and tails; hand-crafted lettering. Judged by eye, not against other tools.
7. **Non-human rigs** (cat, robot) and custom styles in scripts. In scope for v1.
8. **Packs and galleries:** style and character packs, each with a generated gallery test sheet.
9. **Playground on GitHub Pages:** live editor, instant re-render, gallery of examples with their scripts.
10. **Claude Code skill:** a SKILL.md documenting the script format and the render-look-fix loop.
11. **Publish to npm** with provenance.

## Security rules (strict)

- **Zero runtime dependencies.** The published package depends on nothing.
- **Never add a dependency, dev or runtime, without asking me first.** Explain what it is, why it's needed, and the alternative without it.
- Approved dev dependencies: `typescript`, `esbuild`. Use Node's built-in `node:test` and `node:assert` for tests. PNG rendering for the review loop: `@resvg/resvg-js` (dev only, ask before adding).
- `.npmrc` must contain `ignore-scripts=true`. Do not remove it.
- `.npmrc` must contain `min-release-age=60`: only install versions published more than 60 days ago (a rolling window, not a fixed date). Do not remove or lower it.
- `@resvg/resvg-js` was approved on 2026-12-06 (dev only).
- Pin exact versions (`save-exact=true`), commit `package-lock.json`, install with `npm ci`.
- Never run `npx` on packages that aren't already in the lockfile.
- Publishing happens only from GitHub Actions with npm trusted publishing and `--provenance`. Never publish from a local machine.

Recommended `.claude/settings.json` to back this up:

```json
{
  "permissions": {
    "ask": ["Bash(npm install:*)", "Bash(npm i:*)", "Bash(npx:*)", "Bash(npm publish:*)"]
  }
}
```

## Code conventions

- TypeScript, strict mode, ES modules. Targets modern browsers and Node 20+.
- Pure functions where possible: script text in, SVG string out. No DOM required for rendering, so it runs in Node and the browser.
- Deterministic output: all randomness (wobble, halftone jitter) comes from a seeded PRNG.
- Small files, clear names, comments only where intent isn't obvious.
- Every new pose, emotion or balloon type gets an example in `examples/`.

## Commands

```
npm ci              install (scripts disabled)
npm run build       bundle with esbuild
npm test            unit + snapshot tests
npm run render      render examples/*.panel to SVG and PNG
npm run dev         serve the playground locally
```

