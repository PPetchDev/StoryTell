import { useState } from 'react';

import { LockIcon, PinIcon } from '@/components/icons';
import { showsPicture } from '@/lib/map';

/**
 * A Place's thumbnail, or its pin: the pin shows when there is no URL and when the picture fails to
 * load (a broken picture never shows; the one error ends it, with no retry. Owner order 2026-12-19).
 * A new URL starts fresh.
 */
export function PictureOrPin({ url, pinSize }: { url: string | null; pinSize: number }) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    if (!showsPicture(url, failedUrl)) return <PinIcon size={pinSize} />;
    return <img src={url} alt="" draggable={false} className="size-full object-cover" loading="lazy" onError={() => setFailedUrl(url)} />;
}

/**
 * The 44px dot of a Place on a Map canvas: its picture, or a pin on a flat disc. `number` is the small
 * chip with the Place's order (Arrange only). The ring is the current Place (Map) or the selected one (Arrange).
 */
export function PlaceDot({ url, ringed, lifted, number, closed, name }: { url: string | null; ringed?: boolean; lifted?: boolean; number?: number; closed?: boolean; name?: string }) {
    if (closed) return <ClosedDot name={name ?? ''} size={44} />;
    const ring = ringed ? 'border-accent shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_30%,transparent)]' : 'border-field-line';
    return (
        <span
            className={`relative grid size-11 flex-none place-items-center rounded-full motion-safe:transition-transform ${lifted ? 'scale-110 shadow-lg' : ''}`}
            aria-hidden="true"
        >
            <span className={`grid size-full place-items-center overflow-hidden rounded-full border-2 bg-quiet-fill text-muted ${ring}`}>
                <PictureOrPin url={url} pinSize={20} />
            </span>
            {number !== undefined && (
                <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border border-field-line bg-surface text-xs leading-none font-bold text-text">
                    {number}
                </span>
            )}
        </span>
    );
}

/**
 * A Place the Chat has not reached: a dashed ring on a flat quiet disc, the Place's first letter in `faint`
 * (3.5:1 on the dark fill, 4.3:1 on the light one) and a 16px padlock. No picture, so nothing is given away.
 */
export function ClosedDot({ name, size }: { name: string; size: 44 | 56 | 40 }) {
    const box = size === 44 ? 'size-11' : size === 56 ? 'size-14' : 'size-10';
    const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '';
    return (
        <span className={`relative grid ${box} flex-none place-items-center`} aria-hidden="true" data-closed-dot="">
            <span className="grid size-full place-items-center rounded-full border-2 border-dashed border-field-line bg-quiet-fill text-md font-bold text-faint">{initial}</span>
            <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-surface text-faint">
                <LockIcon size={16} />
            </span>
        </span>
    );
}
