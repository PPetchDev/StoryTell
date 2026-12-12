// Terrain metadata resolver (Phase 2.8 S4a). Pure: no fs, no network, no logging, no globals.
//
// A Terrain Map is a logical grid of 20x25 cells (32px). It is drawn on a dual "display grid" of
// 21x26 = 546 tiles: display vertex (i,j) sits on the corner shared by four logical cells, and
// its tile comes from the tileset metadata, looked up by (terrain set, corner key).
//
// Rules (Phase 2.5 / 2.6):
//  - Lookup is by the corner key built from the metadata's own `corners` and read through its
//    own `bounding_box`. Never by tile identifier, array position or any invented mask.
//  - A corner key is NW NE SW SE, each "U" (grass, upper) or "L" (lower terrain of the set).
//  - Four grass cells -> UUUU. Exactly one distinct lower terrain -> that terrain's corners are L.
//    Two or more distinct lower terrains in one 2x2 -> invalid.
//  - Unsupported or invalid input never picks an arbitrary tile. It fails closed to grass (UUUU)
//    and says why in `reason`. Callers decide whether and where to log it.
//  - Whether a terrain may be painted (Forest is disabled in v1) is NOT decided here.

export type TerrainSet = 'water' | 'road' | 'forest';
export type TerrainChar = 'g' | 'w' | 'r' | 'f';
export type CornerKey = string; // four characters from "U" and "L", in NW NE SW SE order

export interface TileBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export type ResolveReason =
    | 'resolved' // the requested tile was found in the metadata
    | 'grass' // all four corners are grass
    | 'mixed-terrains' // two or more distinct lower terrains in one 2x2: invalid, fell back to grass
    | 'unknown-terrain' // a cell character is not g, w, r or f: fell back to grass
    | 'unsupported-corner-key' // the metadata has no tile for this key: fell back to grass
    | 'unknown-set' // the terrain set is not known: fell back to grass
    | 'invalid-metadata'; // the metadata is unusable for this set: fell back to grass

export interface TileResolution {
    /** True only when the requested terrain tile was found. Grass (UUUU) itself is also true. */
    readonly ok: boolean;
    /** The set whose atlas the box belongs to ("grass" means the UUUU tile of any supplied set). */
    readonly set: TerrainSet | 'grass' | null;
    readonly cornerKey: CornerKey;
    /** Source rectangle in the atlas, copied from the metadata. Null only if no grass tile exists. */
    readonly box: TileBox | null;
    readonly reason: ResolveReason;
    /** Short text for development/debugging. Not for users. */
    readonly detail?: string;
}

export interface TerrainIndex {
    readonly ok: boolean;
    readonly reason?: string;
    /** corner key -> box. Built only from the metadata's `corners` and `bounding_box`. */
    readonly tiles: ReadonlyMap<CornerKey, TileBox>;
}

export type TerrainIndexes = Partial<Record<TerrainSet, TerrainIndex>>;

export const LOGICAL_COLS = 20;
export const LOGICAL_ROWS = 25;
export const CELL_PX = 32;
export const DISPLAY_COLS = LOGICAL_COLS + 1; // 21
export const DISPLAY_ROWS = LOGICAL_ROWS + 1; // 26
export const DISPLAY_TILES = DISPLAY_COLS * DISPLAY_ROWS; // 546

export const GRASS_KEY: CornerKey = 'UUUU';

const SET_OF_CHAR: Readonly<Record<string, TerrainSet | undefined>> = {
    w: 'water',
    r: 'road',
    f: 'forest',
};

// Order used to find a grass (UUUU) tile when only the grass is needed.
const GRASS_SEARCH_ORDER: readonly TerrainSet[] = ['water', 'road', 'forest'];

