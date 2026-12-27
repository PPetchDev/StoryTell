'use client';

import { ReactNode, useState } from 'react';

import { coverGradient, coverPosition } from '@/lib/home';
import { keepCoverShape } from '@/lib/cover-shape';
import { StorySummary } from '@/lib/story';
import { MovingCover } from '@/components/moving-cover';
import { largeCoverUrl, stillCoverUrl } from '@/lib/story-page';

interface CoverPictureProps {
    story: Pick<StorySummary, 'id' | 'coverImagePath' | 'coverFocus'>;
    /** The picture of Home's large Continue: as sharp as the Story page's, and loaded at once. */
    large?: boolean;
    /** Moves once the page is quiet, if it is a moving Cover. */
    moves?: boolean;
    /** Size and shape: the box the picture fills. */
    className: string;
    /** Laid over the picture (the Draft badge). */
    children?: ReactNode;
}

/**
 * A Story's Cover on Home (audit H34): the Story's gradient, with the WebP thumbnail of the chosen
 * picture over it as a lazy `<img>`, so a card has its colours at once, a card below the fold
 * loads its picture only when it comes near, and a picture that fails leaves the gradient.
 * 320px wide, 640 on a dense screen. A moving Cover shows its first frame, and moves later (`moves`). Decorative: the card says the title. Its shape is kept for the
 * Story page, which opens at its Cover's own height.
 */
export function CoverPicture({ story, large = false, moves = false, className, children }: CoverPictureProps) {
    const path = story.coverImagePath;
    const place = { objectPosition: coverPosition(story.coverFocus) };
    // The path that failed to load, so a new Cover gets its own try.
    const [failed, setFailed] = useState<string | null>(null);
    return (
        <span className={`relative block overflow-hidden ${className}`} style={{ background: coverGradient(story.id) }}>
            {path && failed !== path && (
                // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail
                <img
                    className="absolute inset-0 size-full object-cover"
                    src={large ? largeCoverUrl(path) : stillCoverUrl(path, 320)}
                    srcSet={large ? undefined : `${stillCoverUrl(path, 320)} 1x, ${stillCoverUrl(path, 640)} 2x`}
                    alt=""
                    loading={large ? 'eager' : 'lazy'}
                    decoding="async"
                    style={place}
                    onLoad={(event) => keepCoverShape(story.id, path, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
                    onError={() => setFailed(path)}
                />
            )}
            {path && moves && failed !== path && <MovingCover imagePath={path} large={large} style={place} />}
            {children}
        </span>
    );
}
