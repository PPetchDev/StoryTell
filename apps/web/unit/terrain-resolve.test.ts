import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import * as resolver from '../lib/terrain-resolve';
import {
    DISPLAY_COLS,
    DISPLAY_ROWS,
    DISPLAY_TILES,
    GRASS_KEY,
    LOGICAL_COLS,
    LOGICAL_ROWS,
    buildTerrainIndex,
    resolveCornerKey,
    resolveCorners,
    resolveDisplayGrid,
    type TerrainIndexes,
    type TerrainSet,
} from '../lib/terrain-resolve';

// Real pinned assets (Phase 2.6 hashes, owner text of Phase 2.8 S4a section 4).
const ROOT = new URL('../public/tiles/map/v1/', import.meta.url);
// Forest is not a production asset for v1: its pinned files live in a test fixture folder.
const FIXTURE_ROOT = new URL('./fixtures/terrain/', import.meta.url);
const SETS: Record<TerrainSet, { folder: string; atlasPin: string; metaPin: string }> = {
    water: {
        folder: 'water-grass-pro-r2',
        atlasPin: 'f020b44e0787d866eb2e9b92f67ec5a14344a0d724d236f69d6092293947c0f0',
        metaPin: '392b03d16aef8589001d95eeb2f8e47cd76c04d77a1edb701d67f45afb4f279e',
    },
    road: {
        folder: 'grass-road-pro',
        atlasPin: '1a7e2ee987ec6fb53d2bf8dd1cf012ef2ed677143270c7156b2afe68af726ef4',
        metaPin: '26f37bff0efa785c90766b55be08380cdb0ef41d6341500c062cd5170dd7c920',
    },
    forest: {
        folder: 'grass-forest-pro',
        atlasPin: 'e1aaf0ef98a81f9b621fe913b8d599aed71cfd2da9a5ed306cd24b9839829fdc',
        metaPin: 'e84c4c25ee6bac107c6f1d84f79d77df8bc78f068a85e2e08914855ecf54d06c',
    },
};
const SET_NAMES = Object.keys(SETS) as TerrainSet[];
const CHAR_OF: Record<TerrainSet, string> = { water: 'w', road: 'r', forest: 'f' };

// Optional: the original source folder of the pinned sets (owner machine). Override with the
// STORYTELL_TERRAIN_SOURCE_ROOT environment variable. The source check is skipped when the
// default folder is absent, but never when the variable is set: a configured source that is
// missing must fail, not be skipped (D10-B).
const SOURCE_CONFIGURED = process.env.STORYTELL_TERRAIN_SOURCE_ROOT !== undefined;
const SOURCE_ROOT =
    process.env.STORYTELL_TERRAIN_SOURCE_ROOT ??
    'C:/Users/titiw/Downloads/Storytell Stories/The Silver Fox of the Hushwood/map';

function sha256(bytes: Buffer): string {
    return createHash('sha256').update(bytes).digest('hex');
}
function readBytes(set: TerrainSet, file: string): Buffer {
    return readFileSync(new URL(`${SETS[set].folder}/${file}`, set === 'forest' ? FIXTURE_ROOT : ROOT));
}
function loadMetadata(set: TerrainSet): any {
    return JSON.parse(readBytes(set, 'metadata.json').toString('utf8'));
}
function loadAll(): { raw: Record<TerrainSet, any>; indexes: TerrainIndexes } {
    const raw = { water: loadMetadata('water'), road: loadMetadata('road'), forest: loadMetadata('forest') };
    const indexes: TerrainIndexes = {
        water: buildTerrainIndex(raw.water),
        road: buildTerrainIndex(raw.road),
        forest: buildTerrainIndex(raw.forest),
    };
    return { raw, indexes };
}
function deepFreeze<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value as object)) deepFreeze(child);
    }
    return value;
}
function keyOfTile(tile: any): string {
    return ['NW', 'NE', 'SW', 'SE'].map((c) => (tile.corners[c] === 'upper' ? 'U' : 'L')).join('');
}
function tileFor(raw: any, key: string): any {
    return raw.tileset_data.tiles.find((tile: any) => keyOfTile(tile) === key);
}

