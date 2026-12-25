import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { openMoreWays } from './harness/composer';
import { openCard } from './harness/editor';
import { openStoryMenu, openStoryPage } from './harness/home';
import { storyWithSnapshots } from './harness/gallery';

// Home and the Story page (brief 2026-12-24-app-rework-step-3-home-story-page), on a phone. Every
// Story here is invented. Pictures are laid into the Story's answer, so each shape of a cast can be
// had without drawing anything.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const INTRODUCTION = 'You keep the last orchard on a drowned coast.\n\nEvery tide brings someone who wants to buy it.';
const NAMES = ['Ansel Reed', 'Brisa Tolland', 'Corin Hale', 'Delphine Marsh', 'Edda Quill', 'Fenn Osier', 'Greta Lomond', 'Hollis Wray', 'Isaura Venn'];
/** 140 characters, the longest a line may be. */
const LONGEST = 'She buys salt by the barrel and apples by the dozen, pays in coins from three different kings, and has never once said where she sails to it.'.padEnd(140, '.').slice(0, 140);
const EVERYDAY = ['joy', 'love', 'embarrassment', 'sadness', 'anger', 'fear', 'surprise', 'annoyed', 'thinking', 'smug', 'determined', 'worried', 'hurt', 'tired', 'proud'];
const INTIMATE = ['teasing', 'desire', 'flustered', 'longing', 'passion', 'afterglow'];

const made: number[] = [];

test.afterEach(async ({ request }) => {
    while (made.length > 0) await request.delete(`/api/stories/${made.pop()}`);
});

interface Making {
    title?: string;
    cast?: number;
    introduction?: string;
    playable?: boolean;
}

async function makeStory(request: APIRequestContext, { title = 'The Salt Orchard', cast = 1, introduction = INTRODUCTION, playable = true }: Making = {}) {
    const created = await request.post('/api/stories', { data: { title, introduction, ...(playable ? { setting: 'A drowned coast.', opening: 'The tide is out.' } : {}) } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The keeper.' } });
    const ids: number[] = [];
    for (const [index, name] of NAMES.slice(0, cast).entries()) {
        const answer = await request.post(`/api/stories/${storyId}/characters`, {
            data: { name, introduction: index === 1 ? LONGEST : `Line ${index + 1}, for the player.`, appearance: 'Tall.', personality: 'PERSONALITY-WORDS', background: 'BACKGROUND-WORDS', secrets: 'SECRET-WORDS', voice: 'Dry.' },
        });
        ids.push(((await answer.json()).characters as { id: number }[]).at(-1)!.id);
    }
    return { storyId, ids };
}

const newChat = async (request: APIRequestContext, storyId: number) => (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;

type Looks = (index: number) => { reference?: boolean; cutout?: boolean; emotions?: string[] };

/** Lays pictures into the Story's answer: a tall figure for every picture path, a wide or tall one for the Cover. */
async function dress(page: Page, storyId: number, looks: Looks, cover?: { width: number; height: number; file?: string }) {
    await page.route(`**/api/stories/${storyId}`, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const answer = await route.fetch();
        const story = await answer.json();
        story.characters = story.characters.map((character: { id: number }, index: number) => {
            const { reference = true, cutout = true, emotions = [] } = looks(index);
            return {
                ...character,
                referenceImagePath: reference ? `made/${index}.png` : null,
                referenceCutoutPath: reference && cutout ? `made/${index}-cut.png` : null,
                expressions: emotions.map((emotion) => ({ emotion, imagePath: `made/${index}-${emotion}.png`, cutoutPath: `made/${index}-${emotion}-cut.png`, crop: null, outdated: false })),
            };
        });
        if (cover) story.cover = { source: 'upload', imagePath: `made/${cover.file ?? 'cover.png'}`, focus: null, snapshotId: null, characterId: null };
        await route.fulfill({ json: story });
    });
    await page.route('**/api/images/made/**', async (route) => {
        const isCover = route.request().url().includes('/cover');
        const [width, height] = isCover && cover ? [cover.width, cover.height] : [200, 300];
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#7a6"/><circle cx="50%" cy="15%" r="20" fill="#fff"/></svg>`;
        await route.fulfill({ contentType: 'image/svg+xml', body: svg });
    });
}

const lineUp = (page: Page) => page.locator('[data-line-up]');
const caption = (page: Page) => page.locator('[data-caption] > div:not(.invisible)');
const inFront = (page: Page) => lineUp(page).locator('button[aria-current]');
const foot = (page: Page) => page.locator('[data-story-foot]');

async function openPage(page: Page, storyId: number, query = '') {
    await page.goto(`/stories/${storyId}/about${query}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function fits(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** A finger drawn sideways over `target`, as the browser's own scrolling takes it. */
async function swipe(page: Page, target: Locator, dx: number) {
    const box = (await target.boundingBox())!;
    const y = box.y + Math.min(box.height / 2, 200);
    const x = box.x + box.width / 2 - dx / 2;
    const client = await page.context().newCDPSession(page);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    // At a finger's pace: with every move at once the browser sees no speed, and does not snap.
    for (let step = 1; step <= 8; step++) {
        await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * step) / 8, y }] });
        await page.waitForTimeout(10);
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await client.detach();
}

test.describe('Home', () => {
    test('the Story played last is the large Continue and not a card too; any search shows it, and reads the Introduction', async ({ page, request }) => {
        const { storyId } = await makeStory(request, { title: 'The Salt Orchard' });
        await makeStory(request, { title: 'Night Ferry', introduction: 'A ferry that never docks.' });
        await makeStory(request, { title: 'Glass Harbour', introduction: '' });
        await makeStory(request, { title: 'Quarry Song', introduction: '' });
        const chatId = await newChat(request, storyId);

        await page.goto('/');
        const last = page.getByRole('region', { name: 'Last played' });
        await expect(last).toContainText('Played just now');
        await expect(last.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute('href', `/stories/${storyId}/chats/${chatId}`);
        const cards = page.getByRole('list', { name: 'Stories' }).getByRole('listitem');
        await expect(cards).toHaveCount(3);
        await expect(cards.filter({ hasText: 'The Salt Orchard' })).toHaveCount(0);
        // The author's words for the player; without them, the Setting's first sentence as before.
        await expect(cards.filter({ hasText: 'Night Ferry' })).toContainText('A ferry that never docks.');
        await expect(cards.filter({ hasText: 'Glass Harbour' })).toContainText('A drowned coast.');

        // The picture keeps the Cover's faces: 10 to 7, not a fixed height.
        const picture = (await last.locator('img, span').first().boundingBox())!;
        expect(picture.width / picture.height).toBeCloseTo(10 / 7, 1);

        // Find is one icon until it is wanted.
        const find = page.getByRole('button', { name: 'Find a Story' });
        await expect(page.getByRole('search')).toHaveCount(0);
        expect((await find.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await find.tap();
        const search = page.getByRole('searchbox', { name: 'Search Stories' });
        await expect(search).toBeFocused();
        await expect(cards).toHaveCount(4);
        await expect(last).toHaveCount(0);
        await search.fill('never docks');
        await expect(cards).toHaveText([/Night Ferry/]);
        await search.fill('orchard');
        await expect(cards).toHaveText([/The Salt Orchard/]);
        await search.fill('');
        await page.getByRole('radio', { name: 'Playable' }).check();
        await expect(cards).toHaveCount(4);
        // The one chosen says so by its colour and a tick, with no radio dot.
        const chosen = page.locator('label').filter({ hasText: 'Playable' });
        await expect(chosen.locator('svg')).toHaveCount(1);
        await expect(page.locator('label').filter({ hasText: 'Drafts' }).locator('svg')).toHaveCount(0);
        await expect(page.getByRole('radio', { name: 'Playable' })).toHaveCSS('opacity', '0');
        await fits(page);
        await page.getByRole('radio', { name: 'Drafts' }).check();
        await expect(page.getByText('No Stories match.')).toBeVisible();

        // The icon again: closed, and what was set is forgotten.
        await find.tap();
        await expect(page.getByRole('search')).toHaveCount(0);
        await expect(last).toBeVisible();
        await expect(cards).toHaveCount(3);
        await find.tap();
        await expect(search).toHaveValue('');
        await expect(page.getByRole('radio', { name: 'All' })).toBeChecked();
        await find.tap();

        await last.getByRole('link', { name: /The Salt Orchard/ }).tap();
        await expect(page).toHaveURL(`/stories/${storyId}/about`);
    });

    test('one Story, played: the large Continue alone, no empty list and no line about tapping', async ({ page, request }) => {
        const { storyId } = await makeStory(request);
        await newChat(request, storyId);
        await page.goto('/');
        await expect(page.getByRole('region', { name: 'Last played' })).toBeVisible();
        await expect(page.getByRole('list', { name: 'Stories' })).toHaveCount(0);
        await expect(page.getByText('Tap a Story to see its cast and play.')).toHaveCount(0);
        await page.getByRole('link', { name: 'Continue', exact: true }).tap();
        await expect(page).toHaveURL(/\/chats\/\d+$/);
    });
});

test('a played Story: what it is about, Continue, New Chat, All Chats, Pictures, and every action of ⋯; no bottom bar', async ({ page, request }) => {
    const { storyId, chatIds } = await storyWithSnapshots(request, 'The Salt Orchard', [1, 1]);
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { introduction: INTRODUCTION } });

    await openStoryPage(page, 'The Salt Orchard');
    const words = page.locator('[data-introduction]');
    await expect(words).toHaveText(INTRODUCTION);
    // Its line break is kept: the two sentences stand apart.
    expect(await words.evaluate((node) => getComputedStyle(node).whiteSpace)).toContain('pre-line');
    await expect(page.getByRole('main')).not.toContainText('storm-cut island');
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);

    const latest = chatIds.at(-1)!;
    await expect(foot(page).getByRole('link', { name: 'Continue' })).toHaveAttribute('href', `/stories/${storyId}/chats/${latest}`);
    await expect(page.getByRole('link', { name: /^All Chats/ })).toContainText('2 Chats, last played just now');
    await expect(page.getByRole('link', { name: /^All Chats/ })).toHaveAttribute('href', `/stories/${storyId}/chats`);
    await expect(page.getByRole('link', { name: /^Pictures/ })).toContainText('2 Snapshots');
    await expect(page.getByRole('link', { name: /^Pictures/ })).toHaveAttribute('href', `/stories/${storyId}/gallery`);

    const menu = await openStoryMenu(page);
    await expect(menu.getByRole('link', { name: 'Edit Story' })).toHaveAttribute('href', `/stories/${storyId}`);
    await expect(menu.getByRole('button', { name: 'Duplicate' })).toBeVisible();
    await expect(menu.getByRole('link', { name: /^Map/ })).toHaveAttribute('href', `/stories/${storyId}/map?chat=${latest}`);
    await menu.getByRole('button', { name: 'Close' }).tap();

    await foot(page).getByRole('button', { name: 'New Chat' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${storyId}/chats/(?!(${chatIds.join('|')})$)\\d+$`));
});

