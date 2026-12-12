import { readFileSync } from 'node:fs';
import {
    DEFAULT_ENABLED_TERRAINS,
    disabledTerrainCells,
    grassBufferWindows,
    parseTerrainGrid,
    TERRAIN_COLS,
    TERRAIN_ERROR_CAP,
    TERRAIN_LETTERS,
    TERRAIN_ROWS,
    validateTerrain,
} from '../src/model/stage/terrain-rules.js';
import type { NonGrassTerrain, TerrainBufferWindow, TerrainCell, TerrainValidation } from '../src/model/stage/terrain-rules.js';

/**
 * The Terrain parser and Grass Buffer (Phase 2.8 S3), run against every case of the shared S2
 * fixture and the owner's S3 test list (items 1 to 17, marked below).
 */

type Outcome = 'OK' | 'BAD_SHAPE' | 'NOT_ENABLED' | 'BUFFER';

interface TerrainCase {
    id: string;
    group: string;
    enabled?: NonGrassTerrain[];
    input: unknown;
    expected: { outcome: Outcome; windows?: TerrainBufferWindow[] };
}

const fixture = JSON.parse(readFileSync(new URL('./fixtures/terrain-buffer.json', import.meta.url), 'utf8')) as {
    enabled: NonGrassTerrain[];
    errorCap: number;
    cases: TerrainCase[];
};
const { cases } = fixture;

function fixtureCase(id: string): TerrainCase {
    const found = cases.find((entry) => entry.id === id);
    if (!found) throw new Error(`No fixture case ${id}`);
    return found;
}

function byGroup(group: string): TerrainCase[] {
    return cases.filter((entry) => entry.group === group);
}

/** Runs a fixture case the way production would: no `enabled` argument unless the case sets one. */
function run(entry: TerrainCase): TerrainValidation {
    return entry.enabled ? validateTerrain(entry.input, entry.enabled) : validateTerrain(entry.input);
}

const GRASS_ROW = 'g'.repeat(TERRAIN_COLS);

/** An all-grass grid with the given cells set. */
function gridWith(cells: Array<[x: number, y: number, terrain: string]>): string[] {
    const rows = Array.from({ length: TERRAIN_ROWS }, () => [...GRASS_ROW]);
    for (const [x, y, terrain] of cells) rows[y][x] = terrain;
    return rows.map((row) => row.join(''));
}

/** Independent of the code under test: every cell not grass and not enabled, row-major, uncapped. */
function scanDisabled(rows: readonly string[], enabled: readonly string[]): TerrainCell[] {
    const out: TerrainCell[] = [];
    rows.forEach((row, y) =>
        [...row].forEach((ch, x) => {
            if (ch !== 'g' && !enabled.includes(ch)) out.push({ x, y, terrain: ch as NonGrassTerrain });
        }),
    );
    return out;
}

/** Independent of the code under test: every 2x2 window with two or more non-grass terrains, uncapped. */
function scanBuffer(rows: readonly string[]): TerrainBufferWindow[] {
    const out: TerrainBufferWindow[] = [];
    for (let y = 0; y + 1 < rows.length; y++) {
        for (let x = 0; x + 1 < rows[y].length; x++) {
            const kinds = [rows[y][x], rows[y][x + 1], rows[y + 1][x], rows[y + 1][x + 1]].filter((ch) => ch !== 'g');
            const distinct = [...new Set(kinds)].sort() as NonGrassTerrain[];
            if (distinct.length > 1) out.push({ x, y, terrains: distinct });
        }
    }
    return out;
}

function deepFreeze<T>(value: T): T {
    if (value !== null && typeof value === 'object') {
        for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
        Object.freeze(value);
    }
    return value;
}

