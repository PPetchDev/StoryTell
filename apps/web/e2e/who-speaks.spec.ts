import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { campChat } from './harness/camp';
import { readAsBubbles } from './harness/device';

// Every line says at its start who speaks, and a Character who shows a new feeling later in a reply
// has a new picture there, as tall as the first ("small" in lib/speaker-banner.ts). The feelings come
// some seconds after the reply is written, while it is being read: what is on the screen must not
// move for them.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const LONG = 'The wind has been at the tent since noon, and every rope of it hums a different note, so that nobody hears the riders until the first of them is already at the fire, and by then the kettle has boiled dry and the dogs have given up. ';
const REPLY = [
    'The lamp gutters, and the horses stamp outside.',
    '@Nara: You came back. I had stopped counting the days.',
    LONG,
    '@Kai: Hungry, by the look of him.',
    LONG,
    '@Nara: And you let him stand there.',
    LONG.repeat(3),
    '@Nara: Sit with me, then, both of you, and tell me about the road while there is still a fire to tell it by.',
    LONG.repeat(3),
    '@Nara: Who followed you?',
    LONG.repeat(2),
    '@Kai: Nobody.',
].join('\n\n');
/** By line in the reply: 3 is over the view, 4 on the screen and 5 under it. Kai has one picture for both of his. */
const FEELINGS = ['joy', 'smug', 'anger', 'joy', 'anger', 'joy'];
const [OVER, ON, UNDER] = [5, 7, 9];
const LATE_MS = 5_000;

const madeStories: number[] = [];

test.afterEach(async ({ page, request }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
});

async function camp(page: Page, request: APIRequestContext) {
    const made = await campChat(page, request, [
        ['Nara', 'joy', '#ffc46b'],
        ['Nara', 'anger', '#d0452f'],
        ['Kai', 'joy', '#5fd0c5'],
    ]);
    madeStories.push(made.storyId);
    // No place and no outfit to draw: what comes late is the feelings.
    await request.patch(made.chat, { data: { dressStage: false } });
    // Each has a piece: Nara's lies far over the paper, Kai's holds the right corner, so both take room from the words.
    const { characters } = await (await request.get(`/api/stories/${made.storyId}`)).json();
    for (const [index, signaturePiece] of ['cat-tail', 'sunflower'].entries()) expect((await request.patch(`/api/stories/${made.storyId}/characters/${characters[index].id}`, { data: { signaturePiece } })).ok()).toBe(true);
    return { ...made, url: `/stories/${made.storyId}/chats/${made.chatId}` };
}

async function script(request: APIRequestContext, text: string, feelings: string[], late: number, piece = 60) {
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text, model: 'glm-5.3', ...(late > 0 ? { pieceSize: piece, pieceDelayMs: 20 } : {}) }] } });
    const judge = { bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, expressions: feelings.map((emotion, index) => ({ line: index + 1, emotion })) };
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: [{ text: JSON.stringify(judge), delayMs: late }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] } });
}

function screen(page: Page) {
    const reply = page.getByRole('article', { name: 'AI reply' }).first();
    return {
        box: page.getByRole('form', { name: 'Composer' }).getByRole('textbox', { name: 'Write as Ash' }),
        send: page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'Send' }),
        thread: page.getByRole('region', { name: 'Messages' }),
        reply,
        large: reply.locator('[data-banner]'),
        small: reply.locator('[data-new-face]'),
        line: (index: number) => reply.locator(`[data-line="${index}"]`),
        /** The small picture above a line, when it is there. */
        above: (index: number) => reply.locator(`[data-new-face]:has(+ [data-line="${index}"])`),
        writing: page.getByRole('status').filter({ hasText: 'Writing' }),
    };
}

/** Sends, waits until the reply is written, and leaves its feelings on their way. */
async function written(page: Page, request: APIRequestContext) {
    const made = await camp(page, request);
    await script(request, REPLY, FEELINGS, LATE_MS);
    await page.goto(made.url);
    const at = screen(page);
    await at.box.fill('I missed you.');
    await at.send.tap();
    await expect(at.reply).toContainText('Nobody.', { timeout: 30_000 });
    await expect(at.writing).toHaveCount(0);
    await expect(at.large).toHaveCount(2);
    await expect(at.small).toHaveCount(0);
    return { ...made, ...at };
}

