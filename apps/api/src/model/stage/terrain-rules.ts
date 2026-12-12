/**
 * A Story's Terrain on the Map (Phase 2.8, stage S3): a fixed 20 x 25 grid of logical cells, one
 * letter each (g grass, w water, r road, f forest), and the Grass Buffer rule (Phase 2.5 section B,
 * Phase 2.6 Gate 3). Pure and self-contained (no imports, no I/O): it never changes its input and
 * gives the same result for the same input.
 *
 * Checks run in this order and stop at the first that fails:
 *   1. shape and letters (BAD_SHAPE),
 *   2. terrains not enabled (NOT_ENABLED),
 *   3. the Grass Buffer (BUFFER).
 * The buffer is never checked on a grid that failed 1 or 2.
 */

export const TERRAIN_COLS = 20;
export const TERRAIN_ROWS = 25;
/** At most this many cells or windows in one result. */
export const TERRAIN_ERROR_CAP = 10;

export type TerrainLetter = 'g' | 'w' | 'r' | 'f';
/** Every letter but grass; these count as non-grass in the Grass Buffer, enabled or not. */
export type NonGrassTerrain = Exclude<TerrainLetter, 'g'>;

/** Every letter a Terrain grid may hold. Knowing a letter does not make it enabled. */
export const TERRAIN_LETTERS: readonly TerrainLetter[] = Object.freeze(['g', 'w', 'r', 'f'] as const);
/** The terrains enabled by default: Water and Road. Forest stays off (Phase 2.6 Gate 2). */
export const DEFAULT_ENABLED_TERRAINS: readonly NonGrassTerrain[] = Object.freeze(['w', 'r'] as const);

/** A grid that passed the shape and letter checks: 25 rows of 20 letters from g, w, r, f. */
export type TerrainGrid = readonly string[];

export type TerrainOutcome = 'OK' | 'BAD_SHAPE' | 'NOT_ENABLED' | 'BUFFER';

/**
 * Why a grid is BAD_SHAPE. Both give the same outcome; the reason is kept for logs and tests only.
 * `shape`: not an array of 25 strings of 20 characters. `character`: the shape is right, but a
 * character is not one of g, w, r, f.
 */
export type TerrainShapeReason = 'shape' | 'character';

/** A cell, by column x (0 to 19) and row y (0 to 24). */
export interface TerrainCell {
    x: number;
    y: number;
    terrain: NonGrassTerrain;
}

/** A 2 x 2 window by its top-left cell, with the different non-grass terrains in it, sorted. */
export interface TerrainBufferWindow {
    x: number;
    y: number;
    terrains: NonGrassTerrain[];
}

export type TerrainParseResult = { ok: true; grid: TerrainGrid } | { ok: false; reason: TerrainShapeReason };

export type TerrainValidation =
    | { outcome: 'OK'; grid: TerrainGrid }
    | { outcome: 'BAD_SHAPE'; reason: TerrainShapeReason }
    | { outcome: 'NOT_ENABLED'; cells: TerrainCell[] }
    | { outcome: 'BUFFER'; windows: TerrainBufferWindow[] };

const LETTERS: ReadonlySet<string> = new Set(TERRAIN_LETTERS);

/**
 * Reads `input` as a Terrain grid without coercing it: it must be an array of exactly 25 strings,
 * each exactly 20 characters (counted as Unicode code points), each character one of g, w, r, f.
 * A wrong count or a row that is not a string is `shape`; a right shape with any other character
 * (uppercase, space, fullwidth, emoji, anything else) is `character`. On success the grid is a new
 * array; the caller's array is never changed.
 */
export function parseTerrainGrid(input: unknown): TerrainParseResult {
    if (!Array.isArray(input) || input.length !== TERRAIN_ROWS) return { ok: false, reason: 'shape' };
    const rows: string[] = [];
    // Indexed, not every(): a hole in a sparse array is read as undefined and fails.
    for (let y = 0; y < TERRAIN_ROWS; y++) {
        const row: unknown = input[y];
        if (typeof row !== 'string' || [...row].length !== TERRAIN_COLS) return { ok: false, reason: 'shape' };
        rows.push(row);
    }
    for (const row of rows) {
        for (const ch of row) if (!LETTERS.has(ch)) return { ok: false, reason: 'character' };
    }
    return { ok: true, grid: Object.freeze(rows) };
}

/** The cells whose terrain is not grass and not in `enabled`, row by row from the top, left to right; at most 10. */
export function disabledTerrainCells(grid: TerrainGrid, enabled: readonly NonGrassTerrain[] = DEFAULT_ENABLED_TERRAINS): TerrainCell[] {
    const allowed = new Set<string>(['g', ...enabled]);
    const cells: TerrainCell[] = [];
    for (let y = 0; y < TERRAIN_ROWS; y++) {
        for (let x = 0; x < TERRAIN_COLS; x++) {
            const ch = grid[y][x];
            if (allowed.has(ch)) continue;
            cells.push({ x, y, terrain: ch as NonGrassTerrain });
            if (cells.length === TERRAIN_ERROR_CAP) return cells;
        }
    }
    return cells;
}

/**
 * The Grass Buffer: every 2 x 2 window, (x,y) to (x+1,y+1) for x 0 to 18 and y 0 to 23 (456
 * windows), may hold at most one non-grass terrain; the same terrain may repeat. Forest counts as
 * non-grass. Returns the windows that break it, row by row from the top, left to right; at most 10.
 */
export function grassBufferWindows(grid: TerrainGrid): TerrainBufferWindow[] {
    const windows: TerrainBufferWindow[] = [];
    for (let y = 0; y < TERRAIN_ROWS - 1; y++) {
        for (let x = 0; x < TERRAIN_COLS - 1; x++) {
            const found = new Set([grid[y][x], grid[y][x + 1], grid[y + 1][x], grid[y + 1][x + 1]]);
            found.delete('g');
            if (found.size < 2) continue;
            windows.push({ x, y, terrains: ([...found] as NonGrassTerrain[]).sort() });
            if (windows.length === TERRAIN_ERROR_CAP) return windows;
        }
    }
    return windows;
}

/**
 * Checks a Terrain grid in the Gate 3 order: shape and letters, then terrains not enabled, then
 * the Grass Buffer. `enabled` is the non-grass terrains allowed (grass always is); it defaults to
 * Water and Road.
 */
export function validateTerrain(input: unknown, enabled: readonly NonGrassTerrain[] = DEFAULT_ENABLED_TERRAINS): TerrainValidation {
    const parsed = parseTerrainGrid(input);
    if (!parsed.ok) return { outcome: 'BAD_SHAPE', reason: parsed.reason };
    const cells = disabledTerrainCells(parsed.grid, enabled);
    if (cells.length > 0) return { outcome: 'NOT_ENABLED', cells };
    const windows = grassBufferWindows(parsed.grid);
    if (windows.length > 0) return { outcome: 'BUFFER', windows };
    return { outcome: 'OK', grid: parsed.grid };
}
