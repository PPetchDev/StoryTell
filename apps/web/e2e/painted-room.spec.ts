import { APIRequestContext, expect, Page, test } from '@playwright/test';
import sharp from 'sharp';

import { fliesNow, FLIES_STAND_AT } from '../lib/painted-moves';
import type { PaintedRoomData } from '../lib/painted-room';

// The painted Room (brief 2026-12-29-valcrest-painted-room-brief). The Story, its Places, the Chat, the painted Room's key and
// its data are real; the Chat's own rooms are answered here in the API's shape, as in story-map-room.spec.ts: which Places a
// Chat has been at is written by a Judge turn, which a test cannot play. What the walking and the drawing order do by
// themselves is in unit/painted-room.test.ts and unit/painted-town.test.ts.
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
test.use(PHONE);
// The test browser draws WebGL without a graphics card, a few frames a second.
test.slow();

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

const NAMES = { valcrest: 'Valcrest', cathedral: 'The Cathedral of Saint Lumen', guild: 'Valcrest Guild Headquarters', 'east-road': 'Brambleford' } as const;
type Key = keyof typeof NAMES;

interface Made {
    storyId: number;
    chatId: number;
    places: Record<Key, number>;
    nara: number;
}

/** A Story with Valcrest and three of the four Places its doors lead to: the Opal Palace is not in it. */
async function makeStory(request: APIRequestContext): Promise<Made> {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The capital' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A kingdom of white stone.', opening: '@Nara: There you are.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Rin', description: 'A traveller.' } });
    const added = await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Nara', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const nara = (await added.json()).characters.find((one: { name: string }) => one.name === 'Nara').id as number;
    let listed: Array<{ id: number; name: string }> = [];
    for (const name of Object.values(NAMES)) listed = (await (await request.post(`/api/stories/${storyId}/places`, { data: { name, looks: 'A place.' } })).json()).places;
    const places = Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [key, listed.find((one) => one.name === name)!.id])) as Made['places'];
    const set = await request.put(`/api/stories/${storyId}/places/${places.valcrest}/painted-room`, { data: { key: 'valcrest-2' } });
    expect(set.ok()).toBe(true);
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    return { storyId, chatId: (await chat.json()).id as number, places, nara };
}

interface Saved {
    owner: { col: number; row: number };
    characters: Array<{ characterId: number; col: number; row: number }>;
}
interface Room {
    owner?: [number, number] | null;
    time?: string | null;
    open?: Key[];
    current?: Key;
    nara?: [number, number] | null;
    saves?: Saved[];
}

async function rooms(page: Page, made: Made, room: Room = {}) {
    const open = room.open ?? ['cathedral'];
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms(\/.*)?$/, async (route) => {
        const tail = new URL(route.request().url()).pathname.split('/rooms')[1];
        const currentPlaceId = made.places[room.current ?? 'valcrest'];
        if (!tail) return route.fulfill({ json: { currentPlaceId, places: Object.entries(made.places).map(([key, id]) => ({ id, open: key === 'valcrest' || open.includes(key as Key) })) } });
        if (tail.endsWith('/state')) room.saves?.push(route.request().postDataJSON() as Saved);
        const placeId = Number(tail.split('/')[1]);
        const [key, name] = Object.entries(NAMES).find(([one]) => made.places[one as Key] === placeId)!;
        const place = { id: placeId, name, floor: 'stone', x: null, y: null };
        // The Cathedral has a grid Room.
        if (key !== 'valcrest') {
            return route.fulfill({ json: { place, room: { pieces: [{ piece: 'barrel', col: 3, row: 3, w: 1, h: 1 }], doors: [{ col: 6, row: 17, w: 2, h: 1, toPlaceId: made.places.valcrest }] }, currentPlaceId, owner: null, characters: [] } });
        }
        const [col, row] = room.owner ?? [null, null];
        return route.fulfill({
            json: {
                place,
                room: null,
                currentPlaceId,
                owner: col === null ? null : { col, row },
                characters: room.nara === undefined ? [] : [{ characterId: made.nara, name: 'Nara', col: room.nara?.[0] ?? null, row: room.nara?.[1] ?? null }],
                kind: 'painted',
                painted: {
                    key: 'valcrest-2',
                    timeOfDay: room.time ?? null,
                    doors: (['cathedral', 'guild', 'north-street', 'east-road'] as const).map((door) => ({ key: door, toPlaceId: door === 'north-street' ? null : made.places[door], open: open.includes(door as Key) })),
                },
            },
        });
    });
}

const href = (made: Made, place: Key = 'valcrest') => `/stories/${made.storyId}/chats/${made.chatId}/map/room/${made.places[place]}`;
const picture = (page: Page) => page.getByRole('application', { name: 'Valcrest', exact: true });
const listButton = (page: Page) => page.getByRole('button', { name: 'In this Place' });
const label = (page: Page) => page.locator('[data-label]');
const talk = (page: Page) => page.getByRole('dialog');
const ready = (page: Page) => expect(listButton(page)).toBeVisible({ timeout: 60_000 });
const tileOf = async (page: Page) => (await picture(page).getAttribute('data-tile'))!.split(',').map(Number);

/** Where a spot of the town is on the screen while the camera stands still over the owner: 52 px above their feet. */
async function pointOf(page: Page, spot: [number, number], up = 0) {
    const [col, row] = await tileOf(page);
    const box = (await picture(page).boundingBox())!;
    const zoom = Math.max(box.width < 700 ? 1 : 1.05, box.width / 2460, box.height / 1980, Math.min(1.7, box.height / 800));
    const at = ([c, r]: [number, number]) => ({ x: (c - r) * 24, y: (c + r) * 12 });
    const [from, to] = [at([col, row]), at(spot)];
    return { x: box.x + box.width / 2 + (to.x - from.x) * zoom, y: box.y + box.height / 2 + (to.y - from.y + 52 - up) * zoom };
}

test('on a phone it fills the screen: the bars lie on top, nothing scrolls, a tap walks, and the spot is remembered as half tiles', async ({ page, request }) => {
    const made = await makeStory(request);
    const saves: Saved[] = [];
    await rooms(page, made, { owner: [16, 14], nara: null, saves });
    // Nobody walks into the tap: it would talk to them.
    await changed(page, 'valcrest-2', (data) => {
        data.townspeople.walkers = [];
    });
    await page.goto(href(made));
    await ready(page);

    await expect(page.getByRole('heading', { name: 'Valcrest', level: 1 })).toBeVisible();
    await expect(page.getByText('The story is here.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to the World Map' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    // Nara had no spot, so one is found near the owner and kept.
    await expect.poll(() => saves.length).toBeGreaterThan(0);
    expect(Math.hypot(saves[0].characters[0].col - 16, saves[0].characters[0].row - 14)).toBeLessThanOrEqual(8.5);

    for (const [width, height] of [[390, 844], [320, 568], [360, 800]]) {
        await page.setViewportSize({ width, height });
        expect(await picture(page).boundingBox()).toEqual({ x: 0, y: 0, width, height });
        expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
        const boxes = await Promise.all([page.getByRole('heading', { level: 1 }), listButton(page), page.locator('[data-dpad]'), page.locator('[data-hint]')].map(async (one) => (await one.boundingBox())!));
        for (const box of boxes) {
            expect(box.x).toBeGreaterThanOrEqual(12);
            expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
        }
        const [title, list, pad, hint] = boxes;
        expect(title.x + title.width).toBeLessThan(list.x);
        expect(hint.x + hint.width).toBeLessThan(pad.x);
        for (const key of await page.locator('[data-dpad] button').all()) expect((await key.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
    // Nara strolls about there, and a tap on her would talk to her: the tap is in the same Room without her.
    await rooms(page, made, { owner: [16, 14], saves });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await ready(page);
    await page.waitForTimeout(500);

    saves.length = 0;
    const to = await pointOf(page, [16, 18]);
    await page.touchscreen.tap(to.x, to.y);
    await expect(picture(page)).toHaveAttribute('data-tile', '16,18', { timeout: 30_000 });
    await expect(page.locator('[data-hint]')).toBeHidden();
    await expect.poll(() => saves.at(-1)?.owner).toEqual({ col: 16, row: 18 });
});

test('the pad: a short tap is one tile along its arrow, held it goes on, and the river stops the owner', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [12, 34] });
    await page.goto(href(made));
    await ready(page);
    await page.getByRole('button', { name: 'Walk up and right' }).tap();
    await expect(picture(page)).toHaveAttribute('data-tile', '12,33', { timeout: 30_000 });
    const down = (await page.getByRole('button', { name: 'Walk down and left' }).boundingBox())!;
    await page.mouse.move(down.x + 20, down.y + 20);
    await page.mouse.down();
    // The quay ends at row 35: the rail and then the water.
    await expect.poll(async () => (await tileOf(page))[1], { timeout: 30_000 }).toBeGreaterThanOrEqual(35);
    await page.waitForTimeout(1500);
    await page.mouse.up();
    expect(await tileOf(page)).toEqual([12, 35]);
});

test('a label by the fountain: tapped, it is used; the talk box takes the pad away and gives it back; coins are counted', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [17, 13], time: 'dawn' });
    await page.goto(href(made));
    await ready(page);
    await expect(label(page)).toHaveText(/Toss a coin$/);
    await expect(label(page).locator('kbd'), 'no key cap without a keyboard').toBeHidden();
    const box = (await label(page).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(382);

    await label(page).tap();
    await expect(talk(page)).toHaveAccessibleName('The Lantern Fountain');
    await expect(talk(page)).toContainText('You toss a coin.');
    await expect(page.locator('[data-dpad]')).toBeHidden();
    await expect(label(page)).toBeHidden();
    const before = await tileOf(page);
    // A tap on the picture only closes.
    await page.touchscreen.tap(100, 400);
    await expect(talk(page)).toBeHidden();
    await page.waitForTimeout(800);
    expect(await tileOf(page)).toEqual(before);
    await expect(page.locator('[data-dpad]')).toBeVisible();
    await label(page).tap();
    await expect(talk(page)).toContainText('Coin number 2.');
});

