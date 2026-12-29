import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { closeDoor, doorItem, openDoorPage } from './harness/door';

// A checked reply is stored first and then told line by line (.scratch/speed/issues/04-checked-then-streamed.md).
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}';
const SHORT = 'Rain lashes the gallery glass.\n\n@Mira: You took your time, keeper. Boots off, and mind the oil.\n\nShe slides the logbook across the table.';
const LONG = Array.from({ length: 24 }, (_, at) =>
    at % 3 === 1 ? `@Mira: Line ${at + 1}. The lamp will not light itself, keeper, and the tide does not wait for either of us.` : `Paragraph ${at + 1}: the storm leans on the tower, and the old stairs groan under the weight of the wind.`,
).join('\n\n');

/** A reply the model takes `ms` for: none of it shows until it is checked. */
const slowly = (text: string, ms: number) => ({ text, model: 'glm-5.3', pieceSize: Math.ceil(text.length / 5), pieceDelayMs: ms / 5 });

let made: number | null = null;

async function makeChat(request: APIRequestContext, checkReplies = true) {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Lighthouse' } })).json()).id as number;
    made = storyId;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse.', opening: 'The lamp went out.\n\n@Mira: Boots off.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    const api = `/api/stories/${storyId}/chats/${chatId}`;
    if (!checkReplies) await request.patch(api, { data: { checkReplies: false } });
    return { api, url: `/stories/${storyId}/chats/${chatId}` };
}

async function script(request: APIRequestContext, ...replies: (string | object)[]) {
    await request.delete(FAKE);
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: replies.map((reply) => (typeof reply === 'string' ? { text: reply, model: 'glm-5.3' } : reply)) } });
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: replies.map(() => NO_CHANGE) } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: replies.map(() => '{"operations":[]}') } });
}

interface Look {
    at: number;
    /** Lines of text in sight, of all; and blocks. */
    lines: number;
    of: number;
    /** Where the reply, and what stands over it, is on the screen. */
    top: number;
    scroll: number;
    stored: boolean;
}

