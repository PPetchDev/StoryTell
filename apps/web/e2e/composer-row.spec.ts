import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { askNext, chip, messageAction, openMoreWays, plus, useWay } from './harness/composer';

// Answering with the thumb (brief 2026-12-24-app-rework-step-1): Suggested replies with an arrow each,
// what goes with a send, the focus round the sheet behind +, and the row under the newest reply.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const SAY = '"The ferry was late. So was the storm."';
const SUGGESTED = JSON.stringify({
    suggestions: [
        { kind: 'action', text: 'You pull your boots off and set them by the stove.' },
        { kind: 'speech', text: SAY },
        { kind: 'move', text: 'You take the logbook from her and read the last entry aloud.' },
    ],
});
const LONG = Array.from({ length: 14 }, (_, index) => `Paragraph ${index + 1}: the storm leans on the tower, and the old stairs groan under the weight of the wind.`).join('\n\n');

const madeStories: number[] = [];

test.afterEach(async ({ page, request }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
});

async function chatWith(request: APIRequestContext, ...replies: string[]): Promise<{ url: string; api: string }> {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Lighthouse', setting: 'A lighthouse, 1890s.', opening: 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    for (const name of ['Mira', 'Kai']) await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    await request.delete(FAKE);
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    const api = `/api/stories/${storyId}/chats/${chatId}`;
    await request.patch(api, { data: { hideUnmet: false } });
    for (const reply of replies) {
        await scriptTurn(request, reply);
        expect((await request.post(`${api}/messages`, { data: { text: 'I wait.' } })).ok()).toBe(true);
    }
    return { url: `/stories/${storyId}/chats/${chatId}`, api };
}

async function scriptTurn(request: APIRequestContext, text: string): Promise<void> {
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text, model: 'glm-5.3' }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: ['{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}'] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] } });
}

function screen(page: Page) {
    const composer = page.getByRole('form', { name: 'Composer' });
    return {
        composer,
        box: composer.getByRole('textbox', { name: 'Write as Ash' }),
        suggest: composer.getByRole('button', { name: 'Suggest replies' }),
        goOn: composer.getByRole('button', { name: 'Continue' }),
        cards: composer.getByRole('list', { name: 'Suggested replies' }),
        thread: page.getByRole('region', { name: 'Messages' }),
        reply: page.getByRole('article', { name: 'AI reply' }).last(),
    };
}

const fromEnd = (page: Page) => page.getByRole('region', { name: 'Messages' }).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

test('the arrow sends a Suggested reply once, with the Face, the Roll, the Cue and who speaks next', async ({ page, request }) => {
    const { url, api } = await chatWith(request);
    await request.post(`${FAKE}/text`, { data: { kind: 'suggested_replies', replies: [SUGGESTED] } });
    await scriptTurn(request, '@Mira: Late ferry. Of course.');
    const sent: object[] = [];
    page.on('request', (one) => {
        if (one.method() === 'POST' && one.url().endsWith(`${api}/messages`)) sent.push(one.postDataJSON());
    });
    await page.goto(url);
    const { suggest, cards, box, reply } = screen(page);
    await useWay(page, 'Cue the Narrator');
    await page.getByRole('textbox', { name: 'Cue' }).fill('She is tired.');
    await page.getByRole('button', { name: 'Use for the next reply' }).tap();
    await useWay(page, 'Roll the dice');
    await useWay(page, 'Your face');
    await page.getByRole('dialog', { name: 'Your face' }).getByRole('button', { name: 'Smug' }).tap();
    await askNext(page, 'Mira');

    await suggest.tap();
    const arrow = cards.getByRole('button', { name: `Send: ${SAY}` });
    await expect(arrow).toHaveAttribute('title', 'Send this now');
    const at = (await arrow.boundingBox())!;
    const card = (await cards.getByRole('listitem').nth(1).boundingBox())!;
    expect(at.width).toBe(44);
    expect(Math.abs(at.height - card.height)).toBeLessThanOrEqual(2);
    // Two taps faster than anyone's: one send.
    await arrow.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
    });
    await expect(page.getByRole('article', { name: 'Ash said' }).last()).toContainText('The ferry was late.');
    await expect(reply).toContainText('Late ferry. Of course.');
    await expect(cards).toHaveCount(0);
    await expect(box).toHaveValue('');
    expect(sent).toHaveLength(1);
    const { characters } = await (await request.get(api.replace(/\/chats.*/, ''))).json();
    expect(sent[0]).toMatchObject({ text: SAY, cue: 'She is tired.', roll: true, face: 'smug', nudgeCharacterId: characters[0].id });
    // All of it went with the one send.
    for (const key of ['cue', 'roll', 'face', 'speaker'] as const) await expect(chip(page, key)).toHaveCount(0);
});

