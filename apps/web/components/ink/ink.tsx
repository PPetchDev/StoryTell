import { CSSProperties, ReactNode } from 'react';

import type { Piece } from '@/lib/signature';

/** A corner as CSS lengths from the box's upper left one. */
type Point = readonly [x: string, y: string];

interface InkLineProps {
    from: Point;
    to: Point;
    /** How far it runs past both ends; 9px without it. */
    over?: string;
    className?: string;
    style?: CSSProperties;
}

/** A line drawn with a pen (styles/ink.css, .ink-line), in the colour of --line-ink. Decorative. */
export function InkLine({ from, to, over, className = '', style }: InkLineProps) {
    const ends = { '--x1': from[0], '--y1': from[1], '--x2': to[0], '--y2': to[1], ...(over && { '--over': over }) };
    return <span aria-hidden="true" className={`ink-line ${className}`} style={{ ...ends, ...style } as CSSProperties} />;
}

/** How far each corner of a slanted picture is drawn in, as CSS lengths. */
export interface Slant {
    /** From the left edge. */
    topLeftX?: string;
    topLeftY?: string;
    topRightY?: string;
    /** From the right edge. */
    bottomRightX?: string;
    bottomRightY?: string;
    bottomLeftY?: string;
}

const O = '0px';

/** The four corners, clockwise from the upper left, in the units of a size container. */
function cornersOf(slant: Slant): readonly [Point, Point, Point, Point] {
    return [
        [slant.topLeftX ?? O, slant.topLeftY ?? O],
        ['100cqw', slant.topRightY ?? O],
        [`calc(100cqw - ${slant.bottomRightX ?? O})`, `calc(100cqh - ${slant.bottomRightY ?? O})`],
        [O, `calc(100cqh - ${slant.bottomLeftY ?? O})`],
    ];
}

interface SlantedProps {
    slant: Slant;
    /** The line's colour; the theme's ink without it. */
    ink?: string;
    over?: string;
    /** The box: its size, and `relative` or `absolute`. It never takes its size from what is in it. */
    className: string;
    /** The picture, which fills the box and is cut along the slant. */
    children: ReactNode;
    /** Over the picture and the line behind it, under the other three: figures who stand out of the picture. */
    before?: ReactNode;
}

/** A picture cut along a slant, with a pen line at each of its four edges, from corner to corner. */
export function SlantedPicture({ slant, ink, over, className, children, before }: SlantedProps) {
    const [topLeft, topRight, bottomRight, bottomLeft] = cornersOf(slant);
    const clip = [topLeft, topRight, bottomRight, bottomLeft].map((point) => point.join(' ')).join(', ');
    return (
        <span className={`block [container-type:size] ${className}`} style={ink ? ({ '--line-ink': ink } as CSSProperties) : undefined}>
            {/* The corners are lengths of the box around, so the cut is on an element inside it. A cut alone still lets a picture larger than it widen the page. */}
            <span className="absolute inset-0 block overflow-hidden" style={{ clipPath: `polygon(${clip})` }}>
                {children}
            </span>
            <InkLine from={topLeft} to={topRight} over={over} />
            {before}
            <InkLine from={topRight} to={bottomRight} over={over} />
            <InkLine from={bottomLeft} to={bottomRight} over={over} />
            <InkLine from={topLeft} to={bottomLeft} over={over} />
        </span>
    );
}

/** A Signature's piece at an upper corner of what it holds; drawn for the left one, and mirrored at the right. */
export function PieceDrawing({ piece, side = 'left' }: { piece: Piece; side?: 'left' | 'right' }) {
    return (
        // eslint-disable-next-line @next/next/no-img-element -- a small drawing of the app's own
        <img
            src={piece.src}
            alt=""
            width={piece.width}
            height={piece.height}
            draggable={false}
            className={`pointer-events-none absolute z-2 max-w-none ${side === 'right' ? '-scale-x-100' : ''}`}
            style={{ [side]: piece.left, top: piece.top }}
            data-piece-drawn=""
        />
    );
}

/** What is drawn on a balloon beside its paper: the tail to who speaks, and their piece at the corner away from them. */
export function BalloonParts({ tail = '', piece, side }: { tail?: string; piece: Piece | null; side?: 'left' | 'right' }) {
    return (
        <>
            <span aria-hidden="true" className={`balloon-tail ${tail}`} />
            {piece && <PieceDrawing piece={piece} side={side} />}
        </>
    );
}

interface BalloonProps {
    /** The speaker's colour, a token. */
    colour: string;
    piece: Piece | null;
    /** The tail's place and turn, where it is not the usual one above. */
    tail?: string;
    /** The paper's own classes: its padding, where it is not the usual one. */
    words?: string;
    className?: string;
    children: ReactNode;
}

/**
 * A Character's words on light paper, in both themes (brief 2026-12-26-ink-step-1-home-story, section
 * 4). Everything in it takes the light theme's values; --speaker is the speaker's colour among them.
 */
export function PaperBalloon({ colour, piece, tail, words = '', className = '', children }: BalloonProps) {
    return (
        <span className={`block ${className}`} style={{ '--speaker-on-page': colour } as CSSProperties}>
            <span
                className={`on-paper balloon [--balloon-ink:color-mix(in_srgb,var(--speaker-on-page)_40%,var(--speaker))] ${words}`}
                data-piece={piece ? 'left' : undefined}
                style={{ '--speaker': colour, paddingLeft: piece?.deep ? 30 : undefined } as CSSProperties}
            >
                <BalloonParts tail={tail} piece={piece} />
                {children}
            </span>
        </span>
    );
}
