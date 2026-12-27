import { APIRequestContext, expect, Page, test } from '@playwright/test';

// After a reply the page asks the small `/progress`, not the whole Chat (.scratch/speed/issues/02-after-a-reply.md).
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';

/** The test's own Story, taken away after it: other files count what Home lists. */
let made: number | null = null;

async function makeChat(request: APIRequestContext) {
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Lighthouse' } })).json()).id as number;
    made = storyId;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse.', opening: 'The lamp went out.\n\n@Mira: Boots off.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    return { storyId, chatId, api: `/api/stories/${storyId}/chats/${chatId}` };
}

async function script(request: APIRequestContext, judgeMs: number, memoryMs: number) {
    await request.delete(FAKE);
    await request.post(`${FAKE}/text`, { data: { kind: 'turn', replies: [{ text: '@Mira: Under the stairs.', model: 'glm-5.3' }] } });
    await request.post(`${FAKE}/text`, { data: { kind: 'judge', replies: [{ text: '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false}}', model: 'glm-5.3', delayMs: judgeMs }] } });
    const added = JSON.stringify({ operations: [{ op: 'add', text: 'The oil is under the stairs.', importance: 3, known_by: ['Mira'] }] });
    await request.post(`${FAKE}/text`, { data: { kind: 'memory_extraction', replies: [{ text: added, model: 'glm-5.3', delayMs: memoryMs }] } });
}

/** What the page reads from now on: the whole Chat, or the small question. */
function readsOf(page: Page, api: string) {
    const reads: { what: 'chat' | 'progress'; at: number }[] = [];
    page.on('request', (sent) => {
        if (sent.method() !== 'GET') return;
        const { pathname } = new URL(sent.url());
        if (pathname === api) reads.push({ what: 'chat', at: Date.now() });
        else if (pathname === `${api}/progress`) reads.push({ what: 'progress', at: Date.now() });
    });
    return { of: (what: 'chat' | 'progress') => reads.filter((read) => read.what === what) };
}

async function say(page: Page) {
    const composer = page.getByRole('form', { name: 'Composer' });
    await composer.getByRole('textbox', { name: 'Write as Ash' }).fill('Is the oil gone?');
    await composer.getByRole('button', { name: 'Send' }).tap();
    await expect(page.getByRole('article', { name: 'AI reply' }).last()).toContainText('Under the stairs.');
}

async function setHidden(page: Page, hidden: boolean) {
    await page.evaluate((value) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (value ? 'hidden' : 'visible') });
        document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
}

const settled = async (request: APIRequestContext, api: string) => (await (await request.get(`${api}/progress`)).json()).working === false;

test.afterEach(async ({ request }) => {
    await request.delete(FAKE);
    if (made !== null) await request.delete(`/api/stories/${made}`);
    made = null;
});

test('the whole Chat is read only as a part of the work ends, three times at most, and then nothing is asked', async ({ page, request }) => {
    const { storyId, chatId, api } = await makeChat(request);
    await script(request, 4_000, 3_000);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
    const reads = readsOf(page, api);
    await say(page);
    // As soon as the Memory is there it is told, as before.
    await expect(page.getByText('The oil is under the stairs.')).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => settled(request, api)).toBe(true);
    await page.waitForTimeout(2_500);
    const [whole, small] = [reads.of('chat').length, reads.of('progress').length];
    expect(whole).toBeGreaterThanOrEqual(1);
    expect(whole).toBeLessThanOrEqual(3);
    expect(small).toBeGreaterThanOrEqual(3);
    await page.waitForTimeout(3_000);
    expect([reads.of('chat').length, reads.of('progress').length]).toEqual([whole, small]);
});

test('out of sight nothing is asked; seen again, at once', async ({ page, request }) => {
    const { storyId, chatId, api } = await makeChat(request);
    await script(request, 5_000, 0);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
    const reads = readsOf(page, api);
    await say(page);
    await expect.poll(() => reads.of('progress').length).toBeGreaterThan(0);
    await setHidden(page, true);
    await page.waitForTimeout(300);
    const before = [reads.of('chat').length, reads.of('progress').length];
    await expect.poll(() => settled(request, api), { timeout: 15_000 }).toBe(true);
    expect([reads.of('chat').length, reads.of('progress').length]).toEqual(before);
    const back = Date.now();
    await setHidden(page, false);
    await expect.poll(() => reads.of('chat').length).toBe(before[0] + 1);
    expect(reads.of('progress').at(-1)!.at - back).toBeLessThan(500);
    await expect(page.getByText('The oil is under the stairs.')).toBeVisible();
});

test('a question that fails, or is never answered, is asked again, and the page says nothing', async ({ page, request }) => {
    const { storyId, chatId, api } = await makeChat(request);
    await script(request, 3_000, 0);
    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await expect(page.getByRole('form', { name: 'Composer' })).toBeVisible();
    let asked = 0;
    await page.route(`**${api}/progress`, async (route) => {
        asked += 1;
        if (asked === 1) return route.abort('internetdisconnected');
        // The network goes silent.
        if (asked === 2) return;
        await route.fallback();
    });
    await say(page);
    await expect(page.getByText('The oil is under the stairs.')).toBeVisible({ timeout: 25_000 });
    expect(asked).toBeGreaterThanOrEqual(3);
    await expect(page.getByText('No connection.')).toHaveCount(0);
});
