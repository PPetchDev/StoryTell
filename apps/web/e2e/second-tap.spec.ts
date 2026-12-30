import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { openStoryMenu } from './harness/home';

// A fast second tap was meant for what was there at the first (Hana, seq 9756 and 9776): it must do
// nothing on the page it lands on. Phones and a tablet, with touch; the taps are real ones, on one spot.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const GAPS = [60, 180, 250, 350];
const made: number[] = [];

test.afterEach(async ({ request }) => {
    while (made.length > 0) await request.delete(`/api/stories/${made.pop()}`);
});

async function makeStory(request: APIRequestContext, playable = true): Promise<number> {
    const created = await request.post('/api/stories', { data: { title: 'The Salt Orchard', introduction: 'You keep the last orchard on a drowned coast.', ...(playable ? { setting: 'A coast.', opening: 'The tide is out.' } : {}) } });
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The keeper.' } });
    for (const name of ['Ansel', 'Brisa', 'Corin', 'Delphine']) await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    return storyId;
}

async function twice(page: Page, target: Locator, gap: number) {
    // Nothing left of the tap that led here.
    await page.waitForTimeout(500);
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(gap);
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(900);
}

/** Every write the page sends, as "POST /continue". */
function writes(page: Page): string[] {
    const sent: string[] = [];
    page.on('request', (one) => {
        if (one.method() !== 'GET') sent.push(`${one.method()} /${one.url().split('/').pop()}`);
    });
    return sent;
}

for (const gap of GAPS) {
    test(`${gap} ms: New Chat makes one Chat and asks for no reply`, async ({ page, request }) => {
        const storyId = await makeStory(request);
        await request.post(`/api/stories/${storyId}/chats`);
        const sent = writes(page);
        // Should it get through, it is only counted: nothing is written and nothing spent.
        await page.route('**/continue', (route) => route.fulfill({ status: 500, json: { error: { code: '500.000.000', message: 'No.' } } }));
        for (const [width, height] of [[320, 640], [360, 740], [390, 844], [412, 915], [768, 1024]]) {
            await page.setViewportSize({ width, height });
            await page.goto(`/stories/${storyId}/about`);
            sent.length = 0;
            await twice(page, page.getByRole('button', { name: 'New Chat' }), gap);
            await expect(page, `${width}`).toHaveURL(/\/chats\/\d+$/);
            await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
            expect(sent.filter((one) => one.endsWith('/continue')), `continue at ${width}`).toEqual([]);
            expect(sent.filter((one) => one === 'POST /chats'), `Chats at ${width}`).toHaveLength(1);
        }
    });

    test(`${gap} ms: a card on Home, Close in full screen, ⋯ Map, and Finish the Story each lead one step`, async ({ page, request }) => {
        const storyId = await makeStory(request);
        const about = `/stories/${storyId}/about`;
        const sent = writes(page);

        await page.goto('/');
        await twice(page, page.getByRole('list', { name: 'Stories' }).getByRole('link', { name: /The Salt Orchard/ }), gap);
        await expect(page).toHaveURL(about);
        await expect(page.getByRole('dialog')).toHaveCount(0);

        await page.locator('[data-line-up] button[aria-current]').tap();
        const view = page.getByRole('dialog', { name: 'Ansel' });
        await expect(view).toBeVisible();
        await twice(page, view.getByRole('button', { name: 'Close' }), gap);
        await expect(page).toHaveURL(about);
        await expect(page.getByRole('dialog')).toHaveCount(0);

        await page.evaluate(() => window.scrollTo(0, 0));
        await twice(page, (await openStoryMenu(page)).getByRole('link', { name: /^World Map/ }), gap);
        await expect(page).toHaveURL(`/stories/${storyId}/map`);

        const draft = await makeStory(request, false);
        await page.goto(`/stories/${draft}/about`);
        await twice(page, page.getByRole('link', { name: 'Finish the Story' }), gap);
        await expect(page).toHaveURL(`/stories/${draft}`);
        expect(sent).toEqual([]);
    });
}

test('two fast taps on a control that stays are two taps, and a tap elsewhere on the new page counts at once', async ({ page, request }) => {
    for (let i = 0; i < 4; i++) await makeStory(request);
    await page.goto('/');
    const find = page.getByRole('button', { name: 'Find a Story' });
    await twice(page, find, 60);
    await expect(page.getByRole('search')).toHaveCount(0);
    await expect(find).toHaveAttribute('aria-expanded', 'false');

    // The spot alone waits, not the page.
    const storyId = made[0];
    await page.goto(`/stories/${storyId}/about`);
    await page.getByRole('button', { name: 'More', exact: true }).tap();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await sheet.waitFor();
    const close = (await sheet.getByRole('button', { name: 'Close' }).boundingBox())!;
    await page.touchscreen.tap(close.x + close.width / 2, close.y + close.height / 2);
    await expect(sheet).toHaveCount(0);
});

test('the cast on the Story page steps along under the finger: fast taps on one spot all count', async ({ page, request }) => {
    const storyId = await makeStory(request);
    for (const name of ['Edda', 'Florian']) await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const count = page.locator('[data-count]');
    for (const gap of [250, 400]) {
        await page.goto(`/stories/${storyId}/about`);
        const track = page.locator('[data-track]');
        await track.scrollIntoViewIfNeeded();
        await expect(count).toHaveText('1 of 6');
        const box = (await track.boundingBox())!;
        const [x, y] = [box.x + box.width * 0.9, box.y + box.height / 2];
        for (let tap = 0; tap < 3; tap++) {
            await page.touchscreen.tap(x, y);
            await page.waitForTimeout(gap);
        }
        await expect(count, `${gap} ms`).toHaveText('4 of 6');
        await expect(page.locator('[data-tap-shield]')).toHaveCount(0);
        await expect(page.getByRole('dialog')).toHaveCount(0);
    }
});
