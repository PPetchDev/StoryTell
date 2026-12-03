import { APIRequestContext, expect, Page, test } from '@playwright/test';

// Unsent text (.scratch/keep-a-half-written-message/spec.md) is kept on a phone: 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}';
const NO_OPS = '{"operations":[]}';

interface Story {
    storyId: number;
    chatIds: number[];
}

/** A playable Story with two fresh Chats, all through the API. */
async function createStory(request: APIRequestContext): Promise<Story> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper, arrived this morning.' } });
    await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    const chatIds: number[] = [];
    for (let i = 0; i < 2; i++) {
        const chat = await request.post(`/api/stories/${storyId}/chats`);
        expect(chat.ok()).toBe(true);
        chatIds.push((await chat.json()).id as number);
    }
    return { storyId, chatIds };
}

const boxOf = (page: Page) => page.getByRole('form', { name: 'Composer' }).getByRole('textbox', { name: 'Write as Ash' });

async function open(page: Page, story: Story, index: number): Promise<void> {
    await page.goto(`/stories/${story.storyId}/chats/${story.chatIds[index]}`);
    await expect(boxOf(page)).toBeVisible();
}

test('Unsent text comes back after a reload, with no notice, and stays with its own Chat', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await open(page, story, 0);
        await boxOf(page).fill('I look for the matches');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('I look for the matches');
        await expect(page.getByText(/restored/i)).toHaveCount(0);

        // The other Chat has its own, empty; the first still has its words on return.
        await open(page, story, 1);
        await expect(boxOf(page)).toHaveValue('');
        await boxOf(page).fill('Another night');
        await open(page, story, 0);
        await expect(boxOf(page)).toHaveValue('I look for the matches');
        await open(page, story, 1);
        await expect(boxOf(page)).toHaveValue('Another night');

        // Erased by hand, it stays erased.
        await boxOf(page).fill('');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('');
    } finally {
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a sent Message leaves no Unsent text, and a send that never reached the API keeps it', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await open(page, story, 0);

        // The API refuses the send: the words go back in the box and survive a reload.
        await page.route('**/api/stories/*/chats/*/messages', (route) =>
            route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable', message: 'Try again soon.' } }) }),
        );
        await boxOf(page).fill('Is the oil gone?');
        await page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' }).click();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');
        await page.unroute('**/api/stories/*/chats/*/messages');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');

        // The send fails on the way: the same.
        await page.route('**/api/stories/*/chats/*/messages', (route) => route.abort('connectionrefused'));
        await boxOf(page).fill('Where is the oil?');
        await page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' }).click();
        await expect(boxOf(page)).toHaveValue('Where is the oil?');
        await page.unroute('**/api/stories/*/chats/*/messages');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Where is the oil?');

        await request.delete('/api/testing/fake-gateway');
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: [{ text: '@Mira: Under the stairs.', model: 'glm-5.3' }] } });
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [NO_CHANGE] } });
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
        await page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' }).click();
        await expect(page.getByRole('article', { name: 'Ash said' }).last()).toContainText('Where is the oil?');
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');
        await page.reload();
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');
        await expect(boxOf(page)).toHaveValue('');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});
