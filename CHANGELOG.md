# Changelog

## 0.1.0 (unreleased)

The first release: a zero-dependency TypeScript library that turns a `.panel` script into an
SVG comic strip.

- **Script** (`parse`, `format`): a forgiving, screenplay-like format with titles, characters,
  panels with shot sizes and angles, dialogue (says, whispers, shouts, thinks), captions, SFX,
  props, styles, emotions and packs. Errors carry `line:col` and a suggested fix.
- **Styles**: a library of styles as data (`hybrid` default, `loose`, `retro`, `bold`, `clean`);
  scripts can `extend` them, and every value is range-checked.
- **Pencils**: rigged characters with 8 named views plus head turns; 16 composable poses and 14
  blendable emotions with face values; a diverse built-in cast of 11 (six skin tones, many hair
  types, head coverings, clothes and builds); cats, dogs and robots with their own poses and faces.
- **Scenes**: settings (office, cafe, server room, classroom, kitchen, park, street and more),
  time of day and seasons, automatic staging in reading order, facing and camera framing.
- **Props**: 12 built-ins, plus props Claude draws as SVG in the script, inked in the house style,
  with grip points and side views; characters can hold them or place them on furniture.
- **Inker**: restrokes any SVG in the house style (seeded wobble, palette snap, halftone dots).
- **Letterer**: speech, thought, whisper and shout balloons, captions and SFX, lettered as paths
  in Comic Neue. Balloons stay off faces and props, tails point at the speaker, consecutive lines
  become linked balloons, and balloons shrink before the font does.
- **Packs** (`use:`): `office`, `pets` and `noir` built in, and your own packs as plain data
  (`renderScript(text, { packs })`).
- **CLI**: `panelscript render` and `panelscript check`, with `file:line:col` diagnostics.
- **Claude Code skill** (`skill/panelscript`): the syntax, the craft of a strip, prop drawing and
  the render, look, fix loop, plus a vocabulary reference generated from the source.
- **Playground**: edit a script in the browser and share it by link (GitHub Pages; not part of
  the npm package).
- Type declarations included. Deterministic: the same script always renders the same SVG.
