import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// The verifier is a plain .mjs script. A variable specifier keeps it out of the typechecker.
const SCRIPT = new URL('../scripts/verify-terrain-assets.mjs', import.meta.url);
const APP_ROOT = fileURLToPath(new URL('../', import.meta.url));

type Entry = { role: string; path: string; bytes: number; sha256: string };
type Result = { ok: boolean; problems: string[]; checked: number };
let verify: (root: string, manifest?: readonly Entry[], options?: { productionOnly?: boolean }) => Result;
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

// ---------------------------------------------------------------------------------------------
// S4b-R3 M2: D08 production-only mode, D09 CR diagnostics, D10-B copy from a configured source.
// Everything runs on scratch copies; the real assets are only read.
// ---------------------------------------------------------------------------------------------

const WATER_PNG = `${PRODUCTION}/water-grass-pro-r2/tileset-128x128.png`;
const ROAD_JSON = `${PRODUCTION}/grass-road-pro/metadata.json`;
const SOURCE_ENV = 'STORYTELL_TERRAIN_SOURCE_ROOT';
const CLI = fileURLToPath(SCRIPT);

type SyncResult = { ok: boolean; problems: string[]; copied: string[]; unchanged: string[] };
let syncFromSource: (root: string, source: string) => SyncResult;
let PRODUCTION_ALLOWLIST: readonly string[];

beforeAll(async () => {
    const mod = await import(/* @vite-ignore */ SCRIPT.href);
    syncFromSource = mod.syncFromSource;
    PRODUCTION_ALLOWLIST = mod.PRODUCTION_ALLOWLIST;
});

function flip(file: string): void {
    const bytes = readFileSync(file);
    bytes[0] = bytes[0] ^ 0xff;
    writeFileSync(file, bytes);
}
function makeSource(): string {
    const source = path.join(scratch, '_source');
    cpSync(path.join(APP_ROOT, ...PRODUCTION.split('/')), source, { recursive: true });
    return source;
}
const sourceOf = (source: string, rel: string) => path.join(source, ...rel.slice(PRODUCTION.length + 1).split('/'));
function leftovers(): string[] {
    const found: string[] = [];
    const walkDir = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory()) walkDir(path.join(dir, entry.name));
            else if (/\.tmp-/.test(entry.name)) found.push(entry.name);
        }
    };
    walkDir(at(PRODUCTION));
    return found;
}
function runCli(args: string[], env: Record<string, string | undefined>) {
    const merged: NodeJS.ProcessEnv = { ...process.env };
    delete merged[SOURCE_ENV];
    for (const [key, value] of Object.entries(env)) if (value !== undefined) merged[key] = value;
    return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: merged });
}

describe('D08 production-only mode', () => {
    it('allowlist is exactly the four production files, no Forest, no folder', () => {
        expect(PRODUCTION_ALLOWLIST).toHaveLength(4);
        expect(PRODUCTION_ALLOWLIST.every((p) => p.startsWith(`${PRODUCTION}/`) && /\.(png|json)$/.test(p))).toBe(true);
        expect(PRODUCTION_ALLOWLIST.some((p) => /forest/i.test(p))).toBe(false);
        expect([...PRODUCTION_ALLOWLIST].sort()).toEqual(MANIFEST.filter((e) => e.role === 'production').map((e) => e.path).sort());
    });

    it('checks four files and ignores the Forest fixtures', () => {
        writeFileSync(at(FOREST_PNG), Buffer.from('tampered'));
        const production = verify(scratch, MANIFEST, { productionOnly: true });
        expect(production.problems).toEqual([]);
        expect(production.checked).toBe(4);
        expect(verify(scratch).ok).toBe(false); // the full mode still sees the Forest change
    });

    it('still fails on a production change', () => {
        flip(at(ROAD_PNG));
        const { ok, problems } = verify(scratch, MANIFEST, { productionOnly: true });
        expect(ok).toBe(false);
        expect(problems[0]).toMatch(new RegExp(`^hash mismatch: ${ROAD_PNG}`));
    });

    it('rejects a fifth production entry and a missing allowlisted entry', () => {
        const extra: Entry = { role: 'production', path: `${PRODUCTION}/x/y.png`, bytes: 1, sha256: 'a'.repeat(64) };
        const five = verify(scratch, [...MANIFEST, extra], { productionOnly: true });
        expect(five.problems.some((p) => p.includes('not in the allowlist'))).toBe(true);
        const three = verify(scratch, MANIFEST.filter((e) => e.path !== ROAD_PNG), { productionOnly: true });
        expect(three.problems.some((p) => p.includes('allowlisted file has no production entry'))).toBe(true);
    });
});

