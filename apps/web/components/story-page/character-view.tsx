'use client';

import { CSSProperties, PointerEvent, useCallback, useEffect, useRef, useState } from 'react';

import { announce } from '@/components/announcer';
import { CloseIcon } from '@/components/icons';
import { initialOf } from '@/components/portrait/character-portrait';
import { DEFAULT_PORTRAIT_CROP, PortraitImage } from '@/components/portrait/portrait-image';
import { KEEP_LAYER, OverPage, useModalFocus } from '@/components/sheet/sheet';
import { InitialArch, PlaceBehind } from '@/components/story-page/figure';
import { useDecodedPicture } from '@/lib/decoded-picture';
import { EMOTION_LABEL } from '@/lib/expressions';
import { type CastFace, type CastMember, castWords } from '@/lib/story-page';
import { useReducedMotion } from '@/lib/use-reduced-motion';

const CROSS_FADE_MS = 200;
/** How far a finger goes sideways to turn to the next Character. */
const SWIPE_PX = 48;

const faceLabel = (face: CastFace) => (face.emotion === 'usual' ? 'As usual' : EMOTION_LABEL[face.emotion]);

interface CharacterViewProps {
    cast: readonly CastMember[];
    id: number;
    placeUrl: string | null;
    onTurn(id: number): void;
    onClose(): void;
}

/**
 * One Character, full screen on a phone and a dialog from 768px (brief step 3, section 5): their
 * picture, name, line and everyday faces. Nothing the author wrote for the Narrator, nothing from a Chat.
 */
export function CharacterView({ cast, id, placeUrl, onTurn, onClose }: CharacterViewProps) {
    const panel = useRef<HTMLDivElement>(null);
    useModalFocus(panel, onClose);
    const index = cast.findIndex((member) => member.id === id);
    const member = cast[index];

    const turn = useCallback(
        (step: -1 | 1) => {
            const next = cast[index + step];
            if (!next) return;
            onTurn(next.id);
            announce(castWords(next));
        },
        [cast, index, onTurn],
    );
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === 'ArrowRight') turn(1);
            if (event.key === 'ArrowLeft') turn(-1);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [turn]);

    const from = useRef<{ x: number; y: number } | null>(null);
    const onPointerDown = (event: PointerEvent) => {
        // The row of faces scrolls sideways itself.
        from.current = event.isPrimary && !(event.target as Element).closest('[data-faces]') ? { x: event.clientX, y: event.clientY } : null;
    };
    const onPointerUp = (event: PointerEvent) => {
        if (!from.current) return;
        const x = event.clientX - from.current.x;
        const y = event.clientY - from.current.y;
        from.current = null;
        if (Math.abs(x) >= SWIPE_PX && Math.abs(x) > Math.abs(y) * 1.5) turn(x < 0 ? 1 : -1);
    };

    return (
        <OverPage>
            <div className={`fixed inset-0 z-dialog ${KEEP_LAYER} motion-safe:animate-fade-in md:grid md:place-items-center md:bg-scrim md:p-6`} onClick={(event) => event.target === event.currentTarget && onClose()}>
                <div
                    ref={panel}
                    role="dialog"
                    aria-modal="true"
                    aria-label={member.name}
                    tabIndex={-1}
                    data-character-view={member.id}
                    className="relative size-full touch-none overflow-hidden bg-bg outline-none select-none [--screen:100dvh] md:grid md:h-[min(44rem,88dvh)] md:max-w-[56rem] md:grid-cols-2 md:rounded-2xl md:[--screen:min(44rem,88dvh)]"
                    onPointerDown={onPointerDown}
                    onPointerUp={onPointerUp}
                    onPointerCancel={() => (from.current = null)}
                >
                    {/* The next Character starts "As usual". */}
                    <Person key={member.id} member={member} placeUrl={placeUrl} />
                    <button
                        type="button"
                        aria-label="Close"
                        className="bare-button press focus-ring absolute top-[calc(0.5rem+env(safe-area-inset-top))] right-2 z-10 grid size-11 cursor-pointer place-items-center rounded-full bg-picture-badge text-viewer-text"
                        onClick={onClose}
                    >
                        <CloseIcon size={22} strokeWidth={2} />
                    </button>
                </div>
            </div>
        </OverPage>
    );
}

type Emotion = CastFace['emotion'];
const USUAL: Emotion = 'usual';

/**
 * Which face stands, and its picture. A tap asks for another one; the label, the ring and the
 * picture change together once it has come, so a picture that fails changes nothing. "As usual"
 * without a picture, or with one that fails, is the initial, as on the stage.
 */
function useStandingFace(member: CastMember) {
    const [asked, setAsked] = useState<Emotion>(USUAL);
    const [standing, setStanding] = useState<{ emotion: Emotion; url: string | null; initial: boolean }>({ emotion: USUAL, url: null, initial: false });
    const pictureOf = (emotion: Emotion) => member.faces.find((face) => face.emotion === emotion)?.picture ?? member.picture;
    const picture = pictureOf(asked);
    const src = picture.kind === 'initial' ? null : picture.src;
    const { url, failed } = useDecodedPicture(src, 1280);
    const come = src !== null && url !== null && url.startsWith(`${src}?`);
    const none = src === null || failed;

    if (come && standing.url !== url) setStanding({ emotion: asked, url, initial: false });
    else if (none && asked === USUAL && !standing.initial) setStanding({ emotion: USUAL, url: null, initial: true });
    const before = standing.emotion;
    useEffect(() => {
        if (!failed || asked === USUAL) return;
        announce("That picture didn't load.");
        setAsked(before);
    }, [failed, asked, before]);
    return { ...standing, asked, ask: setAsked };
}

