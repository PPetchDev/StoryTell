'use client';

import { CSSProperties, memo, Ref, useEffect, useState } from 'react';

import { initialOf } from '@/components/portrait/character-portrait';
import { type PictureWidth, useDecodedPicture } from '@/lib/decoded-picture';
import type { CastPicture } from '@/lib/story-page';

/** A figure is 1.34 times the stage high, cut off by its lower edge; an arch stands on that edge. */
const FIGURE = 'top-2.5 aspect-[2/3] h-[calc(var(--stage)*1.34)] origin-[50%_20%]';
const ARCH = 'bottom-0 origin-bottom overflow-hidden rounded-t-full border-2 border-b-0 border-(--colour)';
const PICTURE_ARCH = 'aspect-[2/3] h-[calc(var(--stage)-1.5rem)]';
const INITIAL_ARCH = 'h-[calc(var(--stage)-4.5rem)] w-[170px]';

interface StageFigureProps {
    picture: CastPicture;
    name: string;
    colour: string;
    /** Null: too far off to be seen, or its turn has not come, so it is not loaded. */
    width: PictureWidth | null;
    /** In front: its picture goes ahead of the others. */
    first?: boolean;
    /** Decode it with the frame it comes in, so no frame is without it. Not where it is swiped: there it made frames late. */
    still?: boolean;
    /** Told once something stands here. */
    onShown?(): void;
    /** The stage moves it by its transform. */
    ref?: Ref<HTMLDivElement>;
    className?: string;
    style?: CSSProperties;
}

/** One Character on the line-up's stage. Decorative: their button carries the name. Drawn again only for a change of its own: a swipe moves it without React. */
export const StageFigure = memo(function StageFigure({ picture, name, colour, width, first, still = false, onShown, ref, className = '', style }: StageFigureProps) {
    const { url, failed } = useDecodedPicture(picture.kind === 'initial' ? null : picture.src, width, { smallFirst: true, first });
    const kind = failed ? 'initial' : picture.kind;
    const stands = kind === 'initial' || url !== null;
    useEffect(() => {
        if (stands) onShown?.();
    }, [stands, onShown]);
    return (
        <div
            ref={ref}
            aria-hidden="true"
            data-figure={kind}
            className={`pointer-events-none absolute [contain:layout_size_style] ${kind === 'figure' ? FIGURE : `${ARCH} ${kind === 'arch' ? PICTURE_ARCH : INITIAL_ARCH}`} ${className}`}
            style={{ '--colour': colour, ...style } as CSSProperties}
        >
            {kind === 'initial' ? (
                <InitialArch name={name} />
            ) : (
                url && (
                    // Served by the API from the image folder, already a thumbnail.
                    // eslint-disable-next-line @next/next/no-img-element -- see above
                    <img src={url} alt="" decoding={still ? 'sync' : 'async'} draggable={false} className={`size-full object-top ${kind === 'figure' ? 'object-contain' : 'object-cover'}`} />
                )
            )}
        </div>
    );
});

/** The inside of an arch for a Character without a picture: their colour, and their initial in it. */
export function InitialArch({ name }: { name: string }) {
    return (
        <span className="grid size-full place-items-center bg-[color-mix(in_srgb,var(--colour)_38%,var(--surface-raised))] font-story text-[5rem] leading-none font-semibold text-(--colour)">
            {initialOf(name)}
        </span>
    );
}

/** What the cast stands before: the Story's first place picture, or a flat wash of the front Character's colour. */
export function PlaceBehind({ placeUrl, colour, className }: { placeUrl: string | null; colour: string; className: string }) {
    const [failed, setFailed] = useState<string | null>(null);
    return (
        <div
            aria-hidden="true"
            data-place-behind={placeUrl && failed !== placeUrl ? 'picture' : 'wash'}
            className={`overflow-hidden bg-[color-mix(in_srgb,var(--colour)_26%,var(--surface-raised))] ${className}`}
            style={{ '--colour': colour } as CSSProperties}
        >
            {placeUrl && failed !== placeUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail
                <img src={placeUrl} alt="" draggable={false} className="size-full object-cover" onError={() => setFailed(placeUrl)} />
            )}
        </div>
    );
}
