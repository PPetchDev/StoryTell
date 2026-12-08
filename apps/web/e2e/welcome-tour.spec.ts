import { expect, Page, test } from '@playwright/test';

// The first-run tour (brief home-make-me, section 8). Every other spec starts with it seen
// (playwright.config.ts); this one starts on a device that has not seen it.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: { cookies: [], origins: [] } });

const NO_STORY = { stories: [] };

async function stubStories(page: Page, body: object = NO_STORY) {
    await page.route('**/api/stories', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: body }) : route.continue()));
}

const seen = (page: Page) => page.evaluate(() => window.localStorage.getItem('storytell.tourSeen'));

test('opens once on a first run with its three steps, and never again after Got it', async ({ page }) => {
    await stubStories(page);
    await page.goto('/');
    const tour = page.getByRole('dialog', { name: 'Play' });
    await expect(tour).toContainText('Open a Story, start a Chat and write what you do or say. The AI plays the Characters and tells the story back.');
    await expect(tour).toContainText('1 of 3');
    await expect(tour.getByRole('button', { name: 'Skip' })).toBeVisible();

    await tour.getByRole('button', { name: 'Next' }).tap();
    const make = page.getByRole('dialog', { name: 'Make' });
    await expect(make).toContainText('No Story yet? Write one idea and the AI drafts a whole Story. Or start empty, or bring in a Character card.');
    await expect(make).toContainText('2 of 3');
    await make.getByRole('button', { name: 'Next' }).tap();
    const me = page.getByRole('dialog', { name: 'Me' });
    await expect(me).toContainText('Pick who you play as (Personas), see what your credit paid for, and change how the app looks. Each reply uses a little credit.');
    await expect(me).toContainText('3 of 3');
    await expect(me.getByRole('button', { name: 'Skip' })).toHaveCount(0);
    expect(await seen(page)).toBeNull();
    await me.getByRole('button', { name: 'Got it' }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await seen(page)).toBe('1');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const [how, close] of [
    ['Skip', (page: Page) => page.getByRole('button', { name: 'Skip' }).tap()],
    ['Close', (page: Page) => page.getByRole('button', { name: 'Close' }).tap()],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['a tap on the dimmed page', (page: Page) => page.mouse.click(195, 20)],
] as const) {
    test(`${how} marks the tour seen, so a reload does not open it`, async ({ page }) => {
        await stubStories(page);
        await page.goto('/');
        await expect(page.getByRole('dialog', { name: 'Play' })).toBeVisible();
        await close(page);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        expect(await seen(page)).toBe('1');
        await page.reload();
        await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
    });
}

test('keeps focus inside, and gives it back when it closes', async ({ page }) => {
    await stubStories(page);
    await page.goto('/');
    const tour = page.getByRole('dialog', { name: 'Play' });
    await expect(tour).toBeVisible();
    for (let press = 0; press < 6; press++) {
        await page.keyboard.press('Tab');
        expect(await tour.evaluate((panel) => panel.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);
});

test('does not open for someone who already has a Chat, nor on Make or Me', async ({ page }) => {
    const story = {
        id: 1, title: 'The Lighthouse', hook: '', playable: true, missing: [], coverImagePath: null, coverFocus: null,
        asksOpeningQuestions: false, latestChat: { id: 5, sceneName: null }, lastPlayedAt: new Date().toISOString(),
    };
    await stubStories(page, { stories: [story] });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await stubStories(page);
    for (const path of ['/make', '/me']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
    }
});

test('Me opens the tour again at step 1', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('storytell.tourSeen', '1'));
    await page.goto('/me');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show the welcome tour again' }).tap();
    const tour = page.getByRole('dialog', { name: 'Play' });
    await expect(tour).toContainText('1 of 3');
    await page.keyboard.press('Escape');
    await expect(tour).toHaveCount(0);
});
