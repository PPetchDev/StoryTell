import { expect, test } from '@playwright/test';
import { storyWithSnapshots } from './harness/gallery';
import { tapsCount } from './harness/second-tap';

// The Gallery grouped by Story and then by Chat (CONTEXT.md: "Gallery"), on a phone: 390px wide, with touch.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('the main menu Gallery groups every Story, then its Chats, each folding and remembered, and deletes from any Story', async ({
    page,
    request,
}) => {
    const stamp = Date.now();
    const lighthouse = `The Lighthouse ${stamp}`;
    const orchard = `The Orchard ${stamp}`;
    const light = await storyWithSnapshots(request, lighthouse, [2, 1]);
    const orch = await storyWithSnapshots(request, orchard, [1]);
    try {
        await page.goto('/');
        const nav = page.getByRole('navigation', { name: 'Main' });
        // The Gallery is one row under Play (brief home-make-me, section 5).
        await page.getByRole('link', { name: /Pictures from your Chats/ }).tap();
        await expect(page).toHaveURL(/\/gallery$/);
        await expect(nav.getByRole('link', { name: 'Play' })).toHaveAttribute('aria-current', 'page');
        await expect(page.getByRole('heading', { name: 'Gallery', exact: true })).toBeVisible();

        // What the page is, in one line, under the title.
        await expect(page.getByText('Snapshots taken in your Chats. Tap one to see it bigger.')).toBeVisible();

        // Each Story is a section with its count, its Chats inside, each a list of its own.
        // Only the newest Story starts open (the Orchard's picture came last); the other is a closed row.
        const lightSection = page.getByRole('region', { name: lighthouse });
        const orchSection = page.getByRole('region', { name: orchard });
        await expect(orchSection.getByRole('heading', { name: `${orchard} 1 picture` })).toBeVisible();
        await expect(orchSection.getByRole('button', { name: new RegExp(`^${orchard}`) })).toHaveAttribute('aria-expanded', 'true');
        await expect(orchSection.getByRole('list', { name: 'Snapshots of Chat 1' }).getByRole('listitem')).toHaveCount(1);
        const lightTitle = lightSection.getByRole('button', { name: new RegExp(`^${lighthouse}`) });
        await expect(lightSection.getByRole('heading', { name: `${lighthouse} 3 pictures` })).toBeVisible();
        await expect(lightTitle).toHaveAttribute('aria-expanded', 'false');
        await expect(lightSection.getByRole('listitem')).toHaveCount(0);
        // The closed row is at least 56px high.
        expect((await lightTitle.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);

        // Opened, its newest Chat is open and the older one is a closed row.
        await lightTitle.tap();
        await expect(lightTitle).toHaveAttribute('aria-expanded', 'true');
        // Chats in the order of their newest picture: Chat 2's came last, so it comes first.
        await expect(lightSection.getByRole('heading', { level: 3 })).toHaveText([/^Chat 2/, /^Chat 1/]);
        await expect(lightSection.getByRole('list', { name: 'Snapshots of Chat 2' }).getByRole('listitem')).toHaveCount(1);
        await expect(lightSection.getByRole('button', { name: /^Chat 1/ })).toHaveAttribute('aria-expanded', 'false');
        await expect(lightSection.getByRole('list', { name: 'Snapshots of Chat 1' })).toBeHidden();
        await tapsCount(page);
        await lightSection.getByRole('button', { name: /^Chat 1/ }).tap();
        await expect(lightSection.getByRole('list', { name: 'Snapshots of Chat 1' }).getByRole('listitem')).toHaveCount(2);

        // The viewer swipes through one Chat's pictures.
        await lightSection.getByRole('list', { name: 'Snapshots of Chat 1' }).getByRole('button').first().tap();
        const viewer = page.getByRole('dialog', { name: 'Snapshot' });
        await expect(viewer).toContainText('1 / 2');
        await page.keyboard.press('Escape');
        await expect(viewer).toHaveCount(0);

        // A Story folds, and stays folded after a reload; its Chats fold on their own too.
        await lightTitle.tap();
        await expect(lightTitle).toHaveAttribute('aria-expanded', 'false');
        await expect(lightSection.getByRole('list', { name: 'Snapshots of Chat 1' })).toBeHidden();
        await page.reload();
        await expect(lightSection.getByRole('button', { name: new RegExp(`^${lighthouse}`) })).toHaveAttribute('aria-expanded', 'false');
        await lightSection.getByRole('button', { name: new RegExp(`^${lighthouse}`) }).tap();
        const chatOneTitle = lightSection.getByRole('button', { name: /^Chat 1/ });
        await tapsCount(page);
        await chatOneTitle.tap();
        await expect(lightSection.getByRole('list', { name: 'Snapshots of Chat 1' })).toBeHidden();
        await expect(lightSection.getByRole('list', { name: 'Snapshots of Chat 2' })).toBeVisible();
        await chatOneTitle.tap();

        // Deleting the Orchard's only picture from here takes its section away.
        await orchSection.getByRole('button', { name: /Snapshot with Mira/ }).tap();
        await viewer.getByRole('button', { name: 'Delete' }).click();
        await viewer.getByRole('group', { name: /Delete this Snapshot/ }).getByRole('button', { name: 'Delete' }).click();
        await expect(viewer).toHaveCount(0);
        await expect(orchSection).toHaveCount(0);
        await expect(lightSection.getByRole('listitem')).toHaveCount(3);

        // A Story's own Gallery groups by Chat only, and lights Play in the menu.
        await page.goto(`/stories/${light.storyId}/gallery?chat=${light.chatIds[0]}`);
        await expect(nav.getByRole('link', { name: 'Play' })).toHaveAttribute('aria-current', 'page');
        await expect(page.getByRole('region', { name: lighthouse })).toHaveCount(0);
        await expect(page.getByRole('list', { name: 'Snapshots of Chat 1' })).toBeInViewport();
        await expect(page.getByText('Snapshots taken in your Chats. Tap one to see it bigger.')).toBeVisible();
        // The Chat it was opened on is the open one; the other Chat has not been opened here, so it is a closed row.
        await expect(page.getByRole('list', { name: 'Snapshots of Chat 2' })).toBeHidden();
        await page.getByRole('button', { name: /^Chat 2/ }).tap();
        await expect(page.getByRole('list', { name: 'Snapshots of Chat 2' }).getByRole('listitem')).toHaveCount(1);
    } finally {
        await request.delete(`/api/stories/${light.storyId}`);
        await request.delete(`/api/stories/${orch.storyId}`);
    }
});
