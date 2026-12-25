import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { closeDoor, doorItem, openDoor } from './harness/door';
import { openMoreWays } from './harness/composer';

// Hide Characters not met (.scratch/hide-characters-not-met/spec.md), on the user's 360px phone, with touch.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

/** Only Mira is in the Opening: Kai and Bram are not met yet. */
const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';

const noSidewaysScroll = async (page: Page) =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
    );

/** Every Story a test made here, taken away after it so the shared e2e database is left as found. */
const made: number[] = [];

test.afterEach(async ({ request }) => {
    for (const storyId of made.splice(0)) await request.delete(`/api/stories/${storyId}`);
});

/** A playable Story of three and a fresh Chat of it, through the API. */
async function createChat(
    request: APIRequestContext,
): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}`, {
        data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING },
    });
    await request.patch(`/api/stories/${storyId}/role`, {
        data: { name: 'Ash', description: 'The new keeper.' },
    });
    for (const name of ['Mira', 'Kai', 'Bram']) {
        await request.post(`/api/stories/${storyId}/characters`, {
            data: { name, appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' },
        });
    }
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

test.describe('Hide Characters not met', () => {
    test('the Chat screen shows only Mira and one "Not met yet" until the whole cast is shown', async ({
        page,
        request,
    }) => {
        const { storyId, chatId } = await createChat(request);
        await page.goto(`/stories/${storyId}/chats/${chatId}`);

        // Who speaks next: Mira, then one stand-in with no names and nothing to tap.
        const nudge = (await openMoreWays(page)).getByRole('group', { name: 'Who speaks next' });
        await expect(nudge.getByRole('button', { name: 'Mira' })).toBeVisible();
        await expect(nudge.getByRole('button', { name: /Kai|Bram/ })).toHaveCount(0);
        await expect(nudge.locator('[data-not-met-yet]')).toHaveCount(1);
        await expect(nudge.locator('[data-not-met-yet]')).toHaveText('Not met yet');
        await noSidewaysScroll(page);
        await page.keyboard.press('Escape');

        // Who's in this Chat lists Mira and the stand-in.
        await (await doorItem(page, "Who's in this Chat")).tap();
        const sheet = page.getByRole('dialog', { name: "Who's in this Chat" });
        await expect(sheet).toContainText('Mira');
        await expect(sheet).not.toContainText('Kai');
        await expect(sheet).not.toContainText('Bram');
        await expect(sheet.locator('[data-not-met-yet]')).toHaveCount(1);
        await closeDoor(page);

        // The door's own row of faces: only Mira.
        const faces = (await openDoor(page)).getByRole('group', { name: 'Characters' });
        await expect(faces.getByRole('button')).toHaveCount(1);
        await expect(faces).toContainText('Mira');
        await closeDoor(page);

        // The Items sheet offers Mira as a holder, and the stand-in only as a disabled choice.
        await (await doorItem(page, 'Items')).tap();
        const holder = page
            .getByRole('dialog', { name: 'Items' })
            .getByRole('form', { name: 'Add an item' })
            .getByRole('combobox', { name: 'Who has it' });
        const options = await holder
            .locator('option')
            .evaluateAll((items) =>
                items.map((item) => ({
                    text: item.textContent,
                    disabled: (item as HTMLOptionElement).disabled,
                })),
            );
        expect(options.map((option) => option.text)).toContain('Mira');
        expect(options.map((option) => option.text)).not.toContain('Kai');
        expect(options.find((option) => option.text === 'Not met yet')?.disabled).toBe(true);
        await page.keyboard.press('Escape');

        // "Show the whole cast" brings everyone back, and says so on the server.
        const whole = await doorItem(page, 'Show the whole cast');
        await expect(whole).toHaveAttribute('aria-checked', 'false');
        await whole.tap();
        await expect(whole).toHaveAttribute('aria-checked', 'true');
        await closeDoor(page);
        await openMoreWays(page);
        await expect(nudge.getByRole('button', { name: 'Kai' })).toBeVisible();
        await expect(nudge.getByRole('button', { name: 'Bram' })).toBeVisible();
        await expect(nudge.locator('[data-not-met-yet]')).toHaveCount(0);
        expect(
            (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json()).hideUnmet,
        ).toBe(false);
    });

    test('the Dashboard shows only Mira and one "Not met yet" in each people section', async ({
        page,
        request,
    }) => {
        const { storyId, chatId } = await createChat(request);
        await page.goto(`/stories/${storyId}/chats/${chatId}/dashboard`);

        // On a phone the two people sections are one list of Characters (brief 6.3), with the one "Not met yet" last.
        const section = page.getByRole('region', { name: 'Characters', exact: true });
        await expect(section).toContainText('Mira');
        await expect(section).not.toContainText('Kai');
        await expect(section).not.toContainText('Bram');
        await expect(section.locator('[data-not-met-yet]')).toHaveCount(1);
        await noSidewaysScroll(page);

        await request.patch(`/api/stories/${storyId}/chats/${chatId}`, {
            data: { hideUnmet: false },
        });
        await page.reload();
        const feel = page.getByRole('region', { name: 'Characters', exact: true });
        await expect(feel).toContainText('Kai');
        await expect(feel.locator('[data-not-met-yet]')).toHaveCount(0);
    });
});
