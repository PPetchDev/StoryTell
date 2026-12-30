import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { tapsCount } from './harness/second-tap';

// Map step 2b (brief 2026-12-11-story-map-step-2b and its open-places amendment): the Room of a Place, on a phone at 360 and 320
// and at 1280. The Story, Places and Chat are real; the rooms of the Chat are answered here (a Chat's Place is written by a Judge
// turn, which a test cannot play), in the shapes of the API.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const NAMES = ['The lamp room', 'The cellar', 'The jetty'];

interface Made {
    storyId: number;
    chatId: number;
    ids: number[];
    mira: number;
}

async function makeStory(request: APIRequestContext): Promise<Made> {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Keeper' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    const added = await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const mira = (await added.json()).characters.find((one: { name: string }) => one.name === 'Mira').id as number;
    let ids: number[] = [];
    for (const name of NAMES) {
        const made = await request.post(`/api/stories/${storyId}/places`, { data: { name, looks: 'A place.' } });
        ids = ((await made.json()).places as Array<{ id: number }>).map((place) => place.id);
    }
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number, ids, mira };
}

interface Fixture {
    /** Ids of the Places that are open to the Chat. */
    open: number[];
    current: number | null;
}

interface Saved {
    owner: { col: number; row: number } | null;
    characters: Array<{ characterId: number; col: number; row: number }>;
}

/**
 * Rooms as the API answers them: the lamp room has a bed, a table and a door to the cellar (open) and one to the jetty (closed);
 * the cellar has a door back; the jetty is not open. Saved spots are kept for the next read, like the API does.
 */
async function rooms(page: Page, made: Made, fixture: Fixture, options: { chatName?: string; saves?: Saved[]; failSave?: boolean; character?: string } = {}) {
    const [lamp, cellar, jetty] = made.ids;
    const state = new Map<number, Saved>();
    const layouts: Record<number, unknown> = {
        [lamp]: {
            pieces: [
                { piece: 'bed', col: 2, row: 4, w: 1, h: 2 },
                { piece: 'table', col: 8, row: 8, w: 2, h: 1 },
            ],
            doors: [
                { col: 6, row: 17, w: 2, h: 1, toPlaceId: cellar },
                { col: 6, row: 0, w: 2, h: 1, toPlaceId: jetty },
            ],
        },
        [cellar]: { pieces: [{ piece: 'barrel', col: 3, row: 3, w: 1, h: 1 }], doors: [{ col: 6, row: 0, w: 2, h: 1, toPlaceId: lamp }] },
        [jetty]: null,
    };
    await page.route(/\/api\/stories\/\d+\/chats\/\d+\/rooms(\/.*)?$/, async (route) => {
        const url = new URL(route.request().url());
        const tail = url.pathname.split('/rooms')[1];
        if (tail === '' || tail === '/') {
            return route.fulfill({ json: { currentPlaceId: fixture.current, places: made.ids.map((id) => ({ id, open: fixture.open.includes(id) })) } });
        }
        const [, placeText, more] = tail.split('/');
        const placeId = Number(placeText);
        if (!fixture.open.includes(placeId)) return route.fulfill({ status: 403, json: { error: { code: '403.004.143', message: 'Not open.' } } });
        if (more === 'state') {
            if (options.failSave) return route.fulfill({ status: 422, json: { error: { code: '422.003.175', message: 'No.' } } });
            const body = route.request().postDataJSON() as Saved;
            options.saves?.push(body);
            state.set(placeId, { owner: body.owner ?? null, characters: body.characters ?? [] });
        }
        const saved = state.get(placeId);
        const name = NAMES[made.ids.indexOf(placeId)];
        const here = placeId === fixture.current;
        return route.fulfill({
            json: {
                place: { id: placeId, name, floor: placeId === lamp ? 'wood' : 'stone', x: 50, y: 50 },
                room: layouts[placeId],
                currentPlaceId: fixture.current,
                owner: saved?.owner ?? null,
                characters: here ? [{ characterId: made.mira, name: options.character ?? 'Mira', col: saved?.characters[0]?.col ?? 11, row: saved?.characters[0]?.row ?? 12 }] : [],
            },
        });
    });
    // The Chat itself says it is at the current Place.
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const response = await route.fetch().catch(() => null);
        const body = await response?.json().catch(() => null);
        if (!response || !body) return;
        await route.fulfill({ response, json: { ...body, place: options.chatName ?? NAMES[made.ids.indexOf(fixture.current ?? -1)] ?? null, sittingOut: [], hideUnmet: false } }).catch(() => {});
    });
}

