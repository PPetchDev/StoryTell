import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { ModelRefusalError, ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { wardrobePrompt } from '../src/manager/story/wardrobe-prompt.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { AccountRole } from '../src/model/account/entities/account.entity.js';
import { readChunks, readText } from '../src/manager/character-card/card-png.js';
import { pngImage } from './harness/card-files.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Wardrobe References (.scratch/outfit-references/spec.md), issues 01 and 02: a Character's Wardrobes
 * through the HTTP API (create, the four-Wardrobe limit, update, delete, copy with Duplicate, never in
 * a card), and drawing a Wardrobe's picture from the Reference image on the author's press, with the
 * Model gateway faked: no call ever reaches Alibaba.
 */

interface Wardrobe {
    id: number;
    name: string;
    words: string;
    imagePath: string | null;
    stale: boolean;
}

interface Story {
    id: number;
    title: string;
    characters: Array<{ id: number; name: string; referenceImagePath: string | null; wardrobes: Wardrobe[] }>;
}

function jpeg(label: string): Buffer {
    return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label)]);
}

function png(label: string): Buffer {
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(label)]);
}

const DAY_TO_DAY = { name: 'Day to day', words: 'A plain linen dress, sleeves rolled, a leather belt.' };
const COURT = { name: 'Court', words: 'A silver gown and a thin crown.' };

