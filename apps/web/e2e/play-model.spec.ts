import { expect, Page, test } from '@playwright/test';
import { openModelsRow } from './harness/settings';

// The Play model row: the built-in list as it was, or the NanoGPT subscription's own list.
// NanoGPT is not set up on the dev server, so its states are mocked here.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const LIST = {
    models: [
        { id: 'z-ai/glm-5.3', name: 'GLM 5.3', contextLength: 1048576, priceUsdPerMillion: { input: 0.6, output: 1.1 }, reasoning: true, structuredOutput: true, zdr: true, fitsTurns: true },
        { id: 'acme/open-chat-1', name: 'Open Chat 1', contextLength: 131072, priceUsdPerMillion: { input: 0.2, output: 0.4 }, reasoning: false, structuredOutput: false, zdr: false, fitsTurns: true },
        { id: 'acme/tiny-8k', name: 'Tiny 8K', contextLength: 8192, priceUsdPerMillion: { input: 0.01, output: 0.02 }, reasoning: false, structuredOutput: true, zdr: true, fitsTurns: false },
        { id: 'moon/deep-9', name: 'Deep 9', contextLength: 262144, priceUsdPerMillion: { input: 1, output: 3 }, reasoning: true, structuredOutput: true, zdr: true, fitsTurns: true },
    ],
    samplers: [
        { param: 'temperature', min: 0, max: 2, step: 0.05, suggested: null },
        { param: 'topP', min: 0.05, max: 1, step: 0.01, suggested: null },
    ],
    minContextTokens: 40000,
    status: { listFetchedAt: '2026-12-08T07:52:58.445Z', listFailed: false },
};

interface Mock {
    patches: Array<Record<string, unknown>>;
    answer?: { status: number; code: string };
}

/** NanoGPT set up (or not), a list to pick from, and every PATCH kept; the real API answers GETs. */
async function mockNanoGpt(page: Page, options: { available?: boolean; saved?: string | null } = {}): Promise<Mock> {
    const mock: Mock = { patches: [] };
    const available = options.available ?? true;
    await page.route('**/api/settings', async (route) => {
        const method = route.request().method();
        if (method === 'GET') {
            const response = await route.fetch();
            const body = await response.json();
            body.playProviders = [
                { id: 'builtin', label: 'Built-in list', available: true },
                { id: 'nanogpt', label: 'NanoGPT subscription', available },
            ];
            if (options.saved) {
                body.settings.playProvider = 'nanogpt';
                body.settings.nanoGptPlayModel = options.saved;
            }
            return route.fulfill({ response, json: body });
        }
        if (method === 'PATCH') {
            mock.patches.push(route.request().postDataJSON());
            if (mock.answer) {
                return route.fulfill({
                    status: mock.answer.status,
                    json: { error: { code: mock.answer.code, message: 'refused' } },
                });
            }
            const response = await route.fetch({ method: 'GET' });
            return route.fulfill({ response, json: await response.json() });
        }
        return route.continue();
    });
    await page.route('**/api/settings/nanogpt-play-models', (route) => route.fulfill({ json: LIST }));
    return mock;
}

test('the built-in list is the Play model as before', async ({ page }) => {
    await mockNanoGpt(page);
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    await expect(page.locator('#play-provider')).toHaveValue('builtin');
    await expect(page.getByLabel('Play model')).toBeVisible();
    await expect(page.getByRole('button', { name: 'NanoGPT model' })).toHaveCount(0);
});

test('NanoGPT not set up is shown as such and cannot be chosen', async ({ page }) => {
    await mockNanoGpt(page, { available: false });
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    const option = page.locator('#play-provider option', { hasText: 'NanoGPT subscription' });
    await expect(option).toHaveText('NanoGPT subscription (not set up)');
    await expect(option).toBeDisabled();
});

test('a NanoGPT model is searched, picked, saved and says when it is not private', async ({ page }) => {
    const mock = await mockNanoGpt(page);
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    await page.locator('#play-provider').selectOption('nanogpt');

    // No model yet: its list opens at once, with what each model holds and costs.
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: /^GLM 5\.3/ })).toContainText('z-ai/glm-5.3 · 1.0M tokens · $0.60 in / $1.10 out per million tokens');
    await expect(sheet.getByText('3 of 4 can be chosen.')).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Tiny 8K/ })).toBeDisabled();
    await expect(sheet.getByRole('button', { name: /^Tiny 8K/ })).toContainText('Too small for a turn');

    await sheet.getByLabel('Search models').fill('zzzz');
    await expect(sheet.getByText('No model matches “zzzz”.')).toBeVisible();
    await sheet.getByLabel('Search models').fill('acme/open');
    await expect(sheet.getByRole('button', { name: /^Deep 9/ })).toHaveCount(0);
    await sheet.getByRole('button', { name: /^Open Chat 1/ }).click();

    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    expect(mock.patches).toEqual([{ playProvider: 'nanogpt', nanoGptPlayModel: 'acme/open-chat-1' }]);
    await expect(page.getByRole('button', { name: 'NanoGPT model' })).toContainText('Open Chat 1');
    await expect(page.getByRole('note').filter({ hasText: 'Not private.' })).toContainText('cannot run with Zero Data Retention');
    await expect(page.getByText('Story drafts and Reply checks are written by GLM 5.3 instead.')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Drift warning.' })).toBeVisible();

    // Sampling is temperature and top-p only, saved under the encoded id.
    await page.getByRole('button', { name: 'Sampling' }).click();
    await expect(page.getByLabel('Temperature')).toBeVisible();
    await expect(page.getByLabel('Min-p')).toHaveCount(0);
});

test('a saved NanoGPT model shows on the closed row, and Built-in list goes back with one save', async ({ page }) => {
    const mock = await mockNanoGpt(page, { saved: 'moon/deep-9' });
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    await expect(page.getByRole('button', { name: 'Play model Deep 9 · NanoGPT' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'NanoGPT model' })).toContainText('Deep 9');
    await page.locator('#play-provider').selectOption('builtin');
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    expect(mock.patches).toEqual([{ playProvider: 'builtin' }]);
    await expect(page.getByLabel('Play model')).toBeVisible();
});

test('a refused NanoGPT save says why in plain words and the choice goes back', async ({ page }) => {
    const mock = await mockNanoGpt(page, { saved: 'z-ai/glm-5.3' });
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    mock.answer = { status: 422, code: '422.001.009' };
    await page.getByRole('button', { name: 'NanoGPT model' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Deep 9/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'not on the NanoGPT list now' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'NanoGPT model' })).toContainText('GLM 5.3');

    mock.answer = { status: 409, code: '409.001.008' };
    await page.locator('#play-provider').selectOption('builtin');
    await expect(page.getByRole('alert').filter({ hasText: 'NanoGPT is not set up on this server' })).toBeVisible();
    await expect(page.locator('#play-provider')).toHaveValue('nanogpt');
});

test('the Play row fits a 320px phone with NanoGPT chosen', async ({ page }) => {
    await mockNanoGpt(page, { saved: 'acme/open-chat-1' });
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const box = await page.getByRole('button', { name: 'NanoGPT model' }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
});
