import { describe, expect, it } from 'vitest';

import type { MessagePart } from '../lib/chat';
import { nameLines, speechRuns } from '../lib/novel-text';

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

describe('who has a name line', () => {
    const asStored = (text: string) => text;
    const say = (id: number | null, name = `C${id}`, text = 'Yes.'): MessagePart => ({ kind: 'speech', characterId: id, speakerName: name, text, emotion: null });
    const tell: MessagePart = { kind: 'narration', text: 'It rains.' };

    it('shows at each change of speaker, not where a banner says it', () => {
        const parts = [say(1), tell, say(1), say(2), tell, say(1), say(3)];
        expect([...nameLines(parts, asStored, [0, 3])]).toEqual([5, 6]);
        expect([...nameLines(parts, asStored, [])]).toEqual([0, 3, 5, 6]);
    });

    it('tells two strangers apart by name, and skips a line shown blank', () => {
        expect([...nameLines([say(null, 'A guard'), say(null, 'A guard'), say(null, 'A cook')], asStored, [])]).toEqual([0, 2]);
        expect([...nameLines([say(1), say(2, 'C2', 'Hidden.'), say(1)], (text) => text.replace('Hidden.', ''), [])]).toEqual([0]);
    });
});
