import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { campChat as camp, picture } from './harness/camp';
import { chip, openMoreWays } from './harness/composer';
import { readAsBubbles } from './harness/device';
import { closeDoor, openDoor } from './harness/door';

// The look called Ink in the Chat (brief 2026-12-26-ink-step-2-chat and its addition on the player's
// picture): pictures with a side, balloons, pieces, the player's own picture, the credit warning.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const madeStories: number[] = [];

test.afterEach(async ({ page, request }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
});

/** Nara, Kai and Tam, who has no picture; Nara and the Role, Ash, have a Signature. `faces`: the Role's Expressions, and with them its picture. */
async function chatWith(page: Page, request: APIRequestContext, faces: Record<string, string> | null) {
    const made = await camp(page, request);
    madeStories.push(made.storyId);
    const story = `/api/stories/${made.storyId}`;
    const { characters } = await (await request.get(story)).json();
    expect((await request.patch(`${story}/characters/${characters[0].id}`, { data: { signatureColour: 7, signaturePiece: 'witch-hat' } })).ok()).toBe(true);
    expect((await request.patch(`${story}/role`, { data: { signaturePiece: 'fox-tail' } })).ok()).toBe(true);
    const upload = async (path: string, colour: string) => {
        const image = { name: 'made.png', mimeType: 'image/png', buffer: Buffer.from(await picture(page, colour), 'base64') };
        expect((await request.put(`${story}/role/${path}`, { multipart: { image } })).ok()).toBe(true);
    };
    if (faces) await upload('image', '#e8a35a');
    for (const [emotion, colour] of Object.entries(faces ?? {})) await upload(`expressions/${emotion}`, colour);
    return { ...made, story, url: `/stories/${made.storyId}/chats/${made.chatId}` };
}

const judged = (face: string, feelings: string[]) =>
    JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, user_emotion: face, expressions: feelings.map((emotion, index) => ({ line: index + 1, emotion })) });

async function scriptTurn(request: APIRequestContext, text: string, judge: string, late = 0): Promise<void> {
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text, model: 'glm-5.3' }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: [{ text: judge, delayMs: late }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] } });
}

const mine = (page: Page) => page.getByRole('article', { name: 'Ash said' });
const reply = (page: Page) => page.getByRole('article', { name: 'AI reply' }).last();
const composer = (page: Page) => page.getByRole('form', { name: 'Composer' });
const sideways = (page: Page) =>
    page.evaluate((width) => {
        const thread = document.querySelector('[data-thread]')!;
        return Math.max(document.documentElement.scrollWidth - width, thread.scrollWidth - thread.clientWidth);
    }, page.viewportSize()!.width);

/** Every box in the thread but the pictures themselves, where it stands on the screen. */
const boxes = (page: Page) =>
    page.evaluate(() =>
        [...document.querySelectorAll('[data-thread] article *')]
            .filter((element) => !element.matches('[data-banner-picture]'))
            .map((element) => {
                const { x, y, width, height } = element.getBoundingClientRect();
                return `${element.tagName} ${[x, y, width, height].map((n) => n.toFixed(1)).join(' ')}`;
            }),
    );

for (const [text, width] of [
    ['novel', 390],
    ['bubbles', 320],
    ['novel', 1280],
] as const) {
    test(`the player has a picture like the others, and a face that comes late moves nothing: ${text} at ${width}px`, async ({ page, request }) => {
        await page.setViewportSize({ width, height: 844 });
        if (text === 'bubbles') await readAsBubbles(page);
        const { url } = await chatWith(page, request, { joy: '#ffc46b', surprise: '#5fd0c5' });
        await scriptTurn(request, '@Nara: You came back.\n\nShe waits.', judged('surprise', ['joy']), 3_000);
        await page.goto(url);
        await composer(page).getByRole('textbox').fill('I *sit down*. "I did."');
        await composer(page).getByRole('button', { name: 'Send' }).click();

        const banner = mine(page).locator('[data-player-banner]');
        await expect(banner).toHaveCount(1);
        await expect(banner).toHaveText('Ash');
        await expect(banner.getByRole('button')).toHaveCount(0);
        await expect(mine(page).locator('.balloon')).toHaveText('Ash: I sit down. "I did."');
        await expect(mine(page).locator('[data-piece-drawn]')).toHaveAttribute('src', /fox-tail/);
        await expect(mine(page).locator('.balloon')).toHaveAttribute('data-piece', 'right');
        await expect(reply(page)).toContainText('She waits.');
        const shown = banner.locator('[data-banner-picture="figure"][data-shown="true"]');
        // No face yet: the joy one stands in for a Role whose own picture is not cut out, if it is; else the picture itself.
        await expect(shown).toHaveCount(1);
        const heights = await page.locator('[data-banner], [data-player-banner], [data-new-face]').evaluateAll((all) => [...new Set(all.map((one) => one.getBoundingClientRect().height))]);
        expect(heights).toEqual([width >= 1024 ? 300 : 240]);
        // Settled: the row of actions is there, and nobody scrolls.
        await expect(reply(page).getByRole('group', { name: 'Message actions' })).toBeVisible();
        await expect(banner).not.toHaveAttribute('data-feeling', /./);
        const was = await shown.getAttribute('src');
        const before = await boxes(page);

        await expect(banner).toHaveAttribute('data-feeling', 'surprise', { timeout: 15_000 });
        await expect(shown).toHaveCount(1);
        await expect(shown).not.toHaveAttribute('src', was!);
        await expect(reply(page).locator('[data-banner]')).toHaveAttribute('data-feeling', 'joy');
        await page.waitForTimeout(400);
        expect(await boxes(page)).toEqual(before);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
    });
}

