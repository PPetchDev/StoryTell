import { expect, Page, test } from '@playwright/test';

import type { LatestChat, StorySummary } from '../lib/story';
import { campChat } from './harness/camp';

// The look called Ink, on Home and the Story page (brief 2026-12-26-ink-step-1-home-story). The Stories,
// their words and their pictures are invented and laid into the API's answers.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const LINE = 'The tide took the last ladder. You may stay until it brings it back.';

function story(id: number, title: string, latestChat: LatestChat | null = null, more: Partial<StorySummary> = {}): StorySummary {
    return {
        id,
        title,
        playable: true,
        missing: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        lastPlayedAt: latestChat ? new Date(Date.now() - 25 * 3600_000).toISOString() : null,
        latestChat,
        coverImagePath: `made/cover-${id}.png`,
        coverFocus: null,
        hook: 'Salt on every sill.',
        introduction: 'You keep the last orchard on a drowned coast.',
        asksOpeningQuestions: false,
        ...more,
    };
}

/** What an older API sends of a Chat. */
const BARE: LatestChat = { id: 7, sceneName: 'The ladder' };
const FULL: LatestChat = {
    ...BARE,
    lastLine: { characterId: 1, name: 'Isaura Venn', shortName: 'Isaura', text: LINE, colour: 7, piece: 'witch-hat' },
    figures: [1, 2, 3].map((characterId) => ({ characterId, cutoutPath: `made/figure-${characterId}.png` })),
    placePicturePath: 'made/place.png',
};
const OTHERS = [story(2, 'Night Ferry'), story(3, 'Glass Harbour'), story(4, 'Quarry Song'), story(5, 'Lamp Street')];

interface Pictures {
    /** Answers 404 for a path that holds this. */
    broken?: string;
    slow?: number;
}

async function home(page: Page, chat: LatestChat | null, { others = OTHERS, more = {}, pictures = {} }: { others?: StorySummary[]; more?: Partial<StorySummary>; pictures?: Pictures } = {}) {
    await page.route('**/api/stories', (route) => route.fulfill({ json: { stories: [story(1, 'The Salt Orchard', chat, more), ...others] } }));
    await page.route('**/api/images/made/**', async (route) => {
        const url = route.request().url();
        if (pictures.broken && url.includes(pictures.broken)) return route.fulfill({ status: 404 });
        if (pictures.slow) await new Promise((done) => setTimeout(done, pictures.slow));
        await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect y="20" x="40" width="120" height="280" fill="#7a6"/></svg>' });
    });
    await page.goto('/');
    await expect(last(page)).toBeVisible();
}

const last = (page: Page) => page.getByRole('region', { name: 'Last played' });
const goOn = (page: Page) => last(page).getByRole('link', { name: 'Continue', exact: true });
const figures = (page: Page) => last(page).locator('[data-figures] img');
const box = async (page: Page, selector: string) => (await last(page).locator(selector).first().boundingBox())!;
/** Against the screen, not window.innerWidth: a phone's browser widens that one to what sticks out. */
const sideways = (page: Page) => page.evaluate((width) => document.documentElement.scrollWidth - width, page.viewportSize()!.width);

