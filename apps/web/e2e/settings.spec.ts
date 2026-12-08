import { expect, Page, test } from '@playwright/test';
import { openModelsRow } from './harness/settings';

// Used on a phone (spec: "Phone width"): 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('changing the play model shows a Drift warning and saves it at once', async ({ page, request }) => {
    await page.goto('/settings');
    await openModelsRow(page, 'Play model');
    const playModel = page.getByLabel('Play model');
    await expect(playModel).toHaveValue('glm-5.3');
    await expect(page.getByText('Drift warning.')).toHaveCount(0);
    // The chosen model's price, under the select.
    await expect(page.getByText('$0.56 in / $2.50 out per million tokens · a long turn about $0.02')).toBeVisible();

    try {
        await playModel.selectOption('deepseek-v4-pro');
        // The price line moved on with the subscription route (6e3daf8): a turn is about $0.05 (the turn budget is 32,000 tokens), and the line names the host.
        await expect(page.getByText('On DeepInfra: $1.30 in / $2.60 out per million tokens · a long turn about $0.05. Usage shows the host serving now.')).toBeVisible();
        await expect(page.getByText('$0.56 in', { exact: false })).toHaveCount(0);

        // Next.js adds its own role="alert" route announcer, so filter on the text.
        await expect(page.getByRole('alert').filter({ hasText: 'Drift warning.' })).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
        await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);

        // Kept after a reload; the page now opens on that model, so there is nothing to warn about.
        await page.reload();
        await openModelsRow(page, 'Play model');
        await expect(page.getByLabel('Play model')).toHaveValue('deepseek-v4-pro');
        await expect(page.getByText('Drift warning.')).toHaveCount(0);
    } finally {
        // Leaves the shared e2e database as it was found.
        await request.put('/api/settings', { data: { playModel: 'glm-5.3' } });
    }
});

/** Picks a model of the Snapshot row from its sheet, as the owner does. */
async function pickSnapshotModel(page: Page, label: string) {
    await page.getByRole('button', { name: 'Snapshot model' }).click();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${label}`) }).click();
}

test('Snapshot size: 2K only for a model drawn at 2K, each size with its price', async ({ page, request }) => {
    await page.goto('/settings');
    await openModelsRow(page, 'Snapshot');
    const size = page.getByLabel('Snapshot size');
    await expect(page.getByLabel('Snapshot provider')).toHaveValue('venice');
    await expect(page.getByRole('button', { name: 'Snapshot model' })).toContainText('Seedream V4.5 edit');
    await expect(size).toHaveValue('1K');
    // Seedream V4.5 edit is drawn at 1K only.
    await expect(size.locator('option')).toHaveText(['1K · $0.05']);

    try {
        await pickSnapshotModel(page, 'Seedream V5 Pro edit');
        await expect(size.locator('option')).toHaveText(['1K · $0.06', '2K · $0.11']);
        await size.selectOption('2K');
        await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');

        await page.reload();
        await openModelsRow(page, 'Snapshot');
        await expect(page.getByRole('button', { name: 'Snapshot model' })).toContainText('Seedream V5 Pro edit');
        await expect(page.getByLabel('Snapshot size')).toHaveValue('2K');

        // A model without 2K goes back to 1K, here and in what is saved.
        await pickSnapshotModel(page, 'Qwen edit uncensored');
        await expect(page.getByLabel('Snapshot size')).toHaveValue('1K');
        await expect(page.getByLabel('Snapshot size').locator('option')).toHaveText(['1K · $0.04']);
        await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
        const saved = await (await request.get('/api/settings')).json();
        expect(saved.settings).toMatchObject({ imageModel: 'qwen-edit-uncensored', snapshotSize: '1K' });
    } finally {
        await request.put('/api/settings', { data: { imageModel: 'seedream-v4-edit', snapshotSize: '1K' } });
    }
});

// .scratch/alibaba-snapshots/spec.md, Testing Decision 3: Qwen Image 3 Pro is offered where an Alibaba key is set (the fake says one is).
test('Snapshot model: Qwen Image 3 Pro on the Alibaba plan, at 1K or 2K with no price, fits a 360px phone', async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/settings');
    await openModelsRow(page, 'Snapshot');
    const size = page.getByLabel('Snapshot size');
    await expect(page.getByLabel('Snapshot provider').locator('option', { hasText: 'Alibaba' })).toHaveCount(1);

    try {
        await page.getByLabel('Snapshot provider').selectOption('alibaba');
        await expect(page.getByRole('button', { name: 'Snapshot model' })).toContainText('Qwen Image 3 Pro');
        await expect(size.locator('option')).toHaveText(['1K', '2K']);
        await size.selectOption('2K');
        await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');

        await page.reload();
        await openModelsRow(page, 'Snapshot');
        await expect(page.getByLabel('Snapshot provider')).toHaveValue('alibaba');
        await expect(page.getByLabel('Snapshot size')).toHaveValue('2K');
        // The row stays inside the phone's width.
        const box = await page.getByRole('button', { name: 'Snapshot model' }).boundingBox();
        expect(box!.x + box!.width).toBeLessThanOrEqual(360);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    } finally {
        await request.put('/api/settings', { data: { imageModel: 'seedream-v4-edit', snapshotSize: '1K' } });
    }
});

// Picture rating: 16+ by default, saved at once, and the note says what it means.
test('Picture rating: 16+ by default, 18+ saves, on a 360px phone', async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/settings');
    const rating = page.getByLabel('Picture rating');
    await expect(rating).toHaveValue('16+');
    await expect(page.getByText('Snapshots stay at fanservice, with no nudity, unless the story itself turns explicit.')).toBeVisible();

    try {
        await rating.selectOption('18+');
        await expect(page.getByText('Snapshots may show whatever the scene does.')).toBeVisible();
        await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');

        await page.reload();
        await expect(page.getByLabel('Picture rating')).toHaveValue('18+');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    } finally {
        await request.put('/api/settings', { data: { pictureRating: '16+' } });
    }
});
