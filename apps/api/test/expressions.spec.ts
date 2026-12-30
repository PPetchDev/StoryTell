import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';

import { ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { EXPRESSION_LOOKS } from '../src/manager/expression/prompt.js';
import { writeCard } from '../src/manager/character-card/card-writer.js';
import { createDataSource } from '../src/store/db/data-source.js';
import { TEST_KEYS } from './harness/gateway-under-test.js';
import { recordedFetch } from './harness/recorded-fetch.js';
import { startTestApp, TestApp } from './harness/test-app.js';

interface ExpressionFrames {
    eyesPath: string | null;
    mouthPath: string | null;
    box: { x: number; y: number; w: number; h: number };
}

interface Expression {
    emotion: string;
    imagePath: string;
    crop: { x: number; y: number; size: number } | null;
    outdated: boolean;
    cutoutPath?: string | null;
    frames?: ExpressionFrames | null;
}

interface Character {
    id: number;
    name: string;
    referenceImagePath: string | null;
    portraitCrop: { x: number; y: number; size: number } | null;
    referenceCutoutPath?: string | null;
    expressions: Expression[];
}

interface Story {
    id: number;
    characters: Character[];
}

const MIRA = { name: 'Mira', appearance: 'Tall, grey-green eyes, black hair tied back.', personality: 'Guarded.', voice: 'Short.' };
const KAI = { name: 'Kai', appearance: 'Wiry, red curls.', personality: 'Nosy.', voice: 'Rambling.' };

/** A real PNG signature followed by filler: the store reads the type from the first bytes. */
function png(label: string): Buffer {
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(label)]);
}

function jpeg(label: string): Buffer {
    return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(label)]);
}

async function filesUnder(dir: string): Promise<string[]> {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .sort();
}

/** A real picture, 4 by 6 pixels, see-through or not (.scratch/stage-pictures/spec.md, "Upload a cut-out"). */
function picture(format: 'png' | 'webp' | 'jpeg', seeThrough: boolean): Promise<Buffer> {
    const image = sharp({ create: { width: 4, height: 6, channels: 4, background: { r: 200, g: 80, b: 40, alpha: seeThrough ? 0 : 1 } } });
    return (format === 'png' ? image.png() : format === 'webp' ? image.webp({ lossless: true }) : image.jpeg()).toBuffer();
}

/** A real picture of this size: opaque like an original, or see-through like its cut-out. */
function sized(width: number, height: number, seeThrough: boolean): Promise<Buffer> {
    return sharp({ create: { width, height, channels: 4, background: { r: 200, g: 80, b: 40, alpha: seeThrough ? 0 : 1 } } }).png().toBuffer();
}

const EXPRESSION_PATH = /^expressions\/story-\d+\/character-\d+-joy-[0-9a-f]+\.png$/;

