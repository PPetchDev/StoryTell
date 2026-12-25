import { expect, Locator, Page } from '@playwright/test';
import { tapsCount } from './second-tap';

/** The tools behind the composer's `+`, by their names on the sheet. */
export type Way = 'Write for me' | 'Dictate' | 'Mark as an action' | 'Your face' | 'Roll the dice' | 'Cue the Narrator' | 'Saved replies';

/** The composer's `+`. */
export const plus = (page: Page): Locator => page.getByRole('form', { name: 'Composer' }).getByRole('button', { name: 'More ways to answer' });

const sheetOf = (page: Page): Locator => page.getByRole('dialog', { name: 'More ways to answer' });

/** Opens "More ways to answer"; answers the sheet. */
export async function openMoreWays(page: Page): Promise<Locator> {
    await plus(page).click();
    await expect(sheetOf(page)).toBeVisible();
    return sheetOf(page);
}

/** A tool's row on the open sheet: its name starts with the tool's, and goes on with what it does. */
export const wayRow = (sheet: Locator, way: Way): Locator => sheet.getByRole('button', { name: new RegExp(`^${way}`) });

/** Opens the sheet and taps one tool, which closes it. */
export async function useWay(page: Page, way: Way): Promise<void> {
    await wayRow(await openMoreWays(page), way).click();
    await expect(sheetOf(page)).toHaveCount(0);
    await tapsCount(page);
}

/** Opens the sheet, checks one tool on it, and closes it again. */
export async function expectWay(page: Page, way: Way, is: { set?: boolean; enabled?: boolean; says?: string; shown?: boolean }): Promise<void> {
    const sheet = await openMoreWays(page);
    const row = wayRow(sheet, way);
    if (is.shown === false) await expect(row).toHaveCount(0);
    if (is.set !== undefined) await expect(row).toHaveAttribute('aria-pressed', String(is.set));
    if (is.enabled !== undefined) await (is.enabled ? expect(row).toBeEnabled() : expect(row).toBeDisabled());
    if (is.says) await expect(row).toContainText(is.says);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
}

/** Opens the sheet and taps a Character under "Who speaks next": asks them, or takes it back. */
export async function askNext(page: Page, name: string): Promise<void> {
    const sheet = await openMoreWays(page);
    await sheet.getByRole('group', { name: 'Who speaks next' }).getByRole('button', { name }).click();
    await expect(sheet).toHaveCount(0);
}

/** The chip of what is set for the next message, above the composer's row. */
export const chip = (page: Page, key: 'cue' | 'roll' | 'face' | 'speaker'): Locator => page.getByRole('form', { name: 'Composer' }).locator(`[data-band="${key}"]`);

/** Opens "⋯" under a Message when the action asked for is in there, and answers the action. */
export async function messageAction(group: Locator, name: string): Promise<Locator> {
    const action = group.getByRole('button', { name, exact: true });
    if (!(await action.isVisible())) await group.getByRole('button', { name: 'More actions' }).click();
    await expect(action).toBeVisible();
    return action;
}
