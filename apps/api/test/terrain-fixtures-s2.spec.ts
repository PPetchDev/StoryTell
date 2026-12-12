import { readFileSync } from 'node:fs';

/**
 * Schema and consistency checks for the shared Terrain fixture (Phase 2.8 S2).
 * The fixture is shared with apps/web; behaviour of the parser and checkBuffer is tested in S3,
 * not here. These checks only prove the data is well formed and agrees with itself.
 */

type Outcome = 'OK' | 'BAD_SHAPE' | 'NOT_ENABLED' | 'BUFFER';

interface Window {
    x: number;
    y: number;
    terrains: string[];
}

interface TerrainCase {
    id: string;
    group: string;
    description: string;
    enabled?: string[];
    gate3: string[];
    input: unknown;
    expected: { outcome: Outcome; windows?: Window[] };
    derivation: string;
}

interface TerrainFixture {
    schemaVersion: number;
    description: string;
    grid: { cols: number; rows: number };
    alphabet: string[];
    enabled: string[];
    outcomes: Outcome[];
    errorCap: number;
    refs: Record<string, string>;
    cases: TerrainCase[];
}

const FILE = new URL('./fixtures/terrain-buffer.json', import.meta.url);
const raw = readFileSync(FILE, 'utf8');
const fixture = JSON.parse(raw) as TerrainFixture;
const { cases } = fixture;

const CASE_KEYS = ['id', 'group', 'description', 'enabled', 'gate3', 'input', 'expected', 'derivation'];
const GROUPS = [
    'valid',
    'whole-grid',
    'buffer-distance-1',
    'buffer-distance-2',
    'forest-disabled',
    'forest-enabled-rule',
    'malformed',
    'validation-order',
    'error-cap-order',
];

/** Exactly 25 strings of exactly 20 letters from the alphabet (no flags, so `$` is the true end). */
function isGridShape(input: unknown): input is string[] {
    return Array.isArray(input) && input.length === 25 && input.every((row) => typeof row === 'string' && /^[gwrf]{20}$/.test(row));
}

function enabledOf(entry: TerrainCase): string[] {
    return entry.enabled ?? fixture.enabled;
}

function usesDisabled(entry: TerrainCase): boolean {
    const allowed = new Set(['g', ...enabledOf(entry)]);
    return (entry.input as string[]).some((row) => [...row].some((ch) => !allowed.has(ch)));
}

function byGroup(group: string): TerrainCase[] {
    return cases.filter((entry) => entry.group === group);
}

describe('terrain fixture (S2): file and top level', () => {
    it('is canonical JSON, so every reader sees the same bytes', () => {
        expect(raw.replace(/\r\n/g, '\n')).toBe(JSON.stringify(fixture, null, 2) + '\n');
    });

    it('declares the 20x25 grid, the gwrf alphabet and Water/Road enabled with Forest off', () => {
        expect(Object.keys(fixture).sort()).toEqual(
            ['alphabet', 'cases', 'description', 'enabled', 'errorCap', 'grid', 'outcomes', 'refs', 'schemaVersion'].sort(),
        );
        expect(fixture.schemaVersion).toBe(1);
        expect(fixture.grid).toEqual({ cols: 20, rows: 25 });
        expect(fixture.alphabet).toEqual(['g', 'w', 'r', 'f']);
        expect(fixture.enabled).toEqual(['w', 'r']);
        expect(fixture.outcomes).toEqual(['OK', 'BAD_SHAPE', 'NOT_ENABLED', 'BUFFER']);
        expect(fixture.errorCap).toBe(10);
    });

    it('never names an HTTP status or error code', () => {
        expect(raw).not.toMatch(/\b(400|409|422)\b|\d{3}\.\d{3}\.\d{3}/);
    });
});

