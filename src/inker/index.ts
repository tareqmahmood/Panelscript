export type { InkContext } from './context.ts';
export { createInkContext } from './context.ts';
export { ink, densePoints } from './ink.ts';
export { resolveStyle, validateStyle, StyleError } from './resolve.ts';
export type { StyleIssue } from './resolve.ts';
export { builtinStyles, DEFAULT_STYLE, BASE_STYLE } from './styles.ts';
export { svgToPrims } from './svg-import.ts';
export { SvgImportError } from './svg-xml.ts';
export { colorOf, nearest, nearestRole, redmean, darken } from './color.ts';
export type {
  StyleDef, ResolvedStyle, Palette, PaletteRole, Hex, LineTool, ColorMode, ShadingMethod, EyeKit, FontStack,
} from './style-types.ts';
export { PALETTE_ROLES, FONT_STACKS } from './style-types.ts';
