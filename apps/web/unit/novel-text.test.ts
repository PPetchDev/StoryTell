import { describe, expect, it } from 'vitest';

import { inQuotes, speechRuns } from '../lib/novel-text';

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

describe('a line in quotes, on Home', () => {
    it('gets a pair where it has none at its ends', () => {
        expect(inQuotes('Boots off, keeper.')).toBe('“Boots off, keeper.”');
        expect(inQuotes('She said "no" to me.')).toBe('“She said "no" to me.”');
    });

    it('never has two marks side by side', () => {
        for (const line of ['“Boots off.”', '"Boots off."', '“Fine.” She looks away. “Stay.”', '“No” is no answer.', 'She said “no”']) expect(inQuotes(line)).toBe(line);
    });

    it('closes what was cut short', () => {
        expect(inQuotes('“The tide took the last…')).toBe('“The tide took the last…”');
        expect(inQuotes('"The tide took the last…')).toBe('"The tide took the last…"');
        expect(inQuotes('and it took the ladder.”')).toBe('“and it took the ladder.”');
    });
});
