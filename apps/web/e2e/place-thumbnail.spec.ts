import { APIRequestContext, expect, Page, test } from '@playwright/test';

// The Map's Place thumbnails (owner order 2026-12-19): the Map asks 320 (the API's THUMBNAIL_WIDTHS
// holds 320/640/1280; the old 160 answered 400 and every dot's picture broke), a dot with no picture
// shows its pin, and one whose thumbnail fails to load shows the pin too, once, with no retry. The
// Place sheet keeps 640, with the same one-shot pin when its picture fails. On a phone at 360; the
// Map canvas, the List view and Arrange all check it.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PLACES: Array<[string, string]> = [
    ['The lamp room', 'A round room of brass and glass.'],
    ['The cellar', 'Cold, with barrels.'],
    ['The jetty', 'Wet planks over black water.'],
];

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

/** A playable Story with the named Places, and a Chat on its Opening. */
async function makeStory(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Keeper' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    for (const [name, looks] of PLACES) await request.post(`/api/stories/${storyId}/places`, { data: { name, looks } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

/** The Chat says it is at `place`. The rooms cannot be read, so every Place keeps its sheet (as story-map.spec.ts). */
async function chatAt(page: Page, place: string | null) {
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms$/, (route) => route.fulfill({ status: 404, json: { error: { code: '404.000.000', message: 'No rooms in this test.' } } }));
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const answer = await route.fetch().catch(() => null);
        if (!answer) return;
        const body = await answer.json();
        await route.fulfill({ response: answer, json: { ...body, place, hideUnmet: false } }).catch(() => {});
    });
}

/**
 * The Story's Places with spots of their own, so the Map shows them on its canvas, and `pictures`
 * by name: the ones named get a ready day picture, the others none. GET answers the state kept here.
 */
async function mockPlaces(page: Page, request: APIRequestContext, storyId: number, pictures: Record<string, string>) {
    const real = (await (await request.get(`/api/stories/${storyId}/places`)).json()).places as Array<Record<string, unknown>>;
    const state = real.map((place, index) => ({
        ...place,
        // Close together near the top-left corner, so every dot is in view and its lazy picture loads.
        x: [20, 35, 50][index] ?? 50,
        y: [20, 20, 20][index] ?? 50,
        pictures: pictures[place.name as string] ? { day: { status: 'ready', imagePath: pictures[place.name as string] }, evening: null, night: null } : null,
    }));
    await page.route(/\/api\/stories\/\d+\/(chats\/\d+\/)?places$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        await route.fulfill({ json: { places: state, met: [] } });
    });
}

/** Serves the test pictures: `refuse` names the one that answers 400, as the width the API does not hold did. */
async function servePictures(page: Page, refuse: string | null = null) {
    await page.route('**/api/images/test/**', (route) => {
        if (refuse !== null && route.request().url().includes(refuse)) {
            return route.fulfill({ status: 400, json: { error: { code: '400.002.013', message: 'The width is not supported.' } } });
        }
        return route.fulfill({ body: PNG, contentType: 'image/png' });
    });
}

/** Counts the thumbnail requests for one picture. */
function askedFor(page: Page, part: string) {
    const control = { count: 0 };
    page.on('request', (call) => {
        if (call.url().includes('/api/images/test/') && call.url().includes(part)) control.count += 1;
    });
    return control;
}

test('the Map asks its thumbnails at 320: a Place with a picture shows it, one without shows the pin, and the sheet keeps 640', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request);
    await chatAt(page, 'The lamp room');
    await mockPlaces(page, request, storyId, { 'The lamp room': 'test/lamp-room.png', 'The jetty': 'test/jetty.png' });
    await servePictures(page);

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    const lamp = page.getByRole('button', { name: 'The lamp room. The story is here.' });
    const cellar = page.getByRole('button', { name: 'The cellar', exact: true });
    await expect(lamp.locator('img')).toHaveCount(1);
    await expect(lamp.locator('img')).toHaveAttribute('src', '/api/images/test/lamp-room.png?w=320');
    await expect(cellar.locator('img')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'The jetty', exact: true }).locator('img')).toHaveAttribute('src', '/api/images/test/jetty.png?w=320');

    // Tapping still opens the Place, and its sheet asks the picture at 640, as before.
    await lamp.tap();
    const sheet = page.getByRole('dialog', { name: 'The lamp room' });
    await expect(sheet).toContainText('A round room of brass and glass.');
    await expect(sheet.locator('img')).toHaveCount(1);
    await expect(sheet.locator('img')).toHaveAttribute('src', '/api/images/test/lamp-room.png?w=640');
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toHaveCount(0);

    // The List view's rows ask 320 too; a Place without a picture keeps its pin.
    await page.getByRole('button', { name: 'List', exact: true }).tap();
    await expect(lamp.locator('img')).toHaveAttribute('src', '/api/images/test/lamp-room.png?w=320');
    await expect(cellar.locator('img')).toHaveCount(0);
    await cellar.tap();
    await expect(page.getByRole('dialog', { name: 'The cellar' })).toBeVisible();
});

