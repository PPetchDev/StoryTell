import { describe, expect, it } from 'vitest';

import { MAP_PICTURE_WIDTH, placePictureUrl, showsPicture } from '../lib/map';

// The Map's Place thumbnails (owner order 2026-12-19): the width the Map asks is one the API's
// THUMBNAIL_WIDTHS holds (the Map used to ask 160, which answers 400), and a dot without a picture,
// or one whose picture failed to load, shows its pin instead of a broken picture.
describe('the Map asks its Place thumbnails at a width the API accepts', () => {
    it('is 320, a width in the API list, never 160', () => {
        expect(MAP_PICTURE_WIDTH).toBe(320);
        expect(MAP_PICTURE_WIDTH).not.toBe(160);
    });

    it('builds the URL at that width, and none without a picture', () => {
        expect(placePictureUrl('places/lamp-room.png', MAP_PICTURE_WIDTH)).toBe('/api/images/places/lamp-room.png?w=320');
        expect(placePictureUrl(null, MAP_PICTURE_WIDTH)).toBeNull();
    });
});

describe('what a Place dot shows', () => {
    const url = '/api/images/places/lamp-room.png?w=320';

    it('with no URL: the pin', () => {
        expect(showsPicture(null, null)).toBe(false);
    });

    it('with a URL that loads: the picture', () => {
        expect(showsPicture(url, null)).toBe(true);
    });

    it('after the one load error: the pin, not a broken picture', () => {
        expect(showsPicture(url, url)).toBe(false);
    });

    it('never retries the failed URL', () => {
        // The failed URL stays failed, so the error handler fires once and the <img> is gone.
        expect(showsPicture(url, url)).toBe(false);
        expect(showsPicture(url, url)).toBe(false);
    });

    it('a new URL after a failure starts fresh', () => {
        expect(showsPicture('/api/images/places/jetty.png?w=320', url)).toBe(true);
    });
});
