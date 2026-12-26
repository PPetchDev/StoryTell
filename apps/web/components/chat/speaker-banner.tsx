'use client';

import { CSSProperties, RefObject, useContext, useEffect, useRef, useState } from 'react';

import { MessageTabStop } from '@/components/chat/chat-classes';
import { useCastCharacter, useCharacterProfile } from '@/components/chat/character-profile';
import { DEFAULT_PORTRAIT_CROP, portraitPlacement } from '@/components/portrait/portrait-image';
import type { StageSprite } from '@/lib/chat';
import { Emotion, linePicture, outfitPicture, sizedSrc, stageSrc } from '@/lib/expressions';
import { cutoutPlacement, wholePlacement } from '@/lib/speaker-banner';
import { type PortraitCrop, referenceImageUrl } from '@/lib/story';

const BANNER = 'relative h-(--tall) shrink-0 overflow-hidden -mx-5 lg:-mx-1 lg:rounded-t-xl [container-type:inline-size]';

/**
 * The two sizes, both fixed. Large, at a first line: 196px on a phone, edge to edge, and 245px at
 * `lg`, the column wide. Small, at a new feeling: 148px and 185px. Both have the same room above the
 * place, so a hat or a pair of ears stands out over it (the owner likes that better, 2026-12-25). The
 * thread's text sits 20px (4px at `lg`) inside the edges. `--face` is the width the Portrait's square
 * is drawn at (lib/speaker-banner.ts).
 */
const SIZE = {
    large: '[--tall:196px] [--above:28px] [--face:112px] [--head:4px] [--chin:150px] lg:[--tall:245px] lg:[--above:35px] lg:[--face:140px] lg:[--head:5px] lg:[--chin:187px]',
    small: '[--tall:148px] [--above:28px] [--face:104px] [--head:4px] [--chin:142px] lg:[--tall:185px] lg:[--above:35px] lg:[--face:130px] lg:[--head:5px] lg:[--chin:177px]',
};

/** The name plate: at least 44px tall, growing upward from the banner's foot. */
const PLATE = 'absolute bottom-3.5 left-4 flex min-h-11 max-w-[46%] flex-col justify-center rounded-[10px] bg-name-plate px-3 py-1.5 text-left';

interface Layer {
    src: string;
    style?: CSSProperties;
}

/**
 * Pictures this page has already shown. The reply being written becomes the stored one as a new
 * element, and a picture seen a moment ago must not fade in again there.
 */
const seen = new Set<string>();

/** How long a picture that has been replaced stays while it fades: `duration-base` and a little more. */
const LEAVE_MS = 300;

/** One picture, see-through until it has loaded. Decorative, and never in the way of a finger. */
function PictureLayer({ layer, className, data, visible, onReady }: { layer: Layer; className: string; data: string; visible: boolean; onReady(): void }) {
    const image = useRef<HTMLImageElement>(null);
    const [known] = useState(() => seen.has(layer.src));
    // One that was loaded before this element had its handler fires no load event.
    useEffect(() => {
        const current = image.current;
        if (!visible && current?.complete && current.naturalWidth > 0) onReady();
        // Asked again when a picture on its way out is wanted back.
    }, [visible, onReady]);
    return (
        // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder
        <img
            ref={image}
            className={`pointer-events-none absolute max-w-none select-none motion-safe:transition-opacity motion-safe:duration-base ${visible ? 'opacity-100' : 'opacity-0'} ${className}`}
            style={layer.style}
            src={layer.src}
            alt=""
            decoding={known ? 'sync' : 'async'}
            draggable={false}
            data-banner-picture={data}
            data-shown={visible ? 'true' : 'false'}
            onLoad={onReady}
        />
    );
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

    const ready = () => {
        if (!wanted || wanted.src === shown?.src) return;
        seen.add(wanted.src);
        setLeaving(shown);
        setShown(wanted);
    };
    // In order, oldest first, each picture once: the same element goes from waiting to shown to leaving.
    const layers = new Map<string, Layer>();
    for (const layer of [leaving, shown, near || shown ? wanted : null]) if (layer) layers.set(layer.src, layer);
    return [...layers.values()].map((layer) => (
        <PictureLayer key={layer.src} layer={layer} className={className} data={data} visible={layer.src === shown?.src} onReady={layer.src === wanted?.src ? ready : ignore} />
    ));
}