test('doors: an open one leads on and back to its step; a closed one says so; one to a Place that is not in the Story is only wall', async ({ page, request }) => {
    const made = await makeStory(request);
    const saves: Saved[] = [];
    await rooms(page, made, { owner: [4, 12], open: ['cathedral'], saves });
    await page.goto(href(made));
    await ready(page);
    // A tap on the painted door itself, over the heads of whoever stands there, walks to its step first.
    const door = await pointOf(page, [1.9, 12], 130);
    await page.touchscreen.tap(door.x, door.y);
    await expect(page.getByText(`You walk into ${NAMES.cathedral}`).first()).toBeAttached();
    await expect(page.getByRole('application', { name: NAMES.cathedral, exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('navigation', { name: 'Main' }), 'a grid Room keeps the bar').toBeVisible();
    expect(saves.map((one) => one.owner), 'remembered on the step').toContainEqual({ col: 2, row: 13 });

    await page.goto(`${href(made)}?from=${made.places.cathedral}`);
    await ready(page);
    await expect(picture(page)).toHaveAttribute('data-tile', '2,13');
    await expect(picture(page)).toHaveAttribute('data-facing', 'se');
    await expect(page).toHaveURL(new RegExp(`${href(made)}$`));

    await listButton(page).tap();
    const list = page.getByRole('dialog', { name: 'In this Place' });
    await expect(list.getByRole('region', { name: 'Ways out' }).getByRole('button')).toHaveText([NAMES.cathedral, `${NAMES.guild}Not visited yet`, `${NAMES['east-road']}Not visited yet`]);
    await expect(list.getByText('The Opal Palace')).toHaveCount(0);
    await list.getByRole('button', { name: NAMES.guild }).tap();
    await expect(list).toBeHidden();
    await expect(talk(page)).toHaveAccessibleName(NAMES.guild, { timeout: 60_000 });
    await expect(talk(page)).toContainText("You haven't been there yet.");
    await talk(page).getByRole('button', { name: 'Close' }).tap();
    await expect(label(page)).toHaveText(new RegExp(`${NAMES.guild} \\(closed\\)$`));
});

test('In this room reaches everything: 16 things and 13 townspeople; a row walks there and uses it; a Character with no spot of their own is talked to as well', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [20, 24], nara: [18, 26] });
    await page.goto(href(made));
    await ready(page);
    await listButton(page).tap();
    const list = page.getByRole('dialog', { name: 'In this Place' });
    await expect(list.getByText('Nara', { exact: true })).toBeVisible();
    await expect(list.getByRole('region', { name: 'Things to use' }).getByRole('button')).toHaveCount(16);
    await expect(list.getByRole('region', { name: 'Townspeople' }).getByRole('listitem')).toHaveCount(13);
    await list.getByRole('button', { name: 'Signpost' }).tap();
    await expect(talk(page)).toHaveAccessibleName('Signpost', { timeout: 60_000 });
    await talk(page).getByRole('button', { name: 'Close' }).tap();
    await expect(picture(page)).toBeFocused();
    await listButton(page).tap();
    await list.getByRole('button', { name: 'Talk to Nara' }).tap();
    await expect(talk(page)).toHaveAccessibleName('Nara', { timeout: 60_000 });
    await expect(talk(page)).toContainText('Nara answers in the Chat, where the story is told.');
});

/** Where the owner is drawn: their feet and their head, at the edge of the town as well, where the camera stops before them. */
async function ownerBox(page: Page) {
    const [col, row] = await tileOf(page);
    const box = (await picture(page).boundingBox())!;
    const zoom = Math.max(box.width < 700 ? 1 : 1.05, box.width / 2460, box.height / 1980, Math.min(1.7, box.height / 800));
    const [x, y, halfWidth, halfHeight] = [(col - row) * 24, (col + row) * 12, box.width / zoom / 2, box.height / zoom / 2];
    const cameraX = Math.min(Math.max(x, -1180 + halfWidth + 4), 1300 - halfWidth - 4);
    const cameraY = Math.min(Math.max(y - 52, -600 + halfHeight + 4), 1400 - halfHeight - 4);
    const [atX, atY] = [box.x + box.width / 2 + (x - cameraX) * zoom, box.y + box.height / 2 + (y - cameraY) * zoom];
    return { left: atX - 14 * zoom, right: atX + 14 * zoom, top: atY - 62 * zoom, bottom: Math.min(atY, box.y + box.height) };
}
const clearOf = (one: { x: number; y: number; width: number; height: number }, owner: { left: number; right: number; top: number; bottom: number }) =>
    one.x + one.width <= owner.left || one.x >= owner.right || one.y + one.height <= owner.top || one.y >= owner.bottom;

for (const { name, size } of [{ name: 'a phone', size: { width: 390, height: 844 } }, { name: 'a small phone', size: { width: 320, height: 568 } }, { name: 'a desk', size: { width: 1440, height: 900 } }]) {
    test(`at the lower edge of the quay, on ${name}: neither the hint nor the talk box lies over the owner`, async ({ page, request }) => {
        await page.setViewportSize(size);
        // Townspeople stay where they are.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const made = await makeStory(request);
        await rooms(page, made, { owner: [61.5, 50.5] });
        await page.goto(href(made));
        await ready(page);
        const hint = page.locator('[data-hint]');
        const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
        if (size.width < 700) await expect.poll(async () => (await hint.boundingBox())!.y).toBeLessThan(200);
        expect(clearOf((await hint.boundingBox())!, await ownerBox(page))).toBe(true);
        expect((await hint.boundingBox())!.y).toBeGreaterThan(title.y + title.height);
        await listButton(page).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Marta' }).click();
        await expect(talk(page)).toHaveAccessibleName('Marta');
        const box = (await talk(page).boundingBox())!;
        expect(clearOf(box, await ownerBox(page))).toBe(true);
        expect(box.y).toBeGreaterThan(title.y + title.height);
        // Anywhere else it is at the bottom.
        await talk(page).getByRole('button', { name: 'Close' }).click();
        await listButton(page).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Signpost' }).click();
        await expect(talk(page)).toHaveAccessibleName('Signpost');
        const usual = (await talk(page).boundingBox())!;
        expect(usual.y + usual.height).toBeGreaterThan(size.height - 40);
    });
}

test('in the light theme what lies on the picture looks as in the dark one, and only the sheet is light', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [17, 13], time: 'dawn' });
    const looks = async () => {
        const of = (selector: string) => page.locator(selector).first().evaluate((element) => ({ colour: getComputedStyle(element).color, face: getComputedStyle(element, '::before').borderImageSource, under: getComputedStyle(element, '::before').backgroundColor }));
        const pad = await of('[data-dpad] button');
        await label(page).tap();
        const close = await of('[data-talk] button');
        await talk(page).getByRole('button', { name: 'Close' }).tap();
        await page.route(/background\.webp/, (route) => route.abort());
        await page.reload();
        await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 30_000 });
        const [again, back] = [await of('[role="alert"] button'), await of('[role="alert"] a.button')];
        await page.unroute(/background\.webp/);
        return { pad, close, again, back };
    };
    await page.goto(href(made));
    await ready(page);
    const dark = await looks();
    await page.evaluate(() => localStorage.setItem('storytell.theme', 'light'));
    await page.reload();
    await ready(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await looks()).toEqual(dark);
    await page.reload();
    await ready(page);
    await listButton(page).tap();
    const row = page.getByRole('dialog', { name: 'In this Place' }).getByRole('button', { name: 'Signpost' });
    expect(await row.evaluate((element) => getComputedStyle(element).color)).not.toBe(dark.pad.colour);
});

test.describe('on a desk', () => {
    test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false });

    test('the keyboard alone: walk, E uses, a walking key closes, and typing elsewhere never walks', async ({ page, request }) => {
        const made = await makeStory(request);
        await rooms(page, made, { owner: [17, 13], time: 'dawn', current: 'guild' });
        await page.goto(href(made));
        await ready(page);
        const box = (await picture(page).boundingBox())!;
        expect([box.x, box.y, box.width, box.height]).toEqual([104, 0, 1336, 900]);
        await expect(page.getByText(`The story is at ${NAMES.guild}.`)).toBeVisible();
        await expect(picture(page)).toBeFocused();
        await expect(label(page).locator('kbd')).toBeVisible();
        await page.keyboard.press('e');
        await expect(talk(page)).toHaveAccessibleName('The Lantern Fountain');
        await expect(talk(page).getByRole('button', { name: 'Close' })).toBeFocused();
        await page.keyboard.press('e');
        await expect(talk(page)).toBeHidden();
        await page.keyboard.press('e');
        await page.keyboard.press('Escape');
        await expect(talk(page)).toBeHidden();
        await page.keyboard.press('e');
        await page.keyboard.press('ArrowLeft');
        await expect(talk(page)).toBeHidden();
        await expect(picture(page)).toBeFocused();

        await page.keyboard.down('s');
        await expect.poll(async () => (await tileOf(page)).reduce((sum, one) => sum + one), { timeout: 30_000 }).toBeGreaterThan(33);
        await page.keyboard.up('s');
        await page.waitForTimeout(400);
        const stands = await tileOf(page);
        // Close, the way to the story, In this Place, the picture, its label, the pad.
        await page.getByRole('link', { name: 'Close' }).focus();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: `The story is at ${NAMES.guild}.` })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(listButton(page)).toBeFocused();
        await page.keyboard.down('d');
        await page.waitForTimeout(700);
        await page.keyboard.up('d');
        expect(await tileOf(page)).toEqual(stands);
        await page.keyboard.press('Tab');
        await expect(picture(page)).toBeFocused();
    });

    test('the owner looks where they go: down is towards us, up away, left and right to the side, and no way back and forth', async ({ page, request }) => {
        const made = await makeStory(request);
        await rooms(page, made, { owner: [20, 26] });
        await page.goto(href(made));
        await ready(page);
        for (const [keys, face] of [[['ArrowDown'], 's'], [['ArrowUp'], 'n'], [['ArrowLeft'], 'w'], [['ArrowRight'], 'e'], [['ArrowDown', 'ArrowRight'], 'se'], [['ArrowUp', 'ArrowLeft'], 'nw'], [['ArrowDown', 'ArrowLeft'], 'sw'], [['ArrowUp', 'ArrowRight'], 'ne']] as const) {
            for (const key of keys) await page.keyboard.down(key);
            await expect(picture(page), keys.join(' and ')).toHaveAttribute('data-facing', face);
            const seen = await page.evaluate(async () => {
                const out = new Set<string>();
                for (let i = 0; i < 20; i++) {
                    out.add(document.querySelector<HTMLElement>('[role=application]')!.dataset.facing!);
                    await new Promise((resolve) => setTimeout(resolve, 20));
                }
                return [...out];
            });
            expect(seen).toEqual([face]);
            for (const key of keys) await page.keyboard.up(key);
        }
    });

    test('a Thai keyboard: the keys of E and WASD work by where they are, whatever they type', async ({ page, request }) => {
        const made = await makeStory(request);
        await rooms(page, made, { owner: [17, 13], time: 'dawn' });
        await page.goto(href(made));
        await ready(page);
        await expect(picture(page)).toBeFocused();
        const keys = await page.context().newCDPSession(page);
        const down = (key: string, code: string) => keys.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: key });
        const up = (key: string, code: string) => keys.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
        await down('ำ', 'KeyE');
        await up('ำ', 'KeyE');
        await expect(talk(page)).toHaveAccessibleName('The Lantern Fountain');
        await down('ำ', 'KeyE');
        await up('ำ', 'KeyE');
        await expect(talk(page)).toBeHidden();
        // Each way on the screen, and the key let go under the other layout stops the owner as well.
        for (const [thai, code, latin, across, along] of [['ฟ', 'KeyA', 'a', -1, 0], ['ก', 'KeyD', 'd', 1, 0], ['ห', 'KeyS', 's', 0, 1], ['ไ', 'KeyW', 'w', 0, -1]] as const) {
            const [col, row] = await tileOf(page);
            const moved = async () => {
                const [c, r] = await tileOf(page);
                return across * (c - r - col + row) + along * (c + r - col - row);
            };
            await down(thai, code);
            await expect.poll(moved, { message: code, timeout: 30_000 }).toBeGreaterThan(1);
            await up(latin, code);
            await page.waitForTimeout(400);
            const stands = await tileOf(page);
            await page.waitForTimeout(500);
            expect(await tileOf(page), `${code} is up`).toEqual(stands);
        }
    });

    test('a click beside the way walks round the fountain, never into it', async ({ page, request }) => {
        const made = await makeStory(request);
        await rooms(page, made, { owner: [16, 12] });
        await page.goto(href(made));
        await ready(page);
        await page.waitForTimeout(300);
        const over = await pointOf(page, [24.5, 12.5]);
        await page.mouse.click(over.x, over.y);
        // A busy computer walks him slowly.
        for (const until = Date.now() + 40_000; Date.now() < until; ) {
            const [col, row] = await tileOf(page);
            expect(Math.abs(col - 20) < 2.3 && Math.abs(row - 12) < 2.3, `${col},${row}`).toBe(false);
            if (col >= 24) break;
            await page.waitForTimeout(50);
        }
        expect((await tileOf(page))[0]).toBeGreaterThanOrEqual(24);
    });

    test('the light follows the Time of day, and moves on when the story has while the Room is open', async ({ page, request }) => {
        const made = await makeStory(request);
        const room: Room = { owner: [20, 24] };
        await rooms(page, made, room);
        const light = page.locator('[data-painted-room]');
        for (const [time, want] of [['dawn', 'evening'], ['morning', 'day'], ['noon', 'day'], ['afternoon', 'day'], ['evening', 'evening'], ['night', 'night'], [null, 'evening']] as const) {
            room.time = time;
            await page.goto(href(made));
            await expect(light, String(time)).toHaveAttribute('data-light', want, { timeout: 30_000 });
        }
        await ready(page);
        room.time = 'night';
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(light).toHaveAttribute('data-light', 'night');
    });

    test('reduced motion: nothing moves by itself, a click puts the owner there and a key moves one tile', async ({ page, request }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const made = await makeStory(request);
        await rooms(page, made, { owner: [16, 14], nara: [14, 16] });
        await page.goto(href(made));
        await ready(page);
        // Until the townspeople with a picture of their own are there.
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(1000);
        // This slow browser leaves out one extra after another: that is no movement, and it is looked at again.
        for (let without: string | null = null, same = false, tries = 0; !same; tries++) {
            without = await picture(page).getAttribute('data-without');
            const still = await page.screenshot();
            await page.waitForTimeout(2500);
            same = (await page.screenshot()).equals(still);
            if (!same && (tries > 8 || (await picture(page).getAttribute('data-without')) === without)) expect(same, 'two pictures 2.5 s apart').toBe(true);
        }
        await page.keyboard.press('ArrowDown');
        await expect(picture(page)).toHaveAttribute('data-tile', '17,15');
        const to = await pointOf(page, [18, 20]);
        await page.mouse.click(to.x, to.y);
        await expect(picture(page)).toHaveAttribute('data-tile', '18,20', { timeout: 1500 });
    });
});

