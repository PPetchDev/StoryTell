import { expect, Page, test } from '@playwright/test';

import { startApi, stopApi } from './harness/api-server';

async function expectCantConnectScreen(page: Page) {
    await expect(page.getByRole('heading', { name: "Storytell can't be reached right now." })).toBeVisible();
    await expect(page.getByText('this device is connected to the internet')).toBeVisible();
    await expect(page.getByText('that computer (a server, or your own PC) is on')).toBeVisible();
    await expect(page.getByText('if you reach it through a VPN, the VPN is connected on this device')).toBeVisible();
}

test.afterEach(async ({ context }) => {
    // Leave the stack up for the next test even if this one failed midway.
    await context.setOffline(false);
    await startApi();
});

test('stopping the API shows the can\'t-connect screen, and Try again recovers once it is back', async ({
    page,
}) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();

    await stopApi();
    await page.reload();
    await expectCantConnectScreen(page);

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText("Still can't connect.")).toBeVisible();

    await startApi();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Stories' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();
});

test('an edit that finds the API gone is kept in the tab and saved when Try again connects', async ({ page, request }) => {
    const created = await request.post('/api/personas', { data: { name: 'Rin', description: 'A drifter.' } });
    expect(created.ok()).toBe(true);
    const personaId = (await created.json()).id as number;

    try {
        await page.goto('/personas');
        const description = page.getByRole('list', { name: 'Personas' }).getByRole('listitem', { name: 'Rin' }).getByLabel('Description');
        await expect(description).toHaveValue('A drifter.');

        await stopApi();
        await description.fill('A drifter who kept her words.');
        await expectCantConnectScreen(page);
        await expect(page.getByText("An edit couldn't be saved yet.")).toBeVisible();

        await startApi();
        await page.getByRole('button', { name: 'Try again' }).click();
        await expect(
            page.getByRole('list', { name: 'Personas' }).getByRole('listitem', { name: 'Rin' }).getByLabel('Description'),
        ).toHaveValue('A drifter who kept her words.');
        expect((await (await request.get(`/api/personas/${personaId}`)).json()).description).toBe('A drifter who kept her words.');
    } finally {
        await request.delete(`/api/personas/${personaId}`);
    }
});

test('the service worker shows the same screen when the app itself can\'t be reached', async ({
    page,
    context,
}) => {
    await page.goto('/');
    await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
    });
    // The worker claims the page on activation; reload so this page is controlled by it.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();

    await context.setOffline(true);
    await page.reload();
    await expectCantConnectScreen(page);

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();
});
