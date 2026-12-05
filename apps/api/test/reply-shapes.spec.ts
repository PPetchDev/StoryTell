import { DataSource } from 'typeorm';
import webpush from 'web-push';

import { SESSION_COOKIE, sessionKey, signSession } from '../src/api/auth/session.js';
import { ChatManagerService } from '../src/manager/chat/chat.service.js';
import { inQuietHours } from '../src/manager/chat/reach-out/reach-out.js';
import { historyPartsText, parseReply, releasedText, ReplyPart } from '../src/manager/chat/turn/reply-parser.js';
import { AccountModelService } from '../src/model/account/account.service.js';
import { startTestApp, TestApp } from './harness/test-app.js';

/**
 * Reply shapes the parser misses (.scratch/reply-shapes/spec.md): a speech line written without its
 * `@` (shape A, `Mira: …`), and a reply with no speech line whose Characters speak in quoted
 * paragraphs (shape B). Shape C, bare paragraphs with no name and no quote, stays narration. A reply
 * that already has `@Name:` lines is read exactly as before.
 */

const MIRA = { id: 1, name: 'Mira Vance' };
const KAI = { id: 2, name: 'Kai Rowe' };
const CAST = [MIRA, KAI];
const speech = (character: { id: number; name: string }, text: string): ReplyPart => ({ kind: 'speech', characterId: character.id, speakerName: character.name, text });
const narration = (text: string): ReplyPart => ({ kind: 'narration', text });

describe('Reply shapes: shape A, a speech line without the @ (pure)', () => {
    it('reads `Mira:`, `Mira Vance:` and `*Mira*:` as speech of that Character, the canonical name stamped', () => {
        expect(parseReply('Mira: Boots off.', CAST, 'Ash').parts).toEqual([speech(MIRA, 'Boots off.')]);
        expect(parseReply('Mira Vance: Boots off.', CAST, 'Ash').parts).toEqual([speech(MIRA, 'Boots off.')]);
        expect(parseReply('*Mira*: Boots off.', CAST, 'Ash').parts).toEqual([speech(MIRA, 'Boots off.')]);
        expect(parseReply('mira vance: Boots off.', CAST, 'Ash').parts).toEqual([speech(MIRA, 'Boots off.')]);
        expect(parseReply('Rowe: Late again.', CAST, 'Ash').parts).toEqual([speech(KAI, 'Late again.')]);
    });

    it('leaves a line whose name is no Character’s as narration, and a word two Characters share names neither', () => {
        const signs = 'Note: the lamp is out.\n\nClosed: until spring.';
        expect(parseReply(signs, CAST, 'Ash')).toEqual({ parts: [narration('Note: the lamp is out.\n\nClosed: until spring.')], unknownSpeakers: [], cutAtUserLine: false, droppedSpeakers: [] });
        const sisters = [
            { id: 1, name: 'Tamsin Valmont' },
            { id: 2, name: 'Mireille Valmont' },
        ];
        expect(parseReply('Valmont: Hush.', sisters, 'Ash').parts).toEqual([narration('Valmont: Hush.')]);
    });

    it('leaves narration that opens with a Character’s name and has a colon later', () => {
        const reply = 'Mira had one rule: never lend books.\n\nMira Vance kept to it: always.';
        expect(parseReply(reply, CAST, 'Ash').parts).toEqual([narration(reply)]);
    });

    it('reads a reply with `@Name:` lines exactly as before, part for part', () => {
        const reply = [
            'Rain lashes the glass. The sign by the door reads: CLOSED.',
            '',
            '@Mira Vance: You’re late, keeper.',
            'Boots off.',
            '@Kai: Told you.',
            '',
            '@Somebody: Who?',
            '',
            'Mira had one rule: never lend books.',
        ].join('\n');
        expect(parseReply(reply, CAST, 'Ash')).toEqual({
            parts: [
                narration('Rain lashes the glass. The sign by the door reads: CLOSED.'),
                speech(MIRA, 'You’re late, keeper.\nBoots off.'),
                speech(KAI, 'Told you.'),
                { kind: 'speech', characterId: null, speakerName: 'Somebody', text: 'Who?' },
                narration('Mira had one rule: never lend books.'),
            ],
            unknownSpeakers: ['Somebody'],
            cutAtUserLine: false,
            droppedSpeakers: [],
        });
    });

    it('reads a line without the @ even where the reply has `@Name:` lines', () => {
        expect(parseReply('@Kai Rowe: Told you.\n\nMira: Hush.', CAST, 'Ash').parts).toEqual([speech(KAI, 'Told you.'), speech(MIRA, 'Hush.')]);
    });

    it('still cuts the reply at a line written as the worn identity, with or without the @', () => {
        for (const line of ['Ash: I sit.', '@Ash: I sit.', '*Ash*: I sit.', 'You: I sit.']) {
            const read = parseReply(`Mira: Sit.\n\n${line}\n\nMira: Good.`, CAST, 'Ash');
            expect(read.parts).toEqual([speech(MIRA, 'Sit.')]);
            expect(read.cutAtUserLine).toBe(true);
        }
    });

    it('drops a Character sitting out however their name was written', () => {
        const read = parseReply('Kai: Go.\nNow.\n\nMira: Stay.', CAST, 'Ash', { sittingOut: [KAI.id] });
        expect(read.parts).toEqual([speech(MIRA, 'Stay.')]);
        expect(read.droppedSpeakers).toEqual(['Kai Rowe']);
    });

    it('continues a speech line with the line under it, and gives a name standing alone the next paragraph, as with the @', () => {
        expect(parseReply('Mira: First.\nSecond.\n\nThe fire spat.', CAST, 'Ash').parts).toEqual([speech(MIRA, 'First.\nSecond.'), narration('The fire spat.')]);
        expect(parseReply('Mira:\n\nFine, then.\n\nThe fire spat.', CAST, 'Ash').parts).toEqual([speech(MIRA, 'Fine, then.'), narration('The fire spat.')]);
    });

    it('reads the Opening and an edited AI Message (guard off) the same way', () => {
        expect(parseReply('The lamp is out.\n\nMira: Boots off.', CAST, 'Ash', { guard: false }).parts).toEqual([narration('The lamp is out.'), speech(MIRA, 'Boots off.')]);
    });

    it('splits a prose line written without the @, as it splits one with it', () => {
        expect(parseReply('Mira: "Going." She turns. "Sleep well."', CAST, 'Ash').parts).toEqual([speech(MIRA, 'Going.'), narration('She turns.'), speech(MIRA, 'Sleep well.')]);
    });
});