describe('terrain rules (S3): every case of the shared S2 fixture', () => {
    it('loads all 62 cases with the expected outcome counts', () => {
        expect(cases).toHaveLength(62);
        const counts: Record<string, number> = {};
        for (const entry of cases) counts[entry.expected.outcome] = (counts[entry.expected.outcome] ?? 0) + 1;
        expect(counts).toEqual({ OK: 20, BUFFER: 23, NOT_ENABLED: 3, BAD_SHAPE: 16 });
        expect(fixture.enabled).toEqual([...DEFAULT_ENABLED_TERRAINS]);
        expect(fixture.errorCap).toBe(TERRAIN_ERROR_CAP);
    });

    it.each(cases.map((entry) => [entry.id, entry] as const))('%s', (_id, entry) => {
        const result = run(entry);
        expect(result.outcome).toBe(entry.expected.outcome);
        if (result.outcome === 'BUFFER') expect(result.windows).toEqual(entry.expected.windows);
        else expect(entry.expected.windows).toBeUndefined();
        if (result.outcome === 'NOT_ENABLED') {
            expect(result.cells).toEqual(scanDisabled(entry.input as string[], entry.enabled ?? fixture.enabled).slice(0, TERRAIN_ERROR_CAP));
        }
        if (result.outcome === 'OK') expect(result.grid).toEqual(entry.input);
    });
});

describe('terrain rules (S3): shape and letters', () => {
    it('1. accepts exactly 25 rows of 20 letters from g, w, r, f, as a new array', () => {
        const input = gridWith([[0, 0, 'w'], [19, 24, 'r'], [5, 5, 'f']]);
        const parsed = parseTerrainGrid(input);
        expect(parsed).toEqual({ ok: true, grid: input });
        if (parsed.ok) expect(parsed.grid).not.toBe(input);
        expect(TERRAIN_COLS).toBe(20);
        expect(TERRAIN_ROWS).toBe(25);
        expect(TERRAIN_LETTERS).toEqual(['g', 'w', 'r', 'f']);
    });

    it('2. rejects a wrong row count as shape', () => {
        for (const id of ['malformed-24-rows', 'malformed-26-rows', 'malformed-empty-array']) {
            expect(validateTerrain(fixtureCase(id).input), id).toEqual({ outcome: 'BAD_SHAPE', reason: 'shape' });
        }
        expect(parseTerrainGrid(Array(1).fill(GRASS_ROW))).toEqual({ ok: false, reason: 'shape' });
        expect(parseTerrainGrid(Array(100).fill(GRASS_ROW))).toEqual({ ok: false, reason: 'shape' });
    });

    it('3. rejects a wrong column count as shape, including a trailing newline', () => {
        for (const id of ['malformed-row-19-chars', 'malformed-row-21-chars', 'malformed-trailing-newline', 'order-shape-before-forest-and-buffer']) {
            expect(validateTerrain(fixtureCase(id).input), id).toEqual({ outcome: 'BAD_SHAPE', reason: 'shape' });
        }
        const empty = gridWith([]);
        empty[24] = '';
        expect(parseTerrainGrid(empty)).toEqual({ ok: false, reason: 'shape' });
    });

    it('4. rejects rows that are not strings, and inputs that are not arrays, without coercing them', () => {
        for (const id of ['malformed-number-row', 'malformed-null-row', 'malformed-object', 'malformed-long-string', 'malformed-nested-array']) {
            expect(validateTerrain(fixtureCase(id).input), id).toEqual({ outcome: 'BAD_SHAPE', reason: 'shape' });
        }
        const sparse = gridWith([]);
        delete sparse[7];
        const boxed = gridWith([]) as unknown[];
        boxed[3] = new String(GRASS_ROW);
        const withUndefined = gridWith([]) as unknown[];
        withUndefined[0] = undefined;
        for (const input of [undefined, null, 0, true, GRASS_ROW.repeat(25), {}, { length: 25 }, sparse, boxed, withUndefined]) {
            expect(validateTerrain(input)).toEqual({ outcome: 'BAD_SHAPE', reason: 'shape' });
        }
    });

    it('5. rejects a character outside g, w, r, f as character', () => {
        for (const ch of ['x', '0', '-', '.', '\t', ' ', '\u0000', 'é']) {
            expect(validateTerrain(gridWith([[4, 9, ch]])), JSON.stringify(ch)).toEqual({ outcome: 'BAD_SHAPE', reason: 'character' });
        }
    });

    it('6. rejects uppercase, a space, a fullwidth g and an emoji', () => {
        for (const id of ['malformed-uppercase', 'malformed-space', 'malformed-fullwidth-g']) {
            expect(validateTerrain(fixtureCase(id).input), id).toEqual({ outcome: 'BAD_SHAPE', reason: 'character' });
        }
        // The fixture's emoji row is 19 code points long, so it fails on its length first.
        expect(validateTerrain(fixtureCase('malformed-emoji').input)).toEqual({ outcome: 'BAD_SHAPE', reason: 'shape' });
        for (const ch of ['W', 'R', 'F', 'G', ' ', 'ｇ', '\u{1F332}']) {
            expect(validateTerrain(gridWith([[2, 2, ch]])), JSON.stringify(ch)).toEqual({ outcome: 'BAD_SHAPE', reason: 'character' });
        }
    });
});