describe('Wardrobe References', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => {
        t.gateway.reset();
        t.gateway.alibaba = true;
    });

    afterAll(async () => {
        await t.close();
    });

    async function filesUnder(prefix: string): Promise<string[]> {
        const entries = await readdir(t.imageDir, { recursive: true, withFileTypes: true }).catch(() => []);
        return entries
            .filter((entry) => entry.isFile())
            .map((entry) => path.relative(t.imageDir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
            .filter((file) => file.startsWith(prefix))
            .sort();
    }

    /** A Story with one Character, Mireille, with a Reference image unless told otherwise. */
    async function createCharacter(withReference = true): Promise<{ storyId: number; characterId: number }> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Moonfox' }).expect(201)).body.id as number;
        const added = await t.http
            .post(`/api/stories/${storyId}/characters`)
            .send({ name: 'Mireille', appearance: 'Silver hair, fox ears.', personality: 'Warm.', voice: 'Soft.' })
            .expect(201);
        const characterId = added.body.characters[0].id as number;
        if (withReference) {
            await t.http.put(`/api/stories/${storyId}/characters/${characterId}/reference-image/upload`).attach('image', jpeg('mireille'), 'mireille.jpg').expect(200);
        }
        return { storyId, characterId };
    }

    const base = (storyId: number, characterId: number) => `/api/stories/${storyId}/characters/${characterId}/wardrobes`;
    const wardrobesOf = (story: Story, characterId?: number) => (characterId ? story.characters.find((c) => c.id === characterId)! : story.characters[0]).wardrobes;

    async function addWardrobe(storyId: number, characterId: number, fields: object = DAY_TO_DAY): Promise<Story> {
        return (await t.http.post(base(storyId, characterId)).send(fields).expect(201)).body as Story;
    }

    async function read(storyId: number): Promise<Story> {
        return (await t.http.get(`/api/stories/${storyId}`).expect(200)).body as Story;
    }

    describe('Wardrobes: table, response and endpoints', () => {
        it('creates Wardrobes in order, each with its words and no picture, and every Character answers its list', async () => {
            const { storyId, characterId } = await createCharacter();
            expect(wardrobesOf(await read(storyId))).toEqual([]);

            await addWardrobe(storyId, characterId, { name: '  Day to day ', words: DAY_TO_DAY.words });
            const story = await addWardrobe(storyId, characterId, COURT);

            expect(wardrobesOf(story).map(({ id: _id, ...rest }) => rest)).toEqual([
                { name: 'Day to day', words: DAY_TO_DAY.words, imagePath: null, stale: false },
                { name: 'Court', words: COURT.words, imagePath: null, stale: false },
            ]);
            expect(wardrobesOf(await read(storyId))).toEqual(wardrobesOf(story));
        });

        it('refuses a fifth Wardrobe, a blank name and a name the Character already has in any case', async () => {
            const { storyId, characterId } = await createCharacter(false);
            for (const name of ['Day to day', 'Court', 'Riding', 'Night']) await addWardrobe(storyId, characterId, { name, words: `${name} clothes.` });

            const fifth = await t.http.post(base(storyId, characterId)).send({ name: 'Swim', words: 'A swimsuit.' }).expect(422);
            expect(fifth.body.error.message).toMatch(/at most 4 Wardrobes/);

            const other = await createCharacter(false);
            await addWardrobe(other.storyId, other.characterId);
            await t.http.post(base(other.storyId, other.characterId)).send({ name: '   ', words: 'Anything.' }).expect(422);
            const twice = await t.http.post(base(other.storyId, other.characterId)).send({ name: 'DAY TO DAY', words: 'Again.' }).expect(422);
            expect(twice.body.error.message).toMatch(/already has a Wardrobe named/);
            expect(wardrobesOf(await read(other.storyId))).toHaveLength(1);
        });

        it('updates a Wardrobe’s name, words and position, keeping the others in order', async () => {
            const { storyId, characterId } = await createCharacter(false);
            await addWardrobe(storyId, characterId, DAY_TO_DAY);
            await addWardrobe(storyId, characterId, COURT);
            const story = await addWardrobe(storyId, characterId, { name: 'Riding', words: 'Boots and a coat.' });
            const [day, court, riding] = wardrobesOf(story);

            const renamed = (await t.http.patch(`${base(storyId, characterId)}/${court.id}`).send({ name: 'Ball', words: 'A blue gown.' }).expect(200)).body as Story;
            expect(wardrobesOf(renamed)[1]).toEqual({ id: court.id, name: 'Ball', words: 'A blue gown.', imagePath: null, stale: false });

            const moved = (await t.http.patch(`${base(storyId, characterId)}/${riding.id}`).send({ position: 0 }).expect(200)).body as Story;
            expect(wardrobesOf(moved).map((wardrobe) => wardrobe.id)).toEqual([riding.id, day.id, court.id]);

            await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ position: 3 }).expect(422);
            await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ position: 4 }).expect(400);
            await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ name: 'riding' }).expect(422);
            await t.http.patch(`${base(storyId, characterId)}/${day.id + 100_000}`).send({ name: 'X' }).expect(404);
        });

        it('deletes a Wardrobe with its picture file, and the rest close up', async () => {
            const { storyId, characterId } = await createCharacter();
            await addWardrobe(storyId, characterId, DAY_TO_DAY);
            const [day, court] = wardrobesOf(await addWardrobe(storyId, characterId, COURT));
            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('dress'), mimeType: 'image/jpeg' } });
            const drawn = (await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201)).body as Story;
            const picture = wardrobesOf(drawn)[0].imagePath!;
            expect(await filesUnder(`wardrobes/story-${storyId}/`)).toEqual([picture]);

            const after = (await t.http.delete(`${base(storyId, characterId)}/${day.id}`).expect(200)).body as Story;
            expect(wardrobesOf(after).map((wardrobe) => wardrobe.id)).toEqual([court.id]);
            expect(await filesUnder(`wardrobes/story-${storyId}/`)).toEqual([]);
            // Its place is free again: four can still be made.
            for (const name of ['A', 'B', 'C']) await addWardrobe(storyId, characterId, { name, words: 'Clothes.' });
            await t.http.delete(`${base(storyId, characterId)}/${day.id}`).expect(404);
        });

        it('copies Wardrobes and their picture files with a duplicated Story, and deletes them with the Character and the Story', async () => {
            const { storyId, characterId } = await createCharacter();
            const [day] = wardrobesOf(await addWardrobe(storyId, characterId, DAY_TO_DAY));
            await addWardrobe(storyId, characterId, COURT);
            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('dress'), mimeType: 'image/jpeg' } });
            const source = wardrobesOf((await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201)).body as Story);
            await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ words: 'A plain wool dress.' }).expect(200);

            const copy = (await t.http.post(`/api/stories/${storyId}/duplicate`).expect(201)).body as Story;
            const copied = wardrobesOf(copy);
            expect(copied.map(({ name, words, stale }) => ({ name, words, stale }))).toEqual([
                { name: 'Day to day', words: 'A plain wool dress.', stale: true },
                { name: 'Court', words: COURT.words, stale: false },
            ]);
            expect(copied[0].imagePath).toMatch(new RegExp(`^wardrobes/story-${copy.id}/`));
            expect(copied[0].imagePath).not.toBe(source[0].imagePath);
            expect((await t.http.get(`/api/images/${copied[0].imagePath}`).expect(200)).body).toEqual(jpeg('dress'));

            // Deleting the source leaves the copy's file; removing the copy's Character takes it.
            await t.http.delete(`/api/stories/${storyId}`).expect(204);
            expect(await filesUnder(`wardrobes/story-${storyId}/`)).toEqual([]);
            expect(await filesUnder(`wardrobes/story-${copy.id}/`)).toEqual([copied[0].imagePath]);
            await t.http.delete(`/api/stories/${copy.id}/characters/${copy.characters[0].id}`).expect(200);
            expect(await filesUnder(`wardrobes/story-${copy.id}/`)).toEqual([]);
        });

        it('leaves Wardrobes out of the Character card export', async () => {
            const { storyId, characterId } = await createCharacter(false);
            await addWardrobe(storyId, characterId, { name: 'Moonlit robe', words: 'A midnight-blue robe stitched with stars.' });
            const response = await t.http
                .post(`/api/stories/${storyId}/characters/${characterId}/card`)
                .attach('image', pngImage(), 'card.png')
                .buffer(true)
                .parse((res, done) => {
                    const parts: Buffer[] = [];
                    res.on('data', (part: Buffer) => parts.push(part));
                    res.on('end', () => done(null, Buffer.concat(parts)));
                })
                .expect(200);
            const chunks = readChunks(response.body as Buffer);
            const text = ['chara', 'ccv3'].map((keyword) => Buffer.from(readText(chunks, keyword)!, 'base64').toString('utf8')).join('\n');
            expect(text).not.toMatch(/wardrobe/i);
            expect(text).not.toContain('Moonlit robe');
            expect(text).not.toContain('stitched with stars');
        });
    });

    describe('Drawing a Wardrobe’s picture', () => {
        it('writes the prompt of the hand test around the Wardrobe’s words', () => {
            expect(wardrobePrompt('  A plain linen dress  ')).toBe(
                [
                    'The same person as in the reference image: the same face, hair, build, ears, tail and art style,',
                    'the same pose, framing and plain background.',
                    'Change only the clothing to: A plain linen dress. Nothing else from the old outfit stays:',
                    'no gown, cape, gloves, sash, crown, tiara or jewellery unless named here.',
                    'A grown adult with adult proportions. No text, no watermark.',
                ].join('\n'),
            );
            expect(wardrobePrompt('Riding boots!')).toContain('Change only the clothing to: Riding boots! Nothing else');
        });

        it('sends the Reference image and the Wardrobe’s words to one Alibaba edit, stores the picture, and a redraw replaces it', async () => {
            const { storyId, characterId } = await createCharacter();
            const [day] = wardrobesOf(await addWardrobe(storyId, characterId));

            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('dress'), mimeType: 'image/jpeg' } });
            const first = wardrobesOf((await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201)).body as Story)[0];

            const calls = t.gateway.imageCalls();
            expect(calls).toHaveLength(1);
            expect(calls[0]).toEqual({
                kind: 'wardrobe_reference',
                prompt: wardrobePrompt(DAY_TO_DAY.words),
                referenceImages: [{ bytes: jpeg('mireille'), mimeType: 'image/jpeg' }],
                servedFor: { storyId },
            });
            expect(first.imagePath).toMatch(new RegExp(`^wardrobes/story-${storyId}/character-${characterId}-wardrobe-${day.id}-[0-9a-f]+\\.jpg$`));
            expect(first.stale).toBe(false);
            expect((await t.http.get(`/api/images/${first.imagePath}`).expect(200)).body).toEqual(jpeg('dress'));

            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: png('dress-again'), mimeType: 'image/png' } });
            const second = wardrobesOf((await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201)).body as Story)[0];
            expect(second.imagePath).not.toBe(first.imagePath);
            expect(second.imagePath).toMatch(/\.png$/);
            expect(await filesUnder(`wardrobes/story-${storyId}/`)).toEqual([second.imagePath]);
        });

        it('marks the picture stale once the words change, and fresh again when the words come back or it is redrawn', async () => {
            const { storyId, characterId } = await createCharacter();
            const [day] = wardrobesOf(await addWardrobe(storyId, characterId));
            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('dress'), mimeType: 'image/jpeg' } });
            await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201);

            const renamed = (await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ name: 'Everyday' }).expect(200)).body as Story;
            expect(wardrobesOf(renamed)[0].stale).toBe(false);
            const changed = (await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ words: 'A wool dress.' }).expect(200)).body as Story;
            expect(wardrobesOf(changed)[0].stale).toBe(true);
            const back = (await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ words: DAY_TO_DAY.words }).expect(200)).body as Story;
            expect(wardrobesOf(back)[0].stale).toBe(false);

            await t.http.patch(`${base(storyId, characterId)}/${day.id}`).send({ words: 'A wool dress.' }).expect(200);
            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('wool'), mimeType: 'image/jpeg' } });
            const redrawn = (await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201)).body as Story;
            expect(wardrobesOf(redrawn)[0].stale).toBe(false);
            expect(t.gateway.imageCalls().at(-1)!.prompt).toContain('Change only the clothing to: A wool dress. Nothing else');
        });

        it('removes the picture and its file, keeping the Wardrobe and its words', async () => {
            const { storyId, characterId } = await createCharacter();
            const [day] = wardrobesOf(await addWardrobe(storyId, characterId));
            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('dress'), mimeType: 'image/jpeg' } });
            await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201);

            const after = (await t.http.delete(`${base(storyId, characterId)}/${day.id}/picture`).expect(200)).body as Story;
            expect(wardrobesOf(after)).toEqual([{ id: day.id, name: DAY_TO_DAY.name, words: DAY_TO_DAY.words, imagePath: null, stale: false }]);
            expect(await filesUnder(`wardrobes/story-${storyId}/`)).toEqual([]);
            // No picture: nothing to remove, and still no error.
            await t.http.delete(`${base(storyId, characterId)}/${day.id}/picture`).expect(200);
        });

        it('answers each failure in words and keeps the picture it had', async () => {
            const { storyId, characterId } = await createCharacter();
            const [day] = wardrobesOf(await addWardrobe(storyId, characterId));
            t.gateway.scriptImage('wardrobe_reference', { image: { bytes: jpeg('dress'), mimeType: 'image/jpeg' } });
            const kept = wardrobesOf((await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(201)).body as Story)[0].imagePath;

            t.gateway.scriptImage('wardrobe_reference', new ModelRefusalError('Alibaba: Green net check rejected image (output)'));
            const refused = await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(422);
            expect(refused.body.error.message).toBe('Alibaba: Green net check rejected image (output)');

            t.gateway.scriptImage('wardrobe_reference', new ProviderOutageError('Alibaba: the request timed out.'));
            const down = await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(502);
            expect(down.body.error.message).toBe('Alibaba: the request timed out.');

            // One call per press: never retried, never sent elsewhere.
            expect(t.gateway.imageCalls().map((call) => call.kind)).toEqual(['wardrobe_reference', 'wardrobe_reference', 'wardrobe_reference']);
            expect(wardrobesOf(await read(storyId))[0].imagePath).toBe(kept);
            expect(await filesUnder(`wardrobes/story-${storyId}/`)).toEqual([kept]);
        });

        it('refuses before any call without a Reference image, without an Alibaba key, or with no words', async () => {
            const bare = await createCharacter(false);
            const [noPicture] = wardrobesOf(await addWardrobe(bare.storyId, bare.characterId));
            const noReference = await t.http.post(`${base(bare.storyId, bare.characterId)}/${noPicture.id}/draw`).expect(409);
            expect(noReference.body.error.message).toMatch(/Reference image/);

            const { storyId, characterId } = await createCharacter();
            const [day] = wardrobesOf(await addWardrobe(storyId, characterId));
            t.gateway.alibaba = false;
            const noKey = await t.http.post(`${base(storyId, characterId)}/${day.id}/draw`).expect(409);
            expect(noKey.body.error.message).toMatch(/Alibaba key/);
            t.gateway.alibaba = true;

            const [, blank] = wardrobesOf(await addWardrobe(storyId, characterId, { name: 'Unwritten', words: '' }));
            await t.http.post(`${base(storyId, characterId)}/${blank.id}/draw`).expect(422);
            await t.http.post(`${base(storyId, characterId)}/${day.id + 100_000}/draw`).expect(404);

            expect(t.gateway.imageCalls()).toEqual([]);
        });
    });
});