describe('Reply shapes: shape B, quoted paragraphs with no speech line (pure)', () => {
    it('gives the one Character present the quoted words, the narration kept and a bare tag gone', () => {
        const reply = '"Sit," she said.\n\nShe pushed the stool over.\n\n"Not there," she said, pointing at the dry log.';
        expect(parseReply(reply, CAST, 'Ash', { present: [MIRA.id] }).parts).toEqual([
            speech(MIRA, 'Sit.'),
            narration('She pushed the stool over.'),
            speech(MIRA, 'Not there.'),
            narration('She said, pointing at the dry log.'),
        ]);
    });

    // Speech-line repair's rule, kept (.scratch/reply-shapes/spec.md, shape B): with several present, only a tag naming one with a verb of saying tells who.
    it('with two present, gives a paragraph to the one its speech tag names, and leaves one that names neither, even after a speaker', () => {
        const reply = '"Hand me that," Kai said.\n\n"No," he said.\n\n"Mine," Mira muttered into her cup.';
        expect(parseReply(reply, CAST, 'Ash').parts).toEqual([speech(KAI, 'Hand me that.'), narration('"No," he said.'), speech(MIRA, 'Mine.'), narration('Mira muttered into her cup.')]);
    });

    it('with two present, leaves a paragraph that names neither when no speaker came before it, and one that names both', () => {
        for (const reply of ['"No," she said.\n\n"Then go," he answered.', '"Mine." Kai watched Mira take it anyway.', '"Sit," she told Mira.']) {
            expect(parseReply(reply, CAST, 'Ash').parts).toEqual([narration(reply)]);
        }
    });

    it('never gives the worn identity’s words to a Character', () => {
        const reply = '"Evening," Ash said, and held up the bag.\n\nMira only nodded.';
        expect(parseReply(reply, CAST, 'Ash', { present: [MIRA.id] }).parts).toEqual([narration(reply)]);
        expect(parseReply('"Evening." Ash held up the bag.', CAST, 'Ash', { present: [MIRA.id] }).parts).toEqual([narration('"Evening." Ash held up the bag.')]);
    });

    it('leaves a quotation mid-sentence, a sign and a remembered line as narration', () => {
        for (const reply of ['She said, "Sit."', '"Closed," the sign read.', '"Never trust a ferryman," her mother had once said.']) {
            expect(parseReply(reply, CAST, 'Ash', { present: [MIRA.id] }).parts).toEqual([narration(reply)]);
        }
    });

    it('never gives the words to a Character sitting out', () => {
        const reply = '"Go," Kai said.';
        expect(parseReply(reply, CAST, 'Ash', { sittingOut: [KAI.id] }).parts).toEqual([narration(reply)]);
    });

    it('leaves a reply that has a speech line, with or without the @, as written', () => {
        expect(parseReply('"Odd," she said.\n\nMira: Tea?', CAST, 'Ash', { present: [MIRA.id] }).parts).toEqual([narration('"Odd," she said.'), speech(MIRA, 'Tea?')]);
    });

    it('counts the whole cast present when none is given, so a one-Character Story still reads', () => {
        expect(parseReply('"Sit," she said.', [MIRA], 'Ash', { guard: false }).parts).toEqual([speech(MIRA, 'Sit.')]);
    });

    it('can be turned off, for the turn that reads it itself', () => {
        expect(parseReply('"Sit," she said.', [MIRA], 'Ash', { quotedParagraphs: false }).parts).toEqual([narration('"Sit," she said.')]);
    });
});

