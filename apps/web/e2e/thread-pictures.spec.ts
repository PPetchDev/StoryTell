import { APIRequestContext, chromium, expect, Page, test } from '@playwright/test';

import { readAsBubbles } from './harness/device';
import { bannerJumps, watchBlocks } from './harness/thread-blocks';

// The Chat's thread shows a large picture of who speaks above their first line in a reply: them, in
// the feeling of that line, in the place they are. It has its whole size from the start, so pictures,
// feelings and places that come late never move the text.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const REPLY = [
    'The lamp gutters, and the tent leans into the wind while the horses stamp outside.',
    '@Nara: You came back. I had stopped counting the days.',
    'She moves the kettle off the coals without looking at it.',
    '@Kai: He came back hungry, by the look of him. Sit, before the bread is gone.',
    'Nobody speaks for a while. The wind finds the gap by the door and worries at it.',
    '@Nara: Sit with me.',
    'The fire settles.',
].join('\n\n');
const JUDGE = JSON.stringify({
    bond_changes: [],
    arc_steps: [],
    scene: { move_on: false, reason: 'not yet' },
    details: { place: 'Nara’s tent', outfits: [{ character: 'Nara', outfit: 'a silk robe' }] },
    time_of_day: 'night',
    expressions: [
        { line: 1, emotion: 'joy' },
        { line: 2, emotion: 'smug' },
        { line: 3, emotion: 'neutral' },
    ],
});

const madeStories: number[] = [];

test.afterEach(async ({ page, request }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
});

async function picture(page: Page, colour: string): Promise<string> {
    const dataUrl = await page.evaluate((fill) => {
        const canvas = document.createElement('canvas');
        canvas.width = 200;
        canvas.height = 300;
        const context = canvas.getContext('2d')!;
        context.fillStyle = fill;
        context.fillRect(0, 0, 200, 300);
        return canvas.toDataURL('image/png');
    }, colour);
    return dataUrl.split(',')[1];
}

/** Nara (with a Reference image) and Kai (one uploaded Expression) in a Chat with the stage dressed; Tam has no picture. */
async function campChat(page: Page, request: APIRequestContext): Promise<{ storyId: number; chatId: number; chat: string }> {
    await page.goto('/settings');
    // What the test before it left unused (a stopped reply's Judge) would answer this one's first turn, with no feelings.
    await request.delete(FAKE);
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Steppe' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A camp on the steppe.', opening: 'The fire is low.\n\n@Tam: Who goes there?\n\n@Nara: Stay a while.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    const ids: Record<string, number> = {};
    for (const name of ['Nara', 'Kai', 'Tam']) {
        const made = await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall, dark hair.', personality: 'Warm.', voice: 'Low.' } });
        ids[name] = ((await made.json()).characters as { id: number; name: string }[]).find((one) => one.name === name)!.id;
    }
    await request.post(`${FAKE}/image`, { data: { kind: 'reference_image', replies: [{}, {}, {}] } });
    const round = await (await request.post(`/api/stories/${storyId}/characters/${ids.Nara}/reference-image/candidates`)).json();
    expect((await request.put(`/api/stories/${storyId}/characters/${ids.Nara}/reference-image`, { data: { candidateId: round.candidates[0].id } })).ok()).toBe(true);
    for (const [name, emotion, colour] of [['Nara', 'joy', '#ffc46b'], ['Kai', 'joy', '#5fd0c5']]) {
        const put = await request.put(`/api/stories/${storyId}/characters/${ids[name]}/expressions/${emotion}`, {
            multipart: { image: { name: `${emotion}.png`, mimeType: 'image/png', buffer: Buffer.from(await picture(page, colour), 'base64') } },
        });
        expect(put.ok()).toBe(true);
    }
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    // Streamed as written: the Reply check, on by default, shows only the checked reply.
    await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { checkReplies: false, dressStage: true } });
    return { storyId, chatId, chat: `/api/stories/${storyId}/chats/${chatId}` };
}

