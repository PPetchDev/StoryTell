import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

// .scratch/living-stage/spec.md, "Frames" and "On the web": in the Visual novel view a
// Character's cut-out blinks and moves its other mouth while its line appears or Read aloud
// plays it. The API's frames are mocked here, as ticket 05 asks; real patch files are outside
// the repo and are checked separately for screenshots.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const NO_OPS = '{"operations":[]}';
const BOX = { x: 0.4, y: 0.1, w: 0.2, h: 0.13 };
const LONG_LINE = '@Mira: Come up, then, and mind the third step.';
const madeStories: number[] = [];

test.afterEach(async ({ page, request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
    await page.evaluate(() => localStorage.removeItem('storytell.chatView')).catch(() => {});
});

/** A small PNG made by the browser: solid, or a see-through picture with a coloured block. */
async function png(page: Page, kind: 'solid' | 'cutout' | 'eyes' | 'mouth', width = 200, height = 300): Promise<Buffer> {
    const base64 = await page.evaluate(
        ({ kind, width, height }) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext('2d')!;
            if (kind === 'solid') {
                context.fillStyle = '#6b5b95';
                context.fillRect(0, 0, width, height);
            } else if (kind === 'cutout') {
                context.fillStyle = '#6b5b95';
                context.fillRect(width * 0.25, 0, width * 0.5, height);
            } else {
                context.fillStyle = kind === 'eyes' ? '#00aaff' : '#ff3355';
                context.fillRect(width * 0.25, height * 0.25, width * 0.5, height * 0.5);
            }
            return canvas.toDataURL('image/png').split(',')[1];
        },
        { kind, width, height },
    );
    return Buffer.from(base64, 'base64');
}

interface StoryOptions {
    reply?: string;
    speechSeconds?: number;
}

/** A Story with Mira, a cut-out Joy Expression, and one stored reply whose speech line is Joy. */
async function storyWithFramedReply(page: Page, request: APIRequestContext, options: StoryOptions = {}) {
    await page.goto('/settings');
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, {
        data: { setting: 'A lighthouse on a storm-cut island.', opening: 'The lamp went out an hour ago.\n\n@Mira: Wait there.' },
    });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    const made = await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    const miraId = ((await made.json()).characters as { id: number }[])[0].id;

    const uploaded = await request.put(`/api/stories/${storyId}/characters/${miraId}/expressions/joy`, {
        multipart: { image: { name: 'joy.png', mimeType: 'image/png', buffer: await png(page, 'solid') } },
    });
    expect(uploaded.ok()).toBe(true);
    const cutout = await png(page, 'cutout');
    await request.post(`${FAKE}/image`, {
        data: { kind: 'image_cutout', replies: [{ imageBase64: cutout.toString('base64'), mimeType: 'image/png' }] },
    });
    const cut = await request.post(`/api/stories/${storyId}/characters/${miraId}/expressions/joy/cutout`);
    expect(cut.ok()).toBe(true);

    const reply = options.reply ?? LONG_LINE;
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: reply, model: 'glm-5.3' }] } });
    await request.post(`${FAKE}/text`, {
        data: {
            kind: 'judge',
            replies: [
                JSON.stringify({
                    bond_changes: [],
                    arc_steps: [],
                    scene: { move_on: false, reason: 'not yet' },
                    expressions: [{ line: 1, emotion: 'joy' }],
                }),
            ],
        },
    });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: [NO_OPS] } });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    const sent = await request.post(`/api/stories/${storyId}/chats/${chatId}/messages`, { data: { text: 'Where is the lamp room?' } });
    expect(sent.ok()).toBe(true);
    await expect
        .poll(async () => {
            const chat = await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json();
            return chat.messages.at(-1).judge?.status;
        })
        .toBe('done');

    if (options.speechSeconds !== undefined) {
        const frame = Buffer.alloc(104);
        frame.set([0xff, 0xfb, 0x10, 0xc0]);
        const audio = Buffer.concat(Array.from({ length: Math.ceil(options.speechSeconds / 0.026) }, () => frame)).toString('base64');
        const scripted = await request.post(`${FAKE}/speech`, { data: { kind: 'read_aloud', replies: [{ audioBase64: audio }] } });
        expect(scripted.ok()).toBe(true);
    }
    return { storyId, chatId };
}

