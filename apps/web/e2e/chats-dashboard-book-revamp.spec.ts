import { APIRequestContext, expect, Page, test } from '@playwright/test';

import { openCard } from './harness/editor';
import { tapsCount } from './harness/second-tap';

// UI revamp page 4: the Chats list, Archived, Dashboard and Book
// (C:/Users/titiw/OpenBot/Shared/UI Design/briefs/2026-12-08-chats-dashboard-book.md), on a phone.
test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true });

const OPENING = 'The lamp went out an hour ago.\n\n@Mira: Boots off, keeper.';
const made: number[] = [];

const noSidewaysScroll = async (page: Page) =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
    );

async function story(
    request: APIRequestContext,
    chats: number,
): Promise<{ storyId: number; chatIds: number[] }> {
    const created = await request.post('/api/stories', { data: { title: 'The Lighthouse' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    made.push(storyId);
    await request.patch(`/api/stories/${storyId}`, {
        data: { setting: 'A lighthouse on a storm-cut island, 1890s.', opening: OPENING },
    });
    await request.patch(`/api/stories/${storyId}/role`, {
        data: { name: 'Ash', description: 'The new keeper.' },
    });
    await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' },
    });
    const chatIds: number[] = [];
    for (let at = 0; at < chats; at++)
        chatIds.push(
            (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number,
        );
    return { storyId, chatIds };
}

test.describe('Page 4: Chats, Archived, Dashboard, Book', () => {
    test.afterEach(async ({ request }) => {
        await request.delete('/api/testing/fake-gateway');
        for (const storyId of made.splice(0)) await request.delete(`/api/stories/${storyId}`);
    });

    test('the Chats list says what a Chat is, keeps its actions behind a 44px More menu, and Delete still asks', async ({
        page,
        request,
    }) => {
        const { storyId, chatIds } = await story(request, 2);
        await page.goto(`/stories/${storyId}/chats`);
        await expect(
            page.getByText('Each Chat is one playthrough. Open one to keep playing.'),
        ).toBeVisible();
        const chats = page.getByRole('list', { name: 'Chats' });
        for (const name of ['Rename', 'Archive', 'Delete'])
            await expect(chats.getByRole('button', { name: new RegExp(`^${name} `) })).toHaveCount(
                0,
            );
        const more = chats
            .locator(`[data-chat-id="${chatIds[0]}"]`)
            .getByRole('button', { name: /^Chat actions for/ });
        const box = (await more.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(320);
        await noSidewaysScroll(page);

        await more.tap();
        const menu = page.getByRole('dialog', { name: 'Chat actions' });
        for (const name of [/^Rename/, /^Archive/, /^Delete/]) {
            expect(
                (await menu.getByRole('button', { name }).boundingBox())!.height,
            ).toBeGreaterThanOrEqual(48);
        }
        // Delete asks first, in place, with Cancel as the safe choice.
        await menu.getByRole('button', { name: /^Delete/ }).tap();
        await expect(menu.getByRole('group', { name: /^Delete "/ })).toBeVisible();
        await menu.getByRole('button', { name: 'Cancel' }).tap();
        await expect(chats.getByRole('listitem')).toHaveCount(2);
        await menu.getByRole('button', { name: /^Delete/ }).tap();
        await menu
            .getByRole('group', { name: /^Delete "/ })
            .getByRole('button', { name: 'Delete' })
            .tap();
        await expect(chats.getByRole('listitem')).toHaveCount(1);
        await expect(page.getByRole('dialog', { name: 'Chat actions' })).toHaveCount(0);
    });

    test('Archived says how a Chat gets there, and Unarchive is 44px', async ({
        page,
        request,
    }) => {
        const { storyId, chatIds } = await story(request, 1);
        await page.goto(`/stories/${storyId}/chats/archived`);
        await expect(page.getByText('No archived Chats.')).toBeVisible();
        await expect(
            page.getByText(
                'Archive a Chat from its menu to keep it out of the list. You can bring it back any time.',
            ),
        ).toBeVisible();

        expect(
            (await request.post(`/api/stories/${storyId}/chats/${chatIds[0]}/archive`)).ok(),
        ).toBe(true);
        await page.reload();
        expect(
            (await page.getByRole('button', { name: /^Unarchive/ }).boundingBox())!.height,
        ).toBeGreaterThanOrEqual(44);
        await noSidewaysScroll(page);
    });

    test('the Dashboard links Go to the Message and Reply are 44px high', async ({
        page,
        request,
    }) => {
        const { storyId, chatIds } = await story(request, 0);
        const bond = JSON.stringify({
            bond_changes: [
                {
                    from: 'Mira',
                    to: 'user',
                    label: 'Curious',
                    description: 'She wonders.',
                    cause: 'Ash climbed the path.',
                },
            ],
            arc_steps: [],
            scene: { move_on: false, reason: 'Not yet.' },
        });
        await request.delete('/api/testing/fake-gateway');
        await request.post('/api/testing/fake-gateway/text', {
            data: {
                kind: 'turn',
                replies: [{ text: 'Mira looks up.\n\n@Mira: In this weather?', model: 'glm-5.3' }],
            },
        });
        await request.post('/api/testing/fake-gateway/text', {
            data: { kind: 'judge', replies: [bond] },
        });
        await request.post('/api/testing/fake-gateway/text', {
            data: { kind: 'memory_extraction', replies: ['{"operations":[]}'] },
        });
        const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json())
            .id as number;
        void chatIds;
        expect(
            (
                await request.post(`/api/stories/${storyId}/chats/${chatId}/messages`, {
                    data: { text: 'I climbed the path.' },
                })
            ).ok(),
        ).toBe(true);
        await expect
            .poll(
                async () =>
                    (await (await request.get(`/api/stories/${storyId}/chats/${chatId}`)).json())
                        .messages[2].judge.status as string,
            )
            .not.toBe('pending');

        await page.goto(`/stories/${storyId}/chats/${chatId}/dashboard`);
        // One folding row per Character on a phone (brief 6.3): about 56px closed, with their Bonds in one line.
        const characters = page.getByRole('region', { name: 'Characters', exact: true });
        const row = characters.getByRole('region', { name: 'Mira' });
        expect((await row.getByRole('button').boundingBox())!.height).toBeGreaterThanOrEqual(56);
        expect((await row.getByRole('button').boundingBox())!.height).toBeLessThanOrEqual(72);
        await expect(row).toContainText('Ash: Curious');
        await expect(page.getByRole('region', { name: 'How the Characters feel' })).toBeHidden();
        const mira = await openCard(characters, 'Mira');
        await expect(mira.getByRole('region', { name: 'How they feel' })).toBeVisible();
        await expect(mira.getByRole('region', { name: "How they've changed" })).toBeVisible();
        const group = mira.getByRole('group', { name: 'Mira toward Ash' });
        await tapsCount(page);
        await group.locator('summary').tap();
        expect(
            (await group.getByRole('link', { name: 'Go to the Message' }).first().boundingBox())!
                .height,
        ).toBeGreaterThanOrEqual(44);
        const updates = page.getByRole('region', { name: 'Updates' });
        await tapsCount(page);
        await updates.locator('summary').tap();
        expect(
            (await updates
                .getByRole('link', { name: /^Reply \d+/ })
                .first()
                .boundingBox())!.height,
        ).toBeGreaterThanOrEqual(44);
        await noSidewaysScroll(page);
    });
});