describe('D09 CR-byte diagnostics', () => {
    it('names the CR bytes of a json with a CRLF added, and does not rewrite the file', () => {
        const file = at(WATER_JSON);
        const crlf = Buffer.concat([readFileSync(file), Buffer.from('\r\n')]); // the real json has no line break
        writeFileSync(file, crlf);
        const { problems } = verify(scratch);
        expect(problems.some((p) => p.startsWith(`hash mismatch: ${WATER_JSON}`))).toBe(true);
        const cr = problems.find((p) => p.startsWith(`CR bytes: ${WATER_JSON}`));
        expect(cr).toMatch(/1 CR \(0x0D\) byte\(s\), 1 in CRLF pairs; without them the file still does not match the pin/);
        expect(cr).toMatch(/not normalized or rewritten/);
        expect(readFileSync(file).equals(crlf)).toBe(true);
    });

    it('says the file matches the pin once the CR bytes are removed (CRLF checkout of an LF-pinned file)', () => {
        const lf = Buffer.from('{\n"a": 1\n}\n');
        const crlf = Buffer.from('{\r\n"a": 1\r\n}\r\n');
        writeFileSync(at(WATER_JSON), crlf);
        const pin: Entry = { role: 'production', path: WATER_JSON, bytes: lf.length, sha256: createHash('sha256').update(lf).digest('hex') };
        const { problems } = verify(scratch, [pin]);
        const cr = problems.find((p) => p.startsWith('CR bytes:'));
        expect(cr).toMatch(/3 CR \(0x0D\) byte\(s\), 3 in CRLF pairs; without them the file matches the pin, so it was saved or checked out with CRLF/);
        expect(readFileSync(at(WATER_JSON)).equals(crlf)).toBe(true);
    });

    it('does not mention CR for a plain hash change or for a png', () => {
        flip(at(WATER_JSON));
        flip(at(WATER_PNG));
        expect(verify(scratch).problems.some((p) => p.startsWith('CR bytes:'))).toBe(false);
    });
});

