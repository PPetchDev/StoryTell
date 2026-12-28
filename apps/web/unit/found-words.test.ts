import { describe, expect, it } from 'vitest';

import { placeOfWords } from '../lib/found-words';

/** A result as the API answers it, with the words in [ ]. */
const hit = (marked: string) => {
    const start = marked.indexOf('[');
    return { snippet: marked.replace(/[[\]]/g, ''), match: { start, length: marked.indexOf(']') - start - 1 } };
};
/** The texts from the start of the place to its end. */
const read = (texts: string[], marked: string) => {
    const place = placeOfWords(texts, hit(marked));
    if (!place) return null;
    return texts
        .map((text, index) => (index < place.start.text || index > place.end.text ? '' : text.slice(index === place.start.text ? place.start.at : 0, index === place.end.text ? place.end.at : undefined)))
        .join('');
};

describe('where the words of a Search result stand', () => {
    it('finds them in any case, over other spaces', () => {
        expect(read(['I turn the brass\n COMPASS over.'], 'turn the [brass COMPASS] over')).toBe('brass\n COMPASS');
    });

    it('finds them across words in italics, which are texts of their own without stars', () => {
        expect(read(['You mend her ', 'fence', ' now.'], 'You mend [her *fence* n]ow.')).toBe('her fence n');
        expect(read(['เธอ', 'ยิ้มบาง', 'แล้วพูด'], '…เธอ*ยิ้ม[บาง*แล้ว]พูด…')).toBe('บางแล้ว');
    });

    it('takes the one with the same words round it', () => {
        const texts = ['The door is open.', 'Shut the door again.'];
        expect(placeOfWords(texts, hit('Shut the [door] again.'))?.start).toEqual({ text: 1, at: 9 });
        expect(placeOfWords(texts, hit('The [door] is open.'))?.start).toEqual({ text: 0, at: 4 });
        // Something else stands round them on the page: the first.
        expect(placeOfWords(texts, hit('A shut [door] here.'))?.start).toEqual({ text: 0, at: 4 });
    });

    it('goes from one paragraph into the next', () => {
        expect(read(['The rail.', 'Mira counts.'], '…The [rail. Mira] counts.')).toBe('rail.Mira');
    });

    it('finds nothing where they are not on the page, or are stars alone', () => {
        expect(placeOfWords(['The rail.'], hit('A [gull] lands.'))).toBeNull();
        expect(placeOfWords(['The word *** is cut.'], hit('The word [**]* is cut.'))).toBeNull();
    });

    it('keeps its place after a letter whose lower case is longer', () => {
        expect(read(['İzmir 👁 LAMP'], 'İzmir 👁 [LAMP]')).toBe('LAMP');
    });
});
