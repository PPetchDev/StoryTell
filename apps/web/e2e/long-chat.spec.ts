import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { closeDoor, doorItem, openDoorPage } from './harness/door';
import { expectWordsInSight, marked } from './harness/words';

// A long Chat (.scratch/speed/issues/05-opening-a-long-chat.md): what is in a Message is on the page only near the
// view, and every way to a Message far from it still ends at that Message.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
// One Chat for all of them, one after another, since it takes a while to play; the one that changes it comes last.
test.describe.configure({ mode: 'default' });

const TURNS = 45;
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}';
const NO_OPS = '{"operations":[]}';
const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
/** Of many heights, so that a guess at one is seldom right. */
const reply = (turn: number) =>
    [`Turn ${turn} begins at the foot of the stair.`, ...Array.from({ length: 2 + (turn % 5) * 2 }, (_, i) => (i % 2 ? `@Mira: Step ${i} of turn ${turn}, and mind the oil.` : `The wind leans on tower wall ${i} of turn ${turn}, and the whole stair answers it with a long, slow groan.`)), `Turn ${turn} ends.`].join('\n\n');

let storyId = 0;
let chatId = 0;
/** In thread order, the Opening first; the reply of turn N is at 2N. */
let ids: number[] = [];

async function script(request: APIRequestContext, turns: string[], memory: string[] = turns.map(() => NO_OPS)): Promise<void> {
    await request.delete('/api/testing/fake-gateway');
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'turn', replies: turns.map((text) => ({ text, model: 'glm-5.3' })) } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'reply_check', replies: turns.map(() => '{"faults":[]}') } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'judge', replies: turns.map(() => NO_CHANGE) } });
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'memory_extraction', replies: memory } });
}

test.beforeAll(async ({ request }) => {
    test.setTimeout(150_000);
    storyId = (await (await request.post('/api/stories', { data: { title: 'The Longest Watch' } })).json()).id;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' } });
    const turns = Array.from({ length: TURNS }, (_, i) => i + 1);
    await script(
        request,
        turns.map(reply),
        turns.map((turn) => (turn === 4 ? JSON.stringify({ operations: [{ op: 'add', text: '{user} found the brass key under the fourth step.', importance: 4, known_by: ['Mira'], about: ['{user}'] }] }) : NO_OPS)),
    );
    chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id;
    for (const turn of turns) {
        const sent = await request.post(`/api/stories/${storyId}/chats/${chatId}/messages`, { data: { text: `I climb step ${turn}.` } });
        expect(sent.ok(), `turn ${turn}: ${sent.status()}`).toBe(true);
        await expect
            .poll(async () => {
                const last = (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).messages.at(-1);
                return [last.judge.status, last.memory.status];
            }, { intervals: [50, 100, 250] })
            .toEqual(['done', 'done']);
    }
    ids = (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).messages.map((message: { id: number }) => message.id);
    expect(ids).toHaveLength(TURNS * 2 + 1);
});

test.afterAll(async ({ request }) => {
    await request.delete('/api/testing/fake-gateway');
    await request.delete(`/api/stories/${storyId}`);
});

const url = () => `/stories/${storyId}/chats/${chatId}`;
const thread = (page: Page) => page.getByRole('region', { name: 'Messages' });
const message = (page: Page, id: number) => page.locator(`#message-${id}`);
const replyOf = (page: Page, turn: number) => message(page, ids[turn * 2]);
/** A Message far from the view is its box alone. */
const isBox = (one: Locator) => one.evaluate((article: HTMLElement) => article.style.height !== '');

async function open(page: Page): Promise<void> {
    await page.goto(url());
    await expect(page.getByText(`Turn ${TURNS} ends.`)).toBeInViewport();
    await expect(page.locator('article[data-message-id]')).toHaveCount(ids.length);
}

/** Boxes with nothing in them that the user can see now. */
const emptyInView = (page: Page) =>
    thread(page).evaluate((section) => {
        const view = section.getBoundingClientRect();
        return [...section.querySelectorAll<HTMLElement>('article[data-message-id]')].filter((one) => one.style.height !== '' && one.getBoundingClientRect().bottom > view.top + 1 && one.getBoundingClientRect().top < view.bottom - 1).length;
    });