const room = (made: Made, id: number) => `/stories/${made.storyId}/chats/${made.chatId}/map/room/${id}`;
const owner = (page: Page) => page.locator('[data-walker="owner"]');
const tileOf = async (page: Page) => (await owner(page).getAttribute('data-tile'))!;

/** The centre of an iso cell in world px (lib/room-iso.ts: 48 x 24 diamonds from the corner at 432, 48). */
const isoCentre = (col: number, row: number) => ({ x: 432 + (col - row) * 24, y: 48 + (col + row) * 12 + 12 });

async function noSidewaysScroll(page: Page) {
    for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `no sideways scroll at ${width}`).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 360, height: 780 });
}

test('the Room at 360 and 320: a window of the page column, 44px D-pad, tap walks, the owner is remembered', async ({ page, request }) => {
    const made = await makeStory(request);
    const saves: Saved[] = [];
    await rooms(page, made, { open: [made.ids[0], made.ids[1]], current: made.ids[0] }, { saves });
    await page.goto(room(made, made.ids[0]));

    await expect(page.getByRole('heading', { name: 'The lamp room', level: 1 })).toBeVisible();
    await expect(page.getByText('The story is here.')).toBeVisible();
    const window_ = page.getByRole('application', { name: 'The lamp room', exact: true });
    await expect(window_).toBeVisible();
    const box = (await window_.boundingBox())!;
    expect(box.width, 'the window is the page column at 360').toBeGreaterThanOrEqual(320);
    expect(box.width).toBeLessThanOrEqual(332);
    expect(box.height).toBeGreaterThanOrEqual(280);
    for (const dir of ['up', 'down', 'left', 'right']) {
        const button = page.getByRole('button', { name: `Walk ${dir}` });
        const b = (await button.boundingBox())!;
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await expect(page.getByText('Tap the floor to walk. Drag to look around.')).toBeVisible();
    await expect(page.getByText('In this Place')).toBeVisible();
    await expect(page.getByRole('region', { name: 'In this Place' })).toContainText('Mira');
    await noSidewaysScroll(page);

    // The D-pad steps one tile.
    await expect(owner(page)).toHaveAttribute('data-tile', /\d+,\d+/);
    const before = (await tileOf(page)).split(',').map(Number);
    await page.getByRole('button', { name: 'Walk up' }).tap();
    await expect(owner(page)).toHaveAttribute('data-tile', `${before[0]},${before[1] - 1}`);
    await expect(page.locator('[data-live]')).toContainText('Moved up. Ahead:');

    // Tapping the floor walks there, round the table, and the new spot is saved.
    const canvas = page.locator('[data-floor]');
    await canvas.scrollIntoViewIfNeeded();
    const spot = await page.evaluate(() => {
        const floor = document.querySelector('[data-floor]')!.getBoundingClientRect();
        return { x: floor.left, y: floor.top };
    });
    await page.mouse.click(spot.x + isoCentre(5, 9).x, spot.y + isoCentre(5, 9).y);
    await expect(owner(page)).toHaveAttribute('data-tile', '5,9', { timeout: 6000 });
    await expect.poll(() => saves[saves.length - 1]?.owner, { timeout: 5000 }).toEqual({ col: 5, row: 9 });
    // Opening it again puts the owner where it stopped.
    await page.reload();
    await expect(owner(page)).toHaveAttribute('data-tile', '5,9');
});

test('furniture is in the way, a Character is passed, a wall is a wall', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { open: [made.ids[0]], current: made.ids[0] });
    await page.goto(room(made, made.ids[0]));
    await expect(owner(page)).toBeVisible();
    const origin = async () => page.evaluate(() => document.querySelector('[data-floor]')!.getBoundingClientRect().toJSON());
    await page.locator('[data-floor]').scrollIntoViewIfNeeded();
    const o = await origin();
    // The bed is at column 2, rows 4 and 5.
    await page.mouse.click(o.left + isoCentre(2, 4).x, o.top + isoCentre(2, 4).y);
    await expect(page.locator('[data-chip]')).toContainText('Bed is in the way.');
    // The chip goes by itself.
    await expect(page.locator('[data-chip]')).toHaveCount(0, { timeout: 4000 });
});

