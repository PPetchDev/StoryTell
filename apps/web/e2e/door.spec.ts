import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { barLine, book, closeDoor, door, doorItem, DoorItem, openDoor, openDoorPage } from './harness/door';

// "About this Chat", the one door of the Chat's bar (brief 2026-12-24-app-rework-step-2-door), on a phone with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const PLACE = 'The old bathhouse under the railway bridge by the river';
const TITLE = 'The keeper, the lamp and the long night of the storm';
const JUDGE = JSON.stringify({ bond_changes: [{ from: 'Mira', to: 'user', label: 'Wary ally' }], arc_steps: [], scene: { reason: 'Not yet.', move_on: false }, time_of_day: 'evening', details: { place: PLACE, weather: 'rain', outfits: [] } });

const madeStories: number[] = [];
test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
});

/** A Story with a Scene and two Characters, and a Chat a few replies long. */
async function playedChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Lighthouse' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse.', opening: 'The lamp is out.\n\n@Mira: Boots off, keeper.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    for (const name of ['Mira', 'Kai']) await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    await request.post(`/api/stories/${storyId}/scenes`, { data: { name: 'Arrival', situation: 'Get to the lamp room.' } });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    await request.delete(FAKE);
    const turns = [1, 2, 3, 4];
    const reply = (n: number) => `Reply ${n} begins.\n\n${Array.from({ length: 8 }, (_, line) => `Line ${line + 1} of reply ${n} tells of the rain.`).join('\n\n')}`;
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: turns.map((n) => ({ text: reply(n), model: 'glm-5.3' })) } });
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: turns.map(() => JUDGE) } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: turns.map(() => '{"operations":[]}') } });
    for (const n of turns) {
        expect((await request.post(`/api/stories/${storyId}/chats/${chatId}/messages`, { data: { text: `I wait, ${n}.` } })).ok()).toBe(true);
        await expect
            .poll(async () => {
                const last = (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).messages.at(-1);
                return `${last.judge?.status}/${last.memory?.status}`;
            })
            .toBe('done/done');
    }
    return { storyId, chatId };
}

const depth = (page: Page) => page.evaluate(() => window.history.length);

