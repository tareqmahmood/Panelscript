# Panelscript

Comics written as code: a zero-dependency TypeScript library that turns a short screenplay-like
`.panel` script into a finished SVG comic strip. Built so Claude can write scripts, invent
characters and props, and check its own output.
Tagline: **"Claude does the pencils. Panelscript inks and letters."**

## Goals
Extensible (any pose, face, character or prop described in text, no hand-drawn assets); looks good
(holds up next to a real webcomic; quality before features); consistent across panels; Claude-native
(easy to write, render-look-fix loop first-class); safe. Non-goals v1: animation, realism, raster input.

## Architecture
- `src/script/` parser: script text -> scene AST, errors with line:col + suggested fix
- `src/pencils/` rigs (named joints), composable poses, parametric faces, character specs, layout, camera
- `src/inker/` house-style filter for ANY SVG (built-in or Claude-drawn props): restroke, seeded wobble, palette snap, halftone
- `src/letterer/` balloons (speech/thought/whisper/shout), captions, SFX, tails to mouth anchors, never over faces
- `src/render/` composes panels into an SVG strip; PNG export dev-only

## Art style
A library of styles as data (`docs/design/data-model.md` §1); scripts may `extend` them. Default:
**hybrid** (loose ink + dots): seeded-wobble brush line, black ink on warm paper, one spot colour per
character, Ben-Day dots for shading/sky, dot eyes. Built-ins: hybrid, loose, retro, bold, clean.
Characters turn: 8 named views + head turn (§5). Non-humans are in v1 (later milestone).

## Render -> look -> fix
After any visual change: `npm run render`, look at the PNGs, check balloons don't cover faces,
tails point at the speaker, poses read naturally, props match the house style, nothing clipped.
Fix and re-render before calling it done. Update snapshots only after visually confirming.

## Security rules (strict)
- **Zero runtime dependencies.** The published package depends on nothing.
- **Never add a dependency, dev or runtime, without asking me first.** Explain what it is, why it's needed, and the alternative without it.
- Approved dev dependencies: `typescript`, `esbuild`. Use Node's built-in `node:test` and `node:assert` for tests. PNG rendering for the review loop: `@resvg/resvg-js` (dev only, ask before adding).
- `.npmrc` must contain `ignore-scripts=true`. Do not remove it.
- `.npmrc` must contain `min-release-age=60` (rolling 60-day age cap). Do not remove or lower it.
- `@resvg/resvg-js` approved 2026-12-06 (dev only). No `@types/node`: use `types/node-min.d.ts`.
- Pin exact versions (`save-exact=true`), commit `package-lock.json`, install with `npm ci`.
- Never run `npx` on packages that aren't already in the lockfile.
- Publishing happens only from GitHub Actions with npm trusted publishing and `--provenance`. Never publish from a local machine.

