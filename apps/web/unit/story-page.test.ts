import { describe, expect, it } from 'vitest';

import type { ChatListItem } from '../lib/chat';
import { EVERYDAY_EMOTIONS, EXPRESSION_EMOTIONS, INTIMATE_EMOTIONS } from '../lib/expressions';
import { asIntroduced, castOf, chatsLine, coverShape, largeCoverUrl, snapshotsLine } from '../lib/story-page';

const character = (id: number, more: object = {}) => ({ id, name: `C${id}`, introduction: '', referenceImagePath: null, referenceCutoutPath: null, portraitCrop: null, expressions: [], ...more });
const drawn = (emotion: string) => ({ emotion, imagePath: `${emotion}.png`, cutoutPath: null, crop: null, outdated: false }) as never;

describe("the Story page's Cover", () => {
    it('keeps its own shape between 2:3 and 16:9', () => {
        expect(coverShape(1024, 1536)).toBeCloseTo(2 / 3);
        expect(coverShape(3, 4)).toBe(0.75);
        expect(coverShape(9, 16)).toBeCloseTo(2 / 3);
        expect(coverShape(21, 9)).toBeCloseTo(16 / 9);
    });
    it('comes smaller when it may be a moving one', () => {
        expect(largeCoverUrl('covers/a.webp')).toBe('/api/images/covers/a.webp?w=640&still=1');
        expect(largeCoverUrl('covers/a.jpg')).toBe('/api/images/covers/a.jpg?w=1280');
    });
});

describe('the cast', () => {
    it('stands in its own order, as a figure, in an arch, or with an initial', () => {
        const cast = castOf([character(7, { referenceImagePath: 'a.png', referenceCutoutPath: 'a-cut.png' }), character(3, { referenceImagePath: 'b.png' }), character(5, { name: '  ' })]);
        expect(cast.map((member) => [member.id, member.picture.kind])).toEqual([[7, 'figure'], [3, 'arch'], [5, 'initial']]);
        expect(cast[2].name).toBe('Character 3');
        expect(cast.map((member) => member.colour)).toEqual(['var(--character-1)', 'var(--character-2)', 'var(--character-3)']);
    });
    it('stands as the proud Expression, else the joy one, when only Expressions are cut out; its "As usual" stays the Reference image', () => {
        const joy = { ...(drawn('joy') as object), cutoutPath: 'joy-cut.png' };
        const proud = { ...joy, emotion: 'proud', cutoutPath: 'proud-cut.png' };
        const [cut, both, other, smiling] = castOf([character(1, { referenceImagePath: 'a.png', expressions: [joy] }), character(2, { referenceImagePath: 'b.png', referenceCutoutPath: 'b-cut.png', expressions: [joy] }), character(3, { referenceImagePath: 'c.png', expressions: [{ ...joy, emotion: 'love' }] }), character(4, { referenceImagePath: 'd.png', expressions: [joy, proud] })]);
        expect(cut.picture).toEqual({ kind: 'figure', src: '/api/images/joy-cut.png' });
        expect(cut.faces[0].picture).toEqual({ kind: 'arch', src: '/api/images/a.png' });
        expect(both.picture).toEqual({ kind: 'figure', src: '/api/images/b-cut.png' });
        expect(other.picture.kind).toBe('arch');
        expect(smiling.picture).toEqual({ kind: 'figure', src: '/api/images/proud-cut.png' });
    });
    it('shows the everyday faces only, "As usual" first, and none without a picture', () => {
        const [all, intimate, two] = castOf([character(1, { expressions: EXPRESSION_EMOTIONS.map(drawn) }), character(2, { expressions: INTIMATE_EMOTIONS.map(drawn) }), character(3, { expressions: [drawn('proud'), drawn('joy')] })]);
        expect(all.faces.map((face) => face.emotion)).toEqual(['usual', ...EVERYDAY_EMOTIONS]);
        expect(intimate.faces).toEqual([]);
        expect(two.faces.map((face) => face.emotion)).toEqual(['usual', 'joy', 'proud']);
    });
});

describe('Introduced as', () => {
    it("is the name on the page; empty or blank is the card's", () => {
        const cast = castOf([character(1, { name: 'Queen Oriel Vane', introducedAs: ' Wren ' }), character(2, { introducedAs: '' }), character(3, { introducedAs: '  ' }), character(4)]);
        expect(cast.map((member) => member.name)).toEqual(['Wren', 'C2', 'C3', 'C4']);
    });
    it('takes the place of the name in what the API says is missing', () => {
        const cast = [{ name: 'Oriel', introducedAs: 'Wren' }, { name: 'Oriel (Vane)', introducedAs: 'Oriel' }, { name: 'Tam', introducedAs: '' }];
        expect(asIntroduced('Still to fill in: Oriel: Voice, Oriel (Vane): Voice, Tam: Voice.', cast)).toBe('Still to fill in: Wren: Voice, Oriel: Voice, Tam: Voice.');
        expect(asIntroduced('Fill in: Setting', cast)).toBe('Fill in: Setting');
    });
});

describe('the rows', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    const chat = (lastPlayedAt: string) => ({ lastPlayedAt }) as ChatListItem;
    it('say how many, and nothing for nothing', () => {
        expect(chatsLine({ chats: [chat('2026-12-20T12:00:00Z'), chat('2026-12-24T11:00:00Z')], archivedCount: 4 }, now)).toBe('2 Chats, last played yesterday');
        expect(chatsLine({ chats: [chat('2026-12-25T11:59:50Z')], archivedCount: 0 }, now)).toBe('1 Chat, last played just now');
        expect(chatsLine({ chats: [], archivedCount: 1 }, now)).toBe('1 archived Chat');
        expect(chatsLine({ chats: [], archivedCount: 0 }, now)).toBeNull();
        expect(snapshotsLine(1)).toBe('1 Snapshot');
        expect(snapshotsLine(19)).toBe('19 Snapshots');
    });
});
