'use client';

import { CSSProperties, useEffect, useRef, useState } from 'react';

import { askForMoving, savesData } from '@/lib/moving-covers';
import { mayMove, movingCoverUrl } from '@/lib/story-page';
import { useReducedMotion } from '@/lib/use-reduced-motion';

const FILL = 'absolute inset-0 size-full object-cover';

/**
 * The moving copy of a Cover, laid over its still (.scratch/speed/issues/03-covers-on-home.md). It begins
 * with the very picture under it, so nothing jumps or flashes as it starts. Nothing with reduced motion
 * or data saving, for a Cover that cannot move, or while it is off the screen.
 */
export function MovingCover({ imagePath, large = false, style }: { imagePath: string; large?: boolean; style?: CSSProperties }) {
    const reduced = useReducedMotion();
    if (reduced || !mayMove(imagePath)) return null;
    return <Moving key={imagePath} imagePath={imagePath} large={large} style={style} />;
}

function Moving({ imagePath, large, style }: { imagePath: string; large: boolean; style?: CSSProperties }) {
    const place = useRef<HTMLSpanElement>(null);
    const [url, setUrl] = useState<string | null>(null);
    const [seen, setSeen] = useState(false);

    useEffect(() => {
        const node = place.current;
        if (!node || savesData()) return;
        let made: string | null = null;
        const turn = askForMoving(movingCoverUrl(imagePath, large || window.devicePixelRatio > 1 ? 640 : 320), (come) => {
            made = come;
            setUrl(come);
        });
        const watch = new IntersectionObserver(([entry]) => {
            setSeen(entry.isIntersecting);
            turn.seen(entry.isIntersecting);
        });
        watch.observe(node);
        return () => {
            watch.disconnect();
            turn.leave();
            if (made) URL.revokeObjectURL(made);
        };
    }, [imagePath, large]);

    return (
        <span ref={place} className="absolute inset-0" data-moving={url && seen ? 'yes' : 'no'}>
            {/* eslint-disable-next-line @next/next/no-img-element -- an object URL of a thumbnail the API made */}
            {url && seen && <img src={url} alt="" className={FILL} style={style} />}
        </span>
    );
}