/** Writes down, once a frame, how much of the newest reply is in sight and where it stands. */
async function watch(page: Page) {
    // The Opening is on the page, so it is not taken for the new reply.
    await expect(composerOf(page)).toBeVisible();
    await page.evaluate(() => {
        const looks: unknown[] = [];
        (window as unknown as { looks: unknown[] }).looks = looks;
        const before = document.querySelectorAll('[data-reply]').length;
        const look = () => {
            requestAnimationFrame(look);
            const thread = document.querySelector('[data-thread]')!;
            const replies = [...document.querySelectorAll<HTMLElement>('[data-reply]')];
            const reply = replies.at(-1);
            if (!reply || replies.length <= before) return;
            let lines = 0;
            let of = 0;
            for (const words of reply.querySelectorAll<HTMLElement>('[data-parts] p')) {
                const all = Math.round(words.getBoundingClientRect().height / parseFloat(getComputedStyle(words).lineHeight));
                of += all;
                let seen = 1;
                for (let at: HTMLElement | null = words; at && at !== reply; at = at.parentElement) seen = Math.min(seen, Number(getComputedStyle(at).opacity));
                if (seen < 0.02) continue;
                const cut = /inset\(\S+ \S+ ([\d.]+)%/.exec(getComputedStyle(words).clipPath);
                lines += Math.round(all * (1 - Number(cut?.[1] ?? 0) / 100));
            }
            looks.push({ at: performance.now(), lines, of, top: reply.getBoundingClientRect().top, scroll: thread.scrollTop, stored: reply.hasAttribute('data-message-id') });
        };
        requestAnimationFrame(look);
    });
}

const looksOf = (page: Page) => page.evaluate(() => (window as unknown as { looks: Look[] }).looks);
const whole = (page: Page) => expect.poll(async () => (await looksOf(page)).at(-1), { timeout: 8_000 }).toMatchObject({ stored: true });
const allThere = async (page: Page) => {
    await expect.poll(async () => { const last = (await looksOf(page)).at(-1); return last !== undefined && last.stored && last.lines === last.of; }, { timeout: 8_000, intervals: [30] }).toBe(true);
    return looksOf(page);
};
const composerOf = (page: Page) => page.getByRole('form', { name: 'Composer' });

async function send(page: Page, words = 'Evening.') {
    await composerOf(page).getByRole('textbox', { name: 'Write as Ash' }).fill(words);
    await composerOf(page).getByRole('button', { name: 'Send' }).tap();
}

test.afterEach(async ({ request }) => {
    await request.delete(FAKE);
    if (made !== null) await request.delete(`/api/stories/${made}`);
    made = null;
});

for (const [name, text] of [['short', SHORT], ['long', LONG]] as const) {
    test(`a ${name} checked reply has its first line at once, comes line by line, is whole in time, and nothing of it moves`, async ({ page, request }) => {
        const { url, api } = await makeChat(request);
        await script(request, text);
        await page.goto(url);
        await expect(composerOf(page)).toBeVisible();
        await watch(page);
        let sent = 0;
        page.on('request', (asked) => void (asked.method() === 'POST' && asked.url().includes(api) && sent++));
        await send(page);
        const looks = await allThere(page);
        const first = looks[0];
        expect(first.lines, 'the first frame with the reply has its first line').toBeGreaterThanOrEqual(1);
        expect(first.lines).toBeLessThan(first.of);
        looks.slice(1).forEach((look, at) => expect(look.lines, 'what stands stays').toBeGreaterThanOrEqual(looks[at].lines));
        expect(new Set(looks.map((look) => look.lines)).size).toBeGreaterThanOrEqual(4);
        const done = looks.find((look) => look.lines === look.of)!;
        expect(done.at - first.at).toBeLessThan(4_300);
        await page.waitForTimeout(500);
        const after = await looksOf(page);
        for (const look of after) expect(Math.abs(look.top - first.top)).toBeLessThan(1);
        // It can be read from its first line.
        const thread = (await page.getByRole('region', { name: 'Messages' }).boundingBox())!;
        expect(first.top).toBeGreaterThanOrEqual(thread.y);
        expect(first.top).toBeLessThan(thread.y + thread.height - 60);
        if (name === 'short') await expect(page.getByRole('group', { name: 'Message actions' })).toBeInViewport({ ratio: 0.9 });
        await expect(page.locator('[data-telling-caret]')).toHaveCount(0);
        expect(sent).toBe(1);
        const { messages } = await (await request.get(api)).json();
        expect(messages).toHaveLength(3);
    });
}

test('the first reply of a Chat does not move as the hint over the box goes', async ({ page, request }) => {
    await makeChat(request);
    // An Opening the view cannot hold, so a short reply stands at the end of the thread.
    await request.patch(`/api/stories/${made}`, { data: { opening: LONG } });
    const api = `/api/stories/${made}/chats/${(await (await request.post(`/api/stories/${made}/chats`)).json()).id}`;
    await script(request, SHORT);
    await page.goto(`/stories/${made}/chats/${api.split('/').at(-1)}`);
    const hint = page.locator('[data-hint="first-chat"]');
    await expect(hint).toBeVisible();
    await watch(page);
    await send(page);
    await expect(hint).toHaveCount(0);
    await allThere(page);
    await page.waitForTimeout(500);
    const looks = await looksOf(page);
    for (const look of looks) expect(Math.abs(look.top - looks[0].top)).toBeLessThan(1);
});

test('a tap on the reply shows all of it, and does nothing else', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG);
    await page.goto(url);
    await watch(page);
    await send(page);
    await whole(page);
    await page.locator('[data-reply]').last().getByText('Paragraph 1:').tap();
    const { lines, of } = (await looksOf(page)).at(-1)!;
    await page.waitForTimeout(60);
    const now = (await looksOf(page)).at(-1)!;
    expect(lines).toBeLessThanOrEqual(of);
    expect(now.lines).toBe(now.of);
    expect(now.at - (await looksOf(page))[0].at).toBeLessThan(3_000);
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const words of ['Boots off.', 'Boots off, keeper, and mind the oil on the stairs. I am thinking.']) test(`the caret stands past the words of its line, the closing quote too: ${words}`, async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, `Rain.\n\n@Mira: ${words}\n\nShe waits.`);
    await page.goto(url);
    await expect(composerOf(page)).toBeVisible();
    await page.evaluate(() => {
        const gaps: number[] = [];
        (window as unknown as { gaps: number[] }).gaps = gaps;
        const look = () => {
            requestAnimationFrame(look);
            const caret = document.querySelector('[data-telling-caret]')?.getBoundingClientRect();
            const said = [...([...document.querySelectorAll('[data-reply] [data-line] p > span:last-of-type > span')].at(-1)?.getClientRects() ?? [])].at(-1);
            if (caret && said && caret.top < said.bottom && caret.bottom > said.top) gaps.push(caret.left - said.right);
        };
        requestAnimationFrame(look);
    });
    await send(page);
    await expect(page.locator('[data-telling-caret]')).toHaveCount(1);
    await expect(page.locator('[data-telling-caret]')).toHaveCount(0);
    const gaps = await page.evaluate(() => (window as unknown as { gaps: number[] }).gaps);
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(2);
});

