import { APIRequestContext, expect, Page, test } from '@playwright/test';

import type { ChatStage } from '../lib/chat';

// .scratch/living-stage/issues/08-light-watching.md: while only the dressed stage draws, the page
// reads the small /stage every 5 seconds, never the whole Chat; not in a hidden tab; and an answer
// that comes after the Chat changed puts no old stage back. The first test runs on the real API;
// the others script what it answers, so each answer comes at a known moment.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const NO_OPS = '{"operations":[]}';
const madeStories: number[] = [];

test.afterEach(async ({ page, request }) => {
    // A held answer still on its way is no failure of the test.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
});

async function png(page: Page, colour: string): Promise<string> {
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

/** A new Chat of a Story whose Backdrop is "Place": the stage's place picture shows behind the thread. */
async function newChat(page: Page, request: APIRequestContext) {
    await page.goto('/settings');
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Steppe' } })).json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A camp on the steppe.', opening: 'The fire is low.\n\n@Nara: Stay a while.', backdrop: 'place' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    const made = await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Nara', appearance: 'Tall, dark hair.', personality: 'Warm.', voice: 'Low.' } });
    const naraId = ((await made.json()).characters as { id: number }[])[0].id;
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    return { storyId, chatId, naraId };
}

/** The page's own reads of the Chat, in order. */
function readsOf(page: Page, storyId: number, chatId: number): ('chat' | 'stage')[] {
    const reads: ('chat' | 'stage')[] = [];
    page.on('request', (sent) => {
        if (sent.method() !== 'GET') return;
        const { pathname } = new URL(sent.url());
        if (pathname === `/api/stories/${storyId}/chats/${chatId}`) reads.push('chat');
        if (pathname === `/api/stories/${storyId}/chats/${chatId}/stage`) reads.push('stage');
    });
    return reads;
}

const stageWith = (placePicturePath: string | null, drawing: number): ChatStage => ({ placePicturePath, outfits: [], places: [], outfitChanges: [], drawing });

type StageAnswer = ChatStage | null | 'error' | 'lost' | Promise<ChatStage>;

/** The Chat opens with `opened` on its stage; each read of /stage takes the next of `answers`, the last one again and again. */
async function scriptStage(page: Page, storyId: number, chatId: number, opened: ChatStage, answers: StageAnswer[]) {
    const chatPath = `/api/stories/${storyId}/chats/${chatId}`;
    const image = Buffer.from(await png(page, '#203050'), 'base64');
    let first = true;
    await page.route(
        (url) => url.pathname === chatPath,
        async (route) => {
            if (route.request().method() !== 'GET' || !first) return route.fallback();
            const response = await route.fetch();
            await route.fulfill({ response, json: { ...(await response.json()), dressStage: true, stage: opened } });
        },
    );
    await page.route(
        (url) => url.pathname === `${chatPath}/stage`,
        async (route) => {
            const next = await (answers.length > 1 ? answers.shift()! : answers[0]);
            if (next === 'error') return route.fulfill({ status: 500, json: { error: { code: '500.000.000', message: 'Something went wrong.' } } });
            // No network for a moment.
            if (next === 'lost') return route.abort('internetdisconnected');
            await route.fulfill({ json: { stage: next } });
        },
    );
    await page.route((url) => url.pathname.startsWith('/api/images/stage/'), (route) => route.fulfill({ body: image, contentType: 'image/png' }));
    return {
        /** From here on the whole Chat answers as the API has it: with no stage. */
        chatChanged: () => {
            first = false;
        },
    };
}

/** Opens the Chat with the page's clock standing still, so only `runFor` moves the watch. */
async function openStill(page: Page, storyId: number, chatId: number) {
    await page.clock.install({ time: new Date('2026-12-24T12:00:00Z') });
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
    await page.clock.pauseAt(new Date('2026-12-24T12:01:00Z'));
}

async function setHidden(page: Page, hidden: boolean): Promise<void> {
    await page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
}

const backdrop = (page: Page) => page.locator('[data-backdrop] img');

test('on the real API: the place and the outfit come in without a reload and without the whole Chat, through every drawing', async ({ page, request }) => {
    const { storyId, chatId, naraId } = await newChat(page, request);
    await request.post(`${FAKE}/image`, { data: { kind: 'reference_image', replies: [{}, {}, {}] } });
    const round = await (await request.post(`/api/stories/${storyId}/characters/${naraId}/reference-image/candidates`)).json();
    expect((await request.put(`/api/stories/${storyId}/characters/${naraId}/reference-image`, { data: { candidateId: round.candidates[0].id } })).ok()).toBe(true);
    await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { dressStage: true } });

    // Two drawings one after the other, each longer than the page's wait between two reads.
    await request.post(`${FAKE}/image`, { data: { kind: 'place_picture', replies: [{ imageBase64: await png(page, '#203050'), mimeType: 'image/png', delayMs: 7_000 }] } });
    await request.post(`${FAKE}/image`, { data: { kind: 'outfit_sprite', replies: [{ imageBase64: await png(page, '#e0d0b0'), mimeType: 'image/png', delayMs: 7_000 }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: 'The lamp gutters.\n\n@Nara: You came back.', model: 'glm-5.3' }] } });
    const judge = {
        bond_changes: [],
        arc_steps: [],
        scene: { move_on: false, reason: 'not yet' },
        details: { place: 'Nara’s tent', outfits: [{ character: 'Nara', outfit: 'a silk robe' }] },
        time_of_day: 'night',
    };
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: [JSON.stringify(judge)] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: [NO_OPS] } });

    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const reads = readsOf(page, storyId, chatId);
    /** What the page was last told of the stage. */
    let told: ChatStage | null = null;
    page.on('response', async (response) => {
        if (new URL(response.url()).pathname.endsWith(`/chats/${chatId}/stage`)) told = ((await response.json()) as { stage: ChatStage | null }).stage;
    });
    const composer = page.getByRole('form', { name: 'Composer' });
    await composer.getByRole('textbox').fill('I missed you.');
    await composer.getByRole('button', { name: 'Send' }).click();

    await expect(backdrop(page)).toHaveAttribute('src', /\/api\/images\/stage\//, { timeout: 25_000 });
    await expect.poll(() => (told ? `${told.outfits[0]?.sprites.length ?? 0}/${told.drawing}` : 'none'), { timeout: 25_000 }).toBe('1/0');
    // From the first read of the stage on, never the whole Chat; and once all is drawn, nothing.
    const watched = reads.slice(reads.indexOf('stage'));
    expect(watched.length).toBeGreaterThanOrEqual(3);
    expect(watched).not.toContain('chat');
    await page.waitForTimeout(6_000);
    expect(reads.slice(reads.indexOf('stage'))).toEqual(watched);
});

