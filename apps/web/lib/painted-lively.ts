// How lively people at a table or a post are, for every painted Room at once (town-kit/indoors/SEATED.md). The owner looks,
// and says more or less: `LIVELINESS` turns all of it up or down, the numbers below one thing at a time. Seconds, unless it
// says otherwise; a range is from and to, by chance.

export type Range = readonly [from: number, to: number];

/** 1 as the numbers below say. 1.5: rests and pauses a third shorter; 0.7: nearly half as long again. */
export const LIVELINESS = 1;

/** By day and in the evening, and late at night. */
export interface Rhythm {
    /** Rest between two things somebody does. */
    rest: Range;
    /** Between two things a table does together: a talk, a joke, a toast, a round of cards. */
    pause: Range;
    /** A table where nobody does anything for so long has somebody begin. */
    still: number;
    /** Of a table so many at most eat, drink or talk each for themselves at once, 0 to 1; the others only nod, look or lean. */
    share: number;
    /** What a table does together, how often one against the other. */
    together: Readonly<Record<'talk' | 'joke' | 'toast' | 'cards', number>>;
    /** What needs no pictures of its own, how often against the acts below. */
    small: Readonly<Record<'nod' | 'look' | 'lean' | 'shift', number>>;
    /** Of those who only listen, how many show it, 0 to 1. */
    listen: number;
}
const DAY: Rhythm = { rest: [0.4, 1.6], pause: [0.4, 1.8], still: 0.35, share: 0.75, together: { talk: 5, joke: 2, toast: 3, cards: 8 }, small: { nod: 0.8, look: 0.8, lean: 0.8, shift: 0.5 }, listen: 0.75 };
const LATE: Rhythm = { rest: [2, 6], pause: [7, 18], still: 3, share: 0.5, together: { talk: 5, joke: 0.5, toast: 0, cards: 4 }, small: { nod: 0.8, look: 1, lean: 0.8, shift: 1.2 }, listen: 0.35 };
export const rhythmOf = (late: boolean): Rhythm => (late ? LATE : DAY);

/** The first thing comes sooner, so that whoever comes in sees that they live. */
export const FIRST: Range = [0.1, 1.6];
/** Whoever only stands for a while at a stop of their round. */
export const FIRST_STANDING: Range = [0.3, 5];
export const REST_STANDING: Range = [1.6, 5.5];
/** Between two pieces of music; they drink and look about meanwhile. */
export const PAUSE_MUSIC: Range = [4, 9];

/** How somebody holds themselves: 1 is all of it, -1 of `lean` and `side` the other way. The app moves the one painting. */
export interface Bearing {
    /** Forward, to the table; or back. */
    lean: number;
    /** The head down. */
    nod: number;
    /** The weight to the right or the left of the screen. */
    side: number;
    /** The head goes with what they say; the shoulders shake. */
    talk: number;
    laugh: number;
}

/**
 * An act there are pictures of. How often it is chosen, by day and late at night; how it goes: `there` through its pictures to
 * the last, which stays a moment, and back; `fro` to and fro between two; `held` one picture (`shows`: which of two; the other
 * was the same painting a little lower, which the app does itself), with rest in between; `music` round and round, all of a
 * company at once. What is not named here goes to and fro with two pictures, and there and back with more.
 */
export interface Way {
    often: readonly [day: number, late: number];
    goes: 'there' | 'fro' | 'held' | 'music';
    /** The last picture stays, or each of two that go to and fro. */
    stays: Range;
    times?: Range;
    shows?: 'first' | 'last';
    /** Between two times of `held`. */
    between?: Range;
    body?: Partial<Bearing>;
}
export const WAYS: Readonly<Record<string, Way>> = {
    drink: { often: [3, 2], goes: 'there', stays: [0.6, 1.2], body: { lean: -0.55, nod: -0.4 } },
    laugh: { often: [1.2, 0.3], goes: 'held', shows: 'first', stays: [0.9, 1.8], body: { lean: -0.5, laugh: 1 } },
    turn: { often: [2, 1.5], goes: 'held', shows: 'first', stays: [0.8, 1.6], times: [1, 2], between: [0.3, 0.6], body: { lean: 0.3, talk: 1 } },
    /** With the hands: only as part of a talk (`turn`). */
    talk: { often: [0, 0], goes: 'fro', stays: [0.35, 0.7], times: [1, 2], body: { lean: 0.45, talk: 1 } },
    /** Only when the table does. Without it `drink_0` is the raised mug. */
    toast: { often: [0, 0], goes: 'held', shows: 'last', stays: [0.5, 0.8], body: { lean: 0.9 } },
    cards: { often: [1.5, 1], goes: 'held', shows: 'last', stays: [0.55, 0.95], body: { lean: 0.9, nod: 0.3 } },
    eat: { often: [3, 0.5], goes: 'fro', stays: [0.4, 0.75], times: [1, 3], body: { lean: 0.7, nod: 0.5 } },
    doze: { often: [0, 1.5], goes: 'there', stays: [9, 24], body: { lean: 0.4 } },
    play: { often: [12, 5], goes: 'music', stays: [0.2, 0.2] },
    dance: { often: [12, 5], goes: 'music', stays: [0.24, 0.24] },
};
export const WORK: Way = { often: [3, 1], goes: 'fro', stays: [0.3, 0.8], times: [2, 4], body: { nod: 0.4 } };
export const GESTURE: Way = { often: [3, 1], goes: 'there', stays: [0.6, 1.4] };

/** From rest to the last picture of what goes `there`, however many there are; and no picture shorter or longer than this. */
export const REACH = 0.45;
export const PICTURE: Range = [0.07, 0.2];

/** A talk of two: who speaks changes so often, each speaks so long, and the next begins so long after the last word. */
export const TALK = { turns: [2, 6], speaks: [1.1, 2.6], answers: [0.05, 0.4], laughs: 0.35 } as const;
/** A laugh is answered by so many of the others, 0 to 1, after so long. */
export const LAUGH = { answers: 0.75, after: [0.2, 0.9] } as const;
/** A toast: the mugs go up one after the other round the table, wait for the last, clink, and everybody drinks. */
export const TOAST = { each: [0.22, 0.4], waits: 0.7, clink: 0.32, sips: [0.6, 1.2] } as const;
/** A round of cards: so many cards; one is looked for in the hand, then laid; the others look so long after; then the next. */
export const CARDS = { plays: [3, 7], looks: [0.5, 1.1], see: [0.1, 0.5], next: [0.3, 1.2] } as const;

/** A piece of music, and what must be left of it to join in. */
export const MUSIC: Range = [14, 32];
export const JOIN = 2;

/** How far that goes at the shoulders and at the top of the head, in px of the drawing (somebody who sits is about 70 high). */
export const FAR = {
    lean: { shoulders: 4.2, head: 6 },
    nod: { across: 1.1, down: 2.6 },
    side: { shoulders: 0.9, head: 1.4 },
    talk: { across: 0.6, down: 1.3, aSecond: 1.7 },
    laugh: { shoulders: 0.9, head: 1.5, aSecond: 3.6 },
    /** Up and down, in so many seconds and up to one more. */
    breath: { much: 1.15, seconds: 3.4 },
} as const;
/** How soon they get there: the higher, the sooner. Below about 6 it looks sleepy, above about 14 like a twitch. */
export const SOON = { lean: 6.5, nod: 13, side: 3, talk: 7, laugh: 8 } as const;
/** Everybody shifts their weight a little of their own accord, by up to so much of `side` and `lean`, in so many seconds. */
export const DRIFT = { side: 0.8, lean: 0.22, every: [2, 5] } as const;