/** Scrolls so that a line's top is this far under the view's. */
const bring = (line: Locator, under: number) =>
    line.evaluate((element, gap) => {
        const thread = element.closest('[data-thread]')!;
        thread.scrollTop += element.getBoundingClientRect().top - thread.getBoundingClientRect().top - gap;
    }, under);

/** From here on, every frame: how far anything in the view has moved or changed size, and whether a tapped spot was covered. */
async function watchView(page: Page): Promise<() => Promise<{ frames: number; blocks: number; moved: number; what: string; shields: number }>> {
    await page.evaluate(() => {
        const thread = document.querySelector('[data-thread]')!;
        const view = thread.getBoundingClientRect();
        const box = (element: Element) => element.getBoundingClientRect();
        const seen = [...thread.querySelectorAll('[data-parts] > *, [data-parts] p, [data-line] img, article')]
            .filter((element) => box(element).bottom > view.top && box(element).top < view.bottom)
            // One that goes on past the view may grow there; its edge in the view is what is seen.
            .map((element) => ({ element, first: box(element), whole: box(element).top >= view.top && box(element).bottom <= view.bottom, from: box(element).top >= view.top }))
            .filter(({ whole, from }) => whole || from);
        const state = { frames: 0, blocks: seen.length, moved: 0, what: '', shields: 0, stop: false };
        (window as unknown as { viewWatched: typeof state }).viewWatched = state;
        new MutationObserver((changes) => changes.forEach((change) => change.addedNodes.forEach((node) => node instanceof Element && node.hasAttribute('data-tap-shield') && state.shields++))).observe(document.body, { childList: true });
        const look = () => {
            if (state.stop) return;
            requestAnimationFrame(look);
            state.frames++;
            for (const { element, first, whole } of seen) {
                // A face that has faded out for the next one.
                if (!element.isConnected && element instanceof HTMLImageElement) continue;
                const now = box(element);
                const moved = element.isConnected ? Math.max(Math.abs(now.top - first.top), Math.abs(now.left - first.left), whole ? Math.abs(now.height - first.height) : 0) : 999;
                if (moved > state.moved) [state.moved, state.what] = [moved, element.textContent?.slice(0, 40) ?? ''];
            }
        };
        requestAnimationFrame(look);
    });
    return () =>
        page.evaluate(() => {
            const { viewWatched } = window as unknown as { viewWatched: { frames: number; blocks: number; moved: number; what: string; shields: number; stop: boolean } };
            viewWatched.stop = true;
            return viewWatched;
        });
}

