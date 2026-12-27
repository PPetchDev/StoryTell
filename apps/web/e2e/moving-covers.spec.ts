import { APIRequestContext, expect, Page, test } from '@playwright/test';

// Covers on Home (.scratch/speed/issues/03-covers-on-home.md): stills at once, moving ones later and one by one. On a phone.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

/** Six Stories with moving Covers, the first played: two rows of cards on the screen, more below. */
async function makeStories(request: APIRequestContext, count = 6): Promise<number[]> {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) {
        const id = (await (await request.post('/api/stories', { data: { title: `Shore ${i}` } })).json()).id as number;
        await request.patch(`/api/stories/${id}`, { data: { setting: 'A shore road.', opening: 'The tide is out.' } });
        await request.patch(`/api/stories/${id}/role`, { data: { name: 'Ash', description: 'New here.' } });
        await request.post(`/api/stories/${id}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
        ids.push(id);
    }
    await request.post(`/api/stories/${ids[0]}/chats`);
    return ids;
}

/** Every Cover a moving one; its moving file takes `ms`. Answers what was asked for, in order. */
async function dress(page: Page, ms: number) {
    const log = { asked: [] as string[], atOnce: 0, most: 0, givenUp: 0 };
    await page.route('**/api/stories', async (route) => {
        const answer = await route.fetch();
        const body = await answer.json();
        // Other tests' Stories may be there too.
        body.stories = body.stories.filter((story: { id: number }) => ids.includes(story.id));
        for (const story of body.stories) story.coverImagePath = `made/cover-${story.id}.webp`;
        await route.fulfill({ json: body });
    });
    page.on('requestfailed', (request) => {
        if (request.url().includes('&v=2')) log.givenUp += 1;
    });
    await page.route('**/api/images/made/**', async (route) => {
        const url = route.request().url();
        log.asked.push(url.split('/made/')[1]);
        const moving = url.includes('&v=2');
        if (moving) {
            log.atOnce += 1;
            log.most = Math.max(log.most, log.atOnce);
            await new Promise((done) => setTimeout(done, ms));
            log.atOnce -= 1;
        }
        const fill = moving ? '#7a6' : '#676';
        await route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720"><rect width="100%" height="100%" fill="${fill}"/></svg>` }).catch(() => {});
    });
    return log;
}

const moving = (page: Page) => page.locator('[data-moving="yes"]');
const movers = (log: { asked: string[] }) => log.asked.filter((one) => one.includes('&v=2'));

let ids: number[] = [];
test.beforeEach(async ({ request }) => {
    ids = await makeStories(request);
});
test.afterEach(async ({ request }) => {
    for (const id of ids) await request.delete(`/api/stories/${id}`);
});

test('the stills come at once and the heavy files never; those on the screen then move, one after another, and nothing shifts', async ({ page }) => {
    const log = await dress(page, 400);
    await page.goto('/');
    const cards = page.getByRole('list', { name: 'Stories' }).getByRole('link');
    await expect(cards).toHaveCount(5);
    await expect.poll(() => cards.first().locator('img').first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    expect(movers(log)).toEqual([]);
    const boxes = () => cards.evaluateAll((all) => all.map((one) => JSON.stringify(one.getBoundingClientRect())));
    const before = await boxes();

    await expect(moving(page).first()).toBeVisible();
    const inSight = await page.evaluate(() => [...document.querySelectorAll('[data-moving]')].filter((one) => one.getBoundingClientRect().top < innerHeight).length);
    await expect(moving(page)).toHaveCount(inSight);
    await page.waitForTimeout(1_500);
    expect(movers(log)).toHaveLength(inSight);
    expect(log.most).toBe(1);
    expect(await boxes()).toEqual(before);
    expect(log.asked.filter((one) => !/[?&](still=1|v=2)$/.test(one))).toEqual([]);

    // One further down moves once it is seen; one gone from the screen stands still, and is not asked for again.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => movers(log).length).toBeGreaterThan(inSight);
    await page.waitForTimeout(3_000);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(moving(page).first()).toBeVisible();
    expect(new Set(movers(log)).size).toBe(movers(log).length);
});

test('a tap on a Chat gives up the moving file that is coming, and no other is asked for', async ({ page }) => {
    const log = await dress(page, 8_000);
    await page.goto('/');
    await expect.poll(() => movers(log).length).toBe(1);
    await page.locator('a[href*="/chats/"]').first().tap();
    await expect.poll(() => log.givenUp).toBe(1);
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
    await page.waitForTimeout(2_000);
    expect(movers(log)).toHaveLength(1);
});

test('none is asked for with reduced motion', async ({ page }) => {
    const log = await dress(page, 100);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('list', { name: 'Stories' }).getByRole('link')).toHaveCount(5);
    await page.waitForTimeout(3_000);
    expect(movers(log)).toEqual([]);
});

test('none is asked for while the browser saves data', async ({ page }) => {
    const log = await dress(page, 100);
    await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { get: () => ({ saveData: true, effectiveType: '4g' }) }));
    await page.goto('/');
    await expect(page.getByRole('list', { name: 'Stories' }).getByRole('link')).toHaveCount(5);
    await page.waitForTimeout(3_000);
    expect(movers(log)).toEqual([]);
});