/** The view is at that reply, with its words there, and it stays so. */
async function expectAt(page: Page, turn: number): Promise<void> {
    const target = replyOf(page, turn);
    await expect(target).toBeInViewport();
    await expect(target.getByText(`Turn ${turn} begins`)).toBeVisible();
    expect(await emptyInView(page)).toBe(0);
    const at = await target.evaluate((article) => article.getBoundingClientRect().top);
    // The rest is measured meanwhile, and the empty boxes over this one get their true heights.
    await page.waitForTimeout(1_200);
    expect(Math.abs((await target.evaluate((article) => article.getBoundingClientRect().top)) - at)).toBeLessThan(1);
}

async function expectLanded(page: Page, turn: number): Promise<void> {
    await expect(replyOf(page, turn)).toHaveClass(/message-target/);
    await expectAt(page, turn);
}

test('it opens at its end with every Message on the page, and only those near the view built', async ({ page }) => {
    await open(page);
    expect(await isBox(replyOf(page, TURNS))).toBe(false);
    expect(await isBox(message(page, ids[0]))).toBe(true);
    await expect(message(page, ids[0])).toHaveAccessibleName('Opening');
    // Once measured, its words lie in the box for the browser's own search.
    await expect(message(page, ids[0]).locator('[hidden="until-found"]')).toHaveText(/The lamp went out an hour ago\.\s*Mira: Boots off, keeper\./);
    // The search passes over what has no box of its own at all.
    expect(await message(page, ids[0]).locator('[hidden="until-found"]').evaluate((words) => getComputedStyle(words).display)).toBe('block');
    // Found there, the box opens and the view goes to it.
    await message(page, ids[0]).locator('[hidden="until-found"]').evaluate((words) => words.dispatchEvent(new Event('beforematch', { bubbles: true })));
    await expect(message(page, ids[0]).getByText('The lamp went out an hour ago.')).toBeInViewport();
    expect(await emptyInView(page)).toBe(0);
    // Left behind, the end is given back.
    await expect.poll(() => isBox(replyOf(page, TURNS - 6))).toBe(true);
});

test('Find leads to the words themselves in a far Message longer than the view', async ({ page }) => {
    await open(page);
    for (const turn of [4, 39, 19]) {
        await (await doorItem(page, 'Find in this Chat')).tap();
        const sheet = page.getByRole('dialog', { name: 'Find in this Chat' });
        await sheet.getByRole('searchbox', { name: 'Search this Chat' }).fill(`turn ${turn} ENDS`);
        await sheet.getByRole('list', { name: 'Results' }).getByRole('button').first().tap();
        await expect(sheet).toBeHidden();
        const target = replyOf(page, turn);
        await expect(target).toHaveClass(/message-target/);
        await expectWordsInSight(page, ids[turn * 2], `Turn ${turn} ends`);
        expect(await marked(page)).toBe(`Turn ${turn} ends`);
        await expect(target).toBeFocused();
    }
    // For a moment only.
    await expect.poll(() => marked(page), { timeout: 8_000 }).toBe('');
});

test('Find leads to a far Message, before and after its height is known', async ({ page }) => {
    await open(page);
    for (const turn of [3, 38, 21]) {
        await (await doorItem(page, 'Find in this Chat')).tap();
        const sheet = page.getByRole('dialog', { name: 'Find in this Chat' });
        await sheet.getByRole('searchbox', { name: 'Search this Chat' }).fill(`Turn ${turn} begins`);
        await sheet.getByRole('list', { name: 'Results' }).getByRole('button').first().tap();
        await expect(sheet).toBeHidden();
        await expectLanded(page, turn);
        await expect(replyOf(page, turn)).toBeFocused();
    }
});

test('a Bookmark and a Memory lead to a far Message', async ({ page, request }) => {
    expect((await request.put(`/api/stories/${storyId}/chats/${chatId}/messages/${ids[12 * 2]}/bookmark`)).ok()).toBe(true);
    await open(page);
    await (await doorItem(page, 'Find in this Chat')).tap();
    const sheet = page.getByRole('dialog', { name: 'Find in this Chat' });
    await sheet.getByRole('tab', { name: 'Bookmarks (1)' }).tap();
    await sheet.getByRole('list', { name: 'Bookmarks' }).getByRole('button').first().tap();
    await expectLanded(page, 12);

    await (await doorItem(page, 'Memory')).tap();
    const drawer = page.getByRole('dialog', { name: 'Memory' });
    await drawer.getByRole('listitem').filter({ hasText: 'brass key' }).getByRole('link', { name: 'Go to the Message' }).tap();
    await expect(drawer).toHaveCount(0);
    await expectLanded(page, 4);
});

