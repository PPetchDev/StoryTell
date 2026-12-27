import { RefObject, useLayoutEffect, useRef } from 'react';

import { Telling, tellingPlan } from '@/lib/telling';

/** How a picture or a balloon comes in, in ms. */
const FADE_MS = 160;
const CARET_PX = 20;
/** Room kept round the words while they come, for what is drawn past their box. */
const PAST = '-24px';

interface Shown {
    /** All of it stands, now. */
    all(): void;
    /** When the last of it stands, from the start, in ms. */
    end: number;
}

/** The right end of each line of text in `words`, from the corner of `from`. */
function lineEnds(words: Element, from: DOMRect): { x: number; y: number; height: number }[] {
    const range = document.createRange();
    range.selectNodeContents(words);
    const ends: { x: number; y: number; height: number }[] = [];
    // Each run of words is in it twice, as its box, which has the drawn quotes too, and as its text.
    for (const { right, top, bottom, width, height } of range.getClientRects()) {
        if (width === 0) continue;
        const middle = (top + bottom) / 2 - from.top;
        // The name and the words of one line are of two sizes.
        const line = ends.find((end) => middle > end.y && middle < end.y + end.height);
        if (line) line.x = Math.max(line.x, right - from.left);
        else ends.push({ x: right - from.left, y: top - from.top, height });
    }
    return ends;
}

/**
 * Tells a reply that stands on the page whole: every line has its place from the start, and only comes into
 * sight, so nothing moves and nothing is laid out again. `after` is what stands under it, which comes last.
 * `gone` ms of it have passed already. The styles stay the page's own: these are animations over them, and
 * with them gone, or the page left, the reply is simply there.
 */
function tell(reply: HTMLElement, after: readonly Element[], gone: number): Shown {
    const parts = reply.querySelector('[data-parts]');
    const blocks: { all: Element[]; words: Element; lines: number }[] = [];
    let pictures: Element[] = [];
    for (const child of parts?.children ?? []) {
        // A picture comes with the line under it.
        const words = child.matches('p') ? child : [...child.querySelectorAll('p')].at(-1);
        if (!words) {
            pictures.push(child);
            continue;
        }
        const height = parseFloat(getComputedStyle(words).lineHeight);
        blocks.push({ all: [...pictures, child], words, lines: Math.max(1, Math.round(words.getBoundingClientRect().height / height) || 1) });
        pictures = [];
    }
    if (blocks.length === 0) return { all: () => {}, end: 0 };

    const { starts, line, end } = tellingPlan(blocks.map((block) => block.lines));
    const running: Animation[] = [];
    const run = (element: Element, frames: Keyframe[], timing: KeyframeAnimationOptions) => {
        const animation = element.animate(frames, { fill: 'backwards', ...timing });
        animation.currentTime = gone;
        running.push(animation);
    };
    const comeIn = (element: Element, delay: number) => {
        run(element, [{ opacity: 0 }, { opacity: 1 }], { delay, duration: FADE_MS, easing: 'ease-out' });
        // A button that is not in sight takes no tap: that is one on the reply. By itself, so the fade needs no work of the page's.
        if (element.querySelector('button, a')) run(element, [{ pointerEvents: 'none' }, { pointerEvents: 'none' }], { delay, duration: 1 });
    };

    const corner = reply.getBoundingClientRect();
    const stops: Keyframe[] = [];
    blocks.forEach(({ all, words, lines }, index) => {
        const start = starts[index];
        // The first is there at once.
        if (start > 0) for (const element of all) comeIn(element, start);
        if (lines > 1) {
            run(words, [{ clipPath: `inset(${PAST} ${PAST} 100% ${PAST})` }, { clipPath: `inset(${PAST} ${PAST} 0% ${PAST})` }], { delay: start, duration: lines * line, easing: `steps(${lines}, jump-start)` });
        }
        lineEnds(words, corner).forEach(({ x, y, height }, at) => {
            stops.push({ offset: end > 0 ? Math.min(1, (start + Math.min(at, lines - 1) * line) / end) : 0, transform: `translate(${x}px, ${y + (height - CARET_PX) / 2}px)`, easing: 'steps(1, end)' });
        });
    });
    for (const element of [...[...reply.children].filter((child) => child !== parts && !child.contains(parts)), ...after]) comeIn(element, end);

    // The end of what is written so far, as in a reply that is watched being written. It ends with the last line.
    let caret: HTMLElement | null = null;
    if (end > gone && stops.length > 1) {
        caret = document.createElement('span');
        caret.setAttribute('aria-hidden', 'true');
        caret.dataset.tellingCaret = '';
        caret.className = 'pointer-events-none absolute top-0 left-[3px] w-[3px] bg-accent';
        caret.style.height = `${CARET_PX}px`;
        reply.append(caret);
        run(caret, [{ ...stops[0], offset: 0 }, ...stops.slice(1, -1), { ...stops.at(-1)!, offset: 1 }], { duration: end, fill: 'both' });
    }
    return {
        all: () => {
            running.forEach((animation) => animation.cancel());
            caret?.remove();
        },
        end: end + FADE_MS,
    };
}