test('the main button is in sight at 320 by 568 without scrolling: played, never played, not playable; only archived Chats count as never played', async ({ page, request }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const played = await makeStory(request, { title: 'Night Ferry' });
    const chatId = await newChat(request, played.storyId);
    const never = await makeStory(request, { title: 'Glass Harbour' });
    const draft = await makeStory(request, { title: 'Quarry Song', playable: false });

    const inSight = async (button: Locator) => {
        await expect(button).toBeVisible();
        const box = (await button.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(568);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        await fits(page);
    };
    await openPage(page, played.storyId);
    await inSight(foot(page).getByRole('link', { name: 'Continue' }));

    await openPage(page, never.storyId);
    await inSight(foot(page).getByRole('button', { name: 'Start the Story' }));
    await expect(foot(page)).toContainText('Starts from the Opening. Each reply uses a little credit.');
    await expect(page.getByRole('link', { name: /^(All Chats|Pictures)/ })).toHaveCount(0);

    await openPage(page, draft.storyId);
    await inSight(foot(page).getByRole('link', { name: 'Finish the Story' }));
    await expect(foot(page)).toContainText('Fill in: Setting · 1 more');
    await expect(foot(page).getByRole('link')).toHaveAttribute('href', `/stories/${draft.storyId}?fillIn=setting`);

    expect((await request.post(`/api/stories/${played.storyId}/chats/${chatId}/archive`)).ok()).toBe(true);
    await openPage(page, played.storyId);
    await expect(foot(page).getByRole('button', { name: 'Start the Story' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^All Chats/ })).toContainText('1 archived Chat');

    await foot(page).getByRole('button', { name: 'Start the Story' }).tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${played.storyId}/chats/\\d+$`));
});

test('Back: the Story page to Home; a Chat, the Chats list and the Map without a Chat to the Story page; the editor to Home; the same after a reload', async ({ page, request }) => {
    const { storyId } = await makeStory(request);
    const chatId = await newChat(request, storyId);
    const about = `/stories/${storyId}/about`;
    for (const [from, name, to] of [
        [about, 'Back to Stories', '/'],
        [`/stories/${storyId}/chats/${chatId}`, 'Back to the Story', about],
        [`/stories/${storyId}/chats`, 'Story page', about],
        [`/stories/${storyId}/map`, 'Back', about],
        [`/stories/${storyId}/map?chat=${chatId}`, 'Back', `/stories/${storyId}/chats/${chatId}`],
        [`/stories/${storyId}`, 'Back to Stories', '/'],
    ] as const) {
        await page.goto(from);
        await page.reload();
        await page.getByRole('main').getByRole('link', { name, exact: true }).tap();
        await expect(page, from).toHaveURL(to);
    }
});

test('the old addresses open what they opened', async ({ page, request }) => {
    const { storyId } = await makeStory(request);
    const chatId = await newChat(request, storyId);
    const base = `/stories/${storyId}`;
    for (const [path, heading] of [
        [`${base}?tab=characters`, 'The Salt Orchard'],
        [`${base}/chats`, 'The Salt Orchard'],
        [`${base}/chats/archived`, 'Archived Chats'],
        [`${base}/chats/${chatId}`, 'Chat 1'],
        [`${base}/chats/${chatId}/dashboard`, 'How they feel'],
        [`${base}/chats/${chatId}/book`, 'Book'],
        [`${base}/new-chat`, 'New Chat'],
        [`${base}/gallery?chat=${chatId}`, 'Gallery'],
        ['/gallery', 'Gallery'],
        [`${base}/map`, 'Map'],
        [`${base}/map?chat=${chatId}`, 'Map'],
    ] as const) {
        await page.goto(path);
        await expect(page.getByRole('heading', { name: heading, level: 1 }), path).toBeVisible();
        expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(path);
    }
});

test.describe('the line-up', () => {
    test('nine: one swipe is one Character, a side one comes forward before it opens, and nothing under the caption moves', async ({ page, request }) => {
        const { storyId } = await makeStory(request, { cast: 9 });
        await newChat(request, storyId);
        await dress(page, storyId, () => ({}));
        for (const width of [320, 390]) {
            await page.setViewportSize({ width, height: 844 });
            await openPage(page, storyId);
            await expect(lineUp(page)).toHaveAttribute('data-line-up', 'swipe');
            await expect(inFront(page)).toHaveAccessibleName('Ansel Reed, open');
            const row = page.getByRole('link', { name: /^All Chats/ });
            const track = page.locator('[data-track]');
            await track.scrollIntoViewIfNeeded();
            const top = () => row.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
            const at = await top();

            // The browser the tests run in does not carry a swipe on to its stop as Chrome does, so each
            // one is finished by hand: what is tested is that the finger alone never goes past the next.
            const rest = (index: number) => track.evaluate((node, at) => node.scrollTo({ left: node.firstElementChild!.getBoundingClientRect().width * at, behavior: 'instant' }), index);
            await swipe(page, track, -Math.round(width * 0.6));
            await expect(caption(page)).toContainText('Brisa Tolland');
            await expect(caption(page)).toContainText(LONGEST);
            await expect(page.locator('[data-count]')).toHaveText('2 of 9');
            // A finger drawn nearly across the whole screen is still one Character.
            await rest(1);
            await page.waitForTimeout(200);
            await swipe(page, track, -Math.round(width * 0.9));
            await expect(page.locator('[data-count]')).toHaveText('3 of 9');
            await page.waitForTimeout(400);
            await expect(page.locator('[data-count]')).toHaveText('3 of 9');
            await rest(2);
            expect(await top()).toBe(at);
            await fits(page);

            // The front one whole at the top, in full light; its neighbour smaller, lower and darker.
            const stand = () =>
                lineUp(page)
                    .locator('[data-figure]')
                    .evaluateAll((nodes) => nodes.map((node) => ({ top: node.getBoundingClientRect().top - node.closest('[data-stage]')!.getBoundingClientRect().top, filter: (node as HTMLElement).style.filter })));
            await expect.poll(async () => (await stand())[2].top).toBeCloseTo(10, 1);
            const figures = await stand();
            expect(figures[2].filter).toBe('');
            expect(figures[1].top).toBeGreaterThan(figures[2].top + 20);
            expect(figures[1].filter).toBe('brightness(0.5)');
            // The centre and two on each side: never more than five pictures.
            await expect(lineUp(page).locator('[data-figure] img')).toHaveCount(5);

            // The last one, too, stands whole: no rounding adds up along the row.
            await rest(8);
            await expect.poll(async () => (await stand())[8].top).toBeCloseTo(10, 1);
            await rest(2);
            await expect(page.locator('[data-count]')).toHaveText('3 of 9');

            // A tap beside the front one, where the next stands.
            await page.waitForTimeout(400);
            await track.click({ position: { x: width - 20, y: 200 } });
            await expect(inFront(page)).toHaveAccessibleName('Delphine Marsh, open');
            await expect(page.getByRole('dialog')).toHaveCount(0);
        }
    });

    test('the keyboard stops on the cast once; the arrows walk it, and what is in front is read out', async ({ page, request }) => {
        const { storyId } = await makeStory(request, { cast: 9 });
        await openPage(page, storyId);
        await expect(lineUp(page).locator('button[tabindex="0"]')).toHaveCount(1);
        await inFront(page).focus();
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('[data-count]')).toHaveText('1 of 9');
        for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
        await expect(page.locator('[data-count]')).toHaveText('4 of 9');
        await expect(inFront(page)).toBeFocused();
        await expect(page.locator('[aria-live="polite"]').filter({ hasText: 'Delphine Marsh. Line 4, for the player. 4 of 9' })).toHaveCount(1);
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog', { name: 'Delphine Marsh' })).toBeVisible();
    });

    test('none: no heading; one: alone, no count; three: side by side with the front one named; a picture without a cut-out and none at all stand in an arch', async ({ page, request }) => {
        const none = await makeStory(request, { title: 'Quarry Song', cast: 0, playable: false });
        await openPage(page, none.storyId);
        await expect(foot(page)).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Characters' })).toHaveCount(0);
        await expect(lineUp(page)).toHaveCount(0);

        const one = await makeStory(request, { title: 'Night Ferry', cast: 1 });
        await dress(page, one.storyId, () => ({}));
        await openPage(page, one.storyId);
        await expect(lineUp(page)).toHaveAttribute('data-line-up', 'alone');
        await expect(page.locator('[data-count]')).toHaveCount(0);

        const three = await makeStory(request, { title: 'Glass Harbour', cast: 3 });
        await dress(page, three.storyId, (index) => [{}, { cutout: false }, { reference: false }][index]);
        await openPage(page, three.storyId);
        await expect(lineUp(page)).toHaveAttribute('data-line-up', 'together');
        await expect(lineUp(page).locator('[data-figure]')).toHaveCount(3);
        expect(await lineUp(page).locator('[data-figure]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-figure')))).toEqual(['figure', 'arch', 'initial']);
        await expect(lineUp(page).locator('[data-figure="initial"]')).toHaveText('C');
        await expect(caption(page)).toContainText('Ansel Reed');
        await lineUp(page).getByRole('button', { name: 'Corin Hale, open' }).tap();
        await expect(caption(page)).toContainText('Corin Hale');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await lineUp(page).getByRole('button', { name: 'Corin Hale, open' }).tap();
        await expect(page.getByRole('dialog', { name: 'Corin Hale' })).toBeVisible();
        await fits(page);
    });

    test('with reduced motion the arrows jump, and size and light change in one step', async ({ page, request }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const { storyId } = await makeStory(request, { cast: 5 });
        await dress(page, storyId, () => ({}));
        await openPage(page, storyId);
        // A third of the way to the next: nothing has changed size yet.
        const styles = await page.locator('[data-track]').evaluate(async (track) => {
            (track as HTMLElement).style.scrollSnapType = 'none';
            track.scrollLeft = 60;
            await new Promise((done) => setTimeout(done, 200));
            return [...track.parentElement!.querySelectorAll<HTMLElement>('[data-figure]')].map((node) => node.style.filter);
        });
        expect(styles.slice(0, 2)).toEqual(['', 'brightness(0.5)']);
    });
});

test.describe('a Character, full screen', () => {
    test('sixteen faces for fifteen everyday and six intimate pictures; a tap changes the picture and says the feeling; nothing written for the Narrator', async ({ page, request }) => {
        const { storyId, ids } = await makeStory(request, { cast: 4 });
        await dress(page, storyId, (index) => ({ emotions: index === 0 ? [...EVERYDAY, ...INTIMATE] : index === 1 ? INTIMATE : [] }));
        await openPage(page, storyId);
        await inFront(page).tap();
        const view = page.getByRole('dialog', { name: 'Ansel Reed' });
        await expect(page).toHaveURL(`/stories/${storyId}/about?character=${ids[0]}`);
        const faces = view.getByRole('group', { name: 'Faces' }).getByRole('button');
        await expect(faces).toHaveCount(16);
        expect(await faces.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))).toEqual(['As usual', 'Happy', 'Loving', 'Embarrassed', 'Sad', 'Angry', 'Scared', 'Surprised', 'Annoyed', 'Thinking', 'Smug', 'Determined', 'Worried', 'Hurt', 'Tired', 'Proud']);
        await expect(view.locator('[data-feeling]')).toHaveText('As usual');
        await expect(view.locator('[data-shown-picture]')).toHaveAttribute('src', /made\/0-cut\.png\?w=1280$/);

        await faces.nth(1).tap();
        await expect(view.locator('[data-feeling]')).toHaveText('Happy');
        await expect(faces.nth(1)).toHaveAttribute('aria-pressed', 'true');
        await expect(faces.nth(0)).toHaveAttribute('aria-pressed', 'false');
        await expect(view.locator('[data-shown-picture]')).toHaveAttribute('src', /made\/0-joy-cut\.png\?w=1280$/);
        await expect(view.locator('img[src*="w=1280"]')).toHaveCount(1); // the old one is gone once it has faded
        await expect(view).not.toContainText(/-WORDS/);
        await fits(page);

        // On to the next, who starts as usual; only intimate pictures: no row, no feeling, no hint of them.
        await swipe(page, view.locator('[data-person-picture]'), -160);
        const next = page.getByRole('dialog', { name: 'Brisa Tolland' });
        await expect(next).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`character=${ids[1]}$`));
        await expect(next.getByRole('group', { name: 'Faces' })).toHaveCount(0);
        await expect(next.locator('[data-feeling]')).toHaveCount(0);
    });

    test("Close and the browser's Back return to the line-up with that Character in front, and stay on the page", async ({ page, request }) => {
        const { storyId } = await makeStory(request, { cast: 6 });
        await page.goto('/');
        await openPage(page, storyId);
        for (const leave of ['close', 'back', 'escape'] as const) {
            await inFront(page).tap();
            await expect(page.getByRole('dialog')).toBeVisible();
            await page.keyboard.press('ArrowRight');
            const name = { close: 'Brisa Tolland', back: 'Corin Hale', escape: 'Delphine Marsh' }[leave];
            await expect(page.getByRole('dialog', { name })).toBeVisible();
            if (leave === 'close') await page.getByRole('dialog').getByRole('button', { name: 'Close' }).dblclick();
            else if (leave === 'back') await page.goBack();
            else await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await expect(page).toHaveURL(`/stories/${storyId}/about`);
            await expect(inFront(page)).toHaveAccessibleName(`${name}, open`);
            await expect(inFront(page)).toBeFocused();
        }
        // One step of history each, all taken back: Back now leaves for Home.
        await page.goBack();
        await expect(page).toHaveURL('/');
    });

    test('a link to a Character opened cold works, and Close stays on the page; an unknown one opens nothing', async ({ page, request }) => {
        const { storyId, ids } = await makeStory(request, { cast: 5 });
        await openPage(page, storyId, `?character=${ids[3]}`);
        await expect(page.getByRole('dialog', { name: 'Delphine Marsh' })).toBeVisible();
        await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
        await expect(page).toHaveURL(`/stories/${storyId}/about`);
        await expect(inFront(page)).toHaveAccessibleName('Delphine Marsh, open');
        await openPage(page, storyId, '?character=999999');
        await expect(foot(page)).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCount(0);
    });
});

test.describe('the Cover', () => {
    test('is shown whole in its own shape, cropped only past 2:3 and 16:9; the title stands under it; none is a 3:2 gradient', async ({ page, request }) => {
        const { storyId } = await makeStory(request);
        for (const [width, height, shape] of [
            [600, 900, 2 / 3],
            [600, 800, 3 / 4],
            [900, 900, 1],
            [400, 1000, 2 / 3],
            [2000, 500, 16 / 9],
        ]) {
            await page.unrouteAll({ behavior: 'wait' });
            await dress(page, storyId, () => ({}), { width, height, file: `cover-${width}x${height}.png` });
            await openPage(page, storyId);
            const box = (await page.locator('[data-story-cover]').boundingBox())!;
            expect(box.x).toBe(0);
            expect(box.y).toBe(0);
            expect(box.width).toBe(390);
            expect(Math.abs(box.height - 390 / shape), `${width}x${height}`).toBeLessThan(1);
            expect((await page.getByRole('heading', { level: 1 }).boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);
            await expect(page.locator('[data-story-cover] img')).toHaveAttribute('src', /\?w=1280$/);
        }
        await page.unrouteAll({ behavior: 'wait' });
        await openPage(page, storyId);
        const bare = (await page.locator('[data-story-cover]').boundingBox())!;
        expect(bare.height).toBe(260);
        await expect(page.locator('[data-story-cover] img')).toHaveCount(0);
    });

    test('a slow Cover moves nothing once the words are there, and Back and ⋯ become a bar once it is scrolled past', async ({ page, request }) => {
        const { storyId } = await makeStory(request, { cast: 5 });
        await dress(page, storyId, () => ({}), { width: 600, height: 800 });
        await page.route('**/api/images/made/cover*', async (route) => {
            await new Promise((done) => setTimeout(done, 900));
            await route.fallback();
        });
        await page.addInitScript(() => {
            const seen = new Set<number>();
            const look = () => {
                const title = document.querySelector('main h1');
                if (title) seen.add(Math.round(title.getBoundingClientRect().top + window.scrollY));
                (window as unknown as { titleTops: number[] }).titleTops = [...seen];
                requestAnimationFrame(look);
            };
            look();
        });
        await page.goto(`/stories/${storyId}/about`);
        await expect(page.getByRole('status', { name: 'Loading the Story…' })).toBeVisible();
        await expect(page.locator('[data-story-cover] img')).toBeVisible();
        await page.waitForTimeout(1200);
        expect(await page.evaluate(() => (window as unknown as { titleTops: number[] }).titleTops)).toHaveLength(1);

        const bar = page.locator('[data-story-bar]');
        await expect(bar).toHaveAttribute('data-story-bar', 'chips');
        for (const chip of [bar.getByRole('link', { name: 'Back to Stories' }), bar.getByRole('button', { name: 'More' })]) {
            const box = (await chip.boundingBox())!;
            expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        }
        await lineUp(page).evaluate((node) => node.scrollIntoView());
        await expect(bar).toHaveAttribute('data-story-bar', 'bar');
        await expect(bar).toContainText('The Salt Orchard');
        expect((await bar.boundingBox())!.y).toBe(0);
        expect((await bar.boundingBox())!.height).toBe(56);
    });

    test('a WebP, which may move, comes at 640 and stands still with reduced motion', async ({ page, request }) => {
        const { storyId } = await makeStory(request);
        await dress(page, storyId, () => ({}), { width: 600, height: 900, file: 'cover.webp' });
        await openPage(page, storyId);
        await expect(page.locator('[data-story-cover] img')).toHaveAttribute('src', /cover\.webp\?w=640$/);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(page.locator('[data-story-cover] canvas')).toHaveCount(1);
        await expect(page.locator('[data-story-cover] img')).toHaveCount(0);
        await expect.poll(() => page.locator('[data-story-cover] canvas').evaluate((node: HTMLCanvasElement) => node.width)).toBe(600);
    });
});

test('an empty Introduction leaves no gap and the Setting never stands in for it; a Character without a line shows the name only', async ({ page, request }) => {
    const { storyId, ids } = await makeStory(request, { introduction: '' });
    await request.patch(`/api/stories/${storyId}/characters/${ids[0]}`, { data: { introduction: '' } });
    await openPage(page, storyId);
    await expect(page.locator('[data-introduction]')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText('A drowned coast.');
    await expect(caption(page)).toHaveText('Ansel Reed');
});

test('a Story that does not load says why, with Try again; a failed Duplicate is said on the page, its menu closed', async ({ page, request }) => {
    const { storyId } = await makeStory(request);
    let broken = true;
    await page.route(`**/api/stories/${storyId}`, (route) => (broken ? route.fulfill({ status: 500, json: { error: { code: '500.000.000', message: 'Something broke.' } } }) : route.fallback()));
    await page.goto(`/stories/${storyId}/about`);
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't load this Story." })).toContainText('Something broke.');
    broken = false;
    await page.getByRole('button', { name: 'Try again' }).tap();
    await expect(page.getByRole('heading', { name: 'The Salt Orchard' })).toBeVisible();

    let answer: () => void = () => {};
    const held = new Promise<void>((done) => (answer = done));
    await page.route(`**/api/stories/${storyId}/duplicate`, async (route) => {
        await held;
        await route.fulfill({ status: 500, json: { error: { code: '500.000.000', message: 'The copy failed.' } } });
    });
    await (await openStoryMenu(page)).getByRole('button', { name: 'Duplicate' }).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Duplicating…')).toBeVisible();
    answer();
    await expect(page.getByRole('alert').filter({ hasText: 'The copy failed.' })).toBeVisible();

    await page.goto('/stories/99999999/about');
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't load this Story." })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to Stories' })).toBeVisible();
});

test.describe('on a wide screen', () => {
    test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false, isMobile: false });

    test('the whole cast stands together in full colour; the pointer or an arrow brings one forward, a click opens a dialog; Play is lit', async ({ page, request }) => {
        const { storyId } = await makeStory(request, { cast: 9 });
        await newChat(request, storyId);
        await dress(page, storyId, () => ({ emotions: ['joy'] }), { width: 600, height: 900 });
        await openPage(page, storyId);
        await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Play' })).toHaveAttribute('aria-current', 'page');
        const cover = (await page.locator('[data-story-cover]').boundingBox())!;
        expect([cover.width, cover.height]).toEqual([300, 450]);
        expect((await page.getByRole('heading', { level: 1 }).boundingBox())!.x).toBeGreaterThan(cover.x + cover.width);
        await expect(lineUp(page).locator('[data-figure] img')).toHaveCount(9);
        await expect(lineUp(page).locator('[data-figure][style*="brightness"]')).toHaveCount(0);

        await expect(caption(page)).toContainText('Ansel Reed');
        await lineUp(page).getByRole('button', { name: 'Edda Quill, open' }).hover();
        await expect(caption(page)).toContainText('Edda Quill');
        await inFront(page).focus();
        await page.keyboard.press('ArrowRight');
        await expect(caption(page)).toContainText('Fenn Osier');
        await lineUp(page).getByRole('button', { name: 'Greta Lomond, open' }).click();
        const view = page.getByRole('dialog', { name: 'Greta Lomond' });
        await expect(view).toBeVisible();
        expect((await view.boundingBox())!.width).toBeLessThan(1000);
        for (let i = 0; i < 5; i++) {
            await page.keyboard.press('Tab');
            expect(await view.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expect(view).toHaveCount(0);
        await expect(inFront(page)).toHaveAccessibleName('Greta Lomond, open');
        await fits(page);
    });
});

test("the editor's two Introductions save themselves, count, stop at their limits, and are optional", async ({ page, request }) => {
    const { storyId, ids } = await makeStory(request, { introduction: '' });
    await request.patch(`/api/stories/${storyId}/characters/${ids[0]}`, { data: { introduction: '' } });
    await page.goto(`/stories/${storyId}`);
    const story = page.getByRole('region', { name: 'Story', exact: true });
    const field = story.getByLabel('Introduction');
    await expect(story).toContainText("For the player, on the Story's page. The AI never reads it.");
    await expect(story).toContainText('0 of 600');
    await expect(story.getByRole('button', { name: 'Rewrite Introduction' })).toHaveCount(0);
    await field.fill('Two lines.\nFor you.');
    await expect(story).toContainText('19 of 600');
    await expect.poll(async () => (await (await request.get(`/api/stories/${storyId}`)).json()).introduction).toBe('Two lines.\nFor you.');
    await expect(field).toHaveAttribute('maxlength', '600');

    await page.getByRole('tab', { name: 'Characters' }).tap();
    const card = await openCard(page, 'Character 1');
    const line = card.getByLabel('Introduction');
    await line.focus();
    await page.keyboard.insertText('x'.repeat(200));
    await expect(line).toHaveValue('x'.repeat(140));
    await expect(card).toContainText('140 of 140');
    await expect.poll(async () => (await (await request.get(`/api/stories/${storyId}`)).json()).characters[0].introduction).toBe('x'.repeat(140));
    expect((await (await request.get(`/api/stories/${storyId}`)).json()).playable).toBe(true);
});

test.describe('Introduced as', () => {
    const CARD = 'Queen Oriel Vane';
    /** Everything of the page a reader or a screen reader can get at: the text, every attribute, the address, the title. */
    const everywhere = (page: Page) =>
        page.evaluate(() => {
            // Not Next's own data in its scripts, which nobody reads.
            const all = [...document.body.querySelectorAll('*')].filter((node) => !node.closest('script, style, nextjs-portal'));
            return [document.title, location.href, document.body.innerText, ...all.flatMap((node) => [...node.attributes].map((attribute) => attribute.value)), ...all.map((node) => (node.childElementCount === 0 ? (node.textContent ?? '') : ''))].join('\n');
        });
    const hidden = async (page: Page) => expect(await everywhere(page)).not.toMatch(/Oriel|Vane|Queen/);

    for (const [width, height] of [[390, 844], [1280, 900]] as const) {
        test(`the card's name is nowhere on the Story page at ${width}: caption, labels, initial, full screen, address, what is missing, an error`, async ({ page, request }) => {
            await page.setViewportSize({ width, height });
            const { storyId, ids } = await makeStory(request, { cast: 2 });
            const card = `/api/stories/${storyId}/characters/${ids[0]}`;
            expect((await request.patch(card, { data: { name: CARD, introducedAs: '  Wren  ' } })).ok()).toBe(true);
            await dress(page, storyId, (index) => ({ reference: index !== 0 }));
            await openPage(page, storyId);
            await expect(caption(page)).toContainText('Wren');
            await expect(lineUp(page).getByRole('button', { name: 'Wren, open' })).toHaveCount(1);
            await expect(lineUp(page).locator('[data-figure="initial"]').first()).toHaveText('W');
            await hidden(page);
            await lineUp(page).getByRole('button', { name: 'Wren, open' }).click();
            await expect(page.getByRole('dialog', { name: 'Wren' })).toBeVisible();
            await expect(page.locator('[data-person-picture="initial"]')).toHaveText('W');
            await expect(page).toHaveURL(new RegExp(`character=${ids[0]}$`));
            await hidden(page);
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toHaveCount(0);

            // It became a Draft since the page came: the API's refusal names the card.
            await request.patch(card, { data: { voice: '' } });
            await page.waitForTimeout(600);
            await foot(page).getByRole('button', { name: 'Start the Story' }).click();
            await expect(foot(page).getByRole('alert')).toContainText('Wren: Voice');
            await hidden(page);
            await openPage(page, storyId);
            await expect(foot(page)).toContainText('Fill in: Wren: Voice');
            await hidden(page);

            // Empty again: the card's name.
            await request.patch(card, { data: { introducedAs: '' } });
            await openPage(page, storyId);
            await expect(caption(page)).toContainText(CARD);
            await expect(foot(page)).toContainText(`Fill in: ${CARD}: Voice`);
        });
    }

    test("the editor's field saves itself, stops at 80 and can be cleared; the editor, the Chat and the Map keep the card's name", async ({ page, request }) => {
        const { storyId, ids } = await makeStory(request, { cast: 2 });
        await request.patch(`/api/stories/${storyId}/characters/${ids[0]}`, { data: { name: CARD } });
        const kept = async () => (await (await request.get(`/api/stories/${storyId}`)).json()).characters[0].introducedAs as string;
        await page.goto(`/stories/${storyId}`);
        await page.getByRole('tab', { name: 'Characters' }).tap();
        const card = await openCard(page, 'Character 1');
        const field = card.getByLabel('Introduced as');
        await expect(field).toHaveAccessibleDescription('The name on the Story page. Leave empty to use their Name.');
        const labels = await card.locator('label').allTextContents();
        expect(labels.indexOf('Introduced as')).toBe(labels.indexOf('Introduction') + 1);
        await field.focus();
        await page.keyboard.insertText('w'.repeat(100));
        await expect(field).toHaveValue('w'.repeat(80));
        await expect.poll(kept).toBe('w'.repeat(80));
        // The API trims; what is being typed stays.
        await field.fill('Wren ');
        await expect.poll(kept).toBe('Wren');
        await expect(field).toHaveValue('Wren ');
        await expect(card).toContainText(CARD);
        await fits(page);

        const chatId = await newChat(request, storyId);
        await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { hideUnmet: false } });
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        const ways = await openMoreWays(page);
        await expect(ways.getByRole('group', { name: 'Who speaks next' })).toContainText('Queen');
        await expect(ways).not.toContainText('Wren');
        // The Judge writes the Place in play; here it is laid into the Chat's answer.
        await request.post(`/api/stories/${storyId}/places`, { data: { name: 'The jetty', looks: 'Wet planks.' } });
        await page.route(`**/api/stories/${storyId}/chats/${chatId}`, async (route) => {
            if (route.request().method() !== 'GET') return route.fallback();
            const answer = await route.fetch();
            await route.fulfill({ response: answer, json: { ...(await answer.json()), place: 'The jetty', sittingOut: [], hideUnmet: false } });
        });
        await page.goto(`/stories/${storyId}/map?chat=${chatId}`);
        await expect(page.getByRole('list', { name: 'In the story here' }).getByRole('button', { name: CARD })).toBeVisible();
        await expect(page.locator('body')).not.toContainText('Wren');

        await page.goto(`/stories/${storyId}`);
        await page.getByRole('tab', { name: 'Characters' }).tap();
        const again = await openCard(page, 'Character 1');
        await expect(again.getByLabel('Introduced as')).toHaveValue('Wren');
        await again.getByLabel('Introduced as').fill('');
        await expect.poll(kept).toBe('');
    });
});

