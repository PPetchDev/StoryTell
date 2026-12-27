import { describe, expect, it } from 'vitest';

import { askAfter } from '../lib/progress-watch';

describe('askAfter', () => {
    it('asks each second for the minute the work after a reply can take', () => {
        expect(askAfter(0)).toBe(1_000);
        expect(askAfter(59)).toBe(1_000);
    });
    it('then more and more seldom, down to once a minute, for work a restart left pending', () => {
        const waits = Array.from({ length: 20 }, (_, more) => askAfter(60 + more));
        for (let i = 1; i < waits.length; i++) expect(waits[i]).toBeGreaterThanOrEqual(waits[i - 1]);
        expect(waits[0]).toBe(1_500);
        expect(waits.at(-1)).toBe(60_000);
    });
});