test('a tap where a button will stand asks for the rest, and a button in sight does what it says', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, SHORT, SHORT);
    await page.goto(url);
    await watch(page);
    await send(page);
    const again = page.getByRole('button', { name: 'Again' });
    await expect(again).toBeAttached();
    const { x, y, width, height } = (await again.boundingBox())!;
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await page.waitForTimeout(100);
    const now = (await looksOf(page)).at(-1)!;
    expect(now.lines).toBe(now.of);
    expect(now.at - (await looksOf(page))[0].at).toBeLessThan(1_000);
    await expect(page.getByRole('status').filter({ hasText: 'Writing' })).toHaveCount(0);
    await again.tap();
    await expect(page.getByRole('group', { name: 'Reply versions' }).getByLabel('Version 2 of 2')).toBeVisible();
});

test('a Send shows the rest at once, and the box takes words all along', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG, SHORT);
    await page.goto(url);
    await watch(page);
    await send(page);
    await whole(page);
    await send(page, 'And then?');
    await expect(page.getByRole('article', { name: 'Ash said' })).toHaveCount(2);
    const hidden = await page.locator('[data-reply]').nth(1).evaluate((reply) => reply.getAnimations({ subtree: true }).length);
    expect(hidden).toBe(0);
    await expect(page.locator('[data-reply]')).toHaveCount(3);
});

test('a reload in the middle has the whole reply, and an opened Chat tells nothing', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG);
    await page.goto(url);
    await watch(page);
    await send(page);
    await expect(page.locator('[data-telling-caret]')).toHaveCount(1);
    await page.reload();
    const reply = page.locator('[data-reply]').last();
    await expect(reply).toContainText('Paragraph 24:');
    expect(await reply.evaluate((element) => element.getAnimations({ subtree: true }).filter((one) => one.playState === 'running' && one.effect!.getComputedTiming().iterations === 1).length)).toBe(0);
    await expect(page.locator('[data-reply]')).toHaveCount(2);
});

test('with reduced motion it is whole at once, read from its top', async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { url } = await makeChat(request);
    await script(request, LONG);
    await page.goto(url);
    await watch(page);
    await send(page);
    await whole(page);
    const looks = await looksOf(page);
    expect(looks[0].lines).toBe(looks[0].of);
    for (const look of looks) expect(Math.abs(look.top - looks[0].top)).toBeLessThan(1);
});

test('a user who scrolled up while waiting is left where they are', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG, slowly(LONG, 2_500));
    await page.goto(url);
    await send(page);
    await expect(page.getByRole('group', { name: 'Message actions' })).toBeVisible();
    await watch(page);
    await composerOf(page).getByRole('button', { name: 'Continue' }).tap();
    await expect(page.getByRole('status').filter({ hasText: 'Writing' })).toBeVisible();
    const thread = page.getByRole('region', { name: 'Messages' });
    await thread.evaluate((element) => {
        element.scrollTop = 200;
    });
    const looks = await allThere(page);
    for (const look of looks) expect(Math.abs(look.scroll - 200)).toBeLessThan(1);
});

