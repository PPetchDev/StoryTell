import { rm } from 'node:fs/promises';
import path from 'node:path';

import {
    parseSnapshotScene,
    pickedWardrobe,
    SnapshotPromptInput,
    snapshotImagePrompt,
    snapshotPromptMessages,
} from '../src/manager/snapshot/prompt.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Wardrobe References, issue 03 (.scratch/outfit-references/spec.md, "Scene writer" and "Image call"):
 * the scene writer sees each Character's Wardrobes and picks one by name, and the Snapshot sends the
 * picked Wardrobe's picture in place of the Reference image. A Character with no Wardrobes is drawn
 * exactly as before. The Model gateway is faked: nothing reaches Alibaba or Venice.
 */

const DAY_TO_DAY = { name: 'Day to day', words: 'A plain linen dress, sleeves rolled, a leather belt.' };
const COURT = { name: 'Court', words: 'A silver gown and a thin crown.' };

function input(fields: Partial<SnapshotPromptInput> = {}): SnapshotPromptInput {
    return {
        identity: { name: 'Rin', description: 'A fox spirit.' },
        setting: 'The palace of Selvaria.',
        imageStyle: 'soft anime, cel shading',
        cast: [{ name: 'Mireille', appearance: 'Silver hair, fox ears.' }],
        memories: [],
        messages: [{ speaker: 'Story', text: 'Breakfast in the kitchen.' }],
        hint: '',
        hintNames: [],
        ...fields,
    };
}

const userText = (messages: ReturnType<typeof snapshotPromptMessages>) => messages[1].content;
const systemText = (messages: ReturnType<typeof snapshotPromptMessages>) => messages[0].content;

describe('Snapshot Wardrobes: the prompts', () => {
    it('lists a Character’s Wardrobes by name with their words, after the Appearance and the tracked outfit', () => {
        const messages = snapshotPromptMessages(
            input({ cast: [{ name: 'Mireille', appearance: 'Silver hair, fox ears.', outfit: 'a muddy riding coat', wardrobes: [DAY_TO_DAY, COURT] }] }),
        );
        expect(userText(messages)).toContain(
            '- Mireille: Silver hair, fox ears. Wearing right now: a muddy riding coat. ' +
                'Wardrobes: "Day to day": A plain linen dress, sleeves rolled, a leather belt. "Court": A silver gown and a thin crown.',
        );
    });

    it('tells the writer how to pick, and asks for the pick per Character in "wardrobes"', () => {
        const messages = snapshotPromptMessages(input({ cast: [{ name: 'Mireille', appearance: 'Silver hair.', wardrobes: [DAY_TO_DAY, COURT] }, { name: 'Kai', appearance: 'Tall.' }] }));
        const user = userText(messages);
        expect(user).toContain('What the story has them wearing wins: when it matches one of their Wardrobes, pick that one; when it matches none, pick none.');
        expect(user).toContain('With nothing tracked, pick the Wardrobe that fits this place, the time and the occasion.');
        expect(user).toContain('A picked Wardrobe replaces every piece of clothing and jewellery their Appearance describes; name it and its clothing in "scene".');
        expect(user).toContain('When none fits, pick none (null) and describe their clothing as the rules say.');
        // Only Characters with Wardrobes are asked for a pick.
        expect(systemText(messages)).toContain('"wardrobes":{"Mireille":"a Wardrobe name or null"}');
    });

    it('writes exactly today’s prompt for a cast with no Wardrobes', () => {
        const today = snapshotPromptMessages(input());
        expect(snapshotPromptMessages(input({ cast: [{ name: 'Mireille', appearance: 'Silver hair, fox ears.', wardrobes: [] }] }))).toEqual(today);
        expect(JSON.stringify(today)).not.toMatch(/wardrobe/i);
    });

    it('reads the writer’s picks; a name the Character has not, a non-string or a missing pick counts as none', () => {
        const scene = parseSnapshotScene(JSON.stringify({ in_frame: ['Mireille'], scene: 'Breakfast.', wardrobes: { mireille: 'day TO day', Kai: 'Ball gown', Tamsin: null, Odile: 3 } }));
        expect(scene.wardrobePicks).toEqual({ mireille: 'day TO day', Kai: 'Ball gown', Tamsin: null });
        const mireille = { name: 'Mireille', wardrobes: [DAY_TO_DAY, COURT] };
        expect(pickedWardrobe(mireille, scene.wardrobePicks)).toBe(DAY_TO_DAY);
        expect(pickedWardrobe({ name: 'Kai', wardrobes: [COURT] }, scene.wardrobePicks)).toBeNull();
        expect(pickedWardrobe({ name: 'Tamsin', wardrobes: [COURT] }, scene.wardrobePicks)).toBeNull();
        expect(pickedWardrobe({ name: 'Odile', wardrobes: [COURT] }, scene.wardrobePicks)).toBeNull();
        expect(pickedWardrobe({ name: 'Ines', wardrobes: [COURT] }, scene.wardrobePicks)).toBeNull();
        expect(parseSnapshotScene(JSON.stringify({ in_frame: [], scene: 'An empty hall.' })).wardrobePicks).toEqual({});
    });

    const base = { identityName: 'Rin', scene: 'Mireille pours tea.', imageStyle: 'soft anime', pictureRating: '16+' as const };

    it('draws a Character from a Wardrobe picture as the same person, wearing exactly its clothing', () => {
        const prompt = snapshotImagePrompt({
            ...base,
            inFrame: [{ name: 'Mireille', appearance: 'Silver hair, a court gown.', referenceImage: 1, wardrobe: { ...DAY_TO_DAY, fromPicture: true } }],
        });
        expect(prompt).toContain(
            '- Mireille, the same person as in reference image 1, wearing exactly the clothing that reference image shows (their "Day to day" Wardrobe: A plain linen dress, sleeves rolled, a leather belt.), ' +
                'with the same face, hair, build and art style, in the pose the scene gives (never the reference image\'s pose, framing or plain background), ' +
                'drawn as a grown adult with an adult face and adult body proportions. Appearance: Silver hair, a court gown. ' +
                'The Wardrobe replaces any clothing or jewellery the Appearance names.',
        );
        // The Picture rating still holds.
        expect(prompt).toContain('Rated 16+: nobody is nude and no sexual act is shown, unless the scene above describes it.');
    });

    it('names a picked Wardrobe’s words when it is drawn from the Reference image', () => {
        const prompt = snapshotImagePrompt({ ...base, inFrame: [{ name: 'Mireille', appearance: 'Silver hair.', referenceImage: 1, wardrobe: { ...COURT, fromPicture: false } }] });
        expect(prompt).toContain(
            "- Mireille, the same person as in reference image 1, with the same face, hair, build and art style, in the pose and clothing the scene gives (never the reference image's pose, clothing, framing or plain background), " +
                'drawn as a grown adult with an adult face and adult body proportions. Appearance: Silver hair. ' +
                'Wearing their "Court" Wardrobe: A silver gown and a thin crown. The Wardrobe replaces any clothing or jewellery the Appearance names.',
        );
    });

    it('draws a Character with no Wardrobe picked exactly as before', () => {
        const inFrame = [{ name: 'Mireille', appearance: 'Silver hair.', referenceImage: 1 }];
        expect(snapshotImagePrompt({ ...base, inFrame: [{ ...inFrame[0], wardrobe: null }] })).toBe(snapshotImagePrompt({ ...base, inFrame }));
        expect(snapshotImagePrompt({ ...base, inFrame })).not.toMatch(/wardrobe/i);
    });
});

