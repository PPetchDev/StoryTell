import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { useWay } from './harness/composer';
import { openStoryMenu, openStoryPage, storyOnHome } from './harness/home';

// Page 8 of the UI revamp: the Draft card says what is missing, the face picker with no pictures, the Snapshot cost line.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const FAKE = '/api/testing/fake-gateway';
const OPENING = 'The lanterns sway.\n\n@Mira: You came.';

const madeStories: number[] = [];

test.afterEach(async ({ request }) => {
    while (madeStories.length > 0) await request.delete(`/api/stories/${madeStories.pop()}`);
    await request.delete(FAKE);
});

/** A playable Story with a Role and one Character, and a Chat on its Opening. No pictures anywhere. */
async function playableChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lantern Market' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A lantern market at night.', opening: OPENING } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Rin', description: 'A nine-tailed fox.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Warm.', voice: 'Quick.' } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

async function noOverflow(page: Page) {
    for (const width of [360, 320]) {
        await page.setViewportSize({ width, height: 740 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
}

test('a Draft card on Home says what to fill in first, and Finish the Story opens the editor on that field and clears the flag', async ({ page, request }) => {
    const created = await request.post('/api/stories', { data: { title: 'Saltwind' } });
    const storyId = (await created.json()).id as number;
    madeStories.push(storyId);

    await page.goto('/');
    const card = page.getByRole('list', { name: 'Stories' }).getByRole('link', { name: /Saltwind/ });
    await expect(card).toContainText('Draft');
    await expect(card).toContainText(/Fill in: Setting · \d+ more/);
    await noOverflow(page);

    await card.click();
    await expect(page).toHaveURL(`/stories/${storyId}/about`);
    await expect(page.locator('[data-story-foot]')).toContainText(/Fill in: Setting · \d+ more/);
    const edit = page.getByRole('link', { name: 'Finish the Story' });
    await expect(edit).toHaveAttribute('href', `/stories/${storyId}?fillIn=setting`);
    await edit.click();

    // The field is focused, and the flag does not stay in the address.
    await expect(page.locator('[id="field-story..setting"]')).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/stories/${storyId}$`));
});

test('a playable Story keeps a plain Edit Story link and no Fill in line', async ({ page, request }) => {
    const { storyId } = await playableChat(request);
    await page.goto('/');
    await expect(storyOnHome(page, /The Lantern Market/)).not.toContainText('Fill in');
    await openStoryPage(page, 'The Lantern Market');
    await expect(page.locator('[data-story-foot]')).not.toContainText('Fill in');
    await expect((await openStoryMenu(page)).getByRole('link', { name: 'Edit Story' })).toHaveAttribute('href', `/stories/${storyId}`);
});

test('the face picker with no pictures is one card with an Add pictures link, and the intimate group says what it is for', async ({ page, request }) => {
    const { storyId, chatId } = await playableChat(request);

    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    await useWay(page, 'Your face');
    const sheet = page.getByRole('dialog', { name: 'Your face' });
    await expect(sheet).toContainText("No pictures yet. Add some in the Story's Role tab.");
    await expect(sheet.locator('[data-no-pictures]')).toHaveCount(1);
    const add = sheet.getByRole('link', { name: 'Add pictures' });
    await expect(add).toHaveAttribute('href', `/stories/${storyId}?tab=role`);
    expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(sheet).toContainText('Pictures for intimate moments between adults. Without one, the nearest everyday picture shows.');
    await noOverflow(page);

    await add.click();
    await expect(page).toHaveURL(`/stories/${storyId}?tab=role`);
});

test('the Snapshot sheet says what drawing costs before and after the prompt is written', async ({ page, request }) => {
    await request.delete(FAKE);
    const { storyId, chatId } = await playableChat(request);
    await request.post(`${FAKE}/text`, { data: { kind: 'snapshot_prompt', replies: [JSON.stringify({ in_frame: ['Mira'], scene: 'Mira by the lanterns.' })] } });

    await page.goto(`/stories/${storyId}/chats/${chatId}`);
    const opening = page.getByRole('article', { name: 'Opening' });
    await opening.getByRole('group', { name: 'Message actions' }).getByRole('button', { name: 'Snapshot' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Take a Snapshot' });
    await expect(sheet).toContainText('Each drawn Snapshot uses a little image credit.');
    await sheet.getByRole('button', { name: 'Write the prompt' }).tap();
    await expect(sheet.getByRole('textbox', { name: 'Snapshot prompt' })).toHaveValue('Mira by the lanterns.');
    await expect(sheet).toContainText(/Drawing this Snapshot uses \$\d+\.\d{2,4} of image credit\./);
    await expect(sheet.getByRole('button', { name: /^Draw Snapshot · \$\d+\.\d{2,4}$/ })).toBeVisible();
    await noOverflow(page);
});
