import { flushSync } from 'react-dom';

/*
 * A long Chat (.scratch/speed/issues/05-opening-a-long-chat.md): every Message stands on the page, in its
 * order, under its id and as high as it is, so a jump, a link, the arrow keys and the scroll bar have all of
 * them. What is in one, its pictures, balloons and lines, is there only near the view: built before it comes
 * into sight and gone again far from it. The heights are guessed from the words first; the Messages far away are then
 * drawn once each while nothing moves, inside their own box so nothing outside notices, to learn the true ones.
 * Of a very long Chat even the empty boxes hold the first words up, so most of them come right after those.
 */

/** Always built: this far outside the view, however fast it moves. */
const CLOSE_PX = 900;
/** Built a few at a time, before they are close. */
const AHEAD_PX = 3_500;
/** Gone again past this. */
const KEEP_PX = 9_000;
/** The newest ones always stay: a reply comes under them, and is told. */
const NEWEST = 4;
/** With no scroll and no finger for this long, the thread rests, and may be written to: `scrollTop` stops a fling on iOS. */
const REST_MS = 150;
/** One piece of the work at rest, and the pause after it, which leaves the page free. */
const SLICE_MS = 12;
const PAUSE_MS = 24;
const DROP_AT_ONCE = 12;
/** What comes after a reply, its feelings and the Chat read again, goes first. */
const AFTER_REPLY_MS = 2_000;
/** So many true heights are put in place at once, since the thread may have to be scrolled by the difference. */
const PUT_AT_ONCE = 40;

/** So many boxes come with the first words, and so many at a time after them. */
const BOXES_AT_FIRST = 60;
const BOXES_AT_ONCE = 100;
/** The room of each one that is still to come. */
export const ROOM_PX = 1_700;

/** How a Message stands: whole, or as its box alone. */
export interface Standing {
    /** `trying`: it is far away, and drawn once in its box to learn its height. */
    as: 'whole' | 'box' | 'trying';
    height: number;
    /** The height is the one it had when it was drawn. */
    known: boolean;
}

const WHOLE: Standing = { as: 'whole', height: 0, known: false };

export interface ThreadPlace {
    thread(): HTMLElement | null;
    /** Makes a change with the first line in view held where it is on the screen. */
    keep(change: () => void): void;
    /** A reply is being written or told: nothing else is done meanwhile. */
    busy(): boolean;
}

export interface NearMessages {
    standing(messageId: number): Standing;
    subscribe(messageId: number, listener: () => void): () => void;
    /** Those whose boxes are still to come; only as a very long Chat opens. */
    toCome(): ReadonlySet<number>;
    onCome(listener: () => void): () => void;
    /** Has them all come now, for a way that needs every Message. */
    allCome(): void;
    /** The Messages of the thread as they are now. One that was not there from the start is whole. */
    inOrder(ids: readonly number[]): void;
    /** Its words, pictures or what is under it changed while it is a box: the height is no longer known. */
    changed(messageId: number): void;
    /** Another width or text size: every height is guessed anew. */
    guess(height: (messageId: number) => number): void;
    /** Builds what is in or near the view, now. */
    look(): void;
    /** Builds a Message and those round it, so the way to it ends where it stands. */
    bring(messageId: number): void;
    follow(): () => void;
}

export const articlesOf = (thread: Element) => thread.querySelectorAll<HTMLElement>('article[data-message-id]');

const idOf = (article: HTMLElement) => Number(article.dataset.messageId);

/** The place of the first of them whose foot is under `y` on the screen; their number for none. */
export function firstUnder(articles: ArrayLike<Element>, y: number): number {
    let low = 0;
    let high = articles.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (articles[middle].getBoundingClientRect().bottom > y) high = middle;
        else low = middle + 1;
    }
    return low;
}

const threads = new WeakMap<Element, NearMessages>();