describe('Snapshot Wardrobes: a Snapshot press', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const REFERENCE = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('mireille-reference')]);
    const DRESS = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('day-to-day-dress')]);

    interface Wardrobe {
        id: number;
        name: string;
        imagePath: string | null;
    }

    /**
     * A playable Story with Mireille (a Reference image, a drawn "Day to day" Wardrobe and an undrawn
     * "Court") and Kai (no Wardrobes), and a Chat at its Opening.
     */
    async function setUp(): Promise<{ storyId: number; chatId: number; wardrobes: Wardrobe[] }> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Moonfox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'The palace of Selvaria.', opening: 'The kitchen is warm.\n\n@Mireille: Tea?' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        const added = await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mireille', appearance: 'Silver hair, fox ears.', personality: 'Warm.', voice: 'Soft.' }).expect(201);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Kai', appearance: 'Tall, sunburnt.', personality: 'Nosy.', voice: 'Rambling.' }).expect(201);
        const mireille = added.body.characters[0].id as number;
        await t.http.put(`/api/stories/${storyId}/characters/${mireille}/reference-image/upload`).attach('image', REFERENCE, 'mireille.jpg').expect(200);
        const wardrobesPath = `/api/stories/${storyId}/characters/${mireille}/wardrobes`;
        const day = (await t.http.post(wardrobesPath).send(DAY_TO_DAY).expect(201)).body.characters[0].wardrobes[0].id as number;
        await t.http.post(wardrobesPath).send(COURT).expect(201);
        t.gateway.scriptImage('wardrobe_reference', { image: { bytes: DRESS, mimeType: 'image/jpeg' } });
        const drawn = await t.http.post(`${wardrobesPath}/${day}/draw`).expect(201);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        t.gateway.reset();
        return { storyId, chatId, wardrobes: drawn.body.characters[0].wardrobes as Wardrobe[] };
    }

    /** Writes the Snapshot prompt with the writer's reply, draws it, and answers the prompt and the image call. */
    async function press(storyId: number, chatId: number, writer: object) {
        t.gateway.scriptText('snapshot_prompt', JSON.stringify({ scene: 'Mireille pours tea by the hearth.', ...writer }));
        const prompt = (await t.http.post(`/api/stories/${storyId}/chats/${chatId}/snapshot-prompts`).send({}).expect(201)).body;
        t.gateway.scriptImage('snapshot_image', { image: { bytes: Buffer.from('snapshot'), mimeType: 'image/jpeg' } });
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/snapshots`).send({ promptId: prompt.id, text: prompt.text }).expect(202);
        const deadline = Date.now() + 5_000;
        for (;;) {
            const state = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/snapshots`).expect(200)).body;
            if (state.jobs.length === 0 && state.snapshots.length > 0) break;
            if (state.jobs.some((job: { status: string }) => job.status === 'failed') || Date.now() > deadline) throw new Error(`The Snapshot did not finish: ${JSON.stringify(state.jobs)}`);
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const writerCall = t.gateway.textCalls('snapshot_prompt')[0];
        const imageCall = t.gateway.imageCalls('snapshot_image')[0];
        return { prompt, writerUser: writerCall.messages[1].content, writerSystem: writerCall.messages[0].content, imageCall };
    }

    it('shows the writer Mireille’s Wardrobes, and sends the picked Wardrobe’s picture in place of her Reference image', async () => {
        const { storyId, chatId } = await setUp();
        const { prompt, writerUser, writerSystem, imageCall } = await press(storyId, chatId, { in_frame: ['Mireille', 'Kai'], wardrobes: { Mireille: 'Day to day' } });

        expect(writerUser).toContain(`- Mireille: Silver hair, fox ears. Wardrobes: "Day to day": ${DAY_TO_DAY.words} "Court": ${COURT.words}`);
        expect(writerUser).toContain('- Kai: Tall, sunburnt.\n');
        expect(writerSystem).toContain('"wardrobes":{"Mireille":"a Wardrobe name or null"}');

        expect(imageCall.referenceImages).toEqual([{ bytes: DRESS, mimeType: 'image/jpeg' }]);
        expect(imageCall.prompt).toContain(`- Mireille, the same person as in reference image 1, wearing exactly the clothing that reference image shows (their "Day to day" Wardrobe: ${DAY_TO_DAY.words})`);
        expect(imageCall.prompt).toContain('- Kai, drawn as a grown adult');
        // What the user reads before Draw is what is drawn.
        expect(prompt.imagePrompt).toBe(imageCall.prompt);
    });

    it('sends the Reference image and names the words for a picked Wardrobe with no picture', async () => {
        const { storyId, chatId } = await setUp();
        const { imageCall } = await press(storyId, chatId, { in_frame: ['Mireille'], wardrobes: { Mireille: 'court' } });

        expect(imageCall.referenceImages).toEqual([{ bytes: REFERENCE, mimeType: 'image/jpeg' }]);
        expect(imageCall.prompt).toContain(`Wearing their "Court" Wardrobe: ${COURT.words}`);
    });

    it('falls back to the Reference image and the words when the Wardrobe’s picture file is gone', async () => {
        const { storyId, chatId, wardrobes } = await setUp();
        await rm(path.join(t.imageDir, wardrobes[0].imagePath!));
        const { imageCall } = await press(storyId, chatId, { in_frame: ['Mireille'], wardrobes: { Mireille: 'Day to day' } });

        expect(imageCall.referenceImages).toEqual([{ bytes: REFERENCE, mimeType: 'image/jpeg' }]);
        expect(imageCall.prompt).toContain(`Wearing their "Day to day" Wardrobe: ${DAY_TO_DAY.words}`);
        expect(imageCall.prompt).not.toContain('wearing exactly the clothing that reference image shows');
    });

    it('draws Mireille as before when the writer picks none or a name she has not', async () => {
        const { storyId, chatId } = await setUp();
        const none = await press(storyId, chatId, { in_frame: ['Mireille'], wardrobes: { Mireille: null } });
        t.gateway.reset();
        const unknown = await press(storyId, chatId, { in_frame: ['Mireille'], wardrobes: { Mireille: 'Ball gown' } });

        for (const { imageCall } of [none, unknown]) {
            expect(imageCall.referenceImages).toEqual([{ bytes: REFERENCE, mimeType: 'image/jpeg' }]);
            expect(imageCall.prompt).not.toMatch(/wardrobe/i);
        }
    });
});