for (const text of ['novel', 'bubbles'] as const) {
    test(`feelings come late: nothing on the screen moves, and the new picture is there when the reader comes back: ${text}`, async ({ page, request }) => {
        if (text === 'bubbles') await readAsBubbles(page);
        const { thread, reply, small, line, above } = await written(page, request);
        await bring(line(ON), 280);
        // Already the balloon, without what a picture brings.
        await expect(line(ON)).toHaveClass(/balloon/);
        await expect(line(ON)).not.toHaveAttribute('data-piece');
        await expect(line(ON).locator('.balloon-tail, img')).toHaveCount(0);
        const watched = await watchView(page);
        // Taps as they come: the guard against a double tap covers no spot for a picture that goes in elsewhere.
        while ((await above(UNDER).count()) === 0) {
            await page.touchscreen.tap(200, 200);
            await page.waitForTimeout(500);
        }
        // Under the view and over it: in. On the screen: nothing yet.
        await expect(above(UNDER)).toHaveCount(1);
        await expect(above(OVER)).toHaveCount(1);
        await expect(above(ON)).toHaveCount(0);
        await page.waitForTimeout(500);
        const { frames, blocks, moved, what, shields } = await watched();
        console.log(`waits, below, above (${text}): ${blocks} boxes in view over ${frames} frames, moved ${moved.toFixed(2)}px ${what}, tapped spots covered ${shields}`);
        expect(blocks).toBeGreaterThanOrEqual(3);
        expect(moved).toBeLessThanOrEqual(1);
        expect(shields).toBe(0);
        await expect(above(ON)).toHaveCount(0);

        // Away and back: it is there, in the new feeling, without a word on it.
        const at = await thread.evaluate((el) => el.scrollTop);
        await bring(line(ON), -400);
        await expect(above(ON)).toHaveCount(1);
        await thread.evaluate((el, top) => (el.scrollTop = top), at);
        await expect(above(ON)).toBeInViewport({ ratio: 1 });
        await expect(above(ON)).toHaveAttribute('data-feeling', 'joy');
        await expect(above(ON)).toHaveText('');
        await expect(above(ON).getByRole('button')).toHaveCount(0);
        await expect(small).toHaveCount(3);
        // Kai's last line draws the file he already has: no picture of the same face.
        await expect(above(11)).toHaveCount(0);
        // Right under a small picture: the same balloon, with a tail and its speaker's piece, as under a large one.
        await expect(line(ON)).toHaveClass(/balloon/);
        await expect(line(ON).locator('.balloon-tail')).toHaveCount(1);
        await expect(line(ON).locator('[data-piece-drawn]')).toHaveCount(1);
        for (const picture of await reply.locator('[data-banner], [data-new-face]').all()) await expect(picture.locator('xpath=following-sibling::*[1]')).toHaveAttribute('data-piece', /left|right/);
        await expect(reply.locator('[data-piece]')).toHaveCount(await reply.locator('[data-banner], [data-new-face]').count());

        // The same reply opened anew has them all from the first paint, and grows no more.
        await page.addInitScript(() => {
            const heights: number[] = [];
            (window as unknown as { heights: number[]; first: number }).heights = heights;
            const look = () => {
                requestAnimationFrame(look);
                const reply = document.querySelector('[data-thread] article[aria-label="AI reply"]');
                if (!reply) return;
                if (heights.length === 0) (window as unknown as { first: number }).first = reply.querySelectorAll('[data-new-face]').length;
                heights.push(reply.getBoundingClientRect().height);
            };
            requestAnimationFrame(look);
        });
        await page.reload();
        await expect(reply).toContainText('Nobody.');
        await page.waitForTimeout(1_200);
        const opened = await page.evaluate(() => {
            const { heights, first } = window as unknown as { heights: number[]; first: number };
            return { first, frames: heights.length, grew: Math.max(...heights) - Math.min(...heights) };
        });
        console.log(`opens whole (${text}): ${opened.first} small pictures in the first frame, grew ${opened.grew.toFixed(2)}px over ${opened.frames} frames`);
        expect(opened.first).toBe(3);
        expect(opened.grew).toBeLessThanOrEqual(1);
    });

    test(`a finger down or a scroll that still runs keeps a picture over the view out until it rests: ${text}`, async ({ page, request }) => {
        if (text === 'bubbles') await readAsBubbles(page);
        const { thread, line, above } = await written(page, request);
        await bring(line(ON), 280);
        const session = await page.context().newCDPSession(page);
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 300 }] });
        // Under the view needs no scroll of ours.
        await expect(above(UNDER)).toHaveCount(1, { timeout: 20_000 });
        await page.waitForTimeout(600);
        await expect(above(OVER)).toHaveCount(0);

        // Lifted into a scroll that goes on for a while, as a fling does: every step is where it was put.
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        const fling = await thread.evaluate(
            (el) =>
                new Promise<{ off: number; over: boolean }>((done) => {
                    let [frame, off, was] = [0, 0, el.scrollTop];
                    const step = () => {
                        off = Math.max(off, Math.abs(el.scrollTop - was));
                        if (++frame > 40) return done({ off, over: el.querySelectorAll('[data-new-face]').length > 1 });
                        el.scrollTop -= 1;
                        was = el.scrollTop;
                        requestAnimationFrame(step);
                    };
                    step();
                }),
        );
        expect(fling).toEqual({ off: 0, over: false });
        const watched = await watchView(page);
        await expect(above(OVER)).toHaveCount(1);
        await page.waitForTimeout(300);
        const { moved, what } = await watched();
        console.log(`after the fling (${text}): moved ${moved.toFixed(2)}px ${what}`);
        expect(moved).toBeLessThanOrEqual(1);
        await expect(above(ON)).toHaveCount(0);
    });
}