// One test each: the Room opens four times in each, and with several shards at once eight times took longer than a test may.
for (const motion of ['no-preference', 'reduce'] as const) test(`the town lives: water, leaves and smoke ${motion === 'reduce' ? 'stand still with reduced motion' : 'move by themselves'}`, async ({ page, request }) => {
    const made = await makeStory(request);
    const room: Room = {};
    await rooms(page, made, room);
    /** How many of a picture's small squares differ a second later. */
    const moves = async (at: { x: number; y: number }, size: number, still: boolean): Promise<number> => {
        const clip = { x: at.x - size / 2, y: at.y - size / 2, width: size, height: size };
        const without = await picture(page).getAttribute('data-without');
        const before = await page.screenshot({ clip });
        await page.waitForTimeout(1000);
        const after = await page.screenshot({ clip });
        // This slow browser leaves out one extra after another, a lamp's streak on the river first: that is no movement.
        if (still && (await picture(page).getAttribute('data-without')) !== without) return moves(at, size, still);
        return page.evaluate(
            async (shots) => {
                const [a, b] = await Promise.all(
                    shots.map(async (shot) => {
                        const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob());
                        const canvas = document.createElement('canvas');
                        canvas.width = picture.width;
                        canvas.height = picture.height;
                        const pen = canvas.getContext('2d')!;
                        pen.drawImage(picture, 0, 0);
                        return pen.getImageData(0, 0, picture.width, picture.height).data;
                    }),
                );
                return a.filter((value, i) => Math.abs(value - b[i]) > 6).length / a.length;
            },
            [before, after].map((shot) => shot.toString('base64')),
        );
    };
    // What to look at from where, in tiles and px above: the fountain, a lime's crown, the river, a chimney's smoke.
    const looks: Array<[string, [number, number], [number, number], number, number]> = [
        ['fountain', [23.5, 17], [20, 12], 45, 80],
        ['leaves', [30, 24], [31.6, 29.6], 130, 90],
        ['river', [21, 37], [28, 39], 0, 60],
        // Over a roof: the chimney is at 676.7, 834.5 of the drawing.
        ['smoke', [40, 10], [48.9, 20.7], 40, 60],
    ];
    await page.emulateMedia({ reducedMotion: motion });
    for (const [name, owner, spot, up, size] of looks) {
        room.owner = owner;
        await page.goto(href(made));
        await ready(page);
        await page.waitForTimeout(500);
        const share = await moves(await pointOf(page, spot, up), size, motion === 'reduce');
        if (motion === 'reduce') expect(share, `${name} with reduced motion`).toBe(0);
        else expect(share, name).toBeGreaterThan(0.02);
    }
});

test('a lamp by the river throws warm light on it at night, sways there, and none by day', async ({ page, request }) => {
    const made = await makeStory(request);
    const room: Room = { owner: [20, 38] };
    await rooms(page, made, room);
    /**
     * Of the water right over the lamp at 31, 44.4, under the far wall: how much is warm, and whether it looks the same half a
     * second later. Read from the drawing itself: this browser draws without a graphics card, and between two pictures of the
     * page the Room may leave the lamps in the river out.
     */
    const water = async () => {
        const { x, y } = await pointOf(page, [31, 44.4], 129);
        return page.evaluate(
            async ([x, y]) => {
                const drawing = document.querySelector('canvas')!;
                const pen = Object.assign(document.createElement('canvas'), { width: 34, height: 14 }).getContext('2d', { willReadFrequently: true })!;
                const { left, top, width } = drawing.getBoundingClientRect();
                const scale = drawing.width / width;
                // Right after the Room has drawn a frame; before and after that its canvas may be empty.
                const frame = () =>
                    new Promise<number[]>((done) =>
                        requestAnimationFrame(() => {
                            pen.drawImage(drawing, (x - 24 - left) * scale, (y - 7 - top) * scale, 34 * scale, 14 * scale, 0, 0, 34, 14);
                            done([...pen.getImageData(0, 0, 34, 14).data]);
                        }),
                    );
                const first = await frame();
                await new Promise((done) => setTimeout(done, 500));
                const second = await frame();
                const warm = first.filter((red, i) => i % 4 === 0 && red > first[i + 2] + 25).length / (first.length / 4);
                return { warm, same: first.every((value, i) => value === second[i]) };
            },
            [x, y],
        );
    };
    const open = async (time: string, motion: 'no-preference' | 'reduce') => {
        room.time = time;
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto(href(made));
        await ready(page);
    };
    await open('noon', 'no-preference');
    expect((await water()).warm, 'by day').toBeLessThan(0.01);
    // Drawn without a graphics card the Room is slow, and the lamps in the river are the first it leaves out: look at once.
    for (const [motion, stands] of [['no-preference', false], ['reduce', true]] as const) {
        await expect(async () => {
            await open('night', motion);
            const { warm, same } = await water();
            expect(warm, `at night, ${motion}`).toBeGreaterThan(0.05);
            expect(same, stands ? 'it stands' : 'it sways').toBe(stands);
        }).toPass({ timeout: 60_000 });
    }
});

test('at night a name with nobody outside is greyed in the list, and says why', async ({ page, request }) => {
    // Everybody stands where their night puts them.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const made = await makeStory(request);
    await rooms(page, made, { owner: [20, 24], time: 'night' });
    await page.goto(href(made));
    await ready(page);
    await listButton(page).tap();
    const people = page.getByRole('dialog', { name: 'In this Place' }).getByRole('region', { name: 'Townspeople' });
    await expect(people.getByRole('listitem')).toHaveCount(13);
    await expect(people.getByRole('listitem').filter({ hasText: 'Elsbeth' })).toHaveText('ElsbethNot outside right now.');
    await expect(people.getByRole('button', { name: 'Elsbeth' })).toHaveCount(0);
    await people.getByRole('button', { name: 'City guard' }).tap();
    await expect(talk(page)).toHaveAccessibleName('City guard');
});

test('what fails to come: the failed screen, and Try again asks only for what is missing; without the glow or the sprite it opens', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [20, 24] });
    const asked: string[] = [];
    let broken = true;
    await page.route(/\/room\/painted\/|\/api\/painted-rooms\//, (route) => {
        asked.push(new URL(route.request().url()).pathname.split('/').pop()!);
        return broken && /background/.test(route.request().url()) ? route.abort() : route.fallback();
    });
    await page.goto(href(made));
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't open this Place." })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: 'Back to the World Map' })).toHaveCount(2);
    await expect(page.locator('[data-dpad]')).toHaveCount(0);
    // The others go on coming behind the failed screen.
    await page.waitForTimeout(1500);
    asked.length = 0;
    broken = false;
    await page.getByRole('button', { name: 'Try again' }).tap();
    await ready(page);
    expect(asked.filter((one) => one !== 'opening-2.webp')).toEqual(['background.webp']);

    await page.route(/glow\.webp|water\.webp|fountain\.webp|\/room\/owner\//, (route) => route.abort());
    await page.reload();
    await ready(page);
});

/** Somebody's own picture as the kit makes it, all in one colour: every drawing is the same block. */
async function sheetOf(look: string, colour: string, height = 128) {
    const names = ['s', 'se', 'e', 'ne', 'n'].flatMap((way) => [`${look}_stand_${way}`, ...Array.from({ length: 8 }, (_, k) => `${look}_walk_${way}_${k}`)]);
    const block = await sharp({ create: { width: 40, height: 104, channels: 4, background: colour } }).png().toBuffer();
    const picture = await sharp({ create: { width: 64, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: block, left: 12, top: 12 }]).webp({ lossless: true }).toBuffer();
    return { picture, atlas: { who: look, width: 64, height: 128, rects: Object.fromEntries(names.map((name) => [name, [12, 12, 40, 104, 20, 102, 0.6]])) } };
}

/** How much of the drawing is in that colour. */
async function magenta(page: Page) {
    const { data, info } = await sharp(await page.locator('canvas').first().screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let seen = 0;
    for (let i = 0; i < data.length; i += info.channels) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] > 150) seen++;
    return seen;
}

test('a main Character is a letter until the picture of her own has come after the Room, then herself; one file, and the letter for good without it', async ({ page, request }) => {
    const made = await makeStory(request);
    const answer = (name: string, characterId: number, col: number) => ({ characterId, name, col, row: 24 });
    await rooms(page, made, { owner: [20, 24] });
    await page.route(/\/rooms\/\d+$/, (route) =>
        route.fulfill({
            json: {
                place: { id: made.places.valcrest, name: NAMES.valcrest, floor: 'stone', x: null, y: null },
                room: null,
                currentPlaceId: made.places.valcrest,
                owner: { col: 20, row: 24 },
                characters: [answer('Nara', made.nara, 18), answer('Juniper "June" Verdane', made.nara + 1, 22)],
                kind: 'painted',
                painted: { key: 'valcrest-2', timeOfDay: null, doors: [] },
            },
        }),
    );
    // Only she is in that colour, and nobody walks past her.
    await changed(page, 'valcrest-2', (data) => {
        data.townspeople.walkers = [];
        delete data.townspeople.sheets;
    });
    const sheet = await sheetOf('june', '#ff00ff');
    let come = () => {};
    let held = new Promise<void>((go) => (come = go));
    let gone = false;
    const asked: string[] = [];
    await page.route(/\/room\/people\//, async (route) => {
        const file = new URL(route.request().url()).pathname.split('/').pop()!;
        // The Room is open before anybody asks for her.
        asked.push(`${file} ${await listButton(page).isVisible()}`);
        if (gone) return route.fulfill({ status: 404 });
        if (file.endsWith('.webp')) await held;
        await route.fulfill(file.endsWith('.json') ? { json: sheet.atlas } : { body: sheet.picture, contentType: 'image/webp' });
    });
    await page.goto(href(made));
    await ready(page);
    await expect.poll(() => asked.length).toBeGreaterThanOrEqual(2);
    expect(await magenta(page), 'the letter first').toBe(0);
    come();
    await expect.poll(() => magenta(page), { timeout: 30_000 }).toBeGreaterThan(200);
    expect([...new Set(asked)].sort()).toEqual(['june-2.json true', 'june-2.webp true']);
    await page.evaluate(() => {
        const lose = document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
        lose.loseContext();
        setTimeout(() => lose.restoreContext(), 300);
    });
    await page.waitForTimeout(1500);
    await expect.poll(() => magenta(page), { timeout: 30_000 }).toBeGreaterThan(200);

    gone = true;
    held = Promise.resolve();
    asked.length = 0;
    await page.reload();
    await ready(page);
    await expect.poll(() => asked.length).toBeGreaterThanOrEqual(2);
    await page.waitForTimeout(1000);
    expect(await magenta(page)).toBe(0);
    await listButton(page).tap();
    await expect(page.getByRole('dialog').getByText('Juniper "June" Verdane')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't open" })).toHaveCount(0);
});

