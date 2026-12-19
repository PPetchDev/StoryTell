import { APIRequestContext, expect, Page, test } from '@playwright/test';

// People met (.scratch/people-met/spec.md), on the user's 360px phone: the named people this Chat's
// story made up, kept for one Chat with one line on who they are, opened from the Scene strip under
// Items. The user adds one, corrects one and deletes one.
//
// The Chat response's `people` field appears only once the owner applies the chat.service.ts hunk,
// so this spec mocks just that field: every write still goes to the real API (which records it and
// answers its real errors), and a route patches `people` into every Chat answer from what the
// writes said, as the hunk will carry it.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const BERTAM = 'Bertram';
const BERTAM_WHO = 'innkeeper of the Grey Stag in Velmar; lent {user} a horse';
const SELA = 'Sela';
const SELA_WHO = 'guard captain at the gate; let {user} pass';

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

/**
 * Patches `people` into the Chat's answers, from what the writes through the same page said, so the
 * sheet reads the field the owner's chat.service.ts hunk will carry. The writes themselves still reach
 * the real API, and its errors (a Character of the cast, no letters or digits) come through as they are.
 */
async function mockPeople(page: Page, storyId: number, chatId: number, people: { current: Array<{ name: string; who: string; byUser: boolean }> }) {
    const withPeople = (body: unknown) => ({ ...(body as object), people: people.current });
    await page.route(`**/api/stories/${storyId}/chats/${chatId}/people`, async (route) => {
        const given = (await route.request().postDataJSON()) as { name: string; who?: string; remove?: boolean };
        const response = await route.fetch();
        if (!response.ok()) {
            await route.fulfill({ response });
            return;
        }
        // What the real API kept: a listed name keeps its first wording, the newest line wins.
        const same = (name: string) => name.trim().toLowerCase() === given.name.trim().toLowerCase();
        if (given.remove) people.current = people.current.filter((person) => !same(person.name));
        else {
            const listed = people.current.find((person) => same(person.name));
            if (listed) {
                listed.who = given.who ?? '';
                listed.byUser = true;
            } else people.current.push({ name: given.name.trim(), who: given.who ?? '', byUser: true });
        }
        await route.fulfill({ response, json: withPeople(await response.json()) });
    });
    await page.route(`**/api/stories/${storyId}/chats/${chatId}`, async (route) => {
        if (route.request().method() !== 'GET') {
            await route.fallback();
            return;
        }
        const response = await route.fetch();
        await route.fulfill({ response, json: withPeople(await response.json()) });
    });
}

/** Nothing on the page is wider than the screen, and the sheet's controls sit inside it. */
async function fitsWidth(page: Page, width: number) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const sheet = page.getByRole('dialog', { name: 'People met' });
    for (const control of [...(await sheet.getByRole('button').all()), ...(await sheet.getByRole('textbox').all())]) {
        const box = await control.boundingBox();
        if (!box) continue;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
}

test('the People met row and sheet: add, edit, delete and reload, under Items', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    const people = { current: [] as Array<{ name: string; who: string; byUser: boolean }> };
    await mockPeople(page, storyId, chatId, people);
    try {
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        const strip = page.getByRole('button', { name: /^Scene:/ });

        // Closed, the strip has no People met row; opened, it says there are none yet, under Items.
        await expect(page.getByRole('button', { name: /^People met/ })).toHaveCount(0);
        await strip.tap();
        const openPeople = page.getByRole('button', { name: 'People met · none yet' });
        await expect(openPeople).toBeVisible();
        await expect(page.locator('[data-open-items] + [data-open-people]')).toBeVisible();

        // The sheet says what the list is, and offers to add.
        await openPeople.tap();
        const sheet = page.getByRole('dialog', { name: 'People met' });
        await expect(sheet).toContainText('No one yet');
        const add = sheet.getByRole('form', { name: 'Add a person' });
        await expect(add.getByRole('button', { name: 'Add' })).toBeDisabled();
        await fitsWidth(page, 360);

        // Add Bertram: the sheet lists him, one item for a screen reader, name then the line.
        await add.getByRole('textbox', { name: 'Name' }).fill(BERTAM);
        await add.getByRole('textbox', { name: 'Who they are' }).fill(BERTAM_WHO);
        await add.getByRole('button', { name: 'Add' }).tap();
        const list = sheet.getByRole('list', { name: 'People met' }).getByRole('listitem');
        await expect(list).toHaveCount(1);
        await expect(list.first()).toContainText(BERTAM);
        await expect(list.first()).toContainText(BERTAM_WHO);
        await expect(list.first()).toContainText('You set this');
        await expect(add.getByRole('textbox', { name: 'Name' })).toHaveValue('');

        // Add Sela too, so the strip counts two.
        await add.getByRole('textbox', { name: 'Name' }).fill(SELA);
        await add.getByRole('textbox', { name: 'Who they are' }).fill(SELA_WHO);
        await add.getByRole('button', { name: 'Add' }).tap();
        await expect(list).toHaveCount(2);
        await fitsWidth(page, 360);

        // Escape closes the sheet; the strip, still open, counts them.
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'People met · 2' })).toBeVisible();

        // Edit Bertram in place: the story found out he is a spy, so the line changes.
        await page.getByRole('button', { name: 'People met · 2' }).tap();
        await sheet.getByRole('button', { name: `Edit ${BERTAM}` }).tap();
        const edit = sheet.getByRole('form', { name: `Edit ${BERTAM}` });
        await expect(edit.getByRole('textbox', { name: 'Name' })).toHaveValue(BERTAM);
        await expect(edit.getByRole('textbox', { name: 'Who they are' })).toHaveValue(BERTAM_WHO);
        await edit.getByRole('textbox', { name: 'Who they are' }).fill('innkeeper of the Grey Stag; found out to be a spy');
        await fitsWidth(page, 360);
        await edit.getByRole('button', { name: 'Save' }).tap();
        await expect(list.first()).toContainText('found out to be a spy');
        await expect(sheet.getByRole('button', { name: `Edit ${BERTAM}` })).toBeFocused();

        // Escape leaves the edit, not the sheet.
        await sheet.getByRole('button', { name: `Edit ${SELA}` }).tap();
        await page.keyboard.press('Escape');
        await expect(sheet).toBeVisible();
        await expect(sheet.getByRole('form', { name: `Edit ${SELA}` })).toHaveCount(0);

        // The real API refuses a Character of the cast: the error shows under the Add form.
        await add.getByRole('textbox', { name: 'Name' }).fill('Mira');
        await add.getByRole('button', { name: 'Add' }).tap();
        await expect(add.getByRole('alert')).toContainText('a Character of the cast');
        await expect(list).toHaveCount(2);

        // Delete Sela.
        await sheet.getByRole('button', { name: `Edit ${SELA}` }).tap();
        await sheet.getByRole('button', { name: `Delete ${SELA}` }).tap();
        await expect(list).toHaveCount(1);
        await expect(list.first()).toContainText(BERTAM);

        // Reload: the row and the sheet still read the people the writes named.
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await page.reload();
        await strip.tap();
        await expect(page.getByRole('button', { name: 'People met · 1' })).toBeVisible();
        await page.getByRole('button', { name: 'People met · 1' }).tap();
        await expect(page.getByRole('dialog', { name: 'People met' }).getByRole('listitem')).toHaveCount(1);
        await expect(page.getByRole('dialog', { name: 'People met' }).getByRole('listitem')).toContainText('found out to be a spy');
        await fitsWidth(page, 360);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