describe('Reply shapes: shape C stays narration (pure)', () => {
    it('leaves bare paragraphs with no name and no quote as they are', () => {
        const reply = 'The rain came down hard.\n\nShe waited by the door, and said nothing for a long time.';
        expect(parseReply(reply, CAST, 'Ash').parts).toEqual([narration(reply)]);
        expect(historyPartsText([narration(reply)], CAST, 'Ash')).toBe(reply);
    });
});

describe('Reply shapes: the history (pure)', () => {
    it('gives a stored narration line written `Mira: …` to the prompt as `@Mira Vance: …`', () => {
        const stored = [narration('The lamp gutters.\n\nMira: Hello, keeper.\n\nShe waits.')];
        expect(historyPartsText(stored, CAST, 'Ash')).toBe('The lamp gutters.\n\n@Mira Vance: Hello, keeper.\n\nShe waits.');
        // Without the cast, as before.
        expect(historyPartsText(stored)).toBe('The lamp gutters.\n\nMira: Hello, keeper.\n\nShe waits.');
    });

    it('gives a stored reply with no speech line its quoted paragraphs as `@Name:` lines', () => {
        expect(historyPartsText([narration('"Sit," she said.\n\nThe fire spat.')], [MIRA], 'Ash')).toBe('@Mira Vance: Sit.\n\nThe fire spat.');
    });

    it('reads a reply with neither exactly as without the cast', () => {
        const stored: ReplyPart[] = [
            narration('Rain lashes the glass. The sign reads: CLOSED.\nSo it goes.'),
            speech(MIRA, '"Going." She turns. "Sleep." *softly*'),
            narration('"Odd," she said.'),
            speech(KAI, 'Fine.'),
        ];
        expect(historyPartsText(stored, CAST, 'Ash')).toBe(historyPartsText(stored));
    });
});

describe('Reply shapes: while a reply streams (pure)', () => {
    it('holds back an unfinished line that could still become a Character’s name and a colon', () => {
        for (const held of ['Mir', 'Mira', 'Mira ', 'Mira V', 'Mira Vance', '*Mira', 'Rowe']) {
            expect(releasedText(`Rain.\n${held}`, 'Ash', CAST)).toEqual({ text: 'Rain.\n', userLine: false });
        }
    });

    it('shows a line at once that can no longer become one, and the whole line once its colon has come', () => {
        for (const shown of ['Mira looked up', 'The', 'Mira.', 'Mira: Fi', 'Note: th']) {
            expect(releasedText(`Rain.\n${shown}`, 'Ash', CAST)).toEqual({ text: `Rain.\n${shown}`, userLine: false });
        }
    });

    it('holds nothing more without the cast, as before', () => {
        expect(releasedText('Rain.\nMir', 'Ash')).toEqual({ text: 'Rain.\nMir', userLine: false });
    });
});

const NO_CHANGE = JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' } });
const NO_OPS = '{"operations":[]}';

