import { noteFailure, whenBack } from './connection';

/**
 * The moving Covers' loading (.scratch/speed/issues/03-covers-on-home.md). A Cover stands still at once
 * and moves later: its moving file is over a megabyte, so it comes only once the page is quiet, one
 * after another, and never in the way of what the user opens next.
 */
interface Job {
    url: string;
    /** On the screen. One out of sight waits; one already coming is let finish. */
    seen: boolean;
    lost?: boolean;
    ready(url: string): void;
}

/** Nothing else to load for this long, and the page is quiet. */
const QUIET_MS = 1_000;
const LOOK_MS = 250;
/** After a tap on a link that led nowhere, the Covers go on. */
const HELD_MS = 10_000;

let jobs: Job[] = [];
let running: { job: Job; stop: AbortController } | null = null;
let held: ReturnType<typeof setTimeout> | undefined;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether the user asked their device or browser to save data, or the line is too slow for a picture that only decorates. */
export function savesData(): boolean {
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
    return connection?.saveData === true || /(^|-)2g$/.test(connection?.effectiveType ?? '') || window.matchMedia('(prefers-reduced-data: reduce)').matches;
}

/** The page has loaded, is in sight, and every picture on the screen has come. */
function restful(): boolean {
    if (document.readyState !== 'complete' || document.visibilityState === 'hidden') return false;
    return [...document.images].every((image) => {
        if (image.complete) return true;
        const box = image.getBoundingClientRect();
        return box.width === 0 || box.bottom < 0 || box.top > window.innerHeight;
    });
}

async function untilQuiet(signal: AbortSignal): Promise<void> {
    for (let quiet = 0; quiet < QUIET_MS && !signal.aborted; quiet = restful() ? quiet + LOOK_MS : 0) await pause(LOOK_MS);
}

function next() {
    if (running || held !== undefined) return;
    const job = jobs.find((one) => one.seen);
    if (!job) return;
    jobs = jobs.filter((one) => one !== job);
    const stop = new AbortController();
    running = { job, stop };
    void (async () => {
        try {
            await untilQuiet(stop.signal);
            if (stop.signal.aborted) return;
            // `fetch`, not an <img>: only this can be given up half way, which leaves the line to the next page.
            const response = await fetch(job.url, { signal: stop.signal, priority: 'low' });
            if (!response.ok) return;
            const url = URL.createObjectURL(await response.blob());
            if (stop.signal.aborted) URL.revokeObjectURL(url);
            else job.ready(url);
        } catch {
            // Given up on purpose, the Cover stands still. Lost, it is asked for once more in its turn.
            if (!stop.signal.aborted && !job.lost) {
                job.lost = true;
                noteFailure();
                await whenBack(stop.signal);
                if (!stop.signal.aborted) jobs.push(job);
            }
        } finally {
            if (running?.stop === stop) running = null;
            next();
        }
    })();
}

/** Asks for a moving file in its turn. `ready` gets an object URL, which the caller revokes. */
export function askForMoving(url: string, ready: (url: string) => void): { seen(seen: boolean): void; leave(): void } {
    const job: Job = { url, seen: false, ready };
    jobs.push(job);
    return {
        seen(seen) {
            job.seen = seen;
            next();
        },
        leave() {
            jobs = jobs.filter((one) => one !== job);
            if (running?.job === job) {
                running.stop.abort();
                running = null;
            }
            // The page it was on has gone, so the next one's Covers need not wait.
            letGo();
        },
    };
}

function letGo() {
    clearTimeout(held);
    held = undefined;
    next();
}

/** A tap that leads to another page: what is coming is given up at once, before that page asks for anything. */
function hold() {
    if (running) {
        running.stop.abort();
        jobs.unshift(running.job);
        running = null;
    }
    if (jobs.length === 0) return;
    clearTimeout(held);
    held = setTimeout(letGo, HELD_MS);
}

if (typeof window !== 'undefined') {
    document.addEventListener(
        'click',
        (event) => {
            if (event.target instanceof Element && event.target.closest('a[href]')) hold();
        },
        { capture: true },
    );
}
