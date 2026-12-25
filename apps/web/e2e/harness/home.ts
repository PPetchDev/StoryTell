import { expect, Locator, Page } from '@playwright/test';

/** A Story on Home by its title: its card, or the large Continue when it was played last. */
export function storyOnHome(page: Page, title: string | RegExp): Locator {
    return page.getByRole('main').getByRole('link', { name: title }).first();
}

/** From Home to a Story's page, as a tap on its picture does. */
export async function openStoryPage(page: Page, title: string): Promise<void> {
    await page.goto('/');
    await storyOnHome(page, new RegExp(title.replace(/[()]/g, '\\$&'))).click();
    await expect(page).toHaveURL(/\/stories\/\d+\/about$/);
    await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible();
}

/** The Story page's ⋯: Edit Story, Duplicate, Map. */
export async function openStoryMenu(page: Page): Promise<Locator> {
    await page.getByRole('main').getByRole('button', { name: 'More', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'More' });
    await expect(sheet).toBeVisible();
    return sheet;
}