describe('Wardrobe References: only the Story’s owner', () => {
    const SECRET = 'y'.repeat(40);
    const DAY = 24 * 60 * 60 * 1000;
    let t: TestApp;
    let owner: string;
    let member: string;

    beforeAll(async () => {
        t = await startTestApp({ loginPassword: 'moonfox-keeper-1890', sessionSecret: SECRET });
        const accounts = t.app.get(AccountModelService);
        const other = await accounts.save({ email: 'airi@example.com', role: AccountRole.Member, monthlyCapUsd: 5 });
        const cookie = (id: number) => `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), id, Date.now() + 60 * DAY)}`;
        owner = cookie(accounts.owner.id);
        member = cookie(other.id);
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    it('answers another Account as if the Story were not there, for every Wardrobe route, and changes nothing', async () => {
        const storyId = (await t.http.post('/api/stories').set('Cookie', owner).send({ title: 'The Moonfox' }).expect(201)).body.id as number;
        const added = await t.http.post(`/api/stories/${storyId}/characters`).set('Cookie', owner).send({ name: 'Mireille' }).expect(201);
        const characterId = added.body.characters[0].id as number;
        await t.http.put(`/api/stories/${storyId}/characters/${characterId}/reference-image/upload`).set('Cookie', owner).attach('image', jpeg('mireille'), 'm.jpg').expect(200);
        const wardrobes = `/api/stories/${storyId}/characters/${characterId}/wardrobes`;
        const wardrobeId = (await t.http.post(wardrobes).set('Cookie', owner).send(DAY_TO_DAY).expect(201)).body.characters[0].wardrobes[0].id as number;

        await t.http.post(wardrobes).set('Cookie', member).send(COURT).expect(404);
        await t.http.patch(`${wardrobes}/${wardrobeId}`).set('Cookie', member).send({ name: 'Mine' }).expect(404);
        await t.http.post(`${wardrobes}/${wardrobeId}/draw`).set('Cookie', member).expect(404);
        await t.http.delete(`${wardrobes}/${wardrobeId}/picture`).set('Cookie', member).expect(404);
        await t.http.delete(`${wardrobes}/${wardrobeId}`).set('Cookie', member).expect(404);

        expect(t.gateway.imageCalls()).toEqual([]);
        const story = (await t.http.get(`/api/stories/${storyId}`).set('Cookie', owner).expect(200)).body as Story;
        expect(story.characters[0].wardrobes.map(({ name, words }) => ({ name, words }))).toEqual([DAY_TO_DAY]);
    });
});
