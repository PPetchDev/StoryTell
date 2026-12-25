'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';

/*
 * Where a page was scrolled, for coming back to it (Hana, 2026-12-25). Next.js opens a page at its
 * top, and the browser's own Back finds it still loading, too short to scroll.
 */
const placeKey = (path: string) => `storytell:scroll:${path}`;
/** A way back is good for as long as a page may take to come. */
const FRESH_MS = 10_000;
let going: { path: string; at: number } | null = null;

/** A link that leads back to `path`: call it as it is tapped, and the page opens where it was left. */
export function goingBackTo(path: string): void {
    going = { path, at: Date.now() };
}

// The browser's own Back and Forward.
if (typeof window !== 'undefined') window.addEventListener('popstate', () => goingBackTo(window.location.pathname));

/** Keeps where this page is scrolled, and scrolls there when it was come back to; `ready` once it has its full height. */
export function useReturnPlace(path: string, ready: boolean): void {
    const settled = useRef(false);
    useLayoutEffect(() => {
        if (!ready || settled.current) return;
        settled.current = true;
        const back = going !== null && going.path === path && Date.now() - going.at < FRESH_MS;
        going = null;
        if (!back) return;
        try {
            window.scrollTo({ top: Number(window.sessionStorage.getItem(placeKey(path)) ?? 0), behavior: 'instant' });
        } catch {
            // No storage: the page opens at its top.
        }
    }, [ready, path]);
    useEffect(() => {
        if (!ready) return;
        const keep = () => {
            // Leaving, the next page's scroll to its top still reaches this one.
            if (window.location.pathname !== path) return;
            try {
                window.sessionStorage.setItem(placeKey(path), String(Math.round(window.scrollY)));
            } catch {
                // As above.
            }
        };
        keep();
        window.addEventListener('scroll', keep, { passive: true });
        return () => window.removeEventListener('scroll', keep);
    }, [ready, path]);
}
