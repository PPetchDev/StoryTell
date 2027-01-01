// One wind for a whole painted Room: calm most of the time, and now and then a gust that crosses the town from the left to
// the right, a little downhill. Everything that gives to air asks here for its own place, so a row of trees bows in turn.
// Closed form: a place and a time are all it needs, and nothing is kept from frame to frame.

/** Px of the drawing a second. The town is 2480 wide, a phone shows 370 of it. */
const SPEED = 240;
/** Seconds from one gust to the next at the same place. */
const EVERY = 15;
/** Seconds a gust takes to rise where it arrives, and about how long it lingers. */
const RISE = 0.7;
const LINGER = 1.3;

/** The same number from 0 to 1 for the same gust, every time; or for any other number. */
export function chance(which: number): number {
    const far = Math.sin(which * 12.9898 + 4.1) * 43758.5453;
    return far - Math.floor(far);
}

/** How far along the wind's way a place is, in seconds after the left edge of the drawing. */
export const downwind = (x: number, y: number) => (x + y * 0.35) / SPEED;

/** How hard the gust pushes at a place now: 0 calm to about 1. */
export function gust(x: number, y: number, time: number): number {
    const here = time - downwind(x, y);
    const which = Math.floor(here / EVERY);
    // Not every gust is as strong, or as punctual, as the last.
    const since = here - which * EVERY - 2 - 3 * chance(which);
    if (since <= 0) return 0;
    const rise = Math.min(1, since / RISE);
    return (0.7 + 0.3 * chance(which + 0.5)) * rise * rise * (3 - 2 * rise) * Math.exp(-Math.max(0, since - RISE) / LINGER);
}

/** How far the crown of a tree leans to the right now, in px of the drawing: a slow breath, and what the gust adds. */
export function lean(x: number, y: number, time: number, push = gust(x, y, time)): number {
    // The breath comes down the same way as the gust, so neighbours are nearly together; held down, a crown hardly breathes.
    return 2 * Math.sin((time - downwind(x, y)) * 1.8) * (1 - 0.6 * Math.min(1, push)) + 4.4 * push;
}
