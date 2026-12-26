import { describe, expect, it } from 'vitest';

import type { ChatStage, MessagePart, StageSprite } from '../lib/chat';
import type { Emotion } from '../lib/expressions';
import { firstLines, hasPicture, picturedLines, pictureFile, playerPicture } from '../lib/speaker-banner';
import { stageAt, stageMoments } from '../lib/stage';

const asStored = (text: string) => text;
const say = (characterId: number | null, text = 'Hello.', emotion: Emotion | null = null): MessagePart => ({ kind: 'speech', characterId, speakerName: characterId === null ? 'A stranger' : `C${characterId}`, text, emotion });
const tell = (text = 'It rains.'): MessagePart => ({ kind: 'narration', text });
/** Characters 1, 2 and 3 have a picture; 9 has none. */
const pictured = (id: number) => id < 9;

/** A picture of its own for every feeling but these: annoyed is drawn as angry, tired as the Portrait. */
const file = (id: number, emotion: Emotion | null) => `${id}-${!emotion || emotion === 'neutral' || emotion === 'tired' ? 'portrait' : emotion === 'annoyed' ? 'anger' : emotion}`;
const lines = (parts: MessagePart[], shown = asStored) => picturedLines(parts, shown, pictured, file);
const feel = (...emotions: (Emotion | null)[]) => lines(emotions.map((emotion) => say(1, 'Hello.', emotion))).small;

describe('which lines have a picture', () => {
    it('is large at the first line of everyone who has one, however many speak', () => {
        expect(lines([tell(), say(1), tell(), say(2), say(1), say(3), say(4), say(2)])).toEqual({ large: [1, 3, 5, 6], small: [] });
    });

    it('is small at a later line in another feeling, each time it changes', () => {
        expect(lines([say(1, 'A.', 'smug'), say(2, 'B.', 'joy'), tell(), say(1, 'C.', 'surprise'), say(2, 'D.', 'joy'), say(1, 'E.', 'smug')])).toEqual({ large: [0, 1], small: [3, 5] });
    });

    it('takes neutral and untagged for no new feeling, and not for their last picture', () => {
        expect(feel('smug', 'neutral', 'smug')).toEqual([]);
        expect(feel('smug', 'neutral', 'annoyed')).toEqual([2]);
        expect(feel('neutral', 'joy')).toEqual([1]);
        expect(feel('smug', null, 'smug', null)).toEqual([]);
        expect(feel(null, null, null)).toEqual([]);
    });

    it('adds none where two feelings share one picture file', () => {
        expect(feel('annoyed', 'anger')).toEqual([]);
        expect(feel('neutral', 'tired')).toEqual([]);
    });

    it('has none for a stranger or a Character with no picture', () => {
        expect(lines([say(null), say(9, 'A.', 'joy'), say(1), say(9, 'B.', 'anger')])).toEqual({ large: [2], small: [] });
        expect(lines([say(null), say(9), tell()])).toEqual({ large: [], small: [] });
    });

    it('does not count a line the Replace rules leave blank', () => {
        const shown = (text: string) => text.replace('Hidden.', '');
        expect(lines([say(1, 'Hidden.', 'joy'), say(1, 'Shown.', 'smug'), say(1, 'Hidden.', 'anger'), say(1, 'Shown.', 'smug')], shown)).toEqual({ large: [1], small: [] });
    });

    it('never takes a large one back as the reply grows, nor changes one for a feeling', () => {
        const parts = [tell(), say(1), tell(), say(2), say(3), say(1), say(4)];
        let before: number[] = [];
        for (let length = 1; length <= parts.length; length++) {
            const now = lines(parts.slice(0, length)).large;
            expect(now.slice(0, before.length)).toEqual(before);
            before = now;
        }
        const felt = parts.map((part): MessagePart => (part.kind === 'speech' ? { ...part, emotion: 'joy' } : part));
        expect(lines(felt).large).toEqual(before);
    });

    it('goes by the file that is drawn: an outfit where there is one, else the Expression or its nearest', () => {
        const mira = { referenceImagePath: 'mira.png', portraitCrop: null, expressions: [{ emotion: 'anger' as const, imagePath: 'angry.png', crop: null, outdated: false, cutoutPath: 'angry-cut.png' }] };
        expect(pictureFile(mira, undefined, 'annoyed')).toBe(pictureFile(mira, undefined, 'anger'));
        expect(pictureFile(mira, undefined, 'anger')).not.toBe(pictureFile(mira, undefined, null));
        // Only the plain drawing of the outfit: the same picture for every feeling.
        const robe: StageSprite[] = [{ emotion: 'neutral', imagePath: 'robe.png', cutOut: true }];
        expect(pictureFile(mira, robe, 'anger')).toBe(pictureFile(mira, robe, null));
        expect(pictureFile(undefined, undefined, 'joy')).toBeNull();
    });

    it('finds the first line of each Character, pictured or not', () => {
        expect([...firstLines([tell(), say(9), say(1), say(null), say(9), say(1)], asStored)]).toEqual([1, 2]);
    });

    it('needs a Reference image or an Expression', () => {
        const none = { referenceImagePath: null, portraitCrop: null, expressions: [] };
        expect(hasPicture(undefined)).toBe(false);
        expect(hasPicture(none)).toBe(false);
        expect(hasPicture({ ...none, referenceImagePath: 'a.png' })).toBe(true);
        expect(hasPicture({ ...none, expressions: [{ emotion: 'joy', imagePath: 'b.png', crop: null, outdated: false, cutoutPath: null }] })).toBe(true);
    });
});

