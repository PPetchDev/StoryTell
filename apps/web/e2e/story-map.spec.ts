import { APIRequestContext, expect, Page, Route, test } from '@playwright/test';

// The Map, step 1 (brief 2026-12-10-story-map-step-1): a look at a Story's Places, on a phone at 360 and 320.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

interface Made {
    storyId: number;
    chatId: number | null;
    ids: Record<string, number>;
}

/** A playable Story with the named Places and Characters, and unless `chat: false` a Chat on its Opening. No pictures. */
async function makeStory(request: APIRequestContext, places: Array<[string, string]>, characters: string[], options: { chat?: boolean } = {}): Promise<Made> {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Keeper' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    const ids: Record<string, number> = {};
    for (const name of characters) {
        const added = await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
        ids[name] = (await added.json()).characters.find((one: { name: string }) => one.name === name).id;
    }
    for (const [name, looks] of places) await request.post(`/api/stories/${storyId}/places`, { data: { name, looks } });
    if (options.chat === false) return { storyId, chatId: null, ids };
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number, ids };
}

/** The real answer, read whole. When the page has moved on, the fetch or the read fails and nobody waits for the answer. */
async function readAnswer(route: Route) {
    try {
        const response = await route.fetch();
        return { response, body: await response.json() };
    } catch {
        return null;
    }
}

/** The Chat says it is at `place` and has these Characters sitting out. The Judge writes the Place in play; here it is set by hand. */
async function chatAt(page: Page, place: string | null, sittingOut: number[] = []) {
    // Step 1 here: the rooms of this Chat cannot be read, so every Place keeps its sheet. The open and closed Places are in story-map-room.spec.ts.
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms$/, (route) => route.fulfill({ status: 404, json: { error: { code: '404.000.000', message: 'No rooms in this test.' } } }));
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const answer = await readAnswer(route);
        if (answer) await route.fulfill({ response: answer.response, json: { ...answer.body, place, sittingOut, hideUnmet: false } }).catch(() => {});
    });
}

const PLACES: Array<[string, string]> = [
    ['The lamp room', 'A round room of brass and glass.'],
    ['The cellar', 'Cold, with barrels.'],
    ['The jetty', 'Wet planks over black water.'],
];

async function fits(page: Page) {
    for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        for (const box of await page.locator('main button, main a').evaluateAll((nodes) => nodes.filter((node) => node.getBoundingClientRect().height > 0).map((node) => ({ name: node.textContent, h: node.getBoundingClientRect().height, w: node.getBoundingClientRect().width })))) {
            expect(box.h, `${box.name} is 44px tall`).toBeGreaterThanOrEqual(44);
        }
    }
    await page.setViewportSize({ width: 360, height: 780 });
}

test('the Chat top bar opens the Map: the current Place is marked, and the Characters in the story stand under it', async ({ page, request }) => {
    const { storyId, chatId, ids } = await makeStory(request, PLACES, ['Mira', 'Jun', 'Ode']);
    await chatAt(page, 'The cellar', [ids.Ode]);

    // The top bar keeps room for the title at 360 and 320 with the new door in it.
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const header = page.locator('header').first();
    const title = header.getByRole('heading', { level: 1 });
    await page.setViewportSize({ width: 360, height: 740 });
    const door = header.getByRole('link', { name: 'Map', exact: true });
    const box = (await door.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect((await title.boundingBox())!.width, 'the title at 360').toBeGreaterThanOrEqual(72);
    // At 320 the title would be too narrow: the door is in the Chat menu only (brief fallback), and the title keeps its room.
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(door).toBeHidden();
    expect((await title.boundingBox())!.width, 'the title at 320').toBeGreaterThanOrEqual(72);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.setViewportSize({ width: 360, height: 780 });

    await door.tap();
    await expect(page).toHaveURL(`/stories/${storyId}/map?chat=${chatId}`);
    await expect(page.getByRole('heading', { name: 'Map', level: 1 })).toBeVisible();
    await expect(page.getByText('Now at: The cellar')).toBeVisible();

    const list = page.getByRole('list', { name: 'Places' });
    await expect(list.getByRole('button')).toHaveCount(3 + 2); // the three Places, and the two Characters in the story under the current one
    await expect(list.getByRole('button', { name: 'The cellar, you are here' })).toContainText('You are here');
    await expect(list.getByRole('button', { name: 'The lamp room', exact: true })).not.toContainText('You are here');
    // In the story: Mira and Jun. Ode is sitting out and is not shown anywhere.
    const here = page.getByRole('list', { name: 'In the story here' });
    await expect(here.getByRole('button')).toHaveText(['M', 'J']);
    await expect(page.getByText('Ode')).toHaveCount(0);
    await fits(page);

    // Back goes to the Chat.
    await page.getByRole('link', { name: 'Back' }).tap();
    await expect(page).toHaveURL(`/stories/${storyId}/chats/${chatId}`);
});

test('tapping a Place or a Character only shows a card: no Go there, nothing is written', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request, PLACES, ['Mira', 'Jun']);
    await chatAt(page, 'The lamp room', []);
    const writes: string[] = [];
    page.on('request', (call) => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(call.method()) && call.url().includes('/api/')) writes.push(`${call.method()} ${call.url()}`);
    });

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    await page.getByRole('button', { name: 'The lamp room, you are here' }).tap();
    const sheet = page.getByRole('dialog', { name: 'The lamp room' });
    await expect(sheet).toContainText('A round room of brass and glass.');
    await expect(sheet).toContainText('Chat is here now.');
    await expect(sheet).toContainText('Here: Mira, Jun');
    await expect(sheet.getByRole('button', { name: /Go there/ })).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toHaveCount(0);

    // A Place that is not current has no "Chat is here now."
    await page.getByRole('button', { name: 'The jetty', exact: true }).tap();
    await expect(page.getByRole('dialog', { name: 'The jetty' })).not.toContainText('Chat is here now.');
    await page.getByRole('dialog', { name: 'The jetty' }).getByRole('button', { name: 'Close' }).tap();

    await page.getByRole('button', { name: 'Mira', exact: true }).tap();
    const card = page.getByRole('dialog', { name: 'Mira' });
    await expect(card).toContainText('In the story at The lamp room');
    await expect(card.getByRole('button')).toHaveCount(1); // Close, and nothing else
    expect(writes).toEqual([]);
});

