import { APIRequestContext, expect, Page, test } from '@playwright/test';

// Archive a Chat (.scratch/archive-a-chat/spec.md), on the user's 360px phone, with touch.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';

const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

/** Every Story a test made here, taken away after it so the shared e2e database is left as found. */
const made: number[] = [];

/** A playable Story with two Chats, through the API, so the browser covers only archiving. */
async function storyWithTwoChats(request: APIRequestContext): Promise<{ storyId: number; first: number; second: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const first = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    const second = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    return { storyId, first, second };
}

test.describe('Archive a Chat', () => {
    test.afterEach(async ({ request }) => {
        for (const storyId of made.splice(0)) await request.delete(`/api/stories/${storyId}`);
    });

    test('archives from the Chat list with Undo, and lists it on the archived page', async ({ page, request }) => {
        const { storyId, first, second } = await storyWithTwoChats(request);
        await page.goto(`/stories/${storyId}/chats`);
        const chats = page.getByRole('list', { name: 'Chats' });
        await expect(chats.getByRole('listitem')).toHaveCount(2);
        // Rename, Archive and Delete sit behind one 44px More button (brief 2026-12-08-chats-dashboard-book, 4.1).
        const more = chats.locator(`[data-chat-id="${first}"]`).getByRole('button', { name: 'Chat actions for Chat 1' });
        const box = (await more.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        await expect(chats.getByRole('button', { name: 'Archive Chat 1' })).toHaveCount(0);

        await more.tap();
        await page.getByRole('dialog', { name: 'Chat actions' }).getByRole('button', { name: 'Archive Chat 1' }).tap();
        const notice = page.locator('[data-archived-notice]');
        await expect(notice).toContainText('Archived “Chat 1”');
        await expect(chats.getByRole('listitem')).toHaveCount(1);
        await expect(page.getByRole('link', { name: 'Archived (1)' })).toBeVisible();
        await noSidewaysScroll(page);

        // Undo puts it back where it was.
        await notice.getByRole('button', { name: 'Undo' }).tap();
        await expect(chats.getByRole('listitem')).toHaveCount(2);
        await expect(page.getByRole('link', { name: /Archived/ })).toHaveCount(0);
        await expect(chats.locator(`[data-chat-id="${first}"]`)).toBeVisible();

        // Archived for good, it waits on the archived page, and stays gone after a reload.
        await chats.getByRole('button', { name: 'Chat actions for Chat 1' }).tap();
        await page.getByRole('dialog', { name: 'Chat actions' }).getByRole('button', { name: 'Archive Chat 1' }).tap();
        await expect(chats.getByRole('listitem')).toHaveCount(1);
        await page.reload();
        await expect(page.getByRole('list', { name: 'Chats' }).getByRole('listitem')).toHaveCount(1);
        await expect(page.locator(`[data-chat-id="${second}"]`)).toBeVisible();
        await page.getByRole('link', { name: 'Archived (1)' }).tap();
        await expect(page).toHaveURL(new RegExp(`/stories/${storyId}/chats/archived$`));
        await expect(page.getByRole('heading', { name: 'Archived Chats' })).toBeVisible();
        const archived = page.getByRole('list', { name: 'Archived Chats' });
        await expect(archived.getByRole('listitem')).toHaveCount(1);
        await noSidewaysScroll(page);

        await archived.getByRole('button', { name: 'Unarchive Chat 1' }).tap();
        await expect(page.getByText('Back in the Chat list.')).toBeVisible();
        await expect(page.getByText('No archived Chats.')).toBeVisible();
        await page.goto(`/stories/${storyId}/chats`);
        await expect(page.getByRole('list', { name: 'Chats' }).getByRole('listitem')).toHaveCount(2);
    });

    test('a Story with every Chat archived shows only the link to them', async ({ page, request }) => {
        const { storyId, first, second } = await storyWithTwoChats(request);
        for (const chatId of [first, second]) expect((await request.post(`/api/stories/${storyId}/chats/${chatId}/archive`)).ok()).toBe(true);

        await page.goto(`/stories/${storyId}/chats`);

        await expect(page.getByRole('link', { name: 'Archived (2)' })).toBeVisible();
        await expect(page.getByText('No Chats yet.')).toHaveCount(0);
        await expect(page.getByRole('list', { name: 'Chats' })).toHaveCount(0);
    });

    test('archives from the Chat menu, says so in a band on one row, and Unarchive brings it back', async ({ page, request }) => {
        const { storyId, first } = await storyWithTwoChats(request);
        await page.goto(`/stories/${storyId}/chats/${first}`);

        await page.getByRole('button', { name: 'Chat menu' }).tap();
        await page.getByRole('dialog', { name: 'Chat menu' }).getByRole('button', { name: /^Archive/ }).tap();

        const band = page.getByRole('group', { name: 'Archived Chat' });
        await expect(band).toBeVisible();
        // One row at 360px: no taller than its 44px button row.
        expect((await band.boundingBox())!.height).toBeLessThanOrEqual(48);
        await noSidewaysScroll(page);
        expect((await (await request.get(`/api/stories/${storyId}/chats`)).json()).archivedCount).toBe(1);
        // The menu no longer offers Archive.
        await page.getByRole('button', { name: 'Chat menu' }).tap();
        await expect(page.getByRole('dialog', { name: 'Chat menu' }).getByRole('button', { name: /^Archive/ })).toHaveCount(0);
        await page.keyboard.press('Escape');

        await band.getByRole('button', { name: 'Unarchive' }).tap();
        await expect(band).toHaveCount(0);
        expect((await (await request.get(`/api/stories/${storyId}/chats`)).json()).archivedCount).toBe(0);
    });
});
