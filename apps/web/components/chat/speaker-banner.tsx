'use client';

import { CSSProperties, RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { MessageTabStop } from '@/components/chat/chat-classes';
import { useCastCharacter, useCharacterProfile } from '@/components/chat/character-profile';
import { DEFAULT_PORTRAIT_CROP, portraitPlacement } from '@/components/portrait/portrait-image';
import type { StageSprite } from '@/lib/chat';
import { Emotion, FaceEmotion, linePicture, outfitPicture, PictureSource, sizedSrc, stageSrc } from '@/lib/expressions';
import { cutoutPlacement, playerPicture, wholePlacement } from '@/lib/speaker-banner';
import { type PortraitCrop, referenceImageUrl } from '@/lib/story';

/**
 * One size for all of them (the owner, 2026-12-26): 240px on a phone, edge to edge, and 300px at `lg`,
 * the column wide. The room above the Place lets a hat or a pair of ears stand out over it (the owner,
 * 2026-12-25). The thread's text sits 20px (4px at `lg`) inside the edges. `--face` is the width the
 * Portrait's square is drawn at, and `--chin` the lowest a face may end (lib/speaker-banner.ts). `--wide` is its
 * own width, from the one box all Messages lie in (.ink-slopes): with a size container for each picture, the
 * browser took the styles of a long Chat hundreds of times over as it opened.
 */
const BANNER = [
    'relative h-(--tall) shrink-0 -mx-5 max-lg:overflow-x-clip lg:-mx-1',
    '[--room:calc(var(--tall)-var(--above))] [--tall:240px] [--above:28px] [--face:112px] [--head:4px] [--chin:190px] lg:[--tall:300px] lg:[--above:35px] lg:[--face:140px] lg:[--head:5px] lg:[--chin:237px]',
].join(' ');

/** Where in the picture someone stands. A Character keeps their side for the whole Chat; the middle is the player's. */
export type Side = 'right' | 'left' | 'middle';

/** The side of a Character, by their place in the cast: the first on the right, the second on the left, and so on. */
export const sideOf = (position: number): Side => (position % 2 === 1 ? 'left' : 'right');

/**
 * Each side's own: where the face is, and how far the four corners of the Place are drawn in (upper left and
 * right, foot right and left), so the slant takes no height.
 */
const SIDE: Record<Side, string> = {
    right: '[--middle:calc(var(--wide)*0.68)] [--widest:9999px] [--ul:0px] [--ur:12px] [--fr:10px] [--fl:0px]',
    left: '[--middle:calc(var(--wide)*0.32)] [--widest:9999px] [--ul:12px] [--ur:0px] [--fr:0px] [--fl:10px]',
    middle: '[--middle:calc(var(--wide)*0.5)] [--widest:440px] [--ul:12px] [--ur:0px] [--fr:10px] [--fl:0px] lg:[--widest:550px]',
};
const PLACE_AT: Record<Side, string> = { right: 'object-[25%_62%]', left: 'object-[80%_62%]', middle: 'object-[55%_62%]' };

const PLACE_SHAPE = '[clip-path:polygon(0_var(--ul),100%_var(--ur),100%_calc(100%_-_var(--fr)),0_calc(100%_-_var(--fl)))]';
const WHOLE_PLACE = `absolute inset-x-0 top-(--above) bottom-0 overflow-hidden ${PLACE_SHAPE}`;
/** The figure is cut at the foot alone, so a hat goes over the upper edge. */
const FIGURE = 'pointer-events-none absolute inset-0 overflow-hidden [clip-path:polygon(0_0,100%_0,100%_calc(100%_-_var(--fr)),0_calc(100%_-_var(--fl)))]';

/** The name on its brush stroke: 35px high, and 44 to a finger. */
const LABEL = 'ink-label absolute bottom-5 flex min-h-[35px] max-w-[62%] items-center py-[5px] font-sans text-base leading-normal font-semibold [--label-end:44px] [--label-start:12px] lg:max-w-[46%] lg:text-lg';
const LABEL_LEFT = `${LABEL} left-2.5 pr-10 pl-[17px] lg:left-3.5`;
/** Beside someone on the left: the stroke starts at the right. */
const LABEL_RIGHT = `${LABEL} right-2.5 pr-[17px] pl-10 before:-scale-x-100 lg:right-3.5`;

interface Layer {
    src: string;
    style?: CSSProperties;
    /** The shape it is cut to, a box of its own around it; none lies in the box it is put in. */
    shape?: string;
}

/**
 * Pictures this page has already shown. The reply being written becomes the stored one as a new
 * element, and a picture seen a moment ago must not fade in again there.
 */
const seen = new Set<string>();

/** How long a picture that has been replaced stays while it fades: `duration-base` and a little more. */
const LEAVE_MS = 300;

/** Whether any of it is on the screen now. */
function onScreen(element: Element): boolean {
    const { top, bottom } = element.getBoundingClientRect();
    return bottom > 0 && top < window.innerHeight;
}

/**
 * One picture, see-through until it has loaded. Decorative, and never in the way of a finger. `fades`: its
 * coming and going is on the screen. One that nobody sees come has no transition: while a long Chat
 * scrolls some arrive all the time, and each fade was a layer of its own and held the frames up.
 */
function PictureLayer({ layer, className, data, visible, fades, onReady }: { layer: Layer; className: string; data: string; visible: boolean; fades: boolean; onReady(image: Element): void }) {
    const image = useRef<HTMLImageElement>(null);
    const [known] = useState(() => seen.has(layer.src));
    // One that was loaded before this element had its handler fires no load event.
    useEffect(() => {
        const current = image.current;
        if (!visible && current?.complete && current.naturalWidth > 0) onReady(current);
        // Asked again when a picture on its way out is wanted back.
    }, [visible, onReady]);
    const picture = (
        // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder
        <img
            ref={image}
            className={`pointer-events-none absolute max-w-none select-none ${fades ? 'motion-safe:transition-opacity motion-safe:duration-base' : ''} ${visible ? 'opacity-100' : 'opacity-0'} ${className}`}
            style={layer.style}
            src={layer.src}
            alt=""
            decoding={known ? 'sync' : 'async'}
            draggable={false}
            data-banner-picture={data}
            data-shown={visible ? 'true' : 'false'}
            onLoad={(event) => onReady(event.currentTarget)}
        />
    );
    return layer.shape ? <div className={layer.shape}>{picture}</div> : picture;
}

/**
 * A picture that changes without a gap: the one on show stays until the next has loaded, then they
 * cross-fade (at once with reduced motion). One that fails to load leaves what was there.
 */
function Pictures({
    wanted,
    className,
    data,
    near = true,
    atOnce = false,
}: {
    wanted: Layer | null;
    className: string;
    data: string;
    /** Close enough to the view to be fetched (`useNear`). */
    near?: boolean;
    /** The first one does not fade in: a long Chat has hundreds of round pictures. */
    atOnce?: boolean;
}) {
    const [shown, setShown] = useState<Layer | null>(() => (wanted && (atOnce || seen.has(wanted.src)) ? wanted : null));
    const [leaving, setLeaving] = useState<Layer | null>(null);
    const [fades, setFades] = useState(true);
    if (!wanted && shown) {
        setLeaving(shown);
        setShown(null);
    }
    // Shown elsewhere since this one was laid out: nothing to wait for.
    if (near && wanted && !shown && !leaving && seen.has(wanted.src)) setShown(wanted);
    useEffect(() => {
        if (!leaving) return;
        const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
        return () => clearTimeout(timer);
    }, [leaving]);

    const ready = (image: Element) => {
        if (!wanted || wanted.src === shown?.src) return;
        seen.add(wanted.src);
        setFades(onScreen(image));
        setLeaving(shown);
        setShown(wanted);
    };
    // In order, oldest first, each picture once: the same element goes from waiting to shown to leaving.
    const layers = new Map<string, Layer>();
    for (const layer of [leaving, shown, near || shown ? wanted : null]) if (layer) layers.set(layer.src, layer);
    return [...layers.values()].map((layer) => (
        <PictureLayer key={layer.src} layer={layer} className={className} data={data} visible={layer.src === shown?.src} fades={fades} onReady={layer.src === wanted?.src ? ready : ignore} />
    ));
}

const ignore = () => {};

/** How far outside the view pictures are drawn and fetched: about two screens. */
const NEAR_PX = 1500;

/** One watch for each thread, whatever the number of its Messages. */
const watches = new WeakMap<Element, { observer: IntersectionObserver; tell: Map<Element, () => void> }>();

function watchNear(thread: Element, element: Element, tell: () => void): () => void {
    let watch = watches.get(thread);
    if (!watch) {
        const told = new Map<Element, () => void>();
        const observer = new IntersectionObserver((entries) => entries.forEach((entry) => entry.isIntersecting && told.get(entry.target)?.()), { root: thread, rootMargin: `${NEAR_PX}px 0px` });
        watch = { observer, tell: told };
        watches.set(thread, watch);
    }
    const { observer, tell: told } = watch;
    told.set(element, tell);
    observer.observe(element);
    return () => {
        told.delete(element);
        observer.unobserve(element);
    };
}

/** The threads that are on the page: a Message that comes now is one just sent or written, or shown anew. */
const open = new WeakSet<Element>();

/**
 * Once a thread stands where it opens, and still before the first paint: the pictures of the Messages near
 * the view, so none is seen without. The watch takes the others as they come nearer.
 */
export function openThread(thread: Element) {
    const view = thread.getBoundingClientRect();
    for (const [element, tell] of watches.get(thread)?.tell ?? []) {
        const { top, bottom } = element.getBoundingClientRect();
        if (bottom > view.top - NEAR_PX && top < view.bottom + NEAR_PX) tell();
    }
    open.add(thread);
}

/**
 * Whether a Message is, or has been, near the thread's view, which is when its pictures are drawn and
 * fetched. Far from it a picture is its box alone, as high as ever: a long Chat has hundreds, and drawing
 * them all held its opening up. With the browser's own (`loading="lazy"`) every picture of a long Chat is
 * looked at in every frame of a scroll.
 */
export function useNear(reply: RefObject<HTMLElement | null>, on: boolean): boolean {
    const [near, setNear] = useState(false);
    useLayoutEffect(() => {
        const element = reply.current;
        const thread = element?.closest('[data-thread]');
        if (!on || near || !element || !thread) return;
        if (open.has(thread)) {
            setNear(true);
            return;
        }
        return watchNear(thread, element, () => setNear(true));
    }, [reply, on, near]);
    return near;
}

/** The round picture beside a line, 36px: a new feeling fades in over the one before, and takes no other room. */
export function RoundFace({ src, crop }: { src: string; crop: PortraitCrop | null }) {
    return (
        <span className="relative block size-9 shrink-0 overflow-hidden rounded-full bg-surface-raised" aria-hidden="true">
            <Pictures wanted={{ src: sizedSrc(src, 640), style: portraitPlacement(crop ?? DEFAULT_PORTRAIT_CROP) }} className="h-auto" data="face" atOnce />
        </span>
    );
}

/** Which way a side's two lines lean: down to the right, or up. By how much is worked out once for the thread (styles/ink.css, .ink-slopes). */
const LEANS: Record<Side, { edge: 1 | -1; foot: 1 | -1 }> = { right: { edge: 1, foot: -1 }, left: { edge: -1, foot: 1 }, middle: { edge: -1, foot: -1 } };

/** A pen line from side to side of a picture, 5px past both. */
function SlopedLine({ rise, lean, top }: { rise: 'edge' | 'foot'; lean: 1 | -1; top: string }) {
    return <span aria-hidden="true" className="ink-line" style={{ left: 0, top, width: `calc(var(--${rise}-length) + 10px)`, transform: `rotate(calc(var(--${rise}-tilt) * ${lean})) translateX(-5px)` }} />;
}

interface BannerProps {
    side: Side;
    /** The colour of the two lines. */
    colour: string;
    /** On the label; null for none. */
    name: string | null;
    /** What a tap on the label opens. */
    onOpen?: (() => void) | null;
    /** The picture to draw, and the face's square in it. */
    picture: { whole: string | null; cutout: boolean };
    crop: PortraitCrop | null;
    placePicturePath: string | null;
    near: boolean;
}

/**
 * The picture above a line: a figure standing in the place they are, a pen line in their colour along the
 * upper edge and the foot. A tap anywhere but on the label is a tap on the Message. Nothing here but the
 * picture itself depends on a feeling, and the height never changes, so nothing moves when one arrives. Far from
 * the view there is only the box (useNear).
 */
function Banner({ side, colour, name, onOpen, picture, crop, placePicturePath, near, ...data }: BannerProps & { [data: `data-${string}`]: string | number | undefined }) {
    const tabStop = useContext(MessageTabStop);
    const box = { className: `${BANNER} isolate ${SIDE[side]}`, style: { '--line-ink': colour } as CSSProperties, ...data };
    if (!near) return <div {...box} />;
    const { whole, cutout } = picture;
    const square = crop ?? DEFAULT_PORTRAIT_CROP;
    const layer = whole ? { src: sizedSrc(whole, 1280), ...(cutout ? { style: cutoutPlacement(square), shape: FIGURE } : { style: wholePlacement(square), shape: `${WHOLE_PLACE} -z-1` }) } : null;
    const place = placePicturePath && (cutout || !whole) ? { src: stageSrc(referenceImageUrl(placePicturePath), true) } : null;
    const label = side === 'left' ? LABEL_RIGHT : LABEL_LEFT;
    const words = <span className="truncate">{name}</span>;
    return (
        <div {...box}>
            <div className={`${WHOLE_PLACE} -z-2 bg-surface-raised`}>
                <Pictures wanted={place} className={`inset-0 size-full object-cover ${PLACE_AT[side]}`} data="place" near={near} />
            </div>
            <SlopedLine rise="edge" lean={LEANS[side].edge} top="calc(var(--above) + var(--ul))" />
            {/* A cut-out over the upper line; one with its own background fills the Place's shape, under it. */}
            <Pictures wanted={layer} className="h-auto object-cover object-top" data="figure" near={near} />
            <SlopedLine rise="foot" lean={LEANS[side].foot} top="calc(var(--tall) - var(--fl))" />
            {name === null ? null : onOpen ? (
                <button type="button" className={`bare-button press focus-ring after:absolute after:inset-x-0 after:-inset-y-[5px] after:content-[''] ${label}`} aria-label={`Profile of ${name}`} tabIndex={tabStop ? undefined : -1} onClick={onOpen} data-name-plate="">
                    {words}
                </button>
            ) : (
                <div className={label} data-name-plate="">
                    {words}
                </div>
            )}
        </div>
    );
}

/**
 * The picture above a Character's line: them, in the feeling of that line and the clothes they wear. At
 * their first line in a reply it has their name on a label that opens their profile; where they show a new
 * feeling later in it, the picture alone. The feeling is seen, never named (the owner, 2026-12-25).
 */
export function SpeakerBanner({
    again = false,
    characterId,
    name,
    emotion,
    colour,
    side,
    placePicturePath,
    sprites,
    near,
}: {
    /** A new feeling later in the reply: no label, since the name starts the line right under it. */
    again?: boolean;
    characterId: number;
    name: string;
    emotion: Emotion | null;
    colour: string;
    side: Side;
    /** The place at that Message; null for none, where a plain ground stands behind them. */
    placePicturePath: string | null;
    /** The outfit the Chat has them in at that Message, where one is drawn. */
    sprites: StageSprite[] | undefined;
    /** The reply is near the view. */
    near: boolean;
}) {
    const character = useCastCharacter(characterId);
    const openProfile = useCharacterProfile(characterId);
    const line = linePicture(character, emotion);
    const outfit = outfitPicture(sprites, emotion);
    // The square of the round picture beside the line, so a face that is right there is right here.
    const crop = outfit || line.round.kind === 'initial' ? (character?.portraitCrop ?? null) : line.round.crop;
    return (
        <Banner
            side={side}
            colour={colour}
            name={again ? null : name}
            onOpen={openProfile}
            picture={outfit ?? line}
            crop={crop}
            placePicturePath={placePicturePath}
            near={near}
            {...{ [again ? 'data-new-face' : 'data-banner']: characterId }}
            data-feeling={emotion ?? undefined}
        />
    );
}

/** The picture above a Message of the player's: them, in the middle, in the face of that Message, in the same place. */
export function PlayerBanner({ source, face, name, colour, placePicturePath, near }: { source: PictureSource; face: FaceEmotion | null; name: string; colour: string; placePicturePath: string | null; near: boolean }) {
    const line = playerPicture(source, face);
    return (
        <Banner
            side="middle"
            colour={colour}
            name={name}
            picture={line}
            crop={line.round.kind === 'initial' ? source.portraitCrop : line.round.crop}
            placePicturePath={placePicturePath}
            near={near}
            data-player-banner=""
            data-feeling={face ?? undefined}
        />
    );
}
