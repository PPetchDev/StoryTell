import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { startApi, stopApi } from './harness/api-server';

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

// A Send the API never got (.scratch/backlog/issues/16-keep-the-text-of-a-lost-send.md).
const sendOf = (page: Page) => page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' });
const cantConnect = (page: Page) => page.getByRole('heading', { name: "Storytell can't be reached right now." });
const MESSAGES = '**/api/stories/*/chats/*/messages';
const TURNS = '**/api/stories/*/chats/*/turns/**';
/** A Send tries for about 15 seconds before it gives up. */
const GIVES_UP = { timeout: 40_000 };

test.afterEach(async () => {
    // Leave the API up for the next test even if this one failed midway.
    await startApi();
});

async function scriptReply(request: APIRequestContext, text: string): Promise<void> {
    await request.delete('/api/testing/fake-gateway');
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: [{ text, model: 'glm-5.3' }] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [NO_CHANGE] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
}

test('with the API down, the text of a Send is back after Try again and after a reload, and can be sent', async ({ page, request }) => {
    test.setTimeout(120_000);
    const story = await createStory(request);
    try {
        await open(page, story, 0);
        await boxOf(page).fill('Is the oil gone?');
        // The page's own reads are over, so it is the Send that finds the API gone.
        await page.waitForLoadState('networkidle');
        await stopApi();
        await sendOf(page).click();
        await expect(cantConnect(page)).toBeVisible(GIVES_UP);

        await startApi();
        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');

        // Sent at last, it leaves nothing behind.
        await scriptReply(request, '@Mira: Under the stairs.');
        await sendOf(page).click();
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');
        await expect(boxOf(page)).toHaveValue('');
        await page.reload();
        await expect(page.getByRole('article', { name: 'Ash said' })).toHaveCount(1);
        await expect(boxOf(page)).toHaveValue('');
    } finally {
        await startApi();
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a text typed while a lost Send was still trying is kept, under the lost one', async ({ page, request }) => {
    test.setTimeout(90_000);
    const story = await createStory(request);
    try {
        await open(page, story, 0);
        await page.route(MESSAGES, (route) => route.abort('connectionrefused'));
        await page.route(TURNS, (route) => route.abort('connectionrefused'));
        await boxOf(page).fill('Is the oil gone?');
        await sendOf(page).click();
        await expect(boxOf(page)).toHaveValue('');
        await boxOf(page).fill('And the matches?');
        await expect(cantConnect(page)).toBeVisible(GIVES_UP);

        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?\n\nAnd the matches?');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?\n\nAnd the matches?');
    } finally {
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a Send that reached the API, its answer lost, leaves no copy in the composer', async ({ page, request }) => {
    test.setTimeout(90_000);
    const story = await createStory(request);
    try {
        await scriptReply(request, '@Mira: Under the stairs.');
        await open(page, story, 0);
        await page.route(MESSAGES, async (route) => {
            await route.fetch();
            await route.abort('connectionreset');
        });
        await page.route(TURNS, (route) => route.abort('connectionrefused'));
        await boxOf(page).fill('Is the oil gone?');
        await sendOf(page).click();
        await expect(boxOf(page)).toHaveValue('');
        await boxOf(page).fill('And the matches?');
        await expect(cantConnect(page)).toBeVisible(GIVES_UP);

        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(page.getByRole('article', { name: 'Ash said' })).toHaveCount(1);
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');
        // Only what was typed after it.
        await expect(boxOf(page)).toHaveValue('And the matches?');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('And the matches?');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a reload while a Send is still trying keeps its text, and the copy goes if the Send arrived after all', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await scriptReply(request, '@Mira: Under the stairs.');
        await open(page, story, 0);
        await page.route(MESSAGES, (route) => route.abort('connectionrefused'));
        await page.route(TURNS, (route) => route.abort('connectionrefused'));
        await boxOf(page).fill('Is the oil gone?');
        await sendOf(page).click();
        await expect(boxOf(page)).toHaveValue('');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');

        // The API stores it only now, as a Send that waited its turn there does.
        const late = await request.post(`/api/stories/${story.storyId}/chats/${story.chatIds[0]}/messages`, { data: { text: 'Is the oil gone?' } });
        expect(late.ok()).toBe(true);
        await page.reload();
        await expect(page.getByRole('article', { name: 'Ash said' })).toHaveCount(1);
        await expect(boxOf(page)).toHaveValue('');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

// Two tabs on one Chat, and a Send the API refuses (Hana's review of the same ticket).
const mineIn = (page: Page) => page.getByRole('article', { name: 'Ash said' });
const refused = { status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unavailable', message: 'Try again soon.' } }) };

/** Two answered turns; the first one's Judge takes a while, so the Send after it waits its turn at the API. */
async function scriptSlowJudge(request: APIRequestContext): Promise<void> {
    await request.delete('/api/testing/fake-gateway');
    await request.post('/api/testing/fake-gateway/text', {
        data: { kind: 'turn', replies: [{ text: '@Mira: First answer.', model: 'glm-5.3' }, { text: '@Mira: Second answer.', model: 'glm-5.3' }] },
    });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [{ text: NO_CHANGE, model: 'glm-5.3', delayMs: 8_000 }, NO_CHANGE] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS, NO_OPS] } });
}

async function storedMine(request: APIRequestContext, story: Story): Promise<string[]> {
    const chat = (await (await request.get(`/api/stories/${story.storyId}/chats/${story.chatIds[0]}`)).json()) as { messages: { kind: string; text?: string }[] };
    return chat.messages.filter((message) => message.kind === 'user').map((message) => message.text ?? '');
}

/** Sends a first line, then "Sent from A" while the first reply's Judge still works. */
async function sendWhileJudging(page: Page): Promise<void> {
    await boxOf(page).fill('One?');
    await sendOf(page).click();
    await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('First answer.');
    await boxOf(page).fill('Sent from A');
    await sendOf(page).click();
    await expect(boxOf(page)).toHaveValue('');
}

test('a Send waiting its turn in one tab never shows as a copy in another', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await scriptSlowJudge(request);
        await open(page, story, 0);
        await sendWhileJudging(page);
        const other = await page.context().newPage();
        await open(other, story, 0);
        await other.waitForTimeout(1_500);
        expect(await storedMine(request, story)).toEqual(['One?']);
        await expect(boxOf(other)).toHaveValue('');

        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Second answer.');
        await other.waitForTimeout(1_500);
        await expect(boxOf(other)).toHaveValue('');
        await other.reload();
        await expect(mineIn(other)).toHaveCount(2);
        await expect(boxOf(other)).toHaveValue('');
        expect(await storedMine(request, story)).toEqual(['One?', 'Sent from A']);
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('the tab that sent is closed while its Send waits: the other tab gets no copy of what is stored', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await scriptSlowJudge(request);
        await open(page, story, 0);
        await sendWhileJudging(page);
        const other = await page.context().newPage();
        await open(other, story, 0);
        await page.close();
        await expect.poll(() => storedMine(request, story)).toEqual(['One?', 'Sent from A']);
        await other.waitForTimeout(3_000);
        await expect(boxOf(other)).toHaveValue('');
        await other.reload();
        await expect(mineIn(other)).toHaveCount(2);
        await expect(boxOf(other)).toHaveValue('');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a reload while a Send waits its turn: the copy goes by itself once the Message shows, what was typed under it stays', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await scriptSlowJudge(request);
        await open(page, story, 0);
        await sendWhileJudging(page);
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Sent from A');
        await boxOf(page).fill('Sent from A\n\nMore words');
        await expect(mineIn(page)).toHaveCount(2);
        await expect(boxOf(page)).toHaveValue('More words');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('More words');
        expect(await storedMine(request, story)).toEqual(['One?', 'Sent from A']);
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

/** A Send that never reaches the API, up to the can't-connect screen. */
async function loseSend(page: Page, text: string): Promise<void> {
    await page.route(MESSAGES, (route) => route.abort('connectionrefused'));
    await page.route(TURNS, (route) => route.abort('connectionrefused'));
    await boxOf(page).fill(text);
    await sendOf(page).click();
    await expect(boxOf(page)).toHaveValue('');
}

test('the API restarts while the Judge works: the text of a Send is back after Try again and after a reload', async ({ page, request }) => {
    test.setTimeout(90_000);
    const story = await createStory(request);
    try {
        await scriptSlowJudge(request);
        await open(page, story, 0);
        await boxOf(page).fill('One?');
        await sendOf(page).click();
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('First answer.');
        await loseSend(page, 'Is the oil gone?');
        await stopApi();
        await expect(cantConnect(page)).toBeVisible(GIVES_UP);
        await startApi();
        await page.unrouteAll();
        // The Judge went with the old API: its call stays pending until the next Send.
        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');
        expect(await storedMine(request, story)).toEqual(['One?']);
    } finally {
        await startApi();
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('the app closed at the can\'t-connect screen and opened again: the text of the Send is there', async ({ page, request }) => {
    test.setTimeout(90_000);
    const story = await createStory(request);
    try {
        await open(page, story, 0);
        await loseSend(page, 'Is the oil gone?');
        await boxOf(page).fill('And the matches?');
        await expect(cantConnect(page)).toBeVisible(GIVES_UP);
        const context = page.context();
        await page.close();
        const again = await context.newPage();
        await open(again, story, 0);
        await expect(boxOf(again)).toHaveValue('Is the oil gone?\n\nAnd the matches?');
    } finally {
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('words put back and changed in one tab are kept while another tab is open on them', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await open(page, story, 0);
        await loseSend(page, 'Is the oil gone?');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');
        const other = await page.context().newPage();
        await open(other, story, 0);
        await expect(boxOf(other)).toHaveValue('Is the oil gone?');

        await boxOf(page).fill('Where did the oil go?');
        // Time for the other tab to react, if it does.
        await other.waitForTimeout(1_000);
        await page.reload();
        await expect(boxOf(page)).toHaveValue('Where did the oil go?');
        await expect(boxOf(other)).toHaveValue('Is the oil gone?');
    } finally {
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a Send refused in a tab whose Chat is older gives its words back', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        const other = await page.context().newPage();
        await open(other, story, 0);
        await scriptReply(request, '@Mira: Under the stairs.');
        await open(page, story, 0);
        await boxOf(page).fill('Is the oil gone?');
        await sendOf(page).click();
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');

        await other.route(MESSAGES, (route) => route.fulfill(refused));
        await boxOf(other).fill('Words from B');
        await sendOf(other).click();
        await expect(other.getByRole('alert').filter({ hasText: 'Try again soon.' })).toBeVisible();
        await expect(mineIn(other)).toHaveCount(1);
        await expect(boxOf(other)).toHaveValue('Words from B');
        await other.reload();
        await expect(boxOf(other)).toHaveValue('Words from B');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a Send refused because another tab\'s reply is being written gives its words back', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        const other = await page.context().newPage();
        await open(other, story, 0);
        await request.delete('/api/testing/fake-gateway');
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: [{ text: '@Mira: Under the stairs.', model: 'glm-5.3', pieceSize: 2, pieceDelayMs: 500 }] } });
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [NO_CHANGE] } });
        await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
        await open(page, story, 0);
        await boxOf(page).fill('Is the oil gone?');
        await sendOf(page).click();
        await expect.poll(() => storedMine(request, story)).toEqual(['Is the oil gone?']);

        await boxOf(other).fill('Words from B');
        await sendOf(other).click();
        await expect(other.getByRole('alert').filter({ hasText: 'The AI is still writing this turn.' })).toBeVisible();
        await expect(boxOf(other)).toHaveValue('Words from B');
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');
        expect(await storedMine(request, story)).toEqual(['Is the oil gone?']);
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a Send refused while the player types on: its words go above the new ones', async ({ page, request }) => {
    const story = await createStory(request);
    try {
        await open(page, story, 0);
        let refuse = () => {};
        const typedOn = new Promise<void>((resolve) => (refuse = resolve));
        await page.route(MESSAGES, async (route) => {
            await typedOn;
            await route.fulfill(refused);
        });
        await boxOf(page).fill('First words');
        await sendOf(page).click();
        await expect(boxOf(page)).toHaveValue('');
        await boxOf(page).fill('second words');
        refuse();
        await expect(boxOf(page)).toHaveValue('First words\n\nsecond words');
        await page.reload();
        await expect(boxOf(page)).toHaveValue('First words\n\nsecond words');
    } finally {
        await request.delete(`/api/stories/${story.storyId}`);
    }
});
