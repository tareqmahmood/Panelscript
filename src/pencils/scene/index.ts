export { parseSetting, SETTING_WORDS, INDOOR_PLACES } from './settings.ts';
export type { Setting, Place, TimeOfDay, Season, PieceName, SeatRule } from './settings.ts';
export { frame, toPanel, toWorld, headsInside, HEADROOM, MIN_TOP } from './camera.ts';
export type { Camera, Subject, ShotSize, ShotAngle } from './camera.ts';
export { buildBackdrop, buildScenery, setCamera } from './pieces.ts';
export type { BackdropInput, Scenery, Sitter } from './pieces.ts';
export type { PanelBox } from './draw.ts';
export { stageStrip } from './stage.ts';
export type { CharPlan, PanelPlan, StagedPanel, StagedCharacter, StageOptions, CastEntry } from './stage.ts';
