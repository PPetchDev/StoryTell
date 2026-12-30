import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { tapsCount } from './harness/second-tap';

// The painted World Map (brief 2026-12-30-world-map-brief, section 3). The Story, its Places and the painting's data are real;
// where the Chat has been is answered here, as in world-map.spec.ts: a Judge turn writes that, which a test cannot play.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

const BIG = ['Valcrest', 'Brambleford', 'The Hushwood', "Rin's Lakeside Cottage", 'Mirror Lake'];
const COTTAGE = BIG[3];
const GREEN = 'Brambleford Green';
const BELOW = 'Beneath Mirror Lake';

interface Made {
    storyId: number;
    chatId: number;
    ids: Record<string, number>;
}

/** `more` lie nowhere on the painting; the tea house lies in Brambleford. */
async function makeStory(request: APIRequestContext, more: string[] = []): Promise<Made> {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Silver Fox' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A kingdom.', opening: '@Mira: You came.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    let listed: Array<{ id: number; name: string }> = [];
    for (const name of [...BIG, GREEN, BELOW, ...more]) listed = (await (await request.post(`/api/stories/${storyId}/places`, { data: { name, looks: `${name}, as it looks.` } })).json()).places;
    const ids = Object.fromEntries(listed.map((one) => [one.name, one.id]));
    await request.patch(`/api/stories/${storyId}/places/${ids[GREEN]}`, { data: { insideId: ids.Brambleford } });
    await request.patch(`/api/stories/${storyId}/places/${ids[BELOW]}`, { data: { insideId: ids['Mirror Lake'], hiddenUntilVisited: true } });
    if (ids['The tea house']) await request.patch(`/api/stories/${storyId}/places/${ids['The tea house']}`, { data: { insideId: ids.Brambleford } });
    expect((await request.put(`/api/stories/${storyId}/places/world-map`, { data: { key: 'silver-fox-1' } })).ok()).toBe(true);
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    return { storyId, chatId: (await chat.json()).id as number, ids };
}

/** The Chat's story is at `at.current`, and it has been at `open`. Change `at` for a later answer. */
async function chatAt(page: Page, { ids }: Made, at: { current: string; time?: string }, open: string[]) {
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms$/, (route) => route.fulfill({ json: { currentPlaceId: ids[at.current] ?? null, places: Object.keys(ids).filter((name) => name !== BELOW).map((name) => ({ id: ids[name], open: open.includes(name) })) } }));
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        const answer = await route.fetch().catch(() => null);
        const body = await answer?.json().catch(() => null);
        if (answer && body) await route.fulfill({ response: answer, json: { ...body, place: at.current, timeOfDay: at.time ?? 'noon', sittingOut: [], hideUnmet: false } }).catch(() => {});
    });
}

const mapOf = ({ storyId, chatId }: Made) => `/stories/${storyId}/map?chat=${chatId}`;
const spots = (page: Page) => page.getByRole('list', { name: 'Places on the World Map' });
const plates = (page: Page) => page.locator('[data-plate]');
const nameOf = (one: Locator) => one.evaluate((element) => element.getAttribute('aria-label'));
const said = (page: Page) => page.locator('[data-closed-chip]');

/** The plates touch neither each other nor the window's edge. */
async function platesStandClear(page: Page, allInside: boolean) {
    const [seen, ...plates] = await page.locator('[data-map-window], [data-plate]').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect));
    plates.forEach((plate, i) => {
        if (allInside) expect(plate.left - seen.left >= 7.5 && seen.right - plate.right >= 7.5 && plate.top - seen.top >= 7.5 && seen.bottom - plate.bottom >= 7.5, `plate ${i} clear of the edge`).toBe(true);
        for (const other of plates.slice(i + 1)) expect(plate.left < other.right && other.left < plate.right && plate.top < other.bottom && other.top < plate.bottom, `plate ${i} touches none`).toBe(false);
    });
}

/** What is said of a Place not visited yet stands by the finger, over no name and inside the painting. */
async function nearAndOverNoName(page: Page, tapped: { x: number; y: number; width: number; height: number }) {
    const box = (await said(page).boundingBox())!;
    const [x, y] = [tapped.x + tapped.width / 2, tapped.y + tapped.height / 2];
    expect(Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y), 'near the finger').toBeLessThan(130);
    const seen = (await page.locator('[data-map-window]').boundingBox())!;
    expect(box.x >= seen.x && box.y >= seen.y && box.x + box.width <= seen.x + seen.width && box.y + box.height <= seen.y + seen.height, 'inside the painting').toBe(true);
    for (const plate of await plates(page).all()) {
        const name = (await plate.boundingBox())!;
        expect(box.x < name.x + name.width && name.x < box.x + box.width && box.y < name.y + name.height && name.y < box.y + box.height, 'over no name').toBe(false);
    }
}

test('the first opening shows the painting, whatever was chosen on the Map before it', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, { current: GREEN }, ['Brambleford', GREEN]);
    // As the page before this one kept it.
    await page.addInitScript(() => localStorage.setItem('storytell.mapView', 'list'));
    await page.goto(mapOf(made));
    await expect(plates(page).first()).toBeVisible();
    await expect(page.getByRole('list', { name: 'Places', exact: true })).toHaveCount(0);
});