describe('D10-B copy from the configured source (syncFromSource)', () => {
    it('copies stale files, verifies them, and leaves the others alone', () => {
        const source = makeSource();
        flip(at(ROAD_PNG));
        writeFileSync(at(WATER_JSON), 'stale');
        const result = syncFromSource(scratch, source);
        expect(result.problems).toEqual([]);
        expect(result.copied.sort()).toEqual(['grass-road-pro/tileset-128x128.png', 'water-grass-pro-r2/metadata.json']);
        expect(result.unchanged).toHaveLength(2);
        expect(verify(scratch, MANIFEST, { productionOnly: true }).problems).toEqual([]);
        expect(leftovers()).toEqual([]);
    });

    it('does not rewrite a file that already matches', () => {
        const source = makeSource();
        const before = statSync(at(ROAD_PNG)).mtimeMs;
        const result = syncFromSource(scratch, source);
        expect(result.copied).toEqual([]);
        expect(result.unchanged).toHaveLength(4);
        expect(statSync(at(ROAD_PNG)).mtimeMs).toBe(before);
    });

    it('source with the same size but another hash fails and writes nothing (hash decides, not size)', () => {
        const source = makeSource();
        flip(at(ROAD_PNG)); // stale destination, so a copy would be needed
        flip(sourceOf(source, WATER_JSON)); // bad source, same size
        const destBefore = readFileSync(at(ROAD_PNG));
        const result = syncFromSource(scratch, source);
        expect(result.ok).toBe(false);
        expect(result.problems.some((p) => p.startsWith('hash mismatch: source water-grass-pro-r2/metadata.json'))).toBe(true);
        expect(result.problems.some((p) => p.startsWith('size mismatch'))).toBe(false);
        expect(readFileSync(at(ROAD_PNG)).equals(destBefore)).toBe(true); // other file not copied
        expect(verify(scratch, MANIFEST, { productionOnly: true }).problems).toHaveLength(1); // only the stale road tileset, nothing was copied
    });

    it('CRLF source json fails with the CR diagnostic and is not normalized', () => {
        const source = makeSource();
        const bad = sourceOf(source, ROAD_JSON);
        const crlf = Buffer.concat([readFileSync(bad), Buffer.from('\r\n')]);
        writeFileSync(bad, crlf);
        const result = syncFromSource(scratch, source);
        expect(result.ok).toBe(false);
        expect(result.problems.some((p) => p.startsWith('CR bytes: source grass-road-pro/metadata.json'))).toBe(true);
        expect(readFileSync(bad).equals(crlf)).toBe(true);
        expect(verify(scratch, MANIFEST, { productionOnly: true }).problems).toEqual([]); // committed untouched
    });

    it.each([
        ['missing folder', (s: string) => rmSync(s, { recursive: true, force: true }), /missing or not accessible/],
        ['a file instead of a folder', (s: string) => (rmSync(s, { recursive: true, force: true }), writeFileSync(s, 'x')), /not a folder/],
        ['empty path', () => undefined, /set but empty/],
    ])('configured source: %s fails with no fallback to the valid committed copy', (name, break_, message) => {
        const source = makeSource();
        break_(source);
        const result = syncFromSource(scratch, name === 'empty path' ? '' : source);
        expect(result.ok).toBe(false);
        expect(result.problems.join('\n')).toMatch(message);
        expect(verify(scratch, MANIFEST, { productionOnly: true }).problems).toEqual([]); // committed copy is fine, and was not used to pass
    });

    it('a missing or non-file source file fails and writes nothing', () => {
        const source = makeSource();
        flip(at(ROAD_PNG));
        const destBefore = readFileSync(at(ROAD_PNG));
        rmSync(sourceOf(source, WATER_PNG));
        const missing = syncFromSource(scratch, source);
        expect(missing.problems).toContain('missing: source water-grass-pro-r2/tileset-128x128.png');
        mkdirSync(sourceOf(source, WATER_PNG));
        const dir = syncFromSource(scratch, source);
        expect(dir.problems).toContain('not a regular file: source water-grass-pro-r2/tileset-128x128.png');
        expect(readFileSync(at(ROAD_PNG)).equals(destBefore)).toBe(true);
    });

    it('copies only the four named files, never the folder around them', () => {
        const source = makeSource();
        mkdirSync(path.join(source, 'grass-road-pro', 'tiles'));
        writeFileSync(path.join(source, 'grass-road-pro', 'tiles', 'extra.png'), 'x');
        writeFileSync(path.join(source, 'grass-road-pro', 'QA-REPORT.md'), 'x');
        flip(at(ROAD_PNG));
        expect(syncFromSource(scratch, source).problems).toEqual([]);
        expect(readdirSync(at(`${PRODUCTION}/grass-road-pro`)).sort()).toEqual(['metadata.json', 'tileset-128x128.png']);
        expect(verify(scratch, MANIFEST, { productionOnly: true }).problems).toEqual([]);
    });

    it('a failure in the middle rolls back the files already replaced and leaves no temp file', () => {
        const source = makeSource();
        flip(at(WATER_PNG));
        flip(at(ROAD_PNG));
        const staleWater = readFileSync(at(WATER_PNG));
        const staleRoad = readFileSync(at(ROAD_PNG));
        // Block the temp name of the second stale file (a folder with that name) after the first was replaced.
        const order = PRODUCTION_ALLOWLIST.filter((p) => p === WATER_PNG || p === ROAD_PNG);
        const second = order[1] as string;
        mkdirSync(`${at(second)}.tmp-${process.pid}-copy`);
        const result = syncFromSource(scratch, source);
        expect(result.ok).toBe(false);
        expect(result.problems.some((p) => p.startsWith('copy failed'))).toBe(true);
        expect(readFileSync(at(WATER_PNG)).equals(staleWater)).toBe(true); // rolled back
        expect(readFileSync(at(ROAD_PNG)).equals(staleRoad)).toBe(true);
        expect(result.copied).toEqual([]);
        // only the folder we planted may remain, no partial or temp file
        expect(leftovers().filter((n) => !n.includes(`tmp-${process.pid}-copy`))).toEqual([]);
    });

    it('a rename failure (destination not replaceable) cleans the temp file and keeps the old file', (ctx) => {
        const source = makeSource();
        flip(at(ROAD_PNG));
        const stale = readFileSync(at(ROAD_PNG));
        const dir = path.dirname(at(ROAD_PNG));
        const dst = at(ROAD_PNG);
        // Windows: a read-only file cannot be replaced. POSIX: a read-only folder cannot take the temp file.
        const lock = () => (process.platform === 'win32' ? chmodSync(dst, 0o444) : chmodSync(dir, 0o555));
        const unlock = () => (process.platform === 'win32' ? chmodSync(dst, 0o666) : chmodSync(dir, 0o755));
        lock();
        try {
            try {
                writeFileSync(path.join(dir, '_control'), 'x');
                rmSync(path.join(dir, '_control'));
                if (process.platform !== 'win32') return ctx.skip(); // permission not enforced here (root?)
            } catch {
                /* the folder is locked: expected on POSIX */
            }
            const result = syncFromSource(scratch, source);
            expect(result.ok).toBe(false);
            expect(result.problems.some((p) => p.startsWith('copy failed'))).toBe(true);
            expect(readFileSync(dst).equals(stale)).toBe(true);
            expect(leftovers()).toEqual([]);
        } finally {
            unlock();
        }
    });
});

describe('CLI (child process)', () => {
    it('no source variable: verifies the committed copy only (4 files)', () => {
        const out = runCli(['--production', scratch], {});
        expect(out.status).toBe(0);
        expect(out.stdout).toContain('terrain assets OK (4 files, production only)');
    });

    it('configured source that does not exist fails at once, even though the committed copy is valid', () => {
        const out = runCli(['--production', scratch], { [SOURCE_ENV]: path.join(scratch, 'no-such-folder') });
        expect(out.status).toBe(1);
        expect(out.stderr).toMatch(/source folder is missing or not accessible/);
        expect(out.stdout).not.toContain('terrain assets OK');
    });

    it('configured valid source: copies and passes', () => {
        const source = makeSource();
        flip(at(ROAD_PNG));
        const out = runCli(['--production', scratch], { [SOURCE_ENV]: source });
        expect(out.status).toBe(0);
        expect(out.stdout).toContain('copied 1, already identical 3');
    });

    it('without --production the source variable is ignored (no copy)', () => {
        const source = makeSource();
        flip(at(ROAD_PNG));
        const out = runCli([scratch], { [SOURCE_ENV]: source });
        expect(out.status).toBe(1);
        expect(out.stderr).toMatch(/hash mismatch/);
    });
});
