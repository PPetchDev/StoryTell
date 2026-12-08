import { expect, test } from '@playwright/test';

// Story editor brief C4: a very long Character name in the closed card clamps to two lines, and the
// row keeps its height, its two order arrows and the page's width.
const LONG_NAME = 'Ysolde Maribel Thorne-Vandermeer of the Eastern Reach and the Sunken Orchard of Many Lamps';
const ONE_WORD = 'Wolfeschlegelsteinhausenbergerdorffvoralternwarengewissenhaftschaferswessenschafewarenwohlgepflegeundsorgfaltigkeit';

for (const [label, viewport, touch] of [
    ['320px', { width: 320, height: 640 }, true],
    ['360px', { width: 360, height: 800 }, true],
    ['390px', { width: 390, height: 844 }, true],
    ['desktop', { width: 1280, height: 900 }, false],
] as const) {
    test.describe(`a long Character name at ${label}`, () => {
        test.use({ viewport, hasTouch: touch, isMobile: touch });

        test('clamps to two lines in the closed row, keeps its title, arrows and width', async ({ page, request }) => {
            const created = await request.post('/api/stories', { data: { title: 'The Name Clamp', setting: 'A long hall.', opening: 'Everyone is here.' } });
            const storyId = (await created.json()).id as number;
            try {
                for (const name of [LONG_NAME, ONE_WORD, 'Short']) {
                    const added = await request.post(`/api/stories/${storyId}/characters`, {
                        data: { name, appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' },
                    });
                    expect(added.ok()).toBe(true);
                }
                await page.goto(`/stories/${storyId}?tab=characters`);
                await expect(page.getByRole('region', { name: /^Character \d+$/ })).toHaveCount(3);

                for (const [index, name] of [LONG_NAME, ONE_WORD].entries()) {
                    const card = page.getByRole('region', { name: `Character ${index + 1}`, exact: true });
                    const title = card.locator(`span[title="${name}"]`);
                    await expect(title).toHaveAttribute('title', name);
                    await expect(card.locator('[aria-expanded]').first()).toHaveAttribute('aria-expanded', 'false');

                    const measured = await title.evaluate((el) => {
                        const style = getComputedStyle(el);
                        const lineHeight = parseFloat(style.lineHeight);
                        const row = el.closest('.min-h-14') as HTMLElement;
                        return { lines: Math.round(el.clientHeight / lineHeight), clipped: el.scrollHeight > el.clientHeight, row: row.getBoundingClientRect().height };
                    });
                    expect(measured.lines).toBeLessThanOrEqual(2);
                    if (name === LONG_NAME) expect(measured.lines).toBe(2);
                    expect(measured.row).toBeGreaterThanOrEqual(56);
                    expect(measured.row).toBeLessThanOrEqual(72);

                    const arrows = card.locator('button[data-order-move]');
                    await expect(arrows).toHaveCount(2);
                    for (const arrow of await arrows.all()) {
                        await expect(arrow).toBeVisible();
                        const box = (await arrow.boundingBox())!;
                        expect(box.width).toBeGreaterThanOrEqual(43.5);
                        expect(box.height).toBeGreaterThanOrEqual(43.5);
                        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
                    }
                }
                const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
                expect(overflow).toBeLessThanOrEqual(0);
            } finally {
                await request.delete(`/api/stories/${storyId}`);
            }
        });
    });
}
