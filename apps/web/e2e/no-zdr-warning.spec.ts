import { expect, test } from '@playwright/test';
import { openModelsRow } from './harness/settings';

// A play model that cannot run with Zero Data Retention says so under the Play model select.
for (const width of [390, 320]) {
    test(`a model with no Zero Data Retention warns that its maker may train on Chat text, at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        // No such model is in the catalogue yet, so the first one is marked here.
        await page.route('**/api/settings', async (route) => {
            if (route.request().method() !== 'GET') return route.continue();
            const response = await route.fetch();
            const body = await response.json();
            body.playModels[0].zdr = false;
            body.settings.playModel = body.playModels[0].id;
            await route.fulfill({ response, json: body });
        });
        await page.goto('/settings');
        await openModelsRow(page, 'Play model');

        const warning = page.getByRole('note').filter({ hasText: 'Not private.' });
        await expect(warning).toContainText('cannot run with Zero Data Retention');
        const box = await warning.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    });
}

test('a model with Zero Data Retention shows no such warning', async ({ page }) => {
    await page.goto('/settings');
    await expect(page.getByLabel('Play model')).toBeVisible();
    await expect(page.getByText('Not private.')).toHaveCount(0);
});

test('a Kyrune model says it is on the Kyrune plan and falls back to GLM-5.3', async ({ page }) => {
    await page.route('**/api/settings', async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch();
        const body = await response.json();
        body.playModels[0].onlyOn = 'kyrune';
        body.playModels[0].zdr = false;
        body.settings.playModel = body.playModels[0].id;
        await route.fulfill({ response, json: body });
    });
    await page.goto('/settings');
    await expect(page.getByText("On your Kyrune plan: no charge per turn. When Kyrune can't answer, GLM-5.3 does.")).toBeVisible();
    await expect(page.getByRole('note').filter({ hasText: 'Not private.' })).toBeVisible();
});
