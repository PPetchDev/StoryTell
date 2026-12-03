import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

// Bring a line back (.scratch/bring-a-line-back/spec.md), on the user's 360px phone: a Message's
// line is quoted into the Cue sheet, and from there it is an ordinary Cue for the next reply.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}';
const NO_OPS = '{"operations":[]}';

interface Played {
    storyId: number;
    chatId: number;
}

async function createChat(request: APIRequestContext): Promise<Played> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse', setting: 'A lighthouse on a storm-cut island.', opening: OPENING } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

async function scriptTurn(request: APIRequestContext, text: string): Promise<void> {
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: [{ text, model: 'glm-5.3' }] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [NO_CHANGE] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
}

/** The Cue each turn request carried, in order; null for none. */
function watchCues(page: Page): Array<string | null> {
    const sent: Array<string | null> = [];
    page.on('request', (request) => {
        if (request.method() === 'GET' || !/\/(messages|continue|retry|regenerate)$/.test(new URL(request.url()).pathname)) return;
        const body = request.postData();
        sent.push(body ? ((JSON.parse(body).cue as string | undefined) ?? null) : null);
    });
    return sent;
}

/** Taps Bring back in a group of actions, through its ⋯ overflow when it didn't fit. */
async function tapBringBack(group: Locator): Promise<void> {
    const action = group.getByRole('button', { name: 'Bring back' });
    if (!(await action.isVisible())) await group.getByRole('button', { name: 'More actions' }).tap();
    await action.tap();
}

const chooser = (page: Page) => page.getByRole('dialog', { name: 'Bring back a line' });
const cueSheet = (page: Page) => page.getByRole('dialog', { name: 'Cue the Narrator' });
const cueBox = (page: Page) => cueSheet(page).getByRole('textbox', { name: 'Cue' });
const cueLine = (page: Page) => page.getByRole('form', { name: 'Composer' }).getByRole('group', { name: 'Cue for the next reply' });