describe('terrain rules (S3): enabled terrains', () => {
    it('7. rejects Forest by default, listing the Forest cells row-major', () => {
        expect(DEFAULT_ENABLED_TERRAINS).toEqual(['w', 'r']);
        expect(Object.isFrozen(DEFAULT_ENABLED_TERRAINS)).toBe(true);
        const single = gridWith([[7, 3, 'f']]);
        expect(validateTerrain(single)).toEqual({ outcome: 'NOT_ENABLED', cells: [{ x: 7, y: 3, terrain: 'f' }] });
        const nextToWater = fixtureCase('forest-disabled-next-to-water');
        expect(validateTerrain(nextToWater.input)).toEqual({ outcome: 'NOT_ENABLED', cells: scanDisabled(nextToWater.input as string[], ['w', 'r']) });
        // Water or Road can be turned off too; grass never can.
        expect(validateTerrain(gridWith([[1, 1, 'r']]), ['w'])).toEqual({ outcome: 'NOT_ENABLED', cells: [{ x: 1, y: 1, terrain: 'r' }] });
        expect(validateTerrain(gridWith([]), [])).toMatchObject({ outcome: 'OK' });
    });

    it('8. with Forest enabled, the five forest-enabled-rule cases count Forest as non-grass; without it they fail NOT_ENABLED', () => {
        const forestCases = byGroup('forest-enabled-rule');
        expect(forestCases).toHaveLength(5);
        for (const entry of forestCases) {
            expect(entry.enabled, entry.id).toEqual(['w', 'r', 'f']);
            const result = validateTerrain(entry.input, entry.enabled);
            expect(result.outcome, entry.id).toBe(entry.expected.outcome);
            if (result.outcome === 'BUFFER') expect(result.windows, entry.id).toEqual(entry.expected.windows);
            expect(validateTerrain(entry.input).outcome, `${entry.id} by default`).toBe('NOT_ENABLED');
        }
        // The same Forest/Water touch is NOT_ENABLED by default and BUFFER once Forest is enabled.
        const touch = fixtureCase('forest-disabled-next-to-water').input;
        expect(validateTerrain(touch).outcome).toBe('NOT_ENABLED');
        expect(validateTerrain(touch, ['w', 'r', 'f']).outcome).toBe('BUFFER');
    });
});

