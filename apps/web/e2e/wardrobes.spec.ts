import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { openCard } from './harness/editor';
import { scrollByHand } from './harness/second-tap';

/** The fake gateway's control routes, reached through the Next.js /api proxy. */
const FAKE = '/api/testing/fake-gateway';

/** Every Story a test made here, taken away after it so the shared e2e database is left as found. */
const made: number[] = [];

test.afterEach(async ({ request }) => {
    for (const storyId of made.splice(0)) await request.delete(`/api/stories/${storyId}`);
});

/** .scratch/outfit-references/spec.md, Testing Decision 3: the Wardrobes section of the Character editor. */
async function createStoryWithMira(request: APIRequestContext, withReference = true): Promise<{ storyId: number; characterId: number }> {
    const created = await request.post('/api/stories', {
        data: { title: 'The Lighthouse', setting: 'A lighthouse on a storm-cut island, 1890s.', opening: 'The lamp went out an hour ago.', imageStyle: 'ink wash, muted' },
    });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper, arrived this morning.' } });
    const added = await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey-green eyes, black hair tied back.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    expect(added.ok()).toBe(true);
    const characterId = (await added.json()).characters[0].id as number;
    await request.delete(FAKE);
    if (!withReference) return { storyId, characterId };
    await request.post(`${FAKE}/image`, { data: { kind: 'reference_image', replies: [{}] } });
    const round = await (await request.post(`/api/stories/${storyId}/characters/${characterId}/reference-image/candidates`)).json();
    await request.put(`/api/stories/${storyId}/characters/${characterId}/reference-image`, { data: { candidateId: round.candidates[0].id } });
    return { storyId, characterId };
}

async function noSidewaysScroll(page: Page): Promise<void> {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
}

for (const width of [390, 360, 320]) {
    test.describe(`at ${width}px`, () => {
        test.use({ viewport: { width, height: 844 }, hasTouch: true, isMobile: true });

        test('adds an Wardrobe, draws it, shows the thumbnail, and says the picture is stale after the words change', async ({ page, request }) => {
            const { storyId } = await createStoryWithMira(request);
            await request.post(`${FAKE}/image`, { data: { kind: 'wardrobe_reference', replies: [{}, {}] } });

            try {
                await page.goto(`/stories/${storyId}?tab=characters`);
                const mira = await openCard(page, 'Character 1');
                const section = mira.getByRole('group', { name: 'Wardrobe', exact: true });
                await expect(mira.getByText(/Keep clothing in the Wardrobe/)).toBeVisible();

                // Add: a row with no picture and no Draw press until it has words.
                await section.getByRole('button', { name: 'Add wardrobe' }).click();
                const row = section.getByRole('group', { name: 'Wardrobe 1' });
                await expect(row).toBeVisible();
                await expect(row.getByRole('img')).toHaveCount(0);
                await row.getByLabel('Name').fill('Day to day');
                await row.getByLabel('Words for the clothing').fill('A plain linen dress and an apron, sleeves rolled.');
                await row.getByLabel('Words for the clothing').blur();
                await expect.poll(async () => (await (await request.get(`/api/stories/${storyId}`)).json()).characters[0].wardrobes[0]?.name).toBe('Day to day');

                // Draw: working while it draws, then the thumbnail.
                await row.getByRole('button', { name: 'Draw', exact: true }).click();
                const picture = row.getByRole('img', { name: 'Picture of Day to day' });
                await expect(picture).toBeVisible();
                await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
                await expect(row.getByRole('button', { name: 'Draw again' })).toBeVisible();
                await expect(row.getByRole('button', { name: 'Remove picture' })).toBeVisible();
                await expect(row.getByText(/may no longer match/)).toHaveCount(0);

                // Edit the words: the stale note.
                await row.getByLabel('Words for the clothing').fill('A grey wool coat and boots.');
                await row.getByLabel('Words for the clothing').blur();
                await expect(row.getByText(/may no longer match/)).toBeVisible();

                // Four at most.
                for (let n = 2; n <= 4; n++) await section.getByRole('button', { name: 'Add wardrobe' }).click();
                await expect(section.getByRole('group', { name: 'Wardrobe 4' })).toBeVisible();
                await expect(section.getByRole('button', { name: 'Add wardrobe' })).toHaveAttribute('aria-disabled', 'true');

                // Remove picture keeps the words; Delete asks first.
                await scrollByHand(page);
                await row.getByRole('button', { name: 'Remove picture' }).click();
                await expect(row.getByRole('img')).toHaveCount(0);
                await expect(row.getByLabel('Words for the clothing')).toHaveValue('A grey wool coat and boots.');
                await section.getByRole('group', { name: 'Wardrobe 4' }).getByRole('button', { name: 'Delete Wardrobe 4' }).click();
                await page.getByRole('button', { name: 'Delete', exact: true }).click();
                await expect(section.getByRole('group', { name: 'Wardrobe 4' })).toHaveCount(0);

                await noSidewaysScroll(page);
            } finally {
                await request.delete(FAKE);
            }
        });
    });
}

