import { ReactNode } from 'react';

import { ClosedDot, PictureOrPin } from '@/components/map/place-dot';

/** The 56px disc of a Place: its picture, or a flat disc with a pin (also when the picture fails to load). `met` draws the dashed edge. */
export function PlaceDisc({ url, current, met, size = 56 }: { url: string | null; current?: boolean; met?: boolean; size?: 56 | 40 }) {
    const edge = current
        ? `border-[3px] ${met ? 'border-dashed' : ''} border-accent shadow-[0_0_0_6px_color-mix(in_srgb,var(--accent)_30%,transparent)]`
        : met
          ? 'border-2 border-dashed border-field-line'
          : 'border-2 border-line';
    return (
        <span
            className={`grid flex-none place-items-center overflow-hidden rounded-full bg-surface text-muted ${edge} ${size === 56 ? 'size-14' : 'size-10'}`}
            aria-hidden="true"
        >
            <PictureOrPin url={url} pinSize={size === 56 ? 24 : 18} />
        </span>
    );
}

export interface PlaceCellProps {
    name: string;
    url: string | null;
    /** What is said of the Place where the story is; null for the others. */
    current: string | null;
    met?: boolean;
    /** Not visited yet: the closed look, no room to open (open-places amendment). */
    closed?: boolean;
    onOpen(): void;
    /** What stands under the Place: the Characters here, or the line that says nobody is. */
    children?: ReactNode;
}

/**
 * One Place on the Map: the whole cell is the button (44px or more), the Characters under it are
 * their own buttons. The current one spans both columns of its row, so the badges fit.
 */
export function PlaceCell({ name, url, current, met, closed, onOpen, children }: PlaceCellProps) {
    const label = closed ? `${name}. Not visited yet.` : [name, met ? 'Met on the way' : null, current].filter((one) => one !== null).join('. ') + (met || current ? '.' : '');
    return (
        <li className={`flex min-w-0 flex-col items-center gap-2 ${current ? 'col-span-2 max-md:mt-0' : 'max-md:even:mt-3 md:max-lg:[&:nth-child(3n+2)]:mt-3 lg:[&:nth-child(4n+2)]:mt-3'}`}>
            <button
                type="button"
                className="bare-button press focus-ring flex min-h-11 w-full min-w-24 cursor-pointer flex-col items-center gap-1.5 rounded-md px-1 py-1 text-text"
                aria-label={label}
                aria-disabled={closed ? true : undefined}
                onClick={onOpen}
            >
                {closed ? <ClosedDot name={name} size={56} /> : <PlaceDisc url={url} current={current !== null} met={met} />}
                <span className="line-clamp-2 max-w-full text-center text-sm leading-snug [overflow-wrap:anywhere]" title={name}>
                    {name}
                </span>
                {closed && <span className="text-xs font-bold text-faint">Not visited yet</span>}
                {met && <span className="text-xs font-bold text-muted">Met on the way</span>}
                {current && <span className="text-xs font-bold text-center text-rewrite-text [overflow-wrap:anywhere]">{current}</span>}
            </button>
            {children}
        </li>
    );
}
