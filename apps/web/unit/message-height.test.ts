import { describe, expect, it } from 'vitest';

import type { Message, MessagePart } from '../lib/chat';
import { guessHeight, type ThreadLook } from '../lib/message-height';

const phone: ThreadLook = { width: 350, size: 18, wide: false, pictured: () => true, player: (personaId) => personaId === null };
const says = (characterId: number | null, text: string, emotion: string | null = null) => ({ kind: 'speech', characterId, speakerName: 'Mira', text, emotion }) as MessagePart;
const reply = (...parts: MessagePart[]) => ({ id: 1, kind: 'ai', parts }) as unknown as Message;
const narrates = (text: string) => ({ kind: 'narration', text }) as MessagePart;

describe('guessHeight', () => {
    it('grows with the words, the size of the text and a narrower thread', () => {
        const short = guessHeight(reply(narrates('Rain.')), phone);
        const long = reply(narrates('Rain leans on the glass and does not stop. '.repeat(20)));
        expect(short).toBeCloseTo(16 + 18 * 1.7);
        expect(guessHeight(long, phone)).toBeGreaterThan(short * 5);
        expect(guessHeight(long, { ...phone, size: 20 })).toBeGreaterThan(guessHeight(long, phone));
        expect(guessHeight(long, { ...phone, width: 672 })).toBeLessThan(guessHeight(long, phone));
    });

    it('has room for a picture above a first line, and above a later one with a new feeling', () => {
        const once = guessHeight(reply(says(1, 'Yes.')), phone);
        const same = guessHeight(reply(says(1, 'Yes.', 'joy'), says(1, 'No.', 'joy')), phone);
        const other = guessHeight(reply(says(1, 'Yes.', 'joy'), says(1, 'No.', 'anger')), phone);
        expect(once).toBeGreaterThan(240);
        expect(same).toBeLessThan(2 * 240);
        expect(other).toBeGreaterThan(same + 240);
        expect(guessHeight(reply(says(1, 'Yes.')), { ...phone, pictured: null })).toBeLessThan(60);
    });

    it('has room for the picture of the player where the Role or the Persona worn has one', () => {
        const mine = (personaId: number | null) => ({ id: 1, kind: 'user', identityName: 'Ash', text: 'Yes.', personaId }) as unknown as Message;
        expect(guessHeight(mine(null), phone) - guessHeight(mine(4), phone)).toBeGreaterThan(240);
    });

    it('gives a line nobody sees no room, and Thai signs over a letter no width', () => {
        expect(guessHeight(reply(narrates('Rain.'), says(1, '  ')), phone)).toBe(guessHeight(reply(narrates('Rain.')), phone));
        expect(guessHeight(reply(narrates('กี่'.repeat(38))), phone)).toBe(guessHeight(reply(narrates('ก'.repeat(38))), phone));
    });
});