test('a link to a far Message opens the Chat there', async ({ page }) => {
    for (const turn of [2, 30]) {
        await page.goto('/');
        await page.goto(`${url()}#message-${ids[turn * 2]}`);
        await expectLanded(page, turn);
        await page.reload();
        await expectLanded(page, turn);
    }
    // One in the page itself, as in the Snapshot viewer.
    await page.evaluate((id) => (window.location.hash = `#message-${id}`), ids[7 * 2]);
    await expectAt(page, 7);
});

test('it opens at the first reply that came while the user was away, however far up', async ({ page }) => {
    await page.addInitScript(([id, read]) => localStorage.setItem(`storytell:reading:${id}`, String(read)), [chatId, ids[9 * 2]]);
    await page.goto(url());
    await expect(page.getByRole('separator', { name: `${TURNS - 9} new replies` })).toBeInViewport();
    await expectAt(page, 10);
});

test('the keys go from Message to Message and to both ends', async ({ page }) => {
    await open(page);
    await replyOf(page, TURNS).focus();
    await page.keyboard.press('Home');
    await expect(message(page, ids[0])).toBeFocused();
    await expect(message(page, ids[0]).getByText('The lamp went out an hour ago.')).toBeInViewport();
    for (let at = 1; at <= 20; at++) {
        await page.keyboard.press('ArrowDown');
        await expect(message(page, ids[at])).toBeFocused();
        expect(await isBox(message(page, ids[at]))).toBe(false);
    }
    await expect(message(page, ids[20])).toBeInViewport();
    await page.keyboard.press('End');
    await expect(replyOf(page, TURNS)).toBeFocused();
    await expect(page.getByText(`Turn ${TURNS} ends.`)).toBeInViewport();
});

test('read back to the start, every line comes, in order, nothing jumps and nothing in view is empty', async ({ page }) => {
    await open(page);
    const read = await thread(page).evaluate(async (section) => {
        const seen: string[] = [];
        const view = section.getBoundingClientRect();
        const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
        let empty = 0;
        let worst = 0;
        const inView = () => [...section.querySelectorAll<HTMLElement>('article[data-message-id]')].filter((one) => one.getBoundingClientRect().bottom > view.top && one.getBoundingClientRect().top < view.bottom);
        while (section.scrollTop > 0) {
            const before = new Map(inView().flatMap((one) => [...one.querySelectorAll('p')].map((line) => [line, line.getBoundingClientRect().top] as const)));
            const from = section.scrollTop;
            section.scrollBy(0, -260);
            const by = from - section.scrollTop;
            await frame();
            for (const one of inView().reverse()) {
                if (one.style.height !== '') empty += 1;
                const begins = /Turn \d+ begins|The lamp went out/.exec(one.textContent!)?.[0];
                if (begins && !seen.includes(begins)) seen.push(begins);
                for (const line of one.querySelectorAll('p')) if (before.has(line)) worst = Math.max(worst, Math.abs(line.getBoundingClientRect().top - before.get(line)! - by));
            }
        }
        return { seen, empty, worst };
    });
    expect(read.seen).toEqual([...Array.from({ length: TURNS }, (_, i) => `Turn ${TURNS - i} begins`), 'The lamp went out']);
    expect(read.empty).toBe(0);
    expect(read.worst).toBeLessThan(1);
});

test('the scroll bar pulled anywhere shows what is there', async ({ page }) => {
    await open(page);
    for (const part of [0.5, 0.1, 0.8, 0, 0.35, 1]) {
        await thread(page).evaluate((section, at) => section.scrollTo(0, at * (section.scrollHeight - section.clientHeight)), part);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        expect(await emptyInView(page), `at ${part}`).toBe(0);
    }
});