describe('terrain rules (S3): Grass Buffer', () => {
    it('9. checks every one of the 456 windows, including the last column and the last row', () => {
        let checked = 0;
        for (let y = 0; y < TERRAIN_ROWS - 1; y++) {
            for (let x = 0; x < TERRAIN_COLS - 1; x++) {
                // A diagonal Water/Road pair shares exactly one window: the one at (x,y).
                const result = validateTerrain(gridWith([[x, y, 'w'], [x + 1, y + 1, 'r']]));
                expect(result, `(${x},${y})`).toEqual({ outcome: 'BUFFER', windows: [{ x, y, terrains: ['r', 'w'] }] });
                checked++;
            }
        }
        expect(checked).toBe(456);
    });

    it('10. rejects every distance-1 pair in the fixture with the expected windows', () => {
        const d1 = byGroup('buffer-distance-1');
        expect(d1).toHaveLength(16);
        for (const entry of d1) expect(validateTerrain(entry.input), entry.id).toEqual({ outcome: 'BUFFER', windows: entry.expected.windows });
    });

    it('11. accepts every distance-2 pair in the fixture', () => {
        const d2 = byGroup('buffer-distance-2');
        expect(d2).toHaveLength(8);
        for (const entry of d2) expect(validateTerrain(entry.input).outcome, entry.id).toBe('OK');
    });

    it('12. rejects all 8 neighbours at distance 1 and accepts all 16 cells at distance 2, also at edges and corners', () => {
        const centres: Array<[number, number]> = [[10, 12], [0, 0], [19, 0], [0, 24], [19, 24], [10, 0], [10, 24], [0, 12], [19, 12]];
        for (const [cx, cy] of centres) {
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const x = cx + dx;
                    const y = cy + dy;
                    if ((dx === 0 && dy === 0) || x < 0 || y < 0 || x >= TERRAIN_COLS || y >= TERRAIN_ROWS) continue;
                    const rows = gridWith([[cx, cy, 'w'], [x, y, 'r']]);
                    const result = validateTerrain(rows);
                    const label = `water (${cx},${cy}) road (${x},${y})`;
                    if (Math.max(Math.abs(dx), Math.abs(dy)) === 1) expect(result, label).toEqual({ outcome: 'BUFFER', windows: scanBuffer(rows) });
                    else expect(result.outcome, label).toBe('OK');
                }
            }
        }
        for (const dir of ['east', 'west', 'north', 'south', 'northeast', 'northwest', 'southeast', 'southwest', 'corner-top-left', 'corner-top-right', 'corner-bottom-left', 'corner-bottom-right', 'edge-top', 'edge-bottom', 'edge-left', 'edge-right']) {
            expect(validateTerrain(fixtureCase(`buffer-d1-${dir}`).input).outcome, dir).toBe('BUFFER');
        }
    });

    it('13. lists windows row by row from the top, left to right, each with its terrains sorted', () => {
        const entry = fixtureCase('order-y-before-x');
        expect(validateTerrain(entry.input)).toEqual({ outcome: 'BUFFER', windows: entry.expected.windows });
        const rows = gridWith([[17, 1, 'w'], [18, 2, 'r'], [2, 3, 'r'], [3, 4, 'w'], [5, 1, 'r'], [6, 1, 'w']]);
        const result = validateTerrain(rows);
        expect(result).toEqual({ outcome: 'BUFFER', windows: scanBuffer(rows) });
        if (result.outcome !== 'BUFFER') throw new Error('expected BUFFER');
        const keys = result.windows.map((w) => w.y * 100 + w.x);
        expect(keys).toEqual([...keys].sort((a, b) => a - b));
        for (const w of result.windows) expect(w.terrains).toEqual([...w.terrains].sort());
        // Worked by hand: the horizontal pair at (5,1)-(6,1) shares windows (5,0) and (5,1); each diagonal pair shares one.
        expect(result.windows).toEqual([
            { x: 5, y: 0, terrains: ['r', 'w'] },
            { x: 5, y: 1, terrains: ['r', 'w'] },
            { x: 17, y: 1, terrains: ['r', 'w'] },
            { x: 2, y: 3, terrains: ['r', 'w'] },
        ]);
    });

    it('14. caps windows and Forest cells at 10, keeping the first 10 in row-major order', () => {
        for (const id of ['cap-checkerboard-water-road', 'cap-crosses-rows']) {
            const entry = fixtureCase(id);
            const all = scanBuffer(entry.input as string[]);
            expect(all.length, id).toBeGreaterThan(TERRAIN_ERROR_CAP);
            expect(validateTerrain(entry.input), id).toEqual({ outcome: 'BUFFER', windows: all.slice(0, TERRAIN_ERROR_CAP) });
        }
        const allForest = fixtureCase('forest-disabled-all-forest').input as string[];
        expect(scanDisabled(allForest, ['w', 'r'])).toHaveLength(500);
        expect(validateTerrain(allForest)).toEqual({
            outcome: 'NOT_ENABLED',
            cells: Array.from({ length: 10 }, (_, x) => ({ x, y: 0, terrain: 'f' })),
        });
        // Below the cap, every cell is listed.
        const nine = gridWith(Array.from({ length: 9 }, (_, i) => [i * 2, 20, 'f'] as [number, number, string]));
        expect(validateTerrain(nine)).toEqual({ outcome: 'NOT_ENABLED', cells: scanDisabled(nine, ['w', 'r']) });
        expect(scanDisabled(nine, ['w', 'r'])).toHaveLength(9);
    });
});

