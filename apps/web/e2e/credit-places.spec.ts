import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';

import { campChat } from './harness/camp';
import { openMoreWays } from './harness/composer';
import { closeDoor, openDoorPage } from './harness/door';
import { openCard } from './harness/editor';

// The credit warning stands where the credit is spent (.scratch/ink-look/issues/04-look-chat-web.md, point 3):
// each place with the pool low, used up and fine. Home, Me and Settings have the mark on Me alone.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const made: number[] = [];

test.afterEach(async ({ page, request }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    while (made.length > 0) await request.delete(`/api/stories/${made.pop()}`);
    await request.delete(FAKE);
});

const STATES = ['low', 'used up', 'fine'] as const;
type State = (typeof STATES)[number];
const LEFT: Record<State, number> = { low: 1, 'used up': 0, fine: 6 };

/** Lays the state of one pool into the API's own answer; the other is fine. The Chat says it too, as the API does. */
async function credit(page: Page, pool: 'text' | 'image', state: State) {
    await page.unrouteAll({ behavior: 'wait' });
    await page.route('**/api/usage', async (route) => {
        const usage = await (await route.fetch()).json();
        for (const one of ['text', 'image'] as const) {
            const remainingUsd = one === pool ? LEFT[state] : 6;
            usage.pools[one] = { ...usage.pools[one], capUsd: 8, remainingUsd, lowCredit: remainingUsd < 2, weeklyAllowance: null };
        }
        await route.fulfill({ json: usage });
    });
    await page.route(/\/api\/stories\/\d+\/chats\/\d+$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const chat = await (await route.fetch()).json();
        await route.fulfill({ json: { ...chat, [pool === 'text' ? 'textCreditOut' : 'imageCreditOut']: state === 'used up' } });
    });
}

const PICTURE: Record<State, string | null> = { low: 'Picture and voice credit is low: $1.00 of $8.00 left.', 'used up': 'Picture and voice credit is used up.', fine: null };
const TEXT: Record<State, string | null> = { low: 'Text credit is low: $1.00 of $8.00 left.', 'used up': 'Text credit is used up, so you can read but not send.', fine: null };

