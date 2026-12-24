import { describe, expect, it } from 'vitest';

import {
    BLINK_GAP_MAX_MS,
    BLINK_GAP_MIN_MS,
    BLINK_MS,
    hasFramePatch,
    MOUTH_STEP_MS,
    mouthPatchShown,
    nextBlinkGap,
    patchBoxStyle,
    TALK_MAX_MS,
    TALK_MS_PER_CHAR,
    talkDuration,
} from '../lib/stage-frames';

// .scratch/living-stage/spec.md, "Frames" and "On the web": blink 130 ms every 3 to 6 seconds at
// uneven times, lips every 120 ms for a time that follows a line's length, at most 4 seconds.
describe('stage frame timing', () => {
    it('blinks for 130 ms after gaps of 3 to 6 seconds, at uneven times', () => {
        expect(BLINK_MS).toBe(130);
        expect(nextBlinkGap(() => 0)).toBe(BLINK_GAP_MIN_MS);
        expect(nextBlinkGap(() => 1)).toBe(BLINK_GAP_MAX_MS);
        expect(nextBlinkGap(() => 0.5)).toBe(4500);

        const gaps = [0, 0.9, 0.2, 0.65].map((value) => nextBlinkGap(() => value));
        expect(new Set(gaps).size).toBe(4);
        for (const gap of gaps) {
            expect(gap).toBeGreaterThanOrEqual(BLINK_GAP_MIN_MS);
            expect(gap).toBeLessThanOrEqual(BLINK_GAP_MAX_MS);
        }
        // A random source outside 0..1 still stays inside the bounds.
        expect(nextBlinkGap(() => -1)).toBe(BLINK_GAP_MIN_MS);
        expect(nextBlinkGap(() => 2)).toBe(BLINK_GAP_MAX_MS);
    });

    it('shows the other mouth every 120 ms while speaking', () => {
        expect(MOUTH_STEP_MS).toBe(120);
        const samples = [-1, 0, 119, 120, 239, 240, 359, 360].map(mouthPatchShown);
        expect(samples).toEqual([false, false, false, true, true, false, false, true]);
    });

    it('moves the lips for a time that follows the line length, at most 4 seconds', () => {
        expect(talkDuration('')).toBe(0);
        expect(talkDuration('   ')).toBe(0);
        expect(talkDuration('Hi.')).toBe(3 * TALK_MS_PER_CHAR);
        expect(talkDuration('x'.repeat(10))).toBe(10 * TALK_MS_PER_CHAR);
        expect(talkDuration('x'.repeat(1000))).toBe(TALK_MAX_MS);
        expect(talkDuration('x'.repeat(1000))).toBe(4000);
    });
});

describe('stage frame patches', () => {
    const box = { x: 0, y: 0, w: 1, h: 1 };

    it('needs at least one patch, and allows either one to be missing', () => {
        expect(hasFramePatch(null)).toBe(false);
        expect(hasFramePatch(undefined)).toBe(false);
        expect(hasFramePatch({ eyesPath: null, mouthPath: null, box })).toBe(false);
        expect(hasFramePatch({ eyesPath: 'eyes.webp', mouthPath: null, box })).toBe(true);
        expect(hasFramePatch({ eyesPath: null, mouthPath: 'mouth.webp', box })).toBe(true);
        expect(hasFramePatch({ eyesPath: 'eyes.webp', mouthPath: 'mouth.webp', box })).toBe(true);
    });

    it('places a patch by percentages of the cut-out width and height', () => {
        expect(patchBoxStyle({ x: 0.25, y: 0.5, w: 0.2, h: 0.125 })).toEqual({
            left: '25%',
            top: '50%',
            width: '20%',
            height: '12.5%',
        });
    });
});