describe('terrain rules (S3): order, purity and determinism', () => {
    it('15. checks shape and letters first, then enabled terrains, then the Grass Buffer', () => {
        expect(validateTerrain(fixtureCase('order-shape-before-forest-and-buffer').input)).toEqual({ outcome: 'BAD_SHAPE', reason: 'shape' });
        expect(validateTerrain(fixtureCase('order-forest-before-buffer').input)).toEqual({
            outcome: 'NOT_ENABLED',
            cells: [{ x: 3, y: 3, terrain: 'f' }],
        });
        // A bad letter beats Forest and a buffer break; Forest beats a buffer break; only then the buffer.
        const both: Array<[number, number, string]> = [[3, 3, 'f'], [10, 12, 'w'], [11, 12, 'r']];
        expect(validateTerrain(gridWith([...both, [0, 0, 'X']]))).toEqual({ outcome: 'BAD_SHAPE', reason: 'character' });
        expect(validateTerrain(gridWith(both)).outcome).toBe('NOT_ENABLED');
        expect(validateTerrain(gridWith(both), ['w', 'r', 'f']).outcome).toBe('BUFFER');
        expect(validateTerrain(gridWith([[10, 12, 'w'], [11, 12, 'r']])).outcome).toBe('BUFFER');
        // The steps on their own agree.
        const parsed = parseTerrainGrid(gridWith(both));
        if (!parsed.ok) throw new Error('expected a grid');
        expect(disabledTerrainCells(parsed.grid)).toEqual([{ x: 3, y: 3, terrain: 'f' }]);
        expect(grassBufferWindows(parsed.grid)).toEqual(scanBuffer(parsed.grid));
    });

    it('16. never changes its input, even a frozen one', () => {
        for (const entry of cases) {
            const before = JSON.stringify(entry.input);
            const input = deepFreeze(structuredClone(entry.input));
            const enabled = entry.enabled ? Object.freeze([...entry.enabled]) : undefined;
            expect(() => validateTerrain(input, enabled), entry.id).not.toThrow();
            expect(JSON.stringify(input), entry.id).toBe(before);
            if (enabled) expect(enabled, entry.id).toEqual(entry.enabled);
        }
        const mine = gridWith([[0, 0, 'w'], [1, 1, 'r']]);
        const copy = [...mine];
        validateTerrain(mine);
        parseTerrainGrid(mine);
        expect(mine).toEqual(copy);
        expect(DEFAULT_ENABLED_TERRAINS).toEqual(['w', 'r']);
    });

    it('17. gives identical results on repeated calls, and keeps no state between them', () => {
        for (const entry of cases) {
            const first = run(entry);
            const second = run(entry);
            expect(second, entry.id).toEqual(first);
            // Changing one result must not reach the next call.
            if (first.outcome === 'BUFFER') first.windows.splice(0, first.windows.length, { x: 99, y: 99, terrains: [] });
            if (first.outcome === 'NOT_ENABLED') first.cells.length = 0;
            expect(run(entry), entry.id).toEqual(second);
        }
    });
});
