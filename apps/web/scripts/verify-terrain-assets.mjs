#!/usr/bin/env node
// Fail-closed integrity check for the pinned Terrain assets (Phase 2.8 S4b-M1).
//
// - next.config.ts runs it (child process, `--production`) for `next dev` and `next build` only.
// - The manifest lives in this file. Every entry has a `role`:
//     production: served from public/tiles/map/v1/
//     test-only:  kept under unit/fixtures/terrain/ (Forest is disabled for v1)
// - verify(rootDir) reads the files under rootDir (the apps/web folder) and returns every
//   problem it finds in one pass. It never throws for a bad asset and never "fixes" anything.
//   The hash is the proof of equality; a size is only an extra hint, never a pass.
// - verify(rootDir, manifest, { productionOnly: true }) (D08) checks exactly the four files of
//   PRODUCTION_ALLOWLIST and ignores the test-only (Forest) files.
// - syncFromSource(rootDir, sourceRoot) (D10-B) copies the four allowlisted files from an
//   external source folder, after checking every source file against its pin, with rollback.
// - CLI: node scripts/verify-terrain-assets.mjs [rootDir] [--production]
//     (exit 0 = ok, 1 = problems)
//     --production: when STORYTELL_TERRAIN_SOURCE_ROOT is set, copy from it first and fail
//     when it is unusable (never a silent fallback); when it is not set, verify the committed
//     copy only. Then verify the four production files.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PRODUCTION_ROOT = 'public/tiles/map/v1';
export const TEST_ONLY_ROOT = 'unit/fixtures/terrain';
export const SOURCE_ENV = 'STORYTELL_TERRAIN_SOURCE_ROOT';

// D08: the only files the production mode and the copy step may touch. Never a folder.
export const PRODUCTION_ALLOWLIST = Object.freeze([
    'public/tiles/map/v1/water-grass-pro-r2/tileset-128x128.png',
    'public/tiles/map/v1/water-grass-pro-r2/metadata.json',
    'public/tiles/map/v1/grass-road-pro/tileset-128x128.png',
    'public/tiles/map/v1/grass-road-pro/metadata.json',
]);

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