/** The reply in pieces, its feelings a while after it, then a place and an outfit that take time to draw. */
async function scriptTurn(page: Page, request: APIRequestContext, late: number): Promise<void> {
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: REPLY, model: 'glm-5.3', pieceSize: 9, pieceDelayMs: late > 0 ? 50 : 0 }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: [{ text: JUDGE, delayMs: late }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] } });
    await request.post(`${FAKE}/image`, { data: { kind: 'place_picture', replies: [{ imageBase64: await picture(page, '#203050'), mimeType: 'image/png', delayMs: late }] } });
    const sprites = await Promise.all(['#e0d0b0', '#c0396b'].map((colour) => picture(page, colour)));
    await request.post(`${FAKE}/image`, { data: { kind: 'outfit_sprite', replies: sprites.map((imageBase64) => ({ imageBase64, mimeType: 'image/png', delayMs: late })) } });
}

function screen(page: Page) {
    const composer = page.getByRole('form', { name: 'Composer' });
    const reply = page.getByRole('article', { name: 'AI reply' }).last();
    return {
        box: composer.getByRole('textbox', { name: 'Write as Ash' }),
        send: composer.getByRole('button', { name: 'Send' }),
        thread: page.getByRole('region', { name: 'Messages' }),
        opening: page.getByRole('article', { name: 'Opening' }),
        reply,
        banners: reply.locator('[data-banner]'),
        writing: page.getByRole('status').filter({ hasText: 'Writing' }),
    };
}

const drawn = (request: APIRequestContext, chat: string) => async () => {
    const { stage } = await (await request.get(chat)).json();
    return stage ? `${stage.placePicturePath !== null}/${stage.outfits[0]?.sprites.length ?? 0}/${stage.drawing}` : 'none';
};

for (const way of ['every picture slow', 'one picture not found', 'the reader scrolled up', 'every picture slow, in bubbles'] as const) {
    test(`nothing jumps while a reply streams, its pictures load and its feelings, place and outfit come late: ${way}`, async ({ page, request }) => {
        if (way === 'every picture slow, in bubbles') await readAsBubbles(page);
        const { storyId, chatId, chat } = await campChat(page, request);
        await scriptTurn(page, request, 1_500);
        let missing = 0;
        await page.route('**/api/images/**', async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 700));
            if (way === 'one picture not found' && /expressions\/.*joy/.test(route.request().url())) {
                missing++;
                await route.fulfill({ status: 404, body: '' }).catch(() => {});
            } else await route.continue().catch(() => {});
        });
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        const { box, send, thread, reply, banners, writing } = screen(page);
        await box.fill('I missed you.');
        await watchBlocks(page);
        await send.tap();
        await expect(banners).toHaveCount(2);
        if (way === 'the reader scrolled up') {
            await thread.evaluate((el) => {
                el.scrollTop = 60;
                el.dispatchEvent(new Event('scroll'));
            });
            await page.evaluate(() => ((window as unknown as { heldFrom: number }).heldFrom = performance.now()));
        }
        await expect(writing).toHaveCount(0, { timeout: 30_000 });
        await expect(reply).toContainText('The fire settles.');
        // The feelings arrive, then the place and the outfit once drawn.
        await expect(banners.first()).toContainText('Happy');
        await expect(banners.last()).toContainText('Smug');
        await expect.poll(drawn(request, chat), { timeout: 30_000 }).toBe('true/2/0');
        await expect(banners.first().locator('[data-banner-picture="figure"][data-shown="true"]')).toHaveAttribute('src', /images\/stage\//);
        await expect(banners.first().locator('[data-banner-picture]')).toHaveCount(2);
        await page.waitForTimeout(500);

        const { blocks, worst, worstAt, samples, held, blinks, fromEnd, sideways } = await bannerJumps(page);
        console.log(`jump test (${way}): ${samples} frames, ${blocks} blocks, worst move ${worst.toFixed(2)}px ${worstAt}, scroll held within ${held.toFixed(2)}px, blinks ${blinks}, sideways ${sideways.toFixed(2)}px`);
        expect(samples).toBeGreaterThan(100);
        // Seven paragraphs or lines and two banners, at least.
        expect(blocks).toBeGreaterThanOrEqual(9);
        expect(worst).toBeLessThanOrEqual(1);
        expect(blinks).toBe(0);
        expect(sideways).toBe(0);
        if (way === 'one picture not found') expect(missing).toBeGreaterThan(0);
        if (way === 'the reader scrolled up') expect(held).toBeLessThanOrEqual(1);
        else expect(fromEnd).toBeLessThanOrEqual(48);
    });
}

