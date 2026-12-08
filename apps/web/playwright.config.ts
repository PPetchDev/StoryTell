import { defineConfig, devices } from '@playwright/test';

import { E2E_API_PORT, E2E_WEB_PORT } from './e2e/harness/ports';

export default defineConfig({
    testDir: './e2e',
    // A shard of scripts/e2e-shards.mjs writes its own results and report, so shards running at once don't clear each other's.
    outputDir: process.env.E2E_RESULTS_DIR ?? 'test-results',
    // One shared API that some tests stop and restart, so tests run one at a time.
    workers: 1,
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    timeout: 60_000,
    expect: { timeout: 15_000 },
    reporter: [['list'], ['html', { open: 'never', outputFolder: process.env.E2E_REPORT_DIR ?? 'playwright-report' }]],
    globalSetup: './e2e/harness/global-setup.ts',
    use: {
        // localhost counts as a secure context, so the service worker and install checks run.
        baseURL: `http://localhost:${E2E_WEB_PORT}`,
        trace: 'retain-on-failure',
        // The first-run tour opens over Home for anyone who has never played, and would cover every
        // Home test. Tests start with it seen; the tour's own spec starts without (welcome-tour.spec.ts).
        // The same for the Chat tour on a new Chat and the Visual novel view's first-use hint
        // (chat-tour.spec.ts starts without both). And the editor tour on a Story not yet playable (editor-tour.spec.ts starts without).
        storageState: {
            cookies: [],
            origins: [
                {
                    origin: `http://localhost:${E2E_WEB_PORT}`,
                    localStorage: [
                        { name: 'storytell.tourSeen', value: '1' },
                        { name: 'storytell.chatTourSeen', value: '1' },
                        { name: 'storytell.novelHintSeen', value: '1' },
                        { name: 'storytell.editorTourSeen', value: '1' },
                    ],
                },
            ],
        },
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                // Read aloud plays without a tap, so tests follow the player's states rather than
                // real sound (.scratch/read-aloud/spec.md, Testing Decisions); the phone's autoplay
                // unlock is checked by eye.
                // A fake microphone for Dictation (it records a test tone; the mic is still asked
                // for per page). Set here for every file: launch options in one file's test.use
                // start a worker of its own, and a new worker per such file only slows the run.
                launchOptions: {
                    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
                },
            },
        },
    ],
    webServer: {
        command: `npx next dev --port ${E2E_WEB_PORT}`,
        url: `http://localhost:${E2E_WEB_PORT}/manifest.webmanifest`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
            API_ORIGIN: `http://127.0.0.1:${E2E_API_PORT}`,
            // Its own build folder, so E2E can run while `npm run dev` is up.
            NEXT_DIST_DIR: process.env.E2E_NEXT_DIR ?? '.next-e2e',
            // Start cold each run; see next.config.ts.
            NEXT_DEV_FS_CACHE: 'off',
        },
    },
});