describe('the picture of the player', () => {
    const face = (emotion: 'joy' | 'proud' | 'sadness' | 'smug', cut = true) => ({ emotion, imagePath: `${emotion}.png`, crop: null, outdated: false, cutoutPath: cut ? `${emotion}-cut.png` : null });
    const source = (expressions: ReturnType<typeof face>[], referenceImagePath: string | null = 'own.png', referenceCutoutPath: string | null = null) => ({ referenceImagePath, referenceCutoutPath, portraitCrop: null, expressions });
    const whole = (...args: Parameters<typeof playerPicture>) => playerPicture(...args).whole?.split('/').at(-1);

    it('is the face of the Message, or the nearest one', () => {
        expect(whole(source([face('joy'), face('sadness')]), 'sadness')).toBe('sadness-cut.png');
        expect(whole(source([face('joy')]), 'smug')).toBe('joy-cut.png');
    });

    it('is without a face their own figure, then the proud one, then the joy one', () => {
        expect(whole(source([face('joy'), face('proud')], 'own.png', 'own-cut.png'), null)).toBe('own-cut.png');
        expect(whole(source([face('joy'), face('proud')]), null)).toBe('proud-cut.png');
        expect(whole(source([face('joy'), face('sadness')]), null)).toBe('joy-cut.png');
    });

    it('has the square of their own picture for a face without one of its own', () => {
        const own = { x: 0.38, y: 0.1, size: 0.24 }, its = { x: 0.3, y: 0.2, size: 0.3 };
        const lucifer = { ...source([face('smug'), { ...face('joy'), crop: its as never }]), portraitCrop: own };
        expect(playerPicture(lucifer, 'smug').round).toMatchObject({ crop: own });
        expect(playerPicture(lucifer, 'joy').round).toMatchObject({ crop: its });
    });

    it('stands in the same way for a face that has no picture', () => {
        expect(whole(source([face('proud'), face('sadness')]), 'tired' as never)).toBe('proud-cut.png');
    });

    it('is the whole picture where there is no figure at all', () => {
        expect(playerPicture(source([face('proud', false)]), null)).toMatchObject({ cutout: false });
        expect(whole(source([]), null)).toBe('own.png');
        expect(whole(source([face('sadness', false)], null), null)).toBe('sadness.png');
        expect(playerPicture(source([], null), null).whole).toBeNull();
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
