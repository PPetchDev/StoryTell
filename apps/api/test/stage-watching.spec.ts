import { DataSource } from 'typeorm';

import { ProviderOutageError } from '../src/errors/model-gateway.errors.js';
import { StageManagerService } from '../src/manager/chat/stage/stage.service.js';
import { ChatModelService } from '../src/model/chat/chat.service.js';
import { LedgerModelService } from '../src/model/ledger/ledger.service.js';
import { StageModelService } from '../src/model/stage/stage.service.js';
import { jpeg, judgement, picture, playTurn, readChat, stageChat, stageStory, StageView } from './harness/stage-chat.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/living-stage/issues/08-light-watching.md: the stage read on its own, and `drawing` with no gap between two pictures.

describe('Watching the stage', () => {
    let t: TestApp;
    let stage: StageManagerService;

    beforeAll(async () => {
        t = await startTestApp();
        stage = t.app.get(StageManagerService);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    const readStage = async (storyId: number, chatId: number) => (await t.http.get(`/api/stories/${storyId}/chats/${chatId}/stage`).expect(200)).body as { stage: StageView | null };

    async function wear(chatId: number, characterId: number, ...outfits: string[]): Promise<void> {
        for (const outfit of outfits) await t.app.get(DataSource).query(`INSERT INTO "detail_change" ("chat_id", "kind", "character_id", "value") VALUES ($1, 'outfit', $2, $3)`, [chatId, characterId, outfit]);
    }

    /** A gate a test opens when it has looked. */
    function gate(): { opened: Promise<void>; open: () => void } {
        let open!: () => void;
        const opened = new Promise<void>((resolve) => (open = resolve));
        return { opened, open };
    }

    it('answers exactly the stage the Chat answers, reading no Message; null where the Chat has none', async () => {
        const { storyId, ids } = await stageStory(t);
        const plainId = await stageChat(t, storyId, false);
        expect(await readStage(storyId, plainId)).toEqual({ stage: null });

        const chatId = await stageChat(t, storyId);
        t.gateway.scriptImage('place_picture', picture('camp'), picture('camp-rain'));
        t.gateway.scriptImage('outfit_sprite', picture('robe'));
        const chat = await playTurn(t, storyId, chatId, judgement({ details: { place: 'the camp', outfits: [{ character: 'Nara', outfit: 'a silk robe' }] }, look: { weather: 'rain', indoors: false } }));
        expect(chat.stage).toMatchObject({ placePicturePath: expect.stringContaining('place-rain'), outfits: [{ characterId: ids.Nara }], drawing: 0 });

        const withMessages = vi.spyOn(t.app.get(ChatModelService), 'findWithMessages');
        expect(await readStage(storyId, chatId)).toEqual({ stage: chat.stage });
        expect(withMessages).not.toHaveBeenCalled();
    });

    it('refuses as reading the Chat does: a Story or Chat not there, another Story\'s Chat, an id that is no number', async () => {
        const { storyId } = await stageStory(t);
        const other = await stageStory(t);
        const chatId = await stageChat(t, storyId, false);
        for (const [story, chat] of [[storyId, 999_999], [999_999, chatId], [other.storyId, chatId], [storyId, 'x']]) {
            const url = `/api/stories/${story}/chats/${chat}`;
            const whole = await t.http.get(url);
            const alone = await t.http.get(`${url}/stage`);
            expect(whole.status).toBeGreaterThanOrEqual(400);
            expect([alone.status, alone.body.error.code]).toEqual([whole.status, whole.body.error.code]);
        }
    });

    it('says it is drawing between two pictures, there and on the Chat, and not once the last round ends, failed or not', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await wear(chatId, ids.Kai, 'a silk robe', 'a wool gown');
        t.gateway.scriptImage('outfit_sprite', picture('gown'), new ProviderOutageError('down'));

        // Held where the first picture is done and the next not begun: no row says drawing.
        const model = t.app.get(StageModelService);
        const finish = model.finishSprite.bind(model);
        const between = gate();
        const looked = gate();
        vi.spyOn(model, 'finishSprite').mockImplementation(async (...args) => {
            await finish(...args);
            between.open();
            await looked.opened;
        });
        stage.dress(storyId, chatId);
        await between.opened;
        expect(await model.drawingFor(storyId, chatId)).toBe(0);
        const seen = await readStage(storyId, chatId);
        expect(seen.stage!.drawing).toBe(1);
        expect(seen.stage!.outfits[0].sprites).toHaveLength(1);
        expect((await readChat(t, storyId, chatId)).stage!.drawing).toBe(1);

        looked.open();
        await stage.idle(chatId);
        expect(t.gateway.imageCalls('outfit_sprite')).toHaveLength(2);
        expect((await readStage(storyId, chatId)).stage!.drawing).toBe(0);
        expect((await readChat(t, storyId, chatId)).stage!.drawing).toBe(0);
    });

    it('a picture finished while the stage is read is looked for once more, never missed', async () => {
        const { storyId, ids } = await stageStory(t, ['Nara', 'Kai']);
        const chatId = await stageChat(t, storyId);
        await wear(chatId, ids.Kai, 'a silk robe');
        const drawing = gate();
        const generate = t.gateway.generateImage.bind(t.gateway);
        vi.spyOn(t.gateway, 'generateImage').mockImplementation(async (request) => {
            await drawing.opened;
            return generate(request);
        });
        t.gateway.scriptImage('outfit_sprite', picture('robe'));
        stage.dress(storyId, chatId);

        // The round ends after the outfit is read as not drawn, before the answer goes out.
        const model = t.app.get(StageModelService);
        const ready = model.readySprites.bind(model);
        let first = true;
        await vi.waitFor(async () => expect(await model.drawingFor(storyId, chatId)).toBe(1), { timeout: 5_000, interval: 10 });
        vi.spyOn(model, 'readySprites').mockImplementation(async (...args) => {
            const rows = await ready(...args);
            if (first) {
                first = false;
                drawing.open();
                await stage.idle(chatId);
            }
            return rows;
        });
        expect((await readStage(storyId, chatId)).stage!).toMatchObject({ outfits: [], drawing: 1 });
        expect((await readStage(storyId, chatId)).stage!).toMatchObject({ outfits: [{ characterId: ids.Kai }], drawing: 0 });
    });

    it('is drawing from the moment the reply reads as judged', async () => {
        const { storyId } = await stageStory(t);
        const chatId = await stageChat(t, storyId);
        // Every look at a Chat whose newest reply is judged, until the stage is done: none may say 0 with the robe not there.
        t.gateway.scriptImage('outfit_sprite', picture('robe', 150));
        const early: number[] = [];
        let watching = true;
        const watch = (async () => {
            while (watching) {
                const chat = await readChat(t, storyId, chatId);
                const last = chat.messages.at(-1)!;
                if (chat.messages.length > 1 && last.kind === 'ai' && last.judge?.status === 'done' && chat.stage!.outfits.length === 0) early.push(chat.stage!.drawing);
            }
        })();
        await playTurn(t, storyId, chatId, judgement({ details: { outfits: [{ character: 'Nara', outfit: 'a silk robe' }] } }));
        watching = false;
        await watch;
        expect(early.length).toBeGreaterThan(0);
        expect(early.filter((drawing) => drawing < 1)).toEqual([]);
    });

    it('queues the round at once after the judgement, before anything else can be written', async () => {
        const { storyId } = await stageStory(t);
        await t.http.put(`/api/stories/${storyId}/role/expressions/joy`).attach('image', jpeg('joy'), 'joy.jpg').expect(200);
        const chatId = await stageChat(t, storyId);
        await stage.idle(chatId);
        const ledger = t.app.get(LedgerModelService);
        const record = ledger.record.bind(ledger);
        const queued: boolean[] = [];
        vi.spyOn(ledger, 'record').mockImplementation(async (...args) => {
            queued.push(stage.dressing(chatId));
            await record(...args);
            // Runs before the database can answer another query: a write awaited between the record and the round is caught here.
            setImmediate(() => queued.push(stage.dressing(chatId)));
        });
        const chat = await playTurn(t, storyId, chatId, judgement({ user_emotion: 'joy' }));
        expect(queued).toEqual([false, true]);
        expect(chat.messages.at(-1)!.judge?.status).toBe('done');
    });

    it('with the switch off nothing is being drawn', async () => {
        const { storyId, ids } = await stageStory(t);
        const chatId = await stageChat(t, storyId, false);
        await wear(chatId, ids.Nara, 'a silk robe');
        stage.dress(storyId, chatId);
        expect(await readStage(storyId, chatId)).toEqual({ stage: null });
        await stage.idle(chatId);
        expect(t.gateway.imageCalls()).toEqual([]);
    });
});
