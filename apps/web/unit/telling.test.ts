import { describe, expect, it } from 'vitest';

import { TELL_MS, tellingPlan } from '../lib/telling';

describe('tellingPlan', () => {
    it('has the first block at once and the others in reading order', () => {
        const { starts, line, end } = tellingPlan([1, 3, 2]);
        expect(starts[0]).toBe(0);
        expect(starts[1]).toBeGreaterThan(0);
        expect(starts[2]).toBeGreaterThan(starts[1] + 2 * line);
        expect(end).toBeCloseTo(starts[2] + line);
    });

    it('is over in time however long the reply is', () => {
        for (const blocks of [20, 80, 400]) expect(tellingPlan(Array.from({ length: blocks }, () => 5)).end).toBeLessThanOrEqual(TELL_MS + 1);
    });

    it('takes no time for one line, or for none', () => {
        expect(tellingPlan([1])).toEqual({ starts: [0], line: 0, end: 0 });
        expect(tellingPlan([]).end).toBe(0);
    });
});
