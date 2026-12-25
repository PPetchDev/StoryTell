import { describe, expect, it } from 'vitest';

import type { ChatStage, MessagePart, StageSprite } from '../lib/chat';
import { bannerParts, hasPicture } from '../lib/speaker-banner';
import { stageAt, stageMoments } from '../lib/stage';

const asStored = (text: string) => text;
const say = (characterId: number | null, text = 'Hello.', emotion: 'joy' | null = null): MessagePart => ({ kind: 'speech', characterId, speakerName: characterId === null ? 'A stranger' : `C${characterId}`, text, emotion });
const tell = (text = 'It rains.'): MessagePart => ({ kind: 'narration', text });
/** Characters 1, 2 and 3 have a picture; 9 has none. */
const pictured = (id: number) => id < 9;

describe('which lines have a banner', () => {
    it("stands above each Character's first line only, whatever they feel later", () => {
        expect(bannerParts([tell(), say(1), tell(), say(1, 'Again.', 'joy'), say(2), say(1)], asStored, pictured)).toEqual([1, 4]);
    });

    it('has at most two in a reply', () => {
        expect(bannerParts([say(1), say(2), say(3)], asStored, pictured)).toEqual([0, 1]);
    });

    it('has none for a stranger or a Character with no picture, who take no one else’s place', () => {
        expect(bannerParts([say(null), say(9), say(1), say(2)], asStored, pictured)).toEqual([2, 3]);
        expect(bannerParts([say(null), say(9), tell()], asStored, pictured)).toEqual([]);
    });

    it('does not count a line the Replace rules leave blank', () => {
        const shown = (text: string) => text.replace('Hidden.', '');
        expect(bannerParts([say(1, 'Hidden.'), say(1, 'Shown.')], shown, pictured)).toEqual([1]);
    });

    it('never takes one back as the reply grows', () => {
        const parts = [tell(), say(1), tell(), say(2), say(3), say(1)];
        let before: number[] = [];
        for (let length = 1; length <= parts.length; length++) {
            const now = bannerParts(parts.slice(0, length), asStored, pictured);
            expect(now.slice(0, before.length)).toEqual(before);
            before = now;
        }
    });

    it('needs a Reference image or an Expression', () => {
        const none = { referenceImagePath: null, portraitCrop: null, expressions: [] };
        expect(hasPicture(undefined)).toBe(false);
        expect(hasPicture(none)).toBe(false);
        expect(hasPicture({ ...none, referenceImagePath: 'a.png' })).toBe(true);
        expect(hasPicture({ ...none, expressions: [{ emotion: 'joy', imagePath: 'b.png', crop: null, outdated: false, cutoutPath: null }] })).toBe(true);
    });
});

describe('the stage at every Message in one pass', () => {
    const robe: StageSprite[] = [{ emotion: 'neutral', imagePath: 'robe.png', cutOut: true }];
    const coat: StageSprite[] = [{ emotion: 'neutral', imagePath: 'coat.png', cutOut: true }];
    const stage: ChatStage = {
        placePicturePath: 'lake.png',
        outfits: [{ characterId: 1, sprites: coat }],
        places: [
            { messageId: null, imagePath: 'tent.png' },
            { messageId: 12, imagePath: null },
            { messageId: 13, imagePath: 'hall.png' },
            { messageId: 13, imagePath: 'lake.png' },
        ],
        outfitChanges: [
            { messageId: 11, characterId: 1, usual: false, sprites: robe },
            { messageId: 12, characterId: 2, usual: false, sprites: coat },
            { messageId: 13, characterId: 1, usual: true, sprites: [] },
            // By a Message since discarded.
            { messageId: 99, characterId: 3, usual: false, sprites: robe },
        ],
        drawing: 0,
    };
    const ids = [10, 11, 12, 13, 14];

    it('agrees with stageAt everywhere', () => {
        for (const each of [stage, { ...stage, places: undefined, outfitChanges: undefined }, null]) {
            const moments = stageMoments(each, ids);
            for (const id of [...ids, null]) {
                const one = id === null ? moments.now : moments.at.get(id);
                const same = stageAt(each, ids, id);
                expect(one?.placePicturePath).toBe(same.placePicturePath);
                for (const character of [1, 2, 3]) expect(one!.outfits[character]).toEqual(same.sprites(character));
            }
        }
    });
});