test('four main Characters in the palace: each has her own picture from the server, and the Room keeps Aurelie her spot', async ({ page, request }) => {
    const made = await makeStory(request);
    const cast = ['Lady Aurelie Vellacourt', 'Countess Vespera Croix', 'Dame Isolde Blauvelt', 'Scarlett Embervale'];
    await rooms(page, made, { open: ['guild'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        if (Number(new URL(route.request().url()).pathname.split('/').pop()) !== made.places.guild) return route.fallback();
        await route.fulfill({
            json: { place: { id: made.places.guild, name: NAMES.guild, floor: null, x: null, y: null }, room: null, currentPlaceId: made.places.guild, owner: null, characters: cast.map((name, i) => ({ characterId: made.nara + i, name, col: null, row: null })), kind: 'painted', painted: { key: 'opal-palace-3', timeOfDay: 'evening', doors: [{ key: 'valcrest', toPlaceId: made.places.valcrest, open: true }] } },
        });
    });
    const came: string[] = [];
    page.on('response', (one) => one.url().includes('/room/people/') && came.push(`${new URL(one.url()).pathname.split('/').pop()} ${one.status()}`));
    const saves: Saved[] = [];
    page.on('request', (one) => one.url().endsWith(`/rooms/${made.places.guild}/state`) && saves.push(one.postDataJSON() as Saved));
    await page.goto(href(made, 'guild'));
    await ready(page);
    // The courier is one of the townspeople there.
    const files = ['aurelie-1', 'courier-1', 'isolde-1', 'scarlett-1', 'vespera-1'].flatMap((file) => [`${file}.json 200`, `${file}.webp 200`]);
    await expect.poll(() => [...new Set(came)].sort(), { timeout: 30_000 }).toEqual(files);
    await expect.poll(() => saves.length).toBeGreaterThan(0);
    expect(saves[0].characters[0]).toEqual({ characterId: made.nara, col: 3.5, row: 8 });
    await listButton(page).tap();
    for (const name of cast) await expect(page.getByRole('dialog').getByText(name).first()).toBeVisible();
});

test('people with a picture of their own: the Room opens without them, they come with it and stay when the drawing is dropped; a wrong or missing one brings nobody', async ({ page, request }) => {
    const made = await makeStory(request);
    // Before the Cathedral, where a guard has a stop at noon.
    await rooms(page, made, { owner: [20, 24], time: 'noon' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(/\/api\/painted-rooms\/valcrest-2$/, async (route) => {
        const answer = await route.fetch();
        const data = (await answer.json()) as PaintedRoomData;
        data.townspeople.sheets = { guard: 'guard-7', smith: 'smith-7', baker: 'baker-7' };
        await route.fulfill({ response: answer, json: data });
    });
    const sheets = { guard: await sheetOf('guard', '#ff00ff'), smith: await sheetOf('smith', '#00ff00', 160) };
    let come = () => {};
    const held = new Promise<void>((go) => (come = go));
    const asked: string[] = [];
    await page.route(/\/room\/people\//, async (route) => {
        const file = new URL(route.request().url()).pathname.split('/').pop()!;
        asked.push(file);
        const sheet = sheets[file.split('-')[0] as keyof typeof sheets];
        if (!sheet) return route.fulfill({ status: 404 });
        if (file === 'guard-7.webp') await held;
        await route.fulfill(file.endsWith('.json') ? { json: sheet.atlas } : { body: sheet.picture, contentType: 'image/webp' });
    });
    await page.goto(href(made));
    await ready(page);
    const people = page.getByRole('region', { name: 'Townspeople' }).getByRole('listitem');
    const listed = async () => {
        await listButton(page).tap();
        await expect(people.first()).toBeVisible();
        const names = await people.allInnerTexts();
        await page.keyboard.press('Escape');
        await expect(people).toHaveCount(0);
        return names.join('\n');
    };
    await expect.poll(() => asked.length).toBeGreaterThanOrEqual(6);
    expect(await listed(), 'half of it is not enough').not.toContain('City guard');
    come();
    await expect.poll(listed, { timeout: 60_000 }).toContain('City guard');

    const guards = () => magenta(page);
    await listButton(page).tap();
    await page.getByRole('region', { name: 'Townspeople' }).getByRole('button', { name: 'City guard' }).first().tap();
    await expect(talk(page)).toHaveAccessibleName('City guard', { timeout: 60_000 });
    await talk(page).getByRole('button', { name: 'Close' }).tap();
    await expect.poll(guards, { timeout: 30_000 }).toBeGreaterThan(200);
    await page.evaluate(() => {
        const lose = document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
        lose.loseContext();
        setTimeout(() => lose.restoreContext(), 300);
    });
    await page.waitForTimeout(1500);
    await expect.poll(guards, { timeout: 30_000 }).toBeGreaterThan(200);
    const last = await listed();
    expect(last, 'their picture is not the one of its list').not.toContain('Osric');
    expect(last, 'theirs never came').not.toContain('The baker');
});

test('the phone drops the drawing: it is drawn again by itself', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [20, 24] });
    await page.goto(href(made));
    await ready(page);
    await page.evaluate(() => {
        const lose = document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
        lose.loseContext();
        setTimeout(() => lose.restoreContext(), 300);
    });
    await page.waitForTimeout(3000);
    const colours = await page.evaluate(
        () =>
            new Promise<number>((resolve) =>
                requestAnimationFrame(() => {
                    const small = document.createElement('canvas');
                    small.width = small.height = 16;
                    const pen = small.getContext('2d')!;
                    pen.drawImage(document.querySelector('canvas')!, 0, 0, 16, 16);
                    resolve(new Set(new Uint32Array(pen.getImageData(0, 0, 16, 16).data.buffer)).size);
                }),
            ),
    );
    expect(colours, 'never a black square').toBeGreaterThan(50);
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't open" })).toHaveCount(0);
});

const failedScreen = (page: Page) => page.getByRole('alert').filter({ hasText: "Couldn't open this Place." });
const drop = (page: Page) =>
    page.evaluate(() => {
        const lose = document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
        lose.loseContext();
        Object.assign(window, { giveBack: () => lose.restoreContext() });
    });

test('the drawing never comes back: the failed screen, and Try again opens the Room where the owner stood', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [17, 13], time: 'dawn' });
    await page.goto(href(made));
    await ready(page);
    await page.getByRole('button', { name: 'Walk down and left' }).tap();
    await expect(picture(page)).toHaveAttribute('data-tile', '17,14', { timeout: 30_000 });
    await expect(label(page)).toBeVisible();
    await drop(page);
    await expect(failedScreen(page)).toBeVisible({ timeout: 15_000 });
    await expect(label(page), 'nothing of the Room lies over the words').toBeHidden();
    await page.getByRole('button', { name: 'Try again' }).tap();
    await ready(page);
    await expect(failedScreen(page)).toHaveCount(0);
    await expect(picture(page)).toHaveAttribute('data-tile', '17,14');
    expect(await page.evaluate(() => document.querySelector('canvas')!.getContext('webgl2')!.isContextLost())).toBe(false);
    await page.getByRole('button', { name: 'Walk down and left' }).tap();
    await expect(picture(page)).toHaveAttribute('data-tile', '17,15', { timeout: 30_000 });
});

test('the drawing comes back late: the failed screen goes by itself, and the keys work at once', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [17, 13], time: 'dawn' });
    await page.goto(href(made));
    await ready(page);
    await drop(page);
    await expect(failedScreen(page)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Try again' }).focus();
    await page.evaluate(() => (window as unknown as { giveBack(): void }).giveBack());
    await expect(failedScreen(page)).toHaveCount(0, { timeout: 30_000 });
    await expect(listButton(page)).toBeVisible();
    await expect(picture(page)).toBeFocused();
    await page.getByRole('button', { name: 'Walk down and left' }).tap();
    await expect(picture(page)).toHaveAttribute('data-tile', '17,14', { timeout: 30_000 });
});

