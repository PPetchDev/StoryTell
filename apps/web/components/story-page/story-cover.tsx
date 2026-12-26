'use client';

import { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react';

import { InkLine } from '@/components/ink/ink';
import { coverGradient, coverPosition } from '@/lib/home';
import { referenceImageUrl, type StoryCover } from '@/lib/story';
import { largeCoverUrl, mayMove } from '@/lib/story-page';
import { useReducedMotion } from '@/lib/use-reduced-motion';

/**
 * A Cover is never wider than this on a phone or a tablet; beside it, its Story's gradient. On a phone
 * whose whole screen is under 700px high it is cut to 56% of what the page has, or its title would not
 * be seen (.scratch/ink-look/spec.md). The device's height, not the window's: that one changes when the
 * browser's bar goes, and the page would jump.
 */
const FRAME = 'relative mx-auto w-full max-w-[480px] overflow-hidden max-lg:[@media(max-device-height:699px)]:max-h-[56svh]';

/**
 * The Cover's place on the page, in its Story's gradient: below 1024px its lower edge rises to the right, with
 * a line along it. A screen wider than the Cover has `behind` at both sides of it.
 */
export function CoverFrame({ storyId, shape, behind, children }: { storyId: number; shape: number; behind?: ReactNode; children?: ReactNode }) {
    return (
        <div className="relative [container-type:inline-size] [--dy:-22px] max-lg:overflow-x-clip lg:[--dy:0px]">
            <div className="relative overflow-hidden max-lg:[clip-path:polygon(0_0,100%_0,100%_calc(100%-22px),0_100%)]" style={{ background: coverGradient(storyId) }} data-story-cover="">
                {behind}
                <div className={FRAME} style={{ aspectRatio: shape }} suppressHydrationWarning>
                    {children}
                </div>
            </div>
            <InkLine from={['0px', '100%']} to={['100cqw', '100%']} over="7px" style={{ '--dy': 'inherit' } as CSSProperties} />
        </div>
    );
}

/**
 * The Story page's Cover (brief step 3, section 3; the slant: 2026-12-26-ink-step-1, section 6): whole, in its own shape, over the Story's
 * gradient, which has the final height from the first paint. Decorative: the title under it says
 * the Story's name, which the app cannot know to be painted in the picture.
 */
export function StoryPageCover({ storyId, cover, shape }: { storyId: number; cover: StoryCover | null; shape: number }) {
    return (
        <CoverFrame storyId={storyId} shape={shape} behind={cover && <CoverBehind cover={cover} />}>
            {cover && <CoverImage key={cover.imagePath} cover={cover} />}
        </CoverFrame>
    );
}

/** The same Cover, soft and dark, over the whole width of a tablet; the smallest there is, since it is blurred. No other screen asks for it. A moving one is left out with reduced motion. */
function CoverBehind({ cover }: { cover: StoryCover }) {
    return (
        <span
            aria-hidden="true"
            className={`absolute inset-0 hidden scale-110 bg-(image:--cover) bg-cover blur-[24px] brightness-[0.6] min-[640px]:max-lg:block ${mayMove(cover.imagePath) ? 'motion-reduce:invisible' : ''}`}
            style={{ '--cover': `url("${referenceImageUrl(cover.imagePath)}?w=320")`, backgroundPosition: coverPosition(cover.focus) } as CSSProperties}
        />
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
