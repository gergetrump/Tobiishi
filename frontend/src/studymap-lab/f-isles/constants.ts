/** World-space constants shared by every module. Units are metres-ish; +y is up, the map lies in the x/z plane. */

/** Hex circumradius (pointy-top), so a tile is ~3.46 wide. */
export const HEX_SIZE = 2;
/** Height of one elevation step. A tile with step k has its top at k * STEP_HEIGHT. */
export const STEP_HEIGHT = 0.7;
export const MAX_STEP = 4;
/** Water surface height. */
export const WATER_Y = -0.3;
/** Bottom of every tile's cliff skirt. */
export const TILE_BOTTOM = -3;
/** Height of the ground under the sea; tile skirts reach below it. */
export const SEABED_Y = -2.6;
/** How far a hovered tile (and everything on it) rises. */
export const HOVER_LIFT = 0.45;
/** Tiles per decor / building chunk edge, used for culling and level of detail. */
export const CHUNK_TILES = 8;
