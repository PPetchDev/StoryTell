import { CSSProperties } from 'react';

import type { Portrait } from '@/lib/character-colour';
import type { PortraitCrop } from '@/lib/story';


/**
 * The square shown until the author picks one: near the top middle, where a full-body
 * Reference image (as the Reference image prompt draws them) keeps the face.
 */
export const DEFAULT_PORTRAIT_CROP = { x: 0.3, y: 0.03, size: 0.4 } as const;

/**
 * Where the whole image lies in a square frame, so that the crop fills it. The crop is in fractions of
 * the image's width, so the image is 1/size frames wide, and its offsets are x/size and y/size
 * frames (top % reads the frame's height).
 */
export function portraitPlacement(crop: PortraitCrop): CSSProperties {
    return {
        width: `${100 / crop.size}%`,
        left: `${(-crop.x / crop.size) * 100}%`,
        top: `${(-crop.y / crop.size) * 100}%`,
    };
}

/**
 * A Character's Portrait in a round frame (CONTEXT: "Portrait"): the chosen square of their
 * Reference image, or, with none chosen, DEFAULT_PORTRAIT_CROP. The frame's size comes from
 * the parent through `className`. A cut-out stands on its `fill`; a ring in that same colour then
 * keeps a gap from it, or the two would read as one disc.
 */
export function PortraitImage({
    portrait,
    className,
    alt,
    imageData,
    ring,
}: {
    portrait: Portrait;
    className?: string;
    /** Names the picture for assistive tech; without it the picture is hidden from them. */
    alt?: string;
    /** A data attribute for the image itself, which tests read (`data-persona-picture`). */
    imageData?: string;
    /** The colour of a ring round it, 2.5px inside its size. */
    ring?: string;
}) {
    const { src, fill } = portrait;
    const placed = portraitPlacement(portrait.crop ?? DEFAULT_PORTRAIT_CROP);
    const picture = (
        // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder
        <img className="absolute h-auto max-w-none" src={src} alt={alt ?? ''} style={placed} draggable={false} {...(imageData ? { [`data-${imageData}`]: '' } : {})} />
    );
    if (fill && ring) {
        return (
            <span className={['block rounded-full p-0.5', className].filter(Boolean).join(' ')} style={{ border: `2.5px solid ${ring}` }} aria-hidden={alt ? undefined : true}>
                <span className="relative block size-full overflow-hidden rounded-full" style={{ background: fill }}>
                    {picture}
                </span>
            </span>
        );
    }
    return (
        <span className={['relative block overflow-hidden rounded-full bg-surface-raised', className].filter(Boolean).join(' ')} style={ring ? { border: `2.5px solid ${ring}` } : fill ? { background: fill } : undefined} aria-hidden={alt ? undefined : true}>
            {/* The whole image, scaled and shifted so the square fills the frame. */}
            {picture}
        </span>
    );
}
