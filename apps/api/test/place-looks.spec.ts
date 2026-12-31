import { detailsReminder, PLACE_AGE_SHOWN, PLACE_LOOKS_RULE } from '../src/manager/chat/details/details.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/place-looks/spec.md: the Narrator is told how the Place looks where the story is, as the Story says it.

const NO_OPS = '{"operations":[]}';
const judged = (place: string) => JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' }, details: { place, outfits: [] } });
const told = (placeLooks: string | null | undefined, placeAge: number | null = null) => detailsReminder({ place: 'The Hall', weather: null, outfits: [], placeAge, placeLooks }, []).where;

describe('the words', () => {
    it('are how the Place looks after its name, as one line that ends once, then what to do with it', () => {
        expect(told('A timber hall with a bar')).toEqual([`Place: The Hall. How it looks: A timber hall with a bar. ${PLACE_LOOKS_RULE}`]);
        expect(told('  A timber hall.\n\nA bar!  ')).toEqual([`Place: The Hall. How it looks: A timber hall. A bar! ${PLACE_LOOKS_RULE}`]);
    });

    it('are the name alone when the Story says nothing of it, and nothing at all once the Place is old', () => {
        for (const none of [undefined, null, '', '  \n ']) expect(told(none)).toEqual(['Place: The Hall.']);
        expect(told('A timber hall', PLACE_AGE_SHOWN)).toEqual([]);
    });
});

describe('How the Place looks (HTTP)', () => {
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

    const HALL = 'A timber guild hall with a flagstone floor';
    const UNDER = 'A drowned chapel under the lake';

    async function createStory() {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Silver Fox' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A kingdom.', opening: '@Nara: Stay a while.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Rin', description: 'A fox spirit.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Nara', appearance: 'Tall.', personality: 'Warm.', voice: 'Low.' }).expect(201);
        const ids: Record<string, number> = {};
        for (const [name, looks] of [['Guild Hall', HALL], ['Mirror Lake', ''], ['Beneath Mirror Lake', UNDER]]) {
            ids[name] = ((await t.http.post(`/api/stories/${storyId}/places`).send({ name, looks }).expect(201)).body.places as { id: number }[]).at(-1)!.id;
        }
        await t.http.patch(`/api/stories/${storyId}/places/${ids['Beneath Mirror Lake']}`).send({ insideId: ids['Mirror Lake'], hiddenUntilVisited: true }).expect(200);
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        return { storyId, chatId, ids };
    }

    /** Plays a turn whose Judge puts the story at `place`; what the Narrator was sent for it, and what everybody else was. */
    async function play(storyId: number, chatId: number, place: string) {
        const before = t.gateway.textCalls().length;
        t.gateway.scriptText('turn', { text: '@Nara: Come along.', model: 'glm-5.3' });
        t.gateway.scriptText('judge', judged(place));
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text: 'We walk on.' }).expect(201);
        for (let tries = 0; ; tries++) {
            const chat = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body;
            if (chat.messages.at(-1).judge?.status !== 'pending') break;
            if (tries === 250) throw new Error('The Judge never finished.');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        const calls = t.gateway.textCalls().slice(before);
        return { turn: JSON.stringify(calls.filter((call) => call.kind === 'turn')), others: JSON.stringify(calls.filter((call) => call.kind !== 'turn')) };
    }

    it('is told only of the Place the story is at, in whatever case or spacing the Chat has its name', async () => {
        const { storyId, chatId } = await createStory();
        const nowhere = await play(storyId, chatId, 'guild  hall');
        expect(nowhere.turn).not.toContain('How it looks');

        const inHall = await play(storyId, chatId, 'Mirror Lake');
        expect(inHall.turn).toContain(`Place: guild hall. How it looks: ${HALL}. ${PLACE_LOOKS_RULE} Where the newest replies show`);
        expect(inHall.turn).not.toContain('drowned chapel');

        // A Place without a line: its name alone. The one hidden inside it stays out until the story is there.
        const atLake = await play(storyId, chatId, 'Beneath Mirror Lake');
        expect(atLake.turn).toContain('Place: Mirror Lake. Where the newest replies show');
        expect(atLake.turn).not.toMatch(/How it looks|drowned chapel|flagstone/);

        const under = await play(storyId, chatId, 'a boat on the river');
        expect(under.turn).toContain(`Place: Beneath Mirror Lake. How it looks: ${UNDER}.`);

        // No Place of the Story's: as before.
        const elsewhere = await play(storyId, chatId, 'same');
        expect(elsewhere.turn).toContain('Place: a boat on the river. Where the newest replies show');
        // The Judge and Memory never read it.
        for (const { others } of [nowhere, inHall, atLake, under, elsewhere]) expect(others).not.toMatch(/How it looks|flagstone|drowned chapel/);
    });

    it('reads the line as the Story has it now, and keeps it out of the cached opening of the prompt', async () => {
        const { storyId, chatId, ids } = await createStory();
        await play(storyId, chatId, 'Guild Hall');
        const messagesOf = () => (t.gateway.textCalls('turn').at(-1) as unknown as { messages: { role: string; content: string }[] }).messages;
        await play(storyId, chatId, 'same');
        const first = messagesOf();
        await t.http.patch(`/api/stories/${storyId}/places/${ids['Guild Hall']}`).send({ looks: 'A marble hall' }).expect(200);
        await play(storyId, chatId, 'same');
        const second = messagesOf();
        expect(first[0]).toEqual(second[0]);
        expect(first.at(-1)!.content).toContain(`How it looks: ${HALL}.`);
        expect(second.at(-1)!.content).toContain('How it looks: A marble hall.');
        expect(JSON.stringify([...first.slice(0, -1), ...second.slice(0, -1)])).not.toContain('How it looks');
    });

    it('leaves Suggested replies as they were: they are told of no Place', async () => {
        const { storyId, chatId } = await createStory();
        await play(storyId, chatId, 'Guild Hall');
        t.gateway.scriptText('suggested_replies', '{"action":"I wait.","speech":"\\"Well?\\"","move":"I go."}');
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/suggestions`).expect(200);
        expect(t.gateway.textCalls('suggested_replies')).toHaveLength(1);
        expect(JSON.stringify(t.gateway.textCalls('suggested_replies'))).not.toMatch(/How it looks|flagstone/);
    });
});