test('where the story is, what is not visited yet, and one tap in', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, { current: GREEN }, ['Brambleford', GREEN, COTTAGE, 'Mirror Lake']);
    await page.goto(mapOf(made));
    const places = spots(page).locator('a, button');
    await expect(places).toHaveCount(5);
    expect(await Promise.all((await places.all()).map(nameOf))).toEqual([`Brambleford. The story is at ${GREEN}.`, 'Valcrest. Not visited yet.', 'The Hushwood. Not visited yet.', `${COTTAGE}.`, 'Mirror Lake.']);
    await expect(page.locator('[data-story-pin]')).toHaveCount(1);
    expect(await page.locator('[data-mist]').evaluateAll((all) => all.map((one) => Number(one.getAttribute('data-mist'))))).toEqual([made.ids.Valcrest, made.ids['The Hushwood']]);
    await expect(page.locator('body')).not.toContainText('Beneath');
    await expect(page.getByRole('link', { name: /Arrange|Terrain/ })).toHaveCount(0);
    await platesStandClear(page, true);
    expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);

    await tapsCount(page);
    await spots(page).getByRole('button', { name: /^Valcrest/ }).tap({ force: true });
    await expect(said(page)).toHaveText("You haven't been to Valcrest yet.");
    await nearAndOverNoName(page, (await spots(page).getByRole('button', { name: /^Valcrest/ }).boundingBox())!);
    await expect(said(page)).toHaveCount(0, { timeout: 4000 });
    // The ground answers as its name does.
    const ground = (await spots(page).getByRole('link', { name: /^Brambleford/ }).boundingBox())!;
    await page.touchscreen.tap(ground.x + ground.width / 2, ground.y + 20);
    await expect(page).toHaveURL(new RegExp(`/chats/${made.chatId}/map/room/${made.ids.Brambleford}$`));
});

test('the List: the story first, what lies inside under its big Place; the choice is remembered', async ({ page, request }) => {
    const made = await makeStory(request, ['The tea house']);
    await chatAt(page, made, { current: GREEN }, ['Brambleford', GREEN]);
    await page.goto(mapOf(made));
    await expect(plates(page).first()).toBeVisible();
    await tapsCount(page);
    await page.getByRole('button', { name: 'List', exact: true }).tap();
    const list = page.getByRole('list', { name: 'Places', exact: true });
    await expect(list.locator('[title]')).toHaveText(['Brambleford', GREEN, 'The tea house', 'Valcrest', 'The Hushwood', COTTAGE, 'Mirror Lake']);
    await expect(list.getByRole('button', { name: /The story is here/ })).toBeInViewport({ ratio: 1 });
    await expect(list.getByRole('button', { name: `${GREEN}. The story is here. Go in.` })).toBeVisible();
    await expect(spots(page)).toHaveCount(0);
    // Of a closed one, in its own row.
    const row = list.getByRole('listitem').filter({ hasText: 'Valcrest' });
    await row.getByRole('button').tap({ force: true });
    await expect(row).toContainText("You haven't been to Valcrest yet.");
    await page.reload();
    await expect(list).toBeVisible();
    await page.getByRole('button', { name: 'World Map', exact: true }).tap();
    await expect(plates(page).first()).toBeVisible();
});

test('a small phone: it opens on the story, a drag moves it and is no tap, and it stops at its edge', async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const made = await makeStory(request);
    await chatAt(page, made, { current: GREEN }, ['Brambleford', GREEN, COTTAGE, 'Mirror Lake']);
    await page.goto(mapOf(made));
    const plate = plates(page).first();
    await expect(plate).toBeInViewport({ ratio: 1 });
    await platesStandClear(page, false);
    const seen = page.locator('[data-map-window]');
    await expect(seen).toHaveAttribute('data-drags', 'true');
    const before = (await plate.boundingBox())!;
    // Begun on Brambleford itself.
    await page.mouse.move(before.x + 40, before.y + 20);
    await page.mouse.down();
    await page.mouse.move(before.x + 40, before.y + 70, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await plate.boundingBox())!.y - before.y)).toBe(50);
    await expect(page).toHaveURL(/\/map\?chat=/);
    await page.mouse.move(160, 120);
    await page.mouse.down();
    await page.mouse.move(160, 560, { steps: 5 });
    await page.mouse.up();
    const [ground, frame] = [(await page.locator('[data-map-ground]').boundingBox())!, (await seen.boundingBox())!];
    expect(Math.abs(ground.y - frame.y)).toBeLessThan(1);
    await platesStandClear(page, false);
});