test('the player has their piece on every Message, one after another', async ({ page, request }) => {
    const { url, chat } = await chatWith(page, request, { joy: '#ffc46b' });
    for (const text of ['I sit.', 'I stay.', 'I sleep.']) {
        await scriptTurn(request, 'The fire burns on.', judged('joy', []));
        expect((await request.post(`${chat}/messages`, { data: { text } })).ok()).toBe(true);
        await expect.poll(async () => (await (await request.get(chat)).json()).messages.at(-1).judge.status).toBe('done');
    }
    await page.goto(url);
    await expect(mine(page)).toHaveCount(3);
    await expect(mine(page).locator('.balloon[data-piece="right"]')).toHaveCount(3);
    await expect(mine(page).locator('[data-piece-drawn][src*="fox-tail"]')).toHaveCount(3);
});

test('without a picture the player has the drawn frame, and with the pictures off no face', async ({ page, request }) => {
    const { url, chat, story } = await chatWith(page, request, null);
    await scriptTurn(request, '@Nara: Sit.', judged('neutral', ['joy']));
    expect((await request.post(`${chat}/messages`, { data: { text: 'I sit.' } })).ok()).toBe(true);
    await page.goto(url);
    const frame = mine(page).locator('[data-player-frame]');
    await expect(frame).toHaveText('Ash: I sit.');
    await expect(mine(page).locator('[data-player-banner]')).toHaveCount(0);
    // The piece comes with a picture alone.
    await expect(mine(page).locator('img')).toHaveCount(0);
    await expect(frame.getByText('Ash:')).toHaveCSS('color', 'rgb(255, 255, 255)');
    // As wide as its words, at the right.
    const [box, thread] = [(await frame.boundingBox())!, (await mine(page).boundingBox())!];
    expect(box.width).toBeLessThan(200);
    expect(Math.abs(thread.x + thread.width - 20 - (box.x + box.width))).toBeLessThanOrEqual(1);

    // A picture, but none in the Chat.
    const image = { name: 'made.png', mimeType: 'image/png', buffer: Buffer.from(await picture(page, '#e8a35a'), 'base64') };
    expect((await request.put(`${story}/role/image`, { multipart: { image } })).ok()).toBe(true);
    await request.patch(`${story}/role`, { data: { signatureColour: 4 } });
    await page.reload();
    await expect(mine(page).locator('[data-player-banner]')).toHaveCount(1);
    await page.evaluate(() => localStorage.setItem('storytell.threadPictures', 'off'));
    await page.reload();
    await expect(frame).toHaveText('Ash: I sit.');
    await expect(frame.getByText('Ash:')).toHaveCSS('color', 'rgb(160, 204, 255)');
    await expect(page.locator('[data-thread] article img')).toHaveCount(0);
    await expect(page.locator('[data-thread] [data-piece]')).toHaveCount(0);
});