test('the owner comes on one sheet and Liora with her own picture, and none of the pictures a grid Room draws them with is asked for', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { owner: [20, 24] });
    // Nara is a letter badge.
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const answer = (name: string, characterId: number, col: number) => ({ characterId, name, col, row: 24 });
        await route.fulfill({
            json: {
                place: { id: made.places.valcrest, name: NAMES.valcrest, floor: 'stone', x: null, y: null },
                room: null,
                currentPlaceId: made.places.valcrest,
                owner: { col: 20, row: 24 },
                characters: [answer('Nara', made.nara, 18), answer('Mother Liora Halvendel', made.nara + 1, 22)],
                kind: 'painted',
                painted: { key: 'valcrest-2', timeOfDay: null, doors: [] },
            },
        });
    });
    // Without the townspeople who have a picture of their own.
    await changed(page, 'valcrest-2', (data) => {
        delete data.townspeople.sheets;
    });
    const asked: string[] = [];
    page.on('request', (one) => asked.push(new URL(one.url()).pathname));
    await page.goto(href(made));
    await ready(page);
    await page.waitForTimeout(1500);
    // Twice in development, where React opens everything twice; the browser asks once.
    expect([...new Set(asked.filter((one) => /^\/room\/(owner|characters)\//.test(one)))].sort()).toEqual(['/room/owner/walk-sheet-2.webp']);
    expect([...new Set(asked.filter((one) => one.startsWith('/room/people/')))].sort()).toEqual(['/room/people/liora-2.json', '/room/people/liora-2.webp']);
});

test('a grid Room asks for nothing of a painted one', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made);
    const asked: string[] = [];
    page.on('request', (one) => asked.push(one.url()));
    await page.goto(href(made, 'cathedral'));
    await expect(page.getByRole('application', { name: NAMES.cathedral, exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(asked.filter((url) => /\/room\/painted\/|painted-rooms/.test(url))).toEqual([]);
    await expect(page.locator('[data-painted-room]')).toHaveCount(0);
});

// ---- indoors ---------------------------------------------------------------------------------------------------------

const INDOORS = { cathedral: { key: 'cathedral-1', door: 'valcrest', leadsTo: 'valcrest' }, 'east-road': { key: 'brambleford-tea-house-1', door: 'village', leadsTo: 'guild' } } as const;

/** The Cathedral, and in Brambleford's place the Tea House, whose door leads to a grid Room (the Guild). */
async function indoors(page: Page, made: Made, time: string | null = null) {
    await rooms(page, made, { owner: [3, 13], open: ['cathedral', 'guild', 'east-road'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const place = (Object.keys(INDOORS) as Array<keyof typeof INDOORS>).find((one) => made.places[one] === placeId);
        if (placeId === made.places.guild) {
            const room = { pieces: [{ piece: 'barrel', col: 3, row: 3, w: 1, h: 1 }], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: made.places['east-road'] }] };
            return route.fulfill({ json: { place: { id: placeId, name: NAMES.guild, floor: 'stone', x: null, y: null }, room, currentPlaceId: made.places.valcrest, owner: null, characters: [] } });
        }
        if (!place) return route.fallback();
        const { key, door, leadsTo } = INDOORS[place];
        await route.fulfill({
            json: {
                place: { id: placeId, name: NAMES[place], floor: null, x: null, y: null },
                room: null,
                currentPlaceId: made.places.valcrest,
                owner: null,
                characters: [],
                kind: 'painted',
                painted: { key, timeOfDay: time, doors: [{ key: door, toPlaceId: made.places[leadsTo], open: true }] },
            },
        });
    });
}
const roomOf = (page: Page, place: Key) => page.getByRole('application', { name: NAMES[place], exact: true });

/** The mean brightness, 0 to 255, of the drawing around a place on the screen, given in parts of it. */
const brightness = (page: Page, [x, y]: [number, number]) =>
    page.evaluate(
        ([atX, atY]) =>
            new Promise<number>((resolve) =>
                requestAnimationFrame(() => {
                    const canvas = document.querySelector('canvas')!;
                    const small = document.createElement('canvas');
                    small.width = small.height = 8;
                    const pen = small.getContext('2d')!;
                    pen.drawImage(canvas, canvas.width * atX - 20, canvas.height * atY - 20, 40, 40, 0, 0, 8, 8);
                    const { data } = pen.getImageData(0, 0, 8, 8);
                    resolve(data.reduce((sum, one, i) => sum + (i % 4 === 3 ? 0 : one), 0) / 192);
                }),
            ),
        [x, y] as const,
    );

/** Keeps in `seen` whatever loading page shows at any moment from one Room to the next. */
const watchPage = (page: Page) =>
    page.addInitScript(() => {
        const seen: string[] = [];
        Object.assign(window, { seen });
        const look = () => {
            const words = document.querySelector('main')?.textContent ?? '';
            if (/Opening the room/.test(words)) seen.push(words);
            requestAnimationFrame(look);
        };
        look();
    });

test('the Cathedral: walked into and out of, each time inside the door, with the same words until the Room is there', async ({ page, request }) => {
    const made = await makeStory(request);
    await indoors(page, made);
    const asked: string[] = [];
    page.on('request', (one) => asked.push(new URL(one.url()).pathname));
    await watchPage(page);
    await page.goto(`${href(made)}?from=${made.places.cathedral}`);
    await ready(page);
    await expect(picture(page)).toHaveAttribute('data-tile', '2,13');
    await expect(page.locator('main img'), 'no picture of the start for who comes through a door').toHaveCount(0);

    await page.evaluate(() => ((window as unknown as { seen: string[] }).seen.length = 0));
    asked.length = 0;
    await label(page).tap();
    await expect(page.locator('[data-veil]').getByText(`You walk into ${NAMES.cathedral}`)).toBeVisible();
    await expect(roomOf(page, 'cathedral')).toHaveAttribute('data-tile', '1,9.5', { timeout: 60_000 });
    await expect(roomOf(page, 'cathedral')).toHaveAttribute('data-facing', 'se');
    await expect(label(page)).toHaveText(/Go out to the square/);
    expect(asked.filter((one) => /\/(glow|water|fountain|fire)\.webp$/.test(one)), 'nothing of a Room outdoors').toEqual([]);
    expect(asked.filter((one) => /\/cathedral-1\/(glass|sun-day|sun-evening)\.webp$/.test(one)).length).toBeGreaterThanOrEqual(3);

    await label(page).tap();
    await expect(picture(page)).toHaveAttribute('data-tile', '2,13', { timeout: 60_000 });
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen), 'no other page between the two').toEqual([]);
});

test('the Tea House: out to a grid Room and back in, inside the door both times', async ({ page, request }) => {
    const made = await makeStory(request);
    await indoors(page, made);
    await watchPage(page);
    await page.goto(`${href(made, 'east-road')}?from=${made.places.guild}`);
    await expect(roomOf(page, 'east-road')).toHaveAttribute('data-tile', '1,9.5', { timeout: 60_000 });
    await page.evaluate(() => ((window as unknown as { seen: string[] }).seen.length = 0));
    await label(page).tap();
    await expect(roomOf(page, 'guild')).toBeVisible({ timeout: 60_000 });
    await expect(page).toHaveURL(new RegExp(`/room/${made.places.guild}$`));
    await expect(page.locator('[data-painted-room]')).toHaveCount(0);
    await expect(page.getByText(/You are at column [67], row 1\./)).toBeAttached();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Walk up' }).tap();
    await expect(roomOf(page, 'east-road')).toHaveAttribute('data-tile', '1,9.5', { timeout: 60_000 });
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen), 'no other page on the way back in').toEqual([]);
    await listButton(page).tap();
    await expect(page.getByRole('region', { name: 'Townspeople' }).getByText('Not outside right now.')).toHaveCount(0);
});

test('from a grid Room into another, after it once led to a painted one: the words of that door do not come back', async ({ page, request }) => {
    const made = await makeStory(request);
    await indoors(page, made);
    const doors = [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: made.places['east-road'] }, { col: 6, row: 17, w: 2, h: 1, toPlaceId: made.places.cathedral }];
    let owner = { col: 6, row: 1 };
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const place = (['guild', 'cathedral'] as const).find((one) => made.places[one] === placeId);
        if (!place) return route.fallback();
        // Slow enough to read what the page says meanwhile.
        if (place === 'cathedral') await new Promise((resolve) => setTimeout(resolve, 2000));
        await route.fulfill({ json: { place: { id: placeId, name: NAMES[place], floor: 'stone', x: null, y: null }, room: { pieces: [{ piece: 'barrel', col: 3, row: 3, w: 1, h: 1 }], doors: place === 'guild' ? doors : [] }, currentPlaceId: made.places.valcrest, owner, characters: [] } });
    });
    await page.goto(href(made, 'guild'));
    await page.getByRole('button', { name: 'Walk up' }).tap();
    await expect(roomOf(page, 'east-road')).toHaveAttribute('data-tile', '1,9.5', { timeout: 60_000 });
    await ready(page);
    await page.getByRole('link', { name: 'Back to the World Map' }).tap();
    await page.waitForURL(/\/map(\?|$)/);
    owner = { col: 6, row: 16 };
    // As a tap on the Map's own row does: the page is not loaded again.
    await page.evaluate((to) => (window as unknown as { next: { router: { push(to: string): void } } }).next.router.push(to), href(made, 'guild'));
    await expect(page.getByText(/You are at column 6, row 16\./)).toBeAttached({ timeout: 60_000 });
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Walk down' }).tap();
    await expect(page.getByText('Opening the Place…')).toBeVisible();
    await expect(page.getByText(/You walk into Brambleford/)).toHaveCount(0);
    await expect(roomOf(page, 'cathedral')).toBeVisible({ timeout: 60_000 });
});

test('light indoors: by the altar it is as bright at night as by day, far from the candles it is dark, and nothing moves with reduced motion', async ({ page, request }) => {
    const made = await makeStory(request);
    const got: Record<string, { altar: number; floor: number }> = {};
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const time of ['noon', 'night']) {
        await indoors(page, made, time);
        await page.goto(href(made, 'cathedral'));
        await expect(listButton(page)).toBeVisible({ timeout: 60_000 });
        await page.waitForTimeout(500);
        // The altar's steps, and the bare floor by the front edge.
        got[time] = { altar: await brightness(page, [0.92, 0.49]), floor: await brightness(page, [0.45, 0.74]) };
        await page.waitForTimeout(1500);
        expect(await brightness(page, [0.92, 0.49]), 'the flames stand').toBeCloseTo(got[time].altar, 5);
    }
    expect(got.night.altar).toBeGreaterThan(got.noon.altar * 0.8);
    expect(got.night.floor).toBeLessThan(got.noon.floor * 0.7);
    // Outdoors the night is a third of the day; in here one sees the floor.
    expect(got.night.floor).toBeGreaterThan(got.noon.floor * 0.4);
});

// ---- the village -----------------------------------------------------------------------------------------------------

test('Valcrest, Brambleford and its Tea House: through both doors and back, inside the door each time, and nothing asked for that is not there', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { open: ['east-road', 'cathedral'] });
    // The Cathedral's Place stands in for the Tea House.
    const painted: Partial<Record<Key, { key: string; doors: Record<string, Key> }>> = {
        'east-road': { key: 'brambleford-4', doors: { 'valcrest-road': 'valcrest', 'tea-house': 'cathedral' } },
        cathedral: { key: 'brambleford-tea-house-1', doors: { village: 'east-road' } },
    };
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const place = (Object.keys(painted) as Key[]).find((one) => made.places[one] === placeId);
        if (!place) return route.fallback();
        const { key, doors } = painted[place]!;
        await route.fulfill({
            json: {
                place: { id: placeId, name: NAMES[place], floor: null, x: null, y: null },
                room: null,
                currentPlaceId: made.places.valcrest,
                owner: null,
                characters: [],
                kind: 'painted',
                painted: { key, timeOfDay: 'evening', doors: Object.entries(doors).map(([door, to]) => ({ key: door, toPlaceId: made.places[to], open: true })) },
            },
        });
    });
    const missing: string[] = [];
    page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
    await watchPage(page);
    await page.goto(`${href(made)}?from=${made.places['east-road']}`);
    await ready(page);
    await page.evaluate(() => ((window as unknown as { seen: string[] }).seen.length = 0));
    const through = async (to: Key, tile: string) => {
        await listButton(page).tap();
        await page.getByRole('region', { name: 'Ways out' }).getByRole('button', { name: new RegExp(`^${NAMES[to]}`) }).tap();
        await expect(roomOf(page, to)).toHaveAttribute('data-tile', tile, { timeout: 60_000 });
        await ready(page);
    };
    await expect(picture(page)).toHaveAttribute('data-tile', '59,17');
    await page.route(/\/api\/painted-rooms\/brambleford-4$/, async (route) => {
        // The door's own words name the Tea House; the list goes by them.
        const answer = await route.fetch();
        const data = (await answer.json()) as { doors: Array<{ key: string; place: string }> };
        for (const door of data.doors) if (door.key === 'tea-house') door.place = NAMES.cathedral;
        await route.fulfill({ response: answer, json: data });
    });
    await through('east-road', '20,53');
    await through('cathedral', '1,9.5');
    await through('east-road', '16.5,17');
    await page.goto(`${href(made, 'east-road')}?from=${made.places.valcrest}`);
    await expect(roomOf(page, 'east-road')).toHaveAttribute('data-tile', '20,53', { timeout: 60_000 });
    await ready(page);
    await through('valcrest', '59,17');
    expect(missing).toEqual([]);
});

// ---- the Guild Hall --------------------------------------------------------------------------------------------------

