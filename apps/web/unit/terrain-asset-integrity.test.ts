import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// The verifier is a plain .mjs script. A variable specifier keeps it out of the typechecker.
const SCRIPT = new URL('../scripts/verify-terrain-assets.mjs', import.meta.url);
const APP_ROOT = fileURLToPath(new URL('../', import.meta.url));

type Entry = { role: string; path: string; bytes: number; sha256: string };
type Result = { ok: boolean; problems: string[]; checked: number };
let verify: (root: string, manifest?: readonly Entry[]) => Result;
let MANIFEST: readonly Entry[];

const PRODUCTION = 'public/tiles/map/v1';
const FIXTURES = 'unit/fixtures/terrain';
const ROAD_PNG = `${PRODUCTION}/grass-road-pro/tileset-128x128.png`;
const WATER_JSON = `${PRODUCTION}/water-grass-pro-r2/metadata.json`;
const FOREST_PNG = `${FIXTURES}/grass-forest-pro/tileset-128x128.png`;

let scratchBase: string;
let scratch: string;

function at(rel: string): string {
    return path.join(scratch, ...rel.split('/'));
}

beforeAll(async () => {
    const mod = await import(/* @vite-ignore */ SCRIPT.href);
    verify = mod.verify;
    MANIFEST = mod.MANIFEST;
    scratchBase = mkdtempSync(path.join(tmpdir(), 'terrain-integrity-'));
});

afterAll(() => {
    rmSync(scratchBase, { recursive: true, force: true });
});

// Every mutation runs on a fresh copy outside the repo. The real assets are never touched.
beforeEach(() => {
    scratch = mkdtempSync(path.join(scratchBase, 'case-'));
    for (const base of [PRODUCTION, FIXTURES]) {
        mkdirSync(path.dirname(at(base)), { recursive: true });
        cpSync(path.join(APP_ROOT, ...base.split('/')), at(base), { recursive: true });
    }
});

describe('real pinned assets', () => {
    it('pass the verifier', () => {
        const result = verify(APP_ROOT);
        expect(result.problems).toEqual([]);
        expect(result.ok).toBe(true);
        expect(result.checked).toBe(6);
    });

    it('manifest: 4 production + 2 test-only (Forest), each with a role, size and sha256', () => {
        expect(MANIFEST).toHaveLength(6);
        expect(MANIFEST.filter((e) => e.role === 'production')).toHaveLength(4);
        const testOnly = MANIFEST.filter((e) => e.role === 'test-only');
        expect(testOnly).toHaveLength(2);
        for (const e of testOnly) expect(e.path.startsWith(`${FIXTURES}/grass-forest-pro/`)).toBe(true);
        for (const e of MANIFEST) {
            expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
            expect(Number.isInteger(e.bytes) && e.bytes > 0).toBe(true);
            if (e.role === 'production') {
                expect(e.path.startsWith(`${PRODUCTION}/`)).toBe(true);
                expect(e.path).not.toMatch(/forest/i);
            }
        }
    });

    it('the scratch copy passes too (baseline for the mutations below)', () => {
        expect(verify(scratch).problems).toEqual([]);
    });
});