test('the phone turned, and other text sizes: the line that is read stays in view', async ({ page }) => {
    await page.goto(`${url()}#message-${ids[20 * 2]}`);
    await expectLanded(page, 20);
    const line = page.getByText('Turn 20 begins');
    await line.evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(400);
    for (const [width, height] of [[844, 390], [390, 844]]) {
        await page.setViewportSize({ width, height });
        await expect(line).toBeInViewport();
        await page.waitForTimeout(1_200);
        await expect(line).toBeInViewport();
        expect(await emptyInView(page)).toBe(0);
    }
    for (const size of ['Large', 'Small', 'Medium']) {
        await openDoorPage(page, 'This Chat');
        await page.getByRole('radio', { name: size, exact: true }).check({ force: true });
        await closeDoor(page);
        await expect(line).toBeInViewport();
        await page.waitForTimeout(600);
        await expect(line).toBeInViewport();
        expect(await emptyInView(page)).toBe(0);
    }
});

test('back from another page, a far place is where it was left and stays there', async ({ page, request }) => {
    // Its mark takes a line of its own over that place.
    expect((await request.put(`/api/stories/${storyId}/chats/${chatId}/messages/${ids[12 * 2]}/bookmark`)).ok()).toBe(true);
    await open(page);
    const line = page.getByText('Turn 15 begins');
    await thread(page).evaluate((section, id) => section.querySelector(`#message-${id}`)!.scrollIntoView({ block: 'start' }), ids[15 * 2]);
    await expect(line).toBeInViewport();
    await page.waitForTimeout(1_500);
    const at = (await line.boundingBox())!.y;
    await (await doorItem(page, 'Pictures')).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${storyId}/gallery\\?chat=${chatId}$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goBack();
    await expect(line).toBeInViewport();
    // What comes late has come.
    await page.waitForTimeout(1_500);
    await expect(message(page, ids[12 * 2]).locator('[data-bookmarked]')).toHaveCount(1);
    expect(Math.abs((await line.boundingBox())!.y - at)).toBeLessThanOrEqual(1);
});

test('text selected over several Messages stays selected while the view goes on', async ({ page }) => {
    await open(page);
    await thread(page).evaluate((section) => {
        const [first, , third] = [...section.querySelectorAll('article[data-reply]')].slice(-3);
        window.getSelection()!.setBaseAndExtent(first.querySelector('p')!, 0, third.querySelector('p')!, 1);
    });
    const words = await page.evaluate(() => window.getSelection()!.toString());
    expect(words).toContain(`Turn ${TURNS - 2} begins`);
    await thread(page).evaluate((section) => section.scrollTo(0, 0));
    await page.waitForTimeout(1_500);
    expect(await page.evaluate(() => window.getSelection()!.toString())).toBe(words);
});

test('a Branch from a far Message, and an edit of one saved with a rewind, whose reply is told in view', async ({ page, request }) => {
    await page.goto(`${url()}#message-${ids[10 * 2]}`);
    await expectLanded(page, 10);
    await replyOf(page, 10).getByText('Turn 10 begins').tap();
    await replyOf(page, 10).getByRole('button', { name: 'More actions' }).tap();
    await replyOf(page, 10).getByRole('button', { name: 'Branch' }).tap();
    await expect(page).not.toHaveURL(new RegExp(`/chats/${chatId}(#|$)`));
    await expect(page.locator('article[data-message-id]')).toHaveCount(21);
    await expect(page.getByText('Turn 10 ends.')).toBeInViewport();

    await script(request, [reply(99)]);
    const line = message(page, ids[6 * 2 - 1]);
    await page.goto(`${url()}#message-${ids[6 * 2 - 1]}`);
    await expect(line).toBeInViewport();
    await line.getByText('I climb step 6.').tap();
    await line.getByRole('button', { name: 'Edit' }).tap();
    // The box that is written in stays, wherever the view goes.
    await line.getByRole('textbox', { name: 'Message text' }).fill('I go down again.');
    await thread(page).evaluate((section) => section.scrollTo(0, section.scrollHeight));
    await page.waitForTimeout(1_200);
    await expect(line.getByRole('textbox', { name: 'Message text' })).toHaveValue('I go down again.');
    await line.getByRole('button', { name: 'Save', exact: true }).tap();
    await line.getByRole('button', { name: 'Save and rewind' }).tap();
    await expect(page.getByText('Turn 99 begins')).toBeInViewport();
    await expect(page.locator('article[data-message-id]')).toHaveCount(13);
    await expect(page.getByText('Turn 99 ends.')).toBeVisible();
    expect(await emptyInView(page)).toBe(0);
});
