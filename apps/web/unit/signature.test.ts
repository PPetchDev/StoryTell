import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { characterColour, ownColour } from '../lib/character-colour';
import { pieceOf } from '../lib/signature';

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
