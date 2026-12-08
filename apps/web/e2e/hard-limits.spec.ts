import { openSettingsCard } from './harness/settings';
import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { openCard } from './harness/editor';

// Hard limits (.scratch/hard-limits/spec.md), on a phone: 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const CAP = 1_000;

async function saved(page: Page) {
    await expect(page.getByRole('status').filter({ hasText: /Saved|Saving|Unsaved/ })).toHaveText('Saved');
}

async function accountLimits(request: APIRequestContext): Promise<string> {
    return ((await (await request.get('/api/hard-limits')).json()) as { hardLimits: string }).hardLimits;
}

async function clearAccount(request: APIRequestContext) {
    await request.put('/api/hard-limits', { data: { text: '' } });
}

test.describe("Settings' Hard limits card", () => {
    test.beforeEach(async ({ request }) => clearAccount(request));
    test.afterEach(async ({ request }) => clearAccount(request));

    test('writes Account limits with a count, and they survive a reload', async ({ page, request }) => {
        await page.goto('/settings');
        await openSettingsCard(page, 'Hard limits');
        const card = page.getByRole('region', { name: 'Hard limits' });
        await expect(card.getByText('Holds in every Story you play.')).toBeVisible();
        const box = card.getByRole('textbox', { name: 'Hard limits' });
        await expect(card.getByText('0 / 1,000')).toBeVisible();
        await box.fill("Never write a character's death.");
        await expect(card.getByText('32 / 1,000')).toBeVisible();
        await saved(page);
        expect(await accountLimits(request)).toBe("Never write a character's death.");

        await page.reload();
        const reloaded = page.getByRole('region', { name: 'Hard limits' });
        await expect(reloaded.getByRole('textbox', { name: 'Hard limits' })).toHaveValue("Never write a character's death.");
        await expect(reloaded.getByText('32 / 1,000')).toBeVisible();
    });

    test('a 1,000-character paste is cut at the cap, and clearing empties the box', async ({ page, request }) => {
        await page.goto('/settings');
        await openSettingsCard(page, 'Hard limits');
        const card = page.getByRole('region', { name: 'Hard limits' });
        const box = card.getByRole('textbox', { name: 'Hard limits' });
        await expect(box).toHaveAttribute('maxlength', '1000');
        await box.fill('a'.repeat(CAP + 200));
        await expect(card.getByText('1,000 / 1,000')).toBeVisible();
        await expect(box).toHaveValue('a'.repeat(CAP));
        await saved(page);
        expect(await accountLimits(request)).toBe('a'.repeat(CAP));

        await box.fill('');
        await expect(card.getByText('0 / 1,000')).toBeVisible();
        await saved(page);
        expect(await accountLimits(request)).toBe('');
        await page.reload();
        await expect(page.getByRole('region', { name: 'Hard limits' }).getByRole('textbox', { name: 'Hard limits' })).toHaveValue('');
    });
});

test.describe("the Story editor's Hard limits card", () => {
    test.beforeEach(async ({ request }) => clearAccount(request));

    test('writes Story limits in the Style tab, with the cap, and they survive a reload', async ({ page, request }) => {
        const created = await request.post('/api/stories', { data: { title: 'The Market' } });
        expect(created.ok()).toBe(true);
        const storyId = (await created.json()).id as number;
        const stored = async () => ((await (await request.get(`/api/stories/${storyId}`)).json()) as { hardLimits: string }).hardLimits;
        try {
            await page.goto(`/stories/${storyId}?tab=style`);
            const card = await openCard(page, 'Hard limits');
            await expect(card.getByText('Holds in every Chat of this Story, on top of your account-wide limits.')).toBeVisible();
            const box = card.getByRole('textbox', { name: 'Hard limits' });
            await box.fill('Keep children out of every scene.');
            await expect(card.getByText('33 / 1,000')).toBeVisible();
            await saved(page);
            expect(await stored()).toBe('Keep children out of every scene.');
            // The Story's limits are not the Account's.
            expect(await accountLimits(request)).toBe('');

            await page.reload();
            const reloaded = page.getByRole('region', { name: 'Hard limits' });
            await expect(reloaded.getByRole('textbox', { name: 'Hard limits' })).toHaveValue('Keep children out of every scene.');

            const again = reloaded.getByRole('textbox', { name: 'Hard limits' });
            await again.fill('b'.repeat(CAP + 200));
            await expect(reloaded.getByText('1,000 / 1,000')).toBeVisible();
            await saved(page);
            expect(await stored()).toBe('b'.repeat(CAP));

            await again.fill('');
            await saved(page);
            expect(await stored()).toBe('');
        } finally {
            await request.delete(`/api/stories/${storyId}`);
        }
    });
});
