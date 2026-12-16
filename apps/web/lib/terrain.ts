import {
    grassBufferWindows,
    TERRAIN_COLS,
    TERRAIN_ROWS,
    validateTerrain,
} from '../../api/src/model/stage/terrain-rules';
import { CELL_PX } from './terrain-resolve';

// The Terrain of the Map (CONTEXT.md, "Terrain"): the ground between the Places, one letter a cell.
// The grid is 25 rows of 20 letters (500 logical cells); the validation is the API's own
// (apps/api/src/model/stage/terrain-rules.ts), imported, never copied, so editor and API agree.

export const COLS = TERRAIN_COLS;
export const ROWS = TERRAIN_ROWS;
export const MAP_W = COLS * CELL_PX; // 640
export const MAP_H = ROWS * CELL_PX; // 800

/** The Terrain a cell can hold in this slice. Forest is not offered (not enabled). */
export type Brush = 'g' | 'w' | 'r';

export const BRUSHES: readonly { letter: Brush; label: string }[] = [
    { letter: 'g', label: 'Grass' },
    { letter: 'w', label: 'Water' },
    { letter: 'r', label: 'Road' },
];

export type Grid = readonly string[];

/** Plain Grass everywhere: what a Story has until the author draws. */
export function grassGrid(): Grid {
    return Array.from({ length: ROWS }, () => 'g'.repeat(COLS));
}

export const inGrid = (x: number, y: number) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < COLS && y >= 0 && y < ROWS;

export function cellOf(grid: Grid, x: number, y: number): string {
    return grid[y]?.[x] ?? 'g';
}

export function sameGrid(a: Grid, b: Grid): boolean {
    return a.length === b.length && a.every((row, index) => row === b[index]);
}

/** True when the API would take this grid (Grass, Water, Road only, and the Grass Buffer holds). */
export function isValidGrid(grid: unknown): boolean {
    return validateTerrain(grid).outcome === 'OK';
}

export type PaintResult = { grid: Grid; changed: boolean; blocked: false } | { grid: Grid; changed: false; blocked: true };

/**
 * Paints one cell. A paint that would put two different non-Grass Terrains in one 2 x 2 window
 * (the Grass Buffer) is refused: the grid comes back as it was, `blocked` true. Painting a cell
 * with what it already holds changes nothing. Never changes `grid`.
 */
export function paintCell(grid: Grid, x: number, y: number, brush: Brush): PaintResult {
    if (!inGrid(x, y) || cellOf(grid, x, y) === brush) return { grid, changed: false, blocked: false };
    const next = grid.map((row, index) => (index === y ? row.slice(0, x) + brush + row.slice(x + 1) : row));
    if (brush !== 'g' && grassBufferWindows(next).length > 0) return { grid, changed: false, blocked: true };
    return { grid: next, changed: true, blocked: false };
}

/** The cells on the straight line from (x0,y0) to (x1,y1), both ends included, so a quick drag leaves no gaps. */
export function cellsBetween(x0: number, y0: number, x1: number, y1: number): [number, number][] {
    const cells: [number, number][] = [];
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let step = 0; step <= steps; step++) {
        const t = steps === 0 ? 0 : step / steps;
        const cell: [number, number] = [Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t)];
        const last = cells[cells.length - 1];
        if (!last || last[0] !== cell[0] || last[1] !== cell[1]) cells.push(cell);
    }
    return cells;
}

/** Paints a line of cells; returns the grid and whether any cell was refused by the Grass Buffer. */
export function paintLine(grid: Grid, from: [number, number], to: [number, number], brush: Brush): { grid: Grid; changed: boolean; blocked: boolean } {
    let current = grid;
    let changed = false;
    let blocked = false;
    for (const [x, y] of cellsBetween(from[0], from[1], to[0], to[1])) {
        const result = paintCell(current, x, y, brush);
        current = result.grid;
        changed ||= result.changed;
        blocked ||= result.blocked;
    }
    return { grid: current, changed, blocked };
}

/** The cell under a point of the canvas (px from its top-left), or null outside it. */
export function cellAtPoint(px: number, py: number): [number, number] | null {
    const x = Math.floor(px / CELL_PX);
    const y = Math.floor(py / CELL_PX);
    return inGrid(x, y) ? [x, y] : null;
}
