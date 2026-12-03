import { buildReplyCheckPrompt, readReplyCheck, ReplyCheckInput, rewriteMessages } from '../src/manager/chat/thoughts/reply-check.js';

const INPUT: ReplyCheckInput = {
    setting: 'A quiet harbour town in late autumn.',
    identityName: 'Ash',
    cast: [
        { name: 'Mira Vance', personality: 'Dry humour, direct.' },
        { name: 'Tobias Hale', personality: 'Patient and formal.' },
    ],
    story: ['Isolde rises, collects her pauldrons from the rail, and pauses at the door.'],
    userText: 'Ash waves her off.',
    reply: 'Isolde picks her pauldrons off the fence rail and pauses at the door.\n\n@Isolde: Until tomorrow.',
};

const text = (messages: { content: string }[]) => messages.map((message) => message.content).join('\n');

// Spec: .scratch/characters-think-first/spec.md, "Reply check".
describe('Reply check', () => {
    it('shows the grader the cast, the story, the user’s turn and the reply, and asks for faults as JSON', () => {
        const prompt = buildReplyCheckPrompt(INPUT);
        const asked = text(prompt.messages);

        expect(asked).toContain('Mira Vance: Dry humour, direct.');
        expect(asked).toContain('collects her pauldrons from the rail');
        expect(asked).toContain('Ash: Ash waves her off.');
        expect(asked).toContain(INPUT.reply);
        expect(asked).toContain('The user plays Ash.');
        for (const kind of ['unseen_knowledge', 'ignored_state', 'no_first_reaction', 'pleases_user', 'contradiction', 'speaks_for_user']) expect(asked).toContain(kind);
        expect(prompt.json).toBe(true);
    });

    it('reads the faults it reports, quoting the reply, and leaves out any of an unknown kind or with no quote', () => {
        const answer = JSON.stringify({
            faults: [
                { kind: 'contradiction', who: 'Isolde', quote: 'picks her pauldrons off the fence rail', why: 'She already took them.' },
                { kind: 'style', who: 'Isolde', quote: 'Until tomorrow.', why: 'Flat.' },
                { kind: 'speaks_for_user', who: 'Ash', quote: '', why: 'No quote.' },
            ],
        });

        expect(readReplyCheck(answer)).toEqual([{ kind: 'contradiction', who: 'Isolde', quote: 'picks her pauldrons off the fence rail', why: 'She already took them.' }]);
        expect(readReplyCheck('```json\n{"faults":[]}\n```')).toEqual([]);
    });

    it('reads an answer it cannot parse as no verdict, so the reply is kept', () => {
        expect(readReplyCheck('The reply looks fine to me.')).toBeNull();
        expect(readReplyCheck('{"faults": "none"}')).toBeNull();
    });

    it('asks for the reply again after the draft, naming each fault, and keeps the turn prompt as it was before them', () => {
        const turn = [
            { role: 'system' as const, content: 'You are the Narrator.' },
            { role: 'user' as const, content: 'Ash waves her off.' },
        ];
        const messages = rewriteMessages(turn, INPUT.reply, [{ kind: 'contradiction', who: 'Isolde', quote: 'picks her pauldrons off the fence rail', why: 'She already took them.' }]);

        expect(messages.slice(0, 2)).toEqual(turn);
        expect(messages[2]).toEqual({ role: 'assistant', content: INPUT.reply });
        expect(messages[3].role).toBe('user');
        expect(messages[3].content).toContain('"picks her pauldrons off the fence rail"');
        expect(messages[3].content).toContain('She already took them.');
        expect(messages[3].content).toMatch(/Write the whole reply again/);
    });
});
