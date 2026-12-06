import { APIRequestContext, expect, Page, test } from '@playwright/test';

/** A Story holds up to 12 Characters: the editor and the Chat show all of them and nothing overflows. */
async function createCrowd(request: APIRequestContext, count: number): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Crowded Hall', setting: 'A long hall.', opening: 'Everyone is here.' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    for (let n = 1; n <= count; n++) {
        const added = await request.post(`/api/stories/${storyId}/characters`, {
            data: { name: `Guest ${n} of the Hall`, appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' },
        });
        expect(added.ok()).toBe(true);
    }
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

async function noSidewaysScroll(page: Page): Promise<void> {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
}

for (const [label, viewport, touch] of [
    ['390px', { width: 390, height: 844 }, true],
    ['360px', { width: 360, height: 800 }, true],
    ['320px', { width: 320, height: 640 }, true],
    ['desktop', { width: 1280, height: 900 }, false],
] as const) {
    test.describe(`12 Characters at ${label}`, () => {
        test.use({ viewport, hasTouch: touch, isMobile: touch });

        test('the editor lists all 12, Add Character is disabled with its note, nothing overflows', async ({ page, request }) => {
            const { storyId } = await createCrowd(request, 12);
            await page.goto(`/stories/${storyId}?tab=characters`);
            await expect(page.getByRole('region', { name: /^Character \d+$/ })).toHaveCount(12);
            await expect(page.getByRole('region', { name: 'Character 12', exact: true })).toBeVisible();
            await expect(page.getByRole('button', { name: 'Add Character' })).toBeDisabled();
            await expect(page.getByText('A Story holds at most 12 Characters.')).toBeVisible();
            await noSidewaysScroll(page);
        });

        test('the 9th Character can still be added; the Chat of a full cast does not overflow', async ({ page, request }) => {
            const { storyId } = await createCrowd(request, 8);
            await page.goto(`/stories/${storyId}?tab=characters`);
            await expect(page.getByRole('button', { name: 'Add Character' })).toBeEnabled();
            await page.getByRole('button', { name: 'Add Character' }).click();
            await expect(page.getByRole('region', { name: /^Character \d+$/ })).toHaveCount(9);
            await expect(page.getByRole('button', { name: 'Add Character' })).toBeEnabled();

            const full = await createCrowd(request, 12);
            await page.goto(`/stories/${full.storyId}/chats/${full.chatId}`);
            await expect(page.getByText('Everyone is here.').first()).toBeVisible();
            await noSidewaysScroll(page);
        });
    });
}
