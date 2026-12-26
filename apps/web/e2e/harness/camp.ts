import { APIRequestContext, expect, Page } from '@playwright/test';

const FAKE = '/api/testing/fake-gateway';

/** A picture of one colour, as base64 PNG. */
export async function picture(page: Page, colour: string): Promise<string> {
    const dataUrl = await page.evaluate((fill) => {
        const canvas = document.createElement('canvas');
        canvas.width = 200;
        canvas.height = 300;
        const context = canvas.getContext('2d')!;
        context.fillStyle = fill;
        context.fillRect(0, 0, 200, 300);
        return canvas.toDataURL('image/png');
    }, colour);
    return dataUrl.split(',')[1];
}

const HAPPY: [string, string, string][] = [
    ['Nara', 'joy', '#ffc46b'],
    ['Kai', 'joy', '#5fd0c5'],
];

/** Nara (with a Reference image) and Kai (uploaded Expressions only) in a Chat with the stage dressed; Tam has no picture. */
export async function campChat(page: Page, request: APIRequestContext, expressions = HAPPY): Promise<{ storyId: number; chatId: number; chat: string }> {
    await page.goto('/settings');
    // What the test before it left unused (a stopped reply's Judge) would answer this one's first turn, with no feelings.
    await request.delete(FAKE);
    const storyId = (await (await request.post('/api/stories', { data: { title: 'The Steppe' } })).json()).id as number;
    await request.patch(`/api/stories/${storyId}`, { data: { setting: 'A camp on the steppe.', opening: 'The fire is low.\n\n@Tam: Who goes there?\n\n@Nara: Stay a while.' } });
    await request.patch(`/api/stories/${storyId}/role`, { data: { name: 'Ash', description: 'A guest.' } });
    const ids: Record<string, number> = {};
    for (const name of ['Nara', 'Kai', 'Tam']) {
        const made = await request.post(`/api/stories/${storyId}/characters`, { data: { name, appearance: 'Tall, dark hair.', personality: 'Warm.', voice: 'Low.' } });
        ids[name] = ((await made.json()).characters as { id: number; name: string }[]).find((one) => one.name === name)!.id;
    }
    await request.post(`${FAKE}/image`, { data: { kind: 'reference_image', replies: [{}, {}, {}] } });
    const round = await (await request.post(`/api/stories/${storyId}/characters/${ids.Nara}/reference-image/candidates`)).json();
    expect((await request.put(`/api/stories/${storyId}/characters/${ids.Nara}/reference-image`, { data: { candidateId: round.candidates[0].id } })).ok()).toBe(true);
    for (const [name, emotion, colour] of expressions) {
        const put = await request.put(`/api/stories/${storyId}/characters/${ids[name]}/expressions/${emotion}`, {
            multipart: { image: { name: `${emotion}.png`, mimeType: 'image/png', buffer: Buffer.from(await picture(page, colour), 'base64') } },
        });
        expect(put.ok()).toBe(true);
    }
    const chatId = (await (await request.post(`/api/stories/${storyId}/chats`)).json()).id as number;
    // Streamed as written: the Reply check, on by default, shows only the checked reply.
    await request.patch(`/api/stories/${storyId}/chats/${chatId}`, { data: { checkReplies: false, dressStage: true } });
    return { storyId, chatId, chat: `/api/stories/${storyId}/chats/${chatId}` };
}
