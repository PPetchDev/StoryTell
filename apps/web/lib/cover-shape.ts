'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import { coverShape, largeCoverUrl, NO_COVER_SHAPE, USUAL_COVER_SHAPE } from './story-page';

interface KeptShape {
    imagePath: string | null;
    shape: number;
}

/** The API does not say a picture's size, so each Cover's shape is kept for the tab once seen: the page opens at its final height. */
const keyOf = (storyId: number) => `storytell:coverShape:${storyId}`;

function keptShape(storyId: number): KeptShape | null {
    try {
        return JSON.parse(window.sessionStorage.getItem(keyOf(storyId)) ?? 'null') as KeptShape | null;
    } catch {
        return null;
    }
}

export function keepCoverShape(storyId: number, imagePath: string | null, width: number, height: number): void {
    if (width === 0 || height === 0) return;
    try {
        window.sessionStorage.setItem(keyOf(storyId), JSON.stringify({ imagePath, shape: coverShape(width, height) } satisfies KeptShape));
    } catch {
        // No storage: the shape is read from the picture again.
    }
}

const nothing = () => () => {};

/** The shape to draw a Story's Cover in while the Story itself still loads: the one seen last, else the usual. */
export function useLikelyCoverShape(storyId: number): number {
    return useSyncExternalStore(
        nothing,
        () => keptShape(storyId)?.shape ?? USUAL_COVER_SHAPE,
        () => USUAL_COVER_SHAPE,
    );
}

/** How long the page waits for a Cover's first bytes, which say its shape. */
const PATIENCE_MS = 2500;

/** The Cover's shape, null until known. A picture that fails, or takes too long, gets the usual shape. */
export function useCoverShape(storyId: number, imagePath: string | null): number | null {
    const [read, setRead] = useState<KeptShape | null>(() => {
        const kept = keptShape(storyId);
        return kept && kept.imagePath === imagePath ? kept : null;
    });
    useEffect(() => {
        if (imagePath === null || read?.imagePath === imagePath) return;
        const picture = new Image();
        const settle = (shape: number) => {
            clearInterval(look);
            clearTimeout(late);
            setRead({ imagePath, shape });
        };
        const measure = () => {
            if (picture.naturalWidth === 0) return;
            keepCoverShape(storyId, imagePath, picture.naturalWidth, picture.naturalHeight);
            settle(coverShape(picture.naturalWidth, picture.naturalHeight));
        };
        // The size is known from the first bytes, well before `load`.
        const look = setInterval(measure, 30);
        const late = setTimeout(() => settle(USUAL_COVER_SHAPE), PATIENCE_MS);
        picture.onload = measure;
        picture.onerror = () => settle(USUAL_COVER_SHAPE);
        picture.src = largeCoverUrl(imagePath);
        return () => {
            clearInterval(look);
            clearTimeout(late);
            picture.onload = null;
            picture.onerror = null;
        };
    }, [storyId, imagePath, read]);
    if (imagePath === null) return NO_COVER_SHAPE;
    return read?.imagePath === imagePath ? read.shape : null;
}
