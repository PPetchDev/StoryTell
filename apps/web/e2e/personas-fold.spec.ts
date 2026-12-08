import { APIRequestContext, expect, test } from '@playwright/test';
import { openPersona } from './harness/personas';

// The Personas page of the page 6 brief (2026-12-08-personas-gallery): a helper line, and cards
// that fold into rows from two Personas up. A phone first: 360px wide, with touch.
test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });

const LONG = "Who you play as in a Chat. Wear a Persona instead of the Story's Role, the person the Story says you play.";
const SHORT = "Who you play as in a Chat, instead of the Story's Role.";

async function clearPersonas(request: APIRequestContext) {
    const list = (await (await request.get('/api/personas')).json()).personas as Array<{ id: number }>;
    for (const each of list) await request.delete(`/api/personas/${each.id}`);
}

async function make(request: APIRequestContext, name: string, description: string) {
    const created = await request.post('/api/personas', { data: { name, description } });
    expect(created.ok()).toBe(true);
    return (await created.json()).id as number;
}

test('the helper says what a Role is the first time on a device, and is short after', async ({ page, request }) => {
    await clearPersonas(request);
    await page.goto('/personas');
    await expect(page.getByText(LONG)).toBeVisible();
    // Kept on the device; not a dialog, nothing to close.
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('storytell.personasHelperSeen'))).toBe('1');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(SHORT, { exact: true })).toBeVisible();
    await expect(page.getByText(LONG)).toHaveCount(0);
    // With no Personas the empty state is as it was, and nothing folds.
    await expect(page.getByText("No Personas yet. Until you make one, every Chat is played as its Story's Role.")).toBeVisible();
});

test('one Persona is an open card with no row; two or more are closed rows, one open at a time on a phone', async ({ page, request }) => {
    await clearPersonas(request);
    const ids = [await make(request, 'Wren', 'Keeps the lamp lit and the books balanced.'), await make(request, 'Juniper', '')];
    try {
        await page.goto('/personas');
        const list = page.getByRole('list', { name: 'Personas' });
        await expect(list.getByRole('listitem')).toHaveCount(2);
        await expect(list.locator('li > h2 > button[aria-expanded="false"]')).toHaveCount(2);

        // A closed row is 56px or more, names the Persona, shows its Description's first words or says there is none.
        const wrenRow = list.getByRole('button', { name: /^Wren/ });
        expect((await wrenRow.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56);
        await expect(wrenRow).toContainText('Keeps the lamp lit');
        await expect(list.getByRole('button', { name: /^Juniper/ })).toContainText('No description yet');
        await expect(list.locator('textarea:visible')).toHaveCount(0);

        // Opening one closes the other on a phone.
        const wren = await openPersona(page, 'Wren');
        await expect(wren.getByLabel('Description')).toBeVisible();
        const juniper = await openPersona(page, 'Juniper');
        await expect(juniper.getByLabel('Name')).toBeVisible();
        await expect(list.locator('textarea:visible')).toHaveCount(1);
        await expect(wren.getByRole('button', { name: /^Wren/ })).toHaveAttribute('aria-expanded', 'false');

        // The open choice stays on the device.
        await page.reload();
        await expect(list.locator('input[id$="-name"]:visible')).toHaveCount(1);

        // The name typed in an open card is the row's name once it folds, and autosave still reports.
        await list.locator('input[id$="-name"]:visible').fill('Juniper of the Reef');
        await expect(page.getByRole('status').filter({ hasText: /Sav|save/ })).toHaveText('Saved');
        await page.getByRole('button', { name: /^Juniper of the Reef/ }).tap();
        await expect(page.getByRole('button', { name: /^Juniper of the Reef/ })).toHaveAttribute('aria-expanded', 'false');
    } finally {
        for (const id of ids) await request.delete(`/api/personas/${id}`);
    }
});

test('with one Persona, New Persona makes the second: its row opens with its Name focused and the first folds', async ({ page, request }) => {
    await clearPersonas(request);
    const first = await make(request, 'Wren', 'The first.');
    try {
        await page.goto('/personas');
        const list = page.getByRole('list', { name: 'Personas' });
        // One Persona: the card is open and has no row to fold.
        await expect(list.getByLabel('Description')).toBeVisible();
        await expect(list.locator('li > h2 > button[aria-expanded]')).toHaveCount(0);

        await page.getByRole('button', { name: 'New Persona', exact: true }).tap();
        const fresh = list.getByRole('listitem', { name: 'New Persona', exact: true });
        await expect(fresh.getByLabel('Name')).toBeFocused();
        await expect(list.getByRole('button', { name: /^Wren/ })).toHaveAttribute('aria-expanded', 'false');
        await expect(list.locator('textarea:visible')).toHaveCount(1);

        // A third folds the second again; focus is on the new one's Name each time.
        await fresh.getByLabel('Name').fill('Sage');
        await page.getByRole('button', { name: 'New Persona', exact: true }).tap();
        const third = list.getByRole('listitem', { name: 'New Persona', exact: true });
        await expect(third.getByLabel('Name')).toBeFocused();
        await expect(list.getByRole('button', { name: /^Sage/ })).toHaveAttribute('aria-expanded', 'false');
        await expect(list.locator('textarea:visible')).toHaveCount(1);
    } finally {
        await clearPersonas(request);
        void first;
    }
});

test.describe('on a desktop', () => {
    test.use({ viewport: { width: 1280, height: 900 }, hasTouch: false, isMobile: false });

    test('several rows can be open at once, and the column is as wide as Settings', async ({ page, request }) => {
        await clearPersonas(request);
        await make(request, 'Wren', 'One.');
        await make(request, 'Juniper', 'Two.');
        try {
            await page.goto('/personas');
            await openPersona(page, 'Wren');
            await openPersona(page, 'Juniper');
            await expect(page.getByRole('list', { name: 'Personas' }).locator('textarea:visible')).toHaveCount(2);

            // Same left edge as Settings.
            const left = async () => (await page.getByRole('heading', { level: 1 }).boundingBox())!.x;
            const personasLeft = await left();
            await page.goto('/settings');
            await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
            expect(await left()).toBe(personasLeft);
        } finally {
            await clearPersonas(request);
        }
    });
});