// The Chat was as wide as its longest line on a wide screen (532, 632 or 720px, 2026-12-24), so the whole page moved when one
// came. Real scrollbars, which Playwright hides: the first one to show narrows the thread.
for (const text of ['novel', 'bubbles'] as const) {
    test(`at 1280px a short Chat is as wide as any, and stays where it is as a long line and a scrollbar come: ${text}`, async ({ page, request, baseURL }) => {
        const { storyId, chatId } = await campChat(page, request);
        await request.patch(`/api/stories/${storyId}`, { data: { opening: 'Dusk.' } });
        const short = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
        await request.patch(`/api/stories/${storyId}/chats/${short}`, { data: { checkReplies: false } });
        expect(short).not.toBe(chatId);
        const long = 'The wind has been at the tent since noon, and every rope of it hums a different note, so that nobody hears the riders until the first of them is already at the fire. ';
        await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: ['Ash.', '@Nara: You.', ...Array.from({ length: 8 }, () => long.repeat(2))].join('\n\n'), model: 'glm-5.3', pieceSize: 40, pieceDelayMs: 40 }] } });
        await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: ['{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}'] } });
        await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] } });
        const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
        try {
            const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
            const wide = await context.newPage();
            await wide.addInitScript((choice) => {
                for (const key of ['tourSeen', 'chatTourSeen', 'novelHintSeen']) localStorage.setItem(`storytell.${key}`, '1');
                localStorage.setItem('storytell.threadText', choice);
            }, text);
            await wide.goto(`/stories/${storyId}/chats/${short}`);
            const { box, send, reply, writing } = screen(wide);
            await expect(box).toBeVisible();
            // One that takes room, as on a Windows desktop, wherever this runs.
            await wide.addStyleTag({ content: '::-webkit-scrollbar { width: 15px; } ::-webkit-scrollbar-thumb { background: grey; }' });
            await watchBlocks(wide);
            await box.fill('Hi.');
            await send.click();
            await expect(reply).toContainText('riders');
            await expect(writing).toHaveCount(0, { timeout: 30_000 });
            await wide.waitForTimeout(500);
            const thread = await wide.locator('[data-thread]').evaluate((el: HTMLElement) => ({ scrolls: el.scrollHeight > el.clientHeight, bar: el.offsetWidth - el.clientWidth }));
            const { samples, worst, sideways, widths } = await bannerJumps(wide);
            console.log(`jump test at 1280 (${text}): ${samples} frames, column ${widths.join(', ')}px, sideways ${sideways.toFixed(2)}px, worst move ${worst.toFixed(2)}px, scrollbar room ${thread.bar}px`);
            // The long lines came, and with them a scrollbar that takes room.
            expect(thread.scrolls).toBe(true);
            expect(thread.bar).toBeGreaterThan(0);
            expect(widths).toEqual([720]);
            expect(sideways).toBe(0);
            expect(worst).toBeLessThanOrEqual(1);
        } finally {
            await browser.close();
        }
    });
}

