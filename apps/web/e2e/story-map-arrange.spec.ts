import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { openCard } from './harness/editor';

// Arrange the Map, step 2a (brief 2026-12-10-story-map-step-2a): the author puts each Place on the Map and picks its Floor.
// The Places answers are kept in the test (the layout route is mocked), on a phone at 360 and 320.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

interface MockPlace {
    id: number;
    name: string;
    looks: string;
    x: number | null;
    y: number | null;
    floor: string | null;
    pictures: unknown;
}

async function makeStory(request: APIRequestContext, names: string[]): Promise<number> {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Keeper' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island.', opening: 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    for (const name of names) await request.post(`/api/stories/${storyId}/places`, { data: { name, looks: 'A place.' } });
    return storyId;
}

/**
 * The Story's Places with spots and floors kept here: GET answers them, PATCH layout changes them.
 * `failNext` makes the next layout write answer 500 with an error body.
 */
async function mockPlaces(page: Page, request: APIRequestContext, storyId: number, start: Array<Partial<MockPlace>> = []) {
    const real = (await (await request.get(`/api/stories/${storyId}/places`)).json()).places as MockPlace[];
    const state: MockPlace[] = real.map((place, index) => ({ ...place, x: null, y: null, floor: null, ...start[index] }));
    const writes: Array<{ id: number; x?: number | null; y?: number | null; floor?: string | null }[]> = [];
    const control = { failNext: false, delayMs: 0 };
    await page.route(/\/api\/stories\/\d+\/(chats\/\d+\/)?places(\/layout)?$/, async (route) => {
        const call = route.request();
        if (call.method() === 'GET') return route.fulfill({ json: { places: state, met: [] } });
        if (call.method() !== 'PATCH') return route.fallback();
        const body = call.postDataJSON() as { places: (typeof writes)[number] };
        writes.push(body.places);
        if (control.delayMs) await new Promise((resolve) => setTimeout(resolve, control.delayMs));
        if (control.failNext) {
            control.failNext = false;
            return route.fulfill({ status: 500, json: { error: { code: '500.000.001', message: 'Something went wrong.' } } });
        }
        for (const change of body.places) {
            const place = state.find((one) => one.id === change.id)!;
            Object.assign(place, change);
        }
        return route.fulfill({ json: { places: state, met: [] } });
    });
    return { state, writes, control };
}

const NAMES = ['The lamp room', 'The cellar', 'The jetty', 'The stairs'];

const dot = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name},`) });
const canvas = (page: Page) => page.getByRole('group', { name: 'Places on the World Map' });
const win = (page: Page) => canvas(page).locator('xpath=..');
const scrollOf = (page: Page) => win(page).evaluate((el) => ({ left: Math.round(el.scrollLeft), top: Math.round(el.scrollTop) }));
const tray = (page: Page) => page.getByRole('region', { name: 'Not on the World Map yet' });

/** No sideways scroll, and every button, link and field 44px tall, at 360 and 320. */
async function fits(page: Page) {
    for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `no sideways scroll at ${width}`).toBeLessThanOrEqual(width);
        const small = await page.locator('main button, main a, main input').evaluateAll((nodes) =>
            nodes
                .filter((node) => {
                    const box = node.getBoundingClientRect();
                    return box.height > 0 && !(node as HTMLInputElement).classList?.contains('sr-only');
                })
                .map((node) => ({ name: node.getAttribute('aria-label') ?? node.textContent, h: node.getBoundingClientRect().height, w: node.getBoundingClientRect().width }))
                .filter((box) => box.h < 44 || box.w < 44),
        );
        expect(small, `every target is 44px at ${width}`).toEqual([]);
    }
    await page.setViewportSize({ width: 360, height: 780 });
}

async function centre(locator: Locator) {
    const box = (await locator.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A canvas spot (0 to 100) as a page point. */
async function spotOnCanvas(page: Page, x: number, y: number) {
    // The canvas is 640x800 inside a window: pan the window so the spot shows, then measure.
    await canvas(page).evaluate((canvasEl, [sx, sy]) => {
        const win = canvasEl.parentElement!;
        const px = (sx / 100) * 640;
        const py = (sy / 100) * 800;
        if (px < win.scrollLeft + 40 || px > win.scrollLeft + win.clientWidth - 40) win.scrollLeft = px - win.clientWidth / 2;
        if (py < win.scrollTop + 40 || py > win.scrollTop + win.clientHeight - 40) win.scrollTop = py - win.clientHeight / 2;
    }, [x, y]);
    const box = (await canvas(page).boundingBox())!;
    return { x: box.x + (x / 100) * box.width, y: box.y + (y / 100) * box.height };
}

test('the Places card has the door with its count, and it opens the Arrange page, which Back leaves', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    await mockPlaces(page, request, storyId, [{ x: 20, y: 30 }, { x: 60, y: 40 }]);

    await page.goto(`/stories/${storyId}?tab=style`);
    const card = await openCard(page, 'Places');
    const door = card.getByRole('link', { name: 'Arrange the World Map' });
    await expect(door).toBeVisible();
    await expect(card.getByText('2 of 4 Places are on the World Map.')).toBeVisible();
    for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        const box = (await door.boundingBox())!;
        const cardBox = (await card.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width, `the door is inside the card at ${width}`).toBeLessThanOrEqual(cardBox.x + cardBox.width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 360, height: 780 });
    await door.tap();
    await expect(page).toHaveURL(`/stories/${storyId}/map/arrange`);
    await expect(page.getByRole('heading', { name: 'Arrange World Map', level: 1 })).toBeVisible();
    await page.getByRole('link', { name: 'Back' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${storyId}$`));
});

