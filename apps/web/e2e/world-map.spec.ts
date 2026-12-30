import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { tapsCount } from './harness/second-tap';

// The World Map and Places inside Places (brief 2026-12-30-world-map-brief, sections 4 to 8), on a phone. The Story, which
// Place lies inside which, what is hidden and the Chat's own list of Places are real; where the Chat has been and what its
// Rooms hold are answered here, as in story-map-room.spec.ts: a Judge turn writes that, which a test cannot play.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const INSIDE = { 'The village': null, 'The green': 'The village', 'The tea house': 'The village', 'The store': 'The village', 'The wood': null, 'The lake': null, 'Below the lake': 'The lake' } as const;
type Name = keyof typeof INSIDE;

interface Made {
    storyId: number;
    chatId: number;
    ids: Record<Name, number>;
    mira: number;
}

async function makeStory(request: APIRequestContext, flat = false): Promise<Made> {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The festival' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A village by a wood.', opening: '@Mira: You came.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    const added = await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const mira = (await added.json()).characters[0].id as number;
    let listed: Array<{ id: number; name: string }> = [];
    for (const name of Object.keys(INSIDE)) listed = (await (await request.post(`/api/stories/${storyId}/places`, { data: { name, looks: 'A place.' } })).json()).places;
    const ids = Object.fromEntries(listed.map((one) => [one.name, one.id])) as Made['ids'];
    if (!flat) {
        for (const [name, bigger] of Object.entries(INSIDE)) {
            if (!bigger) continue;
            const set = await request.patch(`/api/stories/${storyId}/places/${ids[name as Name]}`, { data: { insideId: ids[bigger], hiddenUntilVisited: name === 'Below the lake' } });
            expect(set.ok()).toBe(true);
        }
    }
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    return { storyId, chatId: (await chat.json()).id as number, ids, mira };
}

const BARREL = { piece: 'barrel', col: 3, row: 3, w: 1, h: 1 };

/** The Chat is at `current` and has been at `open`. The village is furnished and has doors to the green and the wood; the rest has nothing but a door back. */
async function chatAt(page: Page, made: Made, current: Name, open: Name[], time = 'evening') {
    const { ids } = made;
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms(\/.*)?$/, (route) => {
        const [, place, state] = new URL(route.request().url()).pathname.split('/rooms')[1].split('/');
        const told = (Object.keys(INSIDE) as Name[]).filter((name) => name !== 'Below the lake');
        if (!place) return route.fulfill({ json: { currentPlaceId: ids[current], places: told.map((name) => ({ id: ids[name], open: open.includes(name) })) } });
        const name = (Object.keys(ids) as Name[]).find((one) => ids[one] === Number(place))!;
        if (state) return route.fulfill({ json: {} });
        const doors = name === 'The village' ? [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: ids['The wood'] }, { col: 14, row: 10, w: 1, h: 2, toPlaceId: ids['The green'] }] : [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: ids['The village'] }];
        return route.fulfill({
            json: {
                place: { id: ids[name], name, floor: 'grass', x: null, y: null },
                room: { pieces: name === 'The village' ? [BARREL] : [], doors },
                currentPlaceId: ids[current],
                owner: null,
                characters: name === current ? [{ characterId: made.mira, name: 'Mira', col: null, row: null }] : [],
            },
        });
    });
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        const answer = await route.fetch().catch(() => null);
        const body = await answer?.json().catch(() => null);
        if (answer && body) await route.fulfill({ response: answer, json: { ...body, place: current, timeOfDay: time, sittingOut: [], hideUnmet: false } }).catch(() => {});
    });
}

const mapOf = ({ storyId, chatId }: Made) => `/stories/${storyId}/map?chat=${chatId}`;
const placeOf = ({ storyId, chatId, ids }: Made, name: Name) => `/stories/${storyId}/chats/${chatId}/map/room/${ids[name]}`;
const panel = (page: Page) => page.locator('[data-place-panel]');

test('from the World Map into the village and on to where the story is: three taps, and never an empty floor', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, 'The green', ['The village', 'The green']);
    await page.goto(mapOf(made));
    await expect(page.getByRole('heading', { name: 'World Map', level: 1 })).toBeVisible();
    // Only the big ones, and the one the story is in says where.
    const list = page.getByRole('list', { name: 'Places' });
    await expect(list.locator('[title]').filter({ hasText: /^The/ })).toHaveText(['The village', 'The wood', 'The lake']);
    await tapsCount(page);
    await list.getByRole('button', { name: 'The village. The story is at The green.' }).tap();

    // The way on, before the first step.
    await expect(page.getByRole('application', { name: 'The village', exact: true })).toBeVisible();
    await expect(page.locator('[data-way]')).toHaveText('Go to The green');
    await expect(page.locator('[data-way]')).toBeVisible();
    await tapsCount(page);
    await page.getByRole('button', { name: 'The story is at The green.' }).tap();
    await expect(page).toHaveURL(new RegExp(`${placeOf(made, 'The green')}`), { timeout: 15_000 });

    await expect(panel(page)).toContainText('You can look at this Place. Walking around in it comes later.');
    await expect(panel(page)).toContainText('The story is here, with Mira.');
    await expect(page.locator('[data-story-chip]')).toHaveText('In The village. The story is here.');
    await expect(page.locator('[data-floor], [data-dpad]')).toHaveCount(0);
    await expect(panel(page).getByRole('link', { name: 'Back to the story' })).toHaveAttribute('href', `/stories/${made.storyId}/chats/${made.chatId}`);
    await expect(page.getByRole('link', { name: 'Back to The village' })).toBeVisible();
    await tapsCount(page);
    await panel(page).getByRole('button', { name: 'Go to The village' }).tap();
    await expect(page.getByRole('application', { name: 'The village', exact: true })).toBeVisible();
    // By the door they came through, not in the middle.
    await expect(page.locator('[data-walker="owner"]')).toHaveAttribute('data-tile', /^13,1[01]$/);
});