test('a Character keeps a side and a colour, and has their piece under every picture and nowhere else', async ({ page, request }) => {
    const { url, chat } = await chatWith(page, request, null);
    await scriptTurn(request, '@Nara: One.\n\n@Kai: Two.\n\n@Nara: Three.\n\n@Tam: Four.', judged('neutral', ['neutral', 'neutral', 'neutral']));
    expect((await request.post(`${chat}/messages`, { data: { text: 'I sit.' } })).ok()).toBe(true);
    await page.goto(url);
    const first = page.getByRole('article', { name: 'Opening' }).getByRole('group', { name: 'Nara' });
    await expect(first).toHaveAttribute('data-piece', 'left');
    await expect(first.locator('[data-piece-drawn]')).toHaveAttribute('src', /witch-hat/);
    await expect(first.getByText('Nara', { exact: true })).toHaveCSS('color', 'rgb(255, 157, 150)');
    const balloons = reply(page).locator('.balloon');
    // Every line, with a tail where a picture is right above.
    await expect(balloons).toHaveCount(4);
    await expect(reply(page).locator('.balloon-tail')).toHaveCount(2);
    await expect(balloons.nth(2)).toHaveText('Nara: Three.');
    await expect(balloons.nth(2).locator('.balloon-tail, img')).toHaveCount(0);
    // Close as it is to the one in the Opening, her first line here has it again; her next one, with no picture, does not; Kai has none of his own.
    await expect(balloons.nth(0)).toHaveAttribute('data-piece', 'left');
    await expect(balloons.nth(0).locator('[data-piece-drawn]')).toHaveAttribute('src', /witch-hat/);
    await expect(reply(page).locator('[data-piece]')).toHaveCount(1);
    await expect(reply(page).locator('[data-piece-drawn]')).toHaveCount(1);
    // Nara, the first of the cast, on the right: her label at the left; Kai the other way round.
    const [nara, kai] = await Promise.all([0, 1].map(async (index) => (await reply(page).locator('[data-name-plate]').nth(index).boundingBox())!));
    expect(nara.x).toBe(10);
    expect(Math.round(kai.x + kai.width)).toBe(380);
    // Tam has no picture: the balloon alone, in his colour (its quotes are drawn, not in the text).
    await expect(reply(page).getByRole('group', { name: 'Tam' })).toHaveText('Tam: Four.');
    await expect(balloons.nth(3)).toHaveText('Tam: Four.');
    // The label is 44px to a finger: 4px over it still opens the profile.
    const label = reply(page).locator('[data-name-plate]').first();
    await label.evaluate((button) => button.scrollIntoView({ block: 'center' }));
    const at = (await label.boundingBox())!;
    await page.touchscreen.tap(at.x + 20, at.y - 4);
    await expect(page.getByRole('dialog', { name: 'Nara' })).toBeVisible();
});

test('under a round picture and on the chip stands the short name, whole and on one line', async ({ page, request }) => {
    const { url, story } = await chatWith(page, request, null);
    const { characters } = await (await request.get(story)).json();
    const whole = 'Lady Bartholomea Wintermere of the Upper Marsh';
    expect((await request.patch(`${story}/characters/${characters[0].id}`, { data: { name: whole } })).ok()).toBe(true);
    for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await page.goto(url);
        const oneWholeLine = async (sheet: Locator) => {
            const name = sheet.locator('[data-name-under-face]').filter({ hasText: 'Bartholomea' });
            await expect(name.locator('[aria-hidden]')).toHaveText('Bartholomea');
            await expect(sheet.getByRole('button', { name: new RegExp(whole) })).toBeVisible();
            expect(await name.evaluate((one) => ({ cut: one.scrollWidth > one.clientWidth, rows: Math.round(one.getBoundingClientRect().height / parseFloat(getComputedStyle(one).lineHeight)) }))).toEqual({ cut: false, rows: 1 });
        };
        const about = await openDoor(page);
        await oneWholeLine(about);
        await closeDoor(page);
        const ways = await openMoreWays(page);
        await oneWholeLine(ways);
        await ways.getByRole('button', { name: new RegExp(whole) }).tap();
        await page.keyboard.press('Escape');
        await expect(chip(page, 'speaker')).toHaveText('Bartholomea next');
    }
});

test('the menu under a tapped Message is not cut at its edge', async ({ page, request }) => {
    const { url, chat } = await chatWith(page, request, null);
    await scriptTurn(request, '@Nara: Sit.', judged('neutral', ['neutral']));
    expect((await request.post(`${chat}/messages`, { data: { text: 'I sit.' } })).ok()).toBe(true);
    await page.goto(url);
    await mine(page).getByText('I sit.').tap();
    const tools = mine(page).getByRole('group', { name: 'Message tools' });
    await tools.getByRole('button', { name: 'More actions' }).tap();
    const branch = mine(page).getByRole('button', { name: 'Branch' });
    await expect(branch).toBeVisible();
    const at = (await branch.boundingBox())!;
    expect(at.y).toBeGreaterThan((await tools.boundingBox())!.y + 44);
    expect(await branch.evaluate((button) => { const box = button.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === button; })).toBe(true);
});