test('by keyboard: the story first, a name out of sight comes into view, arrows drag', async ({ page, request }) => {
    await page.setViewportSize({ width: 360, height: 560 });
    const made = await makeStory(request);
    await chatAt(page, made, { current: 'Valcrest' }, ['Valcrest', COTTAGE]);
    await page.goto(mapOf(made));
    await expect(plates(page).first()).toBeVisible();
    const ground = page.locator('[data-map-ground]');
    const top = async () => Math.round((await ground.boundingBox())!.y);
    const start = await top();
    await page.keyboard.press('ArrowDown');
    await expect.poll(top).toBe(start - 60);
    await spots(page).getByRole('link', { name: /^Valcrest/ }).focus();
    const names: string[] = [];
    for (let i = 0; i < 4; i++) {
        await page.keyboard.press('Tab');
        names.push(await page.evaluate(() => document.activeElement!.getAttribute('aria-label')!.split('.')[0]));
        await expect(page.locator(':focus [data-plate]')).toBeInViewport({ ratio: 1 });
        await expect(page.locator(':focus [data-plate]')).toHaveCSS('outline-style', 'solid');
    }
    expect(names).toEqual(['Brambleford', 'The Hushwood', COTTAGE, 'Mirror Lake']);
});

test('beside its List on a wide screen, and in the light of the hour when one comes back to the page', async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await makeStory(request);
    const at = { current: GREEN, time: 'noon' };
    await chatAt(page, made, at, ['Brambleford', GREEN, COTTAGE]);
    const asked: string[] = [];
    page.on('request', (one) => /world-map\/.*\/(day|evening|night)\.webp/.test(one.url()) && asked.push(one.url().split('/').pop()!));
    await page.goto(mapOf(made));
    await expect(plates(page).first()).toBeVisible();
    await expect(page.getByRole('list', { name: 'Places', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveCount(0);
    await platesStandClear(page, true);
    const [painting, list] = [(await page.locator('[data-map-window]').boundingBox())!, (await page.getByRole('list', { name: 'Places', exact: true }).boundingBox())!];
    expect(list.x - painting.x - painting.width, 'no hole between them').toBeLessThan(40);
    expect([...new Set(asked)], 'only the light it needs').toEqual(['day.webp']);
    at.time = 'night';
    at.current = COTTAGE;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('[data-map-light="night"]')).toHaveCSS('opacity', '1');
    await expect(page.locator('[data-map-light="day"]')).toHaveCount(0);
    await expect(spots(page).locator('[data-spot]').first()).toHaveAttribute('aria-label', `${COTTAGE}. The story is here.`);
});

test('without a Chat: no mist, no pin, a sheet on a tap; and nothing of a hidden Place', async ({ page, request }) => {
    const made = await makeStory(request);
    await page.goto(`/stories/${made.storyId}/map`);
    await expect(spots(page).getByRole('button')).toHaveCount(5);
    await expect(page.locator('[data-mist], [data-story-pin]')).toHaveCount(0);
    // One line at the foot: the way to the latest Chat, else that there is none.
    await expect(page.getByRole('link', { name: 'Open the World Map of your latest Chat.' })).toHaveAttribute('href', mapOf(made));
    await expect(page.getByText('Start a Chat to see who is here.')).toHaveCount(0);
    await platesStandClear(page, true);
    await request.delete(`/api/stories/${made.storyId}/chats/${made.chatId}`);
    await page.reload();
    await expect(page.locator('[data-world-map]')).toContainText('Start a Chat to see who is here.');
    await expect(page.locator('body')).not.toContainText('Beneath');
    await tapsCount(page);
    await spots(page).getByRole('button', { name: 'The Hushwood.' }).tap();
    await expect(page.getByRole('dialog')).toContainText('The Hushwood, as it looks.');
});

test('a story met on the way and a big Place without a spot are said at the foot', async ({ page, request }) => {
    const made = await makeStory(request, ['The salt road']);
    await chatAt(page, made, { current: 'The old mill' }, ['Brambleford']);
    await page.goto(mapOf(made));
    await expect(spots(page).locator('[data-spot]')).toHaveCount(5);
    await expect(page.locator('[data-story-pin]')).toHaveCount(0);
    await expect(page.getByText('The story is at The old mill')).toBeVisible();
    await expect(page.getByText('Met on the way')).toBeVisible();
    await tapsCount(page);
    await page.getByRole('button', { name: '1 more Place in the List' }).tap();
    await expect(page.getByRole('list', { name: 'Places', exact: true })).toContainText('The salt road');
});

test('a painting that does not load gives the List, and Try again brings it', async ({ page, request }) => {
    const made = await makeStory(request);
    await chatAt(page, made, { current: GREEN }, ['Brambleford', GREEN]);
    let broken = true;
    await page.route('**/room/world-map/**/day.webp', (route) => (broken ? route.abort() : route.continue()));
    await page.goto(mapOf(made));
    await expect(page.getByText("Couldn't load the World Map picture.")).toBeVisible();
    await expect(page.getByRole('list', { name: 'Places', exact: true })).toBeVisible();
    broken = false;
    await tapsCount(page);
    await page.getByRole('button', { name: 'Try again' }).tap();
    await expect(plates(page).first()).toBeVisible();
});

test('reduced motion: nothing moves', async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const made = await makeStory(request);
    await chatAt(page, made, { current: GREEN }, ['Brambleford', GREEN]);
    await page.goto(mapOf(made));
    await expect(plates(page).first()).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running').length)).toBe(0);
});
