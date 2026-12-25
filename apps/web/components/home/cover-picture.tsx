'use client';

import { ReactNode, useState } from 'react';

import { coverGradient, coverPosition } from '@/lib/home';
import { keepCoverShape } from '@/lib/cover-shape';
import { StorySummary } from '@/lib/story';
import { largeCoverUrl } from '@/lib/story-page';

interface CoverPictureProps {
    story: Pick<StorySummary, 'id' | 'coverImagePath' | 'coverFocus'>;
    /** The picture of Home's large Continue: as sharp as the Story page's, and loaded at once. */
    large?: boolean;
    /** Size and shape: the box the picture fills. */
    className: string;
    /** Laid over the picture (the Draft badge). */
    children?: ReactNode;
}

/**
 * A Story's Cover on Home (audit H34): the Story's gradient, with the WebP thumbnail of the chosen
 * picture over it as a lazy `<img>`, so a card has its colours at once, a card below the fold
 * loads its picture only when it comes near, and a picture that fails leaves the gradient.
 * 320px wide, 640 on a dense screen. Decorative: the card says the title. Its shape is kept for the
 * Story page, which opens at its Cover's own height.
 */
export function CoverPicture({ story, large = false, className, children }: CoverPictureProps) {
    const base = story.coverImagePath ? `/api/images/${story.coverImagePath}` : null;
    // The path that failed to load, so a new Cover gets its own try.
    const [failed, setFailed] = useState<string | null>(null);
    return (
        <span className={`relative block overflow-hidden ${className}`} style={{ background: coverGradient(story.id) }}>
            {base && failed !== base && (
                // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail
                <img
                    className="absolute inset-0 size-full object-cover"
                    src={large ? largeCoverUrl(story.coverImagePath!) : `${base}?w=320`}
                    srcSet={large ? undefined : `${base}?w=320 1x, ${base}?w=640 2x`}
                    alt=""
                    loading={large ? 'eager' : 'lazy'}
                    decoding="async"
                    style={{ objectPosition: coverPosition(story.coverFocus) }}
                    onLoad={(event) => keepCoverShape(story.id, story.coverImagePath, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
                    onError={() => setFailed(base)}
                />
            )}
            {children}
        </span>
    );
}