test('a page put away while waiting finds the reply whole on its return', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, slowly(LONG, 1_500));
    await page.goto(url);
    await watch(page);
    const hide = (hidden: boolean) =>
        page.evaluate((value) => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
            document.dispatchEvent(new Event('visibilitychange'));
        }, hidden);
    await send(page);
    await hide(true);
    await page.waitForTimeout(2_500);
    await hide(false);
    const looks = await allThere(page);
    const seen = looks.filter((look) => look.stored);
    expect(seen[0].lines).toBe(seen[0].of);
});

test('Continue and Again tell theirs too, and another Reply version does not', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, SHORT, LONG);
    await page.goto(url);
    const caret = page.locator('[data-telling-caret]');
    await composerOf(page).getByRole('button', { name: 'Continue' }).tap();
    await expect(caret).toHaveCount(1);
    await expect(caret).toHaveCount(0);
    const actions = page.getByRole('group', { name: 'Message actions' });
    await actions.getByRole('button', { name: 'Again' }).tap();
    await expect(caret).toHaveCount(1);
    await expect(caret).toHaveCount(0);
    await page.evaluate(() => {
        new MutationObserver((changes) => {
            for (const change of changes) for (const node of change.addedNodes) if ((node as HTMLElement).dataset?.tellingCaret !== undefined) (window as unknown as { told: boolean }).told = true;
        }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByRole('button', { name: /previous version|version 1/i }).first().tap();
    await expect(page.locator('[data-reply]').last()).toContainText('logbook');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { told?: boolean }).told ?? false)).toBe(false);
});

test('each reply of a Watch is told', async ({ page, request }) => {
    const { url, api } = await makeChat(request);
    await script(request, slowly(SHORT, 600), slowly(SHORT, 2_500), slowly(SHORT, 2_500));
    await page.goto(url);
    await expect(composerOf(page)).toBeVisible();
    await page.evaluate(() => {
        (window as unknown as { told: number }).told = 0;
        new MutationObserver((changes) => {
            for (const change of changes) for (const node of change.addedNodes) if ((node as HTMLElement).getAttribute?.('aria-busy') === 'true' && (node as HTMLElement).querySelector('[data-telling-caret]')) (window as unknown as { told: number }).told++;
        }).observe(document.body, { childList: true, subtree: true });
    });
    await (await doorItem(page, 'Watch the story')).tap();
    const sheet = page.getByRole('dialog', { name: 'Watch the story' });
    await sheet.getByText('3', { exact: true }).tap();
    await sheet.getByRole('button', { name: 'Start watching' }).tap();
    await expect(page.locator('[data-telling-caret]')).toHaveCount(1, { timeout: 10_000 });
    await expect.poll(async () => (await (await request.get(api)).json()).messages.length, { timeout: 20_000 }).toBe(4);
    await expect.poll(() => page.evaluate(() => (window as unknown as { told: number }).told), { timeout: 8_000 }).toBe(3);
});

