import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { startApi, stopApi } from './harness/api-server';
import { doorItem } from './harness/door';
import { openCard } from './harness/editor';

// A lost request never takes the page away (.scratch/connection/issues/01-a-lost-request.md), on a phone.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const LINES = Array.from({ length: 40 }, (_, line) => `The lamp turns for the ${line + 1}th time, and the rain keeps on.`).join('\n\n');
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}';
const NO_OPS = '{"operations":[]}';

interface Made {
    storyId: number;
    chatId: number;
    /** The API's path of the Chat. */
    api: string;
}

/** The test's own Story, taken away after it: other files count what Home lists. */
let madeStory: number | null = null;

async function makeChat(request: APIRequestContext): Promise<Made> {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Lighthouse' } })).json()).id as number;
    madeStory = storyId;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse, 1890s.', opening: `${LINES}\n\n@Mira: Boots off, keeper.` } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    return { storyId, chatId, api: `/api/stories/${storyId}/chats/${chatId}` };
}

/** One answered turn, whose Judge takes `judgeMs`: until then the page reads the Chat again and again. */
async function scriptTurn(request: APIRequestContext, judgeMs: number): Promise<void> {
    await request.delete('/api/testing/fake-gateway');
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: [{ text: '@Mira: Under the stairs.', model: 'glm-5.3' }] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: [{ text: NO_CHANGE, model: 'glm-5.3', delayMs: judgeMs }] } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
}

const boxOf = (page: Page) => page.getByRole('form', { name: 'Composer' }).getByRole('textbox', { name: 'Write as Ash' });
const sendOf = (page: Page) => page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' });
const mineIn = (page: Page) => page.getByRole('article', { name: 'Ash said' });
const replyIn = (page: Page) => page.getByRole('article', { name: 'AI reply' }).last();
const fullScreen = (page: Page) => page.getByRole('heading', { name: "Storytell can't be reached right now." });
const notice = (page: Page) => page.getByText('No connection. Trying again…');

/** Marks the page and remembers where the thread stands, so a reload or a jump shows. */
async function mark(page: Page): Promise<() => Promise<void>> {
    await page.locator('[data-thread]').evaluate((thread) => {
        thread.scrollTop = Math.round(thread.scrollHeight / 3);
        (window as unknown as { mark: Element }).mark = thread;
    });
    await page.waitForTimeout(400);
    const at = await page.locator('[data-thread]').evaluate((thread) => thread.scrollTop);
    return async () => {
        expect(await page.locator('[data-thread]').evaluate((thread) => (window as unknown as { mark: Element }).mark === thread)).toBe(true);
        expect(await page.locator('[data-thread]').evaluate((thread) => thread.scrollTop)).toBe(at);
    };
}

async function openChat(page: Page, { storyId, chatId }: Made): Promise<void> {
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(boxOf(page)).toBeVisible();
    await page.waitForLoadState('networkidle');
}

/** Watches from now on for the full screen or the notice, however short. */
async function watchFor(page: Page): Promise<() => Promise<string[]>> {
    await page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { seen: string[] }).seen = seen;
        new MutationObserver(() => {
            for (const text of ["Storytell can't be reached right now.", 'No connection.']) {
                if (document.body.innerText.includes(text) && !seen.includes(text)) seen.push(text);
            }
        }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    return () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
}

test.afterEach(async ({ context, request }) => {
    await context.setOffline(false);
    await startApi();
    await request.delete('/api/testing/fake-gateway');
    if (madeStory !== null) await request.delete(`/api/stories/${madeStory}`);
    madeStory = null;
});