test('at the end of the thread, or as good as there, the pictures over the view go in and the last lines stay; the next Send brings the rest', async ({ page, request }) => {
    const { thread, box, send, small, line, above } = await written(page, request);
    // 30px short of the end still counts as there, and the thread would go to its end after any change.
    await thread.evaluate((el) => (el.scrollTop = el.scrollHeight - el.clientHeight - 30));
    // Her last line is on the screen.
    await expect(line(UNDER)).toBeInViewport();
    const watched = await watchView(page);
    await expect(above(ON)).toHaveCount(1, { timeout: 20_000 });
    await expect(above(OVER)).toHaveCount(1);
    await page.waitForTimeout(400);
    const { moved, what } = await watched();
    const fromEnd = await thread.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
    console.log(`near the end: moved ${moved.toFixed(2)}px ${what}, ${fromEnd.toFixed(1)}px from the end`);
    expect(moved).toBeLessThanOrEqual(1);
    await expect(above(UNDER)).toHaveCount(0);

    await script(request, 'Snow falls.', [], 0);
    await box.fill('Nobody.');
    await send.tap();
    await expect(small).toHaveCount(3);
    await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Snow falls.');
    await expect.poll(() => thread.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
});

test('both sizes are fixed: before the pictures load, after, and when they are not found', async ({ page, request }) => {
    const { url, chat } = await camp(page, request);
    await script(request, REPLY, FEELINGS, 0);
    expect((await request.post(`${chat}/messages`, { data: { text: 'I missed you.' } })).ok()).toBe(true);
    await expect.poll(async () => (await (await request.get(chat)).json()).messages.at(-1).judge?.status).toBe('done');
    const { large, small, thread } = screen(page);
    const sizes = () =>
        thread.evaluate((el) => {
            // The Messages alone: "1 new reply" stands among them only when the last visit left before the end.
            const all = [...el.querySelectorAll('article')].reduce((sum, one) => sum + one.getBoundingClientRect().height, 0);
            const tall = (selector: string) => [...new Set([...el.querySelectorAll(selector)].map((one) => one.getBoundingClientRect().height))];
            return { large: tall('[data-banner]'), small: tall('[data-new-face]'), sideways: el.scrollWidth - el.clientWidth, all };
        });
    for (const [width, tall] of [[320, 240], [390, 240], [1280, 300]] as const) {
        await page.setViewportSize({ width, height: 844 });
        const heights: number[] = [];
        for (const way of ['held', 'loaded', 'not found'] as const) {
            await page.unrouteAll({ behavior: 'ignoreErrors' });
            if (way !== 'loaded') await page.route('**/api/images/**', (route) => (way === 'held' ? undefined : route.fulfill({ status: 404, body: '' })));
            await page.goto(url);
            await expect(large).toHaveCount(2);
            await expect(small).toHaveCount(3);
            await small.last().scrollIntoViewIfNeeded();
            if (way === 'loaded') await expect(small.last().locator('[data-banner-picture="figure"]')).toHaveAttribute('data-shown', 'true');
            else await page.waitForTimeout(300);
            const { all, ...now } = await sizes();
            expect(now, `${width}px, ${way}`).toEqual({ large: [tall], small: [tall], sideways: 0 });
            heights.push(all);
        }
        console.log(`sizes at ${width}: ${tall}, thread ${heights.join(', ')}px`);
        expect(new Set(heights).size).toBe(1);
    }
});

test('every line starts with who speaks, with the pictures on and off; what is stored, and Edit, have no name in them', async ({ page, request }) => {
    const { url, chat } = await camp(page, request);
    const words = ['Fine. *She looks away.*', 'So.', 'ฉันไม่ได้โกรธนะ *กอดอก*'];
    await script(request, ['The lamp gutters.', `@Nara: ${words[0]}`, `@Nara: ${words[1]}`, '@Old Marrow: Boots off.', `@Nara: ${words[2]}`].join('\n\n'), ['joy', 'anger', 'joy'], 0);
    expect((await request.post(`${chat}/messages`, { data: { text: 'I missed you.' } })).ok()).toBe(true);
    const { reply } = screen(page);
    for (const pictures of ['on', 'off']) {
        await page.addInitScript((choice) => localStorage.setItem('storytell.threadPictures', choice), pictures);
        await page.goto(url);
        const lines = page.locator('[data-line]');
        // Two in the Opening, four here.
        await expect(lines).toHaveCount(6);
        const read = await lines.evaluateAll((all) =>
            all.map((group) => ({ name: document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent, starts: group.querySelector('p')!.innerText, high: group.getBoundingClientRect().height, lang: group.querySelector('p [lang]')?.textContent ?? null })),
        );
        expect(read.map((line) => line.name)).toEqual(['Tam', 'Nara', 'Nara', 'Nara', 'Old Marrow', 'Nara']);
        for (const line of read) expect(line.starts.startsWith(`${line.name}: `), line.starts).toBe(true);
        // Thai is marked on the words alone.
        expect(read.at(-1)!.lang).toBe('ฉันไม่ได้โกรธนะ กอดอก');
        const short = read.find((line) => line.starts.endsWith('Boots off.'))!;
        if (pictures === 'on') {
            // One line of words in the balloon, no higher for the name that is a button.
            expect(short.high).toBeCloseTo(read[1].high, 1);
            await expect(page.locator('[data-line]:not(.balloon)')).toHaveCount(0);
        } else {
            // One line of words, no higher for the name that is a button in the line beside.
            expect(short.high).toBeCloseTo(read[1].high, 1);
            await expect(page.locator('[data-line] img, [data-banner], [data-new-face]')).toHaveCount(0);
            const name = reply.getByRole('button', { name: 'Profile of Nara' });
            await expect(name).toHaveCount(1);
            // 44px high to a finger: a tap 18px over its middle still opens the profile.
            const box = (await name.boundingBox())!;
            await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2 - 18);
            await expect(page.getByRole('dialog', { name: 'Nara' })).toBeVisible();
            await page.keyboard.press('Escape');
        }
    }
    const stored = (await (await request.get(chat)).json()).messages.at(-1).parts as { kind: string; text: string }[];
    expect(stored.filter((part) => part.kind === 'speech').map((part) => part.text)).toEqual([words[0], words[1], 'Boots off.', words[2]]);
    await reply.getByRole('button', { name: 'More actions' }).tap();
    await page.waitForTimeout(600);
    await reply.getByRole('button', { name: 'Edit' }).tap();
    await expect(page.getByRole('textbox', { name: 'Message text' })).toHaveValue(new RegExp(`@Nara: Fine\\.`));
    await expect(page.getByRole('textbox', { name: 'Message text' })).not.toHaveValue(/Nara: “|Nara: Nara/);
});