for (const [width, height] of [[1280, 900], [390, 844]] as const) {
    test.describe(`slow pictures at ${width}`, () => {
        test.use({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: width < 1000, isMobile: width < 1000 });

        test('the front one stands there first, everyone else follows, and none is asked for twice however the pointer moves', async ({ page, request }) => {
            const { storyId } = await makeStory(request, { cast: 9 });
            await dress(page, storyId, () => ({}));
            const asked: string[] = [];
            let lost = false;
            await page.route('**/api/images/made/*-cut.png*', async (route) => {
                const url = new URL(route.request().url());
                asked.push(url.pathname.split('/').pop() + url.search);
                // One of them does not come the first time.
                if (url.pathname.endsWith('/1-cut.png') && !lost) {
                    lost = true;
                    return route.abort();
                }
                await new Promise((done) => setTimeout(done, 700));
                await route.fallback();
            });
            await page.addInitScript(() => {
                const order: number[] = [];
                (window as unknown as { order: number[] }).order = order;
                const look = () => {
                    document.querySelectorAll('[data-figure]').forEach((figure, index) => {
                        if (!order.includes(index) && figure.querySelector('img')) order.push(index);
                    });
                    requestAnimationFrame(look);
                };
                look();
            });
            await openPage(page, storyId);
            const figures = lineUp(page).locator('[data-figure]');
            await expect(figures).toHaveCount(9);
            if (width > 1000) {
                const names = lineUp(page).getByRole('button');
                for (const index of [4, 8, 2, 6, 0, 7, 4]) await names.nth(index).hover();
            }
            await expect(lineUp(page).locator('[data-figure] img')).toHaveCount(width > 1000 ? 9 : 3);
            // Nobody turns into an initial for one load that failed.
            await expect(lineUp(page).locator('[data-figure="initial"]')).toHaveCount(0);
            expect((await page.evaluate(() => (window as unknown as { order: number[] }).order))[0]).toBe(0);
            await page.waitForTimeout(1600);
            const once = asked.filter((one) => !one.startsWith('1-cut'));
            expect(once.sort()).toEqual([...new Set(once)].sort());
            // The one in front is there sharp.
            await expect(figures.nth(width > 1000 ? 4 : 0).locator('img')).toHaveAttribute('src', /w=1280$/);
        });
    });
}

