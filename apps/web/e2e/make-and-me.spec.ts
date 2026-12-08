import { APIRequestContext, expect, Page, test } from '@playwright/test';

// Page 1 of the UI revamp (brief home-make-me): the Play / Make / Me bar, Home, Make and Me.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const made: number[] = [];

async function playable(request: APIRequestContext, title: string): Promise<number> {
    const created = await request.post('/api/stories', {
        data: { title, setting: `${title} sits on a storm-cut island.`, opening: 'The lamp went out.\n\n@Mira: Boots off.' },
    });
    expect(created.ok()).toBe(true);
    const id = (await created.json()).id as number;
    made.push(id);
    await request.patch(`/api/stories/${id}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${id}/characters`, { data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' } });
    return id;
}

test.afterEach(async ({ request }) => {
    while (made.length) await request.delete(`/api/stories/${made.pop()}`);
});

const widthOf = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test('Me lists Personas, Usage and Settings with their lines, and each goes to its page', async ({ page }) => {
    await page.goto('/me');
    await expect(page).toHaveTitle(/^Me/);
    await expect(page.getByRole('heading', { name: 'Me', level: 1 })).toBeVisible();
    await expect(page.getByText('Who you play as, what your credit paid for, and how the app looks.')).toBeVisible();

    const rows = [
        ['Personas', "Who you play as in a Chat, in place of the Story's Role.", '/personas'],
        ['Usage', 'What your credit paid for this month.', '/usage'],
        ['Settings', 'Theme, text size, saved replies and more.', '/settings'],
    ] as const;
    for (const [title, line, path] of rows) {
        const row = page.getByRole('main').getByRole('link', { name: new RegExp(`^${title}`) });
        await expect(row).toContainText(line);
        await expect(row).toHaveAttribute('href', path);
        expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    for (const [title, , path] of rows) {
        await page.goto('/me');
        await page.getByRole('main').getByRole('link', { name: new RegExp(`^${title}`) }).tap();
        await expect(page).toHaveURL(path);
    }
});

test('the right tab is lit on every route', async ({ page, request }) => {
    const id = await playable(request, 'The Lighthouse Tabs');
    const lit = async (path: string) => {
        await page.goto(path);
        const nav = page.getByRole('navigation', { name: 'Main' });
        await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
        return nav.locator('a[aria-current="page"]').innerText();
    };
    for (const [path, tab] of [
        ['/', 'Play'],
        ['/gallery', 'Play'],
        [`/stories/${id}/chats`, 'Play'],
        ['/make', 'Make'],
        [`/stories/${id}`, 'Make'],
        ['/me', 'Me'],
        ['/personas', 'Me'],
        ['/usage', 'Me'],
        ['/settings', 'Me'],
    ] as const) {
        expect(await lit(path), path).toBe(tab);
    }
});

for (const width of [320, 390]) {
    test(`the bar has three tabs, each 56px tall, with no sideways scroll at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        for (const path of ['/', '/make', '/me']) {
            await page.goto(path);
            const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
            await expect(links).toHaveCount(3);
            for (const link of await links.all()) {
                const box = (await link.boundingBox())!;
                expect(box.height).toBeGreaterThanOrEqual(56);
                expect(box.width).toBeGreaterThanOrEqual(44);
            }
            expect(await widthOf(page), path).toBeLessThanOrEqual(width);
        }
    });
}

test('Home keeps its heading, drops New Story, and offers a Gallery row and the cost line in the sheet', async ({ page, request }) => {
    const id = await playable(request, 'The Lighthouse Home');
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
    await expect(page.getByText('Pick up where you stopped, or open a Story.')).toBeVisible();
    await expect(page.getByText('Tap a Story to continue, start a new Chat, edit it or copy it.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Story' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your Stories' })).toHaveCount(0);

    await page.getByRole('list', { name: 'Stories' }).getByRole('button', { name: /The Lighthouse Home/ }).tap();
    const sheet = page.getByRole('dialog', { name: 'The Lighthouse Home' });
    await expect(sheet.getByRole('button', { name: 'New Chat' })).toBeVisible();
    await expect(sheet.getByText("Starts a new Chat from the Story's Opening. Each reply uses a little credit.")).toBeVisible();
    await page.keyboard.press('Escape');

    const row = page.getByRole('link', { name: /Pictures from your Chats/ });
    await expect(row).toContainText('Snapshots you saved while playing.');
    await row.tap();
    await expect(page).toHaveURL(/\/gallery$/);
    expect(id).toBeGreaterThan(0);
});

test('Home with a Chat to go back to has one filled button, Continue, and no tour', async ({ page, request }) => {
    const id = await playable(request, 'The Lighthouse Continue');
    expect((await request.post(`/api/stories/${id}/chats`, { data: {} })).ok()).toBe(true);
    await page.goto('/');
    const row = page.getByRole('link', { name: /Continue/ }).first();
    await expect(row).toContainText('Last played');
    await expect(row.getByText('Continue', { exact: true })).toBeVisible();
    expect((await row.getByText('Continue', { exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Home with no Story says so and points to Make', async ({ page }) => {
    await page.route('**/api/stories', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { stories: [] } }) : route.continue()));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
    await expect(page.getByText('Nothing to play yet.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Make your first Story' })).toBeVisible();
    await expect(page.getByText('Write one line about who, where and what is about to happen. The AI drafts the rest, and you can change everything.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Stories' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Pictures from your Chats/ })).toHaveCount(0);
    expect(await widthOf(page)).toBeLessThanOrEqual(390);
    await page.getByRole('link', { name: 'Make a Story' }).tap();
    await expect(page).toHaveURL(/\/make$/);
    await page.goBack();
    await expect(page.getByRole('link', { name: 'Or bring in a Character card' })).toHaveAttribute('href', '/make');
});

test('Home says it could not load, and keeps its heading', async ({ page }) => {
    await page.route('**/api/stories', (route) =>
        route.request().method() === 'GET' ? route.fulfill({ status: 500, json: { error: { code: '500.000.000', message: 'The server tripped.' } } }) : route.continue(),
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Stories', level: 1 })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: "Couldn't load your Stories." })).toContainText('The server tripped.');
});

test('Make: the form is open at once, Draft waits for an idea, and the Stories list opens the editor', async ({ page, request }) => {
    const id = await playable(request, 'The Lighthouse Make');
    await page.goto('/make');
    await expect(page).toHaveTitle(/^Make/);
    await expect(page.getByRole('heading', { name: 'Make', level: 1 })).toBeVisible();
    await expect(page.getByText('Make a Story to play. Write an idea, or start empty.')).toBeVisible();

    const form = page.getByRole('region', { name: 'New Story' });
    await expect(form.getByRole('heading', { name: 'New Story' })).toBeVisible();
    await expect(form.getByText('The AI drafts the whole Story from this: Setting, Opening, Style, your Role and the Characters. It uses a little credit, like one reply. You can change every field afterwards.')).toBeVisible();
    const draft = form.getByRole('button', { name: 'Draft from idea' });
    await expect(draft).toBeDisabled();
    await expect(form.getByText('Write your idea first.')).toBeVisible();
    await expect(form.getByRole('button', { name: 'Start blank' })).toContainText('Fill in every part yourself. No AI call.');
    await expect(form.getByRole('button', { name: 'From a Character card' })).toContainText('Use a card file from another roleplay app. It makes a new Story.');
    await expect(form.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    await form.getByLabel('Idea').fill('A ferry that never docks.');
    await expect(draft).toBeEnabled();
    await expect(form.getByText('Write your idea first.')).toHaveCount(0);

    await expect(page.getByRole('heading', { name: 'Your Stories' })).toBeVisible();
    await expect(page.getByText('Open one to edit it.')).toBeVisible();
    const row = page.getByRole('link', { name: /The Lighthouse Make/ });
    await expect(row).toContainText('Ready to play');
    await row.tap();
    await expect(page).toHaveURL(new RegExp(`/stories/${id}$`));
});

test('Make: Start blank makes a Story and opens it, and a draft shows Cancel only while it waits', async ({ page }) => {
    await page.goto('/make');
    await page.route('**/api/stories/draft', () => {
        // Never answers: the draft is "still being written".
    });
    const form = page.getByRole('region', { name: 'New Story' });
    await form.getByLabel('Idea').fill('A ferry that never docks.');
    await form.getByRole('button', { name: 'Draft from idea' }).tap();
    await expect(form.getByRole('button', { name: 'Drafting…' })).toBeDisabled();
    await form.getByRole('button', { name: 'Cancel' }).tap();
    await expect(form.getByRole('button', { name: 'Cancel' })).toHaveCount(0);

    await form.getByRole('button', { name: 'Start blank' }).tap();
    await expect(page).toHaveURL(/\/stories\/\d+$/);
    made.push(Number(/\/stories\/(\d+)/.exec(page.url())![1]));
});

test('Make: an empty list says so', async ({ page }) => {
    await page.route('**/api/stories', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { stories: [] } }) : route.continue()));
    await page.goto('/make');
    await expect(page.getByText('No Stories yet. Your new Story will show here.')).toBeVisible();
});

test('New Chat says what the Opening is and that a reply uses credit', async ({ page, request }) => {
    const id = await playable(request, 'The Lighthouse Opening');
    expect((await request.put(`/api/stories/${id}/opening-questions`, { data: { openingQuestions: [{ key: 'name', question: 'What is your name?', defaultAnswer: 'Ash' }] } })).ok()).toBe(true);
    await page.goto(`/stories/${id}/new-chat`);
    await expect(page.getByText('The Opening is the first passage of every Chat. Answer a few questions to fit it to you.')).toBeVisible();
    await expect(page.getByText('Answer as many as you like. A blank one uses its default.')).toBeVisible();
    await expect(page.getByText('Each reply in a Chat uses a little credit.')).toBeVisible();
});

test.describe('on a desktop', () => {
    test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

    test('the rail has three items and Make and Me stay narrow', async ({ page }) => {
        await page.goto('/make');
        const nav = page.getByRole('navigation', { name: 'Main' });
        await expect(nav.getByRole('link')).toHaveText(['Play', 'Make', 'Me']);
        expect((await nav.boundingBox())!.x).toBe(0);
        await expect(page.getByRole('main')).toHaveCSS('max-width', '576px');
        expect(await widthOf(page)).toBeLessThanOrEqual(1280);
        await page.goto('/me');
        expect(await widthOf(page)).toBeLessThanOrEqual(1280);
    });
});
