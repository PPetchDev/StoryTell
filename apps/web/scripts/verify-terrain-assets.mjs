#!/usr/bin/env node
// Fail-closed integrity check for the pinned Terrain assets (Phase 2.8 S4b-M1).
//
// - Stand-alone: not wired into `next dev` or `next build` yet.
// - The manifest lives in this file. Every entry has a `role`:
//     production: served from public/tiles/map/v1/
//     test-only:  kept under unit/fixtures/terrain/ (Forest is disabled for v1)
// - verify(rootDir) reads the files under rootDir (the apps/web folder) and returns every
//   problem it finds in one pass. It never throws for a bad asset and never "fixes" anything.
// - CLI: node scripts/verify-terrain-assets.mjs [rootDir]  (exit 0 = ok, 1 = problems)

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PRODUCTION_ROOT = 'public/tiles/map/v1';
export const TEST_ONLY_ROOT = 'unit/fixtures/terrain';

// Pins are copied from unit/terrain-resolve.test.ts (Phase 2.6 hashes). Sizes are the byte
// lengths of those same files.
export const MANIFEST = Object.freeze([
    {
        role: 'production',
        path: 'public/tiles/map/v1/water-grass-pro-r2/tileset-128x128.png',
        bytes: 10083,
        sha256: 'f020b44e0787d866eb2e9b92f67ec5a14344a0d724d236f69d6092293947c0f0',
    },
    {
        role: 'production',
        path: 'public/tiles/map/v1/water-grass-pro-r2/metadata.json',
        bytes: 7622,
        sha256: '392b03d16aef8589001d95eeb2f8e47cd76c04d77a1edb701d67f45afb4f279e',
    },
    {
        role: 'production',
        path: 'public/tiles/map/v1/grass-road-pro/tileset-128x128.png',
        bytes: 8820,
        sha256: '1a7e2ee987ec6fb53d2bf8dd1cf012ef2ed677143270c7156b2afe68af726ef4',
    },
    {
        role: 'production',
        path: 'public/tiles/map/v1/grass-road-pro/metadata.json',
        bytes: 7403,
        sha256: '26f37bff0efa785c90766b55be08380cdb0ef41d6341500c062cd5170dd7c920',
    },
    {
        role: 'test-only',
        path: 'unit/fixtures/terrain/grass-forest-pro/tileset-128x128.png',
        bytes: 8663,
        sha256: 'e1aaf0ef98a81f9b621fe913b8d599aed71cfd2da9a5ed306cd24b9839829fdc',
    },
    {
        role: 'test-only',
        path: 'unit/fixtures/terrain/grass-forest-pro/metadata.json',
        bytes: 7731,
        sha256: 'e84c4c25ee6bac107c6f1d84f79d77df8bc78f068a85e2e08914855ecf54d06c',
    },
]);

// OS litter that is allowed next to the assets; any other unlisted file is a problem.
const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

const ROLE_ROOT = { production: PRODUCTION_ROOT, 'test-only': TEST_ONLY_ROOT };

/** True when `p` is a normalized, relative, forward-slash path with no `..` or `.` parts. */
function isCleanRelative(p) {
    if (typeof p !== 'string' || p === '') return false;
    if (p.includes('\\') || p.includes('\0') || path.posix.isAbsolute(p) || /^[A-Za-z]:/.test(p)) return false;
    return path.posix.normalize(p) === p && !p.split('/').some((part) => part === '..' || part === '.' || part === '');
}

function walk(dirAbs, relPrefix, out, problems) {
    let entries;
    try {
        entries = readdirSync(dirAbs, { withFileTypes: true });
    } catch (error) {
        problems.push(`cannot list folder ${relPrefix}: ${error.code ?? error.message}`);
        return;
    }
    for (const entry of entries) {
        const rel = `${relPrefix}/${entry.name}`;
        if (entry.isDirectory()) walk(path.join(dirAbs, entry.name), rel, out, problems);
        else if (!IGNORED_NAMES.has(entry.name)) out.push(rel);
    }
}

/**
 * @param {string} rootDir the apps/web folder
 * @param {ReadonlyArray<{role:string,path:string,bytes:number,sha256:string}>} [manifest]
 * @returns {{ ok: boolean, problems: string[], checked: number }}
 */
export function verify(rootDir, manifest = MANIFEST) {
    const problems = [];
    const known = new Set();
    let checked = 0;

    for (const entry of manifest) {
        const where = entry?.path;
        const roleRoot = ROLE_ROOT[entry?.role];
        if (!roleRoot) {
            problems.push(`manifest: ${where}: unknown role ${JSON.stringify(entry?.role)}`);
            continue;
        }
        if (!isCleanRelative(where)) {
            problems.push(`manifest: invalid path ${JSON.stringify(where)}`);
            continue;
        }
        if (!where.startsWith(`${roleRoot}/`)) {
            problems.push(`manifest: ${where}: a ${entry.role} asset must be under ${roleRoot}/`);
            continue;
        }
        if (known.has(where)) {
            problems.push(`manifest: duplicate path ${where}`);
            continue;
        }
        known.add(where);

        const abs = path.join(rootDir, ...where.split('/'));
        let stat;
        try {
            stat = lstatSync(abs);
        } catch (error) {
            problems.push(error.code === 'ENOENT' ? `missing: ${where}` : `unreadable: ${where}: ${error.code ?? error.message}`);
            continue;
        }
        if (stat.isSymbolicLink() || !stat.isFile()) {
            problems.push(`not a regular file: ${where}`);
            continue;
        }
        let bytes;
        try {
            bytes = readFileSync(abs);
        } catch (error) {
            problems.push(`unreadable: ${where}: ${error.code ?? error.message}`);
            continue;
        }
        checked += 1;
        if (bytes.length !== entry.bytes) {
            problems.push(`size mismatch: ${where}: expected ${entry.bytes}, got ${bytes.length}`);
        }
        const actual = createHash('sha256').update(bytes).digest('hex');
        if (actual !== entry.sha256) {
            problems.push(`hash mismatch: ${where}: expected ${entry.sha256}, got ${actual}`);
        }
    }

    // Extra files: anything under the two asset roots that the manifest does not list.
    for (const base of [PRODUCTION_ROOT, TEST_ONLY_ROOT]) {
        const baseAbs = path.join(rootDir, ...base.split('/'));
        if (!existsSync(baseAbs)) {
            if (base === PRODUCTION_ROOT) problems.push(`missing folder: ${base}`);
            continue;
        }
        const found = [];
        walk(baseAbs, base, found, problems);
        for (const rel of found) {
            if (!known.has(rel)) problems.push(`unexpected file: ${rel}`);
        }
    }

    return { ok: problems.length === 0, problems, checked };
}

function main() {
    const rootArg = process.argv[2];
    const rootDir = rootArg ? path.resolve(rootArg) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const result = verify(rootDir);
    if (result.ok) {
        console.log(`terrain assets OK (${result.checked} files)`);
        return;
    }
    console.error(`terrain assets FAILED (${result.problems.length} problem${result.problems.length === 1 ? '' : 's'}):`);
    for (const problem of result.problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
