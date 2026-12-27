/*
 * With Check replies on a reply comes finished: written, checked, mended and stored. It is then told on the
 * page line by line, as one written while it is watched is (.scratch/speed/issues/04-checked-then-streamed.md),
 * and never at the user's cost: its first line stands at once, and all of it before TELL_MS have gone.
 */

/** The longest a reply is told, whatever its length. */
export const TELL_MS = 3_800;
/** One line of text after another, in a reply short enough for it. */
const LINE_MS = 150;
/** A rest before the next paragraph or speaker, in lines. */
const REST = 0.6;

/** A reply to tell: a new object for each, and the clock it began by. */
export interface Telling {
    /** The turn's own reply, over which the Message's tools come; not a Watch, whose next reply is on its way. */
    tools: boolean;
}

export interface TellingPlan {
    /** When each block begins, in ms. */
    starts: number[];
    /** From one line to the next, in ms. */
    line: number;
    /** When its last line stands. */
    end: number;
}

/** When each block of a reply comes, from how many lines of text each has. */
export function tellingPlan(lines: readonly number[]): TellingPlan {
    const beats = lines.reduce((sum, count) => sum + count, 0) + REST * Math.max(0, lines.length - 1) - 1;
    const line = beats > 0 ? Math.min(LINE_MS, TELL_MS / beats) : 0;
    let at = 0;
    const starts = lines.map((count) => {
        const start = at;
        at += (count + REST) * line;
        return start;
    });
    return { starts, line, end: Math.max(0, beats * line) };
}

/** A reply read this soon after the page came back to the front was written while it was away. */
const BACK_MS = 1_500;
let backAt = Number.NEGATIVE_INFINITY;
if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'hidden') backAt = performance.now();
    });
}

/** Whether a reply that comes now was waited for on this page, and is not what a page put away finds on its return. */
export function waitedFor(since: number): boolean {
    if (document.visibilityState === 'hidden') return false;
    // The page went away and came back since the wait began: what comes at once was ready before.
    return backAt < since || performance.now() - backAt > BACK_MS;
}