test('a thumbnail the API refuses shows the pin, not a broken picture: once, no retry, and the Place still opens', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request);
    await chatAt(page, 'The lamp room');
    await mockPlaces(page, request, storyId, { 'The lamp room': 'test/lamp-room.png', 'The jetty': 'test/jetty.png' });
    await servePictures(page, 'lamp-room');
    const asked = askedFor(page, 'lamp-room.png');

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    const lamp = page.getByRole('button', { name: 'The lamp room. The story is here.' });
    const cellar = page.getByRole('button', { name: 'The cellar', exact: true });
    // The broken picture goes and the pin stands in its place.
    await expect(lamp.locator('img')).toHaveCount(0);
    await expect(cellar.locator('img')).toHaveCount(0);
    // One ask, and no retry behind it.
    await page.waitForTimeout(500);
    expect(asked.count).toBe(1);
    // The one that loads still shows.
    await expect(page.getByRole('button', { name: 'The jetty', exact: true }).locator('img')).toHaveCount(1);

    // The Place still opens on a tap, layout and all.
    await lamp.tap();
    const sheet = page.getByRole('dialog', { name: 'The lamp room' });
    await expect(sheet).toContainText('A round room of brass and glass.');
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toHaveCount(0);
});

test('the Place sheet shows its quiet pin when its 640 picture fails: once, no retry, and the sheet still works', async ({ page, request }) => {
    const { storyId, chatId } = await makeStory(request);
    await chatAt(page, 'The lamp room');
    await mockPlaces(page, request, storyId, { 'The lamp room': 'test/lamp-room.png' });
    await servePictures(page, 'lamp-room.png?w=640');
    const asked = askedFor(page, 'lamp-room.png?w=640');

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    const lamp = page.getByRole('button', { name: 'The lamp room. The story is here.' });
    // Only the sheet's 640 ask is refused; the dot's 320 picture still loads.
    await expect(lamp.locator('img')).toHaveAttribute('src', '/api/images/test/lamp-room.png?w=320');

    await lamp.tap();
    const sheet = page.getByRole('dialog', { name: 'The lamp room' });
    await expect(sheet).toContainText('A round room of brass and glass.');
    // The broken picture goes and the quiet pin stands in its place, asked once with no retry.
    await expect(sheet.locator('img')).toHaveCount(0);
    await expect(sheet.locator('[data-picture-failed]')).toBeVisible();
    await page.waitForTimeout(500);
    expect(asked.count).toBe(1);

    // The sheet still works: it closes and opens the next Place as before.
    await sheet.getByRole('button', { name: 'Close' }).tap();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: 'The jetty', exact: true }).tap();
    await expect(page.getByRole('dialog', { name: 'The jetty' })).toContainText('Wet planks over black water.');
});

test('Arrange asks 320 too: the refused and the pictureless ones show the pin, and a tap still selects', async ({ page, request }) => {
    const { storyId } = await makeStory(request);
    await mockPlaces(page, request, storyId, { 'The lamp room': 'test/lamp-room.png', 'The jetty': 'test/jetty.png' });
    await servePictures(page, 'lamp-room');
    const asked = askedFor(page, 'lamp-room.png');

    await page.goto(`/stories/${storyId}/map/arrange`);
    const lamp = page.getByRole('button', { name: /^The lamp room,/ });
    const cellar = page.getByRole('button', { name: /^The cellar,/ });
    await expect(lamp.locator('img')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(asked.count).toBe(1);
    await expect(cellar.locator('img')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^The jetty,/ }).locator('img')).toHaveAttribute('src', '/api/images/test/jetty.png?w=320');

    // Tapping still selects the Place.
    await cellar.tap();
    await expect(page.getByRole('region', { name: 'Selected Place' })).toContainText('The cellar');
});
