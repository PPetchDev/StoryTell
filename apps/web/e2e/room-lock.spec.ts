import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { ISO_WORLD_H, ISO_WORLD_W } from '../lib/room-iso';

// Room lock (Phase 2.8, stage S1). At 1280 wide the Room window is 482 x 578 around the iso world (lib/room-iso.ts:
// 792 x 444, the 15 x 18 grid of 48 x 24 diamonds), which is wider than the window so it pans left and right, the Map
// window is 642 x 802 around a 640 x 800 canvas, and the Room has no terrain canvas. Terrain must not leak into
// the Room through the MapView that both screens share.
test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false, isMobile: false });

const cleanup: number[] = [];
test.afterEach(async ({ request }) => {
    for (const id of cleanup.splice(0)) await request.delete(`/api/stories/${id}`);
});

const NAMES = ['The lamp room', 'The cellar'];

interface Made {
    storyId: number;
    chatId: number;
    ids: number[];
}

async function makeStory(request: APIRequestContext): Promise<Made> {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Keeper' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    cleanup.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island.', opening: 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    let ids: number[] = [];
    for (const name of NAMES) {
        const made = await request.post(`/api/stories/${storyId}/places`, { data: { name, looks: 'A place.' } });
        ids = ((await made.json()).places as Array<{ id: number }>).map((place) => place.id);
    }
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number, ids };
}

/** The Chat is at the lamp room and its rooms are answered here, in the shapes of the API (as story-map-room.spec.ts does). */
async function rooms(page: Page, made: Made) {
    const [lamp, cellar] = made.ids;
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms(\/.*)?$/, async (route) => {
        const tail = new URL(route.request().url()).pathname.split('/rooms')[1];
        if (tail === '' || tail === '/') {
            return route.fulfill({ json: { currentPlaceId: lamp, places: made.ids.map((id) => ({ id, open: true })) } });
        }
        const placeId = Number(tail.split('/')[1]);
        return route.fulfill({
            json: {
                place: { id: placeId, name: NAMES[made.ids.indexOf(placeId)], floor: 'wood', x: 50, y: 50 },
                room: {
                    pieces: [{ piece: 'bed', col: 2, row: 4, w: 1, h: 2 }],
                    doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: placeId === lamp ? cellar : lamp }],
                },
                currentPlaceId: lamp,
                owner: null,
                characters: [],
            },
        });
    });
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch().catch(() => null);
        const body = await response?.json().catch(() => null);
        if (!response || !body) return;
        await route.fulfill({ response, json: { ...body, place: NAMES[0], sittingOut: [], hideUnmet: false } }).catch(() => {});
    });
}

async function size(locator: ReturnType<Page['locator']>) {
    const box = (await locator.boundingBox())!;
    return { w: Math.round(box.width), h: Math.round(box.height) };
}

test('the Room is a 482 x 578 window around the 792 x 444 iso canvas, which pans, with no terrain canvas', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made);
    await page.goto(`/stories/${made.storyId}/chats/${made.chatId}/map/room/${made.ids[0]}`);

    const window_ = page.getByRole('application', { name: 'The lamp room', exact: true });
    await expect(window_).toBeVisible();
    expect(await size(window_)).toEqual({ w: 482, h: 578 });
    // The canvas is the one child of the window that carries the tiles: the iso world (lib/room-iso.ts).
    const canvas = window_.locator('> div').first();
    expect(await size(canvas)).toEqual({ w: ISO_WORLD_W, h: ISO_WORLD_H });
    // The iso world is wider than the window, so the window pans left and right; the world is never taller than it.
    const scroll = await window_.evaluate((el) => ({ w: el.scrollWidth - el.clientWidth, h: el.scrollHeight - el.clientHeight }));
    expect(scroll.w).toBe(ISO_WORLD_W - 480);
    expect(scroll.h).toBeLessThanOrEqual(4);
    // Panning really moves the window over the world.
    const panned = await window_.evaluate((el) => {
        el.scrollLeft = 100;
        return el.scrollLeft;
    });
    expect(panned).toBe(100);
    // No terrain in the Room: no <canvas> and no terrain layer anywhere in the window.
    await expect(window_.locator('canvas')).toHaveCount(0);
    await expect(window_.locator('[data-terrain], [data-testid*="terrain" i], [class*="terrain" i]')).toHaveCount(0);
    await expect(page.locator('canvas')).toHaveCount(0);
});

test('the Map is a 642 x 802 window around a 640 x 800 canvas', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made);
    // Places are on the Map only when they have a spot: give the real Places one, in the shape of the API.
    const real = (await (await request.get(`/api/stories/${made.storyId}/places`)).json()).places as Array<Record<string, unknown>>;
    const spots = real.map((place, index) => ({ ...place, x: 30 + index * 40, y: 40, floor: null }));
    await page.route(/\/api\/stories\/\d+\/(chats\/\d+\/)?places$/, (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { places: spots, met: [] } }) : route.fallback()));
    await page.goto(`/stories/${made.storyId}/map?chat=${made.chatId}`);

    const canvas = page.getByRole('group', { name: 'Places on the World Map' });
    await expect(canvas).toBeVisible();
    expect(await size(canvas)).toEqual({ w: 640, h: 800 });
    const window_ = canvas.locator('xpath=..');
    expect(await size(window_)).toEqual({ w: 642, h: 802 });
});