test('a picture that fails: full screen shows the initial, as the stage does; a face that fails changes neither the picture, the label nor the ring', async ({ page, request }) => {
    const { storyId } = await makeStory(request, { cast: 2 });
    await dress(page, storyId, () => ({ emotions: ['joy', 'anger'] }));
    await page.route(/\/api\/images\/made\/(0-cut|1-anger-cut)\.png/, (route) => route.fulfill({ status: 404, body: '' }));
    await openPage(page, storyId);
    await expect(lineUp(page).locator('[data-figure]').first()).toHaveAttribute('data-figure', 'initial');
    await inFront(page).tap();
    const view = page.getByRole('dialog', { name: 'Ansel Reed' });
    await expect(view.locator('[data-person-picture="initial"]')).toHaveText('A');
    await expect(view.locator('[data-feeling]')).toHaveText('As usual');
    // A face that does come takes its place, and "As usual" is the initial again.
    await view.getByRole('button', { name: 'Happy' }).tap();
    await expect(view.locator('[data-shown-picture]')).toHaveAttribute('src', /0-joy-cut/);
    await expect(view.locator('[data-feeling]')).toHaveText('Happy');
    await view.getByRole('button', { name: 'As usual' }).tap();
    await expect(view.locator('[data-person-picture="initial"]')).toHaveText('A');
    await page.keyboard.press('ArrowRight');

    const next = page.getByRole('dialog', { name: 'Brisa Tolland' });
    await expect(next.locator('[data-shown-picture]')).toHaveAttribute('src', /1-cut/);
    const labels = await next.locator('[data-feeling]').evaluate((node) => {
        const seen = new Set([node.textContent]);
        new MutationObserver(() => seen.add(node.textContent)).observe(node, { childList: true, characterData: true, subtree: true });
        (window as unknown as { labels: Set<string | null> }).labels = seen;
    });
    expect(labels).toBeUndefined();
    const angry = next.getByRole('button', { name: 'Angry' });
    await angry.tap();
    await expect(page.locator('[aria-live="polite"]').filter({ hasText: "That picture didn't load." })).toHaveCount(1);
    await expect(next.locator('[data-shown-picture]')).toHaveAttribute('src', /1-cut/);
    await expect(angry).toHaveAttribute('aria-pressed', 'false');
    await expect(next.getByRole('button', { name: 'As usual' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => [...(window as unknown as { labels: Set<string | null> }).labels])).toEqual(['As usual']);
});

test('one whose Expressions alone are cut out stands as the proud one, else the joy one, not in an arch; full screen "As usual" is still their own picture', async ({ page, request }) => {
    const { storyId } = await makeStory(request, { cast: 6 });
    await dress(page, storyId, (index) => ({ cutout: index === 5, emotions: index === 4 ? ['anger'] : index === 1 ? ['joy', 'anger'] : ['joy', 'anger', 'proud'] }));
    await openPage(page, storyId);
    const figures = lineUp(page).locator('[data-figure]');
    // The fifth has neither: the arch stays.
    await expect.poll(() => figures.evaluateAll((all) => all.map((one) => one.getAttribute('data-figure')))).toEqual(['figure', 'figure', 'figure', 'figure', 'arch', 'figure']);
    await expect(figures.first().locator('img')).toHaveAttribute('src', /0-proud-cut\.png\?w=1280$/);
    await expect(figures.nth(1).locator('img')).toHaveAttribute('src', /1-joy-cut\.png/);
    await inFront(page).tap();
    const view = page.getByRole('dialog', { name: 'Ansel Reed' });
    await expect(view.locator('[data-shown-picture]')).toHaveAttribute('src', /made\/0\.png\?w=1280$/);
    await expect(view.locator('[data-feeling]')).toHaveText('As usual');
});

test('Home opens where it was left: by Back on the Story page, after a Chat too, and by the browser; from the Play tab it opens at its top', async ({ page, request }) => {
    const titles = Array.from({ length: 9 }, (_, index) => `Harbour ${index + 1}`);
    const ids: number[] = [];
    for (const title of titles) ids.push((await makeStory(request, { title, introduction: '' })).storyId);
    await newChat(request, ids[0]);
    const at = () => page.evaluate(() => Math.round(window.scrollY));
    const leave = async (which: number) => {
        const card = page.getByRole('list', { name: 'Stories' }).getByRole('link', { name: new RegExp(`Harbour ${which}\\b`) });
        await page.goto('/');
        await card.evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 200));
        const place = await at();
        expect(place).toBeGreaterThan(300);
        await page.waitForTimeout(100);
        await card.tap();
        await expect(page).toHaveURL(`/stories/${ids[which - 1]}/about`);
        await expect(foot(page)).toBeVisible();
        expect(await at()).toBe(0);
        return place;
    };
    let place = await leave(2);
    await page.getByRole('link', { name: 'Back to Stories' }).tap();
    await expect(page.getByRole('list', { name: 'Stories' })).toBeVisible();
    await expect.poll(at).toBe(place);

    place = await leave(3);
    await foot(page).getByRole('button', { name: 'Start the Story' }).tap();
    await page.getByRole('link', { name: 'Back to the Story' }).tap();
    await page.getByRole('link', { name: 'Back to Stories' }).tap();
    await expect(page.getByRole('region', { name: 'Last played' })).toContainText('Harbour 3');
    await expect.poll(at).toBe(place);

    place = await leave(5);
    await page.goBack();
    await expect(page.getByRole('list', { name: 'Stories' })).toBeVisible();
    await expect.poll(at).toBe(place);

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Me' }).tap();
    await expect(page.getByRole('heading', { name: 'Me', level: 1 })).toBeVisible();
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Play' }).tap();
    await expect(page.getByRole('list', { name: 'Stories' })).toBeVisible();
    expect(await at()).toBe(0);
});