test('reads /stage every 5 seconds, over a gap between two pictures and an error, until nothing draws', async ({ page, request }) => {
    const { storyId, chatId } = await newChat(page, request);
    await scriptStage(page, storyId, chatId, stageWith(null, 1), [
        stageWith(null, 1),
        stageWith('stage/tent.png', 1),
        // The first picture is in and the next not begun: the API still answers 1.
        stageWith('stage/tent.png', 1),
        'error',
        stageWith('stage/tent-rain.png', 0),
    ]);
    const reads = readsOf(page, storyId, chatId);
    await openStill(page, storyId, chatId);
    await expect(backdrop(page)).toHaveCount(0);
    const before = reads.filter((read) => read === 'stage').length;
    expect(before).toBeLessThanOrEqual(1);
    const whole = reads.filter((read) => read === 'chat').length;
    const step = async (count: number) => {
        const answered = page.waitForResponse((response) => response.url().endsWith('/stage'));
        await page.clock.runFor(5_000);
        await (await answered).finished();
        // The answer is in the page before the clock moves again.
        await page.evaluate(() => new Promise<void>((done) => { const channel = new MessageChannel(); channel.port1.onmessage = () => done(); channel.port2.postMessage(null); }));
        expect(reads.filter((read) => read === 'stage')).toHaveLength(count);
    };
    for (let count = before + 1; count <= 5; count += 1) {
        await step(count);
        if (count === 2) await expect(backdrop(page)).toHaveAttribute('src', /tent\.png/);
    }
    await expect(backdrop(page)).toHaveAttribute('src', /tent-rain\.png/);
    await page.clock.runFor(20_000);
    expect(reads.filter((read) => read === 'stage')).toHaveLength(5);
    expect(reads.filter((read) => read === 'chat')).toHaveLength(whole);
});

