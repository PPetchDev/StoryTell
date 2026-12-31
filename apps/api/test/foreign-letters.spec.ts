import { readFileSync } from 'node:fs';

import { foreignFaults, foreignWords, KnownWords, slipSize } from '../src/manager/chat/thoughts/foreign-letters.js';
import { rewriteMessages } from '../src/manager/chat/thoughts/reply-check.js';
import { startTestApp, TestApp } from './harness/test-app.js';

// .scratch/characters-think-first/spec.md, "Foreign letters". The three replies are real ones of GLM-5.3, from the eval run of 2026-12-31T04-35-50.
const REAL = JSON.parse(readFileSync(new URL('./fixtures/foreign-letters.json', import.meta.url), 'utf8')) as Record<'chinese' | 'russian' | 'thai', string>;
const HEADING = 'อาชีพใหม่ของเธอ';
const ENGLISH = 'The rain kept drumming on the roof beams while Mira poured the tea.';
const THAI = 'ฝนตกพรำบนหลังคา มีราเงยหน้าขึ้นจากเคาน์เตอร์แล้วยิ้ม';

const words = (reply: string, known: Partial<KnownWords> = {}) =>
    foreignWords(reply, { story: () => 'A harbour town.', replies: [ENGLISH], said: 'Ash sits down.', ...known }).flatMap((line) => line.words);

describe('Foreign letters: what is found', () => {
    it('finds the three real slips, and names each with the words around it', () => {
        expect(words(REAL.chinese)).toEqual(['灯']);
        expect(words(REAL.russian)).toEqual(['следующим']);
        expect(words(REAL.thai)).toEqual([HEADING]);

        const [fault] = foreignFaults(foreignWords(REAL.chinese, { story: () => '', replies: [], said: null }));
        expect(REAL.chinese).toContain(fault.quote);
        expect(fault.quote).toContain('the harbour灯 buoy came loose');
        const [heading] = foreignFaults(foreignWords(REAL.thai, { story: () => '', replies: [], said: null }));
        const asked = rewriteMessages([], REAL.thai, [heading]).at(-1)!.content;
        expect(asked).toContain(`"### ${HEADING}"`);
        expect(asked).toContain('leave it out with everything that stands under it');
    });

    it('finds nothing in Latin letters, marks and signs, and does not even ask for the Story then', () => {
        const story = () => {
            throw new Error('read for nothing');
        };
        expect(foreignWords('“Café, señor… déjà vu,” — she paid 5 € — 😀 ½ ♥ Łódź, Đà Nẵng.', { story, replies: [], said: null })).toEqual([]);
    });

    it('leaves the letters of the Story and of what the user just wrote', () => {
        expect(words(REAL.chinese, { story: () => 'The sign says 茶.' })).toEqual([]);
        expect(words(REAL.russian, { said: 'Ash says "привет".' })).toEqual([]);
        expect(words(REAL.thai, { said: 'แอชนั่งลง' })).toEqual([]);
        // Of another writing than those, it is a slip all the same.
        expect(words(REAL.chinese, { story: () => 'Привет', said: 'แอชนั่งลง' })).toEqual(['灯']);
        // Japanese is written with Han letters too.
        expect(words('She bowed. 東京 is far.', { story: () => 'She says はい.' })).toEqual([]);
        expect(words('She bowed. はい.', { story: () => 'The sign says 茶.' })).toEqual(['はい']);
    });

    it('leaves a story told in Thai alone, whatever the Story and the user are written in, but not a slip in it', () => {
        expect(words(THAI, { story: () => 'ท่าเรือ', replies: [] })).toEqual([]);
        // An English Story, told in Thai because the user asked: the first reply, and one after it with only a little Thai.
        expect(words(THAI)).toEqual([]);
        expect(words(`Mira Vance ${HEADING} and so on and on and on in English`, { replies: [ENGLISH, THAI] })).toEqual([]);
        expect(words(`${THAI} 灯`, { replies: [THAI] })).toEqual(['灯']);
        expect(words(`${THAI} Mira Vance OK`, { replies: [THAI] })).toEqual([]);
    });

    it('is not taught by a slip that an earlier reply kept', () => {
        expect(words(REAL.chinese, { replies: [REAL.chinese] })).toEqual(['灯']);
        expect(words(REAL.thai, { replies: [REAL.thai, ENGLISH] })).toEqual([HEADING]);
    });

    it('tells which of two tries slipped more', () => {
        const size = (text: string) => slipSize(foreignWords(text, { story: () => '', replies: [], said: null }));
        expect(size(ENGLISH)).toBe(0);
        expect(size(REAL.chinese)).toBe(1);
        expect(size(REAL.thai)).toBeGreaterThan(size(REAL.russian));
    });
});

