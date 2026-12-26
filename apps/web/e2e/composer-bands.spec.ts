import { expect, Locator, Page, test } from '@playwright/test';

import { askNext, chip, openMoreWays, plus, useWay } from './harness/composer';

// The composer is used on a phone (spec: "Phone width"): 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const SUGGESTED = JSON.stringify({
    suggestions: [
        { kind: 'action', text: 'You pull your boots off and set them by the stove.' },
        { kind: 'speech', text: '"The ferry was late. So was the storm."' },
        { kind: 'move', text: 'You take the logbook from her and read the last entry aloud.' },
    ],
});

async function box(locator: Locator) {
    const found = await locator.boundingBox();
    expect(found).not.toBeNull();
    return found!;
}

/** Nothing on the page is wider than the window. */
async function expectNoSidewaysScroll(page: Page): Promise<void> {
    const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
}

test('the composer is one row: +, the box with ⚡ inside it, Continue; the panel stands above it', async ({ page, request }) => {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, {
        data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING },
    });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    await request.delete('/api/testing/fake-gateway');
    await request.post('/api/testing/fake-gateway/text', { data: { kind: 'suggested_replies', replies: [SUGGESTED] } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    const chatId = (await chat.json()).id as number;
    // Not every Character is in the Opening: show the whole cast (.scratch/hide-characters-not-met/spec.md).
    await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { hideUnmet: false } });

    try {
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        const composer = page.getByRole('form', { name: 'Composer' });
        const text = composer.getByRole('textbox', { name: 'Write as Ash' });
        const suggest = composer.getByRole('button', { name: 'Suggest replies' });
        const send = composer.getByRole('button', { name: 'Continue' });

        // One row (brief 2026-12-24-app-rework-step-1, section 1): every target on it is 44px at least, and nothing else stands in the composer.
        await expect(composer.getByRole('button')).toHaveCount(3);
        await expect(send).toHaveText('Continue');
        await expect(send).toHaveAttribute('title', 'Let the story go on. Uses a little text credit.');
        const [more, boxRow, bolt, sendBox] = [await box(plus(page)), await box(text), await box(suggest), await box(send)];
        for (const part of [more, boxRow, bolt, sendBox]) {
            expect(part.height).toBeGreaterThanOrEqual(44);
            // In the middle of the box, a pixel or two for the key's lower edge aside.
            expect(Math.abs(part.y + part.height / 2 - (boxRow.y + boxRow.height / 2))).toBeLessThanOrEqual(3);
        }
        expect(more.x + more.width).toBeLessThanOrEqual(boxRow.x);
        expect(boxRow.x + boxRow.width - (bolt.x + bolt.width)).toBe(3);
        expect(boxRow.x + boxRow.width).toBeLessThanOrEqual(sendBox.x);

        // Something written: ⚡ goes and the box is Send's.
        await text.fill('Evening.');
        await expect(suggest).toHaveCount(0);
        await expect(composer.getByRole('button', { name: 'Send' })).toBeVisible();
        await text.fill('');

        // With one Character there is nobody to choose between.
        const sheet = await openMoreWays(page);
        await expect(sheet.getByRole('group', { name: 'Who speaks next' })).toHaveCount(0);
        // Every row is 56px or more, and its name is the words on it.
        for (const row of await sheet.getByRole('list', { name: 'Tools' }).getByRole('button').all()) {
            expect((await box(row)).height).toBeGreaterThanOrEqual(56);
            expect(await row.getAttribute('aria-label')).toBeNull();
        }
        await page.keyboard.press('Escape');

        // The panel sits above the row, under its heading, with a way to close it once ⚡ is gone.
        await suggest.tap();
        const cards = composer.getByRole('list', { name: 'Suggested replies' });
        await expect(cards.getByRole('listitem')).toHaveCount(3);
        await expect(composer.getByRole('heading', { name: 'Suggested replies' })).toBeVisible();
        const panel = await box(cards);
        expect(panel.y + panel.height).toBeLessThanOrEqual((await box(composer.locator('[data-band="box"]'))).y + 1);

        await text.fill('Evening.');
        await composer.getByRole('button', { name: 'Hide the Suggested replies' }).tap();
        await expect(cards).toHaveCount(0);
        await expect(text).toHaveValue('Evening.');
        await text.fill('');

        // Nothing is wider than the phone, at 390px and at 320px.
        await expectNoSidewaysScroll(page);
        await page.setViewportSize({ width: 320, height: 640 });
        await expect(text).toBeVisible();
        await expectNoSidewaysScroll(page);
        const narrow = await box(composer);
        expect(narrow.x + narrow.width).toBeLessThanOrEqual(320);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

// The composer took 171px of a 390px phone with nothing set (2026-12-24): it is one row, 66px at most, at every phone width.
for (const width of [320, 360, 390, 412]) {
    test(`the composer is at most 82px high, one row, on a ${width}px phone`, async ({ page, request }) => {
        await page.setViewportSize({ width, height: 800 });
        const created = await request.post('/api/stories', { data: { title: 'The Herd', setting: 'A summer road.', opening: OPENING } });
        expect(created.ok()).toBe(true);
        const storyId = (await created.json()).id as number;
        await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Petch', description: 'A traveller.' } });
        for (const name of ['Mira', 'Dulcie', 'Tavri', 'Morra']) {
            await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Calm.', voice: 'Measured.' } });
        }
        const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
        // Not every Character is in the Opening: show the whole cast (.scratch/hide-characters-not-met/spec.md).
        await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { hideUnmet: false } });
        try {
            await page.goto(`/stories/${storyId}/chats/${chatId}`);
            const composer = page.getByRole('form', { name: 'Composer' });
            const footer = page.locator('footer:has(form[aria-label="Composer"])');
            const text = composer.getByRole('textbox', { name: 'Write as Petch' });
            await expect(text).toBeVisible();
            // Without the first-Chat hint, which stands above the row until the first Message.
            await page.locator('[data-hint="first-chat"]').evaluate((hint) => ((hint as HTMLElement).style.display = 'none'));
            const high = (await box(footer)).height;
            console.log(`composer at ${width}px: ${high}px`);
            expect(high).toBeLessThanOrEqual(82);
            const parts = await Promise.all([plus(page), text, composer.getByRole('button', { name: 'Suggest replies' }), composer.getByRole('button', { name: 'Continue' })].map(box));
            const middles = parts.map((part) => part.y + part.height / 2);
            expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(4);
            for (const part of parts) {
                expect(part.height).toBeGreaterThanOrEqual(44);
                expect(part.width).toBeGreaterThanOrEqual(44);
            }
            await expect(text).toHaveAttribute('placeholder', width < 360 ? 'Write…' : 'Write as Petch…');
            // The composer's band and the top bar run edge to edge (the user, 2026-11-20): inside the
            // page's sides the Backdrop showed beside them.
            for (const band of [footer, page.locator('header:has([data-chat-door])')]) {
                const edges = await box(band);
                expect(edges.x).toBe(0);
                expect(edges.width).toBe(width);
            }

            // Who speaks next, behind +: 56px portraits with their names, in the cast's order.
            const sheet = await openMoreWays(page);
            const chips = await sheet
                .getByRole('group', { name: 'Who speaks next' })
                .getByRole('button', { name: /^(Mira|Dulcie|Tavri|Morra)$/ })
                .evaluateAll((items) =>
                    items.map((item) => {
                        const rect = item.getBoundingClientRect();
                        const portrait = item.firstElementChild!.getBoundingClientRect();
                        return { centre: rect.left + rect.width / 2, portrait: portrait.width, off: portrait.left + portrait.width / 2 - (rect.left + rect.width / 2) };
                    }),
                );
            expect(chips).toHaveLength(4);
            for (const [column, each] of chips.entries()) {
                expect(each.portrait).toBe(56);
                expect(Math.abs(each.off)).toBeLessThanOrEqual(0.5);
                if (column > 0) expect(each.centre).toBeGreaterThan(chips[column - 1].centre);
            }
            await expectNoSidewaysScroll(page);
            await page.keyboard.press('Escape');

            // The empty box is one line with its whole placeholder on it, and has no scrollbar.
            expect((await box(text)).height).toBeLessThanOrEqual(50);
            expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
            // It scrolls only once the text is taller than five lines.
            await text.fill(Array.from({ length: 9 }, (_, line) => `Line ${line + 1}`).join('\n'));
            expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
            await text.fill('');
            expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');

            // Everything set for the next message is one line of chips above the row, the newest in sight; the Cue is the one that gives way.
            await useWay(page, 'Cue the Narrator');
            const cueSheet = page.getByRole('dialog', { name: 'Cue the Narrator' });
            await cueSheet.getByRole('textbox', { name: 'Cue' }).fill('Make Mira angrier, and bring the herd in before the rain comes.');
            await cueSheet.getByRole('button', { name: 'Use for the next reply' }).tap();
            await useWay(page, 'Roll the dice');
            await useWay(page, 'Your face');
            await page.getByRole('dialog', { name: 'Your face' }).getByRole('button', { name: 'Smug' }).tap();
            await askNext(page, 'Tavri');
            const next = await box(composer.locator('[data-band="next"]'));
            expect(next.height).toBe(44);
            const set = await Promise.all((['cue', 'roll', 'face', 'speaker'] as const).map((key) => box(chip(page, key))));
            expect(set[0].width).toBeLessThanOrEqual(next.width * 0.6 + 0.5);
            for (const [column, each] of set.entries()) if (column > 0) expect(each.x).toBeGreaterThan(set[column - 1].x);
            for (const [key, words] of [['roll', /^\d+ or more$/], ['face', 'Smug'], ['speaker', 'Tavri next']] as const) {
                await expect(chip(page, key)).toHaveText(words);
                expect(await chip(page, key).evaluate((el) => [...el.querySelectorAll('span')].every((word) => word.scrollWidth <= word.clientWidth + 1 || word.clientWidth === 0))).toBe(true);
            }
            await expect.poll(async () => { const last = await box(chip(page, 'speaker')); return last.x + last.width; }).toBeLessThanOrEqual(next.x + next.width + 0.5);
            await expect(composer.locator('[data-band="next"]')).toHaveAttribute('data-fade', 'start');
            await expectNoSidewaysScroll(page);
        } finally {
            await request.delete(`/api/stories/${storyId}`);
        }
    });
}
