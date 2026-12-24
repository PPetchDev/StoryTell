// The living stage's blink and lips (.scratch/living-stage/spec.md, "Frames" and "On the web").
// Pure timing and box helpers, so the view and its unit tests agree.

/** Where the two see-through patches sit on an Expression's cut-out, in fractions of its width and height. */
export interface ExpressionFramesBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** The frames of an Expression: closed eyes and the other mouth. Either patch may be missing, never both. */
export interface ExpressionFrames {
    eyesPath: string | null;
    mouthPath: string | null;
    box: ExpressionFramesBox;
}

/** How long the closed-eyes patch stays on a blink. */
export const BLINK_MS = 130;
/** A blink comes every 3 to 6 seconds, at uneven times. */
export const BLINK_GAP_MIN_MS = 3000;
export const BLINK_GAP_MAX_MS = 6000;
/** How long the mouth shows the picture's own mouth or the other mouth while speaking. */
export const MOUTH_STEP_MS = 120;
/** A line's lips move for a time that follows its length, at most four seconds. */
export const TALK_MAX_MS = 4000;
export const TALK_MS_PER_CHAR = 60;

/** Whether an Expression has at least one patch worth laying over its cut-out. */
export function hasFramePatch(frames: ExpressionFrames | null | undefined): frames is ExpressionFrames {
    return Boolean(frames && (frames.eyesPath || frames.mouthPath));
}

/** The wait before the next blink: 3 to 6 seconds, uneven because `random` is. */
export function nextBlinkGap(random: () => number = Math.random): number {
    const value = Math.min(1, Math.max(0, random()));
    return Math.round(BLINK_GAP_MIN_MS + value * (BLINK_GAP_MAX_MS - BLINK_GAP_MIN_MS));
}

/** How long a line moves the lips as it appears: about 60 ms a character, capped at 4 seconds. */
export function talkDuration(text: string): number {
    const length = text.trim().length;
    if (length === 0) return 0;
    return Math.min(TALK_MAX_MS, length * TALK_MS_PER_CHAR);
}

/** Whether the "other mouth" patch is the one showing at `elapsedMs` into speaking: off, on, off, on every 120 ms. */
export function mouthPatchShown(elapsedMs: number): boolean {
    if (elapsedMs < 0) return false;
    return Math.floor(elapsedMs / MOUTH_STEP_MS) % 2 === 1;
}

/** A patch's inline style: the box fractions as percentages of the cut-out's rendered picture. */
export function patchBoxStyle(box: ExpressionFramesBox): { left: string; top: string; width: string; height: string } {
    return {
        left: `${box.x * 100}%`,
        top: `${box.y * 100}%`,
        width: `${box.w * 100}%`,
        height: `${box.h * 100}%`,
    };
}
