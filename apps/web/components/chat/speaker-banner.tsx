'use client';

import { CSSProperties, useContext, useEffect, useRef, useState } from 'react';

import { MessageTabStop } from '@/components/chat/chat-classes';
import { useCastCharacter, useCharacterProfile } from '@/components/chat/character-profile';
import { DEFAULT_PORTRAIT_CROP } from '@/components/portrait/portrait-image';
import type { StageSprite } from '@/lib/chat';
import { Emotion, EMOTION_LABEL, linePicture, outfitPicture, stageSrc } from '@/lib/expressions';
import { cutoutPlacement, wholePlacement } from '@/lib/speaker-banner';
import { referenceImageUrl } from '@/lib/story';

/**
 * The banner's sizes, all of them fixed: 196px on a phone, edge to edge, and 245px at `lg`, the
 * column wide. The thread's text sits 20px (4px at `lg`) inside those edges. `--face` is the width
 * the Portrait's square is drawn at (lib/speaker-banner.ts).
 */
const BANNER = [
    'relative h-(--tall) shrink-0 overflow-hidden -mx-5 lg:-mx-1 lg:rounded-t-xl [container-type:inline-size]',
    '[--tall:196px] [--above:28px] [--face:112px] [--head:4px] [--chin:150px]',
    'lg:[--tall:245px] lg:[--above:35px] lg:[--face:140px] lg:[--head:5px] lg:[--chin:187px]',
].join(' ');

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
            loading={known ? 'eager' : 'lazy'}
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
function Pictures({ wanted, className, data }: { wanted: Layer | null; className: string; data: string }) {
    const [shown, setShown] = useState<Layer | null>(() => (wanted && seen.has(wanted.src) ? wanted : null));
    const [leaving, setLeaving] = useState<Layer | null>(null);
    if (!wanted && shown) {
        setLeaving(shown);
        setShown(null);
    }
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
    for (const layer of [leaving, shown, wanted]) if (layer) layers.set(layer.src, layer);
    return [...layers.values()].map((layer) => (
        <PictureLayer key={layer.src} layer={layer} className={className} data={data} visible={layer.src === shown?.src} onReady={layer.src === wanted?.src ? ready : ignore} />
    ));
}

const ignore = () => {};

/**
 * The large picture above a Character's first line in a reply: them, in the feeling of that line and
 * the clothes they wear, standing in the place they are, with their name and that feeling on a
 * plate. The plate opens their profile; a tap anywhere else on it is a tap on the Message. Its
 * height never changes, so nothing under it moves when a picture or a feeling arrives.
 */
export function SpeakerBanner({
    characterId,
    name,
    emotion,
    colour,
    placePicturePath,
    sprites,
}: {
    characterId: number;
    name: string;
    emotion: Emotion | null;
    colour: string;
    /** The place at that Message; null for none, where a wash of their colour stands behind them. */
    placePicturePath: string | null;
    /** The outfit the Chat has them in at that Message, where one is drawn. */
    sprites: StageSprite[] | undefined;
}) {
    const character = useCastCharacter(characterId);
    const tabStop = useContext(MessageTabStop);
    const openProfile = useCharacterProfile(characterId);

    const line = linePicture(character, emotion);
    const outfit = outfitPicture(sprites, emotion);
    const { whole, cutout } = outfit ?? line;
    // The square of the round picture beside the line, so a face that is right there is right here.
    const crop = (outfit || line.round.kind === 'initial' ? character?.portraitCrop : line.round.crop) ?? DEFAULT_PORTRAIT_CROP;
    const figure: Layer | null = whole ? { src: stageSrc(whole, cutout), style: cutout ? cutoutPlacement(crop) : wholePlacement(crop) } : null;
    const place: Layer | null = cutout && placePicturePath ? { src: stageSrc(referenceImageUrl(placePicturePath), true) } : null;

    const words = (
        <>
            <span className="line-clamp-2 font-story text-[1.1875rem] leading-[1.2] font-semibold text-(--speaker-colour) [overflow-wrap:anywhere]">{name}</span>
            {emotion && emotion !== 'neutral' && <span className="text-sm leading-[1.35] text-text">{EMOTION_LABEL[emotion]}</span>}
        </>
    );
    return (
        <div className={BANNER} style={{ '--speaker-colour': colour } as CSSProperties} data-banner={characterId}>
            <div className="absolute inset-x-0 top-(--above) bottom-0 overflow-hidden border-b-2 border-(--speaker-colour) bg-[color-mix(in_srgb,var(--speaker-colour)_26%,var(--surface-raised))] lg:rounded-t-xl">
                <Pictures wanted={place} className="inset-0 size-full object-cover" data="place" />
            </div>
            <Pictures wanted={figure} className="h-auto object-cover object-top" data="figure" />
            {openProfile ? (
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