const CORNERS = ['NW', 'NE', 'SW', 'SE'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBoxNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Build the (corner key -> box) index of one terrain set from its parsed metadata.
 * Reads only `tileset_data.tiles[*].corners` and `.bounding_box`. Does not mutate the input.
 * Any structural problem (a bad corner value, a bad box, a duplicate key) makes the whole index
 * invalid, so nothing half-trusted is ever used.
 */
export function buildTerrainIndex(metadata: unknown): TerrainIndex {
    const fail = (reason: string): TerrainIndex => ({ ok: false, reason, tiles: new Map() });
    if (!isRecord(metadata) || !isRecord(metadata.tileset_data)) return fail('missing tileset_data');
    const tiles = metadata.tileset_data.tiles;
    if (!Array.isArray(tiles) || tiles.length === 0) return fail('missing tiles');

    const out = new Map<CornerKey, TileBox>();
    for (const tile of tiles) {
        if (!isRecord(tile) || !isRecord(tile.corners) || !isRecord(tile.bounding_box)) {
            return fail('tile without corners or bounding_box');
        }
        let key = '';
        for (const corner of CORNERS) {
            const value = tile.corners[corner];
            if (value === 'upper') key += 'U';
            else if (value === 'lower') key += 'L';
            else return fail(`bad corner value at ${corner}`);
        }
        const { x, y, width, height } = tile.bounding_box;
        if (!isBoxNumber(x) || !isBoxNumber(y) || !isBoxNumber(width) || !isBoxNumber(height) || width === 0 || height === 0) {
            return fail(`bad bounding_box for ${key}`);
        }
        if (out.has(key)) return fail(`duplicate corner key ${key}`);
        out.set(key, Object.freeze({ x, y, width, height }));
    }
    return { ok: true, tiles: out };
}

function grassFallback(indexes: TerrainIndexes, reason: ResolveReason, detail: string, preferred?: TerrainSet): TileResolution {
    const order = preferred ? [preferred, ...GRASS_SEARCH_ORDER.filter((s) => s !== preferred)] : GRASS_SEARCH_ORDER;
    for (const set of order) {
        const index = indexes[set];
        const box = index?.ok ? index.tiles.get(GRASS_KEY) : undefined;
        if (box) {
            return { ok: false, set: 'grass', cornerKey: GRASS_KEY, box: { ...box }, reason, detail };
        }
    }
    return { ok: false, set: null, cornerKey: GRASS_KEY, box: null, reason, detail: `${detail}; no grass tile available` };
}

/** Resolve one tile of one terrain set by its corner key. */
export function resolveCornerKey(indexes: TerrainIndexes, set: TerrainSet, cornerKey: CornerKey): TileResolution {
    const index = indexes[set];
    if (!index) return grassFallback(indexes, 'unknown-set', `no index for set ${String(set)}`);
    if (!index.ok) return grassFallback(indexes, 'invalid-metadata', `${set}: ${index.reason ?? 'invalid'}`);
    const box = index.tiles.get(cornerKey);
    if (!box) return grassFallback(indexes, 'unsupported-corner-key', `${set} has no tile for ${cornerKey}`, set);
    if (cornerKey === GRASS_KEY) return { ok: true, set: 'grass', cornerKey, box: { ...box }, reason: 'grass' };
    return { ok: true, set, cornerKey, box: { ...box }, reason: 'resolved' };
}

/** Resolve the tile for one 2x2 corner configuration, cells given in NW, NE, SW, SE order. */
export function resolveCorners(indexes: TerrainIndexes, cells: readonly [string, string, string, string]): TileResolution {
    const lower = new Set<TerrainSet>();
    for (const cell of cells) {
        if (cell === 'g') continue;
        const set = SET_OF_CHAR[cell];
        if (!set) return grassFallback(indexes, 'unknown-terrain', `unknown terrain character ${JSON.stringify(cell)}`);
        lower.add(set);
    }
    if (lower.size === 0) return resolveCornerKey(indexes, firstGrassSet(indexes), GRASS_KEY);
    if (lower.size > 1) {
        return grassFallback(indexes, 'mixed-terrains', `mixed terrains ${[...lower].sort().join('+')} in one corner configuration`);
    }
    const [set] = [...lower] as [TerrainSet];
    const key = cells.map((cell) => (cell === 'g' ? 'U' : 'L')).join('');
    return resolveCornerKey(indexes, set, key);
}

// All sets carry the same grass tile; pick the first set that has an index, in a fixed order.
function firstGrassSet(indexes: TerrainIndexes): TerrainSet {
    return GRASS_SEARCH_ORDER.find((set) => indexes[set]?.ok) ?? GRASS_SEARCH_ORDER[0]!;
}

export interface DisplayGridResult {
    readonly ok: boolean;
    readonly reason?: string;
    readonly cols: number; // display columns (logical columns + 1)
    readonly rows: number; // display rows (logical rows + 1)
    /** Row-major, length cols * rows (546 for a 20x25 grid). Empty if the grid is invalid. */
    readonly tiles: readonly TileResolution[];
}

function cellAt(grid: readonly string[], col: number, row: number): string {
    // Clamp at the edges so terrain continues outward (Phase 2.5).
    const r = Math.min(Math.max(row, 0), grid.length - 1);
    const line = grid[r]!;
    const c = Math.min(Math.max(col, 0), line.length - 1);
    return line[c]!;
}

/**
 * Resolve every display tile of a logical grid (rows of equal length, one character per cell).
 * Display vertex (i,j): NW = cell (i-1,j-1), NE = (i,j-1), SW = (i-1,j), SE = (i,j), clamped.
 * A grid that is not a non-empty rectangle of strings yields no tiles (ok false).
 * Does not mutate the grid or the indexes.
 */
export function resolveDisplayGrid(grid: readonly string[], indexes: TerrainIndexes): DisplayGridResult {
    const bad = (reason: string): DisplayGridResult => ({ ok: false, reason, cols: 0, rows: 0, tiles: [] });
    if (!Array.isArray(grid) || grid.length === 0) return bad('empty grid');
    const width = typeof grid[0] === 'string' ? grid[0].length : 0;
    if (width === 0) return bad('empty row');
    for (const line of grid) {
        if (typeof line !== 'string' || line.length !== width) return bad('grid is not a rectangle of strings');
    }
    const cols = width + 1;
    const rows = grid.length + 1;
    const tiles: TileResolution[] = [];
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            tiles.push(
                resolveCorners(indexes, [
                    cellAt(grid, i - 1, j - 1), // NW
                    cellAt(grid, i, j - 1), // NE
                    cellAt(grid, i - 1, j), // SW
                    cellAt(grid, i, j), // SE
                ]),
            );
        }
    }
    return { ok: tiles.every((tile) => tile.ok), cols, rows, tiles };
}
