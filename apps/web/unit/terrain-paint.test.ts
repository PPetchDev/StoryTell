import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { cellAtPoint, cellOf, COLS, grassGrid, isValidGrid, MAP_H, MAP_W, paintCell, paintLine, ROWS, sameGrid } from '../lib/terrain';
import { buildTerrainIndex, resolveDisplayGrid } from '../lib/terrain-resolve';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../public/tiles/map/v1/${path}/metadata.json`, import.meta.url), 'utf8'));
const indexes = { water: buildTerrainIndex(read('water-grass-pro-r2')), road: buildTerrainIndex(read('grass-road-pro')) };

describe('terrain painting and grid mapping', () => {
    it('is 500 logical cells, 640 x 800 px', () => {
        expect(COLS * ROWS).toBe(500);
        expect([MAP_W, MAP_H]).toEqual([640, 800]);
        expect(isValidGrid(grassGrid())).toBe(true);
    });
    it('maps pixels to cells and rejects outside points', () => {
        expect(cellAtPoint(0, 0)).toEqual([0, 0]);
        expect(cellAtPoint(31, 31)).toEqual([0, 0]);
        expect(cellAtPoint(32, 64)).toEqual([1, 2]);
        expect(cellAtPoint(639, 799)).toEqual([19, 24]);
        expect(cellAtPoint(640, 10)).toBeNull();
        expect(cellAtPoint(-1, 10)).toBeNull();
    });
    it('paints one cell and does not mutate the input', () => {
        const start = grassGrid();
        const result = paintCell(start, 3, 4, 'w');
        expect(result.changed).toBe(true);
        expect(cellOf(result.grid, 3, 4)).toBe('w');
        expect(cellOf(start, 3, 4)).toBe('g');
        expect(paintCell(result.grid, 3, 4, 'w').changed).toBe(false);
    });
    it('Grass erases', () => {
        const water = paintCell(grassGrid(), 3, 4, 'w').grid;
        const erased = paintCell(water, 3, 4, 'g');
        expect(erased.changed).toBe(true);
        expect(sameGrid(erased.grid, grassGrid())).toBe(true);
    });
    it('a drag fills the cells between two points, even a fast one', () => {
        const result = paintLine(grassGrid(), [1, 1], [8, 1], 'r');
        for (let x = 1; x <= 8; x++) expect(cellOf(result.grid, x, 1)).toBe('r');
        expect(cellOf(result.grid, 9, 1)).toBe('g');
    });
});

describe('Grass Buffer in the editor', () => {
    it('refuses Road next to Water, side and corner', () => {
        const water = paintCell(grassGrid(), 5, 5, 'w').grid;
        for (const [x, y] of [[6, 5], [5, 6], [6, 6], [4, 4]]) {
            const result = paintCell(water, x, y, 'r');
            expect(result.blocked).toBe(true);
            expect(result.changed).toBe(false);
            expect(sameGrid(result.grid, water)).toBe(true);
        }
    });
    it('allows Road with one Grass cell between', () => {
        const water = paintCell(grassGrid(), 5, 5, 'w').grid;
        expect(paintCell(water, 7, 5, 'r').blocked).toBe(false);
    });
    it('a drag skips refused cells and keeps the allowed ones', () => {
        const water = paintCell(grassGrid(), 5, 4, 'w').grid;
        const result = paintLine(water, [2, 5], [9, 5], 'r');
        expect(result.blocked).toBe(true);
        expect(cellOf(result.grid, 2, 5)).toBe('r');
        for (const x of [4, 5, 6]) expect(cellOf(result.grid, x, 5)).toBe('g');
        expect(cellOf(result.grid, 8, 5)).toBe('r');
        expect(isValidGrid(result.grid)).toBe(true);
    });
    it('Water next to Water and Road next to Road are fine', () => {
        const wide = paintLine(grassGrid(), [0, 0], [5, 0], 'w');
        expect(wide.blocked).toBe(false);
        expect(paintLine(wide.grid, [0, 3], [5, 3], 'r').blocked).toBe(false);
    });
});

describe('autotile resolution from painted Terrain', () => {
    it('draws 546 tiles from 500 cells', () => {
        const resolved = resolveDisplayGrid(grassGrid(), indexes);
        expect(resolved.ok).toBe(true);
        if (resolved.ok) expect(resolved.tiles).toHaveLength(546);
    });
    it('a painted Water cell changes the 4 tiles on its corners only', () => {
        const before = resolveDisplayGrid(grassGrid(), indexes);
        const after = resolveDisplayGrid(paintCell(grassGrid(), 5, 5, 'w').grid, indexes);
        if (!before.ok || !after.ok) throw new Error('resolve failed');
        const changed = after.tiles.flatMap((tile, index) => (JSON.stringify(tile) !== JSON.stringify(before.tiles[index]) ? [index] : []));
        const cols = after.cols;
        expect(changed.sort((a, b) => a - b)).toEqual([5 * cols + 5, 5 * cols + 6, 6 * cols + 5, 6 * cols + 6]);
        expect(after.tiles.filter((tile) => tile.set === 'water')).toHaveLength(4);
    });
    it('connected Water and Road resolve with no gaps (every tile resolves)', () => {
        let grid = paintLine(grassGrid(), [2, 2], [10, 2], 'w').grid;
        grid = paintLine(grid, [2, 6], [10, 6], 'r').grid;
        const resolved = resolveDisplayGrid(grid, indexes);
        expect(resolved.ok).toBe(true);
        if (resolved.ok) {
            expect(resolved.tiles.some((tile) => tile.set === 'road')).toBe(true);
            expect(resolved.tiles.some((tile) => tile.set === 'water')).toBe(true);
        }
    });
});