test('away from the story with no door that way, the line that says where it is leads to the World Map', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, 'The lake', ['The village', 'The lake', 'The wood']);
    await page.goto(placeOf(made, 'The village'));
    await tapsCount(page);
    await page.getByRole('button', { name: 'The story is at The lake.' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${made.storyId}/map\\?chat=${made.chatId}$`));
});

test('In this Place: what lies inside, a door or not, and the ways out; one not visited says so', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, 'The green', ['The village', 'The green', 'The tea house']);
    await page.goto(placeOf(made, 'The village'));
    const inside = page.getByRole('region', { name: 'Inside The village' });
    await expect(inside.getByRole('heading')).toHaveText('Inside The village (3)');
    await expect(inside.getByRole('button')).toHaveText([/^The green\s*The story is here$/, 'The tea house', /^The store\s*Not visited yet$/]);
    await expect(page.getByRole('region', { name: 'Ways out' }).getByRole('button')).toHaveText([/^The wood\s*Not visited yet$/]);
    await tapsCount(page);
    await inside.getByRole('button', { name: /The store/ }).tap({ force: true });
    await expect(inside).toContainText("You haven't been to The store yet.");
    // No door leads there from here: it opens at once.
    await inside.getByRole('button', { name: 'The tea house' }).tap();
    await expect(panel(page)).toBeVisible();
    await expect(page.locator('[data-story-chip]')).toHaveText('In The village');
    await page.getByRole('button', { name: 'In this Place' }).tap();
    await expect(page.getByRole('dialog').getByRole('region', { name: 'Ways out' }).getByRole('button')).toHaveText(['The village']);
});

test('a hidden Place is nowhere: not on the page, not in any answer the page asked for', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, 'The lake', ['The lake', 'The village', 'The green']);
    const answers: Array<Promise<string>> = [];
    const asked: string[] = [];
    page.on('response', (one) => {
        if (!one.url().includes('/api/')) return;
        asked.push(new URL(one.url()).pathname);
        answers.push(one.text().catch(() => ''));
    });
    for (const path of [mapOf(made), placeOf(made, 'The lake')]) {
        await page.goto(path);
        await expect(page.getByText('The lake').first()).toBeVisible();
        await expect(page.locator('body')).not.toContainText('Below');
    }
    await page.getByRole('button', { name: 'In this Place' }).tap();
    await expect(page.getByRole('dialog')).not.toContainText(/Below|Inside/);
    expect(asked, "the author's list is not for a Chat").not.toContain(`/api/stories/${made.storyId}/places`);
    expect((await Promise.all(answers)).filter((one) => one.includes('Below the lake') && one.includes('insideId'))).toEqual([]);

    // Without a Chat the page reads the author's list, and shows no more.
    await page.goto(`/stories/${made.storyId}/map`);
    await expect(page.getByRole('list', { name: 'Places' }).getByRole('button')).toHaveCount(3);
    await expect(page.locator('body')).not.toContainText('Below');
});

test('a Place with nothing to walk on shows its picture in the light of the hour, and does without one', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, 'The green', ['The village', 'The green'], 'night');
    await page.route(/\/chats\/\d+\/places$/, async (route) => {
        const answer = await route.fetch();
        const body = (await answer.json()) as { places: Array<{ id: number; pictures: unknown }> };
        for (const one of body.places) one.pictures = { day: { status: 'ready', imagePath: 'test/day.png' }, evening: null, night: { status: 'ready', imagePath: 'test/night.png' } };
        await route.fulfill({ response: answer, json: body });
    });
    const pictures: string[] = [];
    let broken = false;
    await page.route('**/api/images/test/**', (route) => {
        pictures.push(new URL(route.request().url()).pathname.split('/').pop()! + new URL(route.request().url()).search);
        return broken ? route.fulfill({ status: 404 }) : route.fulfill({ body: PNG, contentType: 'image/png' });
    });
    await page.goto(placeOf(made, 'The green'));
    await expect(page.locator('[data-place-picture] > img')).toBeVisible();
    expect([...new Set(pictures)]).toEqual(['night.png?w=1280']);
    for (const [width, height] of [[320, 568], [390, 844], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        const box = (await panel(page).boundingBox())!;
        const top = (await page.locator('[data-place-picture] > header').boundingBox())!;
        expect(box.x >= 0 && box.x + box.width <= width && box.y + box.height <= height, `inside ${width}`).toBe(true);
        expect(box.y, `under the title at ${width}`).toBeGreaterThan(top.y + top.height);
        for (const one of await panel(page).locator('a, button').all()) expect((await one.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    broken = true;
    await page.reload();
    await expect(panel(page)).toBeVisible();
    await expect(page.locator('[data-place-picture] > img')).toHaveCount(0);
});

test('a Story without a Place inside another: the World Map shows them all, and every door is a way out', async ({ page, request }) => {
    const made = await makeStory(request, true);
    await chatAt(page, made, 'The green', ['The village', 'The green']);
    await page.goto(mapOf(made));
    await expect(page.getByRole('list', { name: 'Places' }).getByRole('button', { name: 'The green. The story is here.' })).toBeVisible();
    await expect(page.getByText(/^(The|Below)/).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole('list', { name: 'Places' }).locator('button[aria-label^="The"], button[aria-label^="Below"]')).toHaveCount(7);
    await page.goto(placeOf(made, 'The village'));
    await expect(page.getByRole('region', { name: /^Inside/ })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Ways out' }).getByRole('button')).toHaveText([/^The green\s*The story is here$/, /^The wood\s*Not visited yet$/]);
});
