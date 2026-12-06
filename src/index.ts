/**
 * Panelscript public API. "Claude does the pencils. Panelscript inks and letters."
 *
 *   import { renderScript } from 'panelscript';
 *   const { svg, diagnostics, warnings } = renderScript(text);
 */
export { renderScript, renderAst, errorSvg, DEFAULT_WIDTH } from './render/index.ts';
export type { RenderOptions, RenderResult } from './render/index.ts';
export { FORMATS, FORMAT_SPECS, layoutFormat } from './render/formats.ts';
export type { Format, FormatLayout, Page } from './render/formats.ts';
export { parse, format, formatName } from './script/index.ts';
export type { Script, Panel, Beat, CharacterBeat, CharacterDef, Diagnostic, ParseResult, ShotSize, ShotAngle, Item } from './script/index.ts';
export { builtinStyles, resolveStyle, DEFAULT_STYLE } from './inker/index.ts';
export type { StyleDef, ResolvedStyle } from './inker/index.ts';
export { CAST, buildCharacter, specFromShorthand, parseSetting } from './pencils/index.ts';
export type { CharacterSpec, BuildOptions, ViewName, Setting } from './pencils/index.ts';
export { BUILTIN_PACKS, validatePack } from './packs/index.ts';
export type { Pack, PackCharacter, PackEmotion, PackProp, PackIssue } from './packs/index.ts';
