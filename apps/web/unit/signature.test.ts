import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { characterColour, ownColour } from '../lib/character-colour';
import type { MessagePart } from '../lib/chat';
import { pieceOf, withPieces } from '../lib/signature';
import { type ForPieces, pieceHolders, pieceKey } from '../lib/speaker-banner';

describe('a Signature', () => {
    it('answers the token of a colour from 1 to 8, and null for anything else', () => {
        expect(ownColour(1)).toBe('var(--character-1)');
        expect(ownColour(8)).toBe('var(--character-8)');
        for (const none of [null, undefined, 0, 9, -1, 1.5]) expect(ownColour(none)).toBeNull();
    });

    it('wins over the place in the cast, which stands in for none', () => {
        const cast = [{ id: 5, signatureColour: 7 }, { id: 6, signatureColour: null }, { id: 7 }];
        expect([5, 6, 7, 8, null].map((id) => characterColour(id, cast))).toEqual(['var(--character-7)', 'var(--character-2)', 'var(--character-3)', 'var(--character-neutral)', 'var(--character-neutral)']);
    });

    it('answers the drawing of a piece it knows, and null for one it does not', () => {
        expect(pieceOf('quill')).toMatchObject({ src: '/ink/2/pieces/quill.webp', width: 50.3 });
        // Drawn again since: at a new address, or a phone keeps the old one.
        expect(pieceOf('fox-tail')).toMatchObject({ src: '/ink/3/pieces/fox-tail.webp', width: 57 });
        for (const key of ['witch-hat', 'ribbon-clasp', 'cat-tail', 'sunflower', 'water-drip', 'fox-tail', 'royal-seal', 'fan', 'amethyst-lantern', 'lily-shield']) expect(existsSync(`public${pieceOf(key)!.src}`), key).toBe(true);
        for (const none of [null, undefined, '', 'crown', 'constructor']) expect(pieceOf(none)).toBeNull();
    });
});

const say = (characterId: number | null, text = 'Hello.'): MessagePart => ({ kind: 'speech', characterId, speakerName: 'X', text, emotion: 'joy' });
const tell: MessagePart = { kind: 'narration', text: 'It rains.' };
const ai = (id: number, ...parts: MessagePart[]): ForPieces => ({ id, kind: 'ai', parts });
const mine = (id: number, personaId: number | null = null): ForPieces => ({ id, kind: 'user', personaId });
/** Characters 1 to 8 have a picture; 9 has none. */
const held = (messages: ForPieces[], pictured = (id: number) => id < 9, shown = (text: string) => text) => [...withPieces(pieceHolders(messages, shown, pictured))];

describe('which lines hold a piece', () => {
    it('is the first balloon of everyone, and the first Message of the player', () => {
        expect(held([ai(1, tell, say(1), say(2)), mine(2), ai(3, say(1), say(3))])).toEqual([pieceKey(1, 1), pieceKey(1, 2), pieceKey(2), pieceKey(3, 1)]);
    });

    it('comes again with eight others between, not with seven', () => {
        const others = (count: number) => Array.from({ length: count }, (_, index) => mine(100 + index));
        expect(held([ai(1, say(1)), ...others(7), ai(2, say(1))])).not.toContain(pieceKey(2));
        expect(held([ai(1, say(1)), ...others(8), ai(2, say(1))])).toContain(pieceKey(2));
    });

    it('is counted for each speaker by themselves', () => {
        const turns = Array.from({ length: 6 }, (_, index) => ai(index, say(1), say(2)));
        // Two a turn: at the fifth turn seven others stand between, at the sixth nine.
        expect(held(turns)).toEqual([pieceKey(0, 0), pieceKey(0, 1), pieceKey(5, 0), pieceKey(5, 1)]);
    });

    it('takes the Role and each Persona for a writer of their own', () => {
        expect(held([mine(1), mine(2, 4), mine(3), mine(4, 4)])).toEqual([pieceKey(1), pieceKey(2)]);
    });

    it('does not count later lines, narration, strangers, or a Character with no picture', () => {
        const chatter = Array.from({ length: 9 }, (_, index) => ai(index + 10, tell, say(null), say(9)));
        expect(held([ai(1, say(1), say(1), say(1)), ...chatter, ai(2, say(1))])).toEqual([pieceKey(1)]);
    });

    it('never changes an older line for a newer one, a feeling, or as the reply is written', () => {
        const chat = [mine(1), ai(2, say(1), tell, say(2), say(1), say(3)), mine(3), ai(4, say(2), say(1)), mine(5), ai(6, say(1), say(2), say(3), say(4)), mine(7), ai(8, say(1))];
        const all = held(chat);
        for (let length = 1; length <= chat.length; length++) expect(all.slice(0, held(chat.slice(0, length)).length)).toEqual(held(chat.slice(0, length)));
        const written = [ai(8, { ...say(1), text: 'He' } as MessagePart)];
        expect(held([...chat.slice(0, -1), ...written])).toEqual(all);
    });

    it('goes by the version that shows', () => {
        expect(held([ai(1, say(1))])).toEqual([pieceKey(1)]);
        expect(held([ai(1, tell, say(2))])).toEqual([pieceKey(1, 1)]);
    });

    it('counts only the player with the pictures off', () => {
        expect(held([ai(1, say(1)), mine(2), ai(3, say(2))], () => false)).toEqual([pieceKey(2)]);
    });
});