test('credit is low: the warning waits at the end of the Story page, never over the cast or the buttons', async ({ page, request }) => {
    const pool = (remainingUsd: number, lowCredit: boolean) => ({ spentUsd: 7, calls: 1, byKind: [], remainingUsd, capUsd: 8, lowCreditPercent: 20, lowCredit });
    await page.route('**/api/usage', async (route) => {
        const answer = await (await route.fetch()).json();
        await route.fulfill({ json: { ...answer, pools: { ...answer.pools, text: { ...answer.pools.text, ...pool(1, true) } } } });
    });
    const { storyId } = await makeStory(request, { cast: 6 });
    await dress(page, storyId, () => ({}), { width: 600, height: 900 });
    for (const [width, height] of [[390, 844], [1280, 900]]) {
        await page.setViewportSize({ width, height });
        await openPage(page, storyId);
        const warning = page.getByText(/^Text credit is low/);
        await expect(warning).toHaveCount(1);
        await lineUp(page).evaluate((node) => node.scrollIntoView({ block: 'center' }));
        const [line, cast] = [(await warning.boundingBox())!, (await lineUp(page).boundingBox())!];
        expect(line.y).toBeGreaterThanOrEqual(cast.y + cast.height);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(warning).toBeInViewport({ ratio: 1 });
        if (width < 1000) {
            const end = (await warning.boundingBox())!;
            expect(end.y + end.height).toBeLessThanOrEqual((await foot(page).boundingBox())!.y);
        }
    }
});

