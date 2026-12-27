'use client';

import { CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

/** What the notice never lies over: anything that can be tapped or typed in, and the page's headings. */
const CONTROLS = 'a[href], button, input, textarea, select, summary, label, [role="button"], [role="tab"], [role="switch"], [role="radio"], h1, h2';
const EDGE = 8;
/** Where it looks first: under the top bar. */
const USUAL_TOP = 68;
const STEP = 4;
/** Air between it and a control. */
const GAP = 4;
const SETTLED_MS = 150;

interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** How much of `box`, with its air, lies over the controls. */
function covered(box: Box, controls: readonly DOMRect[]): number {
    return controls.reduce((sum, one) => {
        const across = Math.min(one.right, box.left + box.width + GAP) - Math.max(one.left, box.left - GAP);
        const down = Math.min(one.bottom, box.top + box.height + GAP) - Math.max(one.top, box.top - GAP);
        return across > 0 && down > 0 ? sum + across * down : sum;
    }, 0);
}

/** The free place nearest to the usual one, in the middle, then at either side; the least bad where a page has none. */
function freePlace({ width, height }: { width: number; height: number }, from: number, controls: readonly DOMRect[]): Box {
    const lefts = [from + (window.innerWidth - from - width) / 2, window.innerWidth - width - EDGE, from + EDGE];
    const last = window.innerHeight - height - EDGE;
    let best: Box | null = null;
    let least = Infinity;
    for (let away = 0; away <= window.innerHeight; away += STEP) {
        for (const top of away === 0 ? [USUAL_TOP] : [USUAL_TOP - away, USUAL_TOP + away]) {
            if (top < EDGE || top > last) continue;
            for (const left of lefts) {
                const box = { left: Math.max(EDGE, left), top, width, height };
                const over = covered(box, controls);
                if (over === 0) return box;
                if (over < least) [best, least] = [box, over];
            }
        }
    }
    return best ?? { left: Math.max(EDGE, lefts[0]), top: USUAL_TOP, width, height };
}

/**
 * That the connection is gone, what waits for it, and what came of a lost tap. Over the page, so nothing
 * moves, where it hides no button: it looks for a free place as it comes, and for another once the page has
 * been scrolled under it. It takes no taps. There from the start and empty, so it is read out.
 */
export function ConnectionNotice({ down, lost, waiting }: { down: boolean; lost: false | 'tap' | 'shown'; waiting: number }) {
    const pathname = usePathname();
    const pill = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
    const shown = down || lost !== false;

    const settle = useCallback((stay: boolean) => {
        const node = pill.current;
        if (!node) return;
        const box = node.getBoundingClientRect();
        const controls = [...document.querySelectorAll(CONTROLS)].map((one) => one.getBoundingClientRect()).filter((one) => one.width > 0 && one.bottom > 0 && one.top < window.innerHeight);
        if (stay && covered(box, controls) === 0) return;
        const rail = window.innerWidth >= 1024 ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail-width')) || 0 : 0;
        const { left, top } = freePlace(box, rail, controls);
        setPlace((was) => (was?.left === left && was.top === top ? was : { left, top }));
    }, []);

    useLayoutEffect(() => {
        if (shown) settle(true);
        else setPlace(null);
    }, [shown, down, lost, waiting, pathname, settle]);
    useEffect(() => {
        if (!shown) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const later = () => {
            clearTimeout(timer);
            timer = setTimeout(() => settle(true), SETTLED_MS);
        };
        document.addEventListener('scroll', later, { capture: true, passive: true });
        window.addEventListener('resize', later);
        // A page or a sheet that opens under it.
        const changes = new MutationObserver(later);
        changes.observe(document.body, { childList: true, subtree: true });
        return () => {
            clearTimeout(timer);
            document.removeEventListener('scroll', later, { capture: true });
            window.removeEventListener('resize', later);
            changes.disconnect();
        };
    }, [shown, settle]);

    const edits = waiting === 1 ? '1 edit is kept here and saved when it is back.' : `${waiting} edits are kept here and saved when it is back.`;
    const at: CSSProperties = place ?? { left: EDGE, top: USUAL_TOP };
    return (
        <div role="status" data-connection-notice>
            {shown && (
                <div
                    ref={pill}
                    className="pointer-events-none fixed z-toast w-max max-w-[min(30rem,calc(100vw-1rem))] rounded-[10px] border-[1.5px] border-warning-line bg-warning-surface px-[13px] py-2 text-md leading-[1.35] font-medium text-text shadow-lg shadow-shadow-soft"
                    style={at}
                >
                    {down && (
                        <p className="m-0 flex items-center gap-2">
                            <span aria-hidden="true" className="size-2 flex-none rounded-full bg-warning motion-safe:animate-pulse-soft" />
                            No connection. Trying again…
                        </p>
                    )}
                    {down && waiting > 0 && <p className="m-0">{edits}</p>}
                    {lost === 'tap' && <p className="m-0">Your last tap may not have gone through. Check, then try it again.</p>}
                    {lost === 'shown' && <p className="m-0">The connection dropped. This page shows what is saved.</p>}
                </div>
            )}
        </div>
    );
}