test('the bar is Back, the title over where and when, and the book; the time is never cut at 320, and no strip is under it', async ({ page, request }) => {
    const { storyId, chatId } = await playedChat(request);
    await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { title: TITLE } });
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const bar = page.locator('main > header');
    await expect(barLine(page)).toHaveText(`${PLACE}, evening`);
    await expect(bar.getByRole('button')).toHaveCount(2);
    await expect(bar.getByRole('link')).toHaveCount(1);
    for (const width of [320, 360, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        const edges = (await bar.boundingBox())!;
        expect(edges.height).toBeLessThanOrEqual(62);
        for (const control of [bar.getByRole('link', { name: 'Back to the Story' }), book(page)]) {
            const box = (await control.boundingBox())!;
            expect(box.width).toBeGreaterThanOrEqual(44);
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
        }
        // The time is whole, and ends before the book.
        const time = barLine(page).locator('span').last();
        await expect(time).toHaveText(', evening');
        expect(await time.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        const box = (await time.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual((await book(page).boundingBox())!.x);
        const thread = (await page.getByRole('region', { name: 'Messages' }).boundingBox())!;
        expect(thread.y - (edges.y + edges.height)).toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    // The title opens the door too, and focus comes back to the book.
    await page.setViewportSize({ width: 390, height: 844 });
    await bar.locator('[data-bar-title]').tap();
    await expect(door(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(door(page)).toHaveCount(0);
    await expect(book(page)).toBeFocused();
});

test('the door is one screen at 390 with no scrolling: the Characters with their Bond word, six rows with what is in them, the switch', async ({ page, request }) => {
    // Measured where it stands, not while it slides in.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { storyId, chatId } = await playedChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const sheet = await openDoor(page);
    await expect(sheet.locator('[data-door-row]')).toHaveText([
        `Where you are ${PLACE}, evening, rain`,
        'What has happened Memory, how they feel, loose ends',
        /^Pictures /,
        "Steer the story Cue, note, who's in, ending",
        /^Find in this Chat /,
        'This Chat Text size, name, who you play, copies',
    ]);
    const faces = sheet.getByRole('group', { name: 'Characters' });
    await expect(faces.getByRole('button', { name: /^Mira/ })).toHaveText(/Mira\s*Wary ally/);
    expect(await sheet.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
    const box = (await sheet.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    for (const row of await sheet.locator('[data-door-row]').all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(58);
    await expect(sheet.getByRole('group', { name: 'How the story is shown' })).toBeInViewport({ ratio: 1 });

    // A shorter phone: lower rows, still 44px or more.
    await page.setViewportSize({ width: 360, height: 640 });
    for (const row of await sheet.locator('[data-door-row]').all()) expect(Math.round((await row.boundingBox())!.height)).toBe(52);
    expect(await sheet.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);

    // From 1024px, a panel at the right edge, as tall as the screen.
    await page.setViewportSize({ width: 1280, height: 800 });
    const panel = (await sheet.boundingBox())!;
    expect(Math.round(panel.width)).toBe(420);
    expect(Math.round(panel.x + panel.width)).toBe(1280);
    expect(Math.round(panel.height)).toBe(800);

    // A face opens the profile, and closing it comes back to the book.
    await page.setViewportSize({ width: 390, height: 844 });
    await faces.getByRole('button', { name: /^Mira/ }).tap();
    await expect(page.getByRole('dialog', { name: 'Mira' })).toBeVisible();
    await expect(door(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(book(page)).toBeFocused();
});

test("Android's Back and Escape go one step up, × closes all, and the Chat keeps its place", async ({ page, request }) => {
    const { storyId, chatId } = await playedChat(request);
    await page.goto(`/stories/${storyId}/chats`);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const thread = page.getByRole('region', { name: 'Messages' });
    await expect(thread).toContainText('Reply 4 begins.');
    await thread.evaluate((element) => element.scrollTo(0, 300));
    const steps = await depth(page);

    // Page, page, then up again: focus on the row each came from.
    const runs = await openDoorPage(page, 'What runs by itself');
    await expect(runs.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
    await page.goBack();
    const thisChat = page.getByRole('dialog', { name: 'This Chat', exact: true });
    await expect(thisChat.getByRole('button', { name: /^What runs by itself/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(door(page).getByRole('button', { name: /^This Chat/ })).toBeFocused();
    await page.goBack();
    await expect(page.locator('[data-door-page]')).toHaveCount(0);
    await expect(book(page)).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/chats/${chatId}$`));

    // The Back button in the page's head, then × from a page: all of it closes.
    await (await openDoorPage(page, 'Steer the story')).getByRole('button', { name: 'Back', exact: true }).tap();
    await door(page).getByRole('button', { name: /^What has happened/ }).tap();
    await page.getByRole('dialog', { name: 'What has happened' }).getByRole('button', { name: 'Close', exact: true }).tap();
    await expect(page.locator('[data-door-page]')).toHaveCount(0);
    await expect(book(page)).toBeFocused();

    // Escape twice at once from a page goes no further than the Chat.
    await openDoorPage(page, 'Steer the story');
    await page.evaluate(() => {
        for (let n = 0; n < 3; n++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await expect(page.locator('[data-door-page]')).toHaveCount(0);
    await page.waitForTimeout(200);
    await expect(page).toHaveURL(new RegExp(`/chats/${chatId}$`));
    expect(await thread.evaluate((element) => element.scrollTop)).toBe(300);

    // Reloaded with a page open, the Chat opens with the door closed; Back leaves the Chat in one step.
    await openDoorPage(page, 'This Chat');
    await page.reload();
    await expect(thread).toBeVisible();
    await expect(page.locator('[data-door-page]')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (window.history.state as { storytellDoor?: unknown }).storytellDoor ?? null)).toBeNull();
    expect(steps).toBeGreaterThan(0);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/stories/${storyId}/chats$`));
});

test('Back from the Map, the pictures, How they feel and the Book is the Chat at the same place, with the door closed', async ({ page, request }) => {
    const { storyId, chatId } = await playedChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const thread = page.getByRole('region', { name: 'Messages' });
    // Opened at its end, it is read to its end: else the last visit would open at what is new.
    await expect.poll(() => page.evaluate((id) => localStorage.getItem(`storytell:reading:${id}`), chatId)).not.toBeNull();
    const target = page.getByText('Line 4 of reply 2 tells of the rain.');
    await target.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    const at = async () => Math.round((await target.boundingBox())!.y);
    const before = await at();
    const pages: Array<[DoorItem, RegExp]> = [
        ['Where you are', new RegExp(`/stories/${storyId}/map\\?chat=${chatId}$`)],
        ['Pictures', new RegExp(`/stories/${storyId}/gallery\\?chat=${chatId}$`)],
        ['How they feel', new RegExp(`/chats/${chatId}/dashboard$`)],
        ['Book', new RegExp(`/chats/${chatId}/book$`)],
    ];
    for (const [item, url] of pages) {
        await (await doorItem(page, item)).tap();
        await expect(page).toHaveURL(url);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.goBack();
        await expect(page).toHaveURL(new RegExp(`/chats/${chatId}$`));
        await expect(thread).toBeVisible();
        await expect(page.locator('[data-door-page]')).toHaveCount(0);
        await expect.poll(async () => Math.abs((await at()) - before), { message: `${item}: the same place` }).toBeLessThanOrEqual(1);
    }
    // Once only: opened again by itself, it is at its end.
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(page.getByText('Line 8 of reply 4 tells of the rain.')).toBeInViewport();

    // A link to a Message still opens at it, with the door closed.
    const first = (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).messages[1].id as number;
    await page.goto('/');
    await page.goto(`/stories/${storyId}/chats/${chatId}#message-${first}`);
    await expect(page.locator(`#message-${first}`)).toHaveClass(/message-target/);
    await expect(page.locator(`#message-${first}`)).toBeInViewport();
    await expect(page.locator('[data-door-page]')).toHaveCount(0);
});

test('everything the Chat menu and the strip held is found in at most three taps, and what each opens hands focus back to the book', async ({ page, request }) => {
    // 25 rows opened and closed.
    test.setTimeout(120_000);
    const { storyId, chatId } = await playedChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    // Its row, and the dialog it opens over the Chat.
    const sheets: Array<[DoorItem, string]> = [
        ['Find in this Chat', 'Find in this Chat'],
        ['Chapters', 'Chapters'],
        ['Loose ends', 'Loose ends'],
        ['People met', 'People met'],
        ['Items', 'Items'],
        ['Established facts', 'Established facts'],
        ['Conditions', 'Conditions'],
        ['Memory', 'Memory'],
        ['Cue the Narrator', 'Cue the Narrator'],
        ['Move on', 'Chapters'],
        ['Watch the story', 'Watch the story'],
    ];
    for (const [item, name] of sheets) {
        await (await doorItem(page, item)).tap();
        const sheet = page.getByRole('dialog', { name });
        await expect(sheet, item).toBeVisible();
        await expect(page.locator('[data-door-page]')).toHaveCount(0);
        await sheet.getByRole('button', { name: 'Close', exact: true }).tap();
        await expect(sheet).toHaveCount(0);
        await expect(book(page), `${item}: focus`).toBeFocused();
    }
    // The rest are there, one row each.
    for (const item of ['Previously on…', 'Lore from this Chat', "Author's note", "Who's in this Chat", 'End the story', 'Read replies aloud', 'Notebook', 'Rename', 'Book', 'Download as text', 'Show the Chat tour', 'Archive', 'Reset Chat', 'Check each reply'] as const) {
        await expect(await doorItem(page, item), item).toHaveCount(1);
        await closeDoor(page);
    }
});

test("Settings' own controls in This Chat hold the same value, and a switch keeps its value after a reload", async ({ page, request }) => {
    const { storyId, chatId } = await playedChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const sheet = await openDoorPage(page, 'This Chat');
    await expect(sheet.getByText('For every Chat on this device')).toHaveCount(3);
    await sheet.getByRole('radiogroup', { name: 'Chat text' }).getByRole('radio', { name: 'Bubbles' }).check({ force: true });
    await sheet.getByRole('radiogroup', { name: 'Pictures in the Chat' }).getByRole('radio', { name: 'Off' }).check({ force: true });
    await closeDoor(page);

    const live = await doorItem(page, 'Characters live their own lives');
    await expect(live).toHaveAttribute('aria-checked', 'true');
    await live.tap();
    await expect(live).toHaveAttribute('aria-checked', 'false');
    await page.reload();
    await expect(await doorItem(page, 'Characters live their own lives')).toHaveAttribute('aria-checked', 'false');

    await page.goto('/settings');
    await expect(page.getByRole('radiogroup', { name: 'Chat text' }).getByRole('radio', { name: 'Bubbles' })).toBeChecked();
    await expect(page.getByRole('radiogroup', { name: 'Pictures in the Chat' }).getByRole('radio', { name: 'Off' })).toBeChecked();
});

test.describe('a fast double tap', () => {
    for (const gap of [60, 180]) {
        test(`${gap} ms apart stays on the page the first tap opened, and changes nothing there`, async ({ page, request }) => {
            // Three phones, some ten double taps on each, with a wait after every one.
            test.setTimeout(150_000);
            const { storyId, chatId } = await playedChat(request);
            const chat = `/api/stories/${storyId}/chats/${chatId}`;
            const kept = async () => JSON.stringify(await (await request.get(chat)).json());
            const before = await kept();
            const writes: string[] = [];
            page.on('request', (sent) => {
                if (sent.method() !== 'GET') writes.push(`${sent.method()} ${sent.url()}`);
            });
            const looks = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => !key.includes(':reading:') && key !== 'storytell.come').sort()));
            const dialog = page.getByRole('dialog');

            /** Two taps on the same spot, as a hurried thumb makes them, then time for the second to do its harm. */
            const twice = async (name: string | RegExp) => {
                const target = dialog.getByRole('button', { name });
                await target.scrollIntoViewIfNeeded();
                await expect(page.locator('[data-tap-shield]')).toHaveCount(0);
                const box = (await target.boundingBox())!;
                const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
                await page.touchscreen.tap(x, y);
                await page.waitForTimeout(gap);
                await page.touchscreen.tap(x, y);
                await page.waitForTimeout(450);
            };
            const on = async (name: string) => {
                await expect(dialog).toHaveCount(1);
                await expect(dialog).toHaveAccessibleName(name);
            };

            for (const [width, height] of [[390, 844], [360, 640], [412, 915]]) {
                await page.setViewportSize({ width, height });
                await page.goto(`/stories/${storyId}/chats/${chatId}`);
                const settings = await looks();
                for (const [first, then] of [
                    ['This Chat', ['What runs by itself', 'Rename', 'Notebook']],
                    ['Steer the story', ["Author's note", "Who's in this Chat"]],
                    ['What has happened', []],
                ] as const) {
                    await openDoor(page);
                    await twice(new RegExp(`^${first}`));
                    await on(first);
                    for (const next of then) {
                        await twice(new RegExp(`^${next}`));
                        await on(next === 'Rename' ? 'Rename Chat' : next);
                        // Back twice goes one page back, not two.
                        await twice('Back');
                        await on(first);
                    }
                    await closeDoor(page);
                }
                await (await openDoorPage(page, 'What runs by itself')).getByRole('button', { name: /^Characters message first/ }).waitFor();
                await twice(/^Characters message first/);
                await on('Characters message first');
                await closeDoor(page);

                // A row that closes the door: the second tap does not reach what opens in its place, nor the story.
                await openDoor(page);
                await twice(/^Find in this Chat/);
                await expect(door(page)).toHaveCount(0);
                await on('Find in this Chat');
                await expect(dialog.getByRole('searchbox')).toHaveValue('');
                expect(await looks()).toBe(settings);
            }
            expect(writes).toEqual([]);
            expect(await kept()).toBe(before);
        });
    }

    test('the keyboard does not wait: Enter on a row and Enter on the page it opens both count', async ({ page, request }) => {
        const { storyId, chatId } = await playedChat(request);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await openDoor(page);
        await door(page).getByRole('button', { name: /^This Chat/ }).focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog', { name: 'This Chat', exact: true }).getByRole('button', { name: 'Back', exact: true })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(door(page)).toBeVisible();
    });
});

test('what is inside a row is read whole at 320, words that do not fit left out; the comma of the bar stands by the Place it was cut from', async ({ page, request }) => {
    const { storyId, chatId } = await playedChat(request);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(barLine(page)).toHaveText(`${PLACE}, evening`);
        const gap = () =>
            barLine(page).evaluate((line) => {
                const place = line.firstElementChild as HTMLElement;
                const style = getComputedStyle(place);
                const pen = document.createElement('canvas').getContext('2d')!;
                pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
                const words = place.textContent!;
                const wide = (letters: number) => pen.measureText(`${words.slice(0, letters).trimEnd()}…`).width;
                const width = place.getBoundingClientRect().width;
                let shown = words.length;
                while (shown > 0 && wide(shown) > width + 0.01) shown--;
                return { cut: place.scrollWidth > place.clientWidth, air: width - wide(shown), shown, width };
            });
        await expect.poll(async () => (await gap()).air, JSON.stringify(await gap())).toBeLessThan(1.5);
        expect((await gap()).cut).toBe(true);

        const sheet = await openDoor(page);
        const lines = await sheet.locator('[data-list-line]').evaluateAll((all) =>
            all.map((line) => {
                const box = line.getBoundingClientRect();
                return [...line.children].filter((word) => word.getBoundingClientRect().top < box.bottom - 2).map((word) => ({ word: word.textContent, whole: word.getBoundingClientRect().right <= box.right + 0.5 }));
            }),
        );
        // Where you are, and the three rows that open a page.
        expect(lines).toHaveLength(4);
        for (const line of lines.slice(1)) {
            expect(line.length).toBeGreaterThanOrEqual(3);
            expect(line.every((word) => word.whole)).toBe(true);
        }
        // Only a Place too long by itself is cut; what comes after it is left out whole.
        expect(lines[0].every((word) => word.whole)).toBe(true);
        expect(lines[0].map((word) => word.word)).toEqual([PLACE]);
        await closeDoor(page);
    }

    // A shorter Place: at 320 the weather goes, not the end of its word.
    await page.route(new RegExp(`/api/stories/${storyId}/chats/${chatId}$`), async (route) => {
        const chat = await (await route.fetch()).json();
        await route.fulfill({ json: { ...chat, place: "Rin's Lakeside Cottage", timeOfDay: 'morning', weather: 'clear and cold' } });
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.reload();
    const where = (await openDoor(page)).locator('[data-door-row="where"]');
    await expect(where).toHaveText("Where you are Rin's Lakeside Cottage, morning, clear and cold");
    const seen = await where.locator('[data-list-line]').evaluate((line) => [...line.children].filter((word) => word.getBoundingClientRect().top < line.getBoundingClientRect().bottom - 2).map((word) => word.textContent));
    expect(seen).toEqual(["Rin's Lakeside Cottage", ', morning']);
});