/** Holds the first reply of a Watch back until the word that it is stored, so both come at once, and then the page's next frame for `frameMs`. The others come as ever. */
async function storedBeforeDrawn(page: Page, frameMs: number) {
    await page.addInitScript((late) => {
        const frame = window.requestAnimationFrame.bind(window);
        const cancel = window.cancelAnimationFrame.bind(window);
        let holding = false;
        let joined = false;
        window.requestAnimationFrame = (then) => (holding ? -window.setTimeout(() => frame(then), late) : frame(then));
        window.cancelAnimationFrame = (id) => (id < 0 ? window.clearTimeout(-id) : cancel(id));
        const fetched = window.fetch.bind(window);
        window.fetch = async (...asked) => {
            const answer = await fetched(...asked);
            if (!answer.body || !answer.headers.get('content-type')?.startsWith('text/event-stream') || !new URL(answer.url).pathname.endsWith('/watch')) return answer;
            let rest = '';
            let held = '';
            const events = answer.body.pipeThrough(new TextDecoderStream()).pipeThrough(
                new TransformStream<string, string>({
                    transform(chunk, out) {
                        const come = (rest + chunk).split(/(?<=\n\n)/);
                        rest = come.at(-1)!.endsWith('\n\n') ? '' : come.pop()!;
                        for (const event of come) {
                            held += event;
                            if (!joined && event.startsWith('event: parts')) continue;
                            if (held !== event) {
                                joined = true;
                                (window as unknown as { joined: boolean }).joined = true;
                                holding = late > 0;
                                window.setTimeout(() => (holding = false), late);
                            }
                            out.enqueue(held);
                            held = '';
                        }
                    },
                }),
            );
            return new Response(events.pipeThrough(new TextEncoderStream()), { status: answer.status, headers: answer.headers });
        };
    }, frameMs);
}

for (const [name, frameMs] of [
    ['is drawn', 0],
    ['is drawn, and the Chat is read again first', 600],
] as const) {
    test(`each reply of a Watch is told when the word that the first is stored comes before it ${name}`, async ({ page, request }) => {
        const { url, api } = await makeChat(request);
        await script(request, slowly(SHORT, 600), slowly(SHORT, 2_500), slowly(SHORT, 2_500));
        await storedBeforeDrawn(page, frameMs);
        await page.goto(url);
        await expect(composerOf(page)).toBeVisible();
        // The stored Messages that were seen being told.
        await page.evaluate(() => {
            const told = new Set<string>();
            (window as unknown as { toldIds: Set<string> }).toldIds = told;
            new MutationObserver(() => {
                const id = document.querySelector('[data-telling-caret]')?.closest('[data-message-id]')?.getAttribute('data-message-id');
                if (id) told.add(id);
            }).observe(document.body, { childList: true, subtree: true });
        });
        await (await doorItem(page, 'Watch the story')).tap();
        const sheet = page.getByRole('dialog', { name: 'Watch the story' });
        await sheet.getByText('3', { exact: true }).tap();
        await sheet.getByRole('button', { name: 'Start watching' }).tap();
        const stored = async () => ((await (await request.get(api)).json()).messages as { id: number }[]).slice(1).map((message) => String(message.id));
        await expect.poll(async () => (await stored()).length, { timeout: 20_000 }).toBe(3);
        const ids = await stored();
        await expect.poll(() => page.evaluate(() => [...(window as unknown as { toldIds: Set<string> }).toldIds]), { timeout: 8_000 }).toEqual(ids);
        expect(await page.evaluate(() => (window as unknown as { joined?: boolean }).joined)).toBe(true);
    });
}

test('the last reply of a Watch is told when the word that the Watch has ended comes before the Chat is read', async ({ page, request }) => {
    const { url, api } = await makeChat(request);
    await script(request, SHORT, SHORT, slowly(LONG, 600));
    await page.goto(url);
    await expect(composerOf(page)).toBeVisible();
    // The API says that the last reply is stored and, moments later, that the Watch has ended: both are here before the Chat.
    await page.route((asked) => asked.pathname === api, async (route) => {
        const answer = await route.fetch();
        await new Promise((resolve) => setTimeout(resolve, 700));
        await route.fulfill({ response: answer });
    });
    // What the caret stands in, each time it comes to another: a Message, or the reply that is not stored yet.
    await page.evaluate(() => {
        const told: string[] = [];
        (window as unknown as { toldIn: string[] }).toldIn = told;
        new MutationObserver(() => {
            const reply = document.querySelector('[data-telling-caret]')?.closest('[data-reply]');
            const name = reply && (reply.getAttribute('data-message-id') ?? 'coming');
            if (name && told.at(-1) !== name) told.push(name);
        }).observe(document.body, { childList: true, subtree: true });
    });
    await (await doorItem(page, 'Watch the story')).tap();
    const sheet = page.getByRole('dialog', { name: 'Watch the story' });
    await sheet.getByText('3', { exact: true }).tap();
    await sheet.getByRole('button', { name: 'Start watching' }).tap();
    await expect(page.locator('[data-band="watch-ended"]')).toHaveText(/Watched 3 replies/, { timeout: 20_000 });
    const last = String((await (await request.get(api)).json()).messages.at(-1).id);
    await expect(page.locator(`[data-message-id="${last}"]`)).toBeVisible();
    // Told as it came, and on from there once stored: never the reply before it over again.
    await expect.poll(() => page.evaluate(() => (window as unknown as { toldIn: string[] }).toldIn.slice(-2))).toEqual(['coming', last]);
});

