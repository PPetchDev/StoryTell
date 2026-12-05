import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Lines spoken before their Character joined the cast (.scratch/late-character-link/spec.md): when a
 * Character is added or named, the Story's stored speech parts with no Character whose name now
 * finds one through `speakerOf` are linked to it. A part that already has a Character, a name no one
 * matches, a word two Characters share and another Story's Chats are left as they are.
 */

type Status = 'pending' | 'done' | 'failed';

interface Part {
    kind: 'narration' | 'speech';
    text: string;
    characterId?: number | null;
    speakerName?: string;
}

interface Message {
    id: number;
    kind: 'user' | 'ai';
    parts?: Part[];
    judge?: { status: Status } | null;
    memory?: { status: Status } | null;
}

interface Chat {
    id: number;
    messages: Message[];
}

interface Story {
    id: number;
    characters: Array<{ id: number; name: string }>;
}

const OPENING = 'The throne room is cold.\n\n@Mira: Mind the step.';
const NO_CHANGE = '{"bond_changes":[],"arc_steps":[],"scene":{"move_on":false,"reason":"nothing yet"}}';
const NO_OPS = '{"operations":[]}';

const card = (name: string) => ({ name, appearance: 'Tall.', personality: 'Proud.', voice: 'Cold, short.' });

describe('Late Character link', () => {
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

    /** A playable Story with the given cast (Mira by default). */
    async function createStory(cast: string[] = ['Mira']): Promise<Story> {
        const created = await t.http.post('/api/stories').send({ title: 'The Court' }).expect(201);
        const storyId = created.body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A winter court.', opening: OPENING }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'A new page.' }).expect(200);
        for (const name of cast) await addCharacter(storyId, card(name));
        return read(storyId);
    }

    async function read(storyId: number): Promise<Story> {
        const { body } = await t.http.get(`/api/stories/${storyId}`).expect(200);
        return body as Story;
    }

    async function addCharacter(storyId: number, fields: object): Promise<Story> {
        const { body } = await t.http.post(`/api/stories/${storyId}/characters`).send(fields).expect(201);
        return body as Story;
    }

    async function updateCharacter(storyId: number, characterId: number, fields: object): Promise<Story> {
        const { body } = await t.http.patch(`/api/stories/${storyId}/characters/${characterId}`).send(fields).expect(200);
        return body as Story;
    }

    async function getChat(storyId: number, chatId: number): Promise<Chat> {
        const { body } = await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200);
        return body as Chat;
    }

    async function settled(storyId: number, chatId: number): Promise<Chat> {
        const deadline = Date.now() + 5_000;
        for (;;) {
            const chat = await getChat(storyId, chatId);
            const last = [...chat.messages].reverse().find((message) => message.kind === 'ai' && message.judge);
            if (!last || (last.judge?.status !== 'pending' && last.memory?.status !== 'pending')) return chat;
            if (Date.now() > deadline) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    /** A new Chat of the Story with one turn answered by `reply`, settled. */
    async function chatWithReply(storyId: number, reply: string): Promise<number> {
        const { body } = await t.http.post(`/api/stories/${storyId}/chats`).expect(201);
        const chatId = body.id as number;
        t.gateway.scriptText('turn', { text: reply, model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'Go on.' }).expect(201);
        await settled(storyId, chatId);
        return chatId;
    }

    /** The speech parts of the Chat's newest reply, as id-free facts. */
    async function lastSpeech(storyId: number, chatId: number): Promise<Array<Pick<Part, 'characterId' | 'speakerName' | 'text'>>> {
        const chat = await getChat(storyId, chatId);
        return (chat.messages.at(-1)!.parts ?? [])
            .filter((part) => part.kind === 'speech')
            .map((part) => ({ characterId: part.characterId, speakerName: part.speakerName, text: part.text }));
    }

    const idOf = (story: Story, name: string) => story.characters.find((character) => character.name === name)!.id;

    it('links a line spoken before the Character joined, keeping its name and text', async () => {
        const story = await createStory();
        const chatId = await chatWithReply(story.id, '@Empress Ysolde: Kneel.');
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: null, speakerName: 'Empress Ysolde', text: 'Kneel.' }]);

        const after = await addCharacter(story.id, card('Empress Ysolde Valmont'));
        expect(await lastSpeech(story.id, chatId)).toEqual([
            { characterId: idOf(after, 'Empress Ysolde Valmont'), speakerName: 'Empress Ysolde', text: 'Kneel.' },
        ]);
    });

    it('links on the name typed after a blank Character was added', async () => {
        const story = await createStory();
        const chatId = await chatWithReply(story.id, '@Empress Ysolde: Kneel.');

        const blank = await addCharacter(story.id, {});
        const added = blank.characters.find((character) => character.name === '')!;
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: null, speakerName: 'Empress Ysolde', text: 'Kneel.' }]);

        await updateCharacter(story.id, added.id, { name: 'Empress Ysolde Valmont' });
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: added.id, speakerName: 'Empress Ysolde', text: 'Kneel.' }]);
    });

    it('never moves a part that already has a Character, even when another name now matches', async () => {
        const story = await createStory();
        const mira = idOf(story, 'Mira');
        const chatId = await chatWithReply(story.id, '@Mira: Hush.');
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: mira, speakerName: 'Mira', text: 'Hush.' }]);

        // "Mira" would now find the new Character by her whole name.
        await updateCharacter(story.id, mira, { name: 'Mira Vance' });
        await addCharacter(story.id, card('Mira'));
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: mira, speakerName: 'Mira', text: 'Hush.' }]);
    });

    it('leaves a name no Character matches, and a word two Characters share, unlinked', async () => {
        const story = await createStory(['Mira', 'Tamsin Valmont', 'Mireille Valmont']);
        const chatId = await chatWithReply(story.id, '@Headmistress: Silence.\n\n@Valmont: Hush.');
        const unlinked = [
            { characterId: null, speakerName: 'Headmistress', text: 'Silence.' },
            { characterId: null, speakerName: 'Valmont', text: 'Hush.' },
        ];
        expect(await lastSpeech(story.id, chatId)).toEqual(unlinked);

        await addCharacter(story.id, card('Headmaster Crane'));
        await updateCharacter(story.id, idOf(story, 'Tamsin Valmont'), { name: 'Tamsin Valmont' });
        expect(await lastSpeech(story.id, chatId)).toEqual(unlinked);
    });

    it('leaves another Story’s Chats untouched', async () => {
        const story = await createStory();
        const other = await createStory();
        const otherChatId = await chatWithReply(other.id, '@Empress Ysolde: Kneel.');

        await addCharacter(story.id, card('Empress Ysolde Valmont'));
        expect(await lastSpeech(other.id, otherChatId)).toEqual([{ characterId: null, speakerName: 'Empress Ysolde', text: 'Kneel.' }]);
    });

    it('links the parts again when a removed Character is added back under the same name', async () => {
        const story = await createStory(['Mira', 'Empress Ysolde Valmont']);
        const first = idOf(story, 'Empress Ysolde Valmont');
        const chatId = await chatWithReply(story.id, '@Empress Ysolde: Kneel.');
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: first, speakerName: 'Empress Ysolde Valmont', text: 'Kneel.' }]);

        await t.http.delete(`/api/stories/${story.id}/characters/${first}`).expect(200);
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: null, speakerName: 'Empress Ysolde Valmont', text: 'Kneel.' }]);

        const after = await addCharacter(story.id, card('Empress Ysolde Valmont'));
        const second = idOf(after, 'Empress Ysolde Valmont');
        expect(second).not.toBe(first);
        expect(await lastSpeech(story.id, chatId)).toEqual([{ characterId: second, speakerName: 'Empress Ysolde Valmont', text: 'Kneel.' }]);
    });
});