// .scratch/expressions/issues/01-expressions-on-a-character.md
describe('Expressions on a Character', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    beforeEach(async () => {
        for (const entry of await readdir(t.imageDir)) {
            await rm(path.join(t.imageDir, entry), { recursive: true, force: true });
        }
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    /** A Story with Mira and Kai; neither has a Reference image. */
    async function createStory(): Promise<Story> {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.post(`/api/stories/${storyId}/characters`).send(MIRA).expect(201);
        const { body } = await t.http.post(`/api/stories/${storyId}/characters`).send(KAI).expect(201);
        return body as Story;
    }

    async function pickReferenceImage(storyId: number, characterId: number, label: string): Promise<Story> {
        t.gateway.scriptImage('reference_image', ...[1, 2, 3].map(() => ({ image: { bytes: jpeg(label), mimeType: 'image/jpeg' } })));
        const round = await t.http.post(`/api/stories/${storyId}/characters/${characterId}/reference-image/candidates`).expect(201);
        const picked = await t.http
            .put(`/api/stories/${storyId}/characters/${characterId}/reference-image`)
            .send({ candidateId: round.body.candidates[0].id })
            .expect(200);
        t.gateway.reset();
        return picked.body as Story;
    }

    function expressionPath(story: Story, emotion: string, characterIndex = 0): string {
        return `/api/stories/${story.id}/characters/${story.characters[characterIndex].id}/expressions/${emotion}`;
    }

    function upload(story: Story, emotion: string, bytes: Buffer, characterIndex = 0) {
        return t.http.put(expressionPath(story, emotion, characterIndex)).attach('image', bytes, 'face.png');
    }

    async function getStory(storyId: number): Promise<Story> {
        return (await t.http.get(`/api/stories/${storyId}`).expect(200)).body as Story;
    }

    it('starts with none: a Story without Expressions answers an empty list per Character', async () => {
        const story = await createStory();
        expect(story.characters.map((character) => character.expressions)).toEqual([[], []]);
    });

    describe('upload', () => {
        it('stores the picture as a file of its own and answers it on the Character, with the Portrait square', async () => {
            const story = await createStory();

            const { body } = await upload(story, 'joy', png('mira-happy')).expect(200);

            const mira = (body as Story).characters[0];
            expect(mira.expressions).toEqual([{ emotion: 'joy', imagePath: expect.stringMatching(EXPRESSION_PATH), crop: null, outdated: false, cutoutPath: null, frames: null }]);
            expect(mira.expressions[0].imagePath).toContain(`story-${story.id}/character-${mira.id}-joy-`);
            expect((body as Story).characters[1].expressions).toEqual([]);
            expect(await filesUnder(t.imageDir)).toEqual([mira.expressions[0].imagePath]);
            expect(await readFile(path.join(t.imageDir, mira.expressions[0].imagePath))).toEqual(png('mira-happy'));
            const served = await t.http.get(`/api/images/${mira.expressions[0].imagePath}`).expect(200);
            expect(served.headers['content-type']).toBe('image/png');
            // It reads back with the Story.
            expect((await getStory(story.id)).characters[0].expressions).toEqual(mira.expressions);
        });

        it('lists Expressions in the fixed order of the emotions, not the order they were added', async () => {
            const story = await createStory();
            await upload(story, 'surprise', png('s')).expect(200);
            await upload(story, 'love', jpeg('l')).expect(200);
            const { body } = await upload(story, 'joy', png('j')).expect(200);

            expect((body as Story).characters[0].expressions.map((expression) => expression.emotion)).toEqual(['joy', 'love', 'surprise']);
            expect((body as Story).characters[0].expressions[1].imagePath).toMatch(/\.jpg$/);
        });

        it('a second upload replaces the file, and its own square goes back to the Portrait\'s', async () => {
            const story = await createStory();
            const first = (await upload(story, 'joy', png('one')).expect(200)).body as Story;
            await t.http.put(`${expressionPath(story, 'joy')}/crop`).send({ x: 0.2, y: 0.1, size: 0.5 }).expect(200);

            const second = (await upload(story, 'joy', png('two')).expect(200)).body as Story;

            const before = first.characters[0].expressions[0].imagePath;
            const after = second.characters[0].expressions[0];
            expect(after.imagePath).not.toBe(before);
            expect(after.crop).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([after.imagePath]);
            expect(await readFile(path.join(t.imageDir, after.imagePath))).toEqual(png('two'));
        });

        it('refuses a file that is not a PNG, JPEG or WebP, with the Cover upload\'s code, and writes nothing', async () => {
            const story = await createStory();
            const { body } = await upload(story, 'joy', Buffer.from('GIF89a not allowed')).expect(415);
            expect(body.error.code).toBe('415.002.009');
            expect(await filesUnder(t.imageDir)).toEqual([]);
            expect((await getStory(story.id)).characters[0].expressions).toEqual([]);
        });

        it('refuses a request without a file, and a file over 15 MB', async () => {
            const story = await createStory();
            const empty = await t.http.put(expressionPath(story, 'joy')).field('note', 'no file').expect(400);
            expect(empty.body.error.code).toBe('400.002.008');

            const huge = Buffer.concat([png('big'), Buffer.alloc(15 * 1024 * 1024)]);
            const tooLarge = await upload(story, 'joy', huge).expect(413);
            expect(tooLarge.body.error.code).toBe('413.002.010');
            expect(await filesUnder(t.imageDir)).toEqual([]);
        });

        it("answers 404 for a Character of another Story, or a Story that isn't there", async () => {
            const story = await createStory();
            const other = await createStory();
            const theirs = await t.http
                .put(`/api/stories/${story.id}/characters/${other.characters[0].id}/expressions/joy`)
                .attach('image', png('x'), 'face.png')
                .expect(404);
            expect(theirs.body.error.code).toBe('404.003.002');
            const gone = await t.http.put('/api/stories/999999/characters/1/expressions/joy').attach('image', png('x'), 'face.png').expect(404);
            expect(gone.body.error.code).toBe('404.003.001');
            expect(await filesUnder(t.imageDir)).toEqual([]);
        });
    });

    // .scratch/stage-pictures/spec.md, "Upload a cut-out"
    describe('upload a cut-out', () => {
        const cutout = (story: Story, emotion: string, bytes: Buffer) => t.http.put(`${expressionPath(story, emotion)}/cutout`).attach('image', bytes, 'cut.png');

        it("keeps a see-through PNG as the Expression's cut-out, leaving its picture and square, with no model call; another replaces it", async () => {
            const story = await createStory();
            await upload(story, 'joy', png('mira-happy')).expect(200);
            await t.http.put(`${expressionPath(story, 'joy')}/crop`).send({ x: 0.2, y: 0.1, size: 0.5 }).expect(200);
            const first = await picture('png', true);

            const { body } = await cutout(story, 'joy', first).expect(200);

            const joy = (body as Story).characters[0].expressions[0];
            expect(joy).toMatchObject({ emotion: 'joy', imagePath: expect.stringMatching(EXPRESSION_PATH), crop: { x: 0.2, y: 0.1, size: 0.5 } });
            expect(joy.cutoutPath).toMatch(/^expressions\/story-\d+\/character-\d+-joy-[0-9a-f]+-cutout\.png$/);
            expect(await readFile(path.join(t.imageDir, joy.imagePath))).toEqual(png('mira-happy'));
            expect(await readFile(path.join(t.imageDir, joy.cutoutPath!))).toEqual(first);
            expect((await t.http.get(`/api/images/${joy.cutoutPath}`).expect(200)).headers['content-type']).toBe('image/png');
            expect(t.gateway.imageCalls()).toEqual([]);

            // A WebP replaces it, and the PNG it replaced is deleted.
            const second = (await cutout(story, 'joy', await picture('webp', true)).expect(200)).body as Story;
            const replaced = second.characters[0].expressions[0];
            expect(replaced.cutoutPath).toMatch(/-joy-[0-9a-f]+-cutout\.webp$/);
            expect(await filesUnder(t.imageDir)).toEqual([joy.imagePath, replaced.cutoutPath!].sort());

            // Removing the Expression deletes its cut-out too.
            await t.http.delete(expressionPath(story, 'joy')).expect(200);
            expect(await filesUnder(t.imageDir)).toEqual([]);
        });

        it('refuses a JPEG, an opaque picture, a file that is no picture, no file and no Expression, and writes nothing', async () => {
            const story = await createStory();
            expect((await cutout(story, 'joy', await picture('png', true)).expect(404)).body.error.code).toBe('404.003.022');
            await upload(story, 'joy', png('mira-happy')).expect(200);

            for (const bytes of [await picture('jpeg', false), await picture('png', false), await picture('webp', false)]) {
                const { body } = await cutout(story, 'joy', bytes).expect(415);
                expect(body.error).toMatchObject({ code: '415.002.014', message: 'A cut-out must be a PNG or WebP with a see-through background.' });
            }
            expect((await cutout(story, 'joy', Buffer.from('GIF89a not allowed')).expect(415)).body.error.code).toBe('415.002.009');
            expect((await t.http.put(`${expressionPath(story, 'joy')}/cutout`).field('note', 'no file').expect(400)).body.error.code).toBe('400.002.008');
            expect((await cutout(story, 'neutral', await picture('png', true)).expect(400)).body.error.code).toMatch(/^400\./);

            const joy = (await getStory(story.id)).characters[0].expressions[0];
            expect(joy.cutoutPath).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([joy.imagePath]);
        });

        // The Reference image's own cut-out, the stage's neutral picture, takes an upload the same way.
        const referenceCutout = (story: Story, bytes: Buffer, characterIndex = 0) =>
            t.http.put(`/api/stories/${story.id}/characters/${story.characters[characterIndex].id}/reference-image/cutout`).attach('image', bytes, 'cut.webp');

        it("keeps a see-through WebP as the Reference image's cut-out, with no model call; another replaces it; a new Reference image drops it", async () => {
            const created = await createStory();
            const story = await pickReferenceImage(created.id, created.characters[0].id, 'mira-reference');
            const referencePath = story.characters[0].referenceImagePath!;
            const first = await picture('webp', true);

            const mira = ((await referenceCutout(story, first).expect(200)).body as Story).characters[0];

            expect(mira.referenceImagePath).toBe(referencePath);
            expect(mira.referenceCutoutPath).toMatch(/^reference-images\/story-\d+\/character-\d+-cutout-[0-9a-f]+\.webp$/);
            expect(await readFile(path.join(t.imageDir, mira.referenceCutoutPath!))).toEqual(first);
            expect((await t.http.get(`/api/images/${mira.referenceCutoutPath}`).expect(200)).headers['content-type']).toBe('image/webp');
            expect(t.gateway.imageCalls()).toEqual([]);

            // A PNG replaces it under a new name, and the WebP it replaced is deleted.
            const second = ((await referenceCutout(story, await picture('png', true)).expect(200)).body as Story).characters[0];
            expect(second.referenceCutoutPath).toMatch(/-cutout-[0-9a-f]+\.png$/);
            expect(await filesUnder(t.imageDir)).toEqual([referencePath, second.referenceCutoutPath!].sort());

            // A new Reference image: the cut-out was of the old one, so it goes.
            const again = await pickReferenceImage(story.id, story.characters[0].id, 'mira-second');
            expect(again.characters[0].referenceCutoutPath).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([again.characters[0].referenceImagePath!]);
        });

        it('refuses a Reference cut-out that is opaque, no picture or no file, and one for a Character with no Reference image', async () => {
            const story = await createStory();
            expect((await referenceCutout(story, await picture('webp', true)).expect(409)).body.error.code).toBe('409.003.164');
            const picked = await pickReferenceImage(story.id, story.characters[0].id, 'mira-reference');
            for (const bytes of [await picture('jpeg', false), await picture('png', false)]) {
                expect((await referenceCutout(picked, bytes).expect(415)).body.error.code).toBe('415.002.014');
            }
            expect((await referenceCutout(picked, Buffer.from('GIF89a not allowed')).expect(415)).body.error.code).toBe('415.002.009');
            expect((await t.http.put(`/api/stories/${picked.id}/characters/${picked.characters[0].id}/reference-image/cutout`).field('note', 'no file').expect(400)).body.error.code).toBe('400.002.008');
            expect((await getStory(picked.id)).characters[0].referenceCutoutPath).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([picked.characters[0].referenceImagePath!]);
        });

        // Round faces lay the picture's square over its cut-out, so the two must have one shape.
        describe.each(['an Expression', 'the Reference image'] as const)('of another shape than %s', (owner) => {
            const ofExpression = owner === 'an Expression';
            const cutoutPathOf = (story: Story) => (ofExpression ? story.characters[0].expressions[0].cutoutPath : story.characters[0].referenceCutoutPath);
            const imagePathOf = (story: Story) => (ofExpression ? story.characters[0].expressions[0].imagePath : story.characters[0].referenceImagePath!);
            const put = (story: Story, bytes: Buffer) => (ofExpression ? cutout(story, 'joy', bytes) : referenceCutout(story, bytes));

            async function withPicture(bytes: Buffer): Promise<Story> {
                const story = await createStory();
                if (ofExpression) return (await upload(story, 'joy', bytes).expect(200)).body as Story;
                const path = `/api/stories/${story.id}/characters/${story.characters[0].id}/reference-image/upload`;
                return (await t.http.put(path).attach('image', bytes, 'mira.png').expect(200)).body as Story;
            }

            it('takes the same shape at any size: 1x, 2x, and scaled to whole pixels', async () => {
                const story = await withPicture(await sized(101, 151, false));
                for (const [width, height] of [[101, 151], [202, 302], [67, 100], [68, 101], [1000, 1495]]) {
                    const bytes = await sized(width, height, true);
                    const saved = (await put(story, bytes).expect(200)).body as Story;
                    expect(await readFile(path.join(t.imageDir, cutoutPathOf(saved)!))).toEqual(bytes);
                }
            });

            it('refuses a trimmed one in plain words, keeps the cut-out there before and leaves no file behind', async () => {
                const story = await withPicture(await sized(100, 150, false));
                const kept = await sized(200, 300, true);
                const before = (await put(story, kept).expect(200)).body as Story;

                // Trimmed at the sides, at the top, at 2x, and turned on its side.
                for (const [width, height] of [[80, 150], [100, 146], [180, 300], [150, 100]]) {
                    const { body } = await put(story, await sized(width, height, true)).expect(422);
                    expect(body.error).toMatchObject({
                        code: '422.002.023',
                        message: "A cut-out must have the same shape as its picture. Keep the empty space around the figure: don't trim or crop it.",
                    });
                }

                const after = await getStory(story.id);
                expect(cutoutPathOf(after)).toBe(cutoutPathOf(before));
                expect(await readFile(path.join(t.imageDir, cutoutPathOf(after)!))).toEqual(kept);
                expect(await filesUnder(t.imageDir)).toEqual([imagePathOf(after), cutoutPathOf(after)!].sort());
            });

            it('compares with the picture as it is shown: a phone photo stored on its side is upright', async () => {
                const onItsSide = await sharp(await sized(150, 100, false)).jpeg().withMetadata({ orientation: 6 }).toBuffer();
                const story = await withPicture(onItsSide);
                await put(story, await sized(100, 150, true)).expect(200);
                expect((await put(story, await sized(150, 100, true)).expect(422)).body.error.code).toBe('422.002.023');
            });
        });
    });

    it('answers 400 for an emotion outside the seven, neutral included, on every route', async () => {
        const story = await createStory();
        for (const emotion of ['neutral', 'bored', 'JOY']) {
            const uploaded = await upload(story, emotion, png('x')).expect(400);
            expect(uploaded.body.error.code).toMatch(/^400\./);
            await t.http.put(`${expressionPath(story, emotion)}/crop`).send({ x: 0, y: 0, size: 0.5 }).expect(400);
            await t.http.delete(`${expressionPath(story, emotion)}/crop`).expect(400);
            await t.http.delete(expressionPath(story, emotion)).expect(400);
        }
        expect(await filesUnder(t.imageDir)).toEqual([]);
    });

    describe('its square', () => {
        it('is set and reset, and the file stays', async () => {
            const story = await createStory();
            await upload(story, 'sadness', png('sad')).expect(200);

            const set = (await t.http.put(`${expressionPath(story, 'sadness')}/crop`).send({ x: 0.25, y: 0.5, size: 0.5 }).expect(200)).body as Story;
            expect(set.characters[0].expressions[0].crop).toEqual({ x: 0.25, y: 0.5, size: 0.5 });
            expect((await getStory(story.id)).characters[0].expressions[0].crop).toEqual({ x: 0.25, y: 0.5, size: 0.5 });

            const reset = (await t.http.delete(`${expressionPath(story, 'sadness')}/crop`).expect(200)).body as Story;
            expect(reset.characters[0].expressions[0].crop).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([reset.characters[0].expressions[0].imagePath]);
        });

        it('must lie inside the picture', async () => {
            const story = await createStory();
            await upload(story, 'sadness', png('sad')).expect(200);
            await t.http.put(`${expressionPath(story, 'sadness')}/crop`).send({ x: 0.8, y: 0, size: 0.5 }).expect(400);
            await t.http.put(`${expressionPath(story, 'sadness')}/crop`).send({ x: 0, y: 0 }).expect(400);
        });

        it('answers 404 for an emotion with no Expression', async () => {
            const story = await createStory();
            const set = await t.http.put(`${expressionPath(story, 'anger')}/crop`).send({ x: 0, y: 0, size: 0.5 }).expect(404);
            expect(set.body.error.code).toBe('404.003.022');
            const reset = await t.http.delete(`${expressionPath(story, 'anger')}/crop`).expect(404);
            expect(reset.body.error.code).toBe('404.003.022');
        });
    });

    describe('remove', () => {
        it('deletes the row and its file; the emotion falls back to the Portrait', async () => {
            const story = await createStory();
            await upload(story, 'fear', png('fear')).expect(200);
            await upload(story, 'joy', png('joy')).expect(200);

            const { body } = await t.http.delete(expressionPath(story, 'fear')).expect(200);

            const left = (body as Story).characters[0].expressions;
            expect(left.map((expression) => expression.emotion)).toEqual(['joy']);
            expect(await filesUnder(t.imageDir)).toEqual([left[0].imagePath]);
        });

        it('answers 404 for an emotion with no Expression', async () => {
            const story = await createStory();
            const { body } = await t.http.delete(expressionPath(story, 'fear')).expect(404);
            expect(body.error.code).toBe('404.003.022');
            expect(body.error.message).toBe('That Character has no Expression for that emotion.');
        });
    });

    describe('the Reference image', () => {
        it('replacing or removing it keeps every Expression, and an uploaded one is never outdated', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira-1');
            await upload(story, 'joy', png('joy')).expect(200);

            const replaced = await pickReferenceImage(story.id, story.characters[0].id, 'mira-2');
            expect(replaced.characters[0].expressions).toEqual([expect.objectContaining({ emotion: 'joy', outdated: false })]);

            const removed = (await t.http.delete(`/api/stories/${story.id}/characters/${story.characters[0].id}/reference-image`).expect(200)).body as Story;
            expect(removed.characters[0].expressions).toEqual([expect.objectContaining({ emotion: 'joy', outdated: false })]);
            expect(await filesUnder(t.imageDir)).toEqual([removed.characters[0].expressions[0].imagePath]);
        });
    });

    describe('deletes the files', () => {
        it('when the Character is removed', async () => {
            const story = await createStory();
            await upload(story, 'joy', png('mira')).expect(200);
            const kaiJoy = ((await upload(story, 'joy', png('kai'), 1).expect(200)).body as Story).characters[1].expressions[0].imagePath;

            await t.http.delete(`/api/stories/${story.id}/characters/${story.characters[0].id}`).expect(200);

            expect(await filesUnder(t.imageDir)).toEqual([kaiJoy]);
        });

        it('when the Story is deleted, next to the Reference image files', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira');
            await upload(story, 'joy', png('mira')).expect(200);
            await upload(story, 'love', png('kai'), 1).expect(200);
            expect(await filesUnder(t.imageDir)).toHaveLength(3);

            await t.http.delete(`/api/stories/${story.id}`).expect(204);

            expect(await filesUnder(t.imageDir)).toEqual([]);
        });
    });

    // .scratch/expressions/issues/02-draw-an-expression.md
    describe('drawing', () => {
        function draw(story: Story, emotion: string, characterIndex = 0) {
            return t.http.post(`${expressionPath(story, emotion, characterIndex)}/draw`);
        }

        it('sends one expression_image call with the Reference image and a prompt for the emotion, and stores the result', async () => {
            const story = await createStory();
            const withImage = await pickReferenceImage(story.id, story.characters[0].id, 'mira-reference');
            const referencePath = withImage.characters[0].referenceImagePath!;
            t.gateway.scriptImage('expression_image', { image: { bytes: png('mira-happy'), mimeType: 'image/png' } });

            const { body } = await draw(story, 'joy').expect(201);

            // The drawing, then (.scratch/stage-pictures/spec.md) its cut-out and the Reference image's.
            const calls = t.gateway.imageCalls();
            expect(calls.map((call) => call.kind)).toEqual(['expression_image', 'image_cutout', 'image_cutout']);
            expect(calls[1].referenceImages).toEqual([{ bytes: png('mira-happy'), mimeType: 'image/png' }]);
            expect(calls[2].referenceImages).toEqual([{ bytes: jpeg('mira-reference'), mimeType: 'image/jpeg' }]);
            expect(calls[1].servedFor).toEqual({ storyId: story.id });
            expect(calls[0].referenceImages).toEqual([{ bytes: jpeg('mira-reference'), mimeType: 'image/jpeg' }]);
            expect(calls[0].prompt).toContain(EXPRESSION_LOOKS.joy);
            expect(calls[0].prompt).toContain('Mira');
            expect(calls[0].prompt).toContain(MIRA.appearance);
            expect(calls[0].servedFor).toEqual({ storyId: story.id });
            expect(t.gateway.calls.filter((call) => call.method !== 'generateImage' && call.method !== 'remainingCredit')).toEqual([]);

            const mira = (body as Story).characters[0];
            expect(mira.expressions).toEqual([
                { emotion: 'joy', imagePath: expect.stringMatching(EXPRESSION_PATH), crop: null, outdated: false, cutoutPath: expect.stringMatching(/-joy-[0-9a-f]+-cutout\.png$/), frames: null },
            ]);
            expect(mira.referenceCutoutPath).toMatch(/^reference-images\/story-\d+\/character-\d+-cutout-[0-9a-f]+\.png$/);
            expect(await readFile(path.join(t.imageDir, mira.expressions[0].imagePath))).toEqual(png('mira-happy'));
            expect(await filesUnder(t.imageDir)).toEqual([mira.expressions[0].imagePath, mira.expressions[0].cutoutPath!, referencePath, mira.referenceCutoutPath!].sort());
        });

        it('drawing again replaces the file and keeps the square', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira');
            t.gateway.scriptImage(
                'expression_image',
                { image: { bytes: png('one'), mimeType: 'image/png' } },
                { image: { bytes: jpeg('two'), mimeType: 'image/jpeg' } },
            );
            const first = ((await draw(story, 'love').expect(201)).body as Story).characters[0].expressions[0];
            await t.http.put(`${expressionPath(story, 'love')}/crop`).send({ x: 0.3, y: 0.1, size: 0.4 }).expect(200);

            const second = ((await draw(story, 'love').expect(201)).body as Story).characters[0].expressions[0];

            expect(second.imagePath).not.toBe(first.imagePath);
            expect(second.imagePath).toMatch(/-love-[0-9a-f]+\.jpg$/);
            expect(second.crop).toEqual({ x: 0.3, y: 0.1, size: 0.4 });
            const files = await filesUnder(t.imageDir);
            expect(files).toContain(second.imagePath);
            expect(files).not.toContain(first.imagePath);
            // The replaced drawing's cut-out goes with it; the new one has its own, and the Reference image keeps its one.
            expect(files).toContain(second.cutoutPath);
            expect(files).not.toContain(first.cutoutPath);
            expect(files).toHaveLength(4);
            expect(t.gateway.imageCalls().map((call) => call.kind)).toEqual(['expression_image', 'image_cutout', 'image_cutout', 'expression_image', 'image_cutout']);
        });

        it('a drawing over an upload keeps its square too, and the upload is replaced', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira');
            await upload(story, 'fear', png('uploaded')).expect(200);
            await t.http.put(`${expressionPath(story, 'fear')}/crop`).send({ x: 0, y: 0, size: 0.5 }).expect(200);
            t.gateway.scriptImage('expression_image', {});

            const drawn = ((await draw(story, 'fear').expect(201)).body as Story).characters[0].expressions[0];

            expect(drawn.crop).toEqual({ x: 0, y: 0, size: 0.5 });
            // The drawing and the Reference image, each with its cut-out.
            expect(await filesUnder(t.imageDir)).toHaveLength(4);
        });

        it('needs a Reference image, and makes no call without one', async () => {
            const story = await createStory();

            const { body } = await draw(story, 'joy').expect(409);

            expect(body.error).toEqual({ code: '409.003.023', message: 'Add a Reference image first: Expressions are drawn from it.' });
            expect(t.gateway.imageCalls()).toEqual([]);
            expect(await filesUnder(t.imageDir)).toEqual([]);
        });

        it('out of image credit (known from the provider) is refused before any call', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira');
            t.gateway.setRemainingCredit({ image: { remainingUsd: 0, limitUsd: 8 } });

            const { body } = await draw(story, 'joy').expect(402);

            expect(body.error.code).toBe('402.001.004');
            expect(t.gateway.imageCalls()).toEqual([]);
            expect((await getStory(story.id)).characters[0].expressions).toEqual([]);
        });

        it('a gateway failure leaves the old Expression as it was', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira');
            t.gateway.scriptImage('expression_image', { image: { bytes: png('kept'), mimeType: 'image/png' } }, new ProviderOutageError('Venice: down'));
            const before = (await draw(story, 'anger').expect(201)).body as Story;
            const filesBefore = await filesUnder(t.imageDir);

            const { body } = await draw(story, 'anger').expect(502);

            expect(body.error).toEqual({ code: '502.001.001', message: 'Venice: down' });
            expect((await getStory(story.id)).characters[0].expressions).toEqual(before.characters[0].expressions);
            expect(await filesUnder(t.imageDir)).toEqual(filesBefore);
        });

        it('answers 400 for an emotion outside the seven, and 404 for a Character that is not there', async () => {
            const story = await createStory();
            await draw(story, 'neutral').expect(400);
            const missing = await t.http.post(`/api/stories/${story.id}/characters/999999/expressions/joy/draw`).expect(404);
            expect(missing.body.error.code).toBe('404.003.002');
            expect(t.gateway.imageCalls()).toEqual([]);
        });

        it('replacing or removing the Reference image marks a drawn one outdated, and not an uploaded one', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira-1');
            t.gateway.scriptImage('expression_image', {});
            await draw(story, 'joy').expect(201);
            const both = (await upload(story, 'sadness', png('sad')).expect(200)).body as Story;
            expect(both.characters[0].expressions.map((expression) => [expression.emotion, expression.outdated])).toEqual([
                ['joy', false],
                ['sadness', false],
            ]);

            const replaced = await pickReferenceImage(story.id, story.characters[0].id, 'mira-2');
            expect(replaced.characters[0].expressions.map((expression) => [expression.emotion, expression.outdated])).toEqual([
                ['joy', true],
                ['sadness', false],
            ]);
            // Kept, file and all.
            expect(replaced.characters[0].expressions[0].imagePath).toBe(both.characters[0].expressions[0].imagePath);

            const removed = (await t.http.delete(`/api/stories/${story.id}/characters/${story.characters[0].id}/reference-image`).expect(200)).body as Story;
            expect(removed.characters[0].expressions.map((expression) => expression.outdated)).toEqual([true, false]);

            // Drawing again from the new one makes it current.
            await pickReferenceImage(story.id, story.characters[0].id, 'mira-3');
            t.gateway.scriptImage('expression_image', {});
            const redrawn = (await draw(story, 'joy').expect(201)).body as Story;
            expect(redrawn.characters[0].expressions[0].outdated).toBe(false);
        });

        it('Duplicate keeps a current drawn Expression current, and an outdated one outdated', async () => {
            const story = await createStory();
            await pickReferenceImage(story.id, story.characters[0].id, 'mira-1');
            t.gateway.scriptImage('expression_image', {});
            await draw(story, 'joy').expect(201);
            await pickReferenceImage(story.id, story.characters[0].id, 'mira-2');
            t.gateway.scriptImage('expression_image', {});
            await draw(story, 'love').expect(201);

            const { body } = await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201);

            expect((body as Story).characters[0].expressions.map((expression) => [expression.emotion, expression.outdated])).toEqual([
                ['joy', true],
                ['love', false],
            ]);
        });
    });

    describe('Duplicate Story', () => {
        it('copies each Expression to a file of its own, keeping its emotion and square', async () => {
            const story = await createStory();
            await upload(story, 'joy', png('mira-joy')).expect(200);
            await upload(story, 'anger', jpeg('mira-anger')).expect(200);
            await t.http.put(`${expressionPath(story, 'anger')}/crop`).send({ x: 0.1, y: 0.2, size: 0.3 }).expect(200);
            await upload(story, 'love', png('kai-love'), 1).expect(200);
            const source = await getStory(story.id);

            const { body } = await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201);
            const copy = body as Story;

            for (const [index, character] of copy.characters.entries()) {
                const original = source.characters[index].expressions;
                expect(character.expressions.map(({ imagePath: _path, ...rest }) => rest)).toEqual(original.map(({ imagePath: _path, ...rest }) => rest));
                for (const [at, expression] of character.expressions.entries()) {
                    expect(expression.imagePath).toMatch(new RegExp(`^expressions/story-${copy.id}/character-${character.id}-${expression.emotion}-[0-9a-f]+\\.(png|jpg)$`));
                    expect(await readFile(path.join(t.imageDir, expression.imagePath))).toEqual(
                        await readFile(path.join(t.imageDir, original[at].imagePath)),
                    );
                }
            }

            // Deleting the source keeps the copy's files.
            await t.http.delete(`/api/stories/${story.id}`).expect(204);
            const copied = copy.characters.flatMap((character) => character.expressions.map((expression) => expression.imagePath)).sort();
            expect(copied).toHaveLength(3);
            expect(await filesUnder(t.imageDir)).toEqual(copied);
        });

        it('goes without an Expression whose file is missing', async () => {
            const story = await createStory();
            const uploaded = ((await upload(story, 'joy', png('joy')).expect(200)).body as Story).characters[0].expressions[0];
            await upload(story, 'fear', png('fear')).expect(200);
            await rm(path.join(t.imageDir, uploaded.imagePath));

            const { body } = await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201);

            expect((body as Story).characters[0].expressions.map((expression) => expression.emotion)).toEqual(['fear']);
        });
    });

    // .scratch/living-stage/spec.md, "Frames"
    describe('frames', () => {
        const BOX = { x: 0.25, y: 0.1, w: 0.5, h: 0.2 };
        const framesPath = (story: Story, emotion: string, characterIndex = 0) => `${expressionPath(story, emotion, characterIndex)}/frames`;

        function putFrames(story: Story, emotion: string, opts: { eyes?: Buffer; mouth?: Buffer; box?: unknown; characterIndex?: number }) {
            let request = t.http.put(framesPath(story, emotion, opts.characterIndex ?? 0));
            if (opts.eyes) request = request.attach('eyes', opts.eyes, 'eyes.png');
            if (opts.mouth) request = request.attach('mouth', opts.mouth, 'mouth.webp');
            if (opts.box !== undefined) request = request.field('box', typeof opts.box === 'string' ? opts.box : JSON.stringify(opts.box));
            return request;
        }

        async function withFrames(emotion = 'joy'): Promise<{ story: Story; expression: Expression }> {
            const created = await createStory();
            await upload(created, emotion, png('base')).expect(200);
            await t.http.put(`${expressionPath(created, emotion)}/cutout`).attach('image', await picture('png', true), 'cut.png').expect(200);
            const eyes = await picture('png', true);
            const mouth = await picture('webp', true);
            const { body } = await putFrames(created, emotion, { eyes, mouth, box: BOX }).expect(200);
            const story = body as Story;
            return { story, expression: story.characters[0].expressions[0] };
        }

        it('keeps see-through eyes and mouth patches with their box, replaces them, and deletes them on DELETE', async () => {
            const created = await createStory();
            await upload(created, 'joy', png('mira')).expect(200);
            await t.http.put(`${expressionPath(created, 'joy')}/cutout`).attach('image', await picture('png', true), 'cut.png').expect(200);
            const eyes = await picture('png', true);
            const mouth = await picture('webp', true);

            const { body } = await putFrames(created, 'joy', { eyes, mouth, box: BOX }).expect(200);
            const joy = (body as Story).characters[0].expressions[0];
            expect(joy.frames).toEqual({
                eyesPath: expect.stringMatching(/-joy-[0-9a-f]+-frames-eyes\.png$/),
                mouthPath: expect.stringMatching(/-joy-[0-9a-f]+-frames-mouth\.webp$/),
                box: BOX,
            });
            expect(await readFile(path.join(t.imageDir, joy.frames!.eyesPath!))).toEqual(eyes);
            expect(await readFile(path.join(t.imageDir, joy.frames!.mouthPath!))).toEqual(mouth);
            expect((await t.http.get(`/api/images/${joy.frames!.eyesPath}`).expect(200)).headers['content-type']).toBe('image/png');
            expect((await t.http.get(`/api/images/${joy.frames!.mouthPath}`).expect(200)).headers['content-type']).toBe('image/webp');
            expect((await getStory(created.id)).characters[0].expressions[0].frames).toEqual(joy.frames);
            expect(t.gateway.imageCalls()).toEqual([]);
            expect(await filesUnder(t.imageDir)).toEqual([joy.imagePath, joy.cutoutPath!, joy.frames!.eyesPath, joy.frames!.mouthPath].sort());

            // Replacing the frames deletes the old patches; the picture and cut-out stay.
            const eyes2 = await picture('webp', true);
            const mouth2 = await picture('png', true);
            const replaced = ((await putFrames(created, 'joy', { eyes: eyes2, mouth: mouth2, box: { x: 0, y: 0, w: 1, h: 1 } }).expect(200)).body as Story).characters[0].expressions[0];
            expect(replaced.frames).toEqual({
                eyesPath: expect.stringMatching(/-frames-eyes\.webp$/),
                mouthPath: expect.stringMatching(/-frames-mouth\.png$/),
                box: { x: 0, y: 0, w: 1, h: 1 },
            });
            expect(await filesUnder(t.imageDir)).toEqual([joy.imagePath, joy.cutoutPath!, replaced.frames!.eyesPath, replaced.frames!.mouthPath].sort());

            // DELETE takes the frames and their files; doing it again changes nothing.
            const cleared = ((await t.http.delete(framesPath(created, 'joy')).expect(200)).body as Story).characters[0].expressions[0];
            expect(cleared.frames).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([joy.imagePath, joy.cutoutPath!].sort());
            expect(((await t.http.delete(framesPath(created, 'joy')).expect(200)).body as Story).characters[0].expressions[0].frames).toBeNull();
            expect((await t.http.delete(framesPath(created, 'anger')).expect(404)).body.error.code).toBe('404.003.022');
        });

        it('accepts either patch alone and stores the missing one as null', async () => {
            const created = await createStory();
            await upload(created, 'joy', png('mira')).expect(200);
            await t.http.put(`${expressionPath(created, 'joy')}/cutout`).attach('image', await picture('png', true), 'cut.png').expect(200);
            const eyes = await picture('png', true);
            const mouth = await picture('webp', true);

            // A mouth patch alone: closed eyes need no blink patch (Scarlett's joy).
            const onlyMouth = ((await putFrames(created, 'joy', { mouth, box: BOX }).expect(200)).body as Story).characters[0].expressions[0];
            expect(onlyMouth.frames).toEqual({
                eyesPath: null,
                mouthPath: expect.stringMatching(/-joy-[0-9a-f]+-frames-mouth\.webp$/),
                box: BOX,
            });
            expect(onlyMouth.frames!.eyesPath).toBeNull();
            expect(await readFile(path.join(t.imageDir, onlyMouth.frames!.mouthPath!))).toEqual(mouth);
            expect((await t.http.get(`/api/images/${onlyMouth.frames!.mouthPath}`).expect(200)).headers['content-type']).toBe('image/webp');
            expect((await getStory(created.id)).characters[0].expressions[0].frames).toEqual(onlyMouth.frames);
            expect(t.gateway.imageCalls()).toEqual([]);
            expect(await filesUnder(t.imageDir)).toEqual([onlyMouth.imagePath, onlyMouth.cutoutPath!, onlyMouth.frames!.mouthPath!].sort());

            // Replacing it with an eyes patch alone deletes the old mouth file; the picture and cut-out stay.
            const onlyEyes = ((await putFrames(created, 'joy', { eyes, box: { x: 0, y: 0, w: 1, h: 1 } }).expect(200)).body as Story).characters[0].expressions[0];
            expect(onlyEyes.frames).toEqual({
                eyesPath: expect.stringMatching(/-joy-[0-9a-f]+-frames-eyes\.png$/),
                mouthPath: null,
                box: { x: 0, y: 0, w: 1, h: 1 },
            });
            expect(onlyEyes.frames!.mouthPath).toBeNull();
            expect(await readFile(path.join(t.imageDir, onlyEyes.frames!.eyesPath!))).toEqual(eyes);
            expect(await filesUnder(t.imageDir)).toEqual([onlyEyes.imagePath, onlyEyes.cutoutPath!, onlyEyes.frames!.eyesPath!].sort());
            expect(await filesUnder(t.imageDir)).not.toContain(onlyMouth.frames!.mouthPath!);

            // Back to a mouth patch alone: the eyes file goes, and DELETE removes the remaining patch.
            const backToMouth = ((await putFrames(created, 'joy', { mouth, box: BOX }).expect(200)).body as Story).characters[0].expressions[0];
            expect(backToMouth.frames!.eyesPath).toBeNull();
            expect(backToMouth.frames!.mouthPath).not.toBe(onlyMouth.frames!.mouthPath);
            expect(await filesUnder(t.imageDir)).not.toContain(onlyEyes.frames!.eyesPath!);
            const cleared = ((await t.http.delete(framesPath(created, 'joy')).expect(200)).body as Story).characters[0].expressions[0];
            expect(cleared.frames).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([onlyEyes.imagePath, onlyEyes.cutoutPath!].sort());
        });

        it('refuses frames without an Expression, a cut-out, any patch, see-through pictures or a valid box, writing nothing', async () => {
            const story = await createStory();
            const eyes = await picture('png', true);
            const mouth = await picture('webp', true);

            const noExpression = await putFrames(story, 'joy', { eyes, mouth, box: BOX }).expect(404);
            expect(noExpression.body.error.code).toBe('404.003.022');

            await upload(story, 'joy', png('base')).expect(200);
            const noCutout = await putFrames(story, 'joy', { eyes, mouth, box: BOX }).expect(409);
            expect(noCutout.body.error.code).toBe('409.003.176');

            await t.http.put(`${expressionPath(story, 'joy')}/cutout`).attach('image', await picture('png', true), 'cut.png').expect(200);
            const before = await filesUnder(t.imageDir);

            // Only neither patch is refused; either alone is accepted.
            for (const opts of [{ box: BOX }, {}]) {
                const missing = await putFrames(story, 'joy', opts).expect(400);
                expect(missing.body.error.code).toBe('400.002.020');
            }
            for (const bad of [await picture('jpeg', false), await picture('png', false), await picture('webp', false)]) {
                const badEyes = await putFrames(story, 'joy', { eyes: bad, mouth, box: BOX }).expect(415);
                expect(badEyes.body.error.code).toBe('415.002.014');
                const badMouth = await putFrames(story, 'joy', { eyes, mouth: bad, box: BOX }).expect(415);
                expect(badMouth.body.error.code).toBe('415.002.014');
                expect((await putFrames(story, 'joy', { eyes: bad, box: BOX }).expect(415)).body.error.code).toBe('415.002.014');
                expect((await putFrames(story, 'joy', { mouth: bad, box: BOX }).expect(415)).body.error.code).toBe('415.002.014');
            }
            expect((await putFrames(story, 'joy', { eyes: Buffer.from('GIF89a nope'), mouth, box: BOX }).expect(415)).body.error.code).toBe('415.002.009');
            expect((await putFrames(story, 'joy', { eyes, mouth: Buffer.from('GIF89a nope'), box: BOX }).expect(415)).body.error.code).toBe('415.002.009');
            expect((await putFrames(story, 'joy', { eyes: Buffer.from('GIF89a nope'), box: BOX }).expect(415)).body.error.code).toBe('415.002.009');
            expect((await putFrames(story, 'joy', { mouth: Buffer.from('GIF89a nope'), box: BOX }).expect(415)).body.error.code).toBe('415.002.009');

            const badBoxes: Array<string | undefined> = [
                undefined,
                'not json',
                '[]',
                '{}',
                JSON.stringify({ x: 0, y: 0, w: 1 }),
                JSON.stringify({ ...BOX, x: 'a' }),
                JSON.stringify({ ...BOX, x: -0.1 }),
                JSON.stringify({ ...BOX, w: 0 }),
                JSON.stringify({ ...BOX, x: 0.8, w: 0.3 }),
                JSON.stringify({ ...BOX, y: 0.9, h: 0.2 }),
            ];
            for (const box of badBoxes) {
                const bad = await putFrames(story, 'joy', { eyes, mouth, box }).expect(422);
                expect(bad.body.error.code).toBe('422.002.021');
                expect((await putFrames(story, 'joy', { eyes, box }).expect(422)).body.error.code).toBe('422.002.021');
            }
            const tooLarge = await putFrames(story, 'joy', { eyes: Buffer.concat([png('big'), Buffer.alloc(15 * 1024 * 1024)]), mouth, box: BOX }).expect(413);
            expect(tooLarge.body.error.code).toBe('413.002.010');

            expect(await filesUnder(t.imageDir)).toEqual(before);
            expect((await getStory(story.id)).characters[0].expressions[0].frames).toBeNull();
            await putFrames(story, 'neutral', { eyes, mouth, box: BOX }).expect(400);
            await t.http.delete(framesPath(story, 'neutral')).expect(400);
        });

        it('a new or redrawn Expression drops its frames and their files', async () => {
            const { story, expression } = await withFrames();
            const oldFrames = expression.frames!;
            const oldImage = expression.imagePath;
            const oldCutout = expression.cutoutPath!;

            await upload(story, 'joy', png('new-face')).expect(200);
            const uploaded = (await getStory(story.id)).characters[0].expressions[0];
            expect(uploaded.frames).toBeNull();
            expect(await filesUnder(t.imageDir)).toEqual([uploaded.imagePath]);
            expect(await filesUnder(t.imageDir)).not.toContain(oldFrames.eyesPath);
            expect(await filesUnder(t.imageDir)).not.toContain(oldCutout);
            expect(await filesUnder(t.imageDir)).not.toContain(oldImage);

            const { story: second, expression: secondExpression } = await withFrames();
            await pickReferenceImage(second.id, second.characters[0].id, 'mira');
            t.gateway.scriptImage('expression_image', {});
            const redrawn = ((await t.http.post(`${expressionPath(second, 'joy')}/draw`).expect(201)).body as Story).characters[0].expressions[0];
            expect(redrawn.frames).toBeNull();
            expect(await filesUnder(t.imageDir)).not.toContain(secondExpression.frames!.eyesPath);
            expect(await filesUnder(t.imageDir)).not.toContain(secondExpression.frames!.mouthPath);
            expect(await filesUnder(t.imageDir)).not.toContain(secondExpression.cutoutPath!);
        });

        it('a new cut-out, uploaded or drawn, drops its frames and their files', async () => {
            const { story, expression } = await withFrames();
            const oldFrames = expression.frames!;
            const oldCutout = expression.cutoutPath!;

            const replaced = ((await t.http.put(`${expressionPath(story, 'joy')}/cutout`).attach('image', await picture('webp', true), 'cut.webp').expect(200)).body as Story).characters[0].expressions[0];
            expect(replaced.frames).toBeNull();
            expect(replaced.cutoutPath).not.toBe(oldCutout);
            expect(await filesUnder(t.imageDir)).toEqual([replaced.imagePath, replaced.cutoutPath!].sort());
            expect(await filesUnder(t.imageDir)).not.toContain(oldFrames.eyesPath);

            const eyes = await picture('png', true);
            const mouth = await picture('webp', true);
            await putFrames(story, 'joy', { eyes, mouth, box: BOX }).expect(200);
            t.gateway.scriptImage('image_cutout', { image: { bytes: await picture('png', true), mimeType: 'image/png' } });
            const recut = ((await t.http.post(`${expressionPath(story, 'joy')}/cutout?with=venice`).expect(201)).body as Story).characters[0].expressions[0];
            expect(recut.frames).toBeNull();
            expect(recut.cutoutPath).not.toBe(replaced.cutoutPath);
            expect(await filesUnder(t.imageDir)).toEqual([recut.imagePath, recut.cutoutPath!].sort());
        });

        it('removing the Expression or its Character deletes its frames and their files', async () => {
            const { story } = await withFrames();
            await t.http.delete(expressionPath(story, 'joy')).expect(200);
            expect(await filesUnder(t.imageDir)).toEqual([]);

            const second = await withFrames();
            await t.http.delete(`/api/stories/${second.story.id}/characters/${second.story.characters[0].id}`).expect(200);
            expect(await filesUnder(t.imageDir)).toEqual([]);

            // A single mouth patch goes too.
            const single = await createStory();
            await upload(single, 'joy', png('base')).expect(200);
            await t.http.put(`${expressionPath(single, 'joy')}/cutout`).attach('image', await picture('png', true), 'cut.png').expect(200);
            await putFrames(single, 'joy', { mouth: await picture('webp', true), box: BOX }).expect(200);
            await t.http.delete(expressionPath(single, 'joy')).expect(200);
            expect(await filesUnder(t.imageDir)).toEqual([]);
        });

        it('Duplicate Story copies the frames to files of its own, and a Character card leaves them out', async () => {
            const { story, expression } = await withFrames();
            const { body } = await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201);
            const copy = body as Story;
            const copied = copy.characters[0].expressions[0];
            expect(copied.frames).toEqual({
                eyesPath: expect.stringMatching(new RegExp(`^expressions/story-${copy.id}/character-${copy.characters[0].id}-joy-[0-9a-f]+-frames-eyes\\.png$`)),
                mouthPath: expect.stringMatching(new RegExp(`^expressions/story-${copy.id}/character-${copy.characters[0].id}-joy-[0-9a-f]+-frames-mouth\\.webp$`)),
                box: BOX,
            });
            expect(copied.frames!.eyesPath).not.toBe(expression.frames!.eyesPath);
            expect(await readFile(path.join(t.imageDir, copied.frames!.eyesPath!))).toEqual(await readFile(path.join(t.imageDir, expression.frames!.eyesPath!)));
            expect(await readFile(path.join(t.imageDir, copied.frames!.mouthPath!))).toEqual(await readFile(path.join(t.imageDir, expression.frames!.mouthPath!)));

            const card = JSON.stringify(writeCard(copy as never, copy.characters[0] as never));
            expect(card).not.toContain(copied.frames!.eyesPath);
            expect(card).not.toContain(copied.frames!.mouthPath);
            expect(card).not.toContain('frames');

            // Deleting the source keeps the copy's files, frames included.
            await t.http.delete(`/api/stories/${story.id}`).expect(204);
            expect(await filesUnder(t.imageDir)).toEqual([copied.imagePath, copied.cutoutPath!, copied.frames!.eyesPath!, copied.frames!.mouthPath!].sort());
        });

        it('duplicates single-patch frames with the missing path still null, and deletes only the patch it has', async () => {
            const created = await createStory();
            await upload(created, 'joy', png('base')).expect(200);
            await t.http.put(`${expressionPath(created, 'joy')}/cutout`).attach('image', await picture('png', true), 'cut.png').expect(200);
            const mouth = await picture('webp', true);
            const story = (await putFrames(created, 'joy', { mouth, box: BOX }).expect(200)).body as Story;
            const source = story.characters[0].expressions[0];
            expect(source.frames).toEqual({ eyesPath: null, mouthPath: expect.stringMatching(/-frames-mouth\.webp$/), box: BOX });

            const { body } = await t.http.post(`/api/stories/${story.id}/duplicate`).expect(201);
            const copy = body as Story;
            const copied = copy.characters[0].expressions[0];
            expect(copied.frames).toEqual({
                eyesPath: null,
                mouthPath: expect.stringMatching(new RegExp(`^expressions/story-${copy.id}/character-${copy.characters[0].id}-joy-[0-9a-f]+-frames-mouth\\.webp$`)),
                box: BOX,
            });
            expect(copied.frames!.eyesPath).toBeNull();
            expect(copied.frames!.mouthPath).not.toBe(source.frames!.mouthPath);
            expect(await readFile(path.join(t.imageDir, copied.frames!.mouthPath!))).toEqual(mouth);
            const card = JSON.stringify(writeCard(copy as never, copy.characters[0] as never));
            expect(card).not.toContain(copied.frames!.mouthPath);
            expect(card).not.toContain('frames');

            // Deleting the source keeps the copy's one patch; deleting the copy removes it.
            await t.http.delete(`/api/stories/${story.id}`).expect(204);
            expect(await filesUnder(t.imageDir)).toEqual([copied.imagePath, copied.cutoutPath!, copied.frames!.mouthPath!].sort());
            await t.http.delete(`/api/stories/${copy.id}`).expect(204);
            expect(await filesUnder(t.imageDir)).toEqual([]);
        });

        it('adds the frames column and undoes cleanly', async () => {
            const dataSource = createDataSource(t.databaseUrl);
            await dataSource.initialize();
            try {
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                await dataSource.undoLastMigration({ transaction: 'all' });
                const gone = new pg.Client({ connectionString: t.databaseUrl });
                await gone.connect();
                try {
                    expect((await gone.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'character_expression' AND column_name = 'frames'`)).rows).toEqual([]);
                } finally {
                    await gone.end();
                }
                expect((await dataSource.runMigrations({ transaction: 'each' })).map((migration) => migration.name)).toEqual(['ExpressionFrames1764800000000', 'StageWeather1764810000000', 'Introductions1764820000000', 'IntroducedAs1764830000000', 'Signature1764840000000', 'PaintedRooms1764850000000', 'PlacesInside1764860000000', 'PaintedMap1764870000000']);
                const back = new pg.Client({ connectionString: t.databaseUrl });
                await back.connect();
                try {
                    expect((await back.query(`SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'character_expression' AND column_name = 'frames'`)).rows).toEqual([
                        { data_type: 'jsonb', is_nullable: 'YES' },
                    ]);
                } finally {
                    await back.end();
                }
            } finally {
                await dataSource.destroy();
            }
        });
    });
});

describe('Expressions through the real gateway', () => {
    let t: TestApp;

    beforeAll(async () => {
        // The real gateway against recorded Venice answers, so the UsageRecord is the real one.
        const net = recordedFetch([
            // The credit check before the draw, then the prompt limits, then the picture.
            { fixture: 'openrouter/credits.json' },
            { fixture: 'venice/balance.json' },
            { fixture: 'venice/models.json' },
            { fixture: 'venice/models.json' },
            { bytes: jpeg('drawn'), contentType: 'image/jpeg' },
        ]);
        t = await startTestApp({ modelGateway: 'real', fetch: net.fetch, providerKeys: TEST_KEYS });
    });

    afterAll(async () => {
        await t.close();
    });

    it("logs one image-pool UsageRecord of its own kind at the Snapshot model's 1K price, which Usage counts", async () => {
        const created = await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201);
        const story = (await t.http.post(`/api/stories/${created.body.id}/characters`).send(MIRA).expect(201)).body as Story;
        const characterId = story.characters[0].id;
        // A Reference image put in place directly: drawing one here would need more recorded answers.
        const referencePath = `reference-images/story-${story.id}/character-${characterId}-test.jpg`;
        await mkdir(path.join(t.imageDir, 'reference-images', `story-${story.id}`), { recursive: true });
        await writeFile(path.join(t.imageDir, referencePath), jpeg('reference'));
        const client = new pg.Client({ connectionString: t.databaseUrl });
        await client.connect();
        await client.query('UPDATE "character" SET reference_image_path = $1 WHERE id = $2', [referencePath, characterId]);

        const drawn = await t.http.post(`/api/stories/${story.id}/characters/${characterId}/expressions/surprise/draw`).expect(201);
        expect(drawn.body.characters[0].expressions[0]).toMatchObject({ emotion: 'surprise', outdated: false });

        const { rows } = await client.query(
            `SELECT kind, pool, model, host, images, cost_usd AS "costUsd", story_id AS "storyId", chat_id AS "chatId" FROM usage_record ORDER BY id`,
        );
        await client.end();
        expect(rows).toEqual([
            { kind: 'expression_image', pool: 'image', model: 'seedream-v4-edit', host: 'venice', images: 1, costUsd: '0.050000', storyId: story.id, chatId: null },
        ]);

        const usage = await t.http.get('/api/usage').expect(200);
        expect(usage.body.pools.image).toMatchObject({ spentUsd: 0.05, calls: 1, byKind: [{ kind: 'expression_image', spentUsd: 0.05, calls: 1 }] });
        expect(usage.body.pools.text).toMatchObject({ calls: 0 });
    });
});