/** Holds back the reads of the Chat, from the page, that `which` picks (by how many Messages they have, and which with that many it is, from 1); answers what lets them all through. */
async function holdReads(page: Page, api: string, which: (messages: number, nth: number) => boolean) {
    const held: (() => Promise<void>)[] = [];
    const seen = new Map<number, number>();
    await page.route((asked) => asked.pathname === api, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const answer = await route.fetch();
        const { length } = (await answer.json()).messages;
        const nth = (seen.get(length) ?? 0) + 1;
        seen.set(length, nth);
        if (!which(length, nth)) return route.fulfill({ response: answer });
        await new Promise<void>((resolve) => held.push(async () => (await route.fulfill({ response: answer }), resolve())));
    });
    return { count: () => held.length, release: async () => void (await Promise.all(held.map((go) => go()))) };
}

async function watchThree(page: Page) {
    await (await doorItem(page, 'Watch the story')).tap();
    const sheet = page.getByRole('dialog', { name: 'Watch the story' });
    await sheet.getByText('3', { exact: true }).tap();
    await sheet.getByRole('button', { name: 'Start watching' }).tap();
}

const FRESH = 'Fresh wind over the gallery.\n\n@Mira: So you stand.';
/** Sends, lets the held reads through once the reply is there, and looks that they change nothing. */
async function sendThenRelease(page: Page, reads: { release(): Promise<void> }) {
    await send(page, 'I stand up.');
    await expect(page.getByText('So you stand.')).toBeVisible();
    await expect(page.locator('[data-reply][data-message-id]').last()).toContainText('So you stand.');
    await reads.release();
    // Long enough for a late read to be drawn: what is looked for is that nothing happens.
    await page.waitForTimeout(700);
    await expect(page.getByText('So you stand.')).toBeVisible();
    await expect(page.getByText('I stand up.')).toBeVisible();
}

for (const last of ['comes first', 'is refused'] as const) {
    test(`a read of a Watch that comes late, after a send, leaves the new reply on the page: the last read ${last}`, async ({ page, request }) => {
        const { url, api } = await makeChat(request);
        await script(request, SHORT, SHORT, SHORT, FRESH);
        await page.goto(url);
        // Of the two reads with the third reply, the first hangs.
        const reads = await holdReads(page, api, (messages, nth) => messages === 4 && nth === 1);
        if (last === 'is refused') {
            let nth = 0;
            await page.route((asked) => asked.pathname === api, async (route) => {
                if (route.request().method() !== 'GET') return route.fallback();
                const { messages } = await (await route.fetch()).json();
                if (messages.length === 4 && ++nth === 2) return route.fulfill({ status: 500, json: { error: { code: '500.000.001', message: 'No.' } } });
                return route.fallback();
            });
        }
        await watchThree(page);
        await expect(page.locator('[data-band="watch-ended"]')).toHaveText(/Watched 3 replies/, { timeout: 20_000 });
        expect(reads.count()).toBe(1);
        await sendThenRelease(page, reads);
    });
}