test('no Place yet: the card has no door; opened by address the page says so', async ({ page, request }) => {
    const storyId = await makeStory(request, []);
    await mockPlaces(page, request, storyId);
    await page.goto(`/stories/${storyId}?tab=style`);
    const card = await openCard(page, 'Places');
    await expect(card.getByRole('link', { name: 'Arrange the World Map' })).toHaveCount(0);

    await page.goto(`/stories/${storyId}/map/arrange`);
    const none = page.getByRole('region', { name: 'No Places yet' });
    await expect(none).toContainText('No Places yet. Add one in the Story first.');
    await fits(page);
    await none.getByRole('link', { name: 'Back to the Story' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${storyId}$`));
});

test('nothing placed: all in the tray, the canvas says drag here, Reset is off; the page fits 360 and 320 with the title kept', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    await mockPlaces(page, request, storyId);
    await page.goto(`/stories/${storyId}/map/arrange`);

    await expect(canvas(page).getByText('Drag Places here.')).toBeVisible();
    await expect(tray(page).getByRole('button')).toHaveCount(4);
    await expect(tray(page).getByRole('button').first()).toHaveAccessibleName('The lamp room, 1 of 4, not on the World Map');
    await expect(page.getByRole('button', { name: 'Reset to auto layout' })).toBeDisabled();
    await expect(page.getByText('Drag empty space to look around. Hold a Place a moment, then drag it. Or pick one and type where it goes.')).toBeVisible();
    await expect(page.locator('[data-locator]')).toBeVisible();
    await expect(page.getByText('Not chosen. This Place will use Stone.')).toBeVisible();
    await fits(page);
    await page.setViewportSize({ width: 320, height: 740 });
    expect((await page.getByRole('heading', { name: 'Arrange World Map' }).boundingBox())!.width, 'the title at 320').toBeGreaterThanOrEqual(72);
    // The canvas is 640x800 at every width; the window is the page column and clamp(320, 100svh - 200, 802) high.
    const canvasBox = (await canvas(page).boundingBox())!;
    expect(Math.round(canvasBox.width)).toBe(640);
    expect(Math.round(canvasBox.height)).toBe(800);
    const small = (await win(page).boundingBox())!;
    expect(Math.round(small.width)).toBe(288);
    expect(Math.round(small.height)).toBe(540);
    await page.setViewportSize({ width: 360, height: 780 });
    const phone = (await win(page).boundingBox())!;
    expect(Math.round(phone.width)).toBe(328);
    expect(Math.round(phone.height)).toBe(580);
    // Nothing placed: the window starts in the middle of the canvas.
    const at = await scrollOf(page);
    expect(Math.abs(at.left - (640 - 326) / 2)).toBeLessThanOrEqual(2);
    // A wide screen shows the whole canvas: no locator, no look-around hint.
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.locator('[data-locator]')).toHaveCount(0);
    await expect(page.getByText('Hold a Place a moment, then drag it. Or pick one and type where it goes.')).toBeVisible();
    await expect(page.getByText(/Drag empty space/)).toHaveCount(0);
});

test('the window pans: a finger or a mouse dragging empty space moves the canvas, the page scrolls outside the window and never sideways', async ({ page, request, context }) => {
    const storyId = await makeStory(request, NAMES);
    await mockPlaces(page, request, storyId, [{ x: 20, y: 20 }, { x: 60, y: 60 }]);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(`/stories/${storyId}/map/arrange`);
    await expect(canvas(page)).toBeVisible();
    const cdp = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });

    // Opens centred on Place 1, clamped at the canvas edge: its dot (128, 160) is in the window.
    expect(await scrollOf(page)).toEqual({ left: 0, top: 0 });
    const box = (await win(page).boundingBox())!;
    // A finger drags empty space left and up: the window looks right and down.
    const from = { x: box.x + 250, y: box.y + 450 };
    await touch('touchStart', from);
    await touch('touchMove', { x: from.x - 40, y: from.y - 40 });
    await touch('touchMove', { x: from.x - 120, y: from.y - 100 });
    await touch('touchEnd');
    await expect.poll(async () => (await scrollOf(page)).left).toBe(120);
    const moved = await scrollOf(page);
    expect(moved.top, 'the window scrolled down by the drag, up to its limit').toBeGreaterThanOrEqual(95);
    expect(moved.top).toBeLessThanOrEqual(105);
    expect(await page.evaluate(() => window.scrollY), 'the page did not scroll').toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

    // It never pans past the canvas edge: no gap.
    await touch('touchStart', from);
    await touch('touchMove', { x: from.x - 100, y: from.y - 40 });
    await touch('touchMove', { x: from.x - 300, y: from.y - 300 });
    await touch('touchEnd');
    const edge = await scrollOf(page);
    expect(edge.left).toBe(640 - 326);

    // A mouse drags empty space back.
    const m = (await win(page).boundingBox())!;
    await page.mouse.move(m.x + 40, m.y + 300);
    await page.mouse.down();
    await page.mouse.move(m.x + 80, m.y + 300, { steps: 4 });
    await page.mouse.move(m.x + 240, m.y + 300, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await scrollOf(page)).left).toBeLessThan(edge.left - 100);

    // A finger dragging outside the window (the page background) scrolls the page, not the window.
    const before = await scrollOf(page);
    const tr = await centre(tray(page));
    await page.evaluate(() => window.scrollTo(0, 0));
    const trTop = await centre(tray(page));
    void tr;
    await touch('touchStart', { x: 180, y: Math.min(trTop.y, 760) });
    await touch('touchMove', { x: 180, y: Math.min(trTop.y, 760) - 60 });
    await touch('touchMove', { x: 180, y: Math.min(trTop.y, 760) - 160 });
    await touch('touchEnd');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(await scrollOf(page)).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await fits(page);
});

test('a lifted Place near the window edge pans the window and the readout shows; Next Place pans a far Place into view', async ({ page, request, context }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes } = await mockPlaces(page, request, storyId, [{ x: 20, y: 20 }, { x: 90, y: 90 }]);
    await page.setViewportSize({ width: 360, height: 1500 });
    await page.goto(`/stories/${storyId}/map/arrange`);
    const cdp = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });

    const dotBox = await centre(canvas(page).getByRole('button', { name: /^The lamp room,/ }));
    const w = (await win(page).boundingBox())!;
    await touch('touchStart', dotBox);
    await page.waitForTimeout(400);
    // Hold, lift, then drag into the right edge zone: the dot moves, the window follows.
    await touch('touchMove', { x: dotBox.x + 30, y: dotBox.y });
    await touch('touchMove', { x: w.x + w.width - 20, y: dotBox.y });
    await expect(page.getByText(/^\d+, \d+$/)).toBeVisible();
    await expect.poll(async () => (await scrollOf(page)).left, { timeout: 4000 }).toBeGreaterThan(40);
    await touch('touchEnd');
    await expect.poll(() => writes.length).toBe(1);
    expect(state[0].x!).toBeGreaterThan(40);

    // Next Place: the far Place (90, 90) is brought wholly into the window.
    await page.getByRole('button', { name: 'Next Place' }).tap();
    const far = (await canvas(page).getByRole('button', { name: /^The cellar,/ }).boundingBox())!;
    const w2 = (await win(page).boundingBox())!;
    await expect.poll(async () => {
        const b = (await canvas(page).getByRole('button', { name: /^The cellar,/ }).boundingBox())!;
        return b.x >= w2.x - 1 && b.x + b.width <= w2.x + w2.width + 1 && b.y >= w2.y - 1 && b.y + b.height <= w2.y + w2.height + 1;
    }).toBe(true);
    void far;
});

test('the number fields: put on the Map, type where it goes, a bad number saves nothing, take off', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes } = await mockPlaces(page, request, storyId);
    await page.goto(`/stories/${storyId}/map/arrange`);

    await page.getByRole('button', { name: 'Next Place' }).tap();
    await expect(page.getByText('2 of 4')).toBeVisible();
    await page.getByRole('textbox', { name: 'Across' }).fill('42');
    await page.getByRole('textbox', { name: 'Down' }).fill('61');
    await page.getByRole('textbox', { name: 'Down' }).press('Enter');
    await expect(canvas(page).getByRole('button', { name: 'The cellar, 2 of 4, across 42, down 61' })).toBeVisible();
    expect(writes.at(-1)).toEqual([{ id: state[1].id, x: 42, y: 61 }]);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

    const before = writes.length;
    await page.getByRole('textbox', { name: 'Across' }).fill('150');
    await page.getByRole('textbox', { name: 'Down' }).tap();
    await expect(page.getByText('Use a whole number from 0 to 100.')).toBeVisible();
    await page.getByRole('textbox', { name: 'Across' }).fill('4.5');
    await page.getByRole('textbox', { name: 'Down' }).tap();
    await expect(page.getByText('Use a whole number from 0 to 100.')).toBeVisible();
    expect(writes.length, 'a bad number saves nothing').toBe(before);

    await page.getByRole('button', { name: 'Take off the World Map' }).tap();
    await expect(tray(page).getByRole('button', { name: 'The cellar, 2 of 4, not on the World Map' })).toBeVisible();
    expect(writes.at(-1)).toEqual([{ id: state[1].id, x: null, y: null }]);

    // "Put on the World Map" lands on a free spot near the middle.
    await page.getByRole('button', { name: 'Put on the World Map' }).tap();
    await expect(canvas(page).getByRole('button', { name: /^The cellar, 2 of 4, across/ })).toBeVisible();
    expect(state[1].x).toBe(50);
    expect(state[1].y).toBe(50);
    await fits(page);
});

test('a mouse drags a Place from the tray to the canvas, off it again by the tray; dropped outside nothing saves', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes } = await mockPlaces(page, request, storyId, [{ x: 20, y: 20 }]);
    await page.setViewportSize({ width: 360, height: 1500 });
    await page.goto(`/stories/${storyId}/map/arrange`);

    const jetty = tray(page).getByRole('button', { name: /^The jetty,/ });
    const from = await centre(jetty);
    const to = await spotOnCanvas(page, 70, 60);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y - 10, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await expect(page.getByText('70, 60')).toBeVisible(); // the readout above the dot
    await page.mouse.up();
    await expect(canvas(page).getByRole('button', { name: 'The jetty, 3 of 4, across 70, down 60' })).toBeVisible();
    expect(writes.at(-1)).toEqual([{ id: state[2].id, x: 70, y: 60 }]);

    // Dropped outside the canvas and the tray: it goes back, nothing is written.
    const count = writes.length;
    const placed = await centre(canvas(page).getByRole('button', { name: /^The jetty,/ }));
    await page.mouse.move(placed.x, placed.y);
    await page.mouse.down();
    await page.mouse.move(placed.x + 5, placed.y + 5, { steps: 2 });
    await page.mouse.move(180, 5, { steps: 6 });
    await page.mouse.up();
    await expect(canvas(page).getByRole('button', { name: 'The jetty, 3 of 4, across 70, down 60' })).toBeVisible();
    expect(writes.length).toBe(count);

    // Dropped on the tray: taken off the Map.
    const tr = await centre(tray(page));
    await page.mouse.move(placed.x, placed.y);
    await page.mouse.down();
    await page.mouse.move(placed.x + 5, placed.y + 5, { steps: 2 });
    await page.mouse.move(tr.x, tr.y, { steps: 8 });
    await page.mouse.up();
    await expect(tray(page).getByRole('button', { name: 'The jetty, 3 of 4, not on the World Map' })).toBeVisible();
    expect(writes.at(-1)).toEqual([{ id: state[2].id, x: null, y: null }]);

    // A click without moving only picks it.
    await dot(page, 'The lamp room').click();
    await expect(page.getByText('1 of 4')).toBeVisible();
    expect(writes.length).toBe(count + 1);
});

test('a finger lifts a Place after a 250ms hold and drops it; a quick swipe lifts nothing', async ({ page, request, context }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes } = await mockPlaces(page, request, storyId);
    await page.setViewportSize({ width: 360, height: 1500 });
    await page.goto(`/stories/${storyId}/map/arrange`);
    const cdp = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at.x, y: at.y }] : [] });

    const start = await centre(tray(page).getByRole('button', { name: /^The cellar,/ }));
    // Moves at once: a scroll. Nothing is lifted.
    await touch('touchStart', start);
    await touch('touchMove', { x: start.x + 4, y: start.y - 30 });
    await touch('touchMove', { x: start.x + 4, y: start.y - 60 });
    await touch('touchEnd');
    expect(writes).toEqual([]);

    // Holds, then moves to the canvas and lets go.
    await page.evaluate(() => window.scrollTo(0, 0));
    const start2 = await centre(tray(page).getByRole('button', { name: /^The cellar,/ }));
    const to = await spotOnCanvas(page, 30, 40);
    await touch('touchStart', start2);
    await page.waitForTimeout(400);
    await touch('touchMove', { x: (start2.x + to.x) / 2, y: (start2.y + to.y) / 2 });
    await touch('touchMove', to);
    await expect(page.getByText('30, 40')).toBeVisible();
    await touch('touchEnd');
    await expect(canvas(page).getByRole('button', { name: 'The cellar, 2 of 4, across 30, down 40' })).toBeVisible();
    expect(writes.at(-1)).toEqual([{ id: state[1].id, x: 30, y: 40 }]);

    // A tap picks without moving.
    await tray(page).getByRole('button', { name: /^The jetty,/ }).tap();
    await expect(page.getByText('3 of 4')).toBeVisible();
    expect(writes.length).toBe(1);
});

test('the keyboard: Enter picks up, arrows move (Shift by 5), Enter drops and saves, Escape puts back', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes } = await mockPlaces(page, request, storyId, [{ x: 40, y: 40 }]);
    await page.goto(`/stories/${storyId}/map/arrange`);

    const first = canvas(page).getByRole('button', { name: 'The lamp room, 1 of 4, across 40, down 40' });
    await expect(first).toHaveAttribute('aria-describedby', /.+/);
    await first.focus();
    await page.keyboard.press('Enter');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Enter');
    await expect(canvas(page).getByRole('button', { name: 'The lamp room, 1 of 4, across 43, down 45' })).toBeFocused();
    expect(writes.at(-1)).toEqual([{ id: state[0].id, x: 43, y: 45 }]);

    // Escape puts it back, nothing is written.
    const count = writes.length;
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await expect(canvas(page).getByRole('button', { name: 'The lamp room, 1 of 4, across 43, down 45' })).toBeFocused();
    expect(writes.length).toBe(count);

    // A Place from the tray is picked up onto the canvas and dropped there.
    await tray(page).getByRole('button', { name: /^The stairs,/ }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(canvas(page).getByRole('button', { name: /^The stairs, 4 of 4, across/ })).toBeFocused();
    expect(writes.length).toBe(count + 1);
});

test('the floor: nothing chosen at first, a pick saves at once, a failed save puts it back and Try again repeats it', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes, control } = await mockPlaces(page, request, storyId, [{ x: 40, y: 40 }]);
    await page.setViewportSize({ width: 360, height: 1500 });
    await page.goto(`/stories/${storyId}/map/arrange`);

    const floor = page.getByRole('radiogroup', { name: 'Floor' });
    await expect(floor.getByRole('radio')).toHaveCount(4);
    await expect(floor.getByRole('radio', { checked: true })).toHaveCount(0);
    await floor.getByText('Wood').tap();
    await expect(floor.getByRole('radio', { name: 'Wood' })).toBeChecked();
    await expect(page.getByText('Not chosen. This Place will use Stone.')).toHaveCount(0);
    expect(writes.at(-1)).toEqual([{ id: state[0].id, floor: 'wood' }]);
    for (const label of await floor.locator('label').all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // A failed move: the dot is back where it was, the strip says so, Try again repeats it.
    control.failNext = true;
    await page.evaluate(() => window.scrollTo(0, 0));
    // The window may pan to show the target, so the dot is measured after that.
    const to = await spotOnCanvas(page, 50, 50);
    const dotBox = await centre(canvas(page).getByRole('button', { name: /^The lamp room,/ }));
    await page.mouse.move(dotBox.x, dotBox.y);
    await page.mouse.down();
    await page.mouse.move(dotBox.x + 10, dotBox.y + 10, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
    const strip = page.locator('div[role=alert].field-error').filter({ hasText: "Couldn't save that move. The Place is back where it was." });
    await expect(strip).toBeVisible();
    await expect(canvas(page).getByRole('button', { name: 'The lamp room, 1 of 4, across 40, down 40' })).toBeVisible();
    expect((await strip.getByRole('button', { name: 'Try again' }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await strip.getByRole('button', { name: 'Try again' }).tap();
    await expect(canvas(page).getByRole('button', { name: 'The lamp room, 1 of 4, across 50, down 50' })).toBeVisible();
    await expect(strip).toHaveCount(0);
    await fits(page);
});

test('close to another Place the panel says so, and Reset asks first, clears the spots and keeps the floors', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    const { state, writes } = await mockPlaces(page, request, storyId, [
        { x: 40, y: 40, floor: 'rug' },
        { x: 48, y: 46 },
        { x: 80, y: 80, floor: 'grass' },
    ]);
    await page.goto(`/stories/${storyId}/map/arrange`);

    await expect(page.getByText('Close to The cellar. Their dots may touch.')).toBeVisible();
    await page.getByRole('button', { name: 'Next Place' }).tap();
    await page.getByRole('button', { name: 'Next Place' }).tap();
    await expect(page.getByText(/Close to/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Reset to auto layout' }).tap();
    const group = page.getByRole('group', { name: 'Reset the layout?' });
    await expect(group).toContainText('Every Place goes back to the automatic layout. Floors stay.');
    await group.getByRole('button', { name: 'Cancel' }).tap();
    expect(writes).toEqual([]);
    await page.getByRole('button', { name: 'Reset to auto layout' }).tap();
    await group.getByRole('button', { name: 'Reset' }).tap();
    await expect(tray(page).getByRole('button')).toHaveCount(4);
    expect(writes.at(-1)).toEqual([
        { id: state[0].id, x: null, y: null },
        { id: state[1].id, x: null, y: null },
        { id: state[2].id, x: null, y: null },
    ]);
    expect(state.map((place) => place.floor)).toEqual(['rug', null, 'grass', null]);
    await expect(page.getByRole('button', { name: 'Reset to auto layout' })).toBeDisabled();
});

test('the states: loading, load error with Try again', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    let hold: () => void = () => {};
    const gate = new Promise<void>((resolve) => (hold = resolve));
    let failing = true;
    await page.route(/\/api\/stories\/\d+\/(chats\/\d+\/)?places$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        await gate;
        if (failing) return route.fulfill({ status: 500, json: { error: { code: '500.000.001', message: 'Something went wrong.' } } });
        return route.fallback();
    });
    await page.goto(`/stories/${storyId}/map/arrange`);
    await expect(page.getByRole('status', { name: 'Loading the Places…' })).toBeVisible();
    await fits(page);
    hold();
    await expect(page.getByText('Could not load the Places.')).toBeVisible();
    failing = false;
    const retry = page.getByRole('button', { name: 'Try again' });
    expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await retry.tap();
    await expect(canvas(page)).toBeVisible();
});

test('the Map shows saved spots as dots, the rest under "Not placed yet"; with none it is as before; the current Place is marked', async ({ page, request }) => {
    const storyId = await makeStory(request, NAMES);
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    const chatId = (await chat.json()).id as number;
    // Step 2a here: the rooms of this Chat cannot be read, so every Place keeps its sheet (open and closed Places: story-map-room.spec.ts).
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms$/, (route) => route.fulfill({ status: 404, json: { error: { code: '404.000.000', message: 'No rooms in this test.' } } }));
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch().catch(() => null);
        if (!response) return;
        await route.fulfill({ response, json: { ...(await response.json()), place: 'The cellar', sittingOut: [], hideUnmet: false } }).catch(() => {});
    });
    await mockPlaces(page, request, storyId, [{ x: 20, y: 25 }, { x: 55, y: 50 }]);

    await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
    const map = canvas(page);
    // Desktop-size canvas in a window: it opens centred on the current Place, with the hint and the locator.
    await expect(page.getByText('Drag the World Map to look around.')).toBeVisible();
    await expect(page.locator('[data-locator]')).toBeVisible();
    const mapWin = map.locator('xpath=..');
    expect(Math.round((await mapWin.boundingBox())!.width)).toBe(328);
    const open = await mapWin.evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }));
    expect(Math.abs(open.left - (0.55 * 640 - 164))).toBeLessThanOrEqual(3);
    expect(Math.abs(open.top - (0.5 * 800 - 290))).toBeLessThanOrEqual(12);
    await expect(map.getByRole('button')).toHaveCount(2);
    await expect(map.getByRole('button', { name: 'The cellar. The story is here.' })).toContainText('The story is here');
    await expect(map.getByRole('button', { name: 'The lamp room', exact: true })).toContainText('The lamp roo…');
    await expect(page.getByRole('heading', { name: 'Not placed yet' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Places not placed yet' }).getByRole('button')).toHaveText([/The jetty/, /The stairs/]);
    // The Characters here are listed under the canvas, not on it.
    await expect(page.getByRole('list', { name: 'In the story here' }).getByRole('button', { name: 'Mira' })).toBeVisible();
    for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        for (const box of await map.getByRole('button').all()) {
            const size = (await box.boundingBox())!;
            expect(size.width).toBeGreaterThanOrEqual(44);
            expect(size.height).toBeGreaterThanOrEqual(44);
        }
    }
    await page.setViewportSize({ width: 360, height: 780 });
    await map.getByRole('button', { name: 'The lamp room', exact: true }).tap();
    await expect(page.getByRole('dialog', { name: 'The lamp room' })).toBeVisible();
    await page.getByRole('dialog', { name: 'The lamp room' }).getByRole('button', { name: 'Close' }).tap();

    // List never changes.
    await page.getByRole('button', { name: 'List', exact: true }).tap();
    await expect(page.getByRole('list', { name: 'Places', exact: true }).locator(':scope > li > button')).toHaveCount(4);
    await page.getByRole('button', { name: 'World Map', exact: true }).tap();

    // Every Place placed: no "Not placed yet".
    await page.unroute(/\/api\/stories\/\d+\/(chats\/\d+\/)?places(\/layout)?$/);
    await mockPlaces(page, request, storyId, [{ x: 10, y: 10 }, { x: 55, y: 50 }, { x: 90, y: 90 }, { x: 0, y: 100 }]);
    await page.reload();
    await expect(canvas(page).getByRole('button')).toHaveCount(4);
    await expect(page.getByRole('heading', { name: 'Not placed yet' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

    // None placed: the step 1 grid, no canvas.
    await page.unroute(/\/api\/stories\/\d+\/(chats\/\d+\/)?places(\/layout)?$/);
    await mockPlaces(page, request, storyId);
    await page.reload();
    await expect(page.getByRole('list', { name: 'Places', exact: true }).locator(':scope > li > button')).toHaveCount(4);
    await expect(canvas(page)).toHaveCount(0);
});
