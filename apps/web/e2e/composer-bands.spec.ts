import { expect, Locator, Page, test } from '@playwright/test';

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

test('the composer stacks the panel, the Character row and one reply box frame: the box and its send slot, the icon row under them', async ({ page, request }) => {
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
        const tools = composer.getByRole('toolbar', { name: 'Composer tools' });
        const text = composer.getByRole('textbox', { name: 'Write as Ash' });

        // Brief 2026-12-08-chat, section 8: one frame; the box and the send slot across its top, every tool an icon in a row under them.
        await expect(tools.getByRole('button', { name: 'Suggest replies' })).toBeVisible();
        await expect(tools.getByRole('button', { name: 'Action: write what you do' })).toBeVisible();
        await expect(tools.getByRole('textbox')).toHaveCount(0);
        await expect(tools.getByRole('button', { name: 'Continue' })).toHaveCount(0);
        const card = await box(composer.locator('[data-band="box"]'));
        const toolRow = await box(tools);
        const boxRow = await box(text);
        expect(toolRow.y).toBeGreaterThanOrEqual(boxRow.y + boxRow.height - 1);
        for (const inside of [toolRow, boxRow]) {
            expect(inside.y).toBeGreaterThanOrEqual(card.y);
            expect(inside.y + inside.height).toBeLessThanOrEqual(card.y + card.height + 0.5);
        }

        // The send slot is a pill with its word at the box's end (8.2); 🎲 and 🎤 are in the icon row, after the divider (8.1).
        const send = composer.getByRole('button', { name: 'Continue' });
        await expect(send).toHaveText('Continue');
        await expect(send).toHaveAttribute('title', 'Let the story go on. Uses a little text credit.');
        const sendBox = await box(send);
        expect(sendBox.height).toBeGreaterThanOrEqual(44);
        expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(toolRow.y + 0.5);
        expect(sendBox.x + sendBox.width).toBeGreaterThan(card.x + card.width - 12);
        expect(boxRow.x + boxRow.width).toBeLessThanOrEqual(sendBox.x + 0.5);
        const action = await box(tools.getByRole('button', { name: 'Action: write what you do' }));
        const divider = await box(tools.locator('[data-divider]'));
        const dice = await box(tools.getByRole('button', { name: 'Roll the dice for this message' }));
        const dictate = await box(tools.getByRole('button', { name: 'Dictate' }));
        expect(action.x + action.width).toBeLessThanOrEqual(divider.x);
        expect(divider.x + divider.width).toBeLessThanOrEqual(dice.x);
        expect(dice.x + dice.width).toBeLessThanOrEqual(dictate.x + 0.5);
        // No words on the buttons; each says what it is in its aria-label and its title.
        const named = await tools.getByRole('button').evaluateAll((buttons) =>
            buttons.map((button) => ({ text: (button as HTMLElement).innerText.trim(), label: button.getAttribute('aria-label') ?? '', title: button.getAttribute('title') ?? '' })),
        );
        expect(named.length).toBeGreaterThanOrEqual(7);
        for (const tool of named) {
            expect(tool.text).toBe('');
            expect(tool.label).not.toBe('');
            expect(tool.title).not.toBe('');
        }

        // A one-Character Story: the Character row is there but takes no height.
        const characters = composer.locator('[data-band="characters"]');
        await expect(characters).toBeHidden();

        // The panel sits above the frame, under its heading (8.1).
        await tools.getByRole('button', { name: 'Suggest replies' }).tap();
        const cards = composer.getByRole('list', { name: 'Suggested replies' });
        await expect(cards.getByRole('button')).toHaveCount(3);
        await expect(composer.getByRole('heading', { name: 'Suggested replies' })).toBeVisible();
        const panel = await box(cards);
        expect(panel.y + panel.height).toBeLessThanOrEqual((await box(composer.locator('[data-band="box"]'))).y + 1);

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

// A real phone, 360px wide, wrapped the fifth tool (Cue) onto a row of its own, which took 48px
// from the Chat (2026-11-15). The icons are one row at every phone width, never wrapped: all in sight
// from 390px; narrower, the row scrolls sideways with a fade, and at least the five tools and Roll show (brief 2026-12-08-chat, 8.1).
for (const width of [320, 360, 390, 412]) {
    test(`the icon row stays one row, never wrapped, on a ${width}px phone`, async ({ page, request }) => {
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
            const tools = composer.getByRole('toolbar', { name: 'Composer tools' });
            await expect(tools.getByRole('button', { name: 'Dictate' })).toBeVisible();

            // One row: every icon has the same top, and the row is one icon tall.
            const places = await tools.getByRole('button').evaluateAll((items) =>
                items.map((item) => {
                    const rect = item.getBoundingClientRect();
                    return { top: Math.round(rect.top), left: rect.left, right: rect.right, width: rect.width, height: rect.height };
                }),
            );
            expect(places.length).toBeGreaterThanOrEqual(7);
            expect(new Set(places.map((place) => place.top)).size).toBe(1);
            expect((await box(tools)).height).toBeLessThanOrEqual(46);
            const row = await box(tools);
            const inSight = places.filter((place) => place.left >= row.x - 0.5 && place.right <= row.x + row.width + 0.5).length;
            expect(inSight).toBeGreaterThanOrEqual(6);
            if (width >= 390) {
                expect(inSight).toBe(places.length);
                await expect(tools).toHaveAttribute('data-fade', 'none');
            } else if (inSight < places.length) {
                await expect(tools).toHaveAttribute('data-fade', 'end');
            }
            for (const place of places) {
                expect(place.height).toBeGreaterThanOrEqual(44);
                expect(place.width).toBeGreaterThanOrEqual(44);
            }
            // The composer's band and the top bar run edge to edge (the user, 2026-11-20): inside the
            // page's sides the Backdrop showed beside them.
            for (const band of [page.locator('footer:has(form[aria-label="Composer"])'), page.locator('header:has([aria-label="Chat menu"])')]) {
                const edges = await box(band);
                expect(edges.x).toBe(0);
                expect(edges.width).toBe(width);
            }

            // The Character row's portraits sit in the middle of their rings (the user, 2026-11-19: off-centre portraits),
            // after the row's "Speak next:" label (brief 2026-12-08-chat, 8.4).
            const chips = await composer
                .getByRole('group', { name: 'Nudge a Character' })
                .getByRole('button', { name: /^(Mira|Dulcie|Tavri|Morra)$/ })
                .evaluateAll((items) =>
                    items.map((item) => {
                        const rect = item.getBoundingClientRect();
                        const portrait = item.firstElementChild!.getBoundingClientRect();
                        return {
                            centre: rect.left + rect.width / 2,
                            width: rect.width,
                            height: rect.height,
                            off: portrait.left + portrait.width / 2 - (rect.left + rect.width / 2),
                            offDown: portrait.top + portrait.height / 2 - (rect.top + rect.height / 2),
                        };
                    }),
                );
            expect(chips).toHaveLength(4);
            for (const [column, chip] of chips.entries()) {
                expect(chip.width).toBe(44);
                expect(chip.height).toBe(44);
                expect(Math.abs(chip.off)).toBeLessThanOrEqual(0.5);
                expect(Math.abs(chip.offDown)).toBeLessThanOrEqual(0.5);
                if (column > 0) expect(chip.centre).toBeGreaterThan(chips[column - 1].centre);
            }
            await expect(composer.locator('[data-band="characters"]')).toContainText('Speak next:');

            // The empty box is one line with its whole placeholder on it, and has no scrollbar.
            const text = composer.getByRole('textbox', { name: 'Write as Petch' });
            expect((await box(text)).height).toBeLessThanOrEqual(46);
            expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');
            // It scrolls only once the text is taller than five lines.
            await text.fill(Array.from({ length: 9 }, (_, line) => `Line ${line + 1}`).join('\n'));
            expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
            await text.fill('');
            expect(await text.evaluate((el) => getComputedStyle(el).overflowY)).toBe('hidden');

            // A Cue and a Roll set for the next turn share one row (docs/ui-audit-2026-11-16.md M2: a band each took 104px at 360px).
            await composer.getByRole('button', { name: 'Cue the Narrator' }).tap();
            const sheet = page.getByRole('dialog', { name: 'Cue the Narrator' });
            await sheet.getByRole('textbox', { name: 'Cue' }).fill('Make Mira angrier, and bring the herd in before the rain comes.');
            await sheet.getByRole('button', { name: 'Use for the next reply' }).tap();
            await composer.getByRole('button', { name: 'Roll the dice for this message' }).tap();
            const next = await box(composer.locator('[data-band="next"]'));
            const cueBand = await box(composer.locator('[data-band="cue"]'));
            const rollBand = await box(composer.locator('[data-band="roll"]'));
            expect(next.height).toBeLessThanOrEqual(46);
            expect(Math.round(cueBand.y)).toBe(Math.round(rollBand.y));
            expect(rollBand.x + rollBand.width).toBeLessThanOrEqual(next.x + next.width + 0.5);
            // The Roll keeps its words whole; the Cue is the one that gives way.
            await expect(composer.locator('[data-band="roll"]')).toContainText(/Roll \d+\+/);
            expect(cueBand.width).toBeGreaterThan(120);
            await expectNoSidewaysScroll(page);
        } finally {
            await request.delete(`/api/stories/${storyId}`);
        }
    });
}