test('more than three in the story: three badges and a +N that lists everyone', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request, PLACES, ['Mira', 'Jun', 'Ode', 'Pip', 'Rue']);
    await chatAt(page, 'The jetty');

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    const here = page.getByRole('list', { name: 'In the story here' });
    await expect(here.getByRole('button')).toHaveText(['M', 'J', 'O', '+2']);
    for (const badge of await here.getByRole('button').all()) expect((await badge.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await fits(page);
    await here.getByRole('button', { name: '2 more in the story' }).tap();
    const card = page.getByRole('dialog', { name: 'In the story here' });
    for (const name of ['Mira', 'Jun', 'Ode', 'Pip', 'Rue']) await expect(card).toContainText(name);
});

test('the List view shows the same Places in order, and this device keeps the choice', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request, PLACES, ['Mira']);
    await chatAt(page, 'The cellar');

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    await page.getByRole('button', { name: 'List', exact: true }).tap();
    const rows = page.getByRole('list', { name: 'Places' }).getByRole('button');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('The lamp room');
    await expect(rows.nth(1)).toContainText('The cellar');
    await expect(rows.nth(1)).toContainText('You are here');
    await expect(rows.nth(1)).toContainText('Mira');
    expect((await rows.nth(0).boundingBox())!.height).toBeGreaterThanOrEqual(56);
    await fits(page);
    await rows.nth(2).tap();
    await expect(page.getByRole('dialog', { name: 'The jetty' })).toBeVisible();
    await page.getByRole('dialog', { name: 'The jetty' }).getByRole('button', { name: 'Close' }).tap();

    await page.reload();
    await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Map', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('from the Story sheet with a latest Chat, Map opens that Chat\'s Map', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request, PLACES, ['Mira']);
    await chatAt(page, 'The cellar');

    await page.goto('/');
    await page.getByRole('list', { name: 'Stories' }).getByRole('button', { name: /The Lantern Keeper/ }).tap();
    const sheet = page.getByRole('dialog', { name: 'The Lantern Keeper' });
    await expect(sheet.getByRole('link', { name: /^Map/ })).toContainText('Walk into the Places of your latest Chat.');
    await sheet.getByRole('link', { name: /^Map/ }).tap();

    // The Chat's own Map, not the Story's: the Chat's Place is marked and its Characters stand there.
    await expect(page).toHaveURL(`/stories/${storyId}/map?chat=${chatId}`);
    await expect(page.getByRole('heading', { name: 'Map', level: 1 })).toBeVisible();
    await expect(page.getByText('Now at: The cellar')).toBeVisible();
    await fits(page);
});

test('opened from the Story sheet with no Chat at all: no tag, no badges, and a line says so', async ({ page, request }) => {
    const { storyId } = await makeStory(request, PLACES, ['Mira'], { chat: false });

    await page.goto('/');
    await page.getByRole('list', { name: 'Stories' }).getByRole('button', { name: /The Lantern Keeper/ }).tap();
    const sheet = page.getByRole('dialog', { name: 'The Lantern Keeper' });
    await expect(sheet.getByRole('link', { name: /^Map/ })).toContainText('Look at the Places before you start a Chat.');
    await sheet.getByRole('link', { name: /^Map/ }).tap();

    await expect(page).toHaveURL(`/stories/${storyId}/map`);
    await expect(page.getByText('Start a Chat to see who is here.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open the Map of your latest Chat.' })).toHaveCount(0);
    await expect(page.getByText('You are here')).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'In the story here' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Places' }).getByRole('button')).toHaveCount(3);
    await fits(page);
    await page.getByRole('link', { name: 'Back' }).tap();
    await expect(page).toHaveURL('/');
});

