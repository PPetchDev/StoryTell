import { useSyncExternalStore } from 'react';

/** Tailwind's `lg` breakpoint: 64rem, 1024px. */
const WIDE = '(min-width: 64rem)';

function subscribe(onChange: () => void): () => void {
    const query = window.matchMedia(WIDE);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
}

/** Whether the screen is as wide as a desktop (1024px up); false while the page is drawn on the server. */
export function useWideScreen(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => window.matchMedia(WIDE).matches,
        () => false,
    );
}