describe('fail-closed (mutations on scratch copies)', () => {
    it('missing file', () => {
        unlinkSync(at(ROAD_PNG));
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems).toEqual([`missing: ${ROAD_PNG}`]);
    });

    it('wrong size (appended byte) reports size and hash', () => {
        writeFileSync(at(ROAD_PNG), Buffer.concat([readFileSync(at(ROAD_PNG)), Buffer.from([0])]));
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems.some((p) => p.startsWith(`size mismatch: ${ROAD_PNG}`))).toBe(true);
        expect(problems.some((p) => p.startsWith(`hash mismatch: ${ROAD_PNG}`))).toBe(true);
    });

    it('wrong hash with the same size (one flipped byte)', () => {
        const bytes = readFileSync(at(WATER_JSON));
        bytes[0] = bytes[0] ^ 0xff;
        writeFileSync(at(WATER_JSON), bytes);
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(new RegExp(`^hash mismatch: ${WATER_JSON}`));
    });

    it('unreadable: a folder in place of the file', () => {
        unlinkSync(at(ROAD_PNG));
        mkdirSync(at(ROAD_PNG));
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems.some((p) => p.includes(ROAD_PNG) && /not a regular file|unreadable/.test(p))).toBe(true);
    });

    it('a Forest fixture change is caught', () => {
        writeFileSync(at(FOREST_PNG), Buffer.from('tampered'));
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems.some((p) => p.startsWith(`hash mismatch: ${FOREST_PNG}`))).toBe(true);
    });

    it('extra file next to the assets', () => {
        writeFileSync(at(`${PRODUCTION}/grass-road-pro/extra.png`), 'x');
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems).toEqual([`unexpected file: ${PRODUCTION}/grass-road-pro/extra.png`]);
    });

    it('Forest copied into production v1/ is rejected', () => {
        mkdirSync(at(`${PRODUCTION}/grass-forest-pro`), { recursive: true });
        cpSync(at(`${FIXTURES}/grass-forest-pro`), at(`${PRODUCTION}/grass-forest-pro`), { recursive: true });
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems.filter((p) => p.startsWith('unexpected file:')).length).toBe(2);
    });

    it('allows only the OS litter names (.DS_Store, Thumbs.db, desktop.ini)', () => {
        for (const name of ['.DS_Store', 'Thumbs.db', 'desktop.ini']) {
            writeFileSync(at(`${PRODUCTION}/grass-road-pro/${name}`), 'x');
        }
        expect(verify(scratch).problems).toEqual([]);
        writeFileSync(at(`${PRODUCTION}/grass-road-pro/thumbs.db.bak`), 'x');
        expect(verify(scratch).ok).toBe(false);
    });

    it('reports every problem in one pass', () => {
        unlinkSync(at(ROAD_PNG));
        const bytes = readFileSync(at(WATER_JSON));
        bytes[0] = bytes[0] ^ 0xff;
        writeFileSync(at(WATER_JSON), bytes);
        writeFileSync(at(`${PRODUCTION}/stray.txt`), 'x');
        const { problems } = verify(scratch);
        expect(problems).toHaveLength(3);
    });

    it('missing production folder', () => {
        rmSync(at(PRODUCTION), { recursive: true, force: true });
        const { ok, problems } = verify(scratch);
        expect(ok).toBe(false);
        expect(problems).toContain(`missing folder: ${PRODUCTION}`);
        expect(problems.filter((p) => p.startsWith('missing: ')).length).toBe(4);
    });
});

describe('manifest validation', () => {
    const good = (): Entry => ({ ...(MANIFEST[0] as Entry) });

    it.each([
        ['parent traversal', '../outside.png'],
        ['inside traversal', `${PRODUCTION}/../v1/x.png`],
        ['absolute path', '/etc/passwd'],
        ['drive path', 'C:/Windows/win.ini'],
        ['backslashes', `${PRODUCTION.replace(/\//g, '\\')}\\x.png`],
        ['empty path', ''],
        ['not normalized', `${PRODUCTION}//x.png`],
    ])('rejects an invalid path: %s', (_name, bad) => {
        const { ok, problems } = verify(scratch, [{ ...good(), path: bad }]);
        expect(ok).toBe(false);
        expect(problems[0]).toMatch(/^manifest: invalid path/);
    });

    it('rejects a production entry outside v1/', () => {
        const { ok, problems } = verify(scratch, [{ ...good(), path: `${FIXTURES}/grass-forest-pro/metadata.json` }]);
        expect(ok).toBe(false);
        expect(problems.some((p) => p.includes('a production asset must be under public/tiles/map/v1/'))).toBe(true);
    });

    it('rejects an unknown role', () => {
        const { ok, problems } = verify(scratch, [{ ...good(), role: 'staging' }]);
        expect(ok).toBe(false);
        expect(problems[0]).toMatch(/unknown role/);
    });

    it('rejects a duplicate path', () => {
        const { ok, problems } = verify(scratch, [good(), good()]);
        expect(ok).toBe(false);
        expect(problems.some((p) => p.startsWith('manifest: duplicate path'))).toBe(true);
    });
});