test('the Guild Hall: into it from the village and out again; June behind her counter, the others at good spots, and all of it remembered', async ({ page, request }) => {
    const made = await makeStory(request);
    // The Cathedral's Place stands in for the Guild Hall.
    const painted: Partial<Record<Key, { key: string; door: string; to: Key }>> = {
        'east-road': { key: 'brambleford-4', door: 'guild-hall', to: 'cathedral' },
        cathedral: { key: 'brambleford-guild-hall-1', door: 'village', to: 'east-road' },
    };
    const june = made.nara + 1;
    await rooms(page, made, { open: ['east-road', 'cathedral'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const place = (Object.keys(painted) as Key[]).find((one) => made.places[one] === placeId);
        if (!place) return route.fallback();
        const { key, door, to } = painted[place]!;
        const characters = place === 'cathedral' ? [{ characterId: made.nara, name: 'Nara', col: null, row: null }, { characterId: june, name: 'Juniper "June" Verdane', col: null, row: null }] : [];
        await route.fulfill({
            json: { place: { id: placeId, name: NAMES[place], floor: null, x: null, y: null }, room: null, currentPlaceId: placeId, owner: null, characters, kind: 'painted', painted: { key, timeOfDay: 'night', doors: [{ key: door, toPlaceId: made.places[to], open: true }] } },
        });
    });
    const saves: Saved[] = [];
    page.on('request', (one) => one.url().endsWith(`/rooms/${made.places.cathedral}/state`) && saves.push(one.postDataJSON() as Saved));
    const missing: string[] = [];
    page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
    const far = (spot: { col: number; row: number }, col: number, row: number) => Math.hypot(spot.col - col, spot.row - row);

    await page.goto(href(made, 'cathedral'));
    await ready(page);
    await expect(roomOf(page, 'cathedral')).toHaveAttribute('data-tile', '4,5.5');
    await expect(wayOut(page)).toHaveText('Go out to the village');
    await expect.poll(() => saves.length).toBeGreaterThan(0);
    const [nara, atCounter] = [made.nara, june].map((id) => saves[0].characters.find((one) => one.characterId === id)!);
    expect(far(atCounter, 3, 1.5), 'June').toBe(0);
    expect(Math.min(far(nara, 6.5, 4.5), far(nara, 2.5, 6.5), far(nara, 3.5, 9)), 'Nara').toBe(0);

    await wayOut(page).tap();
    await expect(roomOf(page, 'east-road')).toBeVisible({ timeout: 60_000 });
    await ready(page);
    await expect(label(page)).toHaveAttribute('data-words', 'Enter the guild hall');
    await label(page).tap();
    await expect(roomOf(page, 'cathedral')).toHaveAttribute('data-tile', '1,6', { timeout: 60_000 });
    await ready(page);
    await expect(label(page)).toHaveAttribute('data-words', 'Go out to the village');
    expect(missing).toEqual([]);
});

test('the larger Guild Hall: June is talked to across her closed counter, stays behind it, and what she says is in the Chat; a tap far off leads through the low wall', async ({ page, request }) => {
    const made = await makeStory(request);
    const june = made.nara + 1;
    await rooms(page, made, { open: ['east-road', 'cathedral'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        if (placeId !== made.places.cathedral) return route.fallback();
        const characters = [{ characterId: june, name: 'Juniper "June" Verdane', col: null, row: null }];
        await route.fulfill({
            json: { place: { id: placeId, name: NAMES.cathedral, floor: null, x: null, y: null }, room: null, currentPlaceId: placeId, owner: null, characters, kind: 'painted', painted: { key: 'brambleford-guild-hall-6', timeOfDay: 'night', doors: [{ key: 'village', toPlaceId: made.places['east-road'], open: true }] } },
        });
    });
    // Nobody stands before the counter, or on the way.
    await changed(page, 'brambleford-guild-hall-6', (data) => {
        data.townspeople.walkers = [];
    });
    const saves: Saved[] = [];
    page.on('request', (one) => one.url().endsWith(`/rooms/${made.places.cathedral}/state`) && saves.push(one.postDataJSON() as Saved));
    const missing: string[] = [];
    page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
    const hall = roomOf(page, 'cathedral');

    await page.goto(href(made, 'cathedral'));
    await ready(page);
    await expect(hall).toHaveAttribute('data-tile', '3,11');
    await expect(wayOut(page)).toHaveText('Go out to the village');
    await expect.poll(() => saves.length).toBeGreaterThan(0);
    expect(saves[0].characters).toEqual([{ characterId: june, col: 4, row: 2 }]);

    await listButton(page).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Talk to June' }).tap();
    const said = page.locator('[data-talk]');
    await expect(said).toContainText('June answers in the Chat, where the story is told.', { timeout: 20_000 });
    await expect(hall).toHaveAttribute('data-tile', '4,4.5');
    await expect(said.getByRole('link', { name: 'Back to the Chat' })).toHaveAttribute('href', `/stories/${made.storyId}/chats/${made.chatId}`);
    await expect(said.getByRole('button', { name: 'Close' })).toBeFocused();
    await said.getByRole('button', { name: 'Close' }).tap();
    await expect(label(page)).toHaveAttribute('data-words', 'Talk to June');

    // Up against the counter for a while: it stays closed.
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(1500);
    await page.keyboard.up('ArrowUp');
    expect((await hall.getAttribute('data-tile'))!.split(',').map(Number)[1]).toBeGreaterThanOrEqual(4.5);

    await listButton(page).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'The fireplace' }).tap();
    await expect(said).toContainText('Three tankards', { timeout: 30_000 });
    expect((await hall.getAttribute('data-tile'))!.split(',').map(Number)[0]).toBeGreaterThan(18);
    expect(missing).toEqual([]);
});

// ---- Valcrest Guild Headquarters and The Aurum Exchange ---------------------------------------------------------------

for (const [key, who, called, own, start, exit] of [
    ['valcrest-guild-hq-4', 'Cecile Rosier', 'Cecile', { col: 3, row: 17.5 }, '3.5,13.5', 'Go out to the square'],
    ['aurum-exchange-2', 'Countess Vespera Croix', 'Vespera', { col: 27.5, row: 4 }, '2.5,13.5', 'Go out to the city'],
] as const) {
    test(`${key}: the way out at first look, a long name whole, ${called} at her desk, talked to from its other side, and out to Valcrest`, async ({ page, request }) => {
        const made = await makeStory(request);
        await rooms(page, made, { open: ['guild'] });
        await page.route(/\/rooms\/\d+$/, async (route) => {
            if (Number(new URL(route.request().url()).pathname.split('/').pop()) !== made.places.guild) return route.fallback();
            await route.fulfill({
                json: { place: { id: made.places.guild, name: NAMES.guild, floor: null, x: null, y: null }, room: null, currentPlaceId: made.places.guild, owner: null, characters: [{ characterId: made.nara, name: who, col: null, row: null }], kind: 'painted', painted: { key, timeOfDay: 'evening', doors: [{ key: 'valcrest', toPlaceId: made.places.valcrest, open: true }] } },
            });
        });
        await changed(page, key, (data) => {
            data.townspeople.walkers = [];
        });
        const saves: Saved[] = [];
        page.on('request', (one) => one.url().endsWith(`/rooms/${made.places.guild}/state`) && saves.push(one.postDataJSON() as Saved));
        const missing: string[] = [];
        page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
        const room = roomOf(page, 'guild');

        await page.goto(href(made, 'guild'));
        await ready(page);
        await expect(room).toHaveAttribute('data-tile', start);
        await expect(wayOut(page)).toHaveText(exit);
        await expect(label(page), 'nothing over the door').toHaveCount(0);
        await expect.poll(() => saves.length).toBeGreaterThan(0);
        expect(saves[0].characters).toEqual([{ characterId: made.nara, ...own }]);
        for (const width of [320, 390]) {
            await page.setViewportSize({ width, height: 844 });
            expect(await page.getByRole('heading', { level: 1, name: NAMES.guild }).evaluate((one) => [getComputedStyle(one).webkitLineClamp, one.scrollWidth - one.clientWidth])).toEqual(['none', 0]);
        }

        await listButton(page).tap();
        await page.getByRole('dialog').getByRole('button', { name: `Talk to ${called}` }).tap();
        const said = page.locator('[data-talk]');
        await expect(said).toContainText(`${called} answers in the Chat, where the story is told.`, { timeout: 60_000 });
        const [col, row] = (await room.getAttribute('data-tile'))!.split(',').map(Number);
        expect(Math.max(col - own.col, row - own.row), 'the desk is between them').toBeGreaterThan(1.5);
        await said.getByRole('button', { name: 'Close' }).tap();
        await expect(label(page), 'before what lies on the desk').toHaveAttribute('data-words', `Talk to ${called}`);

        await listButton(page).tap();
        await page.getByRole('dialog').getByRole('button', { name: /^Valcrest/ }).first().tap();
        await expect(picture(page)).toBeVisible({ timeout: 60_000 });
        expect(missing).toEqual([]);
    });
}

// ---- the Store -------------------------------------------------------------------------------------------------------

test("Thornbury's Store: into it from the village and out again; Hazel behind her counter with no label over her, the door in sight, and a long name in the title whole", async ({ page, request }) => {
    const made = await makeStory(request);
    // The Guild's Place stands in for the Store: its name is a long one.
    const painted: Partial<Record<Key, { key: string; door: string; to: Key }>> = {
        'east-road': { key: 'brambleford-4', door: 'store', to: 'guild' },
        guild: { key: 'thornburys-store-2', door: 'village', to: 'east-road' },
    };
    let hazel: Array<{ characterId: number; name: string; col: null; row: null }> = [{ characterId: made.nara, name: 'Hazel Thornbury', col: null, row: null }];
    await rooms(page, made, { open: ['east-road', 'guild'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const place = (Object.keys(painted) as Key[]).find((one) => made.places[one] === placeId);
        if (!place) return route.fallback();
        const { key, door, to } = painted[place]!;
        await route.fulfill({
            json: { place: { id: placeId, name: NAMES[place], floor: null, x: null, y: null }, room: null, currentPlaceId: placeId, owner: place === 'guild' ? { col: 5, row: 5 } : null, characters: place === 'guild' ? hazel : [], kind: 'painted', painted: { key, timeOfDay: 'evening', doors: [{ key: door, toPlaceId: made.places[to], open: true }] } },
        });
    });
    // One townsperson, right before her: the label over them would lie on her.
    await changed(page, 'thornburys-store-2', (data) => {
        const [maud] = data.townspeople.walkers;
        const rounds = Object.fromEntries(Object.keys(maud.rounds).map((time) => [time, [{ stop: 'counter-end' }]])) as typeof maud.rounds;
        data.townspeople.walkers = [{ ...maud, rounds }];
    });
    const saves: Saved[] = [];
    page.on('request', (one) => one.url().endsWith(`/rooms/${made.places.guild}/state`) && saves.push(one.postDataJSON() as Saved));
    const missing: string[] = [];
    page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
    // Nobody strolls.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const boxOf = async (one: ReturnType<Page['locator']>) => (await one.boundingBox())!;
    const open = async () => {
        await page.goto(href(made, 'guild'));
        await ready(page);
        await expect(label(page)).toHaveAttribute('data-words', 'Talk to Maud');
        await expect(wayOut(page)).toHaveText('Go out to the village');
        await expect(label(page)).toBeVisible();
        await page.waitForTimeout(300);
    };

    await open();
    await expect(roomOf(page, 'guild')).toHaveAttribute('data-tile', '5,5');
    await expect.poll(() => saves.length).toBeGreaterThan(0);
    expect(saves[0].characters).toEqual([{ characterId: made.nara, col: 3.5, row: 1.5 }]);
    const [over, way] = [await boxOf(label(page)), await boxOf(wayOut(page))];
    expect(way.x < over.x + over.width && way.x + way.width > over.x && way.y < over.y + over.height && way.y + way.height > over.y, 'one label over the other').toBe(false);
    hazel = [];
    await open();
    expect(over.y + over.height, 'higher than without her').toBeLessThan((await boxOf(label(page))).y + (await boxOf(label(page))).height - 8);

    for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 640 });
        expect(await page.getByRole('heading', { level: 1 }).evaluate((one) => [getComputedStyle(one).webkitLineClamp, one.scrollWidth - one.clientWidth])).toEqual(['none', 0]);
    }
    await wayOut(page).tap();
    await expect(roomOf(page, 'east-road')).toBeVisible({ timeout: 60_000 });
    await ready(page);
    await expect(label(page)).toHaveAttribute('data-words', 'Go into the store');
    await label(page).tap();
    await expect(roomOf(page, 'guild')).toHaveAttribute('data-tile', '1,7', { timeout: 60_000 });
    expect(missing).toEqual([]);
});