/** The one band in a place says the line, whole on the screen, or is not there. */
async function says(place: Locator, line: string | null) {
    const band = place.locator('[data-band="credit"]');
    if (line === null) return expect(band).toHaveCount(0);
    await expect(band).toHaveCount(1);
    await expect(band.locator('p')).toHaveText(line);
    const box = (await band.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(place.page().viewportSize()!.width);
}

/** The usage has been read: what is not said then is not said at all. */
const opened = async (page: Page, path: string) => {
    const usage = page.waitForResponse('**/api/usage');
    await page.goto(path);
    await usage;
};

async function camp(page: Page, request: APIRequestContext) {
    const chat = await campChat(page, request);
    made.push(chat.storyId);
    return { ...chat, url: `/stories/${chat.storyId}/chats/${chat.chatId}` };
}

for (const state of STATES) {
    test(`picture and voice credit ${state}: in the Chat, at Dictate, Read aloud, the Snapshot sheet and the door`, async ({ page, request }) => {
        const { url } = await camp(page, request);
        await credit(page, 'image', state);
        // Its audio is not on the disk, so a used-up pool refuses it.
        if (state === 'used up') await page.route('**/speech/*', (route) => route.fulfill({ status: 402, json: { error: { code: '402.001.004', message: 'Out of credit.' } } }));
        await opened(page, url);
        const foot = page.locator('footer');
        await says(foot, null);

        const ways = await openMoreWays(page);
        await expect(ways.locator('[data-way="dictate"]')).toContainText(
            { low: `Speak instead of typing. ${PICTURE.low}`, 'used up': 'Venice credit is used up', fine: 'Speak instead of typing. Uses credit' }[state],
        );
        await page.keyboard.press('Escape');
        await expect(ways).toHaveCount(0);

        await page.getByRole('group', { name: 'Message actions' }).getByRole('button', { name: 'Read aloud' }).tap();
        if (state === 'used up') await expect(page.getByRole('group', { name: 'Reading aloud' }).getByRole('alert')).toContainText('Out of Venice credit');
        // Used up, the reading says it itself.
        await says(foot, state === 'low' ? PICTURE.low : null);
        if (state === 'low') {
            const band = (await foot.locator('[data-band="credit"]').boundingBox())!;
            expect(band.y + band.height).toBeLessThanOrEqual((await foot.getByRole('textbox').boundingBox())!.y);
            await foot.getByRole('button', { name: 'Hide the credit warning' }).tap();
            await says(foot, null);
        }

        const door = await openDoorPage(page, 'This Chat');
        await says(door, PICTURE[state]);
        await closeDoor(page);
        await says(await openDoorPage(page, 'What runs by itself'), PICTURE[state]);
        await closeDoor(page);

        await page.getByRole('group', { name: 'Message actions' }).getByRole('button', { name: 'Snapshot' }).tap();
        const sheet = page.getByRole('dialog').filter({ hasText: 'Snapshot' });
        if (state === 'used up') await expect(sheet).toContainText('Snapshots are off: image credit is used up. Play goes on.');
        else {
            await request.post(`${FAKE}/text`, { data: { kind: 'snapshot_prompt', replies: [JSON.stringify({ in_frame: ['Nara'], scene: 'Nara by the fire.' })] } });
            await sheet.getByRole('button', { name: 'Write the prompt' }).tap();
            await expect(sheet.getByRole('button', { name: /^Draw Snapshot/ })).toBeVisible();
            await says(sheet, PICTURE[state]);
        }
    });

    test(`picture and voice credit ${state}: in the Story editor and on Personas`, async ({ page, request }) => {
        const { storyId } = await camp(page, request);
        await credit(page, 'image', state);
        await opened(page, `/stories/${storyId}?tab=characters`);
        await says(page.getByRole('region', { name: 'Characters', exact: true }), PICTURE[state]);
        await opened(page, `/stories/${storyId}?tab=role`);
        await expect(page.getByRole('region', { name: 'Role picture' })).toBeVisible();
        await says(page.locator('#editor-panel'), PICTURE[state]);
        await opened(page, `/stories/${storyId}?tab=style`);
        await says(await openCard(page, 'Places'), PICTURE[state]);
        await opened(page, `/stories/${storyId}`);
        await says(page.locator('#editor-panel'), null);
        await page.getByRole('button', { name: 'Add a Cover' }).tap();
        await says(page.getByRole('dialog', { name: 'Cover' }), PICTURE[state]);
        await opened(page, '/personas');
        await says(page.getByRole('main'), PICTURE[state]);
    });

    test(`text credit ${state}: on Make and on the Story page, with New Chat and with Start`, async ({ page, request }) => {
        const { storyId, chatId } = await camp(page, request);
        await credit(page, 'text', state);
        await opened(page, '/make');
        await says(page.getByRole('region', { name: 'New Story' }), TEXT[state]);
        const foot = page.locator('[data-story-foot]');
        await opened(page, `/stories/${storyId}/about`);
        await expect(foot.getByRole('button', { name: 'New Chat' })).toBeVisible();
        await says(foot, TEXT[state]);
        await request.delete(`/api/stories/${storyId}/chats/${chatId}`);
        await opened(page, `/stories/${storyId}/about`);
        await expect(foot.getByRole('button', { name: 'Start the Story' })).toBeInViewport();
        await says(foot, TEXT[state]);
        // Low, it may be put away; used up it stays.
        const hide = foot.getByRole('button', { name: 'Hide the credit warning' });
        await expect(hide).toHaveCount(state === 'low' ? 1 : 0);
        if (state === 'low') {
            await hide.tap();
            await says(foot, null);
            await opened(page, '/make');
            await expect(page.getByRole('button', { name: 'Draft from idea' })).toBeVisible();
            await says(page.getByRole('main'), null);
        }
    });

    test(`picture and text credit ${state}: Home, Me and Settings have no band, and the mark on Me goes by the credit`, async ({ page }) => {
        for (const pool of ['image', 'text'] as const) {
            await credit(page, pool, state);
            for (const path of ['/', '/me', '/settings']) {
                await opened(page, path);
                await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Me/ })).toHaveAccessibleName(state === 'fine' ? 'Me' : `Me, credit is ${state}`);
                await says(page.locator('body'), null);
            }
        }
    });
}