test('the Story\'s own Map, when a Chat exists, offers that Chat\'s Map: rooms open only there', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request, PLACES, ['Mira']);
    await chatAt(page, 'The cellar');

    await page.goto(`/stories/${storyId}/map`);
    await expect(page.getByText('Start a Chat to see who is here.')).toBeVisible();
    const link = page.getByRole('link', { name: 'Open the Map of your latest Chat.' });
    await expect(link).toBeVisible();
    await fits(page);
    await link.tap();
    await expect(page).toHaveURL(`/stories/${storyId}/map?chat=${chatId}`);
    await expect(page.getByText('Now at: The cellar')).toBeVisible();
});

test('a Story whose Places have no spot: the dot grid says so and leads to Arrange on the Map', async ({ page, request }) => {
    const { storyId } = await makeStory(request, PLACES, ['Mira'], { chat: false });

    await page.goto(`/stories/${storyId}/map`);
    await expect(page.getByText('No Place is on the Map yet.')).toBeVisible();
    const arrange = page.getByRole('link', { name: 'Arrange on the Map' });
    await expect(arrange).toBeVisible();
    await fits(page);
    await arrange.tap();
    await expect(page).toHaveURL(`/stories/${storyId}/map/arrange`);
});

test('the states: no Place yet, nobody here, a met Place, and a Story with no Places', async ({ page, request }) => {
    const { storyId, chatId, ids } = await makeStory(request, PLACES, ['Mira']);

    await chatAt(page, null);
    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    await expect(page.getByText('No Place yet. The story will choose one.')).toBeVisible();
    await expect(page.getByText('You are here')).toHaveCount(0);
    await page.unroute(/\/api\/stories\/\d+\/chats\/\d+$/);

    await chatAt(page, 'The jetty', [ids.Mira]);
    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    await expect(page.getByText("Nobody is in the story here. Turn someone on in Who's here.")).toBeVisible();
    await expect(page.getByRole('list', { name: 'In the story here' })).toHaveCount(0);
    await page.unroute(/\/api\/stories\/\d+\/chats\/\d+$/);

    // A Place the story named that is not in the list: a dashed cell at the end, tagged.
    await chatAt(page, 'A hidden cove');
    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    const met = page.getByRole('button', { name: 'A hidden cove, met on the way, you are here' });
    await expect(met).toContainText('Met on the way');
    await expect(met).toContainText('You are here');
    await expect(page.getByRole('list', { name: 'In the story here' }).getByRole('button')).toHaveText(['M']);
    await fits(page);
    await page.unroute(/\/api\/stories\/\d+\/chats\/\d+$/);

    // No Places: one card that leads to the editor; the toggle is gone.
    const bare = await makeStory(request, [], ['Mira']);
    await page.goto(`/stories/${bare.storyId}/map`);
    await expect(page.getByRole('heading', { name: 'No Places yet' })).toBeVisible();
    await expect(page.getByText('Add Places in the Story editor and they will show here.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveCount(0);
    await fits(page);
    await page.getByRole('link', { name: 'Edit Story' }).tap();
    await expect(page).toHaveURL(`/stories/${bare.storyId}`);
});

test('a Place with a picture shows it small and large; one without shows a flat disc; the Map is named in the Chat menu', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request, PLACES, ['Mira']);
    await chatAt(page, 'The lamp room');
    await page.route(/\/api\/stories\/\d+\/places$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const answer = await readAnswer(route);
        if (!answer) return;
        answer.body.places[0].pictures = { day: { status: 'ready', imagePath: 'test/lamp-room.png' }, evening: null, night: null };
        await route.fulfill({ response: answer.response, json: answer.body }).catch(() => {});
    });
    await page.route('**/api/images/test/**', (route) => route.fulfill({ body: PNG, contentType: 'image/png' }));

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    await expect(page.getByRole('button', { name: 'The lamp room, you are here' }).locator('img')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'The cellar', exact: true }).locator('img')).toHaveCount(0);
    await page.getByRole('button', { name: 'The lamp room, you are here' }).tap();
    await expect(page.getByRole('dialog', { name: 'The lamp room' }).locator('img')).toHaveCount(1);
    await page.getByRole('dialog', { name: 'The lamp room' }).getByRole('button', { name: 'Close' }).tap();

    // The second door, with its word, in the Chat menu.
    await page.unroute(/\/api\/stories\/\d+\/places$/);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await page.getByRole('button', { name: 'Chat menu' }).tap();
    await page.getByRole('dialog', { name: 'Chat menu' }).getByRole('link', { name: /^Map/ }).tap();
    await expect(page).toHaveURL(`/stories/${storyId}/map?chat=${chatId}`);
});
