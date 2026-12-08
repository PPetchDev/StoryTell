import { Page } from '@playwright/test';

/**
 * A Persona's card on the Personas page, opened. With two or more Personas each is a closed row
 * (brief 2026-12-08-personas-gallery, 3.3); with one it is just the card and has no row button.
 * On a phone opening one row closes the others.
 */
export async function openPersona(page: Page, name: string) {
    const card = page.getByRole('list', { name: 'Personas' }).getByRole('listitem', { name, exact: true });
    await card.waitFor();
    const row = card.locator(':scope > h2 > button[aria-expanded="false"]');
    if ((await row.count()) > 0) await row.first().click();
    return card;
}
