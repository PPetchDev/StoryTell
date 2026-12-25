import { expect, Locator, Page } from '@playwright/test';

/** The pages of "About this Chat", by the names on their heads. */
export type DoorPageName = 'What has happened' | 'Steer the story' | 'This Chat' | 'What runs by itself';

/** Where each thing the Chat has is found from the door (brief 2026-12-24-app-rework-step-2-door). This is the one place that says so. */
const WHERE = {
    'Where you are': [],
    Pictures: [],
    'Find in this Chat': [],
    'Previously on…': ['What has happened'],
    Chapters: ['What has happened'],
    'Loose ends': ['What has happened'],
    'People met': ['What has happened'],
    'How they feel': ['What has happened'],
    Items: ['What has happened'],
    'Established facts': ['What has happened'],
    Conditions: ['What has happened'],
    Memory: ['What has happened'],
    'Lore from this Chat': ['What has happened'],
    'Cue the Narrator': ['Steer the story'],
    "Author's note": ['Steer the story'],
    "Who's in this Chat": ['Steer the story'],
    'Move on': ['Steer the story'],
    'Watch the story': ['Steer the story'],
    'End the story': ['Steer the story'],
    'Read replies aloud': ['This Chat'],
    Notebook: ['This Chat'],
    Rename: ['This Chat'],
    Book: ['This Chat'],
    'Download as text': ['This Chat'],
    'Branched from': ['This Chat'],
    'Show the Chat tour': ['This Chat'],
    Archive: ['This Chat'],
    'Reset Chat': ['This Chat'],
    'Characters keep diaries': ['This Chat', 'What runs by itself'],
    'Characters think for themselves': ['This Chat', 'What runs by itself'],
    'Characters live their own lives': ['This Chat', 'What runs by itself'],
    'Characters message first': ['This Chat', 'What runs by itself'],
    'Check each reply': ['This Chat', 'What runs by itself'],
    'Suggest an ending': ['This Chat', 'What runs by itself'],
    'Show the whole cast': ['This Chat', 'What runs by itself'],
    'Dress the stage': ['This Chat', 'What runs by itself'],
} as const satisfies Record<string, readonly DoorPageName[]>;

export type DoorItem = keyof typeof WHERE;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The open book in the Chat's bar. */
export const book = (page: Page): Locator => page.getByRole('button', { name: 'About this Chat', exact: true });

/** The door itself. */
export const door = (page: Page): Locator => page.getByRole('dialog', { name: 'About this Chat', exact: true });

/** The bar's second line: "<Place>, <time of day>", the Scene's name, or "as <identity>". */
export const barLine = (page: Page): Locator => page.locator('[data-bar-line]');

/** For a moment after a page of the door changes no tap is taken where the last one was (lib/second-tap.ts): a forced or scripted one would be lost. */
export const tapsAreTaken = (page: Page) => expect(page.locator('[data-tap-shield]')).toHaveCount(0);

/** Opens the door from the book; answers it. */
export async function openDoor(page: Page): Promise<Locator> {
    await book(page).click();
    await expect(door(page)).toBeVisible();
    await tapsAreTaken(page);
    return door(page);
}

/** Opens the door and goes to a page in it; answers the page. */
export async function openDoorPage(page: Page, name: DoorPageName): Promise<Locator> {
    let sheet = await openDoor(page);
    for (const step of name === 'What runs by itself' ? (['This Chat', name] as const) : [name]) {
        await sheet.getByRole('button', { name: new RegExp(`^${step}`) }).click();
        sheet = page.getByRole('dialog', { name: step, exact: true });
        await expect(sheet).toBeVisible();
        await tapsAreTaken(page);
    }
    return sheet;
}

/** A row or a switch on an open page of the door; its name starts with what it always was called. */
export const doorRow = (sheet: Locator, item: DoorItem): Locator => sheet.locator('[data-door-row]').filter({ hasText: new RegExp(`^${escaped(item)}`) });

/** Opens the way to one thing from the text: the door, and its page. Answers its row or switch; "Nothing yet" is unfolded where it is in there. */
export async function doorItem(page: Page, item: DoorItem): Promise<Locator> {
    const pages: readonly DoorPageName[] = WHERE[item];
    const sheet = pages.length === 0 ? await openDoor(page) : await openDoorPage(page, pages[pages.length - 1]);
    const row = doorRow(sheet, item);
    const folded = sheet.locator('[data-door-empty][aria-expanded="false"]');
    if ((await row.count()) === 0 && (await folded.count()) > 0) await folded.click();
    return row;
}

/** Closes the door from any of its pages. */
export async function closeDoor(page: Page): Promise<void> {
    await page.locator('[role="dialog"]:has([data-door-page])').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('[data-door-page]')).toHaveCount(0);
}

/** The Scene, its goal and what it waits for, at the top of "What has happened"; the door is opened for it. */
export async function openNow(page: Page): Promise<Locator> {
    return (await openDoorPage(page, 'What has happened')).locator('[data-door-now]');
}

/** Shows the story as text or in the Visual novel view, from the switch at the door's foot. */
export async function showAs(page: Page, view: 'Text' | 'Visual novel'): Promise<void> {
    await (await openDoor(page)).getByRole('button', { name: view, exact: true }).click();
    await expect(door(page)).toHaveCount(0);
}

/** Which way of the two is on, at the door's foot; the door is closed again. */
export async function expectShownAs(page: Page, view: 'Text' | 'Visual novel'): Promise<void> {
    const choice = (await openDoor(page)).getByRole('group', { name: 'How the story is shown' });
    await expect(choice.getByRole('button', { pressed: true })).toHaveText(view);
    await expect(choice.getByRole('button', { pressed: false })).toHaveCount(1);
    await closeDoor(page);
}