test.describe('the Story played last', () => {
    test('an older API, or no line yet: the Scene, the Story, its Cover, and Continue as a key of its own', async ({ page }) => {
        for (const chat of [BARE, { ...BARE, lastLine: null, figures: [], placePicturePath: null }]) {
            await page.unrouteAll({ behavior: 'wait' });
            await home(page, chat);
            await expect(last(page)).toHaveAttribute('data-last-played', 'cover');
            await expect(last(page).locator('strong')).toHaveText('The ladder');
            await expect(last(page)).toContainText('The Salt Orchard, played yesterday');
            await expect(last(page).locator('.balloon')).toHaveCount(0);
            await expect(goOn(page)).toHaveAttribute('href', '/stories/1/chats/7');
            await expect(goOn(page)).toHaveClass(/button/);
        }
    });

    test('free play: the Story is the title', async ({ page }) => {
        await home(page, { ...FULL, sceneName: null });
        await expect(last(page).locator('strong')).toHaveText('The Salt Orchard');
        await expect(last(page)).toContainText('Played yesterday');
    });

    test('the last line on paper: who says it by the name the Chat calls them, one link named Continue; two stand there, three from 1024px', async ({ page }) => {
        await home(page, FULL);
        await expect(last(page)).toHaveAttribute('data-last-played', 'figures');
        await expect(goOn(page)).toContainText(`Isaura: “${LINE}”`);
        await expect(goOn(page)).toHaveAccessibleDescription(`Isaura: “${LINE}”`);
        await expect(goOn(page).locator('a, button')).toHaveCount(0);
        await expect(last(page).locator('img[src*="pieces/witch-hat"]')).toBeVisible();
        // The name in the light theme's own value, on paper that is light in both themes.
        await expect(goOn(page).getByText('Isaura:')).toHaveCSS('color', 'rgb(168, 28, 40)');
        await expect(figures(page).nth(1)).toBeVisible();
        await expect(figures(page).nth(2)).toBeHidden();
        // The speaker on the right, in front.
        const [speaker, next] = await figures(page).evaluateAll((nodes) => nodes.map((node) => ({ x: node.getBoundingClientRect().x, z: Number(getComputedStyle(node).zIndex) })));
        expect(speaker.x).toBeGreaterThan(next.x);
        expect(speaker.z).toBeGreaterThan(next.z);
        // The picture opens the Story page.
        await expect(last(page).getByRole('link', { name: /The ladder/ })).toHaveAttribute('href', '/stories/1/about');

        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(figures(page).nth(2)).toBeVisible();
        await goOn(page).click();
        await expect(page).toHaveURL('/stories/1/chats/7');
    });

    test('what is missing: a piece this app does not know, a Cut-out, a Place, a speaker whose picture fails', async ({ page }) => {
        await home(page, { ...FULL, lastLine: { ...FULL.lastLine!, piece: 'constructor' } });
        await expect(last(page).locator('.balloon img')).toHaveCount(0);
        await expect(last(page).locator('.balloon')).not.toHaveAttribute('data-piece');

        await page.unrouteAll({ behavior: 'wait' });
        await home(page, { ...FULL, figures: [] });
        await expect(last(page)).toHaveAttribute('data-last-played', 'cover');
        await expect(goOn(page)).toContainText(LINE);

        // One alone stands nearer to the middle.
        await page.unrouteAll({ behavior: 'wait' });
        await home(page, { ...FULL, figures: FULL.figures!.slice(0, 1), placePicturePath: null });
        const alone = (await figures(page).first().boundingBox())!;
        expect(alone.x + alone.width / 2).toBeGreaterThan(195);
        expect(alone.x + alone.width / 2).toBeLessThan(270);

        await page.unrouteAll({ behavior: 'wait' });
        await home(page, FULL, { pictures: { broken: 'figure-1' } });
        await expect(last(page)).toHaveAttribute('data-last-played', 'cover');
        await expect(goOn(page)).toContainText(LINE);
    });

    test('the only Story: its Cover, large, and all of Continue in sight', async ({ page }) => {
        await home(page, { ...FULL, sceneName: 'A Keeper Does Not Do The Laundry On A Sunday', lastLine: { ...FULL.lastLine!, text: LINE.repeat(3) } }, { others: [] });
        await expect(page.getByText('Tap a Story to see its cast and play.')).toHaveCount(0);
        await expect(figures(page)).toHaveCount(0);
        expect((await box(page, 'img')).height).toBeGreaterThan(400);
        const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
        const button = (await goOn(page).locator('.button').boundingBox())!;
        expect(button.y + button.height).toBeLessThanOrEqual(nav.y);
    });

    test('at 320 by 640 the whole of Continue is in sight, and long words never scroll the page sideways', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 640 });
        // As long as they come: two rows for the Scene, more than a row for the Story, three for the line.
        await home(page, { ...FULL, sceneName: 'A Keeper Does Not Do The Laundry', lastLine: { ...FULL.lastLine!, text: LINE.repeat(3) } }, { more: { title: 'The Lighthouse Beyond The Morning Star' } });
        const nav = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
        const button = (await goOn(page).locator('.button').boundingBox())!;
        expect(button.y + button.height).toBeLessThanOrEqual(nav.y);
        // Lower still: the line has two rows and the Scene one, and the key is whole.
        await page.setViewportSize({ width: 320, height: 568 });
        const [navLow, buttonLow] = [(await page.getByRole('navigation', { name: 'Main' }).boundingBox())!, (await goOn(page).locator('.button').boundingBox())!];
        expect(buttonLow.y + buttonLow.height).toBeLessThanOrEqual(navLow.y);
        await page.setViewportSize({ width: 320, height: 640 });
        const word = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch'.repeat(3);
        await page.unrouteAll({ behavior: 'wait' });
        await home(page, { ...FULL, sceneName: word, lastLine: { ...FULL.lastLine!, name: word, text: word } }, { others: [story(2, word, null, { introduction: word })], more: { title: word } });
        for (const width of [320, 360, 390, 768, 1024, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            expect(await sideways(page), String(width)).toBeLessThanOrEqual(0);
        }
        // The Cover stands in for the Place, blurred and larger than its frame.
        await page.setViewportSize({ width: 390, height: 844 });
        await page.unrouteAll({ behavior: 'wait' });
        await home(page, { ...FULL, placePicturePath: null });
        await expect(figures(page).first()).toHaveCSS('opacity', '1');
        expect(await sideways(page)).toBeLessThanOrEqual(0);
    });

    test('a speaker with wings stands behind the one beside them, in the same place; anyone else in front', async ({ page }) => {
        /** Who is as wide as their picture. */
        let wide: number[] = [];
        const look = async (now: number[]) => {
            wide = now;
            await page.unrouteAll({ behavior: 'wait' });
            await page.route('**/api/images/wings/**', async (route) => {
                const reach = wide.includes(Number(/figure-(\d)/.exec(route.request().url())![1])) ? 'x="0" width="200"' : 'x="50" width="100"';
                await route.fulfill({ contentType: 'image/svg+xml', headers: { 'cache-control': 'no-store' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect y="40" ${reach} height="20"/><rect y="20" x="60" width="80" height="280"/></svg>` });
            });
            await home(page, { ...FULL, figures: [1, 2, 3].map((characterId) => ({ characterId, cutoutPath: `wings/figure-${characterId}.png` })) });
            await expect(figures(page).nth(1)).toHaveCSS('opacity', '1');
            await expect(figures(page).first()).toHaveCSS('opacity', '1');
            return figures(page).evaluateAll((all) => all.slice(0, 2).map((one) => ({ z: Number(getComputedStyle(one).zIndex), x: one.getBoundingClientRect().x, width: one.getBoundingClientRect().width })));
        };
        const places = (all: { x: number; width: number }[]) => all.map(({ x, width }) => [x, width]);
        const usual = await look([]);
        expect(usual[0].z).toBeGreaterThan(usual[1].z);
        const wings = await look([1]);
        expect(wings[0].z).toBeLessThan(wings[1].z);
        expect(places(wings)).toEqual(places(usual));
        // The one beside them has the wings, or both have.
        expect(await look([2])).toEqual(usual);
        expect(await look([1, 2])).toEqual(usual);
    });

    test('pictures that come late move nothing, and no figure is seen before it is whole', async ({ page }) => {
        await home(page, FULL, { pictures: { slow: 900 } });
        const tops = () => page.evaluate(() => ['.balloon', '[data-figures]', 'ul[aria-label="Stories"]'].map((one) => Math.round(document.querySelector(one)!.getBoundingClientRect().top)));
        const before = await tops();
        await expect(figures(page).first()).toHaveCSS('opacity', '0');
        await expect(figures(page).first()).toHaveCSS('opacity', '1');
        await page.waitForTimeout(300);
        expect(await tops()).toEqual(before);
    });
});

test('the last line from the API itself: every word said, one pair of quotes, by the name in the Chat', async ({ page, request }) => {
    const fake = '/api/testing/fake-gateway';
    const judge = JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, user_emotion: 'neutral', expressions: [{ line: 1, emotion: 'neutral' }] });
    const { storyId, chatId, chat } = await campChat(page, request);
    try {
        await page.goto('/');
        await expect(last(page).locator('.balloon')).toContainText('Nara: “Stay a while.”');
        for (const [said, shown] of [
            ['@Nara: *I* mend it, not you.', 'Nara: “I mend it, not you.”'],
            ['@Kai: “Mend the net first.”\n\nThe wind drops.', 'Kai: “Mend the net first.”'],
        ]) {
            await request.post(`${fake}/text`, { data: { kind: 'turn', replies: [{ text: said, model: 'glm-5.3' }] } });
            await request.post(`${fake}/text`, { data: { kind: 'judge', replies: [judge] } });
            await request.post(`${fake}/text`, { data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] } });
            const sent = await request.post(`${chat}/messages`, { data: { text: 'I sit.' } });
            expect(sent.ok(), await sent.text()).toBe(true);
            await page.goto('/');
            await expect(last(page).locator('.balloon .line-clamp-3')).toHaveText(shown);
        }
        await goOn(page).tap();
        await expect(page).toHaveURL(`/stories/${storyId}/chats/${chatId}`);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
        await request.delete(fake);
    }
});

test('a first opening carries the type after the scripts, and words that come before it stay in their place', async ({ page }) => {
    let letGo = () => {};
    const held = new Promise<void>((done) => (letGo = done));
    await page.route('**/fonts/**', async (route) => {
        await held;
        await route.continue();
    });
    await home(page, FULL);
    const at = () => page.evaluate(() => ['.balloon', '.balloon .button', '[aria-label="Last played"] strong', 'ul[aria-label="Stories"]'].map((one) => { const { top, height } = document.querySelector(one)!.getBoundingClientRect(); return [Math.round(top), Math.round(height)]; }));
    const before = await at();
    letGo();
    await expect.poll(() => page.evaluate(() => [...document.fonts].filter((font) => font.family.includes('Kanit') && font.status === 'loaded' && !font.family.includes('stand-in')).length)).toBeGreaterThan(2);
    expect(await at()).toEqual(before);
    // From then on the type is there from the first paint.
    await page.reload({ waitUntil: 'commit' });
    await expect(page.locator('html[data-come="all"]')).toHaveCount(1);
});

test('only the drawings of the theme in use are loaded, and are kept for good', async ({ page }) => {
    for (const [theme, other] of [['dark', 'light'], ['light', 'dark']]) {
        const asked = new Set<string>();
        const onRequest = (request: { url(): string }) => {
            const name = /\/ink\/1\/(.+)\.webp/.exec(request.url())?.[1];
            if (name) asked.add(name);
        };
        page.on('request', onRequest);
        await page.addInitScript((choice) => localStorage.setItem('storytell.theme', choice), theme);
        await page.unrouteAll({ behavior: 'wait' });
        await home(page, FULL);
        await page.waitForLoadState('networkidle');
        page.off('request', onRequest);
        expect([...asked]).toContain(`ground-${theme}`);
        // The masks are one file each, named -light, that takes any colour.
        const masks = ['rule-light', 'balloon-light', 'mine-light'];
        expect([...asked].filter((name) => name.endsWith(`-${other}`) && !masks.includes(name))).toEqual([]);
    }
    const answer = await page.request.get('/ink/1/grain.webp');
    expect(answer.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
});

test('a key: the face goes down while pressed and says what it is without its colour; the ring shows', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await home(page, BARE);
    const key = goOn(page);
    const face = () => key.evaluate((node) => getComputedStyle(node, '::before').transform);
    expect((await key.boundingBox())!.height).toBe(57);
    expect(await face()).toBe('none');
    await key.hover();
    await page.mouse.down();
    expect(await face()).toBe('matrix(1, 0, 0, 1, 0, 4)');
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await page.keyboard.press('Tab');
    for (let i = 0; i < 12 && !(await key.evaluate((node) => node === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(key).toBeFocused();
    await expect(key).toHaveCSS('outline-width', '3px');
});

test.describe('the Story page', () => {
    const NAMES = ['Ansel Reed', 'Brisa Tolland', 'Corin Hale', 'Delphine Marsh', 'Edda Quill'];
    let storyId = 0;
    test.beforeEach(async ({ page, request }) => {
        storyId = (await (await request.post('/api/stories', { data: { title: 'The Salt Orchard', introduction: 'You keep the last orchard.', setting: 'A drowned coast.', opening: 'The tide is out.' } })).json()).id;
        await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The keeper.' } });
        for (const name of NAMES) await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Dry.' } });
        await page.route(`**/api/stories/${storyId}`, async (route) => {
            const answer = await (await route.fetch()).json();
            answer.characters[0].signatureColour = 5;
            answer.characters[1].signatureColour = 42;
            answer.cover = { source: 'upload', imagePath: 'made/cover.png', focus: null, snapshotId: null, characterId: null };
            await route.fulfill({ json: answer });
        });
        await page.route('**/api/images/made/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="100%" height="100%" fill="#7a6"/></svg>' }));
    });
    test.afterEach(async ({ request }) => {
        await request.delete(`/api/stories/${storyId}`);
    });

    test("a Signature's colour stands for the one by place; without one, or with a number there is none for, the place's", async ({ page }) => {
        await page.goto(`/stories/${storyId}/about`);
        const name = (text: string) => page.locator('[data-caption] p', { hasText: text });
        await expect(name('Ansel Reed')).toHaveCSS('color', 'rgb(143, 223, 140)');
        await expect(name('Brisa Tolland')).toHaveCSS('color', 'rgb(122, 228, 226)');
        await expect(name('Corin Hale')).toHaveCSS('color', 'rgb(255, 159, 198)');
        // Two slanted lines beside the one in front, under them and over the others.
        await expect(page.locator('[data-stage] .ink-line.z-9')).toHaveCount(2);
        const z = await page.locator('[data-figure]').evaluateAll((nodes) => nodes.map((node) => Number((node as HTMLElement).style.zIndex)));
        expect(z[0]).toBe(10);
        expect(Math.max(...z.slice(1))).toBeLessThan(9);
    });

    test('the Cover is whole on a phone of 700px and more, and cut to 56% of a shorter one', async ({ browser, page }) => {
        await page.goto(`/stories/${storyId}/about`);
        expect((await page.locator('[data-story-cover]').boundingBox())!.height).toBeCloseTo(585, 0);
        const short = await browser.newContext({ viewport: { width: 375, height: 667 }, screen: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
        const small = await short.newPage();
        await small.route(`**/api/stories/${storyId}`, async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), cover: { source: 'upload', imagePath: 'made/cover.png', focus: null, snapshotId: null, characterId: null } } }));
        await small.route('**/api/images/made/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="100%" height="100%" fill="#7a6"/></svg>' }));
        await small.goto(new URL(`/stories/${storyId}/about`, page.url()).href);
        await expect(small.getByRole('heading', { level: 1 })).toBeVisible();
        expect((await small.locator('[data-story-cover]').boundingBox())!.height).toBeCloseTo(667 * 0.56, 0);
        await short.close();
    });

    test('nothing scrolls sideways at any width, in either theme', async ({ page }) => {
        for (const theme of ['dark', 'light']) {
            await page.addInitScript((choice) => localStorage.setItem('storytell.theme', choice), theme);
            await page.goto(`/stories/${storyId}/about`);
            await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
            for (const width of [320, 360, 390, 768, 1024, 1280]) {
                await page.setViewportSize({ width, height: 800 });
                expect(await sideways(page), `${width} ${theme}`).toBeLessThanOrEqual(0);
            }
        }
    });
});