test('a banner stands above a first line only; its plate opens the profile, and a tap elsewhere shows the Message’s tools', async ({ page, request }) => {
    const { storyId, chatId, chat } = await campChat(page, request);
    await scriptTurn(page, request, 0);
    expect((await request.post(`${chat}/messages`, { data: { text: 'I missed you.' } })).ok()).toBe(true);
    await expect.poll(drawn(request, chat), { timeout: 20_000 }).toBe('true/2/0');
    // A second turn, so the reply with the banners is an older one: its tools come on a tap.
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: 'Snow falls.', model: 'glm-5.3' }] } });
    expect((await request.post(`${chat}/continue`)).ok()).toBe(true);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const { opening } = screen(page);
    const reply = page.getByRole('article', { name: 'AI reply' }).first();
    const banners = reply.locator('[data-banner]');

    // Nara twice and Kai once: one banner each. Tam, who has no picture, has none in the Opening; Nara has.
    await expect(banners).toHaveCount(2);
    await expect(opening.locator('[data-banner]')).toHaveCount(1);
    await expect(opening.locator('[data-banner]')).toContainText('Nara');
    await expect(banners.first().locator('[data-banner-picture="place"]')).toHaveAttribute('data-shown', 'true');

    // Edge to edge, 196px tall, the text where it always was, and nothing to scroll sideways.
    for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const at = await banners.first().evaluate((banner) => {
            const box = banner.getBoundingClientRect();
            const thread = banner.closest('[data-thread]')!;
            const text = banner.parentElement!.firstElementChild!.getBoundingClientRect();
            return { left: box.left, width: box.width, height: box.height, text: text.left, sideways: thread.scrollWidth - thread.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth };
        });
        expect(at).toEqual({ left: 0, width, height: 196, text: 20, sideways: 0, page: 0 });
    }
    await page.setViewportSize({ width: 390, height: 844 });

    // One "Profile of Nara" per picture that opens it: the plate, and her later line's round picture, not the one under the plate.
    await expect(reply.getByRole('button', { name: 'Profile of Nara' })).toHaveCount(2);
    await expect(reply.getByRole('group', { name: 'Nara' }).first().getByRole('button')).toHaveCount(0);
    const profile = page.getByRole('dialog', { name: 'Nara' });
    await banners.first().getByRole('button', { name: 'Profile of Nara' }).tap();
    await expect(profile).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(profile).toHaveCount(0);

    // A tap on the picture is a tap on the Message.
    const tools = reply.getByRole('group', { name: 'Message tools' });
    await banners.first().tap({ position: { x: 270, y: 60 } });
    await expect(tools).toBeVisible();
    await expect(profile).toHaveCount(0);

    // From the keyboard: the plate is on the Message's own tab stop.
    await reply.focus();
    await page.keyboard.press('Tab');
    await expect(banners.first().getByRole('button', { name: 'Profile of Nara' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(profile).toBeVisible();
    await page.keyboard.press('Escape');
});

test('Pictures in the Chat turns them off on this device, at once and after a reload', async ({ page, request }) => {
    const { storyId, chatId, chat } = await campChat(page, request);
    await scriptTurn(page, request, 0);
    expect((await request.post(`${chat}/messages`, { data: { text: 'I missed you.' } })).ok()).toBe(true);
    const thread = `/stories/${storyId}/chats/${chatId}`;
    await page.goto(thread);
    await expect(screen(page).banners).toHaveCount(2);
    // With the stage not dressed there is no place behind them, and the banners stay: a wash of their colour.
    await request.patch(chat, { data: { dressStage: false } });
    await page.goto(thread);
    await expect(screen(page).banners).toHaveCount(2);
    await expect(page.locator('[data-banner-picture="figure"][data-shown="true"]').first()).toBeVisible();
    await expect(page.locator('[data-banner-picture="place"]')).toHaveCount(0);

    await page.goto('/settings');
    const choice = page.getByRole('radiogroup', { name: 'Pictures in the Chat' });
    await expect(choice.getByRole('radio', { name: 'On' })).toBeChecked();
    await choice.getByRole('radio', { name: 'Off' }).check();
    await page.goto(thread);
    await expect(screen(page).reply).toContainText('Sit with me.');
    await expect(page.locator('[data-banner]')).toHaveCount(0);
    // Every line's round picture opens the profile again.
    await expect(screen(page).reply.getByRole('button', { name: 'Profile of Nara' })).toHaveCount(2);
    await page.reload();
    await expect(screen(page).reply).toContainText('Sit with me.');
    await expect(page.locator('[data-banner]')).toHaveCount(0);
});

test('Chat text reads like a novel: quotes, actions outside them, a name line where the speaker changes, and every line named for a screen reader', async ({ page, request }) => {
    const { storyId, chatId, chat } = await campChat(page, request);
    await request.post(`${FAKE}/text`, {
        data: { kind: 'turn', replies: [{ text: ['The lamp gutters.', '@Nara: Fine. *She looks away.* Stay.', 'The fire settles.', '@Nara: Sit.', '@Tam: "Boots off."', '@Nara: ฉันไม่ได้โกรธนะ *กอดอก*'].join('\n\n'), model: 'glm-5.3' }] },
    });
    expect((await request.post(`${chat}/messages`, { data: { text: 'I missed you.' } })).ok()).toBe(true);
    const thread = `/stories/${storyId}/chats/${chatId}`;
    await page.goto(thread);
    const { reply, banners } = screen(page);
    const nara = reply.getByRole('group', { name: 'Nara' });
    const tam = reply.getByRole('group', { name: 'Tam' });
    await expect(nara).toHaveCount(3);
    await expect(tam).toHaveCount(1);

    // As drawn: the quotes are the page's, the text is the stored one.
    const line = (group: typeof nara) =>
        group.locator('p').last().evaluate((p) =>
            [...p.childNodes]
                .map((node) => (node instanceof Element ? `${getComputedStyle(node, '::before').content.replace(/^"|"$|none|normal/g, '')}${node.textContent}${getComputedStyle(node, '::after').content.replace(/^"|"$|none|normal/g, '')}` : node.textContent))
                .join(''),
        );
    expect(await line(nara.nth(0))).toBe('“Fine.” She looks away. “Stay.”');
    await expect(nara.nth(0).locator('p').last()).toHaveText('Fine. She looks away. Stay.');
    // The API stores a quoted line without its quotes: one pair is drawn.
    expect(await line(tam)).toBe('“Boots off.”');
    expect(await line(nara.nth(2))).toBe('“ฉันไม่ได้โกรธนะ” กอดอก');
    const slant = (group: typeof nara) => group.locator('em').evaluate((em) => getComputedStyle(em).fontStyle);
    expect(await slant(nara.nth(0))).toBe('italic');
    expect(await slant(nara.nth(2))).toBe('normal');

    // Under the banner the plate says who; after narration it is still her; Tam and then Nara again have a name line.
    await expect(banners).toHaveCount(1);
    const named = (group: typeof nara) => group.locator('p').first().evaluate((p) => p.getBoundingClientRect().height > 2);
    expect([await named(nara.nth(0)), await named(nara.nth(1)), await named(tam), await named(nara.nth(2))]).toEqual([false, false, true, true]);
    await expect(nara.nth(2).getByRole('button', { name: 'Profile of Nara' })).toBeVisible();

    // Your own line keeps its bubble; Bubbles in Settings brings the rest back, and it stays.
    const fill = (at: ReturnType<typeof page.locator>) => at.evaluate((p) => getComputedStyle(p).backgroundColor);
    const mine = page.getByRole('article', { name: 'Ash said' }).getByText('I missed you.');
    const purple = await fill(mine);
    expect(purple).not.toBe('rgba(0, 0, 0, 0)');
    expect(await fill(nara.nth(0).locator('p').last())).toBe('rgba(0, 0, 0, 0)');
    await page.goto('/settings');
    const choice = page.getByRole('radiogroup', { name: 'Chat text' });
    await expect(choice.getByRole('radio', { name: 'Novel' })).toBeChecked();
    await choice.getByRole('radio', { name: 'Bubbles' }).check();
    for (const open of [() => page.goto(thread), () => page.reload()]) {
        await open();
        await expect(nara.nth(0).getByText('Nara', { exact: true })).toBeVisible();
        expect(await fill(nara.nth(0).locator('p').last())).not.toBe('rgba(0, 0, 0, 0)');
        await expect(nara.nth(1).getByRole('button', { name: 'Profile of Nara' })).toBeVisible();
        expect(await fill(mine)).toBe(purple);
    }
});