test('one lost GET while the Chat is open shows nothing and is asked for again', async ({ page, request }) => {
    const made = await makeChat(request);
    await scriptTurn(request, 6_000);
    await openChat(page, made);
    await boxOf(page).fill('Is the oil gone?');
    await sendOf(page).tap();
    await expect(replyIn(page)).toContainText('Under the stairs.');
    await boxOf(page).fill('And the matches?');
    const same = await mark(page);
    const seen = await watchFor(page);
    let lost = 0;
    let after = 0;
    await page.route(
        (url) => url.pathname === made.api,
        (route) => (lost++ === 0 ? route.abort('internetdisconnected') : (after++, route.fallback())),
    );
    await expect.poll(() => lost, { timeout: 10_000 }).toBeGreaterThan(0);
    await expect.poll(() => after, { timeout: 10_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(1_000);
    expect(await seen()).toEqual([]);
    await expect(boxOf(page)).toHaveValue('And the matches?');
    await same();
});

for (const seconds of [5, 60]) {
    test(`offline for ${seconds} s: the Chat stays, says so, and works again by itself`, async ({ page, context, request }) => {
        test.setTimeout(seconds * 1_000 + 60_000);
        const made = await makeChat(request);
        await openChat(page, made);
        await boxOf(page).fill('Is the oil gone?');
        const same = await mark(page);
        await context.setOffline(true);
        await expect(notice(page)).toBeVisible();
        await expect(fullScreen(page)).toHaveCount(0);
        await same();
        await page.waitForTimeout((seconds - 3) * 1_000);
        await expect(notice(page)).toBeVisible();
        await same();
        await context.setOffline(false);
        await expect(notice(page)).toHaveCount(0);
        await same();
        await expect(boxOf(page)).toHaveValue('Is the oil gone?');

        await scriptTurn(request, 0);
        await sendOf(page).tap();
        await expect(replyIn(page)).toContainText('Under the stairs.');
        await expect(mineIn(page)).toHaveCount(1);
    });
}

test('waking from sleep on a network that takes a moment shows nothing, and a read left hanging is asked again', async ({ page, request }) => {
    const made = await makeChat(request);
    await openChat(page, made);
    const same = await mark(page);
    const seen = await watchFor(page);
    // What was asked before the phone slept never answers.
    let asked = 0;
    let slept = false;
    await page.route('**/memories', async (route) => {
        asked += 1;
        if (slept) await route.fallback();
    });
    const sleep = (hidden: boolean) =>
        page.evaluate((value) => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
            document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);
    await (await doorItem(page, 'Memory')).tap();
    await expect.poll(() => asked).toBeGreaterThan(0);
    await sleep(true);
    slept = true;
    const before = asked;
    await page.waitForTimeout(6_000);
    // The network comes back 1.5 s after the screen.
    let up = false;
    setTimeout(() => (up = true), 1_500);
    await page.route('**/api/**', (route) => (up ? route.fallback() : route.abort('internetdisconnected')));
    await sleep(false);
    await expect(page.getByText('Loading the Memory…')).toHaveCount(0, { timeout: 10_000 });
    expect(asked).toBeGreaterThan(before);
    await page.waitForTimeout(1_500);
    expect(await seen()).toEqual([]);
    await same();
});

test('the API down for 10 s, as in a deploy: a Send in the middle is not sent twice, and its words are not lost', async ({ page, request }) => {
    test.setTimeout(120_000);
    const made = await makeChat(request);
    await openChat(page, made);
    const posts: string[] = [];
    page.on('request', (sent) => sent.method() === 'POST' && sent.url().endsWith('/messages') && posts.push(sent.url()));
    await boxOf(page).fill('Is the oil gone?');
    await page.locator('[data-thread]').evaluate((thread) => ((window as unknown as { mark: Element }).mark = thread));
    await stopApi();
    await sendOf(page).tap();
    await expect(notice(page)).toBeVisible();
    await expect(fullScreen(page)).toHaveCount(0);
    await boxOf(page).fill('And the matches?');
    await page.waitForTimeout(8_000);
    await startApi();
    await expect(notice(page)).toHaveCount(0);
    await expect(boxOf(page)).toHaveValue('Is the oil gone?\n\nAnd the matches?', { timeout: 20_000 });
    await expect(page.getByText('The connection dropped before this was sent.')).toBeVisible();
    await expect(mineIn(page)).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(await page.locator('[data-thread]').evaluate((thread) => (window as unknown as { mark: Element }).mark === thread)).toBe(true);

    await scriptTurn(request, 0);
    await sendOf(page).tap();
    await expect(replyIn(page)).toContainText('Under the stairs.');
    await expect(mineIn(page)).toHaveCount(1);
});

test('a Send whose answer was lost with the API: the Message is there once, and is not in the box', async ({ page, request }) => {
    test.setTimeout(90_000);
    const made = await makeChat(request);
    await scriptTurn(request, 0);
    await openChat(page, made);
    let posts = 0;
    await page.route('**/messages', async (route) => {
        posts += 1;
        await route.fetch();
        await route.abort('connectionreset');
    });
    await page.route('**/turns/**', (route) => route.abort('connectionrefused'));
    await boxOf(page).fill('Is the oil gone?');
    await sendOf(page).tap();
    await expect(replyIn(page)).toContainText('Under the stairs.', { timeout: 40_000 });
    await expect(mineIn(page)).toHaveCount(1);
    await expect(boxOf(page)).toHaveValue('');
    expect(posts).toBe(1);
});

test('an edited Message that never got there opens again with its words', async ({ page, request }) => {
    test.setTimeout(90_000);
    const made = await makeChat(request);
    await scriptTurn(request, 0);
    await openChat(page, made);
    await boxOf(page).fill('Is the oil gone?');
    await sendOf(page).tap();
    await expect(replyIn(page)).toContainText('Under the stairs.');
    await mineIn(page).tap();
    await mineIn(page).getByRole('button', { name: 'Edit' }).tap();
    const text = page.getByRole('textbox', { name: 'Message text' });
    await text.fill('Where is the oil?');
    await page.route('**/messages/*', (route) => (route.request().method() === 'PATCH' ? route.abort('connectionrefused') : route.fallback()));
    await page.getByRole('button', { name: 'Save', exact: true }).tap();
    await page.getByRole('button', { name: 'Save and rewind' }).tap();
    await expect(page.getByText('The connection dropped before this was sent.')).toBeVisible({ timeout: 30_000 });
    await expect(text).toHaveValue('Where is the oil?');
});

test('edits made while the API is down are kept, the last of each field, and saved by themselves', async ({ page, request }) => {
    test.setTimeout(90_000);
    const persona = await (await request.post('/api/personas', { data: { name: 'Rin', description: 'A drifter.' } })).json();
    try {
        await page.goto('/personas');
        const item = page.getByRole('list', { name: 'Personas' }).getByRole('listitem', { name: 'Rin' });
        const description = item.getByLabel('Description');
        await expect(description).toHaveValue('A drifter.');
        await stopApi();
        await description.fill('A drifter who kept');
        await expect(notice(page)).toBeVisible();
        await expect(page.getByText('1 edit is kept here')).toBeVisible();
        await description.fill('A drifter who kept her words.');
        await page.waitForTimeout(1_500);
        await expect(page.getByText('1 edit is kept here')).toBeVisible();
        await startApi();
        await expect(notice(page)).toHaveCount(0);
        await expect(description).toHaveValue('A drifter who kept her words.');
        await expect.poll(async () => (await (await request.get(`/api/personas/${persona.id}`)).json()).description).toBe('A drifter who kept her words.');
    } finally {
        await startApi();
        await request.delete(`/api/personas/${persona.id}`);
    }
});

/** The answer of the first `method` request to `url` is lost; the API has done it. Answers how often it was asked. */
async function loseAnswer(page: Page, url: string, method: string) {
    const sent = { times: 0 };
    await page.route(url, async (route) => {
        if (route.request().method() !== method) return route.fallback();
        sent.times += 1;
        if (sent.times > 1) return route.fallback();
        await route.fetch();
        await route.abort('connectionreset');
    });
    return sent;
}
const cards = (page: Page) => page.getByRole('region', { name: /^Character \d+$/ });
const shownAsSaved = (page: Page) => page.getByText('The connection dropped. This page shows what is saved.');
const charactersOf = async (request: APIRequestContext, storyId: number) => (await (await request.get(`/api/stories/${storyId}`)).json()).characters as { id: number; name: string }[];

test('an add whose answer is lost shows on the page by itself, and is made once', async ({ page, request }) => {
    const { storyId } = await makeChat(request);
    await page.goto(`/stories/${storyId}?tab=characters`);
    await expect(cards(page)).toHaveCount(1);
    const sent = await loseAnswer(page, '**/characters', 'POST');
    await page.getByRole('button', { name: '+ Add Character' }).tap();
    await expect(shownAsSaved(page)).toBeVisible();
    await expect(page.getByText('Your last tap may not have gone through.')).toHaveCount(0);
    expect(sent.times).toBe(1);
    const stored = await charactersOf(request, storyId);
    expect(stored).toHaveLength(2);
    await expect(cards(page)).toHaveCount(2);
});

test('a removal whose answer is lost leaves the page as it is stored, with no error', async ({ page, request }) => {
    const { storyId } = await makeChat(request);
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Tomas', appearance: 'Short.', personality: 'Kind.', voice: 'Soft.' } });
    const { id } = (await charactersOf(request, storyId)).find((one) => one.name === 'Tomas')!;
    await page.goto(`/stories/${storyId}?tab=characters`);
    await expect(cards(page)).toHaveCount(2);
    const sent = await loseAnswer(page, `**/characters/${id}`, 'DELETE');
    await openCard(page, 'Character 2');
    await page.getByRole('button', { name: 'Remove Character 2' }).tap();
    await page.getByRole('button', { name: /^Remove/ }).last().tap();
    await expect(cards(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(page.getByText(/not found|Couldn't save/)).toHaveCount(0);
    expect(sent.times).toBe(2);
    expect(await charactersOf(request, storyId)).toHaveLength(1);
});

test('a Saved reply whose add lost its answer is not added again as it is typed on', async ({ page, request }) => {
    const { storyId } = await makeChat(request);
    await page.goto(`/stories/${storyId}?tab=style`);
    await loseAnswer(page, '**/saved-replies', 'POST');
    await openCard(page, 'Saved replies');
    await page.getByRole('button', { name: '+ Add saved reply' }).tap();
    const box = page.getByRole('textbox', { name: 'Saved reply 1' });
    await box.fill('I nod.');
    await expect(shownAsSaved(page)).toBeVisible();
    await box.fill('I nod, slowly.');
    const stored = async () => ((await (await request.get(`/api/stories/${storyId}`)).json()).savedReplies as { text: string }[]).map((one) => one.text);
    await expect.poll(stored).toEqual(['I nod, slowly.']);
});

/** Takes the network away from the pictures and from the look at the API, and gives it back. */
async function pictures(page: Page, dress: (story: Record<string, unknown>) => void, storyId: number) {
    const line = { gone: false, asked: [] as string[] };
    await page.route(`**/api/stories/${storyId}`, async (route) => {
        const answer = await route.fetch();
        const story = await answer.json();
        dress(story);
        await route.fulfill({ json: story });
    });
    await page.route('**/api/images/made/**', async (route) => {
        const name = route.request().url().split('/made/')[1];
        line.asked.push(name);
        if (line.gone) return route.abort('internetdisconnected');
        if (name.startsWith('missing')) return route.fulfill({ status: 404, body: '' });
        await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="100%" height="100%" fill="#7a6"/></svg>' });
    });
    await page.route('**/api/health', (route) => (line.gone ? route.abort('internetdisconnected') : route.fallback()));
    return line;
}

test('pictures asked for while the line is gone come by themselves once it is back: a Cover, a figure, a face', async ({ page, request }) => {
    const { storyId } = await makeChat(request);
    const line = await pictures(page, (story) => {
        story.cover = { source: 'upload', imagePath: 'made/cover.png', focus: null, snapshotId: null, characterId: null };
        story.characters = (story.characters as object[]).map((one) => ({ ...one, referenceImagePath: 'made/mira.png', referenceCutoutPath: 'made/mira-cut.png' }));
    }, storyId);
    line.gone = true;
    await page.goto(`/stories/${storyId}/about`);
    await expect(notice(page)).toBeVisible();
    await page.waitForTimeout(3_000);
    const cover = page.locator('[data-story-cover] img').first();
    const shown = () => cover.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0 && getComputedStyle(image).visibility === 'visible');
    expect(await shown()).toBe(false);
    line.gone = false;
    await expect(notice(page)).toHaveCount(0);
    await expect.poll(shown).toBe(true);
    await expect(page.locator('[data-line-up] [data-figure] img')).toHaveCount(1);

    // The editor: its round face, drawn from the whole picture.
    line.gone = true;
    await page.goto(`/stories/${storyId}?tab=characters`);
    await expect(notice(page)).toBeVisible();
    line.gone = false;
    await expect.poll(() => page.locator('img[src*="made/"]').evaluateAll((all) => {
        // One in a folded card is not asked for until it is seen.
        const seen = all.filter((image) => image.checkVisibility()) as HTMLImageElement[];
        return seen.length > 0 && seen.every((image) => image.naturalWidth > 0 && getComputedStyle(image).visibility === 'visible');
    })).toBe(true);
});

test('a picture the API does not have is asked for once, and what stands in for it shows', async ({ page, request }) => {
    const { storyId } = await makeChat(request);
    const line = await pictures(page, (story) => {
        story.cover = { source: 'upload', imagePath: 'made/missing.png', focus: null, snapshotId: null, characterId: null };
    }, storyId);
    await page.goto(`/stories/${storyId}/about`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('[data-story-cover] img')).toHaveCount(0);
    // And a plain one, which hears of it at once.
    const heard = await page.evaluate(
        () =>
            new Promise<number>((done) => {
                const image = document.createElement('img');
                const from = performance.now();
                image.onerror = () => done(performance.now() - from);
                image.src = '/api/images/made/missing-face.png';
                document.body.append(image);
            }),
    );
    expect(heard).toBeLessThan(3_000);
    await page.waitForTimeout(2_000);
    expect(line.asked.filter((name) => name === 'missing-face.png')).toHaveLength(1);
});

/** How much of the notice, in pixels, lies over anything that can be tapped. */
const over = (page: Page) =>
    page.evaluate(() => {
        const box = document.querySelector('[data-connection-notice] > div')!.getBoundingClientRect();
        return [...document.querySelectorAll('a[href], button, input, textarea, select, summary, label, [role="button"], [role="tab"]')].flatMap((one) => {
            const at = one.getBoundingClientRect();
            const across = Math.min(at.right, box.right) - Math.max(at.left, box.left);
            const down = Math.min(at.bottom, box.bottom) - Math.max(at.top, box.top);
            return across > 0 && down > 0 ? [`${one.textContent?.trim().slice(0, 30)} ${Math.round(across)}x${Math.round(down)}`] : [];
        });
    });

test('the notice hides no button, wherever the page stands, and nothing moves for it', async ({ page, request }) => {
    test.setTimeout(120_000);
    const { storyId, chatId } = await makeChat(request);
    await page.route('**/api/health', (route) => route.abort('internetdisconnected'));
    const chat = `/stories/${storyId}/chats/${chatId}`;
    for (const path of ['/settings', `/stories/${storyId}`, `/stories/${storyId}?tab=characters`, `${chat}/book`, '/personas', '/gallery', `${chat}/dashboard`, chat, '/', '/me', `/stories/${storyId}/about`]) {
        await page.goto(path);
        await expect(page.getByRole('main').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const tops = () => page.evaluate(() => [...document.querySelectorAll('main button, main a')].slice(0, 40).map((one) => Math.round(one.getBoundingClientRect().top)));
        const before = await tops();
        await page.evaluate(() => window.dispatchEvent(new Event('offline')));
        await expect(notice(page)).toBeVisible();
        expect(await over(page), path).toEqual([]);
        expect(await tops(), path).toEqual(before);
        await page.evaluate(() => {
            window.scrollBy(0, 230);
            document.querySelector('[data-thread]')?.scrollBy(0, -170);
        });
        await expect.poll(() => over(page), { message: `${path}, scrolled` }).toEqual([]);
    }
});

test('a page with nothing to show yet has the full screen, and comes back by itself', async ({ page, request }) => {
    test.setTimeout(90_000);
    const made = await makeChat(request);
    await stopApi();
    await page.goto(`/stories/${made.storyId}/chats/${made.chatId}`);
    await expect(fullScreen(page)).toBeVisible();
    await startApi();
    await expect(boxOf(page)).toBeVisible();
    await expect(fullScreen(page)).toHaveCount(0);
});
