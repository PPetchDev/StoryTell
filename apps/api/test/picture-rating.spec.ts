import { snapshotImagePrompt, snapshotPromptMessages, SnapshotPromptInput } from '../src/manager/snapshot/prompt.js';
import { takeSnapshot } from './harness/snapshot.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// Picture rating (Settings): at 16+ a Snapshot is fanservice at most, like a 16+ gacha game,
// unless the story at that moment is nude or sexual, which is drawn as before. 18+ is the old behaviour.

const writerInput: SnapshotPromptInput = {
    identity: { name: 'Ash', description: 'The new keeper.' },
    setting: 'A lighthouse.',
    imageStyle: 'oil painting',
    cast: [{ name: 'Mira', appearance: 'Tall.' }],
    memories: [],
    messages: [{ speaker: 'Story', text: '@Mira: Mind the step.' }],
    hint: '',
    hintNames: [],
};
const imageInput = { identityName: 'Ash', scene: 'Mira laughs by the lamp.', imageStyle: 'oil painting', inFrame: [] };

const WRITER_RULE =
    '- Picture rating 16+: keep the image suggestive at most, as in a game rated 16+. Revealing outfits, swimwear, lingerie, steam and a low neckline are fine; nobody is nude and no sexual act is shown. Only when the story at this moment has someone nude or a sexual act may the scene show it.';
const IMAGE_LINE = 'Rated 16+: nobody is nude and no sexual act is shown, unless the scene above describes it.';

describe('Picture rating: the Snapshot prompts', () => {
    it('tells the scene writer to keep a 16+ picture suggestive at most, unless the story is explicit', () => {
        expect(snapshotPromptMessages({ ...writerInput, pictureRating: '16+' })[0].content).toContain(WRITER_RULE);
        expect(snapshotPromptMessages({ ...writerInput, pictureRating: '18+' })[0].content).not.toContain('Picture rating');
    });

    it('tells the image model the same at 16+, and nothing at 18+', () => {
        expect(snapshotImagePrompt({ ...imageInput, pictureRating: '16+' })).toContain(IMAGE_LINE);
        expect(snapshotImagePrompt({ ...imageInput, pictureRating: '18+' })).not.toContain('Rated 16+');
    });
});

describe('Picture rating: Settings and the Snapshot it draws', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await startTestApp();
    });

    afterAll(async () => {
        await t.close();
    });

    afterEach(async () => {
        await t.http.put('/api/settings').send({ pictureRating: '16+' }).expect(200);
        t.gateway.reset();
    });

    it('starts at 16+, saves 18+, and refuses anything else', async () => {
        expect((await t.http.get('/api/settings').expect(200)).body.settings.pictureRating).toBe('16+');
        expect((await t.http.put('/api/settings').send({ pictureRating: '18+' }).expect(200)).body.settings.pictureRating).toBe('18+');
        await t.http.put('/api/settings').send({ pictureRating: '12+' }).expect(400);
    });

    it('draws a Snapshot with the 16+ line while 16+ is chosen, and without it at 18+', async () => {
        const created = await t.http.post('/api/stories').send({ title: 'Rating', imageStyle: 'oil painting' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'An island.', opening: 'The lamp is out.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The keeper.' }).expect(200);
        await t.http
            .post(`/api/stories/${storyId}/characters`)
            .send({ name: 'Mira', appearance: 'Tall, black hair tied back.', personality: 'Guarded and dry.', voice: 'Short sentences.' })
            .expect(201);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;

        const drawnPrompt = async (): Promise<string> => {
            t.gateway.scriptText('snapshot_prompt', JSON.stringify({ in_frame: ['Mira'], scene: 'Mira laughs by the lamp.' }));
            await takeSnapshot(t.http, storyId, chatId);
            const deadline = Date.now() + 5_000;
            for (;;) {
                const state = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/snapshots`).expect(200)).body;
                if (state.jobs.every((job: { status: string }) => job.status !== 'pending')) break;
                if (Date.now() > deadline) throw new Error('The Snapshot job did not settle in time');
                await new Promise((resolve) => setTimeout(resolve, 20));
            }
            return t.gateway.imageCalls('snapshot_image').at(-1)!.prompt;
        };

        const writerRules = (): string => t.gateway.textCalls('snapshot_prompt').at(-1)!.messages[0].content;

        expect(await drawnPrompt()).toContain(IMAGE_LINE);
        expect(writerRules()).toContain(WRITER_RULE);
        await t.http.put('/api/settings').send({ pictureRating: '18+' }).expect(200);
        expect(await drawnPrompt()).not.toContain('Rated 16+');
        expect(writerRules()).not.toContain('Picture rating');
    });
});
