import { expect, test } from '@playwright/test';
import { storyWithSnapshots } from './harness/gallery';

// A long Chat in a Story's Gallery draws its first 12 pictures and "Show all N pictures" (page 6 brief, G4).
test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

const INTRO = 'Snapshots taken in your Chats. Tap one to see it bigger.';

test('a Chat with 13 pictures shows 12 and a Show all button; the viewer still swipes through all', async ({ page, request }) => {
    const title = `The Long Shore ${Date.now()}`;
    const story = await storyWithSnapshots(request, title, [13, 1]);
    try {
        await page.goto(`/stories/${story.storyId}/gallery`);
        await expect(page.getByText(INTRO)).toBeVisible();

        // The newest Chat (Chat 2, one picture) is the open one; Chat 1 is a closed row of 56px or more.
        const chatOne = page.getByRole('button', { name: /^Chat 1/ });
        await expect(chatOne).toHaveAttribute('aria-expanded', 'false');
        expect((await chatOne.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);
        await expect(page.getByRole('list', { name: 'Snapshots of Chat 2' }).getByRole('listitem')).toHaveCount(1);
        await expect(page.getByRole('button', { name: /Show all/ })).toHaveCount(0);

        await chatOne.tap();
        const tiles = page.getByRole('list', { name: 'Snapshots of Chat 1' }).getByRole('listitem');
        await expect(tiles).toHaveCount(12);
        const showAll = page.getByRole('button', { name: 'Show all 13 pictures' });
        await expect(showAll).toBeVisible();
        expect((await showAll.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);

        // Nothing past the twelfth is drawn, so no 13th picture is asked for.
        await expect(page.getByRole('list', { name: 'Snapshots of Chat 1' }).getByRole('img')).toHaveCount(12);

        // One tap shows all of them and the button goes.
        await showAll.tap();
        await expect(tiles).toHaveCount(13);
        await expect(showAll).toHaveCount(0);

        // Folding resets it: reopened, the Chat draws its first 12 again.
        await chatOne.tap();
        await chatOne.tap();
        await expect(tiles).toHaveCount(12);
        await expect(page.getByRole('button', { name: 'Show all 13 pictures' })).toBeVisible();

        // The viewer is the same list whatever the grid draws: all 13.
        await tiles.first().getByRole('button').tap();
        await expect(page.getByRole('dialog', { name: 'Snapshot' })).toContainText('1 / 13');
        await page.keyboard.press('Escape');
    } finally {
        await request.delete(`/api/stories/${story.storyId}`);
    }
});

test('a Story with no Snapshots shows its own sentence and no intro line', async ({ page, request }) => {
    const created = await request.post('/api/stories', { data: { title: `The Empty Shore ${Date.now()}` } });
    const storyId = (await created.json()).id as number;
    try {
        await page.goto(`/stories/${storyId}/gallery`);
        await expect(page.getByText('No Snapshots yet. Take one in a Chat.')).toBeVisible();
        await expect(page.getByText(INTRO)).toHaveCount(0);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
