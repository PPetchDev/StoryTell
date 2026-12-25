import { Page } from '@playwright/test';

import { tapsCount } from './second-tap';

/**
 * Opens a Settings card on a phone, where its closed row shows a title and one summary line
 * (brief 2026-12-08-settings-usage, 4.4). From 1024px the card is always open and has no button.
 */
export async function openSettingsCard(page: Page, name: string) {
    const card = page.getByRole('region', { name, exact: true });
    await card.waitFor();
    const toggle = card.getByRole('button', { name, exact: true }).first();
    if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    return card;
}

/** Opens every folded table on the Usage page; a phone shows them closed (brief 5.4). */
export async function openUsageFolds(page: Page) {
    await page.getByRole('heading', { name: 'Usage', level: 1 }).waitFor();
    await page.getByRole('region').first().waitFor();
    const closed = page.locator('main button[aria-expanded="false"]');
    while ((await closed.count()) > 0) await closed.first().click();
}

/** Opens the Models card and one of its rows (`Play model`, `Snapshot`, `Expression`…), as a phone shows them closed. */
export async function openModelsRow(page: Page, row: string) {
    const card = await openSettingsCard(page, 'Models');
    const toggle = card.getByRole('button', { name: new RegExp(`^${row}( |$)`) }).first();
    if ((await toggle.getAttribute('aria-expanded')) === 'false') {
        // The card may just have opened under the last tap.
        await tapsCount(page);
        await toggle.click();
    }
    return card;
}
