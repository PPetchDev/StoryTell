import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { showAs } from './harness/door';

// Pick up where you stopped reading (.scratch/pick-up-where-you-stopped/spec.md), on a phone: 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}';
const NO_OPS = '{"operations":[]}';
/** Long enough that a reply fills more than the thread, so where the thread opens shows. */
const long = (first: string) => [first, ...Array.from({ length: 14 }, (_, i) => `The wind keeps at the shutters, line ${i + 1} of a long night.`)].join('\n\n');
const OPENING = long('The lamp went out an hour ago.');
const FIRST_NEW = long('Mira climbs to the lamp room first.');
const SECOND_NEW = long('Morning comes grey over the rocks.');

interface Played {
    storyId: number;
    chatId: number;
}

async function createChat(request: APIRequestContext): Promise<Played> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper, arrived this morning.' } });
    await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

/** Replies written while the user is away: Continues through the API, as Watch would. */
async function writeWhileAway(request: APIRequestContext, played: Played, replies: string[]): Promise<void> {
    await request.delete('/api/testing/fake-gateway');
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: replies.map((text) => ({ text, model: 'glm-5.3' })) } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: replies.map(() => NO_CHANGE) } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: replies.map(() => NO_OPS) } });
    for (let i = 0; i < replies.length; i++) {
        const continued = await request.post(`/api/stories/${played.storyId}/chats/${played.chatId}/continue`, { data: {} });
        expect(continued.ok()).toBe(true);
    }
    await expect
        .poll(async () => (await (await request.get(`/api/stories/${played.storyId}/chats/${played.chatId}`)).json()).messages.at(-1).judge.status)
        .toBe('done');
}

const separator = (page: Page) => page.getByRole('separator', { name: /new repl/ });
const replies = (page: Page) => page.getByRole('region', { name: 'Messages' }).getByRole('article', { name: /^(Opening|AI reply)$/ });

/** Opens the Chat in the thread and reads it to its end. */
async function readToEnd(page: Page, played: Played): Promise<void> {
    await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
    await expect(replies(page).last()).toBeVisible();
    await page.getByRole('region', { name: 'Messages' }).evaluate((thread) => thread.scrollTo(0, thread.scrollHeight));
    await page.waitForTimeout(600);
    await page.goto('/');
}

test('a Chat opens at the first reply written while away, under "N new replies", and keeps a half-read reply new', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await readToEnd(page, played);
        await writeWhileAway(request, played, [FIRST_NEW, SECOND_NEW]);

        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(separator(page)).toHaveAccessibleName('2 new replies');
        await expect(separator(page)).toBeInViewport();
        await expect(page.getByText('Mira climbs to the lamp room first.')).toBeInViewport();
        await expect(page.getByText('Morning comes grey over the rocks.')).not.toBeInViewport();

        // Only the top of the first new reply was shown: it is still new next time.
        await page.waitForTimeout(600);
        await page.reload();
        await expect(separator(page)).toHaveAccessibleName('2 new replies');
        await expect(page.getByText('Mira climbs to the lamp room first.')).toBeInViewport();

        // The line fits a narrow phone.
        for (const width of [360, 320]) {
            await page.setViewportSize({ width, height: 780 });
            const box = (await separator(page).boundingBox())!;
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        }
        await page.setViewportSize({ width: 390, height: 844 });

        // Read to the end, and nothing is new: the Chat opens at its end with no line.
        await readToEnd(page, played);
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(page.getByText('Morning comes grey over the rocks.')).toBeVisible();
        await expect(separator(page)).toHaveCount(0);
        await expect(page.getByText('line 14 of a long night.').last()).toBeInViewport();
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('one new reply reads "1 new reply"; a Bookmark\'s hash wins; a Send ends the line', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await readToEnd(page, played);
        await writeWhileAway(request, played, [FIRST_NEW]);
        const openingId = (await (await request.get(`/api/stories/${played.storyId}/chats/${played.chatId}`)).json()).messages[0].id as number;

        // A hash (a Bookmark, a search result) is where the user asked to land.
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}#message-${openingId}`);
        await expect(page.locator(`#message-${openingId}`)).toBeInViewport();
        await expect(page.locator(`#message-${openingId}`)).toHaveClass(/message-target/);
        await expect(page.getByText('Mira climbs to the lamp room first.')).not.toBeInViewport();

        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(separator(page)).toHaveAccessibleName('1 new reply');

        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: [{ text: '@Mira: Bed.', model: 'glm-5.3' }] } });
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [NO_CHANGE] } });
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
        await page.getByRole('form', { name: 'Composer' }).getByRole('textbox').fill('What now?');
        await page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' }).click();
        await expect(separator(page)).toHaveCount(0);
        // The reply came in while the thread followed it at the end.
        await expect(replies(page).last()).toContainText('Bed.');
        await expect(replies(page).last()).toBeInViewport();
        await page.waitForTimeout(600);
        await page.reload();
        await expect(replies(page).last()).toContainText('Bed.');
        await expect(separator(page)).toHaveCount(0);
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('the Visual novel view opens at the first step of the first new reply, and a reply stepped to its end is read in the thread too', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await readToEnd(page, played);
        await writeWhileAway(request, played, ['Mira climbs to the lamp room first.\n\nShe lights it.', 'Morning comes grey over the rocks.']);

        await page.addInitScript(() => localStorage.setItem('storytell.chatView', 'novel'));
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        const view = page.getByRole('region', { name: 'Visual novel view' });
        const box = view.getByRole('region', { name: 'Shown line' });
        await expect(box).toContainText('Mira climbs to the lamp room first.');

        // Stepped to the first new reply's last step: it is read, so the thread shows one new reply.
        await view.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(box).toContainText('She lights it.');
        await page.waitForTimeout(300);
        await page.goto('/');
        await page.evaluate(() => localStorage.setItem('storytell.chatView', 'thread'));
        await page.addInitScript(() => localStorage.setItem('storytell.chatView', 'thread'));
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(separator(page)).toHaveAccessibleName('1 new reply');
        await expect(page.getByText('Morning comes grey over the rocks.')).toBeInViewport();
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('a remembered Message taken back opens the Chat at its end, with no line', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await writeWhileAway(request, played, [FIRST_NEW]);
        await readToEnd(page, played);
        // Reset takes every reply back, the remembered one too; a new one follows.
        expect((await request.post(`/api/stories/${played.storyId}/chats/${played.chatId}/reset`, { data: {} })).ok()).toBe(true);
        await writeWhileAway(request, played, [SECOND_NEW]);

        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(page.getByText('Morning comes grey over the rocks.')).toBeVisible();
        await expect(separator(page)).toHaveCount(0);
        await expect(page.getByText('line 14 of a long night.').last()).toBeInViewport();
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('read to the end in the thread, then switched to the Visual novel view, opens at the newest reply, not the new ones already read', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await readToEnd(page, played);
        await writeWhileAway(request, played, ['Mira climbs to the lamp room first.', 'Morning comes grey over the rocks.']);

        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(separator(page)).toHaveAccessibleName('2 new replies');
        await page.getByRole('region', { name: 'Messages' }).evaluate((thread) => thread.scrollTo(0, thread.scrollHeight));
        await page.waitForTimeout(600);
        await showAs(page, 'Visual novel');
        const box = page.getByRole('region', { name: 'Visual novel view' }).getByRole('region', { name: 'Shown line' });
        await expect(box).toContainText('Morning comes grey over the rocks.');
    } finally {
        await page.evaluate(() => localStorage.removeItem('storytell.chatView')).catch(() => {});
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});