describe('pinned assets', () => {
    for (const set of SET_NAMES) {
        const { folder, atlasPin, metaPin } = SETS[set];
        it(`${folder}: destination files match the pinned hashes`, () => {
            expect(sha256(readBytes(set, 'tileset-128x128.png'))).toBe(atlasPin);
            expect(sha256(readBytes(set, 'metadata.json'))).toBe(metaPin);
        });
        it.skipIf(!SOURCE_CONFIGURED && !existsSync(`${SOURCE_ROOT}/${folder}`))(`${folder}: source bytes equal destination bytes and the pins`, () => {
            for (const [file, pin] of [
                ['tileset-128x128.png', atlasPin],
                ['metadata.json', metaPin],
            ] as const) {
                const source = readFileSync(`${SOURCE_ROOT}/${folder}/${file}`);
                expect(sha256(source)).toBe(pin);
                expect(source.equals(readBytes(set, file))).toBe(true);
            }
        });
    }

    it('each metadata file has 16 tiles with the structure the resolver reads', () => {
        for (const set of SET_NAMES) {
            const raw = loadMetadata(set);
            expect(raw.tileset_data.tiles).toHaveLength(16);
            const index = buildTerrainIndex(raw);
            expect(index.ok).toBe(true);
            expect(index.tiles.size).toBe(16);
            expect(index.tiles.get(GRASS_KEY)).toEqual({ x: 0, y: 96, width: 32, height: 32 });
        }
    });
});