describe('Foreign letters: the turn (HTTP)', () => {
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

    const FINE = '{"faults":[]}';

    async function createChat(setting = 'A harbour town.', opening = '@Mira Vance: Boots off.'): Promise<string> {
        const storyId = (await t.http.post('/api/stories').send({ title: 'The Harbour' }).expect(201)).body.id as number;
        await t.http.patch(`/api/stories/${storyId}`).send({ setting, opening }).expect(200);
        await t.http.patch(`/api/stories/${storyId}/role`).send({ name: 'Ash', description: 'The ferry pilot.' }).expect(200);
        await t.http.post(`/api/stories/${storyId}/characters`).send({ name: 'Mira Vance', appearance: 'Tall.', personality: 'Dry.', voice: 'Short.' }).expect(201);
        return `/api/stories/${storyId}/chats/${(await t.http.post(`/api/stories/${storyId}/chats`).expect(201)).body.id}`;
    }

    /** One turn: the reply, what the check says of it (null: it fails), and the second try; what is stored, and how many calls of each kind it took. */
    async function play(chat: string, { reply, check = FINE, again, text = 'Ash asks for work.' }: { reply: string; check?: string | null; again?: string; text?: string }) {
        t.gateway.reset();
        t.gateway.scriptText('turn', reply);
        if (check !== null) t.gateway.scriptText('reply_check', check);
        if (again !== undefined) t.gateway.scriptText('reply_rewrite', again);
        t.gateway.scriptText('judge', JSON.stringify({ bond_changes: [], arc_steps: [], scene: { move_on: false, reason: 'not yet' } }));
        t.gateway.scriptText('memory_extraction', '{"operations":[]}');
        await t.http.post(`${chat}/messages`).send({ text }).expect(201);
        for (let tries = 0; ; tries++) {
            const last = (await t.http.get(chat).expect(200)).body.messages.at(-1);
            if (last.judge?.status !== 'pending' && last.memory?.status !== 'pending') {
                const stored = (last.parts as { text: string }[]).map((part) => part.text).join('\n');
                return { stored, checks: t.gateway.textCalls('reply_check').length, rewrites: t.gateway.textCalls('reply_rewrite') };
            }
            if (tries > 200) throw new Error('The background calls did not settle in time');
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
    }

    it.each([
        ['chinese', '灯'],
        ['russian', 'следующим'],
        ['thai', HEADING],
    ] as const)('has the real %s slip written again, once, though the check found nothing', async (which, word) => {
        const played = await play(await createChat(), { reply: REAL[which], again: '@Mira Vance: The harbour light came loose.' });
        expect(played.checks).toBe(1);
        expect(played.rewrites).toHaveLength(1);
        expect(played.rewrites[0].messages.at(-1)!.content).toContain(`"${word}" slipped in from another language.`);
        expect(played.stored).toBe('The harbour light came loose.');
    });

    it('costs a reply without a slip nothing more, and one with a slip and a fault a single rewrite that names both', async () => {
        const chat = await createChat();
        const clean = await play(chat, { reply: '@Mira Vance: Café or bar?' });
        expect([clean.checks, clean.rewrites.length, clean.stored]).toEqual([1, 0, 'Café or bar?']);

        const check = JSON.stringify({ faults: [{ kind: 'contradiction', who: 'Mira Vance', quote: 'the skiff', why: 'It sank.' }] });
        const both = await play(chat, { reply: '@Mira Vance: Take the skiff to the 灯.', check, again: '@Mira Vance: Walk.' });
        expect(both.rewrites).toHaveLength(1);
        expect(both.rewrites[0].messages.at(-1)!.content).toMatch(/It sank\.[^]*slipped in from another language/);
        expect(both.stored).toBe('Walk.');
    });

    it('has a slip written again when the check fails too', async () => {
        const played = await play(await createChat(), { reply: '@Mira Vance: The 灯.', check: null, again: '@Mira Vance: The light.' });
        expect(played.stored).toBe('The light.');
    });

    it('always answers: of two tries that slipped the one that slipped less, and the first when the second fails', async () => {
        const chat = await createChat();
        const worse = await play(chat, { reply: '@Mira Vance: The 灯.', again: '@Mira Vance: The следующим.' });
        expect([worse.rewrites.length, worse.stored]).toEqual([1, 'The 灯.']);
        const better = await play(chat, { reply: '@Mira Vance: The следующим.', again: '@Mira Vance: The 灯 again.' });
        expect([better.rewrites.length, better.stored]).toEqual([1, 'The 灯 again.']);
        const failed = await play(chat, { reply: '@Mira Vance: The 灯.' });
        expect([failed.rewrites.length, failed.stored]).toEqual([1, 'The 灯.']);
    });

    it('never touches a story told in Thai, nor Thai the user just wrote, and reads no Lore keyword as a word of the Story', async () => {
        const thai = await createChat('เมืองท่าเรือ', '@Mira Vance: ถอดรองเท้าก่อน');
        expect((await play(thai, { reply: `@Mira Vance: ${THAI}`, text: 'Hello.' })).rewrites).toHaveLength(0);

        const chat = await createChat();
        expect((await play(chat, { reply: '@Mira Vance: You said "ไข่เจียว"?', text: 'แอชขอไข่เจียว' })).rewrites).toHaveLength(0);
        const other = await createChat();
        await t.http.post(`${other.split('/chats/')[0]}/lore`).send({ name: 'Omelette', keywords: ['ไข่เจียว'], text: 'The bar serves it.' }).expect(201);
        expect((await play(other, { reply: '@Mira Vance: One ไข่เจียว.', again: '@Mira Vance: One omelette.' })).stored).toBe('One omelette.');
    });

    it('does nothing in a Chat with the Reply check off: the reply is shown as it is written', async () => {
        const chat = await createChat();
        await t.http.patch(chat).send({ checkReplies: false }).expect(200);
        const played = await play(chat, { reply: '@Mira Vance: The 灯.' });
        expect([played.checks, played.rewrites.length, played.stored]).toEqual([0, 0, 'The 灯.']);
    });
});