test('no network for a moment leaves the Chat on screen, and the next read goes on', async ({ page, request }) => {
    const { storyId, chatId } = await newChat(page, request);
    await scriptStage(page, storyId, chatId, stageWith(null, 1), ['lost', stageWith('stage/tent.png', 0)]);
    await openStill(page, storyId, chatId);
    const lost = page.waitForEvent('requestfailed', (failed) => failed.url().endsWith('/stage'));
    await page.clock.runFor(5_000);
    await lost;
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
    await expect(page.getByText("Storytell can't be reached right now.")).toHaveCount(0);
    await expect
        .poll(async () => {
            await page.clock.runFor(5_000);
            return backdrop(page).count();
        })
        .toBe(1);
    await expect(backdrop(page)).toHaveAttribute('src', /tent\.png/);
});

test('a hidden tab reads nothing, and reads at once when it is seen again', async ({ page, request }) => {
    const { storyId, chatId } = await newChat(page, request);
    await scriptStage(page, storyId, chatId, stageWith(null, 1), [stageWith(null, 1)]);
    const reads = readsOf(page, storyId, chatId);
    await openStill(page, storyId, chatId);
    await setHidden(page, true);
    const before = reads.length;
    await page.clock.runFor(60_000);
    expect(reads).toHaveLength(before);

    // Seen again: one read with the clock standing still, then every 5 seconds as before.
    await setHidden(page, false);
    await expect.poll(() => reads.length).toBe(before + 1);
    await page.clock.runFor(4_000);
    expect(reads).toHaveLength(before + 1);
    await page.clock.runFor(1_000);
    await expect.poll(() => reads.length).toBe(before + 2);
    expect(reads.slice(before)).toEqual(['stage', 'stage']);
});

for (const change of ['a new reply', 'a Reset'] as const) {
    test(`an answer that comes after ${change} puts no old stage back`, async ({ page, request }) => {
        const { storyId, chatId } = await newChat(page, request);
        let release!: (stage: ChatStage) => void;
        const held = new Promise<ChatStage>((resolve) => {
            release = resolve;
        });
        const script = await scriptStage(page, storyId, chatId, stageWith('stage/tent.png', 1), [held]);
        const reads = readsOf(page, storyId, chatId);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await expect(backdrop(page)).toHaveAttribute('src', /tent\.png/);
        await expect.poll(() => reads.includes('stage')).toBe(true);

        // While the read is on its way the Chat changes, to one with no stage.
        script.chatChanged();
        if (change === 'a new reply') {
            await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: '@Nara: You came back.', model: 'glm-5.3' }] } });
            await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: ['{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}'] } });
            await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
            const composer = page.getByRole('form', { name: 'Composer' });
            await composer.getByRole('textbox').fill('I missed you.');
            await composer.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByRole('article', { name: 'AI reply' }).filter({ hasText: 'You came back.' })).toBeVisible();
        } else {
            await page.getByRole('button', { name: 'Chat menu' }).click();
            await page.getByRole('dialog', { name: 'Chat menu' }).getByRole('button', { name: /^Reset/ }).click();
            await page.getByRole('alertdialog', { name: /start this Chat over/ }).getByRole('button', { name: 'Reset' }).click();
        }
        await expect(backdrop(page)).toHaveCount(0);

        release(stageWith('stage/old.png', 1));
        await page.waitForTimeout(1_000);
        await expect(backdrop(page)).toHaveCount(0);
        // Nothing draws in the Chat as it is now, so the watch has ended too.
        await page.waitForTimeout(5_500);
        expect(reads.filter((read) => read === 'stage')).toHaveLength(1);
    });
}
