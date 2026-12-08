import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { openCard } from './harness/editor';

// The Story editor revamp (brief 2026-12-08-story-editor): the Assistant has its word, every tab opens
// with one line, closed cards are one row with arrows only, Remove sits at the foot of the opened card,
// the Style tab has four headings, and the AI buttons say they use text credit.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const INTRO = {
    Story: 'The name, the world, and how every Chat begins.',
    Style: 'How the story is told: voice, pace, length, pictures and sound.',
    Role: 'Who you play in this Story. In a Chat you can wear a Persona instead.',
    Characters: 'Everyone else in the Story. The AI plays them. A Story needs at least one.',
    Bonds: 'Where the Characters stand with each other, and with you, when a Chat starts.',
    Scenes: 'Optional. The stages the plot moves through, one after another. Without Scenes the story unfolds freely.',
    Lore: 'Optional. Notes about your world: places, peoples, customs, things. Each reaches the story only when its name or a keyword comes up, so the Setting can stay short.',
};

async function createStory(request: APIRequestContext, names: string[]): Promise<number> {
    const created = await request.post('/api/stories', { data: { title: 'The Market' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A grassland market.', opening: 'Dust and bells.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Petch', description: 'A traveller.' } });
    for (const name of names) {
        await request.post(`/api/stories/${storyId}/characters`, {
            data: { name, appearance: 'Tall.', personality: 'Guarded.', voice: 'Short sentences.' },
        });
    }
    await request.post(`/api/stories/${storyId}/scenes`, { data: { name: 'Arrival', situation: 'Dust.', moveOnCondition: 'Once they meet.' } });
    await request.post(`/api/stories/${storyId}/scenes`, { data: { name: 'Haggling', situation: 'Bells.', moveOnCondition: '' } });
    return storyId;
}

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const width of [320, 390]) {
    test(`the header names the Assistant, every tab opens with its line, and nothing scrolls sideways, at ${width}px`, async ({ page, request }) => {
        await page.setViewportSize({ width, height: 844 });
        const storyId = await createStory(request, ['Mira']);
        try {
            await page.goto(`/stories/${storyId}`);
            const assistant = page.getByRole('button', { name: 'Assistant' });
            await expect(assistant).toContainText('Assistant');
            const box = (await assistant.boundingBox())!;
            expect(box.width).toBeGreaterThanOrEqual(44);
            expect(box.height).toBeGreaterThanOrEqual(44);
            const play = (await page.getByRole('button', { name: 'Play', exact: true }).boundingBox())!;
            expect(play.x + play.width).toBeLessThanOrEqual(width);

            for (const [tab, line] of Object.entries(INTRO)) {
                await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
                await expect(page.getByText(line, { exact: true })).toHaveCount(1);
                expect(await noSideways(page)).toBe(true);
            }
        } finally {
            await request.delete(`/api/stories/${storyId}`);
        }
    });
}

test('a Characters tab with none says the short line and keeps its empty note', async ({ page, request }) => {
    const storyId = await createStory(request, []);
    try {
        await page.goto(`/stories/${storyId}?tab=characters`);
        await expect(page.getByText('Everyone else in the Story. The AI plays them.', { exact: true })).toBeVisible();
        await expect(page.getByText('No Characters yet. A Story needs at least one.')).toBeVisible();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('a closed Character card is one short row with two arrows and no Remove; Remove is at the foot of the opened card', async ({ page, request }) => {
    const storyId = await createStory(request, ['Mira', 'Kai', 'Noor', 'Sol', 'Ravi', 'Tess']);
    try {
        await page.goto(`/stories/${storyId}?tab=characters`);
        const mira = page.getByRole('region', { name: 'Character 1', exact: true });
        const row = (await mira.boundingBox())!;
        expect(row.height).toBeGreaterThanOrEqual(56);
        expect(row.height).toBeLessThanOrEqual(72);
        for (const label of ['Move Mira up', 'Move Mira down']) {
            const arrow = (await mira.getByRole('button', { name: label }).boundingBox())!;
            expect(arrow.width).toBeGreaterThanOrEqual(44);
            expect(arrow.height).toBeGreaterThanOrEqual(44);
            await expect(mira.getByRole('button', { name: label })).toHaveAttribute('title', label);
        }
        await expect(mira.getByRole('button', { name: 'Remove Character 1' })).toBeHidden();

        await openCard(page, 'Character 1');
        const remove = mira.getByRole('button', { name: 'Remove Character 1' });
        await expect(remove).toBeVisible();
        await expect(remove).toHaveText('Remove Character');
        const foot = (await remove.boundingBox())!;
        const card = (await mira.boundingBox())!;
        expect(foot.height).toBeGreaterThanOrEqual(44);
        expect(foot.y + foot.height).toBeGreaterThan(card.y + card.height - 80);
        // Same confirm as before.
        await remove.tap();
        await expect(mira.getByRole('group', { name: 'Remove Mira?' })).toBeVisible();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('Scene and Lore cards fold the same way: Remove Scene / Remove Lore entry in the opened card', async ({ page, request }) => {
    const storyId = await createStory(request, ['Mira']);
    await request.post(`/api/stories/${storyId}/lore`, { data: { name: 'Tents', keywords: ['yurt'], text: 'Round felt tents.' } });
    try {
        await page.goto(`/stories/${storyId}?tab=scenes`);
        const scene = page.getByRole('region', { name: 'Scene 1', exact: true });
        await expect(scene.getByRole('button', { name: 'Remove Scene 1' })).toBeHidden();
        await expect(scene.getByRole('button', { name: 'Move Arrival down' })).toBeVisible();
        await openCard(page, 'Scene 1');
        await expect(scene.getByRole('button', { name: 'Remove Scene 1' })).toHaveText('Remove Scene');

        await page.getByRole('tab', { name: /^Lore/ }).click();
        const lore = await openCard(page, 'Lore 1');
        await expect(lore.getByRole('button', { name: 'Remove Lore 1' })).toHaveText('Remove Lore entry');
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('the Style tab has four headings above their fields, in the same order', async ({ page, request }) => {
    const storyId = await createStory(request, ['Mira']);
    try {
        await page.goto(`/stories/${storyId}?tab=style`);
        const card = page.getByRole('region', { name: 'Style', exact: true });
        await expect(card).toBeVisible();
        const headings = await card.getByRole('heading', { level: 2 }).allTextContents();
        expect(headings).toEqual(['How it is told', 'Pictures', 'Sound', 'Chat look']);
        const order = await card.evaluate((el) =>
            [...el.querySelectorAll('h2, [id$="-label"]')].map((node) => node.textContent?.trim()).filter(Boolean),
        );
        const flat = order.join('|');
        expect(flat.indexOf('How it is told')).toBeLessThan(flat.indexOf('Point of view'));
        expect(flat.indexOf('Difficulty')).toBeLessThan(flat.indexOf('Pictures'));
        expect(flat.indexOf('Image style')).toBeLessThan(flat.indexOf('Sound'));
        expect(flat.indexOf('Read aloud in')).toBeLessThan(flat.indexOf('Chat look'));
        expect(flat.indexOf('Chat look')).toBeLessThan(flat.indexOf('Chat backdrop'));
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('Rewrite and the Assistant say they use text credit', async ({ page, request }) => {
    const storyId = await createStory(request, ['Mira']);
    try {
        await page.goto(`/stories/${storyId}`);
        await expect(page.getByTitle('Rewrite Setting with AI. Uses text credit.')).toBeVisible();
        await page.getByRole('button', { name: 'Assistant' }).click();
        await expect(page.getByRole('dialog', { name: 'Assistant' })).toContainText('Each message uses text credit.');
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('at 1280px the Assistant is a pill with its word, and the cards are rows with arrows', async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const storyId = await createStory(request, ['Mira', 'Kai']);
    try {
        await page.goto(`/stories/${storyId}?tab=characters`);
        const assistant = page.getByRole('button', { name: 'Assistant' });
        const box = (await assistant.boundingBox())!;
        expect(box.width).toBeGreaterThan(80);
        expect(box.height).toBeGreaterThanOrEqual(44);
        const mira = page.getByRole('region', { name: 'Character 1', exact: true });
        expect((await mira.boundingBox())!.height).toBeLessThanOrEqual(72);
        await expect(mira.getByRole('button', { name: 'Move Mira down' })).toBeVisible();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
