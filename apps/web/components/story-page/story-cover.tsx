'use client';

import { useEffect, useRef, useState } from 'react';

import { coverGradient, coverPosition } from '@/lib/home';
import type { StoryCover } from '@/lib/story';
import { largeCoverUrl, mayMove } from '@/lib/story-page';
import { useReducedMotion } from '@/lib/use-reduced-motion';

/** A Cover is never wider than this on a phone or a tablet; beside it, its Story's gradient. */
const FRAME = 'relative mx-auto w-full max-w-[480px] overflow-hidden';

/**
 * The Story page's Cover (brief step 3, section 3): whole, in its own shape, over the Story's
 * gradient, which has the final height from the first paint. Decorative: the title under it says
 * the Story's name, which the app cannot know to be painted in the picture.
 */
export function StoryPageCover({ storyId, cover, shape }: { storyId: number; cover: StoryCover | null; shape: number }) {
    return (
        <div className="overflow-hidden lg:rounded-xl" style={{ background: coverGradient(storyId) }} data-story-cover="">
            <div className={FRAME} style={{ aspectRatio: shape }}>
                {cover && <CoverImage key={cover.imagePath} cover={cover} />}
            </div>
        </div>
    );
}

function CoverImage({ cover }: { cover: StoryCover }) {
    const reduced = useReducedMotion();
    const [failed, setFailed] = useState(false);
    const src = largeCoverUrl(cover.imagePath);
    const style = { objectPosition: coverPosition(cover.focus) };
    if (failed) return null;
    if (reduced && mayMove(cover.imagePath)) return <StillCover src={src} style={style} />;
    // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail
    return <img src={src} alt="" className="absolute inset-0 size-full object-cover" style={style} onError={() => setFailed(true)} />;
}

/** The first frame of a picture that may move, for a device that asks for less motion. */
function StillCover({ src, style }: { src: string; style: { objectPosition: string } }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const picture = new Image();
        picture.onload = () => {
            const node = canvas.current;
            if (!node) return;
            node.width = picture.naturalWidth;
            node.height = picture.naturalHeight;
            node.getContext('2d')?.drawImage(picture, 0, 0);
        };
        picture.src = src;
        return () => {
            picture.onload = null;
        };
    }, [src]);
    return <canvas ref={canvas} aria-hidden="true" data-still-cover="" className="absolute inset-0 size-full object-cover" style={style} />;
}