test('a failed draw says why in words and keeps the Wardrobe', async ({ page, request }) => {
    const { storyId, characterId } = await createStoryWithMira(request);
    await request.post(`/api/stories/${storyId}/characters/${characterId}/wardrobes`, { data: { name: 'Riding', words: 'Leather jerkin and trousers.' } });
    await request.post(`${FAKE}/image`, { data: { kind: 'wardrobe_reference', replies: [{ error: 'refusal', message: 'Alibaba refused the picture.' }] } });
    try {
        await page.goto(`/stories/${storyId}?tab=characters`);
        const mira = await openCard(page, 'Character 1');
        const row = mira.getByRole('group', { name: 'Wardrobe 1' });
        await row.getByRole('button', { name: 'Draw', exact: true }).click();
        await expect(row.getByRole('alert')).toContainText("Couldn't draw it");
        await expect(row.getByRole('img')).toHaveCount(0);
        await expect(row.getByLabel('Name')).toHaveValue('Riding');
    } finally {
        await request.delete(FAKE);
    }
});

test('with no Reference image there is no Draw press, and the section says why', async ({ page, request }) => {
    const { storyId, characterId } = await createStoryWithMira(request, false);
    await request.post(`/api/stories/${storyId}/characters/${characterId}/wardrobes`, { data: { name: 'Riding', words: 'Leather jerkin.' } });
    await page.goto(`/stories/${storyId}?tab=characters`);
    const mira = await openCard(page, 'Character 1');
    await expect(mira.getByText(/Drawing a picture needs a Reference image/)).toBeVisible();
    await expect(mira.getByRole('group', { name: 'Wardrobe 1' }).getByLabel('Name')).toBeVisible();
    await expect(mira.getByRole('button', { name: /^Draw/ })).toHaveCount(0);
});

test('an Wardrobe with empty words cannot be drawn', async ({ page, request }) => {
    const { storyId, characterId } = await createStoryWithMira(request);
    await request.post(`/api/stories/${storyId}/characters/${characterId}/wardrobes`, { data: { name: 'Riding' } });
    try {
        await page.goto(`/stories/${storyId}?tab=characters`);
        const mira = await openCard(page, 'Character 1');
        const row = mira.getByRole('group', { name: 'Wardrobe 1' });
        const draw = row.getByRole('button', { name: 'Draw', exact: true });
        await expect(draw).toHaveAttribute('aria-disabled', 'true');
        await expect(row.getByText('Write the words first, then draw.')).toBeVisible();
        await draw.click({ force: true });
        await expect(row.getByRole('img')).toHaveCount(0);
        const calls = await (await request.get(`${FAKE}/calls`)).json();
        expect(JSON.stringify(calls)).not.toContain('wardrobe_reference');
    } finally {
        await request.delete(FAKE);
    }
});

test('says it is drawing while the draw is in flight', async ({ page, request }) => {
    const { storyId, characterId } = await createStoryWithMira(request);
    await request.post(`/api/stories/${storyId}/characters/${characterId}/wardrobes`, { data: { name: 'Riding', words: 'Leather jerkin.' } });
    await request.post(`${FAKE}/image`, { data: { kind: 'wardrobe_reference', replies: [{ delayMs: 3_000 }] } });
    try {
        await page.goto(`/stories/${storyId}?tab=characters`);
        const mira = await openCard(page, 'Character 1');
        const row = mira.getByRole('group', { name: 'Wardrobe 1' });
        await row.getByRole('button', { name: 'Draw', exact: true }).click();
        await expect(row.getByRole('button', { name: 'Drawing…' })).toHaveAttribute('aria-busy', 'true');
        await expect(row.getByRole('status').filter({ hasText: 'Drawing Riding…' })).toBeVisible();
        await expect(row.getByRole('img', { name: 'Picture of Riding' })).toBeVisible();
        await expect(row.getByRole('button', { name: 'Draw again' })).toBeVisible();
    } finally {
        await request.delete(FAKE);
    }
});

test.describe('on a desktop', () => {
    test.use({ viewport: { width: 1280, height: 900 } });

    test('the Wardrobes section sits beside the Reference image, not over it', async ({ page, request }) => {
        const { storyId, characterId } = await createStoryWithMira(request);
        await request.post(`/api/stories/${storyId}/characters/${characterId}/wardrobes`, { data: { name: 'Riding', words: 'Leather jerkin.' } });
        await page.goto(`/stories/${storyId}?tab=characters`);
        const mira = await openCard(page, 'Character 1');
        const section = await mira.getByRole('group', { name: 'Wardrobe', exact: true }).boundingBox();
        const reference = await mira.getByRole('group', { name: 'Reference image' }).boundingBox();
        expect(section && reference && section.x >= reference.x + reference.width - 1).toBe(true);
        await noSidewaysScroll(page);
    });
});
