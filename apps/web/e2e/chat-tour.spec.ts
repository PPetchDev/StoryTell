import { APIRequestContext, expect, Page, test } from '@playwright/test';

// The Chat tour, the first-Chat hint and the Visual novel view's first-use hint (brief 2026-12-08-chat,
// sections 8.5 and 9, N2). Every other spec starts with them seen (playwright.config.ts); this one
// starts on a device that has seen none of them, on a phone.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [] } });

const STAYS = '{"bond_changes":[],"arc_steps":[],"scene":{"reason":"Not yet.","move_on":false}}';
const NO_OPS = '{"operations":[]}';

const script = (request: APIRequestContext, kind: string, replies: unknown[]) => request.post('/api/testing/fake-gateway/text', { data: { kind, replies } });

/** A Story with one Character, and a new Chat with only its Opening. */
async function createChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Ferry' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A harbour at dusk.', opening: '@Mira: The ferry is gone.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Kai', description: 'A traveller.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Short.', personality: 'Calm.', voice: 'Low.' } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

/** One User Message and its reply, all from the fake gateway. */
async function playReply(request: APIRequestContext, storyId: number, chatId: number) {
    await script(request, 'turn', [{ text: '@Mira: It comes back at midnight.', model: 'glm-5.3' }]);
    await script(request, 'judge', [STAYS]);
    await script(request, 'memory_extraction', [NO_OPS]);
    expect((await request.post(`/api/stories/${storyId}/chats/${chatId}/messages`, { data: { text: 'I wait.' } })).ok()).toBe(true);
    await expect
        .poll(async () => {
            const last = (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).messages.at(-1);
            return `${last.judge?.status}/${last.memory?.status}`;
        })
        .toBe('done/done');
}

const flag = (page: Page, name: string) => page.evaluate((key) => window.localStorage.getItem(key), name);

async function openChat(page: Page, storyId: number, chatId: number) {
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
}

test('opens by itself on a Chat with no User Message: four steps, then never again', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await openChat(page, storyId, chatId);
        await expect(page.locator('[data-hint="first-chat"]')).toHaveText(
            'Write what you do or say as Kai, then Send. Or tap Continue to let the story go on. Send, Continue, Suggest and Write for me use a little text credit.',
        );

        const steps: Array<{ title: string; rows: string[]; tags: string[] }> = [
            { title: 'Write and send', rows: ['Send', 'Continue', 'Stop'], tags: ['Uses credit', 'Uses credit', 'Free'] },
            { title: 'Help with your message', rows: ['Suggest', 'Write for me', 'Saved'], tags: ['Uses credit', 'Uses credit', 'Free'] },
            { title: 'Make it yours', rows: ['Action', 'Cue', 'Roll', 'Face', 'Dictate'], tags: ['Free', 'Uses credit'] },
            { title: 'Around the story', rows: ['Novel', 'Speak next', 'Menu'], tags: ['Free', 'Free'] },
        ];
        for (const [index, step] of steps.entries()) {
            const tour = page.getByRole('dialog', { name: step.title });
            await expect(tour.getByRole('heading', { name: step.title })).toBeVisible();
            await expect(tour.getByRole('status')).toContainText(`${index + 1} of 4`);
            for (const row of step.rows) await expect(tour.locator('li').filter({ hasText: row }).first()).toBeVisible();
            for (const tag of step.tags) await expect(tour.getByText(tag, { exact: true }).first()).toBeVisible();
            const last = index === steps.length - 1;
            await expect(tour.getByRole('button', { name: 'Skip', exact: true })).toHaveCount(last ? 0 : 1);
            if (index === 2) {
                await expect(tour).toContainText('Paid from the picture and voice credit.');
                // Roll and Face call no AI: Free, like Action and Cue.
                for (const free of ['Action', 'Cue', 'Roll', 'Face']) await expect(tour.locator('li').filter({ hasText: free }).first()).toContainText('Free');
            }
            expect(await flag(page, 'storytell.chatTourSeen')).toBeNull();
            await tour.getByRole('button', { name: last ? 'Got it' : 'Next', exact: true }).tap();
        }
        await expect(page.locator('[data-chat-tour]')).toHaveCount(0);
        expect(await flag(page, 'storytell.chatTourSeen')).toBe('1');

        await page.reload();
        await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
        await expect(page.locator('[data-chat-tour]')).toHaveCount(0);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('Skip and Escape both mark it seen, and the Chat menu row shows it again', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await openChat(page, storyId, chatId);
        await page.getByRole('dialog', { name: 'Write and send' }).getByRole('button', { name: 'Skip', exact: true }).tap();
        await expect(page.locator('[data-chat-tour]')).toHaveCount(0);
        expect(await flag(page, 'storytell.chatTourSeen')).toBe('1');

        await page.getByRole('button', { name: 'Chat menu' }).tap();
        await page.getByRole('dialog', { name: 'Chat menu' }).getByRole('button', { name: /^Show the Chat tour/ }).tap();
        await expect(page.getByRole('dialog', { name: 'Write and send' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-chat-tour]')).toHaveCount(0);
        expect(await flag(page, 'storytell.chatTourSeen')).toBe('1');
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('never opens by itself on a Chat that already has a User Message, and the first-Chat hint is gone', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await playReply(request, storyId, chatId);
        await openChat(page, storyId, chatId);
        await expect(page.getByText('It comes back at midnight.')).toBeVisible();
        await expect(page.locator('[data-chat-tour]')).toHaveCount(0);
        await expect(page.locator('[data-hint="first-chat"]')).toHaveCount(0);
        expect(await flag(page, 'storytell.chatTourSeen')).toBeNull();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('Novel keeps its word in both states, and the first use shows a hint until Got it', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await page.addInitScript(() => window.localStorage.setItem('storytell.chatTourSeen', '1'));
        await openChat(page, storyId, chatId);
        const off = page.getByRole('button', { name: 'Novel, visual novel view', exact: true });
        await expect(off).toHaveText('Novel');
        await expect(off).toHaveAttribute('title', 'Visual novel view: one part of the story at a time. Free.');
        await expect(off).toHaveAttribute('aria-pressed', 'false');

        await off.tap();
        const on = page.getByRole('button', { name: 'Novel, back to the full Chat', exact: true });
        await expect(on).toHaveText('Novel');
        await expect(on).toHaveAttribute('title', 'Back to the full Chat');
        await expect(on).toHaveAttribute('aria-pressed', 'true');

        const hint = page.locator('[data-band="novel-hint"]');
        await expect(hint).toContainText('Visual novel view: one part of the story at a time');
        expect(await flag(page, 'storytell.novelHintSeen')).toBeNull();
        await hint.getByRole('button', { name: 'Got it, hide this hint' }).tap();
        await expect(hint).toHaveCount(0);
        expect(await flag(page, 'storytell.novelHintSeen')).toBe('1');
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
