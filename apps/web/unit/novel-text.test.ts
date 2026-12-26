import { describe, expect, it } from 'vitest';

import { speechRuns } from '../lib/novel-text';

/** The line as it reads on screen: drawn quotes, actions in [ ], stressed words in _ _. */
const read = (line: string) =>
    speechRuns(line)
        .map((run) => (run.kind === 'said' ? `“${run.words.map((word) => (word.stress ? `_${word.text}_` : word.text)).join('')}”` : run.kind === 'action' ? `[${run.text}]` : run.text))
        .join('');

describe('a speech line in novel text', () => {
    it('stands in quotes', () => {
        expect(read('Boots off, keeper.')).toBe('“Boots off, keeper.”');
        expect(read('…')).toBe('“…”');
        expect(read('  One.\nTwo.  ')).toBe('“One.\nTwo.”');
    });

    it('has its actions outside the quotes, and never empty quotes', () => {
        expect(read('Fine. *She looks away.* Stay.')).toBe('“Fine.” [She looks away.] “Stay.”');
        expect(read('*bows*')).toBe('[bows]');
        expect(read('*bows* *turns* Well?')).toBe('[bows] [turns] “Well?”');
        expect(read('*She nods*.')).toBe('[She nods].');
        expect(read('Fine, *sighs* whatever.')).toBe('“Fine,” [sighs] “whatever.”');
    });

    it('gets no second pair of quotes', () => {
        expect(read('"Boots off."')).toBe('"Boots off."');
        expect(read('“Boots off.”')).toBe('“Boots off.”');
        expect(read('“Fine.” *She looks away.* “Stay.”')).toBe('“Fine.” [She looks away.] “Stay.”');
        expect(read('“Fine. *She looks away.* Stay.”')).toBe('“Fine. [She looks away.] Stay.”');
        // Someone quoted inside a line is not a quoted line.
        expect(read('She said "no" to me.')).toBe('“She said "no" to me.”');
        expect(read('"No" is no answer, and "yes"')).toBe('“"No" is no answer, and "yes"”');
    });

    it('keeps one stressed word inside the sentence it is said in', () => {
        expect(read('You mend their *fence*?')).toBe('“You mend their _fence_?”');
        expect(read('I *know* that. *She turns.*')).toBe('“I _know_ that.” [She turns.]');
    });

    it('reads every *…* in Thai as an action', () => {
        expect(read('ฉันซ้อมมา *กอดอก* ไม่ได้โกรธนะ')).toBe('“ฉันซ้อมมา” [กอดอก] “ไม่ได้โกรธนะ”');
    });

    it('leaves a star with no pair as it is', () => {
        expect(read('Fine. *She looks')).toBe('“Fine. *She looks”');
    });
});