const ignore = () => {};

/** How far outside the view pictures are fetched: about two screens. */
const NEAR = '1500px 0px';

/**
 * Whether a reply is, or has been, near the thread's view, which is when its pictures are fetched. One
 * watch for each reply: with the browser's own (`loading="lazy"`) every picture of a long Chat is
 * looked at in every frame of a scroll, twice as many as before the small ones came.
 */
export function useNear(reply: RefObject<HTMLElement | null>, on: boolean): boolean {
    const [near, setNear] = useState(false);
    useEffect(() => {
        const element = reply.current;
        if (!on || near || !element) return;
        const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { root: element.closest('[data-thread]'), rootMargin: NEAR });
        observer.observe(element);
        return () => observer.disconnect();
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

/**
 * The picture above a Character's line: them, in the feeling of that line and the clothes they wear,
 * standing in the place they are. Large at their first line in a reply, with their name on a plate
 * that opens their profile; small where they show a new feeling later in it. The feeling is seen, never
 * named (the owner, 2026-12-25). A tap anywhere else on it is a tap on the Message. Its height never
 * changes, so nothing under it moves when a picture or a feeling arrives.
 */
export function SpeakerBanner({
    size = 'large',
    characterId,
    name,
    emotion,
    colour,
    placePicturePath,
    sprites,
    near,
}: {
    size?: 'large' | 'small';
    characterId: number;
    name: string;
    emotion: Emotion | null;
    colour: string;
    /** The place at that Message; null for none, where a wash of their colour stands behind them. */
    placePicturePath: string | null;
    /** The outfit the Chat has them in at that Message, where one is drawn. */
    sprites: StageSprite[] | undefined;
    /** Its pictures are fetched: the reply is near the view. */
    near: boolean;
}) {
    const character = useCastCharacter(characterId);
    const tabStop = useContext(MessageTabStop);
    const openProfile = useCharacterProfile(characterId);

    const line = linePicture(character, emotion);
    const outfit = outfitPicture(sprites, emotion);
    const { whole, cutout } = outfit ?? line;
    // The square of the round picture beside the line, so a face that is right there is right here.
    const crop = (outfit || line.round.kind === 'initial' ? character?.portraitCrop : line.round.crop) ?? DEFAULT_PORTRAIT_CROP;
    const figure: Layer | null = whole ? { src: sizedSrc(whole, 1280), style: cutout ? cutoutPlacement(crop) : wholePlacement(crop) } : null;
    const place: Layer | null = cutout && placePicturePath ? { src: stageSrc(referenceImageUrl(placePicturePath), true) } : null;

    const words = <span className="line-clamp-2 font-story text-[1.1875rem] leading-[1.2] font-semibold text-(--speaker-colour) [overflow-wrap:anywhere]">{name}</span>;
    return (
        <div className={`${BANNER} ${SIZE[size]}`} style={{ '--speaker-colour': colour } as CSSProperties} {...{ [size === 'small' ? 'data-new-face' : 'data-banner']: characterId }} data-feeling={emotion ?? undefined}>
            <div className="absolute inset-x-0 top-(--above) bottom-0 overflow-hidden border-b-2 border-(--speaker-colour) bg-[color-mix(in_srgb,var(--speaker-colour)_26%,var(--surface-raised))] lg:rounded-t-xl">
                <Pictures wanted={place} className="inset-0 size-full object-cover" data="place" near={near} />
            </div>
            <Pictures wanted={figure} className="h-auto object-cover object-top" data="figure" near={near} />
            {size === 'small' ? null : openProfile ? (
                <button type="button" className={`bare-button press focus-ring ${PLATE}`} aria-label={`Profile of ${name}`} tabIndex={tabStop ? undefined : -1} onClick={openProfile} data-name-plate="">
                    {words}
                </button>
            ) : (
                <div className={PLATE} data-name-plate="">
                    {words}
                </div>
            )}
        </div>
    );
}
