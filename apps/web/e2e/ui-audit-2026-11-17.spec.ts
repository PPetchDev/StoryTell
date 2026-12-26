import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { closeDoor, doorItem } from './harness/door';

// docs/ui-audit-2026-11-17.md, on the user's own phone width: 360px, with touch.
test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

/** A playable Story with Mira and one Chat, made through the API. */
async function createChat(request: APIRequestContext): Promise<{ storyId: number; chatId: number }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, {
        data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.' },
    });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    const made = await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall, grey eyes.', personality: 'Guarded and dry.', voice: 'Short sentences.' },
    });
    expect(made.ok()).toBe(true);
    const chat = await request.post(`/api/stories/${storyId}/chats`);
    expect(chat.ok()).toBe(true);
    return { storyId, chatId: (await chat.json()).id as number };
}

/** Answers /api/usage with the text pool below zero, as on the day OpenRouter's credit ran out. */
async function textUsedUp(page: Page): Promise<void> {
    const pool = (remainingUsd: number, lowCredit: boolean) => ({ spentUsd: 5, calls: 3, byKind: [], remainingUsd, capUsd: 5.85, lowCreditPercent: 20, lowCredit });
    await page.route('**/api/usage', (route) => route.fulfill({ json: { month: '2026-11', pools: { text: pool(-0.01, true), image: pool(8, false) } } }));
}

test('H1: the door fits a 360px phone, its rows and switches inside the screen', async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        const sheet = page.getByRole('dialog');
        for (const item of ['Pictures', 'Characters think for themselves'] as const) {
            const control = await doorItem(page, item);
            await expect(control).toBeVisible();
            expect(await sheet.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
            const box = (await control.boundingBox())!;
            expect(box.x + box.width).toBeLessThanOrEqual(360);
            await closeDoor(page);
        }
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test('H2: text credit below zero reads "used up", once, on Me and in the Chat', async ({ page, request }) => {
    await textUsedUp(page);
    await page.goto('/me');
    const usage = page.getByRole('link', { name: /^Usage/ });
    await expect(usage).toContainText('Text credit is used up, so you can read but not send.');
    await expect(usage).not.toContainText('$-0.01');
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Me, credit is used up' })).toBeVisible();

    // In a Chat the composer says it, once.
    const { storyId, chatId } = await createChat(request);
    try {
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await expect(page.getByText('Boots off, keeper.')).toBeVisible();
        await expect(page.getByText('Text credit is used up, so you can read but not send.')).toHaveCount(1);
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});

test("M3: a Character's profile opens on their name, above the picture", async ({ page, request }) => {
    const { storyId, chatId } = await createChat(request);
    try {
        await page.goto(`/stories/${storyId}/chats/${chatId}`);
        await page.getByRole('button', { name: 'Profile of Mira' }).first().tap();
        const sheet = page.getByRole('dialog', { name: 'Mira' });
        const name = sheet.getByRole('heading', { name: 'Mira', level: 2 });
        await expect(name).toBeVisible();
        const nameTop = (await name.boundingBox())!.y;
        const appearanceTop = (await sheet.getByRole('heading', { name: 'Appearance' }).boundingBox())!.y;
        expect(nameTop).toBeLessThan(appearanceTop);
        await expect(name).toBeInViewport();
    } finally {
        await request.delete(`/api/stories/${storyId}`);
    }
});