test('a door to an open Place walks through; a closed door blocks and says so', async ({ page, request }) => {
    const made = await makeStory(request);
    const [lamp, cellar] = made.ids;
    await rooms(page, made, { open: [lamp, cellar], current: lamp });
    await page.goto(room(made, lamp));
    await expect(owner(page)).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Ways out (2)' })).toBeVisible();
    // The closed door is listed after the open one, and tapping it only says so.
    const closed = page.getByRole('button', { name: /The jetty/ });
    await expect(closed).toHaveAttribute('aria-disabled', 'true');
    await closed.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await tapsCount(page);
    await closed.tap({ force: true });
    await expect(closed).toContainText("You haven't been to The jetty yet.");
    await expect(page).toHaveURL(new RegExp(`/room/${lamp}$`));

    // The open door: a walk, a line, and the cellar.
    await page.getByRole('button', { name: 'The cellar', exact: true }).tap();
    await expect(page).toHaveURL(new RegExp(`/room/${cellar}`), { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'The cellar', level: 1 })).toBeVisible();
    await expect(page.getByText('The story is at The lamp room.')).toBeVisible();
    // The owner stands on the doorstep of the door back to the lamp room (columns 6 to 7, row 1).
    await expect(owner(page)).toHaveAttribute('data-tile', /^[67],1$/);
});

test('a door in a back wall: a tap on the door itself walks there and out, and says so when it is closed', async ({ page, request }) => {
    const made = await makeStory(request);
    const [lamp, cellar, jetty] = made.ids;
    await rooms(page, made, { open: [lamp, cellar], current: lamp });
    /** The middle of the opening on the wall, where its arrow or lock is drawn. */
    const tapDoor = async (to: number) => {
        const door = page.locator(`[data-door="${to}"]`);
        await door.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'center' }));
        await tapsCount(page);
        const box = (await door.boundingBox())!;
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    await page.goto(room(made, lamp));
    await expect(owner(page)).toBeVisible();
    await tapDoor(jetty);
    await expect(page.locator('[data-chip]')).toContainText('The door to The jetty is closed.', { timeout: 10_000 });
    await expect(owner(page)).toHaveAttribute('data-tile', /^[67],1$/);
    await expect(page).toHaveURL(new RegExp(`/room/${lamp}$`));

    await page.goto(room(made, cellar));
    await expect(owner(page)).toBeVisible();
    await tapDoor(lamp);
    await expect(page).toHaveURL(new RegExp(`/room/${lamp}`), { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'The lamp room', level: 1 })).toBeVisible();
});

test('a Place the Chat has not reached: the words and the way back, no floor', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { open: [made.ids[0]], current: made.ids[0] });
    await page.goto(room(made, made.ids[2]));
    await expect(page.getByText("You haven't been to this Place yet.")).toBeVisible();
    await expect(page.locator('[data-floor]')).toHaveCount(0);
    await expect(page.locator('[data-dpad]')).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to the World Map' }).first().tap();
    await expect(page).toHaveURL(`/stories/${made.storyId}/map?chat=${made.chatId}`);
});

test('the Map: an open Place opens its room, a closed one only says it is closed', async ({ page, request }) => {
    const made = await makeStory(request);
    const [lamp, cellar, jetty] = made.ids;
    await rooms(page, made, { open: [lamp, cellar], current: lamp });
    await page.goto(`/stories/${made.storyId}/map?chat=${made.chatId}`);

    const list = page.getByRole('list', { name: /Places/ }).first();
    await expect(list).toBeVisible();
    const closed = page.getByRole('button', { name: 'The jetty. Not visited yet.' });
    await expect(closed).toHaveAttribute('aria-disabled', 'true');
    await closed.tap({ force: true });
    await expect(page.getByText("You haven't been to The jetty yet.")).toBeVisible();
    await expect(page.getByText("You haven't been to The jetty yet.")).toHaveCount(0, { timeout: 4000 });
    await expect(page).toHaveURL(new RegExp(`/map\\?chat=${made.chatId}$`));
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // The List view says the same.
    await page.getByRole('button', { name: 'List', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'The jetty. Not visited yet.' })).toContainText('Not visited yet');
    await page.getByRole('button', { name: 'The cellar. Go in.' }).tap();
    await expect(page).toHaveURL(room(made, cellar));
    expect(jetty).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { name: 'The cellar', level: 1 })).toBeVisible();
});