test('a speech line picked from a reply is quoted with its speaker in the Cue sheet, rides on the next Send, and is gone after it', async ({ page, request }) => {
    const played = await createChat(request);
    const cues = watchCues(page);
    try {
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        const opening = page.getByRole('article', { name: 'Opening' });
        // On a 360px row Bring back sits behind ⋯ with Bookmark and Branch.
        const actions = opening.getByRole('group', { name: 'Message actions' });
        await actions.getByRole('button', { name: 'More actions' }).tap();
        const more = actions.getByRole('group', { name: 'More actions' });
        await expect(more.getByRole('button', { name: 'Bring back' })).toBeVisible();
        await more.getByRole('button', { name: 'Bring back' }).tap();

        // Each line is a button reading its line, a speech line with its speaker first.
        const lines = chooser(page).getByRole('button', { name: /hour ago|Boots off/ });
        await expect(lines).toHaveText(['The lamp went out an hour ago.', 'Mira: Boots off, keeper.']);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
        await chooser(page).getByRole('button', { name: 'Mira: Boots off, keeper.' }).tap();

        await expect(chooser(page)).toHaveCount(0);
        await expect(cueBox(page)).toHaveValue('Bring back this moment: Mira: "Boots off, keeper."');
        await cueSheet(page).getByRole('button', { name: 'Use for the next reply' }).tap();
        await expect(cueLine(page)).toContainText('Bring back this moment: Mira: "Boots off, keeper."');

        await scriptTurn(request, '@Mira: You kept them on.');
        const composer = page.getByRole('form', { name: 'Composer' });
        await composer.getByRole('textbox', { name: 'Write as Ash' }).fill('I take my boots off.');
        await composer.getByRole('button', { name: 'Send' }).tap();
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('You kept them on.');
        expect(cues).toEqual(['Bring back this moment: Mira: "Boots off, keeper."']);
        await expect(cueLine(page)).toHaveCount(0);
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('a one-line Message skips the chooser and keeps the Cue already set; Escape in the chooser changes nothing', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await scriptTurn(request, '@Mira: Under the stairs.');
        expect((await request.post(`/api/stories/${played.storyId}/chats/${played.chatId}/messages`, { data: { text: 'I look for the matches.' } })).ok()).toBe(true);
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');

        // A Cue set already.
        const composer = page.getByRole('form', { name: 'Composer' });
        await composer.getByRole('button', { name: 'Cue the Narrator' }).tap();
        await cueBox(page).fill('Keep it quiet.');
        await cueSheet(page).getByRole('button', { name: 'Use for the next reply' }).tap();
        await expect(cueLine(page)).toContainText('Keep it quiet.');

        // Opened by mistake: Escape leaves the Cue as it was.
        const opening = page.getByRole('article', { name: 'Opening' });
        await opening.tap();
        await tapBringBack(opening.getByRole('group', { name: 'Message tools' }));
        await expect(chooser(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(chooser(page)).toHaveCount(0);
        await expect(cueSheet(page)).toHaveCount(0);
        await expect(cueLine(page)).toContainText('Keep it quiet.');

        // The user's own one-line Message goes straight to the Cue sheet, after the Cue already set.
        const said = page.getByRole('article', { name: 'Ash said' }).last();
        await said.tap();
        await tapBringBack(said.getByRole('group', { name: 'Message tools' }));
        await expect(chooser(page)).toHaveCount(0);
        await expect(cueBox(page)).toHaveValue('Keep it quiet. Bring back this moment: "I look for the matches."');
        // Cancel drops the quote, and focus goes back to the Message.
        await cueSheet(page).getByRole('button', { name: 'Cancel' }).tap();
        await expect(cueLine(page)).toContainText('Keep it quiet.');
        await expect(cueLine(page)).not.toContainText('matches');
        await expect(said).toBeFocused();
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('a long line is cut at a word with "…" so the Cue fits 300 characters; a Cue with no room left stays as it was', async ({ page, request }) => {
    const played = await createChat(request);
    const longLine = Array.from({ length: 40 }, (_, i) => `word${i}`).join(' ') + ' the end of a very long line.';
    try {
        await scriptTurn(request, `She turns from the window.\n\n@Mira: ${longLine}`);
        expect((await request.post(`/api/stories/${played.storyId}/chats/${played.chatId}/continue`, { data: {} })).ok()).toBe(true);
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        const reply = page.getByRole('article', { name: 'AI reply' }).last();
        await expect(reply).toContainText('the end of a very long line.');

        await tapBringBack(reply.getByRole('group', { name: 'Message actions' }));
        await chooser(page).getByRole('button', { name: /^Mira: word0/ }).tap();
        const value = await cueBox(page).inputValue();
        expect(value.length).toBeLessThanOrEqual(300);
        expect(value).toMatch(/^Bring back this moment: Mira: "word0 word1 .*word\d+…"$/);
        await cueSheet(page).getByRole('button', { name: 'Cancel' }).tap();

        // A Cue that leaves no room: the sheet opens with it unchanged, and says so.
        const full = 'x'.repeat(270);
        const composer = page.getByRole('form', { name: 'Composer' });
        await composer.getByRole('button', { name: 'Cue the Narrator' }).tap();
        await cueBox(page).fill(full);
        await cueSheet(page).getByRole('button', { name: 'Use for the next reply' }).tap();
        await tapBringBack(reply.getByRole('group', { name: 'Message actions' }));
        await chooser(page).getByRole('button', { name: 'She turns from the window.' }).tap();
        await expect(cueBox(page)).toHaveValue(full);
        await expect(cueSheet(page)).toContainText('The Cue is full');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});

test('lines are quoted as shown, after Replace rules; a User Message has a line per paragraph; Close backs out', async ({ page, request }) => {
    const played = await createChat(request);
    try {
        await request.post(`/api/stories/${played.storyId}/replace-rules`, { data: { find: 'lamp', replace: 'lantern', ignoreCase: true } });
        await scriptTurn(request, '@Mira: Fine.');
        expect((await request.post(`/api/stories/${played.storyId}/chats/${played.chatId}/messages`, { data: { text: 'I wait.\n\nThen I knock twice.' } })).ok()).toBe(true);
        await page.goto(`/stories/${played.storyId}/chats/${played.chatId}`);
        await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Fine.');

        const opening = page.getByRole('article', { name: 'Opening' });
        await opening.tap();
        await tapBringBack(opening.getByRole('group', { name: 'Message tools' }));
        await expect(chooser(page).getByRole('button', { name: /hour ago/ })).toHaveText('The lantern went out an hour ago.');
        await chooser(page).getByRole('button', { name: 'Close' }).first().tap();
        await expect(chooser(page)).toHaveCount(0);
        await expect(cueSheet(page)).toHaveCount(0);

        const said = page.getByRole('article', { name: 'Ash said' }).last();
        await said.tap();
        await tapBringBack(said.getByRole('group', { name: 'Message tools' }));
        await expect(chooser(page).getByRole('button', { name: /wait|knock/ })).toHaveText(['I wait.', 'Then I knock twice.']);
        await chooser(page).getByRole('button', { name: 'Then I knock twice.' }).tap();
        await expect(cueBox(page)).toHaveValue('Bring back this moment: "Then I knock twice."');
    } finally {
        await request.delete('/api/testing/fake-gateway');
        await request.delete(`/api/stories/${played.storyId}`);
    }
});