// ---- the Cottage -----------------------------------------------------------------------------------------------------

/** Rin's Lakeside Cottage in Brambleford's place; its two doors lead to grid Rooms, the Guild and the Cathedral, each with a door back. */
async function cottage(page: Page, made: Made, time: string, owner: [number, number] | null = null) {
    await rooms(page, made, { open: ['cathedral', 'guild', 'east-road'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const name = Object.entries(NAMES).find(([one]) => made.places[one as Key] === placeId)![1];
        const about = { currentPlaceId: made.places.valcrest, characters: [] };
        if (placeId !== made.places['east-road']) {
            const room = { pieces: [{ piece: 'barrel', col: 3, row: 3, w: 1, h: 1 }], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: made.places['east-road'] }] };
            return route.fulfill({ json: { ...about, place: { id: placeId, name, floor: 'grass', x: null, y: null }, room, owner: null } });
        }
        const doors = ([['hushwood-path', 'guild'], ['shore-path', 'cathedral']] as const).map(([key, to]) => ({ key, toPlaceId: made.places[to], open: true }));
        await route.fulfill({ json: { ...about, place: { id: placeId, name, floor: null, x: null, y: null }, room: null, owner: owner && { col: owner[0], row: owner[1] }, kind: 'painted', painted: { key: 'lakeside-cottage-2', timeOfDay: time, doors } } });
    });
}