for (const text of ['novel', 'bubbles'] as const) {
    test(`every spoken line is the balloon, from its first word on, whoever speaks: ${text}`, async ({ page, request }) => {
        await page.setViewportSize({ width: 320, height: 700 });
        if (text === 'bubbles') await readAsBubbles(page);
        const { url } = await camp(page, request);
        const said = ['The lamp gutters.', '@Nara: You came back.', LONG, '@Nara: Sit.', 'The fire settles.', `@Nara: ${LONG}`, '@Tam: Boots off.', '@Old Marrow: ระวังธรณีประตูด้วยนะ มันลื่นมากตั้งแต่เมื่อคืนแล้ว'].join('\n\n');
        await script(request, said, ['joy', 'joy', 'joy', 'neutral', 'neutral'], 1, 12);
        // Every frame from the start: any spoken line that is not the balloon, or has a round picture, and how many were seen as they were written.
        await page.addInitScript(() => {
            const state = { bare: 0, written: 0, frames: 0 };
            (window as unknown as { lines: typeof state }).lines = state;
            const look = () => {
                requestAnimationFrame(look);
                state.frames++;
                state.bare += document.querySelectorAll('[data-thread] [data-line]:not(.balloon), [data-thread] [data-line] .rounded-full').length;
                if (document.querySelector('[data-thread] [data-line] [class*="after:bg-accent"]')) state.written++;
            };
            requestAnimationFrame(look);
        });
        await page.goto(url);
        const { box, send, reply, writing } = screen(page);
        await box.fill('I missed you.');
        await send.tap();
        await expect(reply).toContainText('ตั้งแต่เมื่อคืนแล้ว', { timeout: 30_000 });
        await expect(writing).toHaveCount(0);
        await expect(reply.locator('[data-line].balloon')).toHaveCount(5);
        await page.waitForTimeout(500);
        const { bare, written: seen, frames } = await page.evaluate(() => (window as unknown as { lines: { bare: number; written: number; frames: number } }).lines);
        console.log(`the balloon from the first word (${text}): ${bare} without, over ${frames} frames, ${seen} with a line being written`);
        expect(bare).toBe(0);
        expect(seen).toBeGreaterThan(20);

        // As wide as the one under the picture, in their own colour, and grey for one outside the cast; nothing past the screen.
        const drawn = await reply.locator('[data-line]').evaluateAll((all) => all.map((one) => ({ width: one.getBoundingClientRect().width, colour: (one as HTMLElement).style.getPropertyValue('--speaker-colour'), tails: one.querySelectorAll('.balloon-tail').length })));
        expect(new Set(drawn.map((one) => one.width))).toEqual(new Set([280]));
        expect(drawn.map((one) => one.tails)).toEqual([1, 0, 0, 0, 0]);
        expect(drawn.map((one) => one.colour)).toEqual(['var(--character-1)', 'var(--character-1)', 'var(--character-1)', 'var(--character-3)', 'var(--character-neutral)']);
        expect(await page.evaluate(() => { const thread = document.querySelector('[data-thread]')!; return [thread.scrollWidth - thread.clientWidth, document.documentElement.scrollWidth - window.innerWidth]; })).toEqual([0, 0]);

        // The name of a line without a picture above opens their profile: 44px to a finger.
        const name = reply.getByRole('group', { name: 'Tam' }).getByRole('button', { name: 'Profile of Tam' });
        await name.scrollIntoViewIfNeeded();
        const at = (await name.boundingBox())!;
        await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2 - 18);
        await expect(page.getByRole('dialog', { name: 'Tam' })).toBeVisible();
        await expect(reply.getByRole('group', { name: 'Old Marrow' }).getByRole('button')).toHaveCount(0);
    });
}

test('a line starts with what they are called for short; the profile has the whole name, and two of one name keep theirs', async ({ page, request }) => {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Ferry' } })).json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A ferry.', opening: '@Dame Petra Lind: Mind the rope.\n\n@Anna Vale: Which rope?\n\n@Lady Anna Reed: Quite.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    for (const name of ['Dame Petra Lind', 'Anna Vale', 'Lady Anna Reed']) await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Low.' } });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    for (const text of ['novel', 'bubbles']) {
        await page.addInitScript((choice) => localStorage.setItem('storytell.threadText', choice), text);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        for (const name of ['Petra', 'Anna Vale', 'Lady Anna Reed']) await expect(page.getByRole('group', { name, exact: true }), text).toHaveCount(1);
        await page.getByRole('button', { name: 'Profile of Dame Petra Lind' }).tap();
        await expect(page.getByRole('dialog', { name: 'Dame Petra Lind' })).toBeVisible();
    }
});