describe('Reply shapes: the turn, an edit, the Opening and the history (HTTP)', () => {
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

    async function chatWith(opening = 'The lamp went out an hour ago.'): Promise<{ storyId: number; chatId: number; miraId: number }> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Lighthouse' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting: 'A lighthouse.', opening }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const cast = (await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira Vance', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201)).body
            .characters as { id: number; name: string }[];
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id as number;
        return { storyId, chatId, miraId: cast[0].id };
    }

    async function play(storyId: number, chatId: number, reply: string, text = 'I shake off the rain.') {
        t.gateway.scriptText('turn', { text: reply, model: 'glm-5.3' });
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).send({ text }).expect(201);
        await t.app.get(ChatManagerService).replyCallsSettled(chatId);
        await t.app.get(ChatManagerService).backgroundIdle(chatId);
        return (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.at(-1) as { id: number; parts: ReplyPart[] };
    }

    const lastPrompt = (kind: 'turn' | 'suggested_replies') =>
        t.gateway
            .textCalls(kind)
            .at(-1)!
            .messages.map((message) => message.content)
            .join('\n');

    it('stores a reply written with bare names as speech, and the next prompt holds it on `@Name:` lines', async () => {
        const { storyId, chatId, miraId } = await chatWith();

        const reply = await play(storyId, chatId, 'Rain lashes the glass.\n\nMira: You’re late, keeper.\n\nShe slides the logbook across.\n\nMira Vance: Boots off.');

        expect(reply.parts).toEqual([
            { kind: 'narration', text: 'Rain lashes the glass.' },
            { kind: 'speech', characterId: miraId, speakerName: 'Mira Vance', text: 'You’re late, keeper.', emotion: null },
            { kind: 'narration', text: 'She slides the logbook across.' },
            { kind: 'speech', characterId: miraId, speakerName: 'Mira Vance', text: 'Boots off.', emotion: null },
        ]);
        await play(storyId, chatId, '@Mira Vance: Well?', 'I sit.');
        const prompt = lastPrompt('turn');
        expect(prompt).toContain('@Mira Vance: You’re late, keeper.');
        expect(prompt).toContain('@Mira Vance: Boots off.');
        expect(prompt).not.toMatch(/^Mira: /m);
    });

    it('stores a reply with `@Name:` lines as it always did', async () => {
        const { storyId, chatId, miraId } = await chatWith();

        const reply = await play(storyId, chatId, 'Rain lashes the glass. The board reads: CLOSED.\n\n@Mira Vance: You’re late.\n\n"Odd," she said.');

        expect(reply.parts).toEqual([
            { kind: 'narration', text: 'Rain lashes the glass. The board reads: CLOSED.' },
            { kind: 'speech', characterId: miraId, speakerName: 'Mira Vance', text: 'You’re late.', emotion: null },
            { kind: 'narration', text: '"Odd," she said.' },
        ]);
    });

    it('reads an edited AI Message written with a bare name as speech', async () => {
        const { storyId, chatId, miraId } = await chatWith();
        const reply = await play(storyId, chatId, 'Rain lashes the glass.');

        // An edited reply is judged afresh.
        t.gateway.scriptText('judge', NO_CHANGE);
        t.gateway.scriptText('memory_extraction', NO_OPS);
        await t.http.patch(`/api/stories/${storyId}/chats/${chatId}/messages/${reply.id}`).send({ text: 'Rain lashes the glass.\n\nMira: Boots off, keeper.' }).expect(200);
        await t.app.get(ChatManagerService).replyCallsSettled(chatId);
        await t.app.get(ChatManagerService).backgroundIdle(chatId);

        const edited = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.find((message: { id: number }) => message.id === reply.id);
        expect(edited.parts).toEqual([
            { kind: 'narration', text: 'Rain lashes the glass.' },
            { kind: 'speech', characterId: miraId, speakerName: 'Mira Vance', text: 'Boots off, keeper.', emotion: null },
        ]);
        await play(storyId, chatId, '@Mira Vance: Well?', 'I sit.');
        expect(lastPrompt('turn')).toContain('@Mira Vance: Boots off, keeper.');
    });

    it('reads an Opening written with a bare name as speech', async () => {
        const { storyId, chatId, miraId } = await chatWith('The lamp went out an hour ago.\n\nMira: Boots off, keeper.');

        const opening = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages[0];

        expect(opening.parts).toEqual([
            { kind: 'narration', text: 'The lamp went out an hour ago.' },
            { kind: 'speech', characterId: miraId, speakerName: 'Mira Vance', text: 'Boots off, keeper.', emotion: null },
        ]);
    });

    it('gives a stored Message whose narration holds `Mira: …` lines to the turn and to Suggested replies as `@Mira Vance: …`', async () => {
        const { storyId, chatId } = await chatWith();
        const reply = await play(storyId, chatId, 'The lamp gutters.');
        // A reply stored before this: its bare line kept as narration.
        await t.app.get(DataSource).query(`UPDATE message_part SET text = $1 WHERE message_id = $2 AND kind = 'narration'`, ['The lamp gutters.\n\nMira: Hello, keeper.', reply.id]);

        t.gateway.scriptText('suggested_replies', '{"action":"I wait.","speech":"\\"Well?\\"","move":"I take the lamp."}');
        await t.http.post(`/api/stories/${storyId}/chats/${chatId}/suggestions`).expect(200);
        expect(lastPrompt('suggested_replies')).toContain('@Mira Vance: Hello, keeper.');

        await play(storyId, chatId, '@Mira Vance: Well?', 'I sit.');
        const prompt = lastPrompt('turn');
        expect(prompt).toContain('The lamp gutters.\n\n@Mira Vance: Hello, keeper.');
        expect(prompt).not.toMatch(/^Mira: Hello/m);
        // What is shown for it is unchanged.
        const shown = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).expect(200)).body.messages.find((message: { id: number }) => message.id === reply.id);
        expect(shown.parts).toEqual([{ kind: 'narration', text: 'The lamp gutters.\n\nMira: Hello, keeper.' }]);
    });
});