## Commands
```
npm ci              install (scripts disabled)
npm run build       dist/ (esbuild bundle + .d.ts) and bin/panelscript.js
npm test            unit + snapshot tests
npm run render      render examples/*.panel to SVG and PNG (--all adds test/fixtures)
npm run dev         serve the playground locally
```
Conventions: TS strict, ESM, targets modern browsers and Node 20+; pure functions (script in, SVG out,
no DOM); all randomness from a seeded PRNG; small files; every new pose, emotion or balloon type gets a
strip in `test/fixtures/`. `examples/` holds only the strips that are actually funny (user's bar): 6 strips and the book `pride-and-tupperware`.

## Status
- M1 done: default style hybrid; styles are a library (study removed; see git history).
- M2 done: Inker + 5 styles (`src/inker`), rig/views/faces/hair (`src/pencils`). Proof sheet:
  `node scripts/dev/turnaround-inked.ts [style]`.
- M3 done: parser (`src/script`), Letterer (`src/letterer`, Comic Neue OFL as paths), scene/camera
  (`src/pencils/scene`), renderer (`src/render`, `renderScript`). `npm run render` -> out/examples/.
- M4 done: interiors keep set pieces in close-ups, time of day indoors, new settings (cafe, server room,
  classroom, bedroom...), speakers staged in reading order, balloons avoid lamps and bodies; 15 poses,
  13 emotions, parser checks style values; diverse cast (11 built-ins, 6 skin tones, hair/coverings/
  clothes, `docs/cast.md`). Scripts may override built-in poses/emotions (warning).
  Natural hair colours (dyed only when written). Snapshot tests: `npm run test:update` after a visual check.
- M5 done: props (`src/props`, 12 built-ins; `prop x: <svg>`, `holding x`, `prop x on desk`), inked
  in house style, side views, Letterer avoids them. Syntax: data-model.md §6a.
  Open: props can't sit in front of characters.
- M6 done: Letterer polish (balloon shrink not font, linked balloons, `sfx: "X" near who|prop`, whisper/
  shout/thought distinct, widow-free wraps, ~100 ms/panel).
- M7 done: cat rig (8 views, loaf/pounce..., coats, ear emotions), robot rig (screen faces, wheels),
  `holding` pose. Dogs on the cat rig; other animals still get a placeholder.
- M8 done: packs (`src/packs`, `use:`, `renderScript(text, {packs})`, docs/packs.md): office, pets, noir.
  `npm run gallery` -> out/gallery/ proof sheets.
- M9 done: playground (`playground/`, `npm run dev`, `npm run build:playground`), deployed by
  .github/workflows/pages.yml (actions pinned by SHA). Pages source must be "GitHub Actions".
- M10 done: Claude Code skill `skill/panelscript/` (SKILL.md + reference.md). reference.md is
  generated: `npm run skill:reference` after any vocabulary change (test/skill.test.ts fails if
  stale). CLI `src/cli.ts` -> `bin/panelscript.js` (`render`, `check`). Built-in cast ids need no
  `character` line.
- M11 set up (not published): package.json publish fields, `npm run build` = dist/panelscript.js
  + dist/*.d.ts (tsconfig.build.json) + bin/. CI: .github/workflows/ci.yml; release ->
  .github/workflows/publish.yml (trusted publishing, OIDC, environment `npm`). CHANGELOG.md.
  Never `npm publish` locally; bump version + CHANGELOG, then create a GitHub release `vX.Y.Z`.
- Node 26 runs `.ts` directly (type stripping): erasable syntax only, explicit `.ts` imports.
  `node scripts/render.ts out/x.svg` -> PNG. Typecheck: `npm run typecheck`
- Gotcha: resvg 2.6.2 crashes on a `clipPath` or `opacity` group lying entirely off-canvas; the Inker
  uses `fill-opacity` and avoids clips. Keep that in mind for `src/render` panel clipping.
  Formats: panels (and carousel slides in the contact sheet) clip with nested `<svg overflow="hidden">`
  viewports, never `clipPath`; ids must stay unique across slides (ink-context prefixes are per
  panel, border contexts per page: `sb`, `sb1_`...), because the contact sheet merges every slide's defs.
- Formats (`src/render/formats.ts`): strip, vertical, square, carousel, story; `format:` header or
  `{ format }`; `RenderResult.svgs` holds carousel slides. Social formats lay out in base units
  (432 or 540 wide) and scale to 1080 so balloons read on a phone; the camera gets `fill: 1` there
  (strip uses 0, so strip output is byte-identical). Review: `npm run render -- --format all`.
  Weak spot: square (and 4+ panel story) panels are ~250 base wide, so wide two-shots with two
  balloons get crowded.
  book (`comic` alias): 640x960 base -> 1080x1620 pages; `page[: heading]` lines break pages and
  make a script a book (another format is E-PAGE-FORMAT); no page lines -> 6 per page. Page grid
  = scored row splits filling the page (`bookRows`); svgs = pages, svg = contact sheet.
  It can also panic on a rendered strip nested in another `<svg>`; place strips in a translated `<g>`.
- Design: `docs/design/data-model.md`. Cast and description words: `docs/cast.md`.

## Milestones left
None. Next: publish 0.1.0 (owner: npm trusted publisher + GitHub release), then polish the
open items (custom script poses, emanata, balloons in crowded medium shots).