/** Adds `frames` to Mira's Joy Expression in the browser's Story answer, and serves the patch files. */
async function mockFrames(
    page: Page,
    storyId: number,
    frames: { eyesPath: string | null; mouthPath: string | null; box: typeof BOX } | null,
    images: Record<string, Buffer> = {},
) {
    await page.route(
        (url) => url.pathname === `/api/stories/${storyId}`,
        async (route) => {
            if (route.request().method() !== 'GET') return route.continue();
            const response = await route.fetch();
            const body = await response.json();
            for (const character of body.characters ?? []) {
                for (const expression of character.expressions ?? []) {
                    if (expression.emotion === 'joy') expression.frames = frames;
                }
            }
            await route.fulfill({ response, json: body });
        },
    );
    if (Object.keys(images).length > 0) {
        await page.route(
            (url) => url.pathname.startsWith('/api/images/frames/'),
            async (route) => {
                const path = new URL(route.request().url()).pathname;
                const image = images[path];
                if (!image) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
                await route.fulfill({ status: 200, contentType: 'image/png', body: image });
            },
        );
    }
}

async function openNovel(page: Page, storyId: number, chatId: number) {
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await page.getByRole('button', { name: 'Visual novel view' }).click();
    const root = page.getByRole('region', { name: 'Visual novel view' });
    await expect(root.getByRole('region', { name: 'Shown line' })).toBeVisible();
    return root;
}

/** The patch's rendered box as fractions of the cut-out picture's rendered box. */
async function patchFractions(figure: Locator, kind: 'eyes' | 'mouth') {
    return figure.evaluate((image, patchKind) => {
        const wrapper = image.closest('.stage-figure')!;
        const patch = wrapper.querySelector(`[data-stage-patch="${patchKind}"]`) as HTMLElement;
        const picture = image.getBoundingClientRect();
        const box = patch.getBoundingClientRect();
        return {
            x: (box.left - picture.left) / picture.width,
            y: (box.top - picture.top) / picture.height,
            w: box.width / picture.width,
            h: box.height / picture.height,
        };
    }, kind);
}

test('with frames: the patches sit on the cut-out at 390 and 1280, blink for 130 ms and move the mouth while the line appears', async ({
    page,
    request,
}) => {
    const { storyId, chatId } = await storyWithFramedReply(page, request);
    await mockFrames(
        page,
        storyId,
        { eyesPath: 'frames/joy-eyes.png', mouthPath: 'frames/joy-mouth.png', box: BOX },
        {
            '/api/images/frames/joy-eyes.png': await png(page, 'eyes', 512, 512),
            '/api/images/frames/joy-mouth.png': await png(page, 'mouth', 512, 512),
        },
    );
    await page.clock.install({ time: new Date('2026-12-23T12:00:00Z') });
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await page.clock.pauseAt(new Date('2026-12-23T12:00:10Z'));
    await page.getByRole('button', { name: 'Visual novel view' }).click();

    const root = page.getByRole('region', { name: 'Visual novel view' });
    const figure = root.locator('[data-stage-cutout]');
    const eyes = root.locator('[data-stage-patch="eyes"]');
    const mouth = root.locator('[data-stage-patch="mouth"]');
    await expect(figure).toBeVisible();
    await expect(eyes).toHaveAttribute('data-loaded', 'true');
    await expect(mouth).toHaveAttribute('data-loaded', 'true');
    await expect(eyes).toHaveAttribute('data-shown', 'false');
    await expect(mouth).toHaveAttribute('data-shown', 'false');

    // Patches sit by box fractions of the rendered cut-out at phone and desktop sizes.
    for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
        for (const kind of ['eyes', 'mouth'] as const) {
            const place = await patchFractions(figure, kind);
            expect(place.x).toBeCloseTo(BOX.x, 2);
            expect(place.y).toBeCloseTo(BOX.y, 2);
            expect(place.w).toBeCloseTo(BOX.w, 2);
            expect(place.h).toBeCloseTo(BOX.h, 2);
        }
    }
    await page.setViewportSize({ width: 390, height: 844 });

    // While the line appears the other mouth alternates every 120 ms, in visits of 60 ms a letter.
    await page.clock.runFor(120);
    await expect(mouth).toHaveAttribute('data-shown', 'true');
    await page.clock.runFor(120);
    await expect(mouth).toHaveAttribute('data-shown', 'false');
    await page.clock.runFor(120);
    await expect(mouth).toHaveAttribute('data-shown', 'true');
    // The line is 39 characters: 2340 ms of lips, then rest.
    await page.clock.runFor(2200);
    await expect(mouth).toHaveAttribute('data-shown', 'false');

    // A blink comes 3 to 6 seconds after the figure mounts, at an uneven time, and lasts 130 ms.
    let blinked = false;
    for (let at = 0; at < 4000; at += 50) {
        await page.clock.runFor(50);
        if ((await eyes.getAttribute('data-shown')) === 'true') {
            blinked = true;
            break;
        }
    }
    expect(blinked).toBe(true);
    await page.clock.runFor(30);
    await expect(eyes).toHaveAttribute('data-shown', 'true');
    await page.clock.runFor(120);
    await expect(eyes).toHaveAttribute('data-shown', 'false');

    // In a hidden tab everything rests, and stays at rest while time passes.
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(eyes).toHaveAttribute('data-shown', 'false');
    await expect(mouth).toHaveAttribute('data-shown', 'false');
    for (let elapsed = 0; elapsed < 4000; elapsed += 100) {
        await page.clock.runFor(100);
        await expect(eyes).toHaveAttribute('data-shown', 'false');
        await expect(mouth).toHaveAttribute('data-shown', 'false');
    }
});