describe('terrain fixture (S2): cases', () => {
    it('has unique, kebab-case ids', () => {
        const ids = cases.map((entry) => entry.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    });

    it('gives every case only the known fields, a known group, a Gate 3 reference and a derivation', () => {
        for (const entry of cases) {
            for (const key of Object.keys(entry)) expect(CASE_KEYS, `${entry.id}: ${key}`).toContain(key);
            expect(GROUPS, entry.id).toContain(entry.group);
            expect(entry.description.length, entry.id).toBeGreaterThan(0);
            expect(entry.derivation.length, entry.id).toBeGreaterThan(0);
            expect(entry.gate3.length, entry.id).toBeGreaterThan(0);
            for (const ref of entry.gate3) expect(fixture.refs, `${entry.id}: ${ref}`).toHaveProperty([ref]);
            expect(fixture.outcomes, entry.id).toContain(entry.expected.outcome);
            if (entry.enabled) for (const ch of entry.enabled) expect(['w', 'r', 'f'], entry.id).toContain(ch);
        }
    });

    it('represents every group', () => {
        for (const group of GROUPS) expect(byGroup(group).length, group).toBeGreaterThan(0);
    });

    it('uses an exact 20x25 grid for every case that is not BAD_SHAPE', () => {
        for (const entry of cases.filter((e) => e.expected.outcome !== 'BAD_SHAPE')) {
            const grid = entry.input as string[];
            expect(isGridShape(grid), entry.id).toBe(true);
            expect(grid).toHaveLength(fixture.grid.rows);
            for (const row of grid) expect([...row]).toHaveLength(fixture.grid.cols);
        }
    });

    it('gives BAD_SHAPE only to inputs that are not 25 rows of 20 gwrf letters', () => {
        for (const entry of cases.filter((e) => e.expected.outcome === 'BAD_SHAPE')) {
            expect(isGridShape(entry.input), entry.id).toBe(false);
            expect(entry.expected.windows, entry.id).toBeUndefined();
        }
    });

    it('gives NOT_ENABLED only to well-shaped grids that use a terrain not enabled', () => {
        for (const entry of cases.filter((e) => e.expected.outcome === 'NOT_ENABLED')) {
            expect(isGridShape(entry.input), entry.id).toBe(true);
            expect(usesDisabled(entry), entry.id).toBe(true);
            expect(entry.expected.windows, entry.id).toBeUndefined();
        }
    });

    it('gives OK and BUFFER only to grids that use enabled terrains; OK lists no windows', () => {
        for (const entry of cases.filter((e) => e.expected.outcome === 'OK' || e.expected.outcome === 'BUFFER')) {
            expect(usesDisabled(entry), entry.id).toBe(false);
            if (entry.expected.outcome === 'OK') expect(entry.expected.windows, entry.id).toBeUndefined();
        }
    });

    it('lists 1 to 10 BUFFER windows in y-then-x order, each really holding its sorted terrains', () => {
        for (const entry of cases.filter((e) => e.expected.outcome === 'BUFFER')) {
            const grid = entry.input as string[];
            const windows = entry.expected.windows!;
            expect(windows.length, entry.id).toBeGreaterThanOrEqual(1);
            expect(windows.length, entry.id).toBeLessThanOrEqual(fixture.errorCap);
            const keys = windows.map((w) => w.y * 100 + w.x);
            expect(keys, entry.id).toEqual([...keys].sort((a, b) => a - b));
            expect(new Set(keys).size, entry.id).toBe(keys.length);
            for (const w of windows) {
                expect(Object.keys(w).sort()).toEqual(['terrains', 'x', 'y']);
                expect(w.x, entry.id).toBeGreaterThanOrEqual(0);
                expect(w.x, entry.id).toBeLessThanOrEqual(fixture.grid.cols - 2);
                expect(w.y, entry.id).toBeGreaterThanOrEqual(0);
                expect(w.y, entry.id).toBeLessThanOrEqual(fixture.grid.rows - 2);
                const inWindow = new Set([grid[w.y][w.x], grid[w.y][w.x + 1], grid[w.y + 1][w.x], grid[w.y + 1][w.x + 1]]);
                inWindow.delete('g');
                expect(w.terrains, `${entry.id} (${w.x},${w.y})`).toEqual([...inWindow].sort());
                expect(w.terrains.length, entry.id).toBeGreaterThanOrEqual(2);
            }
        }
    });
});

describe('terrain fixture (S2): required coverage', () => {
    it('has Forest-disabled cases: all-forest and forest touching water give NOT_ENABLED only', () => {
        const allForest = cases.find((e) => e.id === 'forest-disabled-all-forest')!;
        expect((allForest.input as string[]).every((row) => row === 'f'.repeat(20))).toBe(true);
        expect(allForest.expected).toEqual({ outcome: 'NOT_ENABLED' });
        expect(allForest.enabled).toBeUndefined();

        const nextToWater = cases.find((e) => e.id === 'forest-disabled-next-to-water')!;
        const grid = nextToWater.input as string[];
        expect(grid[12][10] + grid[12][11]).toBe('wf');
        expect(nextToWater.expected).toEqual({ outcome: 'NOT_ENABLED' });
        expect(nextToWater.enabled).toBeUndefined();
    });

    it('has Grass Buffer boundary pairs: distance 1 rejected in 8 directions, edges and corners; distance 2 accepted', () => {
        const d1 = byGroup('buffer-distance-1');
        expect(d1.every((e) => e.expected.outcome === 'BUFFER')).toBe(true);
        for (const dir of ['east', 'west', 'north', 'south', 'northeast', 'northwest', 'southeast', 'southwest']) {
            expect(d1.map((e) => e.id)).toContain(`buffer-d1-${dir}`);
        }
        for (const spot of ['corner-top-left', 'corner-top-right', 'corner-bottom-left', 'corner-bottom-right', 'edge-top', 'edge-bottom', 'edge-left', 'edge-right']) {
            expect(d1.map((e) => e.id)).toContain(`buffer-d1-${spot}`);
        }
        const d2 = byGroup('buffer-distance-2');
        expect(d2.length).toBeGreaterThan(0);
        expect(d2.every((e) => e.expected.outcome === 'OK')).toBe(true);
    });

    it('has the 15 malformed inputs', () => {
        expect(byGroup('malformed')).toHaveLength(15);
    });

    it('has a case that hits the error cap of 10', () => {
        const capped = cases.filter((e) => e.expected.windows?.length === fixture.errorCap);
        expect(capped.length).toBeGreaterThan(0);
    });
});
