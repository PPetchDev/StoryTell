'use client';

import { useEffect, useRef, useState } from 'react';

export type PictureWidth = 640 | 1280;

/** A picture that did not come is asked for once more, after this long. */
const AGAIN_MS = 1000;

/** The pictures on their way, by address: whoever wants one that is already coming waits for the same one. */
const coming = new Map<string, Promise<void>>();

async function load(url: string, first: boolean): Promise<void> {
    const picture = new Image();
    if (first) picture.fetchPriority = 'high';
    picture.src = url;
    try {
        await picture.decode();
    } catch (error) {
        // Come, but not decoded ahead of time: it can still be shown.
        if (!picture.complete || picture.naturalWidth === 0) throw error;
    }
}

function decoded(url: string, first: boolean): Promise<void> {
    const same = coming.get(url);
    if (same) return same;
    const picture = load(url, first)
        .catch(() => new Promise((again) => setTimeout(again, AGAIN_MS)).then(() => load(url, first)))
        .finally(() => coming.delete(url));
    coming.set(url, picture);
    return picture;
}

interface DecodedPictureOptions {
    /** Show the 640px copy while the 1280 one is still coming. */
    smallFirst?: boolean;
    /** Ahead of the page's other pictures. */
    first?: boolean;
}

/**
 * The picture at `width`, once it is decoded: until then what was there stays, so a sharper copy
 * never blinks in. A load once begun is never thrown away: when another width is wanted meanwhile,
 * what comes is still shown if it is better than what stands there. Null `width`: not wanted yet.
 */
export function useDecodedPicture(src: string | null, width: PictureWidth | null, { smallFirst = false, first = false }: DecodedPictureOptions = {}): { url: string | null; failed: boolean } {
    const [shown, setShown] = useState<{ src: string; width: PictureWidth } | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    /** What is wanted now; `src` is null once it is off the page. */
    const wanted = useRef<{ src: string | null; width: PictureWidth | null }>({ src: null, width: null });
    const has = shown !== null && shown.src === src ? shown.width : 0;

    useEffect(() => {
        const want = wanted.current;
        want.src = src;
        want.width = width;
        if (src === null || width === null || has >= width) return;
        const bring = async (size: PictureWidth) => {
            await decoded(`${src}?w=${size}`, first);
            if (want.src === src) setShown((was) => (was !== null && was.src === src && was.width >= size ? was : { src, width: size }));
        };
        void (async () => {
            if (smallFirst && width === 1280 && has === 0) {
                await bring(640).catch(() => {});
                // No longer wanted sharp: the small one will do.
                if (want.src !== src || want.width !== width) return;
            }
            await bring(width).catch(() => {
                if (want.src === src) setFailed(src);
            });
        })();
    }, [src, width, has, smallFirst, first]);
    useEffect(() => {
        const want = wanted.current;
        return () => {
            want.src = null;
        };
    }, []);

    return { url: shown !== null && width !== null ? `${shown.src}?w=${shown.width}` : null, failed: failed !== null && failed === src && shown?.src !== src };
}
