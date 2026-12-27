/**
 * Whether the API can be reached (.scratch/connection/issues/01-a-lost-request.md): one watch for the
 * whole app. A failed request makes it doubtful, and `/api/health` is then asked until it answers.
 * Reads wait for that (`whenBack`) and ask again; the page hears of it only once it has lasted.
 */
export interface Connection {
    /** Gone for longer than a moment: the notice shows. */
    down: boolean;
    /** Something the user did was lost on the way and is not sent again: `tap`. `shown`: and the page has read since what is stored. */
    lost: false | 'tap' | 'shown';
    /** The page's queries (useApiQuery) that have nothing to show yet, and those that have. */
    loading: number;
    ready: number;
}

/** How long the line may be gone before anything says so: a short loss is mended first. */
const DOWN_AFTER_MS = 2_500;
/** The waits before each look at the API; the last one again and again. */
const LOOK_AFTER_MS = [300, 600, 1_000, 1_500, 2_000];
/** A look that brings no answer in this time counts as none. */
const LOOK_TIMEOUT_MS = 5_000;
/** How long a lost tap is told once the line is there. */
const LOST_MS = 10_000;
/** Out of sight for longer than this, a request still open may be dead without saying so. */
const ASLEEP_MS = 5_000;

let state: Connection = { down: false, lost: false, loading: 0, ready: 0 };
const watchers = new Set<() => void>();
const backWatchers = new Set<() => void>();
const wakeWatchers = new Set<() => void>();

/** A request failed and the API has not answered since. */
let doubtful = false;
let looks = 0;
let waiting: (() => void)[] = [];
let lookTimer: ReturnType<typeof setTimeout> | undefined;
let downTimer: ReturnType<typeof setTimeout> | undefined;
let lostTimer: ReturnType<typeof setTimeout> | undefined;
interface Look {
    abort: AbortController;
    answer: Promise<boolean>;
}
let looking: Look | null = null;

function set(next: Partial<Connection>) {
    state = { ...state, ...next };
    for (const tell of watchers) tell();
}

export const connectionState = () => state;
const NOTHING: Connection = state;
/** The server has no connection to watch. */
export const serverConnectionState = () => NOTHING;

export function watchConnection(tell: () => void): () => void {
    watchers.add(tell);
    return () => void watchers.delete(tell);
}

/** Calls `tell` each time the API answers again after a failed request. */
export function onBack(tell: () => void): () => void {
    backWatchers.add(tell);
    return () => void backWatchers.delete(tell);
}

/** Calls `tell` when a request still open may be dead: after a sleep, or on another network. */
export function onWake(tell: () => void): () => void {
    wakeWatchers.add(tell);
    return () => void wakeWatchers.delete(tell);
}

const hidden = () => document.visibilityState === 'hidden';

/** A request found the API out of reach. */
export function noteFailure(): void {
    if (typeof window === 'undefined' || doubtful) return;
    doubtful = true;
    looks = 0;
    rest();
}

/** Waits for the next look. Nothing is asked, and no time counts, while the page is out of sight. */
function rest() {
    clearTimeout(lookTimer);
    if (!doubtful || hidden()) return;
    if (!state.down) downTimer ??= setTimeout(() => doubtful && set({ down: true }), DOWN_AFTER_MS);
    lookTimer = setTimeout(() => void look(), LOOK_AFTER_MS[Math.min(looks, LOOK_AFTER_MS.length - 1)]);
}

/** Asks the API whether it is there; true once it answers. */
export function look(): Promise<boolean> {
    if (looking) return looking.answer;
    clearTimeout(lookTimer);
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), LOOK_TIMEOUT_MS);
    const ask = async () => {
        let there = false;
        try {
            const response = await fetch('/api/health', { cache: 'no-store', signal: abort.signal });
            // A proxy in front answers for an API that is not there, never with this.
            there = response.ok && ((await response.json()) as { status?: unknown }).status === 'ok';
        } catch {
            // Not there yet.
        }
        clearTimeout(timeout);
        // One dropped for a fresh look says nothing.
        if (looking?.abort !== abort) return there;
        looking = null;
        if (there) back();
        else {
            looks += 1;
            rest();
        }
        return there;
    };
    const answer = ask();
    looking = { abort, answer };
    return answer;
}

/** Looks at once: what was asked before a sleep or on the last network says nothing now. */
function lookAfresh() {
    looking?.abort.abort();
    looking = null;
    looks = 0;
    void look();
}

function back() {
    clearTimeout(downTimer);
    downTimer = undefined;
    if (!doubtful) return;
    doubtful = false;
    set({ down: false });
    if (state.lost) forgetLostSoon();
    const waited = waiting;
    waiting = [];
    for (const go of waited) go();
    for (const tell of backWatchers) tell();
}

/** Resolves once the API answers, at once when nothing says it is gone, or when `signal` aborts. */
export function whenBack(signal?: AbortSignal | null): Promise<void> {
    if (!doubtful || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
        waiting.push(resolve);
        signal?.addEventListener('abort', () => resolve(), { once: true });
    });
}

function forgetLostSoon() {
    clearTimeout(lostTimer);
    lostTimer = setTimeout(() => set({ lost: false }), LOST_MS);
}

/** Something the user did was lost on the way: the notice says so, until a while after the line is back. */
export function noteLost(how: 'tap' | 'shown' = 'tap'): void {
    clearTimeout(lostTimer);
    set({ lost: how });
    if (!doubtful) forgetLostSoon();
}

/** Counts a query of the page while it has nothing to show (`loading`) or has (`ready`); answers how to stop. */
export function countQuery(kind: 'loading' | 'ready'): () => void {
    set({ [kind]: state[kind] + 1 });
    return () => set({ [kind]: state[kind] - 1 });
}

if (typeof window !== 'undefined') {
    let hiddenAt = 0;
    window.addEventListener('offline', noteFailure);
    window.addEventListener('online', () => {
        for (const tell of wakeWatchers) tell();
        if (doubtful) lookAfresh();
    });
    document.addEventListener('visibilitychange', () => {
        if (hidden()) {
            hiddenAt = Date.now();
            clearTimeout(lookTimer);
            clearTimeout(downTimer);
            downTimer = undefined;
            return;
        }
        if (Date.now() - hiddenAt > ASLEEP_MS) for (const tell of wakeWatchers) tell();
        if (!doubtful) return;
        // A phone's network needs a moment after waking, so the notice waits its time again.
        lookAfresh();
        rest();
    });
}
