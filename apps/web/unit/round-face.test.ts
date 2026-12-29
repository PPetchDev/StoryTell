import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PortraitImage } from '../components/portrait/portrait-image';
import { portraitsOf, roundFace } from '../lib/character-colour';
import { castOf } from '../lib/story-page';

const CROP = { x: 0.33, y: 0.03, size: 0.34 };
const OWN = { x: 0.2, y: 0.1, size: 0.5 };
const character = (id: number, more: object = {}) => ({ id, name: `C${id}`, introduction: '', referenceImagePath: `${id}.png`, referenceCutoutPath: null, portraitCrop: CROP, expressions: [], ...more });
const drawn = (emotion: string, cutoutPath: string | null, crop: object | null = null) => ({ emotion, imagePath: `${emotion}.png`, cutoutPath, crop, outdated: false }) as never;

describe('a round face', () => {
    it('is the cut-out as a thumbnail on the Character colour, in the same square', () => {
        expect(roundFace({ imagePath: 'a.png', cutoutPath: 'a-cut.webp', crop: CROP }, 'red')).toEqual({ src: '/api/images/a-cut.webp?w=640', crop: CROP, fill: 'red' });
    });
    it('is the picture as it was without a cut-out', () => {
        expect(roundFace({ imagePath: 'a.png', cutoutPath: null, crop: CROP }, 'red')).toEqual({ src: '/api/images/a.png', crop: CROP });
        expect(roundFace({ imagePath: 'a.png', crop: null }, 'red')).toEqual({ src: '/api/images/a.png', crop: null });
    });
});

describe('Portraits', () => {
    it("stand on each Character's own colour, a Signature's first, only where cut out", () => {
        const portraits = portraitsOf([character(7, { referenceCutoutPath: '7-cut.webp' }), character(8), character(9, { referenceCutoutPath: '9-cut.webp', signatureColour: 5 }), character(10, { referenceImagePath: null })]);
        expect(portraits).toEqual({
            7: { src: '/api/images/7-cut.webp?w=640', crop: CROP, fill: 'var(--character-1)' },
            8: { src: '/api/images/8.png', crop: CROP },
            9: { src: '/api/images/9-cut.webp?w=640', crop: CROP, fill: 'var(--character-5)' },
        });
    });
});

describe("the Story page's faces", () => {
    it("use each Expression's own cut-out, never the Reference image's", () => {
        const [cast] = castOf([character(1, { referenceCutoutPath: '1-cut.webp', expressions: [drawn('joy', 'joy-cut.webp', OWN), drawn('anger', null)] })]);
        expect(cast.faces.map((face) => face.round)).toEqual([
            { src: '/api/images/1-cut.webp?w=640', crop: CROP, fill: 'var(--character-1)' },
            { src: '/api/images/joy-cut.webp?w=640', crop: OWN, fill: 'var(--character-1)' },
            { src: '/api/images/anger.png?w=640', crop: CROP },
        ]);
    });
    it('keep the uncut "As usual" when only an Expression is cut out', () => {
        const [cast] = castOf([character(1, { expressions: [drawn('joy', 'joy-cut.webp')] })]);
        expect(cast.faces[0].round).toEqual({ src: '/api/images/1.png?w=640', crop: CROP });
    });
});

describe('PortraitImage', () => {
    const html = (portrait: object, ring?: string) => renderToStaticMarkup(createElement(PortraitImage, { portrait: { src: 'a', crop: CROP, ...portrait }, ring }));
    const placed = (markup: string) => /<img[^>]*style="([^"]*)"/.exec(markup)![1];
    it('fills behind a cut-out, and keeps the square where it was', () => {
        expect(html({ fill: 'red' })).toContain('background:red');
        expect(html({})).not.toContain('background:');
        expect(placed(html({ fill: 'red' }))).toBe(placed(html({})));
        expect(placed(html({ fill: 'red' }, 'red'))).toBe(placed(html({}, 'red')));
    });
    it('keeps a gap between a ring and a fill of the same colour, and none without a fill', () => {
        expect(html({ fill: 'red' }, 'red')).toContain('p-0.5');
        expect(html({}, 'red')).not.toContain('p-0.5');
    });
});
