import { APIRequestContext, expect, Page, test } from '@playwright/test';

// Loose ends (.scratch/open-threads/spec.md), on the user's 360px phone: the promises, plans and
// unanswered questions of one Chat that belong to no Bond, kept with a state: open, kept or broken,
// opened from the Scene strip under People met. The user adds one, marks it kept, marks one broken,
// reopens one and deletes one; the Chat response carries `looseEnds`, so every read is the real API's.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const PROMISE = 'I promised Mira the key by the festival';
const PLAN = 'plan: cross the ford at dawn';

async function createChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse', setting: 'A lighthouse on a storm-cut island.', opening: OPENING } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, { data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded.', voice: 'Short sentences.' } });
    await request.post(`/api/stories/${storyId}/scenes`, { data: { name: 'Arrival', situation: 'Reach the lamp room before the storm closes the stair.' } });
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    const chatId = (await chat.json()).id as number;
    return { storyId, chatId };
}

/** Nothing on the page is wider than the screen, and the sheet's controls sit inside it. */
async function fitsWidth(page: Page, width: number) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const sheet = page.getByRole('dialog', { name: 'Loose ends' });
    for (const control of [...(await sheet.getByRole('button').all()), ...(await sheet.getByRole('combobox').all()), ...(await sheet.getByRole('textbox').all())]) {
        const box = await control.boundingBox();
        if (!box) continue;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
}

test('the Loose ends row and sheet: add, keep, break, reopen, delete and reload', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        const strip = page.getByRole('button', { name: /^Scene:/ });

        // Closed, the strip has no Loose ends row; opened, it says there are none yet, under People met.
        await expect(page.getByRole('button', { name: /^Loose ends/ })).toHaveCount(0);
        await strip.tap();
        const openLoose = page.getByRole('button', { name: 'Loose ends · none yet' });
        await expect(openLoose).toBeVisible();
        await expect(page.locator('[data-open-people] + [data-open-loose]')).toBeVisible();

        // The sheet says what the list is, and offers to add.
        await openLoose.tap();
        const sheet = page.getByRole('dialog', { name: 'Loose ends' });
        await expect(sheet).toContainText('Nothing is promised or planned yet');
        const add = sheet.getByRole('form', { name: 'Add a loose end' });
        await expect(add.getByRole('button', { name: 'Add' })).toBeDisabled();
        await fitsWidth(page, 360);

        // Add a promise: the sheet lists it open, one item for a screen reader, the user's own.
        await add.getByRole('textbox', { name: 'Loose end' }).fill(PROMISE);
        await add.getByRole('button', { name: 'Add' }).tap();
        const openList = sheet.getByRole('list', { name: 'Open loose ends' }).getByRole('listitem');
        await expect(openList).toHaveCount(1);
        await expect(openList.first()).toContainText(PROMISE);
        await expect(openList.first()).toContainText('You set this');
        await expect(add.getByRole('textbox', { name: 'Loose end' })).toHaveValue('');

        // Add a plan too, so the strip counts two open.
        await add.getByRole('textbox', { name: 'Loose end' }).fill(PLAN);
        await add.getByRole('button', { name: 'Add' }).tap();
        await expect(openList).toHaveCount(2);
        await fitsWidth(page, 360);

        // Escape closes the sheet; the strip, still open, counts them.
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Loose ends · 2 open' })).toBeVisible();

        // Keep the promise: it moves under Kept, greyed, and the strip counts one open.
        await page.getByRole('button', { name: 'Loose ends · 2 open' }).tap();
        await sheet.getByRole('button', { name: `Edit ${PROMISE}` }).tap();
        const edit = sheet.getByRole('form', { name: `Edit ${PROMISE}` });
        await expect(edit.getByRole('textbox', { name: 'Loose end' })).toHaveValue(PROMISE);
        await edit.getByRole('combobox', { name: 'State' }).selectOption('kept');
        await edit.getByRole('button', { name: 'Save' }).tap();
        const kept = sheet.getByRole('list', { name: 'Kept loose ends' }).getByRole('listitem');
        await expect(kept).toHaveCount(1);
        await expect(kept.first()).toContainText(PROMISE);
        await expect(kept.first()).toContainText('Kept');
        await expect(kept.first().locator('p').first()).toHaveClass(/text-muted/);
        await expect(sheet.getByRole('button', { name: `Edit ${PROMISE}` })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('button', { name: 'Loose ends · 1 open' })).toBeVisible();

        // Reopen it: it is open again, and the strip counts two.
        await page.getByRole('button', { name: 'Loose ends · 1 open' }).tap();
        await sheet.getByRole('button', { name: `Edit ${PROMISE}` }).tap();
        await sheet.getByRole('form', { name: `Edit ${PROMISE}` }).getByRole('combobox', { name: 'State' }).selectOption('open');
        await sheet.getByRole('form', { name: `Edit ${PROMISE}` }).getByRole('button', { name: 'Save' }).tap();
        await expect(openList).toHaveCount(2);
        await expect(sheet.getByRole('list', { name: 'Kept loose ends' })).toHaveCount(0);

        // Escape leaves the edit, not the sheet.
        await sheet.getByRole('button', { name: `Edit ${PLAN}` }).tap();
        await page.keyboard.press('Escape');
        await expect(sheet).toBeVisible();
        await expect(sheet.getByRole('form', { name: `Edit ${PLAN}` })).toHaveCount(0);

        // Break the plan: it moves under Broken, greyed, with its state shown.
        await sheet.getByRole('button', { name: `Edit ${PLAN}` }).tap();
        const planEdit = sheet.getByRole('form', { name: `Edit ${PLAN}` });
        await planEdit.getByRole('combobox', { name: 'State' }).selectOption('broken');
        await fitsWidth(page, 360);
        await planEdit.getByRole('button', { name: 'Save' }).tap();
        const broken = sheet.getByRole('list', { name: 'Broken loose ends' }).getByRole('listitem');
        await expect(broken).toHaveCount(1);
        await expect(broken.first()).toContainText(PLAN);
        await expect(broken.first()).toContainText('Broken');
        await expect(broken.first().locator('p').first()).toHaveClass(/text-muted/);

        // Delete it, from its broken row.
        await sheet.getByRole('button', { name: `Edit ${PLAN}` }).tap();
        await sheet.getByRole('button', { name: `Delete ${PLAN}` }).tap();
        await expect(sheet.getByRole('list', { name: 'Broken loose ends' })).toHaveCount(0);
        await expect(openList).toHaveCount(1);
        await expect(openList.first()).toContainText(PROMISE);

        // Reload: the row and the sheet still read the loose ends the real API kept.
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await page.reload();
        await strip.tap();
        await expect(page.getByRole('button', { name: 'Loose ends · 1 open' })).toBeVisible();
        await page.getByRole('button', { name: 'Loose ends · 1 open' }).tap();
        await expect(page.getByRole('dialog', { name: 'Loose ends' }).getByRole('listitem')).toHaveCount(1);
        await expect(page.getByRole('dialog', { name: 'Loose ends' }).getByRole('listitem')).toContainText(PROMISE);
        await fitsWidth(page, 360);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
