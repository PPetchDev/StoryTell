import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { book, door, tapsAreTaken } from './harness/door';

// What covers the page keeps the layer it came in on (the owner's phone, 2026-12-28): given up as the entrance ends,
// it is drawn anew, and for a frame the bright page showed through the dimming and the sheet's own ground.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

let storyId: number | null = null;

async function makeChat(request: APIRequestContext): Promise<string> {
    storyId = (await (await request.post('/api/stories', { data: { title: 'The Lighthouse' } })).json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lighthouse.', opening: 'The lamp went out.\n\n@Mira: Boots off.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    return `/stories/${storyId}/chats/${chatId}`;
}

test.afterEach(async ({ request }) => {
    if (storyId !== null) await request.delete(`/api/stories/${storyId}`);
    storyId = null;
});

interface Layer {
    layerId: string;
    width: number;
    height: number;
    drawsContent: boolean;
}

/** The layers the browser draws, as they are now. */
async function watchLayers(page: Page): Promise<() => Layer[]> {
    const client = await page.context().newCDPSession(page);
    let layers: Layer[] = [];
    client.on('LayerTree.layerTreeDidChange', (event) => {
        if (event.layers) layers = event.layers;
    });
    await client.send('DOM.enable');
    await client.send('LayerTree.enable');
    return () => layers;
}

const sizes = (layers: Layer[]) => new Map(layers.filter((layer) => layer.drawsContent).map((layer) => [layer.layerId, `${layer.width}x${layer.height}`]));

/** What `open` puts over the page has layers of its own, and once it stands they are the same, and the page's too. */
async function expectKept(page: Page, now: () => Layer[], open: () => Promise<void>): Promise<void> {
    await page.waitForTimeout(400);
    const before = sizes(now());
    await open();
    await page.waitForTimeout(700);
    const during = sizes(now());
    expect([...during.keys()].filter((id) => !before.has(id)).length, 'it comes in on layers of its own').toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((one) => one.playState === 'running' && one.effect!.getComputedTiming().iterations === 1).length)).toBe(0);
    await page.waitForTimeout(400);
    const after = sizes(now());
    for (const [id, size] of during) expect(after.get(id), `layer ${id}, ${size}`).toBe(size);
}

test('what covers the page keeps its layers as its entrance ends', async ({ page, request }) => {
    await page.goto(await makeChat(request));
    await expect(book(page)).toBeVisible();
    // Long enough to look at it on the way.
    await page.addStyleTag({ content: '*, *::before, *::after { animation-duration: 1.5s !important; }' });
    const layers = await watchLayers(page);
    await expectKept(page, layers, async () => {
        await book(page).click();
        await expect(door(page)).toBeVisible();
    });
    // From one page of it to another.
    await tapsAreTaken(page);
    await expectKept(page, layers, () => door(page).getByRole('button', { name: /^This Chat/ }).click());
    // A question over it.
    await tapsAreTaken(page);
    await expectKept(page, layers, async () => {
        await page.locator('[data-door-row]').filter({ hasText: /^Reset Chat/ }).click();
        await expect(page.getByRole('alertdialog')).toBeVisible();
    });
});
