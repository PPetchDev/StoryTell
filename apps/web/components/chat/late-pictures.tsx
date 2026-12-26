'use client';

import { createContext, RefObject, useContext, useLayoutEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

import type { MessagePart } from '@/lib/chat';
import type { PicturedLines } from '@/lib/speaker-banner';

/*
 * The feelings of a reply come about 10 seconds after it is written, while it is being read, and with
 * them the small pictures of the lines that show a new one (Shared brief 2026-12-25, "When the
 * feelings come"). Nothing on the screen may move for them, so a picture goes in, or out, only where
 * the player is not looking: under the view at once; over it when the scroll rests, the thread moved
 * by as much in the same frame. A line that is on the screen waits until it has left, or until a turn starts.
 */

/** How long the scroll has been still, with no finger down, before what is over the view may change: writing `scrollTop` stops a fling on iOS. */
const REST_MS = 150;
/** While the thread moves, how far under the view a line must be: the screen may be a frame or two ahead of the page. */
const MOVING_PX = 120;

/** Where a waiting line stands on the screen, with the picture above it that is to go. */
interface WaitingLine {
    index: number;
    top: number;
    bottom: number;
    /** The focus is in it, and would be lost with what goes. */
    focused: boolean;
}

/** A reply with lines that wait for their picture. */
interface WaitingReply {
    lines(): WaitingLine[];
    /** Puts those lines' pictures as they should be. */
    draw(indexes: readonly number[]): void;
}

/** What the thread knows of its own place. */
interface ThreadPlace {
    thread(): HTMLElement | null;
    /** It counts as at its end, and goes back there after any change of height. */
    atEnd(): boolean;
    /** Makes a change with the first line in view held where it is on the screen. */
    keep(change: () => void): void;
}

export interface LatePictures {
    wait(reply: WaitingReply): () => void;
    /** All of them, wherever they are: a turn starts, and the thread moves anyway. */
    drawAll(): void;
    /** The reply being written, as shown. */
    writing(parts: readonly MessagePart[]): void;
    /** Whether a reply that comes on the page was there a moment ago as the one being written. */
    carriesOn(parts: readonly MessagePart[]): boolean;
    /** That reply is on the page now. */
    carriedOn(): void;
    /** The thread or what is in it changed size. */
    resized(): void;
    /** Listens to the thread's scroll and touches; answers how to stop. */
    follow(): () => void;
}

export function createLatePictures(place: ThreadPlace): LatePictures {
    const waiting = new Set<WaitingReply>();
    let written: readonly MessagePart[] | null = null;
    let touching = false;
    let movedAt = Number.NEGATIVE_INFINITY;
    let timer = 0;
    let frame = 0;

    const look = () => {
        const thread = place.thread();
        if (!thread || waiting.size === 0) return;
        const view = thread.getBoundingClientRect();
        const still = performance.now() - movedAt;
        const moving = still < REST_MS;
        const resting = !moving && !touching;
        const under = view.bottom + (moving ? MOVING_PX : 0);
        const ready: (() => void)[] = [];
        for (const reply of waiting) {
            const unseen = reply
                .lines()
                // The whole line over the view, not its top alone: with its round face gone its words wrap anew.
                // At its end the thread would follow a picture that comes just under the view.
                .filter((line) => !line.focused && ((resting && line.bottom <= view.top) || (!place.atEnd() && line.top >= under)))
                .map((line) => line.index);
            if (unseen.length > 0) ready.push(() => reply.draw(unseen));
        }
        if (ready.length > 0) place.keep(() => flushSync(() => ready.forEach((draw) => draw())));
        if (moving) restLater(REST_MS - still);
    };
    const restLater = (ms = REST_MS) => {
        window.clearTimeout(timer);
        timer = window.setTimeout(look, ms);
    };
    const lookSoon = () => {
        if (waiting.size > 0 && frame === 0) {
            frame = requestAnimationFrame(() => {
                frame = 0;
                look();
            });
        }
    };

    return {
        wait(reply) {
            waiting.add(reply);
            // Once React is done with the change that brought it, and still before the screen shows that.
            queueMicrotask(look);
            return () => void waiting.delete(reply);
        },
        drawAll() {
            for (const reply of waiting) reply.draw(reply.lines().map((line) => line.index));
        },
        writing(parts) {
            written = parts;
        },
        carriesOn(parts) {
            const [first] = parts;
            const [was] = written ?? [];
            return Boolean(first && was && first.kind === was.kind && (first.text.startsWith(was.text) || was.text.startsWith(first.text)));
        },
        carriedOn() {
            written = null;
        },
        resized: lookSoon,
        follow() {
            const thread = place.thread();
            if (!thread) return () => {};
            const onScroll = () => {
                movedAt = performance.now();
                if (waiting.size > 0) {
                    lookSoon();
                    restLater();
                }
            };
            const onTouchStart = () => {
                touching = true;
            };
            const onTouchEnd = (event: TouchEvent) => {
                touching = event.touches.length > 0;
                // A fling may carry on from here.
                movedAt = performance.now();
                if (waiting.size > 0) restLater();
            };
            const passive = { passive: true } as const;
            thread.addEventListener('scroll', onScroll, passive);
            thread.addEventListener('touchstart', onTouchStart, passive);
            thread.addEventListener('touchend', onTouchEnd, passive);
            thread.addEventListener('touchcancel', onTouchEnd, passive);
            return () => {
                thread.removeEventListener('scroll', onScroll);
                thread.removeEventListener('touchstart', onTouchStart);
                thread.removeEventListener('touchend', onTouchEnd);
                thread.removeEventListener('touchcancel', onTouchEnd);
                window.clearTimeout(timer);
                cancelAnimationFrame(frame);
                frame = 0;
            };
        },
    };
}

/** The thread's late pictures; null outside a thread, where every picture is there at once. */
export const LatePicturesContext = createContext<LatePictures | null>(null);

const NONE: readonly number[] = [];

/**
 * The lines of a reply that have their small picture now. All of them where it opens with its
 * feelings known (an old reply, another Reply version, an edit); for one that was written here, or whose
 * feelings come while it is on the page, each as `createLatePictures` lets it in. `root` holds the lines,
 * each marked `data-line` with its place in the reply.
 */
export function useSmallPictures(parts: readonly MessagePart[], wanted: PicturedLines, root: RefObject<HTMLElement | null>): readonly number[] {
    const late = useContext(LatePicturesContext);
    // Other words, or other large pictures (they were turned on, the cast came): the reply is laid out anew anyway.
    const layout = useMemo(() => `${wanted.large.join()}|${parts.map((part) => part.text).join('\n')}`, [parts, wanted]);
    const [drawn, setDrawn] = useState(() => ({ layout, small: late?.carriesOn(parts) ? NONE : wanted.small }));
    let { small } = drawn;
    if (drawn.layout !== layout) {
        small = wanted.small;
        setDrawn({ layout, small });
    }

    const changes = [...small.filter((index) => !wanted.small.includes(index)), ...wanted.small.filter((index) => !small.includes(index))].join();
    useLayoutEffect(() => {
        if (late?.carriesOn(parts)) late.carriedOn();
        // Asked once, as it comes on the page.
    }, []);
    useLayoutEffect(() => {
        if (!late || changes === '') return;
        const indexes = changes.split(',').map(Number);
        return late.wait({
            lines: () =>
                indexes.flatMap((index) => {
                    const line = root.current?.querySelector(`[data-line="${index}"]`);
                    if (!line) return [];
                    const above = line.previousElementSibling;
                    const picture = above?.matches('[data-new-face]') ? above : null;
                    return [{ index, top: (picture ?? line).getBoundingClientRect().top, bottom: line.getBoundingClientRect().bottom, focused: line.contains(document.activeElement) }];
                }),
            draw: (ready) => setDrawn((now) => ({ ...now, small: [...now.small.filter((index) => !ready.includes(index)), ...ready.filter((index) => !now.small.includes(index))] })),
        });
    }, [late, changes, root]);
    return late ? small : wanted.small;
}