test('the read after a Stop that comes late, after a send, leaves the new reply on the page', async ({ page, request }) => {
    const { url, api } = await makeChat(request);
    await script(request, SHORT, slowly(SHORT, 20_000), FRESH);
    await page.goto(url);
    // The first read with one reply is the Watch's own; the next is the Stop's.
    const reads = await holdReads(page, api, (messages, nth) => messages === 2 && nth === 2);
    await watchThree(page);
    const band = page.locator('[data-band="watch"]');
    await expect(band).toContainText('2 of 3', { timeout: 20_000 });
    await expect(page.locator('[data-reply][data-message-id]')).toHaveCount(2);
    await band.getByRole('button', { name: 'Stop' }).tap();
    await expect(band).toHaveCount(0);
    await expect.poll(reads.count).toBe(1);
    await sendThenRelease(page, reads);
});

test('with Check replies off a reply streams as it is written, untold', async ({ page, request }) => {
    const { url } = await makeChat(request, false);
    await script(request, { text: SHORT, model: 'glm-5.3', pieceSize: 4, pieceDelayMs: 40 });
    await page.goto(url);
    await send(page);
    await expect(page.locator('[data-reply]').last()).toContainText('Rain lashes');
    await expect(page.getByRole('status').filter({ hasText: 'Writing' })).toBeVisible();
    await expect(page.locator('[data-telling-caret]')).toHaveCount(0);
    await expect(page.locator('[data-reply]').last()).toContainText('She slides the logbook');
    await expect(page.locator('[data-telling-caret]')).toHaveCount(0);
});

const NEW = 'Fresh wind over the gallery.\n\n@Mira: So you stand. Good. Hold the lamp, then, and mind the third stair.\n\nShe hands it over.';
const said = (page: Page) => page.getByRole('article', { name: 'Ash said' });
/** Waits until the newest reply holds `words` and all of it stands. */
async function told(page: Page, words: string) {
    await expect(page.locator('[data-reply]').last()).toContainText(words);
    await expect(page.locator('[data-telling-caret]')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Message actions' })).toBeAttached();
}
/** The empty room under the newest reply's tools with the thread scrolled to its end, in px. */
const roomUnder = (page: Page) =>
    page.getByRole('region', { name: 'Messages' }).evaluate((thread) => {
        // A thread that fits has none to scroll to.
        if (thread.scrollHeight <= thread.clientHeight) return 0;
        thread.scrollTop = thread.scrollHeight;
        return thread.getBoundingClientRect().bottom - [...thread.querySelectorAll('[aria-label="Message actions"]')].at(-1)!.getBoundingClientRect().bottom;
    });
/** Where the reply with `words` stands, once a frame, against the thread's box. */
async function watchReply(page: Page, words: string) {
    await page.evaluate((text) => {
        const tops: number[] = [];
        (window as unknown as { tops: number[] }).tops = tops;
        const look = () => {
            requestAnimationFrame(look);
            const thread = document.querySelector('[data-thread]')!.getBoundingClientRect();
            const reply = [...document.querySelectorAll('[data-reply]')].find((one) => one.textContent!.includes(text));
            if (reply) tops.push(reply.getBoundingClientRect().top - thread.top);
        };
        requestAnimationFrame(look);
    }, words);
}
const topsOf = (page: Page) => page.evaluate(() => (window as unknown as { tops: number[] }).tops);

for (const [name, old, back] of [
    ['a short old reply', [SHORT], 1],
    ['a long old reply', [LONG], 1],
    ['two turns back', [SHORT, SHORT], 2],
    ['two turns back over long ones', [LONG, LONG], 2],
] as const) {
    test(`Save and rewind, ${name}: the new reply is in sight from its first line, and stays there`, async ({ page, request }) => {
        const { url, api } = await makeChat(request);
        await script(request, ...old, slowly(NEW, 600));
        for (let at = 0; at < old.length; at++) {
            await request.post(`${api}/messages`, { data: { text: `I sit, ${at + 1}.` } });
            await expect.poll(async () => (await (await request.get(api)).json()).messages.at(-1).judge?.status, { timeout: 10_000 }).toBe('done');
        }
        await page.goto(url);
        const mine = said(page).nth(-back);
        await mine.tap({ position: { x: 100, y: 10 } });
        await mine.getByRole('button', { name: 'Edit' }).tap();
        // Longer than it was, so what stands over the reply grows too.
        await page.getByRole('textbox', { name: 'Message text' }).fill('I stand instead, and look at the lamp for a good long while before I say anything at all to anyone.');
        await page.getByRole('button', { name: 'Save', exact: true }).tap();
        await watchReply(page, 'Fresh wind');
        await page.getByRole('button', { name: 'Save and rewind' }).tap();
        await told(page, 'Fresh wind');
        await page.waitForTimeout(400);
        const tops = await topsOf(page);
        const height = (await page.getByRole('region', { name: 'Messages' }).boundingBox())!.height;
        for (const top of tops) expect(Math.abs(top - tops[0])).toBeLessThan(1);
        expect(tops[0]).toBeGreaterThanOrEqual(0);
        expect(tops[0]).toBeLessThan(height - 60);
        await expect(said(page)).toHaveCount(old.length - back + 1);
        await expect(page.getByRole('group', { name: 'Message actions' })).toBeInViewport({ ratio: 0.9 });
        expect(await roomUnder(page)).toBeLessThan(60);
    });
}

test('the phone turned after a long reply was told: no empty room under it, and it is read from where it was', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG);
    await page.goto(url);
    await send(page);
    await told(page, 'Paragraph 24:');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('[data-reply]').last().getByText('Paragraph 1:')).toBeInViewport();
    expect(await roomUnder(page)).toBeLessThan(60);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await roomUnder(page)).toBeLessThan(60);
});