test('at 320px nothing runs past the screen and every target is 44px high', async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const { url, chat } = await chatWith(page, request, { joy: '#ffc46b' });
    await scriptTurn(request, `@Nara: ${'Sit down before the kettle boils over. '.repeat(8)}`, judged('joy', ['joy']));
    expect((await request.post(`${chat}/messages`, { data: { text: 'I sit.' } })).ok()).toBe(true);
    await page.goto(url);
    await expect(reply(page).getByRole('group', { name: 'Message actions' })).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const small = await page.locator('[data-action-row] button:visible, footer button:visible, header button:visible, header a:visible').evaluateAll((all) =>
        all.map((one) => ({ name: one.getAttribute('aria-label') ?? one.textContent, height: Math.round(one.getBoundingClientRect().height), width: Math.round(one.getBoundingClientRect().width) })).filter(({ height, width }) => height < 44 || width < 44),
    );
    expect(small).toEqual([]);
});

test.describe('credit', () => {
    async function low(page: Page, left: { text: number; image: number }) {
        await page.route('**/api/usage', async (route) => {
            const usage = await (await route.fetch()).json();
            for (const pool of ['text', 'image'] as const) usage.pools[pool] = { ...usage.pools[pool], capUsd: 8, remainingUsd: left[pool], lowCredit: left[pool] < 2 };
            await route.fulfill({ json: usage });
        });
    }
    const me = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Me/ });

    test('picture and voice credit is said where it is spent, and as a mark on Me; never in the writing box or on a page', async ({ page, request }) => {
        const { url } = await chatWith(page, request, null);
        await low(page, { text: 6, image: 1 });
        const line = 'Picture and voice credit is low: $1.00 of $8.00 left.';
        await page.goto('/');
        await expect(me(page)).toHaveAccessibleName('Me, credit is low');
        await expect(me(page).locator('[data-credit-mark]')).toBeVisible();
        await expect(page.getByText(line)).toHaveCount(0);
        await me(page).tap();
        await expect(page.getByRole('link', { name: /^Usage/ })).toContainText(line);
        await page.goto(url);
        await expect(reply(page).or(page.getByRole('article', { name: 'Opening' }))).toBeVisible();
        await expect(page.locator('footer [data-band="credit"]')).toHaveCount(0);
        await page.locator('[data-chat-door]').tap();
        await page.locator('[data-door-row="chat"]').tap();
        await expect(page.getByRole('dialog').locator('[data-band="credit"]')).toHaveText(`${line}See usage`);
        await page.locator('[data-door-row="runs"]').tap();
        await expect(page.getByRole('dialog').locator('[data-band="credit"]')).toHaveCount(1);
    });

    test('text credit stays in the writing box; Hide puts the band away and not the mark', async ({ page, request }) => {
        await page.setViewportSize({ width: 1280, height: 844 });
        const { url } = await chatWith(page, request, null);
        await low(page, { text: 1, image: 6 });
        await page.goto(url);
        const band = page.locator('footer [data-band="credit"]');
        await expect(band).toContainText('Text credit is low: $1.00 of $8.00 left.');
        await band.getByRole('button', { name: 'Hide the credit warning' }).click();
        await expect(band).toHaveCount(0);
        await expect(me(page)).toHaveAccessibleName('Me, credit is low');
    });
});

test('a sheet comes from the foot of a phone, and from the right at 1024px, whole on the screen', async ({ page, request }) => {
    const { url } = await chatWith(page, request, null);
    await page.goto(url);
    const sheet = page.getByRole('dialog', { name: 'More ways to answer' });
    const plus = page.getByRole('button', { name: 'More ways to answer' });
    await plus.tap();
    await page.waitForTimeout(300);
    let box = (await sheet.boundingBox())!;
    expect([box.x, box.width, Math.round(box.y + box.height)]).toEqual([0, 390, 844]);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1024, height: 700 });
    await plus.click();
    await page.waitForTimeout(300);
    box = (await sheet.boundingBox())!;
    expect(box).toEqual({ x: 604, y: 0, width: 420, height: 700 });
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(plus).toBeFocused();
});