test('with the API out of reach, a reply sent by its arrow comes back in the box, as after a normal send', async ({ page, request }) => {
    test.setTimeout(90_000);
    const { url } = await chatWith(request);
    await request.post(`${FAKE}/text`, { data: { kind: 'suggested_replies', replies: [SUGGESTED] } });
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const { suggest, cards, box } = screen(page);
    await suggest.tap();
    await expect(cards.getByRole('listitem')).toHaveCount(3);
    await page.route('**/api/**', (route) => route.abort());
    await cards.getByRole('button', { name: `Send: ${SAY}` }).tap();
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible({ timeout: 45_000 });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await again.tap();
    await expect(box).toHaveValue(SAY);
    await expect(page.getByRole('article', { name: 'Ash said' })).toHaveCount(0);
});

test('the keyboard goes +, box, ⚡, button; Escape closes the sheet back to +; only a choice about the text goes to the box', async ({ page, request }) => {
    const { url } = await chatWith(request);
    await page.goto(url);
    const { box, suggest, goOn } = screen(page);
    await plus(page).focus();
    for (const stop of [box, suggest, goOn]) {
        await page.keyboard.press('Tab');
        await expect(stop).toBeFocused();
    }
    await plus(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'More ways to answer' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(plus(page)).toBeFocused();

    // From the middle of writing: a Roll, a face, a Cue or who speaks next never brings the phone's keyboard up.
    await box.fill('I sit down. Thanks.');
    await box.evaluate((element: HTMLTextAreaElement) => {
        element.focus();
        element.setSelectionRange(0, 11);
    });
    await useWay(page, 'Roll the dice');
    await expect(plus(page)).toBeFocused();
    await askNext(page, 'Kai');
    await expect(plus(page)).toBeFocused();
    await useWay(page, 'Your face');
    await page.keyboard.press('Escape');
    await expect(plus(page)).toBeFocused();
    // The words selected before all that are the ones marked.
    await useWay(page, 'Mark as an action');
    await expect(box).toHaveValue('*I sit down.* Thanks.');
    await expect(box).toBeFocused();
    // A chip's × leaves the box to someone writing in it.
    await chip(page, 'roll').getByRole('button', { name: 'Roll off' }).tap();
    await expect(chip(page, 'roll')).toHaveCount(0);
    await expect(box).toBeFocused();
    await expect(box).toHaveValue('*I sit down.* Thanks.');
});

test('chips and cards that open while reading at the end keep the end in view', async ({ page, request }) => {
    const { url } = await chatWith(request, LONG);
    await request.post(`${FAKE}/text`, { data: { kind: 'suggested_replies', replies: [SUGGESTED] } });
    await page.goto(url);
    const { suggest, cards, reply } = screen(page);
    await expect(reply).toContainText('Paragraph 14');
    await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
    await useWay(page, 'Roll the dice');
    await expect(chip(page, 'roll')).toBeVisible();
    await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
    await suggest.tap();
    await expect(cards.getByRole('listitem')).toHaveCount(3);
    await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
});

/** Three cards whose words are `letters` long each. */
const cardsOf = (letters: number) => {
    const words = (start: string) => `${start} the storm leans on the tower and the old stairs groan under every step you take`.repeat(4).slice(0, letters - 1) + '.';
    return { suggestions: [{ kind: 'action', text: words('You wait:') }, { kind: 'speech', text: words('I say it:') }, { kind: 'move', text: words('You run:') }] };
};
const FIVE_LINES = ['I set the lamp down.', 'I listen to the wind.', 'I count the stairs.', 'I hold my breath.', 'I climb.'].join('\n');

/** A short wait line that goes in the frame it came: the cards are there at once. */
const cardsAtOnce = (page: Page, letters: number) => page.route('**/suggestions', (route) => route.fulfill({ json: cardsOf(letters) }));

/** The box and the button beside it are whole on the screen. */
async function expectRowOnScreen(page: Page): Promise<void> {
    const height = page.viewportSize()!.height;
    const { box, composer } = screen(page);
    for (const control of [box, composer.getByRole('button', { name: /^(Continue|Send)$/ })]) {
        const at = (await control.boundingBox())!;
        expect(at.y).toBeGreaterThanOrEqual(0);
        expect(at.y + at.height).toBeLessThanOrEqual(height);
    }
}

for (const [width, height] of [
    [390, 844],
    [1280, 900],
]) {
    test(`at ${width}px, at the end of the story, cards that come at once and lines pasted at once keep the end in view`, async ({ page, request }) => {
        await page.setViewportSize({ width, height });
        const { url } = await chatWith(request, LONG);
        await page.goto(url);
        const { suggest, cards, box, reply } = screen(page);
        await expect(reply).toContainText('Paragraph 14');
        const hidden: Record<string, number[]> = {};
        // Settled: what is hidden stays hidden, so a while after is what the player sees.
        const measure = async (what: string) => {
            await page.waitForTimeout(400);
            (hidden[what] ??= []).push(Math.round(await fromEnd(page)));
        };
        for (const round of [1, 2, 3]) {
            for (const letters of [60, 115, 230]) {
                await page.reload();
                await expect(reply).toContainText('Paragraph 14');
                await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
                await cardsAtOnce(page, letters);
                await suggest.click();
                await expect(cards.getByRole('listitem')).toHaveCount(3);
                await measure(`cards of ${letters}`);
                await page.unrouteAll({ behavior: 'ignoreErrors' });
                await page.getByRole('button', { name: 'Hide the Suggested replies' }).click();
                await measure(`cards of ${letters} hidden again`);
            }
            await box.fill(FIVE_LINES);
            await measure('5 lines pasted');
            // Each letter measures the box anew, which let the thread slip under it.
            await box.press('End');
            await box.pressSequentially(' Up', { delay: 30 });
            await measure('5 lines, then typed on');
            await box.fill('');
            await measure(`box emptied, round ${round}`);
        }
        console.log(`px hidden at ${width}: ${JSON.stringify(hidden)}`);
        for (const [what, all] of Object.entries(hidden)) expect(Math.max(...all), what).toBeLessThanOrEqual(1);
    });
}

test('a player who has scrolled up stays there as cards come and the box grows; back at the end, it is followed again', async ({ page, request }) => {
    const { url } = await chatWith(request, LONG);
    await page.goto(url);
    const { suggest, cards, box, thread, reply } = screen(page);
    await expect(reply).toContainText('Paragraph 14');
    await expect.poll(() => fromEnd(page)).toBeLessThanOrEqual(1);
    const at = () => thread.evaluate((el) => el.scrollTop);
    // By wheel, then with no gesture the thread could see (a screen reader, Find in page).
    for (const by of ['wheel', 'none'] as const) {
        if (by === 'wheel') {
            await thread.hover();
            await page.mouse.wheel(0, -200);
        } else await thread.evaluate((el) => el.scrollBy(0, -200));
        await expect.poll(() => fromEnd(page)).toBeGreaterThan(150);
        await page.waitForTimeout(200);
        const stood = await at();
        await cardsAtOnce(page, 115);
        await suggest.click();
        await expect(cards.getByRole('listitem')).toHaveCount(3);
        await page.waitForTimeout(300);
        expect(await at(), by).toBe(stood);
        await page.getByRole('button', { name: 'Hide the Suggested replies' }).click();
        await box.fill(FIVE_LINES);
        await page.waitForTimeout(300);
        expect(await at(), by).toBe(stood);
        await box.fill('');
        await thread.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await page.waitForTimeout(200);
        await box.fill(FIVE_LINES);
        await expect.poll(() => fromEnd(page), { message: by }).toBeLessThanOrEqual(1);
        await box.fill('');
        await page.waitForTimeout(200);
    }
});

for (const [width, height, letters] of [
    [390, 600, 115],
    [320, 640, 230],
    [390, 844, 230],
    [390, 480, 115],
    [1280, 900, 230],
]) {
    test(`at ${width}x${height} cards of ${letters} letters scroll inside their panel: its title and Hide stay, and so do the box and Continue`, async ({ page, request }) => {
        await page.setViewportSize({ width, height });
        const { url } = await chatWith(request, 'A short one.');
        await page.goto(url);
        const { suggest, cards } = screen(page);
        await cardsAtOnce(page, letters);
        await suggest.click();
        await expect(cards.getByRole('listitem')).toHaveCount(3);
        await expectRowOnScreen(page);
        const panel = cards.locator('..');
        expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(height * 0.4 + 0.5);
        const hide = page.getByRole('button', { name: 'Hide the Suggested replies' });
        const title = page.getByRole('heading', { name: 'Suggested replies' });
        const before = (await hide.boundingBox())!.y;
        // The last card can be reached, and its arrow.
        await cards.getByRole('button', { name: /^Send:/ }).last().scrollIntoViewIfNeeded();
        await expect(cards.getByRole('button', { name: /^Send:/ }).last()).toBeInViewport();
        expect((await hide.boundingBox())!.y).toBe(before);
        await expect(title).toBeInViewport({ ratio: 1 });
        await expectRowOnScreen(page);
        await hide.click();
        await expect(cards).toHaveCount(0);
    });
}

test('a card taken over words already typed can be undone, also after a second card; over an empty box there is nothing to undo', async ({ page, request }) => {
    const { url } = await chatWith(request);
    await page.goto(url);
    const { suggest, cards, box, composer } = screen(page);
    const undo = composer.getByRole('button', { name: 'Undo' });
    await cardsAtOnce(page, 60);
    await suggest.click();
    const pick = (index: number) => cards.getByRole('listitem').nth(index).getByRole('button').first();
    await pick(0).click();
    await expect(box).toHaveValue(/^You wait:/);
    await expect(undo).toHaveCount(0);

    await box.fill('I hide the last jar.');
    await pick(1).click();
    await expect(box).toHaveValue(/^I say it:/);
    await expect(undo).toBeVisible();
    await pick(2).click();
    await expect(box).toHaveValue(/^You run:/);
    await undo.click();
    await expect(box).toHaveValue('I hide the last jar.');
    await expect(undo).toHaveCount(0);

    // Changed since, the card's words are the player's own now: no way back is offered any more.
    await pick(1).click();
    await expect(undo).toBeVisible();
    await box.press('End');
    await box.pressSequentially(' Now.');
    await expect(undo).toHaveCount(0);
});

test('the row under the newest reply: icons over their words, the rest behind ⋯, and the way to the start of a long reply', async ({ page, request }) => {
    const { url, api } = await chatWith(request, 'A short one.', LONG);
    await page.goto(url);
    const { thread, reply, goOn } = screen(page);
    const row = reply.getByRole('group', { name: 'Message actions' });
    await expect(row.getByRole('button')).toHaveCount(4);
    for (const [index, name] of ['Read aloud', 'Again', 'Snapshot', 'More actions'].entries()) {
        const button = row.getByRole('button').nth(index);
        await expect(button).toHaveAccessibleName(name);
        await expect(button).toHaveAttribute('title', /\S/);
        const at = (await button.boundingBox())!;
        expect(at.width).toBeGreaterThanOrEqual(62);
        expect(at.height).toBe(54);
    }
    await messageAction(row, 'Edit');
    await expect(row.getByRole('group', { name: 'More actions' }).getByRole('button')).toHaveText(['Edit', 'ไทย', /Bookmark/, 'Bring back', 'Branch']);
    await page.keyboard.press('Escape');

    // To the start: the reply's top at the view's top, the focus on the Message, and it stays there.
    const up = reply.getByRole('button', { name: 'To the start of this reply' });
    await up.tap();
    const offTop = () => thread.evaluate((el) => [...el.querySelectorAll('article[aria-label="AI reply"]')].at(-1)!.getBoundingClientRect().top - el.getBoundingClientRect().top);
    // 6px under it, for the focus ring; the smooth scroll is over by then.
    await expect.poll(async () => Math.abs((await offTop()) - 6)).toBeLessThanOrEqual(0.6);
    await expect(reply).toBeFocused();
    const before = await thread.evaluate((el) => el.scrollTop);
    await useWay(page, 'Roll the dice');
    await expect(chip(page, 'roll')).toBeVisible();
    await page.waitForTimeout(1_500);
    expect(await thread.evaluate((el) => el.scrollTop)).toBe(before);

    // With Reply versions on the narrowest phone, what must stay stays: versions, Read aloud, ⋯ and the arrow.
    await scriptTurn(request, LONG.replaceAll('storm', 'gale'));
    const newest = (await (await request.get(api)).json()).messages.at(-1).id;
    expect((await request.post(`${api}/messages/${newest}/regenerate`)).ok()).toBe(true);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.reload();
    await expect(row.getByRole('group', { name: 'Reply versions' })).toBeVisible();
    for (const name of ['Read aloud', 'More actions']) await expect(row.getByRole('button', { name })).toBeVisible();
    await expect(up).toBeVisible();
    expect(await thread.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await messageAction(row, 'Again');
    await messageAction(row, 'Snapshot');
    await page.keyboard.press('Escape');

    // A reply that fits the view has no arrow.
    await page.setViewportSize({ width: 390, height: 844 });
    await scriptTurn(request, 'The wind drops.');
    await goOn.tap();
    await expect(reply).toContainText('The wind drops.');
    await expect(reply.getByRole('group', { name: 'Message actions' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'To the start of this reply' })).toHaveCount(0);
});

test('Read aloud stays in the row while its reply is read, pressed, and a tap stops it', async ({ page, request }) => {
    const { url } = await chatWith(request, 'A short one.');
    // Held at the queue, the reading is under way for as long as the test looks.
    await page.route('**/speech**', () => {});
    await page.route('**/read-aloud**', () => {});
    await page.goto(url);
    const { reply } = screen(page);
    const read = reply.getByRole('group', { name: 'Message actions' }).getByRole('button', { name: 'Read aloud' });
    await expect(read).toHaveAttribute('aria-pressed', 'false');
    await read.tap();
    await expect(read).toHaveAttribute('aria-pressed', 'true');
    await expect(reply.getByRole('group', { name: 'Reading aloud' })).toBeVisible();
    await read.tap();
    await expect(read).toHaveAttribute('aria-pressed', 'false');
    await expect(reply.getByRole('group', { name: 'Reading aloud' })).toHaveCount(0);
});

test('a tool that waits stays on the sheet and says why', async ({ page, request }) => {
    const { url } = await chatWith(request);
    await page.route('**/continue', () => {});
    await page.goto(url);
    await screen(page).goOn.tap();
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
    const sheet = await openMoreWays(page);
    const roll = sheet.getByRole('button', { name: /^Roll the dice/ });
    await expect(roll).toBeDisabled();
    await expect(roll).toContainText('Wait for the current write to finish');
    await roll.click({ force: true });
    await expect(sheet).toBeVisible();
    await expect(chip(page, 'roll')).toHaveCount(0);
});

test('with many Saved replies their title and Hide stay while the lines scroll, and the foot of a panel fades only while more waits below', async ({ page, request }) => {
    const { url, api } = await chatWith(request, 'The rain leans on the glass.');
    const story = api.replace(/\/chats.*/, '');
    for (let line = 1; line <= 12; line++) expect((await request.post(`${story}/saved-replies`, { data: { text: `Saved line ${line}, about the lamp and the stairs.` } })).ok()).toBe(true);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(url);
    await useWay(page, 'Saved replies');
    const { composer, suggest, cards } = screen(page);
    const faded = (list: Locator) => list.evaluate((node) => getComputedStyle(node).maskImage !== 'none');

    const tray = composer.getByRole('region', { name: 'Saved replies' });
    const title = tray.getByRole('heading', { name: 'Saved replies' });
    const hide = tray.getByRole('button', { name: 'Hide the Saved replies' });
    expect((await tray.boundingBox())!.height).toBeLessThanOrEqual(640 * 0.4 + 1);
    const lines = tray.locator('.overflow-y-auto');
    const at = [(await title.boundingBox())!.y, (await hide.boundingBox())!.y];
    expect(await faded(lines)).toBe(true);
    await lines.evaluate((node) => (node.scrollTop = node.scrollHeight));
    await expect(tray.getByText('Saved line 12, about')).toBeInViewport();
    expect([(await title.boundingBox())!.y, (await hide.boundingBox())!.y]).toEqual(at);
    await expect.poll(() => faded(lines)).toBe(false);
    await hide.tap();
    await expect(tray).toHaveCount(0);

    await cardsAtOnce(page, 230);
    await suggest.tap();
    await expect(cards.getByRole('listitem')).toHaveCount(3);
    await expect.poll(() => faded(cards)).toBe(true);
    await cards.evaluate((node) => (node.scrollTop = node.scrollHeight));
    await expect.poll(() => faded(cards)).toBe(false);
});