test('the phone turned while a long reply is told: all of it stands, from its first line, with no empty room', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG);
    await page.goto(url);
    await send(page);
    await expect(page.locator('[data-telling-caret]')).toHaveCount(1);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('[data-telling-caret]')).toHaveCount(0, { timeout: 1_000 });
    await told(page, 'Paragraph 24:');
    await expect(page.locator('[data-reply]').last().getByText('Paragraph 1:')).toBeInViewport();
    expect(await roomUnder(page)).toBeLessThan(60);
});

test('smaller text after a long reply was told leaves no empty room under it', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG);
    await page.goto(url);
    await send(page);
    await told(page, 'Paragraph 24:');
    await openDoorPage(page, 'This Chat');
    await page.getByRole('radio', { name: 'Small', exact: true }).check({ force: true });
    await closeDoor(page);
    await expect(page.locator('[data-reply]').last().getByText('Paragraph 1:')).toBeInViewport();
    expect(await roomUnder(page)).toBeLessThan(60);
});

test('the keyboard opened while a reply is told does not cover it', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, SHORT);
    await page.goto(url);
    await send(page);
    await expect(page.locator('[data-telling-caret]')).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 540 });
    await told(page, 'She slides');
    await expect(page.getByRole('group', { name: 'Message actions' })).toBeInViewport({ ratio: 0.9 });
    // And closed again.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('group', { name: 'Message actions' })).toBeInViewport({ ratio: 0.9 });
    expect(await roomUnder(page)).toBeLessThan(60);
});

test('Again on a long reply for a short one, and a turn that fails after a long one, leave no empty room', async ({ page, request }) => {
    const { url } = await makeChat(request);
    await script(request, LONG, slowly(NEW, 600), LONG, { error: 'outage', message: 'DeepInfra answered 503.' });
    await page.goto(url);
    await send(page);
    await told(page, 'Paragraph 24:');
    await watchReply(page, 'Fresh wind');
    await page.getByRole('button', { name: 'Again' }).tap();
    await told(page, 'Fresh wind');
    const tops = await topsOf(page);
    for (const top of tops) expect(Math.abs(top - tops[0])).toBeLessThan(1);
    expect(tops[0]).toBeGreaterThanOrEqual(0);
    expect(await roomUnder(page)).toBeLessThan(60);
    await send(page, 'And then?');
    await told(page, 'Paragraph 24:');
    await send(page, 'Hello?');
    const retry = page.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeInViewport({ timeout: 15_000 });
    await expect(said(page).last()).toBeInViewport();
});