function Person({ member, placeUrl }: { member: CastMember; placeUrl: string | null }) {
    const { emotion, url, initial, asked, ask } = useStandingFace(member);
    const face = member.faces.find((one) => one.emotion === emotion);
    const crop = member.crop ?? DEFAULT_PORTRAIT_CROP;
    return (
        <>
            <div className="absolute inset-0 overflow-hidden md:relative md:inset-auto" data-person-picture={initial ? 'initial' : 'picture'}>
                <PlaceBehind placeUrl={placeUrl} colour={member.colour} className="absolute inset-0" />
                {initial ? (
                    <div className="absolute top-[14%] left-1/2 h-[calc(var(--screen)*0.86)] w-[min(17rem,72%)] -translate-x-1/2 overflow-hidden rounded-t-full border-3 border-b-0 border-(--colour)" style={{ '--colour': member.colour } as CSSProperties}>
                        <InitialArch name={member.name} />
                    </div>
                ) : (
                    <CrossFade url={url} faceAt={crop.x + crop.size / 2} />
                )}
            </div>
            <div className="absolute inset-x-0 bottom-0 max-h-[60%] touch-pan-y overflow-y-auto bg-name-plate px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:static md:flex md:max-h-none md:min-w-0 md:flex-col md:justify-center md:bg-surface md:px-7" data-plate="">
                <h2 className="m-0 font-title text-[1.5625rem] leading-[1.15] [overflow-wrap:anywhere] md:pr-8" style={{ color: member.colour }}>
                    {member.name}
                </h2>
                {face && (
                    <p className="m-0 text-md text-muted" aria-live="polite" data-feeling="">
                        {faceLabel(face)}
                    </p>
                )}
                {member.introduction && <p className="mt-1 mb-0 font-story text-lg leading-[1.6] text-text [overflow-wrap:anywhere]">{member.introduction}</p>}
                {member.faces.length > 0 && <Faces member={member} chosen={emotion} coming={asked === emotion ? null : asked} onChoose={ask} />}
            </div>
        </>
    );
}

function Faces({ member, chosen, coming, onChoose }: { member: CastMember; chosen: Emotion; coming: Emotion | null; onChoose(emotion: Emotion): void }) {
    return (
        <div role="group" aria-label="Faces" data-faces="" className="-mx-5 mt-3 flex touch-pan-x gap-2.5 overflow-x-auto overscroll-x-contain px-5 py-1 [scrollbar-width:none] md:-mx-7 md:flex-wrap md:overflow-visible md:px-7 [&::-webkit-scrollbar]:hidden">
            {member.faces.map((face) => (
                <button
                    key={face.emotion}
                    type="button"
                    aria-label={faceLabel(face)}
                    title={faceLabel(face)}
                    aria-pressed={face.emotion === chosen}
                    aria-busy={face.emotion === coming || undefined}
                    className="bare-button press focus-ring size-14 flex-none cursor-pointer rounded-full p-0.5 aria-busy:opacity-60 aria-pressed:shadow-[0_0_0_2px_var(--colour)]"
                    style={{ '--colour': member.colour } as CSSProperties}
                    onClick={() => onChoose(face.emotion)}
                >
                    {face.round ? (
                        <PortraitImage portrait={face.round} className="size-full" />
                    ) : (
                        <span className="grid size-full place-items-center rounded-full bg-(--colour) text-lg font-bold text-on-character">{initialOf(member.name)}</span>
                    )}
                </button>
            ))}
        </div>
    );
}

/**
 * The picture, 1.07 times the screen high, its face square in the middle. Another one fades in over
 * it once it is decoded, and the old one goes only then, so the figure never turns see-through.
 */
function CrossFade({ url, faceAt }: { url: string | null; faceAt: number }) {
    const reduced = useReducedMotion();
    const [under, setUnder] = useState<string | null>(null);
    const [over, setOver] = useState<string | null>(null);
    // A new picture: what stood there goes under it for as long as the fade takes.
    if (url !== over) {
        setUnder(over);
        setOver(url);
    }
    useEffect(() => {
        if (under === null) return;
        const timer = setTimeout(() => setUnder(null), reduced ? 0 : CROSS_FADE_MS);
        return () => clearTimeout(timer);
    }, [under, reduced]);
    const style = { transform: `translateX(${-faceAt * 100}%)` };
    const layer = 'pointer-events-none absolute top-[6%] left-1/2 h-[calc(var(--screen)*1.07)] w-auto max-w-none';
    return (
        <>
            {/* eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder, already a thumbnail */}
            {under && !reduced && <img key={under} src={under} alt="" draggable={false} className={`${layer} motion-safe:animate-face-out`} style={style} />}
            {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
            {over && <img key={over} src={over} alt="" draggable={false} data-shown-picture="" className={`${layer} ${under ? 'motion-safe:animate-face-in' : ''}`} style={style} />}
        </>
    );
}