describe('Reply shapes: a Reach-out (HTTP)', () => {
    const SECRET = 'x'.repeat(40);
    const DAY = 24 * 60 * 60 * 1000;
    const HOUR = 60 * 60 * 1000;
    let t: TestApp;
    let owner: string;

    function daytime(from: number): Date {
        let at = new Date(from);
        while (inQuietHours(at)) at = new Date(at.getTime() + HOUR);
        return at;
    }

    beforeAll(async () => {
        const vapid = webpush.generateVAPIDKeys();
        t = await startTestApp({ loginPassword: 'lantern-keeper-1890', sessionSecret: SECRET, vapid: { publicKey: vapid.publicKey, privateKey: vapid.privateKey, subject: 'https://storytell.invalid' } });
        owner = `${SESSION_COOKIE}=${signSession(sessionKey(SECRET), t.app.get(AccountModelService).owner.id, Date.now() + 60 * DAY)}`;
    });

    afterEach(() => {
        t.gateway.reset();
    });

    afterAll(async () => {
        await t.close();
    });

    it('stores a Reach-out written with a bare name as the writer’s speech, and the next prompt holds it on an `@Name:` line', async () => {
        const storyId = (await t.http.post('/api/stories').set('Cookie', owner).send({ title: 'The Lighthouse' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).set('Cookie', owner).send({ setting: 'A lighthouse.', opening: 'The lamp went out.' }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).set('Cookie', owner).send({ name: 'Ash', description: 'The new keeper.' }).expect(200);
        const miraId = (await t.http.post(`/api/stories/${storyId}/characters`).set('Cookie', owner).send({ name: 'Mira Vance', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201)).body
            .characters[0].id as number;
        const chatId = (await t.http.post(`/api/stories/${storyId}/chats`).set('Cookie', owner).expect(201)).body.id as number;
        const chats = t.app.get(ChatManagerService);
        const turn = async (reply: string, text: string) => {
            t.gateway.scriptText('turn', { text: reply, model: 'glm-5.3' });
            t.gateway.scriptText('judge', NO_CHANGE);
            t.gateway.scriptText('memory_extraction', NO_OPS);
            await t.http.post(`/api/stories/${storyId}/chats/${chatId}/messages`).set('Cookie', owner).send({ text }).expect(201);
            await chats.replyCallsSettled(chatId);
            await chats.backgroundIdle(chatId);
        };
        await turn('@Mira Vance: Fine.', 'I climb the stair.');
        await t.http.put(`/api/stories/${storyId}/chats/${chatId}/reach-out`).set('Cookie', owner).send({ afterHours: 6 }).expect(200);

        t.gateway.scriptText('reach_out', { text: 'A note slides under your door.\n\nMira: The lamp held all night.', model: 'deepseek-v4-flash' });
        const { body } = await t.http.post('/api/testing/reach-outs/tick').send({ now: daytime(Date.now() + 7 * HOUR).toISOString() }).expect(200);
        expect(body.sent).toHaveLength(1);

        const reached = (await t.http.get(`/api/stories/${storyId}/chats/${chatId}`).set('Cookie', owner).expect(200)).body.messages.at(-1);
        expect(reached.parts).toEqual([
            { kind: 'narration', text: 'A note slides under your door.' },
            { kind: 'speech', characterId: miraId, speakerName: 'Mira Vance', text: 'The lamp held all night.', emotion: null },
        ]);
        await turn('@Mira Vance: Well?', 'I read the note.');
        expect(
            t.gateway
                .textCalls('turn')
                .at(-1)!
                .messages.map((message) => message.content)
                .join('\n'),
        ).toContain('@Mira Vance: The lamp held all night.');
    });
});