test('a mouth-only Expression (Joy with closed eyes) has no eyes patch, and its lips still move', async ({ page, request }) => {
    const { storyId, chatId } = await storyWithFramedReply(page, request);
    await mockFrames(
        page,
        storyId,
        { eyesPath: null, mouthPath: 'frames/joy-mouth.png', box: BOX },
        { '/api/images/frames/joy-mouth.png': await png(page, 'mouth', 512, 512) },
    );
    await page.clock.install({ time: new Date('2026-12-23T12:00:00Z') });
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await page.clock.pauseAt(new Date('2026-12-23T12:00:10Z'));
    await page.getByRole('button', { name: 'Visual novel view' }).click();
    const root = page.getByRole('region', { name: 'Visual novel view' });
    const mouth = root.locator('[data-stage-patch="mouth"]');
    await expect(root.locator('[data-stage-patch="eyes"]')).toHaveCount(0);
    await expect(mouth).toHaveAttribute('data-loaded', 'true');
    await page.clock.runFor(120);
    await expect(mouth).toHaveAttribute('data-shown', 'true');
    await page.clock.runFor(120);
    await expect(mouth).toHaveAttribute('data-shown', 'false');
});

test('without frames the stage has no patches and stays as it was', async ({ page, request }) => {
    const { storyId, chatId } = await storyWithFramedReply(page, request);
    const root = await openNovel(page, storyId, chatId);
    const figure = root.locator('[data-stage-cutout]');
    await expect(figure).toBeVisible();
    await expect(figure).toHaveAttribute('src', /\/api\/images\/expressions\/story-\d+\/character-\d+-joy-.*cutout.*\?w=1280$/);
    await expect(root.locator('[data-stage-patch]')).toHaveCount(0);
    await expect(root.getByRole('region', { name: 'Shown line' }).locator('[data-line]')).toHaveText('Come up, then, and mind the third step.');
});