/**
 * Tells the newest reply of the thread, over the change from the reply as it came to the stored Message. A tap
 * on it, a key that lands in it, the page put away, another width or text size, or a new `telling` shows the rest at once; `onTold` once
 * all of it stands and `settled` says the turn is over too.
 */
export function useTelling(threadRef: RefObject<HTMLElement | null>, telling: Telling | null, look: string, settled: boolean, onTold: (telling: Telling) => void) {
    const begun = useRef<{ telling: Telling; at: number; over: boolean; stored: string | null } | null>(null);
    const onToldRef = useRef(onTold);
    const settledRef = useRef(settled);
    useLayoutEffect(() => {
        onToldRef.current = onTold;
        settledRef.current = settled;
        if (settled && begun.current?.over && begun.current.telling === telling) onTold(begun.current.telling);
    });

    useLayoutEffect(() => {
        const thread = threadRef.current;
        if (!thread || !telling) return;
        const reply = [...thread.querySelectorAll<HTMLElement>('[data-reply]')].at(-1);
        // The new reply has not come yet, or there is a moment with neither.
        if (!reply) return;
        if (begun.current?.telling !== telling) begun.current = { telling, at: performance.now(), over: window.matchMedia('(prefers-reduced-motion: reduce)').matches, stored: null };
        const now = begun.current;
        const over = () => {
            if (now.over) return;
            now.over = true;
            shown?.all();
            if (settledRef.current) onToldRef.current(telling);
        };
        // The stored thread changed again: what is newest now is not what was being told.
        if (now.stored !== null && now.stored !== look) now.over = true;
        else if (settledRef.current) now.stored = look;
        if (now.over) {
            if (settledRef.current) onToldRef.current(telling);
            return;
        }
        const after: Element[] = [];
        for (let next = reply.nextElementSibling; next; next = next.nextElementSibling) after.push(next);
        const gone = performance.now() - now.at;
        const shown = tell(reply, after, gone);
        // Its lines are other ones in another width or text size.
        const parts = reply.querySelector<HTMLElement>('[data-parts]');
        const shape = () => parts && `${parts.clientWidth} ${getComputedStyle(parts.querySelector('p') ?? parts).fontSize}`;
        const told = shape();
        const reshaped = new ResizeObserver(() => shape() !== told && over());
        if (parts) reshaped.observe(parts);
        const timer = window.setTimeout(over, Math.max(0, shown.end - gone));

        // A tap on the words asks for the rest and does nothing else; one on a button in sight does what the button says too.
        const onClick = (event: Event) => {
            if (now.over || !reply.contains(event.target as Node)) return;
            if (!(event.target as Element).closest('button, a')) {
                event.preventDefault();
                event.stopPropagation();
            }
            over();
        };
        const onFocus = (event: Event) => {
            if (reply.contains(event.target as Node) && (event.target as Element).matches(':focus-visible')) over();
        };
        const onAway = () => {
            if (document.visibilityState === 'hidden') over();
        };
        thread.addEventListener('click', onClick, true);
        thread.addEventListener('focusin', onFocus);
        document.addEventListener('visibilitychange', onAway);
        return () => {
            window.clearTimeout(timer);
            reshaped.disconnect();
            thread.removeEventListener('click', onClick, true);
            thread.removeEventListener('focusin', onFocus);
            document.removeEventListener('visibilitychange', onAway);
            shown.all();
        };
    }, [threadRef, telling, look]);

}
