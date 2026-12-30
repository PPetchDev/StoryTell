import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from 'next/constants';

const appRoot = path.dirname(fileURLToPath(import.meta.url));

// This checkout's root. Worktrees live under .claude/worktrees/ inside the main checkout,
// and Next would otherwise pick the outermost lockfile as the root and watch every
// worktree, reloading the page whenever another session builds.
const repoRoot = path.resolve(appRoot, '../..');

// The Terrain assets must match their pins (S4b). Checked only for `next dev` and
// `next build`, by exact phase, never `next start`. The check is a plain .mjs script run as a
// child process, so TypeScript never imports it. With STORYTELL_TERRAIN_SOURCE_ROOT set, it
// first copies the four production files from that folder; a bad source fails the run.
function verifyTerrainAssets(): void {
    try {
        execFileSync(process.execPath, [path.join(appRoot, 'scripts', 'verify-terrain-assets.mjs'), '--production', appRoot], {
            stdio: 'inherit',
        });
    } catch {
        throw new Error('Terrain assets failed the integrity check (see the messages above). Stopping.');
    }
}

// Where the NestJS API listens. The browser only ever talks to this Next.js server, which
// proxies /api/* to the API, so Tailscale serve fronts a single port. Read at `next dev`,
// and at `next build` for a production build, so set it for both.
const apiOrigin = process.env.API_ORIGIN ?? 'http://127.0.0.1:4001';

const nextConfig: NextConfig = {
    // Playwright sets its own, so E2E can run beside a running `npm run dev`.
    distDir: process.env.NEXT_DIST_DIR ?? '.next',
    turbopack: { root: repoRoot },
    // `next dev` refuses dev-only requests (the HMR socket among them) from any hostname but
    // localhost, and a page that can't open the socket sits on "Loading…". Dev is played from a
    // phone over the tailnet too: the PC's *.ts.net name (Tailscale serve) and its 100.x address,
    // or over the house's own Wi-Fi by the PC's private address.
    // Dev only; a production build ignores this.
    allowedDevOrigins: ['**.ts.net', '100.*.*.*', '192.168.*.*', '10.*.*.*'],
    experimental: {
        // E2E turns it off: a dev cache left by the previous run made the first page of the
        // next run reload in a loop ("HMR hash mismatch") until the cache was deleted.
        turbopackFileSystemCacheForDev: process.env.NEXT_DEV_FS_CACHE !== 'off',
        // The /api rewrite buffers each request body up to this size and cuts the rest (10 MB by
        // default). A Character card goes through as picked, up to the API's 15 MB, so the body
        // must pass whole; a bigger one must reach the API too, so it answers its own size error.
        proxyClientMaxBodySize: '20mb',
        // The /api rewrite gives up on an answer after 30 s by default ("socket hang up"), while
        // the API goes on and the provider still bills. Drawing an Expression or a Reference image,
        // a long Thai reading or Write for me can take longer, so wait as long as the slowest does.
        proxyTimeout: 180_000,
    },
    poweredByHeader: false,
    // The dev-only route badge sits in a bottom corner, over the bottom nav's first tab.
    // Compile and runtime errors still show without it.
    devIndicators: false,
    async rewrites() {
        return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
    },
    async headers() {
        return [
            {
                // A stale service worker would pin an old app shell, so always revalidate it.
                source: '/sw.js',
                headers: [{ key: 'Cache-Control', value: 'no-cache' }],
            },
            {
                // The drawn parts of the look (app/styles/ink.css). A changed drawing gets a new folder
                // number, so these are kept for good, and no key waits for its face on the next page.
                source: '/ink/:path*',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
            },
            {
                // The type (app/styles/fonts.css), by the same rule.
                source: '/fonts/:path*',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
            },
            {
                // The Room's pictures (sprites, furniture): a changed picture needs a new folder or file name.
                source: '/room/:path*',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
            },
        ];
    },
};

export default function config(phase: string): NextConfig {
    if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_BUILD) verifyTerrainAssets();
    return nextConfig;
}
