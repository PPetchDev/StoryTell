import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { pageChanged } from './second-tap';

/** The door's own screen, its pages, and the forms that open in it. */
export type DoorPage = 'door' | 'happened' | 'steer' | 'chat' | 'runs' | 'rename' | 'note' | 'notebook' | 'who' | 'reach';

const KEY = 'storytellDoor';

function trailInHistory(): DoorPage[] {
    const kept = (window.history.state as Record<string, unknown> | null)?.[KEY];
    return Array.isArray(kept) ? (kept as DoorPage[]) : [];
}

export interface DoorTrail {
    /** From the door to the page on show; empty while closed. */
    trail: readonly DoorPage[];
    open(): void;
    push(page: DoorPage): void;
    /** One step up: a page to the one before it, the door to the Chat. */
    back(): void;
    /** All the way out. `then` runs once the browser's history is back at the Chat, for a link that leaves it. */
    close(then?: () => void): void;
}

/**
 * The door's place in its pages (brief 2026-12-24-app-rework-step-2-door, part 2). Each step in is
 * a step in the browser's history at the same address, so Android's Back goes one step up, and the
 * Chat is what it comes back to. Closing takes those steps out again, so Back from the Chat, or
 * from a page a row led to, never lands on a closed door.
 */
export function useDoorTrail(): DoorTrail {
    const [trail, setTrail] = useState<readonly DoorPage[]>([]);
    // The sheet and its Back stay in place from page to page, so the second-tap guard is told.
    const page = trail.join('/');
    const before = useRef(page);
    useLayoutEffect(() => {
        if (before.current === page) return;
        before.current = page;
        pageChanged();
    }, [page]);
    /** How deep the history will be once the steps asked of the browser are taken: it takes them a moment later. */
    const depth = useRef(0);
    const moving = useRef(false);
    const after = useRef<(() => void) | null>(null);

    const goUp = useCallback((steps: number) => {
        depth.current -= steps;
        moving.current = true;
        window.history.go(-steps);
    }, []);

    useEffect(() => {
        const onPopState = () => {
            const kept = trailInHistory();
            // One of several steps up: the last one settles it.
            if (moving.current && kept.length !== depth.current) return;
            moving.current = false;
            depth.current = kept.length;
            setTrail(kept);
            const run = after.current;
            after.current = null;
            run?.();
        };
        window.addEventListener('popstate', onPopState);
        // Reloaded with the door open: the Chat opens with it closed.
        const left = trailInHistory().length;
        if (!moving.current && left > 0) {
            depth.current = left;
            goUp(left);
        }
        return () => window.removeEventListener('popstate', onPopState);
    }, [goUp]);

    /** One step in; it waits for steps up still under way. */
    const goIn = useCallback((page: DoorPage) => {
        const run = () => {
            const next = [...trailInHistory(), page];
            // The state it had goes along: Next.js keeps its own route in there.
            window.history.pushState({ ...(window.history.state as object | null), [KEY]: next }, '');
            depth.current = next.length;
            setTrail(next);
        };
        if (moving.current) after.current = run;
        else run();
    }, []);

    const open = useCallback(() => goIn('door'), [goIn]);

    const back = useCallback(() => {
        if (depth.current === 0) return;
        setTrail((current) => current.slice(0, -1));
        goUp(1);
    }, [goUp]);

    const close = useCallback(
        (then?: () => void) => {
            setTrail([]);
            if (depth.current > 0) {
                after.current = then ?? null;
                goUp(depth.current);
            } else if (moving.current) after.current = then ?? null;
            else then?.();
        },
        [goUp],
    );

    return { trail, open, push: goIn, back, close };
}
