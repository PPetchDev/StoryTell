import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { barLine, doorItem } from './harness/door';

// Move on, and Chapters (.scratch/scene-chapters/spec.md), on a phone: 390px wide, with touch; then measured at 360 and 320.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const OPENING = 'Smoke curls from the fire.\n\n@Nara: Drink, guest.';
const STAYS = '{"bond_changes":[],"arc_steps":[],"scene":{"reason":"Not yet.","move_on":false}}';
const NO_OPS = '{"operations":[]}';
const SUMMARY = "Ash drank the mare's milk at Nara's fire and asked nothing yet.";

const script = (request: APIRequestContext, kind: string, replies: unknown[]) => request.post('/api/testing/fake-gateway/text', { data: { kind, replies } });

/** Nara's camp with three Scenes, and a Chat one reply in. */
async function createChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Steppe' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: "A herders' camp on the steppe.", opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A trader passing through.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Nara', appearance: 'Tall.', personality: 'Warm and teasing.', voice: 'Quick.' } });
    await request.post(`/api/stories/${storyId}/scenes`, {
        data: { name: "Mare's milk", situation: 'Ash is a guest at the fire.', moveOnCondition: 'Ash asks where the tribe keeps its cows.' },
    });
    await request.post(`/api/stories/${storyId}/scenes`, { data: { name: 'The guest tent', situation: 'Night in the guest tent.', moveOnCondition: 'Nara tells a secret.' } });
    await request.post(`/api/stories/${storyId}/scenes`, { data: { name: 'The fire', situation: 'A lord comes to the fire.' } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    const chatId = (await chat.json()).id as number;

    await script(request, 'turn', [{ text: '@Nara: Slowly. It bites.', model: 'glm-5.3' }]);
    await script(request, 'judge', [STAYS]);
    await script(request, 'memory_extraction', [NO_OPS]);
    expect((await request.post(`/api/stories/${storyId}/chats/${chatId}/messages`, { data: { text: 'I sip the milk.' } })).ok()).toBe(true);
    // The reply's Judge settles before anyone moves on.
    await expect
        .poll(async () => {
            const body = await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json();
            return body.messages.at(-1).judge.status as string;
        })
        .toBe('done');
    return { storyId, chatId };
}

/** The sheet fits the phone: nothing wider than the screen, and Move on is a 44px target. */
async function expectFits(page: Page, sheet: Locator, width: number) {
    await page.setViewportSize({ width, height: 740 });
    await expect(sheet.getByRole('button', { name: 'Move on' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
    for (const control of [sheet.getByRole('button', { name: 'Move on' }), sheet.getByRole('combobox', { name: 'Move on to' })]) {
        const target = (await control.boundingBox())!;
        expect(target.height).toBeGreaterThanOrEqual(44);
        expect(target.x + target.width).toBeLessThanOrEqual(width + 0.5);
    }
}

test('Chapters, from What has happened, moves on to the next Scene, and the Chapter it ended is summarised and can be edited', async ({ page, request }) => {
    await request.delete('/api/testing/fake-gateway');
    const { storyId, chatId } = await createChat(request);
    try {
        await script(request, 'chapter_summary', [SUMMARY]);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await expect(barLine(page)).toHaveText("Mare's milk");

        await (await doorItem(page, 'Chapters')).tap();
        const sheet = page.getByRole('dialog', { name: 'Chapters' });
        await expect(sheet.getByRole('heading', { name: "Chapter 1 · Mare's milk (now)" })).toBeVisible();
        const select = sheet.getByRole('combobox', { name: 'Move on to' });
        // The next Scene in order is chosen already.
        await expect(select).toHaveValue(/\d+/);
        await expect(select.locator('option:checked')).toHaveText('The next Scene, not reached yet');
        // The names of Scenes the Chat has not been in are nowhere: they may give the story away.
        await expect(select.locator('option')).toHaveText(['The next Scene, not reached yet', '2 Scenes ahead, not reached yet', 'Free play (no Scene)']);
        await expect(page.locator('body')).not.toContainText(/The guest tent|The fire/);

        await expectFits(page, sheet, 360);
        await expectFits(page, sheet, 320);
        await page.setViewportSize({ width: 390, height: 844 });

        await sheet.getByRole('button', { name: 'Move on' }).tap();
        await expect(barLine(page)).toHaveText('The guest tent');
        await expect(sheet.getByRole('heading', { name: 'Chapter 2 · The guest tent (now)' })).toBeVisible();
        const chapter = sheet.locator('[data-chapter="1"]');
        await expect(chapter.getByRole('heading', { name: "Chapter 1 · Mare's milk" })).toBeVisible();
        await expect(chapter.getByText(SUMMARY)).toBeVisible();
        await expect(chapter.getByText('You moved on')).toBeVisible();
        // The next Scene is now the one after.
        await expect(select.locator('option:checked')).toHaveText('The next Scene, not reached yet');
        await expect(select.locator('option')).toHaveText(["Mare's milk", 'The next Scene, not reached yet', 'Free play (no Scene)']);

        await chapter.getByRole('button', { name: 'Edit Chapter 1' }).tap();
        await chapter.getByRole('textbox', { name: 'Chapter 1 summary' }).fill('Ash tasted the milk; Nara laughed at the face they made.');
        await chapter.getByRole('button', { name: 'Save' }).tap();
        await expect(chapter.getByText('Ash tasted the milk; Nara laughed at the face they made.')).toBeVisible();
        await expect(chapter.getByText('You moved on · Edited by you')).toBeVisible();

        // It reads back the same after a reload.
        await page.reload();
        await (await doorItem(page, 'Chapters')).tap();
        await expect(page.getByRole('dialog', { name: 'Chapters' }).getByText('Ash tasted the milk; Nara laughed at the face they made.')).toBeVisible();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('a Scene not reached is chosen without its name, and passed over ones stay unnamed; the name shows once the Chat is there', async ({ page, request }) => {
    await request.delete('/api/testing/fake-gateway');
    const { storyId, chatId } = await createChat(request);
    try {
        await script(request, 'chapter_summary', [SUMMARY]);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        // Nor in the door, on its way there.
        await (await doorItem(page, 'Move on')).tap();
        const sheet = page.getByRole('dialog', { name: 'Chapters' });
        const select = sheet.getByRole('combobox', { name: 'Move on to' });
        await select.selectOption({ label: '2 Scenes ahead, not reached yet' });
        await expect(page.locator('body')).not.toContainText(/The guest tent|The fire/);
        await sheet.getByRole('button', { name: 'Move on' }).tap();
        await expect(sheet.getByRole('heading', { name: 'Chapter 2 · The fire (now)' })).toBeVisible();
        await expect(select.locator('option')).toHaveText(["Mare's milk", '1 Scene back, not reached yet', 'Free play (no Scene)']);
        await expect(page.locator('body')).not.toContainText('The guest tent');
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('Move on, in Steer the story, opens the same Chapters; a chosen move into free play, and a failed summary written on Try again', async ({ page, request }) => {
    await request.delete('/api/testing/fake-gateway');
    const { storyId, chatId } = await createChat(request);
    try {
        await script(request, 'chapter_summary', [{ error: 'outage' }]);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await (await doorItem(page, 'Move on')).tap();
        const sheet = page.getByRole('dialog', { name: 'Chapters' });
        await sheet.getByRole('combobox', { name: 'Move on to' }).selectOption({ label: 'Free play (no Scene)' });
        await sheet.getByRole('button', { name: 'Move on' }).tap();

        await expect(sheet.getByRole('heading', { name: 'Chapter 2 · Free play (now)' })).toBeVisible();
        const chapter = sheet.locator('[data-chapter="1"]');
        await expect(chapter.getByText('Couldn’t write this one.')).toBeVisible();
        // From free play, the first Scene is offered, and free play isn't.
        await expect(sheet.getByRole('combobox', { name: 'Move on to' }).locator('option:checked')).toHaveText("Mare's milk");
        await expect(sheet.getByRole('combobox', { name: 'Move on to' }).locator('option')).toHaveText(["Mare's milk", 'The next Scene, not reached yet', '2 Scenes ahead, not reached yet']);

        await script(request, 'chapter_summary', [SUMMARY]);
        await chapter.getByRole('button', { name: 'Try again' }).tap();
        await expect(chapter.getByText(SUMMARY)).toBeVisible();
        await expect(chapter.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