test('the Cottage: out by both paths to grid Rooms and back in, at the path each time, and nothing asked for that is not there', async ({ page, request }) => {
    const made = await makeStory(request);
    await cottage(page, made, 'night');
    const missing: string[] = [];
    page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
    const asked: string[] = [];
    page.on('request', (one) => asked.push(new URL(one.url()).pathname));
    for (const [to, tile, words] of [['guild', '-9,13.5', /Take the path into the wood/], ['cathedral', '17,-9', /Follow the shore to Mirror Lake/]] as const) {
        await page.goto(`${href(made, 'east-road')}?from=${made.places[to]}`);
        await expect(roomOf(page, 'east-road')).toHaveAttribute('data-tile', tile, { timeout: 60_000 });
        await expect(label(page)).toHaveText(words);
        await label(page).tap();
        await expect(roomOf(page, to)).toBeVisible({ timeout: 60_000 });
        await expect(page.locator('[data-painted-room]')).toHaveCount(0);
        await page.waitForTimeout(500);
        await page.getByRole('button', { name: 'Walk up' }).tap();
        await expect(roomOf(page, 'east-road')).toHaveAttribute('data-tile', tile, { timeout: 60_000 });
        await ready(page);
    }
    await listButton(page).tap();
    await expect(page.getByRole('region', { name: 'Ways out' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Townspeople' }), 'nobody lives here').toHaveCount(0);
    expect(missing).toEqual([]);
    expect(asked.filter((one) => /\/(fire|moon|float|jar|lantern-round|lantern-long)\.webp$/.test(one)).length).toBeGreaterThanOrEqual(6);
});

test('light outdoors: at night the Cottage is lit by its own lamps and the wood is dark, and nothing moves with reduced motion', async ({ page, request }) => {
    const made = await makeStory(request);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const got: Record<string, { floor: number; wood: number }> = {};
    // The owner, and a place on the screen beside them: the boards before the hearth, and the grass by the path into the wood.
    const at = { floor: { owner: [8.5, 6.5], look: [0.4, 0.45] }, wood: { owner: [-9, 13.5], look: [0.2, 0.43] } } as const;
    for (const time of ['noon', 'night']) {
        got[time] = { floor: 0, wood: 0 };
        for (const place of ['floor', 'wood'] as const) {
            await cottage(page, made, time, [...at[place].owner]);
            await page.goto(href(made, 'east-road'));
            await ready(page);
            await page.waitForTimeout(500);
            const look: [number, number] = [...at[place].look];
            got[time][place] = await brightness(page, look);
            const before = await brightness(page, [0.6, 0.3]);
            await page.waitForTimeout(1200);
            expect(await brightness(page, look), 'the lamps stand').toBeCloseTo(got[time][place], 5);
            expect(await brightness(page, [0.6, 0.3])).toBeCloseTo(before, 5);
        }
    }
    expect(got.night.floor).toBeGreaterThan(got.noon.floor * 0.75);
    expect(got.night.wood).toBeLessThan(got.noon.wood * 0.6);
});

test('the swing: the owner gives it a push, and it swings wider than it hangs in the air', async ({ page, request }) => {
    const made = await makeStory(request);
    await cottage(page, made, 'noon', [12.5, 36.5]);
    await page.goto(href(made, 'east-road'));
    await ready(page);
    await expect(label(page)).toHaveText(/Give the swing a push/);
    /** How far from side to side the seat's red cushion goes on the screen in some seconds, in px of the page: right of the owner, by the oak's foot. */
    const swings = (seconds: number) =>
        page.evaluate(
            (long) =>
                new Promise<number>((resolve) => {
                    const canvas = document.querySelector('canvas')!;
                    const small = document.createElement('canvas');
                    const [width, height] = [(small.width = 66), (small.height = 44)];
                    const pen = small.getContext('2d', { willReadFrequently: true })!;
                    const seen: number[] = [];
                    const from = performance.now();
                    const look = () => {
                        pen.drawImage(canvas, canvas.width * 0.55, canvas.height * 0.76, (width * canvas.width) / canvas.clientWidth, (height * canvas.width) / canvas.clientWidth, 0, 0, width, height);
                        const { data } = pen.getImageData(0, 0, width, height);
                        let [sum, count] = [0, 0];
                        for (let i = 0; i < data.length; i += 4) {
                            if (data[i] < 130 || data[i + 1] > data[i] * 0.42 || data[i + 2] > data[i] * 0.42) continue;
                            sum += (i / 4) % width;
                            count++;
                        }
                        if (count > 20) seen.push(sum / count);
                        if (performance.now() - from < long * 1000) requestAnimationFrame(look);
                        else resolve(Math.max(...seen) - Math.min(...seen));
                    };
                    requestAnimationFrame(look);
                }),
            seconds,
        );
    const hanging = await swings(5);
    expect(hanging).toBeGreaterThan(2);
    await label(page).tap();
    await expect(talk(page)).toBeVisible();
    expect(await swings(3)).toBeGreaterThan(hanging * 1.4);
});

/** The Room's own data, changed on its way here. */
const changed = (page: Page, key: string, change: (data: PaintedRoomData) => void) =>
    page.route(new RegExp(`/api/painted-rooms/${key}$`), async (route) => {
        const answer = await route.fetch();
        const data = (await answer.json()) as PaintedRoomData;
        change(data);
        await route.fulfill({ response: answer, json: data });
    });

test('a Room that names its lights: no lamp of a thing shines in the lake as well, and beside the hearth the owner is not lit to white', async ({ page, request }) => {
    const made = await makeStory(request);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    /** How much of the drawing in a box is so bright, 0 to 255, in its darkest colour. */
    const share = (box: { x: number; y: number; width: number; height: number }, white: number) =>
        page.evaluate(
            ({ box, white }) =>
                new Promise<number>((resolve) =>
                    requestAnimationFrame(() => {
                        const canvas = document.querySelector('canvas')!;
                        const perPx = canvas.width / canvas.clientWidth;
                        const copy = Object.assign(document.createElement('canvas'), { width: box.width, height: box.height });
                        const pen = copy.getContext('2d')!;
                        pen.drawImage(canvas, box.x * perPx, box.y * perPx, box.width * perPx, box.height * perPx, 0, 0, box.width, box.height);
                        const { data } = pen.getImageData(0, 0, box.width, box.height);
                        let count = 0;
                        for (let i = 0; i < data.length; i += 4) if (Math.min(data[i], data[i + 1], data[i + 2]) > white) count++;
                        resolve(count / (data.length / 4));
                    }),
                ),
            { box, white },
        );
    await cottage(page, made, 'night', [5, 3.5]);
    await page.goto(href(made, 'east-road'));
    await ready(page);
    await page.waitForTimeout(500);
    // The owner is in the middle of the screen, 52 px of the drawing above their feet.
    expect(await share({ x: 175, y: 395, width: 40, height: 60 }, 225), 'white on the owner').toBeLessThan(0.005);

    await cottage(page, made, 'night', [24, 6]);
    const lake = async () => {
        await page.goto(href(made, 'east-road'));
        await ready(page);
        // At once: a slow browser leaves the lamps in the water out first.
        return page.locator('canvas').screenshot();
    };
    await expect(async () => {
        await page.unroute(/\/api\/painted-rooms\/lakeside-cottage-2$/);
        const own = await lake();
        await changed(page, 'lakeside-cottage-2', (data) => data.things.forEach((thing) => delete thing.lights));
        expect((await lake()).equals(own), 'the same without the lamps of the things').toBe(true);
    }).toPass({ timeout: 90_000 });
});

// ---- The Hushwood ----------------------------------------------------------------------------------------------------

/** Three painted Rooms on the places of this Story: the way home from the village through the wood. */
const WAY_HOME = {
    'east-road': { key: 'brambleford-4', name: 'Brambleford', doors: { 'hushwood-road': 'guild' } },
    guild: { key: 'hushwood-2', name: 'The Hushwood', doors: { 'forest-road': 'east-road', 'home-path': 'cathedral' } },
    cathedral: { key: 'lakeside-cottage-2', name: "Rin's Lakeside Cottage", doors: { 'hushwood-path': 'guild' } },
} as const;

async function wayHome(page: Page, made: Made, time: string, owner: [number, number] | null = null, closed: readonly string[] = [], current: Key = 'valcrest') {
    await rooms(page, made, { open: ['cathedral', 'guild', 'east-road'] });
    await page.route(/\/rooms\/\d+$/, async (route) => {
        const placeId = Number(new URL(route.request().url()).pathname.split('/').pop());
        const one = (Object.keys(WAY_HOME) as Array<keyof typeof WAY_HOME>).find((place) => made.places[place] === placeId)!;
        const { key, name, doors } = WAY_HOME[one];
        await route.fulfill({
            json: {
                place: { id: placeId, name, floor: null, x: null, y: null },
                room: null,
                currentPlaceId: made.places[current],
                owner: owner && { col: owner[0], row: owner[1] },
                characters: [],
                kind: 'painted',
                painted: { key, timeOfDay: time, doors: Object.entries(doors).map(([door, to]) => ({ key: door, toPlaceId: made.places[to as Key], open: !closed.includes(door) })) },
            },
        });
    });
    // The lists go by the names the Chat is told.
    await page.route(/\/chats\/\d+\/places$/, async (route) => {
        // The page may have moved on by then.
        const answer = await route.fetch().catch(() => null);
        const told = (await answer?.json().catch(() => null)) as { places: Array<{ id: number; name: string }> } | null;
        if (!answer || !told) return;
        // The World Map asks as the test ends, and its Story may be gone by then: that answer has no Places.
        if (!answer.ok()) return void (await route.fulfill({ response: answer }).catch(() => {}));
        for (const [place, { name }] of Object.entries(WAY_HOME)) for (const one of told.places) if (one.id === made.places[place as Key]) one.name = name;
        await route.fulfill({ response: answer, json: told }).catch(() => {});
    });
}

test('the way home: from Brambleford through The Hushwood to the Cottage and back, by the paths each time, and nothing asked for that is not there', async ({ page, request }) => {
    const made = await makeStory(request);
    await wayHome(page, made, 'evening');
    const missing: string[] = [];
    page.on('response', (one) => one.status() >= 400 && missing.push(one.url()));
    await page.goto(`${href(made, 'east-road')}?from=${made.places.guild}`);
    await ready(page);
    for (const [name, tile] of [
        ['The Hushwood', '1,40'],
        ["Rin's Lakeside Cottage", '-9,13.5'],
        ['The Hushwood', '52.5,35'],
        ['Brambleford', '19.5,-5.5'],
    ]) {
        await listButton(page).tap();
        await page.getByRole('region', { name: 'Ways out' }).getByRole('button', { name, exact: true }).tap();
        await expect(page.getByRole('application', { name: name, exact: true })).toHaveAttribute('data-tile', tile, { timeout: 60_000 });
        await ready(page);
    }
    expect(missing).toEqual([]);
});

test('fireflies: they shine over the wood at night, none by day, and stand with reduced motion', async ({ page, request }) => {
    const made = await makeStory(request);
    // On the path that is on no map, dark at night.
    const owner: [number, number] = [4.5, 28.5];
    const middle = { x: (owner[0] - owner[1]) * 24, y: (owner[0] + owner[1]) * 12 - 52 };
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { fireflies } = (await (await request.get('/api/painted-rooms/hushwood-2')).json()) as PaintedRoomData;
    const near = fliesNow(fireflies!, { day: 0, evening: 0, night: 1 }, FLIES_STAND_AT).filter(({ x, y }) => Math.abs(x - middle.x) < 150 && Math.abs(y - middle.y) < 110 && Math.hypot(x - middle.x, y - middle.y) > 60);
    const fly = near.reduce((best, one) => (one.shine > best.shine ? one : best));
    /** The light in the middle of that one, of 255. */
    const shine = () =>
        page.evaluate(
            ({ x, y }) =>
                new Promise<number>((resolve) =>
                    requestAnimationFrame(() => {
                        const canvas = document.querySelector('canvas')!;
                        // As large as a phone shows a town.
                        const zoom = Math.min(1.7, canvas.clientHeight / 800) * (canvas.width / canvas.clientWidth);
                        const copy = Object.assign(document.createElement('canvas'), { width: 5, height: 5 });
                        const pen = copy.getContext('2d')!;
                        pen.drawImage(canvas, canvas.width / 2 + x * zoom - 2.5, canvas.height / 2 + y * zoom - 2.5, 5, 5, 0, 0, 5, 5);
                        const { data } = pen.getImageData(0, 0, 5, 5);
                        resolve(Math.max(...Array.from({ length: 25 }, (_, i) => (data[i * 4] + data[i * 4 + 1]) / 2)));
                    }),
                ),
            { x: fly.x - middle.x, y: fly.y - middle.y },
        );
    const open = async (time: string) => {
        await wayHome(page, made, time, owner);
        await page.goto(href(made, 'guild'));
        await ready(page);
        await page.waitForTimeout(500);
        return shine();
    };
    const [noon, night] = [await open('noon'), await open('night')];
    await page.waitForTimeout(1200);
    expect(await shine(), 'it stands').toBeCloseTo(night, 5);
    await changed(page, 'hushwood-2', (data) => delete data.fireflies);
    expect(night, 'brighter than the ground there').toBeGreaterThan((await open('night')) + 60);
    expect(await open('noon'), 'none by day').toBeCloseTo(noon, 5);
});

test('under water: light wanders over the floor and fish and bubbles go by; with reduced motion the Room is as it was painted', async ({ page, request }) => {
    const made = await makeStory(request);
    await indoors(page, made, 'noon');
    const underwater: PaintedRoomData['underwater'] = {
        ripples: { colour: [1, 1, 1], strength: { day: 0.6, evening: 0.6, night: 0.6 }, seconds: 12 },
        bubbles: { size: { from: 8, to: 13 }, alpha: { day: 1, evening: 1, night: 1 }, wells: [{ col: 4, row: 10, up: 4, rise: 120, count: 8, seconds: 4, across: 12 }] },
        shoals: [{ col: 6, row: 9.5, cols: 2, rows: 1.5, seconds: 20, spread: 0.6, up: { from: 30, to: 60 }, length: 21, fish: [{ count: 6, back: [0.9, 0.5, 0.2], belly: [1, 0.9, 0.7] }] }],
        weed: { pictures: ['pew'], most: 6, seconds: 6 },
    };
    let water = true;
    await changed(page, 'cathedral-1', (data) => {
        // Nobody walks there meanwhile.
        Object.assign(data.townspeople, { people: [], walkers: [], tables: [] });
        if (water) data.underwater = underwater;
    });
    const shot = () =>
        page.evaluate(
            () =>
                new Promise<number[]>((resolve) =>
                    requestAnimationFrame(() => {
                        const small = Object.assign(document.createElement('canvas'), { width: 195, height: 422 });
                        const pen = small.getContext('2d')!;
                        pen.drawImage(document.querySelector('canvas')!, 0, 0, 195, 422);
                        resolve(Array.from(pen.getImageData(0, 0, 195, 422).data));
                    }),
                ),
        );
    const share = (a: number[], b: number[]) => a.filter((one, i) => Math.abs(one - b[i]) > 12).length / a.length;
    const open = async (motion: 'reduce' | 'no-preference') => {
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto(href(made, 'cathedral'));
        await ready(page);
        await page.waitForTimeout(800);
        // Smaller once the browser is found slow: nothing of it is compared with itself a second later.
        const before = await shot();
        await page.waitForTimeout(1500);
        return [before, await shot()];
    };
    const [moved, later] = await open('no-preference');
    expect(share(moved, later), 'the water moves').toBeGreaterThan(0.01);
    const [stands, still] = await open('reduce');
    expect(share(stands, still), 'nothing moves').toBeLessThan(0.0005);
    water = false;
    const [painted, calm] = await open('no-preference');
    expect(share(painted, calm), 'far less than the water does').toBeLessThan(share(moved, later) / 4);
    const [dry] = await open('reduce');
    expect(share(stands, dry), 'as it was painted').toBeLessThan(0.0005);
});

// ---- the way out at first look ---------------------------------------------------------------------------------------

const wayOut = (page: Page) => page.locator('[data-way]');

test('whoever opens a Room sees a way out of it: never over the owner or a button, gone with the first step, and a tap on it walks there', async ({ page, request }) => {
    const made = await makeStory(request);
    /** The middle of the glade, by the bridge, and low on the screen where the picture ends. */
    for (const owner of [null, [37, 30], [36, 45.5]] as Array<[number, number] | null>) {
        await wayHome(page, made, 'evening', owner);
        for (const width of [320, 390]) {
            await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
            await page.goto(href(made, 'guild'));
            await ready(page);
            await expect(wayOut(page)).toHaveText('Take the road to Brambleford');
            await expect(wayOut(page)).toBeVisible();
            const on = await wayOut(page).evaluate((label) => {
                const { left, top, right, bottom } = label.getBoundingClientRect();
                const others = [...document.querySelectorAll('header > *, [data-hint], [data-dpad], [data-label]')].filter((one) => {
                    const box = one.getBoundingClientRect();
                    return box.width > 0 && left < box.right && right > box.left && top < box.bottom && bottom > box.top;
                });
                return { others: others.map((one) => one.textContent), inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight };
            });
            expect(on).toEqual({ others: [], inside: true });
        }
    }
    await page.setViewportSize(PHONE.viewport);
    await wayHome(page, made, 'evening');
    await page.goto(href(made, 'guild'));
    await ready(page);
    // The owner is in the middle, 52 px of the drawing over their feet.
    const box = (await wayOut(page).boundingBox())!;
    expect(box.x > 195 + 19 || box.x + box.width < 195 - 19 || box.y > 422 + 56 || box.y + box.height < 422 - 15).toBe(true);
    await page.getByRole('button', { name: 'Walk up and right' }).tap();
    await expect(wayOut(page)).toHaveCount(0);
    await page.waitForTimeout(1500);
    await expect(wayOut(page), 'only at first look').toHaveCount(0);

    await page.goto(href(made, 'guild'));
    await ready(page);
    await wayOut(page).tap();
    await expect(page.getByRole('application', { name: 'Brambleford', exact: true })).toBeVisible({ timeout: 60_000 });
    await ready(page);
    // They stand at the road back; the village's own first open door is that one.
    await expect(label(page)).toHaveAttribute('data-words', 'Take the forest road');
    await expect(wayOut(page), 'not twice').toHaveCount(0);
});

test('at one of many doors only that door has a label; away from all of them the first one is named', async ({ page, request }) => {
    const made = await makeStory(request);
    let owner = { col: 8, row: 1.5 };
    await rooms(page, made, { open: ['cathedral', 'guild'] });
    await page.route(/\/rooms\/\d+$/, (route) =>
        route.fulfill({
            json: {
                place: { id: made.places.valcrest, name: NAMES.valcrest, floor: null, x: null, y: null },
                room: null,
                currentPlaceId: made.places.valcrest,
                owner,
                characters: [],
                kind: 'painted',
                painted: { key: 'valcrest-4', timeOfDay: 'evening', doors: [{ key: 'cathedral', toPlaceId: made.places.cathedral, open: true }, { key: 'palace', toPlaceId: made.places.guild, open: true }] },
            },
        }),
    );
    await page.goto(href(made));
    await ready(page);
    await expect(label(page)).toHaveAttribute('data-words', 'Go up to the palace');
    await page.waitForTimeout(500);
    await expect(wayOut(page)).toHaveCount(0);
    owner = { col: 20, row: 24 };
    await page.goto(href(made));
    await ready(page);
    await expect(wayOut(page)).toHaveText('Enter the Cathedral');
});

test('the door to where the story is comes before the first one', async ({ page, request }) => {
    const made = await makeStory(request);
    await wayHome(page, made, 'noon', null, [], 'cathedral');
    await page.goto(href(made, 'guild'));
    await ready(page);
    await expect(wayOut(page)).toHaveText('Go home');
    const line = page.locator('[data-story-chip]');
    await expect(line).toHaveText("The story is at Rin's Lakeside Cottage.");
    await line.tap();
    await expect(page.getByRole('application', { name: "Rin's Lakeside Cottage", exact: true })).toBeVisible({ timeout: 60_000 });
});

test('with no door towards the story, the line that says where it is leads to the World Map', async ({ page, request }) => {
    const made = await makeStory(request);
    await wayHome(page, made, 'noon', null, [], 'valcrest');
    await page.goto(href(made, 'cathedral'));
    await ready(page);
    await page.getByRole('button', { name: 'The story is at Valcrest.' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${made.storyId}/map\\?chat=${made.chatId}$`), { timeout: 60_000 });
    await page.goBack();
    await expect(page.getByRole('application', { name: "Rin's Lakeside Cottage", exact: true })).toBeVisible({ timeout: 60_000 });
});

test('a Room with a closed first door shows the next; with none open it says so and leads back to the World Map', async ({ page, request }) => {
    const made = await makeStory(request);
    await wayHome(page, made, 'noon', null, ['forest-road']);
    await page.goto(href(made, 'guild'));
    await ready(page);
    await expect(wayOut(page)).toHaveText('Go home');
    await wayHome(page, made, 'noon', null, ['forest-road', 'home-path']);
    await page.goto(href(made, 'guild'));
    await ready(page);
    const hint = page.locator('[data-hint]');
    await expect(hint).toContainText('No door here is open yet.');
    await expect(wayOut(page)).toHaveCount(0);
    await hint.getByRole('link', { name: 'Back to the World Map' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${made.storyId}/map`));
});
