import { APIRequestContext, expect, test } from '@playwright/test';
import { openModelsRow } from './harness/settings';

// The Models card: a provider and a model for each picture job (brief 2026-12-08-settings-usage, section 13).
// Used on a phone: 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const SLOTS = ['expression', 'place', 'outfit_sprite', 'wardrobe'];

async function reset(request: APIRequestContext) {
    await request.put('/api/settings', {
        data: {
            imageModel: 'seedream-v4-edit',
            snapshotSize: '1K',
            imageRoutes: Object.fromEntries(SLOTS.map((slot) => [slot, null])),
        },
    });
}

test.beforeEach(async ({ request }) => reset(request));
test.afterEach(async ({ request }) => reset(request));

test('a picture job left empty follows Snapshot, and its own provider saves and survives a reload', async ({ page, request }) => {
    await page.goto('/settings');
    await openModelsRow(page, 'Expression');
    const provider = page.getByLabel('Expression provider');
    await expect(provider).toHaveValue('');
    await expect(provider.locator('option').first()).toHaveText('Same as Snapshot');
    await expect(page.getByText('Needs a picture, so only models that take one are listed.').first()).toBeVisible();

    await provider.selectOption('nanogpt');
    await expect(page.getByRole('button', { name: 'Expression model' })).toContainText('Qwen Image');
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    const saved = await (await request.get('/api/settings')).json();
    expect(saved.settings.imageRoutes.expression).toEqual({ provider: 'nanogpt', model: 'qwen-image' });

    await page.reload();
    await openModelsRow(page, 'Expression');
    await expect(page.getByLabel('Expression provider')).toHaveValue('nanogpt');

    // Back to "Same as Snapshot" clears it.
    await page.getByLabel('Expression provider').selectOption('');
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    const cleared = await (await request.get('/api/settings')).json();
    expect(cleared.settings.imageRoutes.expression).toBeNull();
});

test('the model sheet searches, says when nothing matches, and picks a model', async ({ page, request }) => {
    await page.goto('/settings');
    await openModelsRow(page, 'Snapshot');
    await page.getByLabel('Snapshot provider').selectOption('modelscope');
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    await page.getByRole('button', { name: 'Snapshot model' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Search models').fill('clear');
    await expect(sheet.getByRole('button', { name: /^ClearAnime ZiT2/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Qwen Image 2\.1/ })).toHaveCount(0);

    await sheet.getByLabel('Search models').fill('zzzz');
    await expect(sheet.getByText('No model matches “zzzz”.')).toBeVisible();

    await sheet.getByLabel('Search models').fill('zit2');
    await sheet.getByRole('button', { name: /^ClearAnime ZiT2/ }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Snapshot model' })).toContainText('ClearAnime ZiT2');
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    const saved = await (await request.get('/api/settings')).json();
    expect(saved.settings.imageRoutes.snapshot.model).toBe('Trapdaar/ClearAnime_ZiT2');
});

test('ModelScope takes a typed model id, shown as Custom', async ({ page, request }) => {
    await page.goto('/settings');
    await openModelsRow(page, 'Place picture');
    await page.getByLabel('Place picture provider').selectOption('modelscope');
    await page.getByRole('button', { name: 'Place picture model' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Type a model id').fill('someone/Some-Model');
    await sheet.getByRole('button', { name: 'Use' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Place picture model' })).toContainText('someone/Some-Model');
    await expect(page.getByRole('button', { name: 'Place picture model' })).toContainText('Custom');
    await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
    const saved = await (await request.get('/api/settings')).json();
    expect(saved.settings.imageRoutes.place).toEqual({ provider: 'modelscope', model: 'someone/Some-Model' });
});

test('a used-up ModelScope quota is said in words and the choice goes back', async ({ page }) => {
    await page.route('**/api/settings', async (route) => {
        if (route.request().method() !== 'PUT') return route.continue();
        await route.fulfill({
            status: 429,
            json: { error: { code: '429.001.007', message: 'quota' } },
        });
    });
    await page.goto('/settings');
    await openModelsRow(page, 'Wardrobe');
    await page.getByLabel('Wardrobe provider').selectOption('modelscope');
    await expect(page.locator('strong', { hasText: "Today's free quota is used up." })).toBeVisible();
    await expect(page.getByLabel('Wardrobe provider')).toHaveValue('');
});

test('a picture job fits a 320px phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/settings');
    await openModelsRow(page, 'Snapshot');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const box = await page.getByRole('button', { name: 'Snapshot model' }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
});
