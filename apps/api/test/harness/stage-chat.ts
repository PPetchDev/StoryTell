import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';

import { StageManagerService } from '../../src/manager/chat/stage/stage.service.js';
import type { TestApp } from './test-app.js';

/** A picture's bytes that read as a JPEG and say which one they are. */
export function jpeg(label: string): Buffer {
    return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label)]);
}

export const picture = (label: string, delayMs?: number) => ({ image: { bytes: jpeg(label), mimeType: 'image/jpeg' }, ...(delayMs ? { delayMs } : {}) });

export interface StageView {
    placePicturePath: string | null;
    outfits: { characterId: number; sprites: { emotion: string; imagePath: string; cutOut: boolean }[] }[];
    places: { messageId: number | null; imagePath: string | null }[];
    drawing: number;
}

export interface StageChat {
    id: number;
    stage: StageView | null;
    messages: { id: number; kind: string; judge?: { status: string } | null; memory?: { status: string } | null }[];
}

export function judgement(fields: Record<string, unknown> = {}): string {
    return JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, ...fields });
}

/** A Story whose Opening is Nara's line, with Nara and, when named, others; each has a Reference image `<name>`. */
export async function stageStory(t: TestApp, names: string[] = ['Nara']): Promise<{ storyId: number; ids: Record<string, number> }> {
    const storyId = (await t.http.post('/api/stories').send({ title: 'The Steppe' }).expect(201)).body.id as number;
    await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A camp on the steppe.', opening: '@Nara: Stay a while.' }).expect(200);
    await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'A guest.' }).expect(200);
    const ids: Record<string, number> = {};
    for (const name of names) {
        const { body } = await t.http.post(`/api/stories/${storyId}/characters`).send({ name, appearance: 'Tall, wears a linen shift.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        ids[name] = (body.characters as { id: number; name: string }[]).find((character) => character.name === name)!.id;
        const file = `reference-images/story-${storyId}/${name}.jpg`;
        await mkdir(path.dirname(path.join(t.imageDir, file)), { recursive: true });
        await writeFile(path.join(t.imageDir, file), jpeg(name));
        await t.app.get(DataSource).query(`UPDATE "character" SET "reference_image_path" = $2 WHERE "id" = $1`, [ids[name], file]);
    }
    return { storyId, ids };
}

export async function stageChat(t: TestApp, storyId: number, dressStage = true): Promise<number> {
    const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
    if (dressStage) await t.http.patch(`/api/stories/${storyId}/chats/${chatId}`).send({ dressStage: true }).expect(200);
    await t.app.get(StageManagerService).idle(chatId);
    return chatId;
}

export async function readChat(t: TestApp, storyId: number, chatId: number): Promise<StageChat> {
    return (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body as StageChat;
}

/** Waits for the newest reply's background calls, then for the stage. */
export async function settledChat(t: TestApp, storyId: number, chatId: number): Promise<StageChat> {
    const deadline = Date.now() + 5_000;
    for (;;) {
        const last = (await readChat(t, storyId, chatId)).messages.at(-1)!;
        if (last.judge?.status !== 'pending' && last.memory?.status !== 'pending') break;
        if (Date.now() > deadline) throw new Error('did not settle');
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await t.app.get(StageManagerService).idle(chatId);
    return readChat(t, storyId, chatId);
}

/** Plays a turn whose Judge answers `judge`, and waits for the judge and the stage. */
export async function playTurn(t: TestApp, storyId: number, chatId: number, judge: string): Promise<StageChat> {
    t.gateway.scriptText('turn', { text: '@Nara: You came back.', model: 'glm-5.3' });
    t.gateway.scriptText('judge', judge);
    t.gateway.scriptText('memory_extraction', '{"operations":[]}');
    await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'Hello.' }).expect(201);
    return settledChat(t, storyId, chatId);
}

/** A route to a host that costs nothing, for a slot in Settings. */
export const FREE_ROUTE = { provider: 'modelscope', model: 'Qwen/Qwen-Image-2.1' } as const;