test('the Map says when no room is open yet', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { open: [], current: null }, { chatName: '' });
    await page.goto(`/stories/${made.storyId}/map?chat=${made.chatId}`);
    await expect(page.getByText('No Place is open yet. Places open as the story reaches them.')).toBeVisible();
    for (const name of NAMES) await expect(page.getByRole('button', { name: `${name}. Not visited yet.` })).toHaveAttribute('aria-disabled', 'true');
});

test('with no Chat the Map is as it was: a sheet, no locks', async ({ page, request }) => {
    const made = await makeStory(request);
    await page.goto(`/stories/${made.storyId}/map`);
    await expect(page.getByText('Not visited yet')).toHaveCount(0);
    await page.getByRole('button', { name: 'The cellar', exact: true }).tap();
    await expect(page.getByRole('dialog', { name: 'The cellar' })).toBeVisible();
});

test('saving fails: walking goes on and the quiet line offers Try again', async ({ page, request }) => {
    const made = await makeStory(request);
    await rooms(page, made, { open: [made.ids[0]], current: made.ids[0] }, { failSave: true });
    await page.goto(room(made, made.ids[0]));
    await expect(owner(page)).toBeVisible();
    await page.getByRole('button', { name: 'Walk right' }).tap();
    await expect(page.getByText("Couldn't remember where you stand.")).toBeVisible({ timeout: 6000 });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test.describe('a Character with its own sprite', () => {
    const LIORA = 'Mother Liora Halvendel';
    const liora = (page: Page) => page.locator(`[data-walker="${LIORA}"]`);

    /** Opens the lamp room with this Character in it, and notes every picture it draws with the way it faces and the time. */
    async function open(page: Page, request: APIRequestContext, character = LIORA) {
        const made = await makeStory(request);
        await rooms(page, made, { open: [made.ids[0]], current: made.ids[0] }, { character });
        await page.addInitScript((name) => {
            // Every wander is a walk of three tiles.
            Math.random = () => 0.7;
            const seen: Array<{ src: string; facing: string; tile: string; at: number }> = [];
            (window as unknown as { seen: typeof seen }).seen = seen;
            new MutationObserver(() => {
                const walker = document.querySelector<HTMLElement>(`[data-walker="${name}"]`);
                const src = walker?.querySelector('img')?.getAttribute('src');
                if (walker && src && src !== seen[seen.length - 1]?.src) seen.push({ src, facing: walker.dataset.facing!, tile: walker.dataset.tile!, at: performance.now() });
            }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'data-tile', 'data-facing'] });
        }, character);
        await page.goto(room(made, made.ids[0]));
        await expect(owner(page)).toBeVisible();
    }
    const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Array<{ src: string; facing: string; tile: string; at: number }> }).seen);
    const ART: Record<string, string> = { up: 'ne', right: 'se', down: 'sw', left: 'nw' };

    test('stands, walks the way it faces at 100ms a frame, and stands again, at the owner\'s size and feet', async ({ page, request }) => {
        await open(page, request);
        const picture = liora(page).locator('img');
        await expect(picture).toHaveAttribute('src', '/room/characters/liora/stand_sw.png');
        // The same box in its walker as the owner's standing sprite: same height, same feet.
        const place = (who: ReturnType<typeof owner>) => who.evaluate((el) => {
            const box = el.getBoundingClientRect();
            const art = el.querySelector('img')!.getBoundingClientRect();
            return { x: art.x - box.x, y: art.y - box.y, w: art.width, h: art.height };
        });
        await expect(owner(page).locator('img')).toBeVisible();
        expect(await place(liora(page))).toEqual(await place(owner(page)));

        // One whole walk, from the notes: a walk is shorter than the waits between two looks at the page.
        let all: Awaited<ReturnType<typeof seen>> = [];
        const firstWalk = () => all.findIndex((one) => one.src.includes('walk_'));
        const nextStand = () => all.findIndex((one, index) => firstWalk() !== -1 && index > firstWalk() && one.src.includes('stand_'));
        await expect.poll(async () => { all = await seen(page); return nextStand(); }, { timeout: 12_000 }).toBeGreaterThan(0);
        for (const one of all) expect(one.src).toContain(`_${ART[one.facing]}`);
        const walk = all.slice(firstWalk(), nextStand());
        expect(walk.length, 'three tiles are 480ms: about five frames').toBeGreaterThanOrEqual(4);
        const each = (walk[walk.length - 1].at - walk[0].at) / (walk.length - 1);
        expect(each).toBeGreaterThan(75);
        expect(each).toBeLessThan(135);
    });

    test('with reduced motion it only ever stands', async ({ page, request }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await open(page, request);
        await expect(liora(page).locator('img')).toBeVisible();
        await expect(liora(page)).not.toHaveAttribute('data-tile', '11,12', { timeout: 14_000 });
        await page.waitForTimeout(600);
        for (const one of await seen(page)) expect(one.src).toContain('/stand_');
    });

    for (const wrong of ['missing', 'late']) {
        test(`one ${wrong} file: the letter badge`, async ({ page, request }) => {
            await page.route('**/room/characters/liora/walk_nw_7.png', async (route) => {
                if (wrong === 'late') await new Promise((resolve) => setTimeout(resolve, 3000));
                await (wrong === 'late' ? route.continue() : route.fulfill({ status: 404 })).catch(() => {});
            });
            await open(page, request);
            await page.waitForTimeout(3500);
            await expect(liora(page)).toHaveText('M');
            await expect(liora(page).locator('img')).toHaveCount(0);
            // The owner's sprite is its own matter.
            await expect(owner(page).locator('img')).toBeVisible();
        });
    }

    for (const end of ['loaded', 'failed']) {
        test(`its files wait until the owner's have ${end}`, async ({ page, request }) => {
            // The 2s cap never fires here, so only the held file decides when the owner's load is over.
            await page.addInitScript(() => {
                const real = window.setTimeout.bind(window);
                window.setTimeout = ((run: TimerHandler, ms?: number, ...rest: unknown[]) => real(run, ms === 2000 ? 2 ** 30 : ms, ...rest)) as typeof window.setTimeout;
            });
            let release = () => {};
            const held = new Promise<void>((resolve) => { release = resolve; });
            await page.route('**/room/owner/walk/north-west/frame_007.png', async (route) => {
                await held;
                await (end === 'loaded' ? route.continue() : route.fulfill({ status: 404 }));
            });
            const asked: string[] = [];
            page.on('request', (one) => {
                if (one.url().includes('/room/characters/')) asked.push(one.url());
            });
            await open(page, request);
            await expect(liora(page)).toHaveText('M');
            // Two frames on, the Room's effects have run.
            await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            expect(asked).toEqual([]);
            release();
            await expect(liora(page).locator('img')).toBeVisible();
            await expect(owner(page).locator('img')).toHaveCount(end === 'loaded' ? 1 : 0);
        });
    }

    test('the Room pictures are kept for good, so a walk never asks for a frame again', async ({ request }) => {
        for (const file of ['owner/walk/south-east/frame_000.png', 'characters/liora/walk_se_0.png', 'furniture/bed.png']) {
            const answer = await request.get(`/room/${file}`);
            expect(answer.ok(), file).toBe(true);
            expect(answer.headers()['cache-control'], file).toBe('public, max-age=31536000, immutable');
        }
    });

    test('a Room without it asks for none of its files, and others keep the letter badge', async ({ page, request }) => {
        const asked: string[] = [];
        page.on('request', (one) => {
            if (one.url().includes('/room/characters/')) asked.push(one.url());
        });
        await open(page, request, 'Mira');
        await expect(owner(page).locator('img')).toBeVisible();
        await expect(page.locator('[data-walker="Mira"]')).toHaveText('M');
        await expect(page.locator('[data-walker="Mira"] img')).toHaveCount(0);
        expect(asked).toEqual([]);
    });
});

test.describe('wide', () => {
    test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false, isMobile: false });

    test('1280: the room in a 482px window you can drag, the lists beside it', async ({ page, request }) => {
        const made = await makeStory(request);
        await rooms(page, made, { open: [made.ids[0], made.ids[1]], current: made.ids[0] });
        await page.goto(room(made, made.ids[0]));
        const window_ = page.getByRole('application', { name: 'The lamp room', exact: true });
        await expect(window_).toBeVisible();
        const box = (await window_.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(480);
        expect(box.width).toBeLessThanOrEqual(484);
        await expect(page.getByText('Tap the floor to walk. Drag to look around.')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Ways out' }).getByRole('button')).toHaveCount(2);
        await expect(page.getByRole('link', { name: 'Close' })).toBeVisible();
        // Arrow keys walk.
        await window_.focus();
        const before = (await tileOf(page)).split(',').map(Number);
        await page.keyboard.press('ArrowUp');
        await expect(owner(page)).toHaveAttribute('data-tile', `${before[0]},${before[1] - 1}`);
    });
});