test('below 360 the credit line is one line; from 1024 the ⋯ menu opens under its button, and Escape or a click beside it closes it', async ({ page, request }) => {
    const { storyId } = await makeStory(request);
    await page.setViewportSize({ width: 320, height: 568 });
    await openPage(page, storyId);
    const line = foot(page).locator('p');
    expect((await line.boundingBox())!.height).toBeLessThanOrEqual(22);
    expect(await line.innerText()).toBe('Each reply uses a little credit.');
    await page.setViewportSize({ width: 360, height: 740 });
    expect(await line.innerText()).toBe('Starts from the Opening. Each reply uses a little credit.');

    await page.setViewportSize({ width: 1280, height: 900 });
    const button = page.getByRole('main').getByRole('button', { name: 'More', exact: true });
    const menu = await openStoryMenu(page);
    const [under, over] = [(await menu.boundingBox())!, (await button.boundingBox())!];
    expect(under.y - (over.y + over.height)).toBeGreaterThanOrEqual(0);
    expect(under.y - (over.y + over.height)).toBeLessThanOrEqual(12);
    expect(Math.abs(under.x + under.width - (over.x + over.width))).toBeLessThanOrEqual(1);
    for (const name of ['Edit Story', 'Map']) await expect(menu.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Duplicate' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
    await openStoryMenu(page);
    await page.mouse.click(20, 700);
    await expect(menu).toHaveCount(0);
});
