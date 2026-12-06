import { APIRequestContext, expect, Page, test } from '@playwright/test';

// Player's notebook (.scratch/players-notebook/spec.md), on the user's 360px phone, with touch.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NOTE = 'Theory: Mira knows about the boat.\nPlan: ask her after supper.';

/** Every Story a test made here, taken away after it so the shared e2e database is left as found. */
const made: number[] = [];

test.afterEach(async ({ request }) => {
    for (const storyId of made.splice(0)) await request.delete(`/api/stories/${storyId}`);
});

/** A playable Story and one Chat of it, through the API. */
async function createChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

const notebookItem = async (page: Page) => {
    await page.getByRole('button', { name: 'Chat menu' }).tap();
    return page.getByRole('dialog', { name: 'Chat menu' }).getByRole('button', { name: /^Notebook/ });
};

test("the Notebook opens from the Chat menu beside the Author's note, saves itself, and says it has notes", async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);

    // Right after the Author's note, and empty to begin with.
    await page.getByRole('button', { name: 'Chat menu' }).tap();
    const rows = await page.getByRole('dialog', { name: 'Chat menu' }).locator('button, a').evaluateAll((items) => items.map((item) => item.textContent ?? ''));
    const at = rows.findIndex((label) => label.startsWith('Notebook'));
    expect(rows[at - 1]).toMatch(/^Author's note/);
    expect(rows[at]).toContain('Empty');
    await page.keyboard.press('Escape');

    await (await notebookItem(page)).tap();
    const sheet = page.getByRole('dialog', { name: 'Notebook' });
    await expect(sheet).toContainText('The AI never reads this.');
    const box = sheet.getByRole('textbox', { name: "Player's notebook" });
    await box.fill(NOTE);
    // Fits the phone: the box sits inside the screen and nothing scrolls sideways.
    const fit = (await box.boundingBox())!;
    expect(fit.x).toBeGreaterThanOrEqual(0);
    expect(fit.x + fit.width).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

    // Closed straight away, it is saved all the same.
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect.poll(async () => (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).notebook).toBe(NOTE);

    await page.reload();
    const item = await notebookItem(page);
    // It says there are notes, never what they say.
    await expect(item).toContainText('Has notes');
    await expect(item).not.toContainText('Theory');
    await item.tap();
    await expect(page.getByRole('dialog', { name: 'Notebook' }).getByRole('textbox', { name: "Player's notebook" })).toHaveValue(NOTE);
});

test('the Notebook saves itself a moment after typing stops, with the sheet still open', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await (await notebookItem(page)).tap();
    await page.getByRole('dialog', { name: 'Notebook' }).getByRole('textbox', { name: "Player's notebook" }).fill('Ask Mira about the lamp.');

    await expect.poll(async () => (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).notebook).toBe('Ask Mira about the lamp.');
    await expect(page.getByRole('dialog', { name: 'Notebook' })).toContainText('Saved');
});

test('past 8,000 characters nothing is cut: it says so and saves once the notes are short enough', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await (await notebookItem(page)).tap();
    const sheet = page.getByRole('dialog', { name: 'Notebook' });
    const box = sheet.getByRole('textbox', { name: "Player's notebook" });

    await box.fill('x'.repeat(8_005));
    await expect(box).toHaveValue('x'.repeat(8_005));
    await expect(sheet.getByRole('alert')).toContainText('5 characters over the limit');
    await page.keyboard.press('Escape');
    expect((await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).notebook).toBe('');

    await (await notebookItem(page)).tap();
    await expect(box).toHaveValue('x'.repeat(8_005));
    await box.fill('x'.repeat(8_000));
    await expect(sheet.getByRole('alert')).toHaveCount(0);
    await expect.poll(async () => ((await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).notebook as string).length).toBe(8_000);
});
