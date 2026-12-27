import { useEffect, useState } from 'react';

import { noteFailure, whenBack } from './connection';

/**
 * Pictures asked for while the line was gone (.scratch/connection/issues/01-a-lost-request.md): a browser
 * never asks for one again by itself, so they are asked for once the API answers. One the API says it does
 * not have (4xx) is not: it fails at once, as ever.
 */
const MAX_LOSSES = 3;
/** The wait before a second or third try: the API answers, and this picture does not come. */
const AGAIN_MS = 1_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether the server itself answered that there is no such picture. Unknown where the browser does not say. */
function refused(url: string): boolean {
    const [entry] = performance.getEntriesByName(url, 'resource').slice(-1) as (PerformanceResourceTiming & { responseStatus?: number })[];
    const status = entry?.responseStatus ?? 0;
    return status >= 400 && status < 500;
}

/** Loads a picture that is not on the page, and asks again if it was lost; rejects once it is given up. */
export async function loadPicture(load: () => Promise<void>, url: string, onLost?: () => void): Promise<void> {
    const address = new URL(url, window.location.href).href;
    for (let losses = 1; ; losses++) {
        try {
            return await load();
        } catch (error) {
            if (losses >= MAX_LOSSES || refused(address)) throw error;
        }
        onLost?.();
        noteFailure();
        await whenBack();
        if (refused(address)) throw new Error('No such picture.');
        if (losses > 1) await pause(AGAIN_MS);
    }
}

/**
 * Every `<img>` of the page: one that was lost is hidden, its `onError` held back, and it is asked for again
 * where it stands. `onError` hears of it only when it is given up. Mounted once (components/connection.tsx).
 */
export function watchPictures(): () => void {
    const lost = new WeakMap<HTMLImageElement, { address: string; losses: number }>();
    const givenUp = new WeakSet<HTMLImageElement>();
    const addressOf = (image: HTMLImageElement) => image.currentSrc || image.src;

    const again = async (image: HTMLImageElement, address: string, losses: number) => {
        noteFailure();
        await whenBack();
        if (losses > 1) await pause(AGAIN_MS);
        // Another picture has taken its place meanwhile, or it has left the page.
        if (addressOf(image) !== address) return void delete image.dataset.lost;
        if (refused(address)) {
            delete image.dataset.lost;
            givenUp.add(image);
            image.dispatchEvent(new Event('error'));
            return;
        }
        // Set to what it is, which is how a page asks for it anew; its `srcset` chooses as before.
        image.setAttribute('src', image.getAttribute('src') ?? '');
    };
    const onError = (event: Event) => {
        const image = event.target;
        if (!(image instanceof HTMLImageElement)) return;
        const address = addressOf(image);
        if (givenUp.delete(image) || !address.startsWith(`${window.location.origin}/`)) return;
        const before = lost.get(image);
        const losses = before?.address === address ? before.losses + 1 : 1;
        if (losses >= MAX_LOSSES || refused(address)) {
            lost.delete(image);
            delete image.dataset.lost;
            return;
        }
        event.stopImmediatePropagation();
        lost.set(image, { address, losses });
        image.dataset.lost = '';
        void again(image, address, losses);
    };
    const onLoad = (event: Event) => {
        if (!(event.target instanceof HTMLImageElement) || event.target.dataset.lost === undefined) return;
        lost.delete(event.target);
        delete event.target.dataset.lost;
    };
    document.addEventListener('error', onError, true);
    document.addEventListener('load', onLoad, true);
    return () => {
        document.removeEventListener('error', onError, true);
        document.removeEventListener('load', onLoad, true);
    };
}

/** The address for a CSS background, which nothing asks for again: another one once a lost picture can come. */
export function useBackgroundUrl(url: string): string;
export function useBackgroundUrl(url: string | null): string | null;
export function useBackgroundUrl(url: string | null): string | null {
    const [again, setAgain] = useState<string | null>(null);
    useEffect(() => {
        if (url === null) return;
        let live = true;
        let missed = false;
        const load = () =>
            new Promise<void>((resolve, reject) => {
                const picture = new Image();
                picture.onload = () => resolve();
                picture.onerror = () => reject(new Error('The picture did not come.'));
                picture.src = url;
            });
        loadPicture(load, url, () => (missed = true)).then(
            () => live && missed && setAgain(url),
            () => {},
        );
        return () => {
            live = false;
        };
    }, [url]);
    return url !== null && again === url ? `${url}${url.includes('?') ? '&' : '?'}again=1` : url;
}