/** A Message of the thread on the page, built, to scroll or move the focus to. Null where it is not in the thread. */
export function bringMessage(messageId: number): HTMLElement | null {
    const thread = document.querySelector('[data-thread]');
    if (thread) threads.get(thread)?.bring(messageId);
    return document.getElementById(`message-${messageId}`);
}

/** Every Message of the thread, in order. */
export function allArticles(thread: Element): HTMLElement[] {
    threads.get(thread)?.allCome();
    return [...articlesOf(thread)];
}

/** The user has something open or selected in it, or the focus: it stays. */
const inUse = (article: HTMLElement) => article.contains(document.activeElement) || article.querySelector('form, details[open], [aria-expanded="true"]') !== null;

/** `ids` in their order, and where among them the thread opens: those round it are built from the start. */
export function createNearMessages(place: ThreadPlace, ids: readonly number[], opensAt: number, guess: (messageId: number) => number, view: number): NearMessages {
    const standings = new Map<number, Standing>();
    const listeners = new Map<number, () => void>();
    /** True heights that wait to be put in place. */
    const learnt = new Map<number, number>();
    let trying: number[] = [];
    let touching = false;
    let movedAt = Number.NEGATIVE_INFINITY;
    let wroteTop = -1;
    let timer = 0;
    /** How many are tried at once: as many as fit in a slice on this device. */
    let atOnce = 1;
    let order = ids;
    let height = guess;

    /** The Message at that place and those on both sides of it, as far as `room` reaches. */
    const round = (at: number, room: number, heightOf: (id: number) => number) => {
        const some = [order[at]];
        for (const step of [-1, 1]) {
            let left = room;
            for (let i = at + step; left > 0 && i >= 0 && i < order.length; i += step) {
                some.push(order[i]);
                left -= heightOf(order[i]);
            }
        }
        return some;
    };

    const first = new Set(ids.length > 0 ? [...round(opensAt, view, height), ...ids.slice(-2)] : []);
    // The nearest to where it opens first.
    const boxes = ids
        .map((id, index) => ({ id, away: Math.abs(index - opensAt) }))
        .filter(({ id }) => !first.has(id))
        .sort((a, b) => a.away - b.away)
        .map(({ id }) => id);
    const asBox = (id: number): Standing => ({ as: 'box', height: height(id), known: false });
    boxes.slice(0, BOXES_AT_FIRST).forEach((id) => standings.set(id, asBox(id)));
    let coming: ReadonlySet<number> = new Set(boxes.slice(BOXES_AT_FIRST));
    for (const id of coming) standings.set(id, { as: 'box', height: ROOM_PX, known: false });
    let onCome = () => {};
    const come = (some: readonly number[]) => {
        if (some.length === 0) return;
        change(() => {
            for (const id of some) standings.set(id, asBox(id));
            coming = new Set([...coming].filter((id) => !some.includes(id)));
            onCome();
        });
    };
    const comeSoon = () => {
        if (coming.size === 0) return later(PAUSE_MS);
        // After the screen has shown what there is.
        nextFrame = requestAnimationFrame(() => {
            arriving = window.setTimeout(() => {
                come([...coming].slice(0, BOXES_AT_ONCE));
                comeSoon();
            });
        });
    };
    let nextFrame = 0;
    let arriving = 0;

    const standing = (id: number) => standings.get(id) ?? WHOLE;
    const set = (id: number, next: Standing) => {
        if (next.as === 'whole') standings.delete(id);
        else standings.set(id, next);
        listeners.get(id)?.();
    };
    const build = (some: readonly number[]) => {
        for (const id of some) {
            if (standing(id).as === 'whole') continue;
            learnt.delete(id);
            set(id, WHOLE);
        }
    };
    /** Changes what the thread has in it, with what is in view kept in its place. */
    const change = (make: () => void) => {
        const thread = place.thread();
        if (!thread) return;
        const from = thread.scrollTop;
        place.keep(() => flushSync(make));
        if (thread.scrollTop !== from) wroteTop = thread.scrollTop;
    };
    const putLearnt = () => {
        if (learnt.size === 0) return;
        change(() => {
            for (const [id, height] of learnt) if (standing(id).as !== 'whole') set(id, { ...standing(id), height, known: true });
            learnt.clear();
        });
    };

    const range = (articles: NodeListOf<HTMLElement>, view: DOMRect, px: number): [number, number] => [firstUnder(articles, view.top - px), Math.min(articles.length - 1, firstUnder(articles, view.bottom + px))];
    const boxesIn = (articles: NodeListOf<HTMLElement>, [from, to]: [number, number]) => {
        const boxes: number[] = [];
        for (let i = from; i <= to; i++) if (standing(idOf(articles[i])).as !== 'whole') boxes.push(idOf(articles[i]));
        return boxes;
    };

    const look = (few = 1) => {
        const thread = place.thread();
        if (!thread || standings.size === 0) return false;
        const articles = articlesOf(thread);
        const view = thread.getBoundingClientRect();
        let boxes = boxesIn(articles, range(articles, view, CLOSE_PX));
        if (boxes.length === 0 && few > 0) {
            // The nearest first: over the view where there are any, which is the way a Chat is read back.
            const middle = firstUnder(articles, view.top);
            const [from, to] = range(articles, view, AHEAD_PX);
            const away = (id: number) => Math.abs(order.indexOf(id, from) - middle);
            boxes = boxesIn(articles, [from, to])
                .sort((a, b) => away(a) - away(b))
                .slice(0, few);
        }
        if (boxes.length === 0) return false;
        change(() => build(boxes));
        return true;
    };

    /** Boxes again for what is far from the view: whole ones are measured on the way. */
    const drop = () => {
        const thread = place.thread();
        if (!thread || !(window.getSelection()?.isCollapsed ?? true)) return false;
        const articles = articlesOf(thread);
        const [from, to] = range(articles, thread.getBoundingClientRect(), KEEP_PX);
        const gone: [number, number][] = [];
        order.slice(0, -NEWEST).forEach((id, i) => {
            const away = i < from || i > to;
            if (away && gone.length < DROP_AT_ONCE && standing(id).as === 'whole' && idOf(articles[i]) === id && !inUse(articles[i])) gone.push([id, articles[i].getBoundingClientRect().height]);
        });
        if (gone.length === 0) return false;
        change(() => gone.forEach(([id, height]) => set(id, { as: 'box', height, known: true })));
        return true;
    };

    /** Draws the next few in their boxes, reads their heights, and leaves them to the next turn. */
    const tryOut = () => {
        const thread = place.thread();
        if (!thread) return false;
        const last = trying;
        const next: number[] = [];
        if (standings.size > last.length) {
            const articles = articlesOf(thread);
            const middle = Math.min(articles.length - 1, firstUnder(articles, thread.getBoundingClientRect().top));
            for (let away = 0; away < order.length && next.length < atOnce; away++) {
                for (const id of [order[middle - away], order[middle + away]]) {
                    const now = id === undefined ? WHOLE : standing(id);
                    if (now.as === 'box' && !now.known && !learnt.has(id) && !next.includes(id)) next.push(id);
                }
            }
        }
        if (next.length === 0 && last.length === 0) return false;
        const from = performance.now();
        // Nothing outside their boxes changes, so nothing in view has to be held.
        flushSync(() => {
            for (const id of last) if (standing(id).as === 'trying') set(id, { ...standing(id), as: 'box' });
            for (const id of next) set(id, { ...standing(id), as: 'trying' });
        });
        for (const id of next) {
            const drawn = document.getElementById(`message-${id}`)?.querySelector('[data-trying]');
            // One that is not there after all is not asked for again.
            learnt.set(id, drawn?.getBoundingClientRect().height ?? standing(id).height);
        }
        trying = next;
        const each = (performance.now() - from) / Math.max(1, next.length);
        atOnce = Math.min(12, Math.max(1, Math.floor(SLICE_MS / each)));
        return true;
    };

    const work = () => {
        timer = 0;
        if (!place.thread()?.isConnected || coming.size > 0) return;
        const wait = REST_MS - (performance.now() - movedAt);
        if (wait > 0) return later(wait);
        if (touching || place.busy() || document.visibilityState === 'hidden') return later(AFTER_REPLY_MS);
        if (learnt.size >= PUT_AT_ONCE) putLearnt();
        else if (!look(1) && !drop() && !tryOut()) {
            putLearnt();
            return;
        }
        later(PAUSE_MS);
    };
    const later = (ms: number) => {
        if (timer === 0) timer = window.setTimeout(work, ms);
    };

    const near: NearMessages = {
        standing,
        toCome: () => coming,
        onCome(listener) {
            onCome = listener;
            return () => void (onCome === listener && (onCome = () => {}));
        },
        allCome: () => come([...coming]),
        inOrder(next) {
            order = next;
        },
        subscribe(id, listener) {
            listeners.set(id, listener);
            return () => void (listeners.get(id) === listener && listeners.delete(id));
        },
        changed(id) {
            const now = standing(id);
            if (now.as === 'whole') return;
            learnt.delete(id);
            if (now.known) standings.set(id, { ...now, known: false });
            later(REST_MS);
        },
        guess(next) {
            height = next;
            learnt.clear();
            // At once: who asks puts the view right by them.
            flushSync(() => {
                for (const [id, now] of [...standings]) if (!coming.has(id)) set(id, { ...now, height: height(id), known: false });
            });
            later(REST_MS);
        },
        look: () => {
            look(0);
            later(PAUSE_MS);
        },
        bring(id) {
            const at = order.indexOf(id);
            const thread = place.thread();
            if (at < 0 || !thread) return;
            near.allCome();
            const some = round(at, thread.clientHeight + CLOSE_PX, (one) => learnt.get(one) ?? (standing(one).height || CLOSE_PX / 2));
            if (some.some((one) => standing(one).as !== 'whole')) change(() => build(some));
        },
        follow() {
            const thread = place.thread();
            if (!thread) return () => {};
            threads.set(thread, near);
            const onScroll = () => {
                // The app's own, by what changed over the view.
                if (thread.scrollTop !== wroteTop) movedAt = performance.now();
                wroteTop = -1;
                look();
                later(REST_MS);
            };
            const onTouchStart = () => {
                // Before the finger moves, so that nothing has to be put right under it.
                if (!touching) putLearnt();
                touching = true;
            };
            const onTouchEnd = (event: TouchEvent) => {
                touching = event.touches.length > 0;
                movedAt = performance.now();
                later(REST_MS);
            };
            // The browser's own search found words in a box.
            const onFound = (event: Event) => {
                const article = (event.target as Element).closest<HTMLElement>('article[data-message-id]');
                if (!article) return;
                near.bring(idOf(article));
                article.scrollIntoView({ block: 'start' });
            };
            const passive = { passive: true } as const;
            thread.addEventListener('scroll', onScroll, passive);
            thread.addEventListener('touchstart', onTouchStart, passive);
            thread.addEventListener('touchend', onTouchEnd, passive);
            thread.addEventListener('touchcancel', onTouchEnd, passive);
            thread.addEventListener('beforematch', onFound);
            comeSoon();
            return () => {
                threads.delete(thread);
                thread.removeEventListener('scroll', onScroll);
                thread.removeEventListener('touchstart', onTouchStart);
                thread.removeEventListener('touchend', onTouchEnd);
                thread.removeEventListener('touchcancel', onTouchEnd);
                thread.removeEventListener('beforematch', onFound);
                cancelAnimationFrame(nextFrame);
                window.clearTimeout(arriving);
                window.clearTimeout(timer);
                timer = 0;
            };
        },
    };
    return near;
}
