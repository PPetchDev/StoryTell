import { APIRequestContext, expect, Page, test } from '@playwright/test';

// The Story editor's tour (brief 2026-12-08-story-editor, section 9). Every other spec starts with it
// seen (playwright.config.ts); this one starts on a device that has not seen it.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [] } });

async function createStory(request: APIRequestContext, playable: boolean): Promise<number> {
    const created = await request.post('/api/stories', { data: { title: 'The Market' } });
    const storyId = (await created.json()).id as number;
    if (playable) {
        await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A grassland market.', opening: 'Dust and bells.' } });
        await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Petch', description: 'A traveller.' } });
        await request.post(`/api/stories/${storyId}/characters`, {
            data: { name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' },
        });
    }
    return storyId;
}

const seen = (page: Page) => page.evaluate(() => window.localStorage.getItem('storytell.editorTourSeen'));

test('opens once on a Story that is not playable, with its three steps, and never again after Got it', async ({ page, request }) => {
    const storyId = await createStory(request, false);
    try {
        await page.goto(`/stories/${storyId}`);
        const one = page.getByRole('dialog', { name: 'Fill in the tabs' });
        await expect(one).toContainText('Only what is marked Required is needed to play. The rest is optional.');
        await expect(one).toContainText('The basics. To play: a Title, a Setting, an Opening, a Role, and one Character with Appearance, Personality and Voice.');
        await expect(one).toContainText('1 of 3');
        await one.getByRole('button', { name: 'Next' }).tap();
        const two = page.getByRole('dialog', { name: 'Let the AI help' });
        await expect(two).toContainText('Both are optional, and both use text credit.');
        await expect(two.getByText('Uses credit')).toHaveCount(2);
        await two.getByRole('button', { name: 'Next' }).tap();
        const three = page.getByRole('dialog', { name: 'Play when it is ready' });
        await expect(three).toContainText('Your changes save by themselves.');
        await expect(three).toContainText('3 of 3');
        await three.getByRole('button', { name: 'Got it' }).tap();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await seen(page)).toBe('1');

        await page.reload();
        await expect(page.getByRole('tab', { name: /^Story/ })).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);

        // The foot of the Story tab brings it back at step 1.
        await page.getByRole('button', { name: 'Show the editor tour' }).tap();
        await expect(page.getByRole('dialog', { name: 'Fill in the tabs' })).toBeVisible();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('Skip marks it seen', async ({ page, request }) => {
    const storyId = await createStory(request, false);
    try {
        await page.goto(`/stories/${storyId}`);
        await page.getByRole('dialog', { name: 'Fill in the tabs' }).getByRole('button', { name: 'Skip' }).tap();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await seen(page)).toBe('1');
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('a playable Story never opens it by itself', async ({ page, request }) => {
    const storyId = await createStory(request, true);
    try {
        await page.goto(`/stories/${storyId}`);
        await expect(page.getByText('Playable')).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await seen(page)).toBeNull();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('every step fits 320x640 with Skip in view', async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const storyId = await createStory(request, false);
    try {
        await page.goto(`/stories/${storyId}`);
        for (const title of ['Fill in the tabs', 'Let the AI help']) {
            const dialog = page.getByRole('dialog', { name: title });
            await page.waitForTimeout(600);
            const skip = (await dialog.getByRole('button', { name: 'Skip' }).boundingBox())!;
            expect(skip.y + skip.height).toBeLessThanOrEqual(624);
            await dialog.getByRole('button', { name: 'Next' }).tap();
        }
        const last = page.getByRole('dialog', { name: 'Play when it is ready' });
        await page.waitForTimeout(600);
        const got = (await last.getByRole('button', { name: 'Got it' }).boundingBox())!;
        expect(got.y + got.height).toBeLessThanOrEqual(624);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