function sha256Of(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

/**
 * D09: explain a CR (0x0D) byte in a text asset. Only used after a mismatch, and only for
 * .json files: a PNG legitimately holds CR bytes (its signature has CRLF). It looks at a
 * copy in memory; nothing is normalized or rewritten.
 */
function crDiagnostic(where, bytes, entry) {
    if (!where.endsWith('.json')) return null;
    let cr = 0;
    let crlf = 0;
    for (let i = 0; i < bytes.length; i += 1) {
        if (bytes[i] === 0x0d) {
            cr += 1;
            if (bytes[i + 1] === 0x0a) crlf += 1;
        }
    }
    if (cr === 0) return null;
    const withoutCr = Buffer.from(Array.from(bytes).filter((byte) => byte !== 0x0d));
    const hint =
        sha256Of(withoutCr) === entry.sha256
            ? 'without them the file matches the pin, so it was saved or checked out with CRLF line endings (.gitattributes keeps LF)'
            : 'without them the file still does not match the pin';
    return `CR bytes: ${where}: ${cr} CR (0x0D) byte(s), ${crlf} in CRLF pairs; ${hint}; the file is not normalized or rewritten`;
}

/** Problems of one file's bytes against its pin. The hash decides; the size is only a hint. */
function byteProblems(where, bytes, entry) {
    const problems = [];
    if (bytes.length !== entry.bytes) {
        problems.push(`size mismatch: ${where}: expected ${entry.bytes}, got ${bytes.length}`);
    }
    const actual = sha256Of(bytes);
    if (actual !== entry.sha256) {
        problems.push(`hash mismatch: ${where}: expected ${entry.sha256}, got ${actual}`);
        const cr = crDiagnostic(where, bytes, entry);
        if (cr) problems.push(cr);
    }
    return problems;
}

/**
 * @param {string} rootDir the apps/web folder
 * @param {ReadonlyArray<{role:string,path:string,bytes:number,sha256:string}>} [manifest]
 * @param {{ productionOnly?: boolean }} [options] productionOnly (D08): check exactly the four
 *   PRODUCTION_ALLOWLIST files, ignore test-only entries and the test-only folder.
 * @returns {{ ok: boolean, problems: string[], checked: number }}
 */
export function verify(rootDir, manifest = MANIFEST, options = {}) {
    const productionOnly = options.productionOnly === true;
    const problems = [];
    const known = new Set();
    let checked = 0;

    let entries = manifest;
    if (productionOnly) {
        for (const entry of manifest) {
            if (entry?.role === 'production' && !PRODUCTION_ALLOWLIST.includes(entry.path)) {
                problems.push(`manifest: production entry not in the allowlist: ${entry.path}`);
            }
        }
        for (const allowed of PRODUCTION_ALLOWLIST) {
            if (!manifest.some((entry) => entry?.path === allowed && entry.role === 'production')) {
                problems.push(`manifest: allowlisted file has no production entry: ${allowed}`);
            }
        }
        entries = manifest.filter((entry) => PRODUCTION_ALLOWLIST.includes(entry?.path) && entry.role === 'production');
    }

    for (const entry of entries) {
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
        problems.push(...byteProblems(where, bytes, entry));
    }

    // Extra files: anything under the asset roots that the manifest does not list.
    for (const base of productionOnly ? [PRODUCTION_ROOT] : [PRODUCTION_ROOT, TEST_ONLY_ROOT]) {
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

/** Read one regular file (no symlink). Returns { bytes } or { problem }. */
function readRegular(abs, label) {
    let stat;
    try {
        stat = lstatSync(abs);
    } catch (error) {
        return { problem: error.code === 'ENOENT' ? `missing: ${label}` : `unreadable: ${label}: ${error.code ?? error.message}` };
    }
    if (stat.isSymbolicLink() || !stat.isFile()) return { problem: `not a regular file: ${label}` };
    try {
        return { bytes: readFileSync(abs) };
    } catch (error) {
        return { problem: `unreadable: ${label}: ${error.code ?? error.message}` };
    }
}

/**
 * D10-B: copy the four PRODUCTION_ALLOWLIST files from `sourceRoot` into `rootDir`.
 * sourceRoot holds <folder>/<file> exactly like public/tiles/map/v1/ (the owner's `map` folder).
 * - A source root that is missing, not a folder or not readable fails at once: no copy, no
 *   fallback to the committed copy.
 * - Every source file is checked against its pin BEFORE anything is written. One bad file
 *   means no file is written.
 * - Each file is written to a temp name next to its destination, re-read and hashed, renamed
 *   over the destination, and hashed again. A file that already matches is not rewritten.
 * - On any failure the temp files are removed and the files already replaced are put back
 *   (or removed when they did not exist), so no partial destination stays.
 * @returns {{ ok: boolean, problems: string[], copied: string[], unchanged: string[] }}
 */
export function syncFromSource(rootDir, sourceRoot, manifest = MANIFEST) {
    const result = { ok: false, problems: [], copied: [], unchanged: [] };
    const fail = (...problems) => {
        result.problems.push(...problems);
        return result;
    };

    if (typeof sourceRoot !== 'string' || sourceRoot.trim() === '') {
        return fail(`${SOURCE_ENV} is set but empty`);
    }
    try {
        if (!statSync(sourceRoot).isDirectory()) return fail(`${SOURCE_ENV}: not a folder: ${sourceRoot}`);
        readdirSync(sourceRoot);
    } catch (error) {
        return fail(`${SOURCE_ENV}: source folder is missing or not accessible: ${sourceRoot}: ${error.code ?? error.message}`);
    }

    const items = [];
    for (const rel of PRODUCTION_ALLOWLIST) {
        const entry = manifest.find((candidate) => candidate?.path === rel && candidate.role === 'production');
        if (!entry) return fail(`manifest: allowlisted file has no production entry: ${rel}`);
        const sub = rel.slice(PRODUCTION_ROOT.length + 1);
        items.push({ entry, rel, src: path.join(sourceRoot, ...sub.split('/')), dst: path.join(rootDir, ...rel.split('/')), sub });
    }

    // 1. Check every source file against its pin before any write.
    for (const item of items) {
        const read = readRegular(item.src, `source ${item.sub}`);
        if (read.problem) {
            result.problems.push(read.problem);
            continue;
        }
        const problems = byteProblems(`source ${item.sub}`, read.bytes, item.entry);
        if (problems.length) result.problems.push(...problems);
        else item.bytes = read.bytes;
    }
    if (result.problems.length) return result;

    // 2. Read each destination (it may be missing, but never something that is not a file).
    for (const item of items) {
        if (!existsSyncLstat(item.dst)) {
            item.before = null;
            continue;
        }
        const read = readRegular(item.dst, item.rel);
        if (read.problem) {
            result.problems.push(`destination: ${read.problem}`);
            continue;
        }
        item.before = read.bytes;
    }
    if (result.problems.length) return result;

    // 3. Write the files that differ; roll back on any failure.
    const applied = [];
    const temps = [];
    const writeAtomic = (dst, bytes, tag) => {
        mkdirSync(path.dirname(dst), { recursive: true });
        const tmp = `${dst}.tmp-${process.pid}-${tag}`;
        temps.push(tmp);
        writeFileSync(tmp, bytes, { flag: 'wx' });
        if (sha256Of(readFileSync(tmp)) !== sha256Of(bytes)) throw new Error('temp file hash differs from the bytes written');
        renameSync(tmp, dst);
    };
    try {
        for (const item of items) {
            if (item.before && sha256Of(item.before) === item.entry.sha256) {
                result.unchanged.push(item.sub);
                continue;
            }
            applied.push(item);
            writeAtomic(item.dst, item.bytes, 'copy');
            const after = readRegular(item.dst, item.rel);
            if (after.problem) throw new Error(after.problem);
            if (sha256Of(after.bytes) !== item.entry.sha256) {
                throw new Error(`destination hash differs from the pin after copy: ${item.rel}`);
            }
            result.copied.push(item.sub);
        }
    } catch (error) {
        result.problems.push(`copy failed: ${error.code ? `${error.code}: ` : ''}${error.message}`);
        for (const item of applied.reverse()) {
            try {
                const now = readRegular(item.dst, item.rel);
                if (item.before && now.bytes && now.bytes.equals(item.before)) continue; // never replaced
                if (item.before) writeAtomic(item.dst, item.before, 'undo');
                else rmSync(item.dst, { force: true });
            } catch (undoError) {
                result.problems.push(`rollback failed: ${item.rel}: ${undoError.code ?? undoError.message}`);
            }
        }
        result.copied = [];
        result.unchanged = [];
    } finally {
        for (const tmp of temps) {
            try {
                rmSync(tmp, { force: true });
            } catch (cleanupError) {
                result.problems.push(`temp cleanup failed: ${tmp}: ${cleanupError.code ?? cleanupError.message}`);
            }
        }
    }
    result.ok = result.problems.length === 0;
    return result;
}

function existsSyncLstat(abs) {
    try {
        lstatSync(abs);
        return true;
    } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
    }
}

function report(problems) {
    console.error(`terrain assets FAILED (${problems.length} problem${problems.length === 1 ? '' : 's'}):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
}

function main() {
    const args = process.argv.slice(2);
    const production = args.includes('--production');
    const rootArg = args.find((arg) => !arg.startsWith('--'));
    const rootDir = rootArg ? path.resolve(rootArg) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

    if (production && process.env[SOURCE_ENV] !== undefined) {
        const synced = syncFromSource(rootDir, process.env[SOURCE_ENV]);
        if (!synced.ok) return report(synced.problems);
        console.log(`terrain assets: copied ${synced.copied.length}, already identical ${synced.unchanged.length} (source ${process.env[SOURCE_ENV]})`);
    }
    const result = verify(rootDir, MANIFEST, { productionOnly: production });
    if (result.ok) {
        console.log(`terrain assets OK (${result.checked} files${production ? ', production only' : ''})`);
        return;
    }
    report(result.problems);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
