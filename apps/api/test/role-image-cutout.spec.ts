import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Role image cut-out (.scratch/role-image-cutout/spec.md): the Role's picture with its background
 * taken away, uploaded or made in the app, dropped with the picture it was cut from, copied by
 * Duplicate, deleted with the Story, and named in a Chat for the stage.
 */

interface Story {
    id: number;
    role: { id: number; imagePath: string | null; imageCutoutPath: string | null };
}

function png(label: string): Buffer {
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(label)]);
}

async function filesUnder(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .sort();
}

describe('Role image cut-out', () => {
    let t: TestApp;
    let seeThrough: Buffer;
    let opaque: Buffer;

    beforeAll(async () => {
        t = await startTestApp();
        seeThrough = await sharp({ create: { width: 4, height: 6, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
        opaque = await sharp({ create: { width: 4, height: 6, channels: 3, background: { r: 9, g: 9, b: 9 } } }).png().toBuffer();
    });

    beforeEach(async () => {
        for (const entry of await readdir(t.imageDir)) await rm(path.join(t.imageDir, entry), { recursive: true, force: true });
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    async function storyWithRole(picture = true): Promise<Story> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Moon Road' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A nine-tailed fox.' }).expect(200);
        if (picture) await t.http.put(`/api/stories/${storyId}/role/image`).attach('image', png('rin'), 'rin.png').expect(200);
        return (await t.http.get(`/api/stories/${storyId}`).expect(200)).body as Story;
    }

    const cutoutUrl = (storyId: number) => `/api/stories/${storyId}/role/image/cutout`;
    const uploadCutout = (storyId: number, bytes: Buffer) => t.http.put(cutoutUrl(storyId)).attach('image', bytes, 'cut.png');

    it('takes an uploaded see-through cut-out, refusing one without a picture or with no see-through pixel; another replaces it', async () => {
        const bare = await storyWithRole(false);
        expect(bare.role.imageCutoutPath).toBeNull();
        expect((await uploadCutout(bare.id, seeThrough).expect(409)).body.error.code).toBe('409.003.165');

        const story = await storyWithRole();
        expect(story.role.imageCutoutPath).toBeNull();
        expect((await uploadCutout(story.id, opaque).expect(415)).body.error.code).toBe('415.002.014');
        expect((await t.http.put(cutoutUrl(story.id)).expect(400)).body.error.code).toBe('400.002.008');

        const first = ((await uploadCutout(story.id, seeThrough).expect(200)).body as Story).role.imageCutoutPath!;
        expect(first).toMatch(new RegExp(`^role-images/story-${story.id}/picture-cutout-[0-9a-f]+\\.png$`));
        expect((await t.http.get(`/api/images/${first}`).expect(200)).headers['content-type']).toBe('image/png');
        const second = ((await uploadCutout(story.id, seeThrough).expect(200)).body as Story).role.imageCutoutPath!;
        expect(second).not.toBe(first);
        const files = await filesUnder(t.imageDir);
        expect(files).toContain(second);
        expect(files).not.toContain(first);
        expect(t.gateway.imageCalls()).toEqual([]);
        // Editing the Role's text keeps it.
        expect((await t.http.patch(`/api/stories/${story.id}/role`).send({ description: 'Changed.' }).expect(200)).body.role.imageCutoutPath).toBe(second);
    });

    it('makes one in the app from the picture, by the maker asked for', async () => {
        const bare = await storyWithRole(false);
        expect((await t.http.post(cutoutUrl(bare.id)).expect(409)).body.error.code).toBe('409.003.165');

        const story = await storyWithRole();
        const made = ((await t.http.post(cutoutUrl(story.id)).expect(201)).body as Story).role.imageCutoutPath!;
        expect(made).toMatch(new RegExp(`^role-images/story-${story.id}/picture-cutout-[0-9a-f]+\\.png$`));
        const [call] = t.gateway.imageCalls();
        expect(call).toMatchObject({ kind: 'image_cutout', prompt: '', servedFor: { storyId: story.id } });
        expect(call.referenceImages).toEqual([{ bytes: png('rin'), mimeType: 'image/png' }]);
        expect(call.cutoutBy).toBeUndefined();

        const soft = ((await t.http.post(`${cutoutUrl(story.id)}?with=soft`).expect(201)).body as Story).role.imageCutoutPath!;
        expect(soft).not.toBe(made);
        expect(t.gateway.imageCalls()[1].cutoutBy).toBe('soft');
        expect(await filesUnder(t.imageDir)).not.toContain(made);
        await t.http.post(`${cutoutUrl(story.id)}?with=paint`).expect(400);
    });

    it('a new picture and a cleared one each drop the cut-out and delete its file', async () => {
        const story = await storyWithRole();
        const cut = ((await uploadCutout(story.id, seeThrough).expect(200)).body as Story).role.imageCutoutPath!;
        const replaced = (await t.http.put(`/api/stories/${story.id}/role/image`).attach('image', png('rin-new'), 'rin.png').expect(200)).body as Story;
        expect(replaced.role.imageCutoutPath).toBeNull();
        expect(await filesUnder(t.imageDir)).not.toContain(cut);

        const again = ((await uploadCutout(story.id, seeThrough).expect(200)).body as Story).role.imageCutoutPath!;
        expect((await t.http.delete(`/api/stories/${story.id}/role/image`).expect(200)).body.role.imageCutoutPath).toBeNull();
        expect(await filesUnder(t.imageDir)).not.toContain(again);
    });

    it("Duplicate gives the copy a cut-out of its own, of the copy's picture; deleting the Story deletes the file", async () => {
        const story = await storyWithRole();
        const cut = ((await uploadCutout(story.id, seeThrough).expect(200)).body as Story).role.imageCutoutPath!;
        const copy = (await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201)).body as Story;
        expect(copy.role.imageCutoutPath).toMatch(new RegExp(`^role-images/story-${copy.id}/picture-cutout-[0-9a-f]+\\.png$`));
        await t.http.get(`/api/images/${copy.role.imageCutoutPath}`).expect(200);

        await t.http.delete(`/api/stories/${story.id}`).expect(204);
        const files = await filesUnder(t.imageDir);
        expect(files).not.toContain(cut);
        expect(files).toContain(copy.role.imageCutoutPath);
        // A copy's new picture drops the copied cut-out too.
        await t.http.put(`/api/stories/${copy.id}/role/image`).attach('image', png('copy-new'), 'rin.png').expect(200);
        expect(await filesUnder(t.imageDir)).not.toContain(copy.role.imageCutoutPath);
    });

    it('a Chat names the cut-out for the stage, and drops it with the picture', async () => {
        const story = await storyWithRole();
        await t.http.patch(`/api/stories/${story.id}`).send({ setting: 'A silver forest.', opening: '@Mira: Who goes there?' }).expect(200);
        await t.http.post(`/api/stories/${story.id}/characters`).send({ name: 'Mira', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
        const chat = (await t.http.post(`/api/stories/${story.id}/chats`).expect(201)).body;
        expect(chat.roleImageCutoutPath).toBeNull();

        const cut = ((await uploadCutout(story.id, seeThrough).expect(200)).body as Story).role.imageCutoutPath!;
        const chatPath = `/api/stories/${story.id}/chats/${chat.id}`;
        expect((await t.http.get(chatPath).expect(200)).body.roleImageCutoutPath).toBe(cut);

        await t.http.put(`/api/stories/${story.id}/role/image`).attach('image', png('rin-new'), 'rin.png').expect(200);
        expect((await t.http.get(chatPath).expect(200)).body.roleImageCutoutPath).toBeNull();
    });
});
