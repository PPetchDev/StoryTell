import { APIRequestContext, expect } from '@playwright/test';
import { takeSnapshot } from './snapshot';

const FAKE = '/api/testing/fake-gateway';
const SCENE = JSON.stringify({ in_frame: ['Mira'], scene: 'Mira by the window in an oilskin coat.' });

/**
 * A playable Story with one Chat per entry of `perChat`, each with that many finished Snapshots
 * of its Opening, made through the API in order. Returns the Story's id and the Chats' ids.
 */
export async function storyWithSnapshots(request: APIRequestContext, title: string, perChat: number[]): Promise<{ storyId: number; chatIds: number[] }> {
    const total = perChat.reduce((sum, count) => sum + count, 0);
    await request.delete(FAKE);
    await request.post(`${FAKE}/text`, { data: { kind: 'snapshot_prompt', replies: Array(total).fill(SCENE) } });
    await request.post(`${FAKE}/image`, { data: { kind: 'snapshot_image', replies: Array(total).fill({}) } });

    const created = await request.post('/api/stories', { data: { title, imageStyle: 'ink wash, muted' } });
    expect(created.ok()).toBe(true);
    const storyId = (await created.json()).id as number;
    await request.patch(`/api/stories/${storyId}`, {
        data: { setting: 'A lighthouse on a storm-cut island.', opening: 'Rain on the glass.\n\n@Mira: Boots off.' },
    });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'The new keeper.' } });
    await request.post(`/api/stories/${storyId}/characters`, {
        data: { name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short sentences.' },
    });
    const chatIds: number[] = [];
    for (const count of perChat) {
        const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
        chatIds.push(chatId);
        const snapshots = `/api/stories/${storyId}/chats/${chatId}/snapshots`;
        for (let i = 0; i < count; i++) {
            expect((await takeSnapshot(request, storyId, chatId, `shot ${i}`)).ok()).toBe(true);
            await expect
                .poll(async () => ((await (await request.get(snapshots)).json()) as { jobs: unknown[] }).jobs.length)
                .toBe(0);
        }
    }
    return { storyId, chatIds };
}