// Phase 2.5 worked examples: C:/Users/titiw/OpenBot/Shared/Terrain Audit/Phase 2.5/tables_A.md
// (Example 1 table lines 5-20, Example 2 table lines 26-41). "line" is the table row's line in
// that file. Grass rows name set "grass" (the UUUU tile). Do not edit these rows to fit the code.
const GRIDS: Record<number, string[]> = { 1: ['ggg', 'gwg', 'ggg'], 2: ['ggg', 'grr', 'ggg'] };
const WORKED = [
    { line: 5, ex: 1, i: 0, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 6, ex: 1, i: 1, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 7, ex: 1, i: 2, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 8, ex: 1, i: 3, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 9, ex: 1, i: 0, j: 1, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 10, ex: 1, i: 1, j: 1, key: 'UUUL', set: 'water', x: 32, y: 96 },
    { line: 11, ex: 1, i: 2, j: 1, key: 'UULU', set: 'water', x: 0, y: 0 },
    { line: 12, ex: 1, i: 3, j: 1, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 13, ex: 1, i: 0, j: 2, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 14, ex: 1, i: 1, j: 2, key: 'ULUU', set: 'water', x: 0, y: 64 },
    { line: 15, ex: 1, i: 2, j: 2, key: 'LUUU', set: 'water', x: 96, y: 96 },
    { line: 16, ex: 1, i: 3, j: 2, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 17, ex: 1, i: 0, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 18, ex: 1, i: 1, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 19, ex: 1, i: 2, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 20, ex: 1, i: 3, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 26, ex: 2, i: 0, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 27, ex: 2, i: 1, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 28, ex: 2, i: 2, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 29, ex: 2, i: 3, j: 0, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 30, ex: 2, i: 0, j: 1, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 31, ex: 2, i: 1, j: 1, key: 'UUUL', set: 'road', x: 32, y: 96 },
    { line: 32, ex: 2, i: 2, j: 1, key: 'UULL', set: 'road', x: 96, y: 0 },
    { line: 33, ex: 2, i: 3, j: 1, key: 'UULL', set: 'road', x: 96, y: 0 },
    { line: 34, ex: 2, i: 0, j: 2, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 35, ex: 2, i: 1, j: 2, key: 'ULUU', set: 'road', x: 0, y: 64 },
    { line: 36, ex: 2, i: 2, j: 2, key: 'LLUU', set: 'road', x: 32, y: 64 },
    { line: 37, ex: 2, i: 3, j: 2, key: 'LLUU', set: 'road', x: 32, y: 64 },
    { line: 38, ex: 2, i: 0, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 39, ex: 2, i: 1, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 40, ex: 2, i: 2, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
    { line: 41, ex: 2, i: 3, j: 3, key: 'UUUU', set: 'grass', x: 0, y: 96 },
] as const;

describe('Phase 2.5 worked examples (32 rows)', () => {
    it('has 32 rows', () => {
        expect(WORKED).toHaveLength(32);
    });
    const { indexes } = loadAll();
    for (const row of WORKED) {
        it(`tables_A.md:${row.line} example ${row.ex} vertex (${row.i},${row.j}) -> ${row.key} ${row.set} ${row.x},${row.y}`, () => {
            const display = resolveDisplayGrid(GRIDS[row.ex]!, indexes);
            expect(display.cols).toBe(4);
            expect(display.rows).toBe(4);
            const tile = display.tiles[row.j * display.cols + row.i]!;
            expect(tile.cornerKey).toBe(row.key);
            expect(tile.set).toBe(row.set);
            expect(tile.box).toEqual({ x: row.x, y: row.y, width: 32, height: 32 });
            expect(tile.ok).toBe(true);
        });
    }
});

describe('corner configurations', () => {
    const { raw, indexes } = loadAll();
    const chars = ['g', 'w', 'r', 'f'];
    const all: Array<[string, string, string, string]> = [];
    for (const a of chars) for (const b of chars) for (const c of chars) for (const d of chars) all.push([a, b, c, d]);

    it('enumerates 256 configurations: 46 resolve, 210 do not', () => {
        expect(all).toHaveLength(256);
        const results = all.map((cells) => ({ cells, res: resolveCorners(indexes, cells) }));
        const supported = results.filter((r) => r.res.ok);
        const unsupported = results.filter((r) => !r.res.ok);
        expect(supported).toHaveLength(46);
        expect(unsupported).toHaveLength(210);
    });

    it('all 46 supported configurations resolve to the metadata tile of (set, key)', () => {
        const seen = new Set<string>();
        for (const cells of all) {
            const res = resolveCorners(indexes, cells);
            if (!res.ok) continue;
            const lowerChars = new Set(cells.filter((c) => c !== 'g'));
            const set: TerrainSet | 'grass' =
                lowerChars.size === 0 ? 'grass' : (SET_NAMES.find((s) => CHAR_OF[s] === [...lowerChars][0]) as TerrainSet);
            const key = cells.map((c) => (c === 'g' ? 'U' : 'L')).join('');
            const sourceSet = set === 'grass' ? 'water' : set;
            const tile = tileFor(raw[sourceSet], key);
            expect(res.set).toBe(set);
            expect(res.cornerKey).toBe(key);
            expect(res.box).toEqual(tile.bounding_box);
            expect(res.reason).toBe(set === 'grass' ? 'grass' : 'resolved');
            seen.add(`${set}:${key}`);
        }
        expect(seen.size).toBe(46); // 1 grass + 15 per set
        for (const set of SET_NAMES) expect([...seen].filter((s) => s.startsWith(`${set}:`))).toHaveLength(15);
    });

    it('all 210 unsupported configurations fail closed to the grass tile with a reason', () => {
        const grassBox = tileFor(raw.water, GRASS_KEY).bounding_box;
        let count = 0;
        for (const cells of all) {
            const res = resolveCorners(indexes, cells);
            if (res.ok) continue;
            count++;
            expect(res.reason).toBe('mixed-terrains');
            expect(res.cornerKey).toBe(GRASS_KEY);
            expect(res.set).toBe('grass');
            expect(res.box).toEqual(grassBox);
            expect(res.detail).toContain('mixed');
        }
        expect(count).toBe(210);
    });

    it('two or more distinct lower terrains in one corner configuration are invalid', () => {
        expect(resolveCorners(indexes, ['w', 'r', 'g', 'g']).reason).toBe('mixed-terrains');
        expect(resolveCorners(indexes, ['w', 'w', 'w', 'f']).reason).toBe('mixed-terrains');
        expect(resolveCorners(indexes, ['w', 'w', 'w', 'w']).reason).toBe('resolved');
    });
});

describe('lookup is by (terrainSet, cornerKey) and the metadata bounding_box', () => {
    it('the same corner key resolves per terrain set', () => {
        const { raw } = loadAll();
        const water = structuredClone(raw.water);
        const road = structuredClone(raw.road);
        tileFor(water, 'ULLL').bounding_box = { x: 0, y: 0, width: 32, height: 32 };
        tileFor(road, 'ULLL').bounding_box = { x: 96, y: 96, width: 32, height: 32 };
        const indexes: TerrainIndexes = { water: buildTerrainIndex(water), road: buildTerrainIndex(road) };
        expect(resolveCornerKey(indexes, 'water', 'ULLL')).toMatchObject({ set: 'water', box: { x: 0, y: 0 } });
        expect(resolveCornerKey(indexes, 'road', 'ULLL')).toMatchObject({ set: 'road', box: { x: 96, y: 96 } });
        expect(resolveCorners(indexes, ['g', 'w', 'w', 'w']).box).toMatchObject({ x: 0, y: 0 });
        expect(resolveCorners(indexes, ['g', 'r', 'r', 'r']).box).toMatchObject({ x: 96, y: 96 });
    });

    it('bounding_box from the metadata is returned as is, including size', () => {
        const { raw } = loadAll();
        const water = structuredClone(raw.water);
        tileFor(water, 'LLLL').bounding_box = { x: 40, y: 8, width: 24, height: 16 };
        const indexes: TerrainIndexes = { water: buildTerrainIndex(water) };
        expect(resolveCorners(indexes, ['w', 'w', 'w', 'w']).box).toEqual({ x: 40, y: 8, width: 24, height: 16 });
    });

    it('array position does not matter', () => {
        const { raw, indexes } = loadAll();
        const shuffled = structuredClone(raw.road);
        shuffled.tileset_data.tiles.reverse();
        const other: TerrainIndexes = { road: buildTerrainIndex(shuffled), water: indexes.water! };
        for (const cells of [['g', 'g', 'g', 'r'], ['r', 'r', 'g', 'g'], ['r', 'g', 'g', 'r']] as const) {
            expect(resolveCorners(other, cells)).toEqual(resolveCorners(indexes, cells));
        }
    });

    it('no dependence on tile identifiers, names, patterns or other fields', () => {
        const { raw, indexes } = loadAll();
        for (const set of SET_NAMES) {
            const stripped = structuredClone(raw[set]);
            let n = 0;
            for (const tile of stripped.tileset_data.tiles) {
                if (n++ % 2 === 0) delete tile.id;
                else tile.id = 'same';
                tile.name = 'renamed';
                delete tile.pattern_4x4;
                delete tile.original_position;
            }
            delete stripped.tileset_data.spritesheet_url;
            delete stripped.tileset_data.terrain_walkable;
            delete stripped.base_tile_ids;
            expect(buildTerrainIndex(stripped).tiles).toEqual(indexes[set]!.tiles);
        }
    });

    it('the resolver source does not mention tile identifiers or invented fields', () => {
        const source = readFileSync(new URL('../lib/terrain-resolve.ts', import.meta.url), 'utf8');
        expect(source).not.toMatch(/\.id\b|\bid:|wang|walkable|spritesheet|pattern_4x4|original_position|console\.|from 'node:|require\(/);
    });
});

describe('display grid and edge clamping', () => {
    const { indexes } = loadAll();

    it('is exactly 21x26 = 546 tiles for the 20x25 logical grid', () => {
        expect([LOGICAL_COLS, LOGICAL_ROWS]).toEqual([20, 25]);
        expect([DISPLAY_COLS, DISPLAY_ROWS, DISPLAY_TILES]).toEqual([21, 26, 546]);
        const grid = Array.from({ length: 25 }, () => 'g'.repeat(20));
        const display = resolveDisplayGrid(grid, indexes);
        expect(display.cols).toBe(21);
        expect(display.rows).toBe(26);
        expect(display.tiles).toHaveLength(546);
        expect(display.ok).toBe(true);
        expect(display.tiles.every((t) => t.cornerKey === GRASS_KEY)).toBe(true);
    });

    it('clamps at all four edges so terrain continues outward', () => {
        const grid = Array.from({ length: 25 }, () => 'g'.repeat(20).split(''));
        grid[0]![0] = 'w'; // top-left cell
        grid[24]![19] = 'r'; // bottom-right cell
        const rows = grid.map((r) => r.join(''));
        const at = (i: number, j: number) => resolveDisplayGrid(rows, indexes).tiles[j * 21 + i]!;
        expect(at(0, 0).cornerKey).toBe('LLLL'); // all four clamp to cell (0,0)
        expect(at(0, 0).set).toBe('water');
        expect(at(1, 0).cornerKey).toBe('LULU'); // NW,SW = (0,0) water; NE,SE = (1,0) grass
        expect(at(0, 1).cornerKey).toBe('LLUU'); // NW,NE = (0,0) water; SW,SE = (0,1) grass
        expect(at(1, 1).cornerKey).toBe('LUUU'); // only NW = (0,0)
        expect(at(20, 25).cornerKey).toBe('LLLL'); // all four clamp to cell (19,24)
        expect(at(20, 25).set).toBe('road');
        expect(at(19, 25).cornerKey).toBe('ULUL'); // NE,SE = (19,24) road
        expect(at(20, 24).cornerKey).toBe('UULL'); // SW,SE = (19,24) road
        expect(at(20, 0).cornerKey).toBe(GRASS_KEY);
        expect(at(0, 25).cornerKey).toBe(GRASS_KEY);
    });

    it('every tile of a 20x25 grid matches an independent clamp-and-lookup', () => {
        let seed = 12345;
        const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
        const grid = Array.from({ length: 25 }, () => Array.from({ length: 20 }, () => (rand() < 0.4 ? 'w' : 'g')).join(''));
        const display = resolveDisplayGrid(grid, indexes);
        const cell = (c: number, r: number) => grid[Math.min(Math.max(r, 0), 24)]![Math.min(Math.max(c, 0), 19)]!;
        for (let j = 0; j < 26; j++) {
            for (let i = 0; i < 21; i++) {
                const key = [cell(i - 1, j - 1), cell(i, j - 1), cell(i - 1, j), cell(i, j)].map((c) => (c === 'g' ? 'U' : 'L')).join('');
                expect(display.tiles[j * 21 + i]!.cornerKey).toBe(key);
                expect(display.tiles[j * 21 + i]!.ok).toBe(true);
            }
        }
    });

    it('maps NW, NE, SW, SE to (i-1,j-1), (i,j-1), (i-1,j), (i,j)', () => {
        // A single water cell at (1,1): vertex (1,1) has it as SE, (2,1) as SW, (1,2) as NE, (2,2) as NW.
        const rows = ['ggg', 'gwg', 'ggg'];
        const key = (i: number, j: number) => resolveDisplayGrid(rows, indexes).tiles[j * 4 + i]!.cornerKey;
        expect(key(1, 1)).toBe('UUUL');
        expect(key(2, 1)).toBe('UULU');
        expect(key(1, 2)).toBe('ULUU');
        expect(key(2, 2)).toBe('LUUU');
    });
});

describe('fail closed', () => {
    const { raw, indexes } = loadAll();
    const grassBox = { x: 0, y: 96, width: 32, height: 32 };

    it('unknown terrain characters fall back to grass', () => {
        for (const bad of ['x', 'W', '', ' ', 'ｗ']) {
            const res = resolveCorners(indexes, ['g', bad, 'g', 'g']);
            expect(res).toMatchObject({ ok: false, reason: 'unknown-terrain', cornerKey: GRASS_KEY, box: grassBox });
        }
    });

    it('a key missing from the metadata falls back to grass and is not replaced by another tile', () => {
        const water = structuredClone(raw.water);
        water.tileset_data.tiles = water.tileset_data.tiles.filter((tile: any) => keyOfTile(tile) !== 'UUUL');
        const partial: TerrainIndexes = { water: buildTerrainIndex(water), road: indexes.road! };
        expect(partial.water!.tiles.size).toBe(15);
        const res = resolveCorners(partial, ['g', 'g', 'g', 'w']);
        expect(res).toMatchObject({ ok: false, reason: 'unsupported-corner-key', cornerKey: GRASS_KEY, set: 'grass', box: grassBox });
        // the neighbouring supported keys are unaffected
        expect(resolveCorners(partial, ['g', 'g', 'w', 'g']).ok).toBe(true);
    });

    it('unusable metadata makes an invalid index, never a guessed tile', () => {
        const cases: Array<[string, unknown]> = [
            ['null', null],
            ['empty object', {}],
            ['no tiles', { tileset_data: { tiles: [] } }],
            ['tiles not an array', { tileset_data: { tiles: {} } }],
            ['bad corner value', { tileset_data: { tiles: [{ corners: { NW: 'x', NE: 'upper', SW: 'upper', SE: 'upper' }, bounding_box: { x: 0, y: 0, width: 32, height: 32 } }] } }],
            ['missing corner', { tileset_data: { tiles: [{ corners: { NW: 'upper', NE: 'upper', SW: 'upper' }, bounding_box: { x: 0, y: 0, width: 32, height: 32 } }] } }],
            ['negative box', { tileset_data: { tiles: [{ corners: { NW: 'upper', NE: 'upper', SW: 'upper', SE: 'upper' }, bounding_box: { x: -1, y: 0, width: 32, height: 32 } }] } }],
            ['zero-size box', { tileset_data: { tiles: [{ corners: { NW: 'upper', NE: 'upper', SW: 'upper', SE: 'upper' }, bounding_box: { x: 0, y: 0, width: 0, height: 32 } }] } }],
            ['no box', { tileset_data: { tiles: [{ corners: { NW: 'upper', NE: 'upper', SW: 'upper', SE: 'upper' } }] } }],
        ];
        for (const [name, meta] of cases) {
            const index = buildTerrainIndex(meta);
            expect(index.ok, name).toBe(false);
            expect(index.tiles.size, name).toBe(0);
        }
        const dup = structuredClone(raw.water);
        dup.tileset_data.tiles[1].corners = structuredClone(dup.tileset_data.tiles[0].corners);
        expect(buildTerrainIndex(dup).ok).toBe(false);
    });

    it('an invalid or missing set index falls back to the grass of a valid set, or to no box (missing = unknown-set)', () => {
        const bad = buildTerrainIndex({});
        const withBad: TerrainIndexes = { water: bad, road: indexes.road! };
        expect(resolveCorners(withBad, ['w', 'w', 'w', 'w'])).toMatchObject({ ok: false, reason: 'invalid-metadata', set: 'grass', box: grassBox });
        expect(resolveCorners({ road: indexes.road! }, ['w', 'w', 'w', 'w'])).toMatchObject({ ok: false, reason: 'unknown-set', set: 'grass' });
        expect(resolveCornerKey({ road: indexes.road! }, 'forest', 'LLLL')).toMatchObject({ ok: false, reason: 'unknown-set', box: grassBox });
        expect(resolveCorners({}, ['g', 'g', 'g', 'g'])).toMatchObject({ ok: false, set: null, box: null });
    });

    it('a grid that is not a non-empty rectangle of strings yields no tiles', () => {
        for (const grid of [[], [''], ['gg', 'g'], ['gg', 5 as unknown as string], null as unknown as string[]]) {
            const res = resolveDisplayGrid(grid, indexes);
            expect(res.ok).toBe(false);
            expect(res.tiles).toHaveLength(0);
        }
    });

    it('a display grid with an invalid tile reports ok false but still returns 546 tiles', () => {
        const grid = Array.from({ length: 25 }, () => 'g'.repeat(20).split(''));
        grid[3]![3] = 'w';
        grid[3]![4] = 'r';
        const res = resolveDisplayGrid(grid.map((r) => r.join('')), indexes);
        expect(res.tiles).toHaveLength(546);
        expect(res.ok).toBe(false);
        expect(res.tiles.filter((t) => !t.ok).length).toBeGreaterThan(0);
        expect(res.tiles.filter((t) => !t.ok).every((t) => t.cornerKey === GRASS_KEY && t.box !== null)).toBe(true);
    });
});

describe('purity', () => {
    it('does not mutate metadata, indexes or the grid (inputs are deep-frozen)', () => {
        const { raw } = loadAll();
        const before = JSON.stringify(raw);
        const frozen = deepFreeze(structuredClone(raw));
        const indexes: TerrainIndexes = {
            water: buildTerrainIndex(frozen.water),
            road: buildTerrainIndex(frozen.road),
            forest: buildTerrainIndex(frozen.forest),
        };
        const grid = deepFreeze(['ggg', 'gwg', 'ggg']);
        const a = resolveDisplayGrid(grid, indexes);
        const b = resolveDisplayGrid(grid, indexes);
        expect(b).toEqual(a);
        expect(JSON.stringify(frozen)).toBe(before);
        expect(grid).toEqual(['ggg', 'gwg', 'ggg']);
    });

    it('returns copies of boxes, so changing a result does not change the next one', () => {
        const { indexes } = loadAll();
        const first = resolveCorners(indexes, ['w', 'w', 'w', 'w']);
        (first.box as { x: number }).x = 999;
        expect(resolveCorners(indexes, ['w', 'w', 'w', 'w']).box!.x).toBe(64);
    });
});

describe('Forest', () => {
    it('resolves structurally (15 forest tiles + grass) but is not enabled for v1', () => {
        const { indexes } = loadAll();
        expect(indexes.forest!.ok).toBe(true);
        const forestKeys = new Set<string>();
        for (const a of ['g', 'f']) for (const b of ['g', 'f']) for (const c of ['g', 'f']) for (const d of ['g', 'f']) {
            const res = resolveCorners(indexes, [a, b, c, d]);
            expect(res.ok).toBe(true);
            if (res.set === 'forest') forestKeys.add(res.cornerKey);
        }
        expect(forestKeys.size).toBe(15);
        expect(resolveCorners(indexes, ['f', 'f', 'f', 'f'])).toMatchObject({ set: 'forest', cornerKey: 'LLLL', box: { x: 64, y: 32 } });
        // Enablement is not this module's job in S4a: it exports no enablement mechanism ...
        expect(Object.keys(resolver).filter((name) => /enable|palette|flag/i.test(name))).toEqual([]);
        // ... and the shared Terrain fixture (owner v1 policy) enables only Water and Road.
        const fixture = JSON.parse(readFileSync(new URL('../../api/test/fixtures/terrain-buffer.json', import.meta.url), 'utf8'));
        expect(fixture.enabled).toEqual(['w', 'r']);
        expect(fixture.enabled).not.toContain('f');
    });
});