test('with reduced motion the figure and both patches stay at rest', async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { storyId, chatId } = await storyWithFramedReply(page, request);
    await mockFrames(
        page,
        storyId,
        { eyesPath: 'frames/joy-eyes.png', mouthPath: 'frames/joy-mouth.png', box: BOX },
        {
            '/api/images/frames/joy-eyes.png': await png(page, 'eyes', 512, 512),
            '/api/images/frames/joy-mouth.png': await png(page, 'mouth', 512, 512),
        },
    );
    await page.clock.install({ time: new Date('2026-12-23T12:00:00Z') });
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await page.clock.pauseAt(new Date('2026-12-23T12:00:10Z'));
    await page.getByRole('button', { name: 'Visual novel view' }).click();
    const root = page.getByRole('region', { name: 'Visual novel view' });
    const figure = root.locator('[data-stage-cutout]');
    const eyes = root.locator('[data-stage-patch="eyes"]');
    const mouth = root.locator('[data-stage-patch="mouth"]');
    await expect(eyes).toHaveAttribute('data-loaded', 'true');
    await expect(mouth).toHaveAttribute('data-loaded', 'true');
    expect(await figure.evaluate((element) => getComputedStyle(element.closest('.stage-figure')!).animationName)).toBe('none');
    for (let elapsed = 0; elapsed < 7000; elapsed += 100) {
        await page.clock.runFor(100);
        await expect(eyes).toHaveAttribute('data-shown', 'false');
        await expect(mouth).toHaveAttribute('data-shown', 'false');
        expect(await eyes.evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
        expect(await mouth.evaluate((element) => getComputedStyle(element).visibility)).toBe('hidden');
    }
});

test('Read aloud moves the lips while it plays and stills them at once on Pause and Stop, even inside the line talking time', async ({
    page,
    request,
}) => {
    const reply = '@Mira: Come up, then, and mind the third step, and do not wake the keeper on the stair.';
    const { storyId, chatId } = await storyWithFramedReply(page, request, { reply, speechSeconds: 15 });
    await mockFrames(
        page,
        storyId,
        { eyesPath: null, mouthPath: 'frames/joy-mouth.png', box: BOX },
        { '/api/images/frames/joy-mouth.png': await png(page, 'mouth', 512, 512) },
    );
    const root = await openNovel(page, storyId, chatId);
    const mouth = root.locator('[data-stage-patch="mouth"]');
    await expect(mouth).toHaveAttribute('data-loaded', 'true');

    /** How many times the mouth patch shows or hides over `ms`. */
    const togglesOver = (ms: number) =>
        mouth.evaluate(
            (element, duration) =>
                new Promise<number>((resolve) => {
                    let last = element.getAttribute('data-shown');
                    let count = 0;
                    const observer = new MutationObserver(() => {
                        const now = element.getAttribute('data-shown');
                        if (now !== last) {
                            last = now;
                            count += 1;
                        }
                    });
                    observer.observe(element, { attributes: true, attributeFilter: ['data-shown'] });
                    setTimeout(() => {
                        observer.disconnect();
                        resolve(count);
                    }, duration);
                }),
            ms,
        );

    // The line is still talking on its own: lips already alternate as it appears.
    await expect.poll(() => togglesOver(240)).toBeGreaterThanOrEqual(2);

    await root.getByRole('button', { name: 'Read aloud' }).click();
    const controls = root.getByRole('group', { name: 'Reading aloud' });
    await expect(controls.getByRole('button', { name: 'Pause' })).toBeEnabled();
    await expect.poll(() => togglesOver(300)).toBeGreaterThanOrEqual(2);

    // Pause comes well before the line's own 4 s of talking is over; the lips stop at once.
    await controls.getByRole('button', { name: 'Pause' }).click();
    await expect(controls.getByRole('button', { name: 'Resume' })).toBeVisible();
    await expect(mouth).toHaveAttribute('data-shown', 'false');
    expect(await togglesOver(350)).toBe(0);

    await controls.getByRole('button', { name: 'Resume' }).click();
    await expect(controls.getByRole('button', { name: 'Pause' })).toBeEnabled();
    await expect.poll(() => togglesOver(400)).toBeGreaterThanOrEqual(2);

    // Stop also comes inside the line's talking time: once Read aloud has touched the line, it rests.
    await controls.getByRole('button', { name: 'Stop' }).click();
    await expect(controls).toHaveCount(0);
    await expect(mouth).toHaveAttribute('data-shown', 'false');
    expect(await togglesOver(450)).toBe(0);
});
