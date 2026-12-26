'use client';

import { CSSProperties, KeyboardEvent, MouseEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { announce } from '@/components/announcer';
import { InkLine } from '@/components/ink/ink';
import { PlaceBehind, StageFigure } from '@/components/story-page/figure';
import { type CastMember, castWords } from '@/lib/story-page';
import { useReducedMotion } from '@/lib/use-reduced-motion';

/** From this many, a phone shows the cast as a line-up to swipe; fewer stand side by side. */
const SWIPE_FROM = 4;
/** How long the swipe must rest before the front Character is read out. */
const SETTLED_MS = 140;

// Its size never depends on what is in it, so a swipe lays out nothing but the stage itself.
const STAGE = 'relative isolate h-(--stage) overflow-hidden [--stage:clamp(320px,52dvh,440px)] [contain:strict] [container-type:size] [--place-top:56px] max-[340px]:[--place-top:45px]';
const BUTTON = 'bare-button cursor-pointer [-webkit-tap-highlight-color:transparent] focus-ring-inset';

interface LineUpProps {
    cast: readonly CastMember[];
    placeUrl: string | null;
    /** From 1024px: everyone together, in full colour. */
    wide: boolean;
    /** The Character open in full screen, who is in front here when it closes; null while none is. */
    openId: number | null;
    onOpen(id: number): void;
}

interface StageProps {
    cast: readonly CastMember[];
    front: number;
    onFront(index: number): void;
    onOpen(id: number): void;
    /** Set by the stage: puts a Character in front at once, and focus on them when asked. */
    show: { current: ((index: number, focus: boolean) => void) | null };
}

/** The Story's cast (brief step 3, section 4): figures before a place, one in front with their name and line. */
export function LineUp({ cast, placeUrl, wide, openId, onOpen }: LineUpProps) {
    const [front, setFront] = useState(() => Math.max(0, cast.findIndex((member) => member.id === openId)));
    const show = useRef<((index: number, focus: boolean) => void) | null>(null);
    const swipes = !wide && cast.length >= SWIPE_FROM;
    const member = cast[Math.min(front, cast.length - 1)];

    // Whoever is open in full screen stands in front here, and has the focus once it closes.
    const lastOpen = useRef<number | null>(null);
    useEffect(() => {
        const index = cast.findIndex((one) => one.id === (openId ?? lastOpen.current));
        if (index >= 0) show.current?.(index, openId === null);
        lastOpen.current = openId;
    }, [openId, cast, swipes]);

    // Read out once the swipe rests, not for each one passed; nothing on opening the page.
    const said = useRef(front);
    useEffect(() => {
        if (said.current === front || openId !== null) return;
        const timer = setTimeout(() => {
            said.current = front;
            announce(`${castWords(member)} ${front + 1} of ${cast.length}`);
        }, SETTLED_MS);
        return () => clearTimeout(timer);
    }, [front, member, cast.length, openId]);

    const stage: StageProps = { cast, front, onFront: setFront, onOpen, show };
    return (
        <section aria-labelledby="cast-heading" data-line-up={swipes ? 'swipe' : cast.length === 1 ? 'alone' : 'together'}>
            <h2 id="cast-heading" className="m-0 mb-2 px-4 font-title text-[1.5625rem] leading-[1.15] lg:px-0">
                Characters
            </h2>
            <div className="relative overflow-x-clip [container-type:inline-size]">
                <div className={STAGE} data-stage="" role="group" aria-label="Characters">
                    <PlaceBehind placeUrl={placeUrl} colour={member.colour} className="absolute inset-x-0 top-(--place-top) bottom-0" />
                    {swipes && <Shade />}
                    <InkLine from={['0px', 'var(--place-top)']} to={['100cqw', 'var(--place-top)']} over="7px" style={inkOf(member)} />
                    {swipes ? <SwipeStage {...stage} /> : <TogetherStage {...stage} wide={wide} />}
                    {/* Over the figures at the sides and under the one in front (see paint). None of it moves. */}
                    {swipes && SIDES.map(([top, bottom]) => <InkLine key={top} from={[top, 'var(--place-top)']} to={[bottom, '100cqh']} className="z-9" style={inkOf(member)} />)}
                </div>
                <InkLine from={['0px', '100%']} to={['100cqw', '100%']} over="7px" className="z-raised" style={{ ...inkOf(member), '--dy': '0px' } as CSSProperties} />
            </div>
            <Caption cast={cast} front={front} />
        </section>
    );
}

/** The line's colour changes at once: fading it repainted the stage during the swipe, and 6% of the frames came late. */
const inkOf = (member: CastMember) => ({ '--line-ink': member.colour }) as CSSProperties;

/** Where the two slanted lines beside the front Character start at the top, and end. */
const SIDES = [
    ['28cqw', '19cqw'],
    ['80cqw', '71cqw'],
] as const;

/** The Place in shade beside the two lines, behind every figure. It never moves. */
function Shade() {
    const [[leftTop, leftFoot], [rightTop, rightFoot]] = SIDES;
    const place = 'pointer-events-none absolute inset-x-0 top-(--place-top) bottom-0 bg-linear-to-b from-stage-shade-top to-stage-shade-foot';
    return (
        <>
            <span aria-hidden="true" className={place} style={{ clipPath: `polygon(0 0, ${leftTop} 0, ${leftFoot} 100%, 0 100%)` }} />
            <span aria-hidden="true" className={place} style={{ clipPath: `polygon(${rightTop} 0, 100% 0, 100% 100%, ${rightFoot} 100%)` }} />
        </>
    );
}

/** How long the others wait for the front one's picture before theirs are asked for too. */
const HEAD_START_MS = 600;

/** Whether the others may come: once the front one stands there, or after its head start, so nobody waits for one that is slow. */
function useOthersMayCome(): [boolean, () => void] {
    const [open, setOpen] = useState(false);
    const come = useCallback(() => setOpen(true), []);
    useEffect(() => {
        const timer = setTimeout(come, HEAD_START_MS);
        return () => clearTimeout(timer);
    }, [come]);
    return [open, come];
}

/** The arrow keys walk the cast; Tab stops on it once. */
function arrowStep(event: KeyboardEvent): -1 | 1 | null {
    if (event.altKey || event.ctrlKey || event.metaKey) return null;
    if (event.key === 'ArrowRight') return 1;
    return event.key === 'ArrowLeft' ? -1 : null;
}

const clampTo = (index: number, count: number) => Math.min(count - 1, Math.max(0, index));

/** From one Character to the next on the stage: 47.5% of it, so the figures overlap. */
const apart = (stage: number) => Math.min(stage * 0.475, 204);

/**
 * Four and more on a phone: a row of empty slides scrolls and snaps, and the figures under it
 * follow the scroll by their transform alone. The page is not laid out again. A slide is 80% of
 * the stage though the figures stand closer: narrower, a finger drawn half across the screen went two
 * Characters on; as wide as the stage, a swipe of less than half of it sometimes went back to none.
 */
function SwipeStage({ cast, front, onFront, onOpen, show }: StageProps) {
    const reduced = useReducedMotion();
    const [open, come] = useOthersMayCome();
    const track = useRef<HTMLDivElement>(null);
    const figures = useRef<(HTMLDivElement | null)[]>([]);
    const slides = useRef<(HTMLButtonElement | null)[]>([]);
    /** A slide's width. */
    const slide = useRef(0);
    /** Who the pictures are loaded around: the one the last swipe came to rest on, so none is decoded or swapped while the finger moves. */
    const [near, setNear] = useState(front);
    // Several swipes without a rest: do not run out of pictures.
    if (Math.abs(front - near) > 1) setNear(front);
    /** What each figure's style was last set to. */
    const painted = useRef<Partial<Record<'visibility' | 'transform' | 'filter' | 'zIndex', string>>[]>([]);
    /** Where the arrows are heading while it still scrolls there. */
    const heading = useRef<number | null>(null);
    const frontRef = useRef(front);
    const onFrontRef = useRef(onFront);

    useEffect(() => {
        onFrontRef.current = onFront;
    }, [onFront]);

    const paint = useCallback(() => {
        const row = track.current;
        if (!row || slide.current === 0) return;
        const at = row.scrollLeft / slide.current;
        const step = apart(row.clientWidth);
        const nearest = clampTo(Math.round(at), figures.current.length);
        figures.current.forEach((figure, index) => {
            if (!figure) return;
            const away = index - at;
            // With reduced motion the swipe stays, and size and light change in one step.
            const back = reduced ? (index === nearest ? 0 : 1) : Math.min(1, Math.abs(away));
            const seen = Math.abs(away) < 2.4;
            // Off the stage and already put away: nothing to do.
            if (!seen && painted.current[index]?.visibility === 'hidden') return;
            // Only what changed is written: each write costs a restyle in every frame of the swipe.
            const next = {
                visibility: seen ? 'visible' : 'hidden',
                transform: `translate(-50%) translate3d(${away * step}px, ${back * 22}px, 0) scale(${1 - back * 0.1})`,
                filter: back === 0 ? '' : `brightness(${1 - back * 0.5})`,
                // The one in front over the slanted lines (9), the others under them.
                zIndex: String(index === nearest ? 10 : 8 - Math.round(Math.abs(away))),
            } as const;
            const before = (painted.current[index] ??= {});
            for (const key of ['visibility', 'transform', 'filter', 'zIndex'] as const) {
                if (before[key] === next[key]) continue;
                before[key] = next[key];
                figure.style[key] = next[key];
            }
        });
        if (nearest !== frontRef.current) {
            frontRef.current = nearest;
            onFrontRef.current(nearest);
        }
    }, [reduced]);

    // The slides' width follows the screen's; the one in front stays in front.
    useLayoutEffect(() => {
        const row = track.current;
        if (!row) return;
        const measure = () => {
            // Not offsetWidth: it rounds, and what it drops adds up along the row.
            const width = slides.current[0]?.getBoundingClientRect().width ?? 0;
            if (width === 0) return;
            if (width !== slide.current) {
                slide.current = width;
                row.scrollLeft = frontRef.current * width;
            }
            paint();
        };
        measure();
        const resized = new ResizeObserver(measure);
        resized.observe(row);
        let frame = 0;
        let rest: ReturnType<typeof setTimeout>;
        const onScroll = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(paint);
            clearTimeout(rest);
            rest = setTimeout(() => {
                heading.current = null;
                setNear(frontRef.current);
            }, SETTLED_MS);
        };
        row.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            row.removeEventListener('scroll', onScroll);
            resized.disconnect();
            cancelAnimationFrame(frame);
            clearTimeout(rest);
        };
    }, [paint]);

    // One ref per Character for good, so the figures a swipe does not change are not drawn again.
    const refs = useMemo(
        () =>
            cast.map((_, index) => (node: HTMLDivElement | null) => {
                figures.current[index] = node;
                painted.current[index] = {};
            }),
        [cast],
    );

    const go = (index: number, how: 'glide' | 'at once') => {
        track.current?.scrollTo({ left: index * slide.current, behavior: how === 'glide' && !reduced ? 'smooth' : 'instant' });
    };

    useEffect(() => {
        show.current = (index, focus) => {
            go(index, 'at once');
            paint();
            if (focus) slides.current[index]?.focus({ preventScroll: true });
        };
        return () => {
            show.current = null;
        };
    });

    /** A tap beside the one in front brings that neighbour forward; on them, or a key, opens them. */
    const onTap = (event: MouseEvent<HTMLButtonElement>) => {
        const here = frontRef.current;
        const box = track.current!.getBoundingClientRect();
        const off = event.detail === 0 ? 0 : event.clientX - (box.left + box.width / 2);
        const side = clampTo(here + Math.sign(off), cast.length);
        if (Math.abs(off) > apart(box.width) / 2 && side !== here) go(side, 'glide');
        else onOpen(cast[here].id);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const step = arrowStep(event);
        if (step === null) return;
        event.preventDefault();
        const next = clampTo((heading.current ?? frontRef.current) + step, cast.length);
        heading.current = next;
        slides.current[next]?.focus({ preventScroll: true });
        go(next, 'glide');
    };

    return (
        <>
            {cast.map((member, index) => {
                const away = Math.abs(index - near);
                return (
                    <StageFigure
                        key={member.id}
                        ref={refs[index]}
                        picture={member.picture}
                        name={member.name}
                        colour={member.colour}
                        width={!open && away > 0 ? null : away <= 1 ? 1280 : away === 2 ? 640 : null}
                        first={away === 0}
                        onShown={away === 0 ? come : undefined}
                        className="left-1/2 will-change-[transform,filter]"
                    />
                );
            })}
            <div
                ref={track}
                data-track=""
                data-tap-steps=""
                onKeyDown={onKeyDown}
                className="absolute inset-0 z-20 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain px-[10cqw] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {cast.map((member, index) => (
                    <button
                        key={member.id}
                        ref={(node) => {
                            slides.current[index] = node;
                        }}
                        type="button"
                        tabIndex={index === front ? 0 : -1}
                        aria-label={`${member.name}, open`}
                        aria-current={index === front || undefined}
                        className={`${BUTTON} h-full w-[80cqw] flex-none snap-center snap-always`}
                        onClick={onTap}
                    />
                ))}
            </div>
        </>
    );
}

/**
 * Everyone at once, in full colour: one to three on a phone, the whole cast on a wide screen. The one
 * in front stands over the others; a tap, the pointer or the arrow keys bring another forward.
 */
function TogetherStage({ cast, front, onFront, onOpen, show, wide }: StageProps & { wide: boolean }) {
    const [open, come] = useOthersMayCome();
    const buttons = useRef<(HTMLButtonElement | null)[]>([]);
    /** Who is in front as of the last event: a click right after the pointer arrives must open, not wait for the drawing. */
    const now = useRef(front);
    const bring = (index: number) => {
        now.current = index;
        onFront(index);
    };
    // A figure is 590px high at most: the 640px copy is 960, enough for a screen of one dot a pixel.
    const sharp = typeof window !== 'undefined' && window.devicePixelRatio > 1;
    const count = cast.length;
    const slot = wide ? `min(180px, 100cqw / ${count})` : `min(47.5cqw, 100cqw / ${count})`;
    const placed = (index: number) => ({ '--slot': slot, left: `calc(50cqw + var(--slot) * ${index - (count - 1) / 2})` }) as CSSProperties;

    useEffect(() => {
        show.current = (index, focus) => {
            bring(index);
            if (focus) buttons.current[index]?.focus({ preventScroll: true });
        };
        return () => {
            show.current = null;
        };
    });

    const onKeyDown = (event: KeyboardEvent) => {
        const step = arrowStep(event);
        if (step === null) return;
        event.preventDefault();
        const next = clampTo(now.current + step, count);
        bring(next);
        buttons.current[next]?.focus({ preventScroll: true });
    };

    return (
        <div onKeyDown={onKeyDown}>
            {cast.map((member, index) => (
                <StageFigure
                    key={member.id}
                    picture={member.picture}
                    name={member.name}
                    colour={member.colour}
                    width={index !== front && !open ? null : sharp && (!wide || index === front) ? 1280 : 640}
                    first={index === front}
                    still
                    onShown={index === front ? come : undefined}
                    className={`-translate-x-1/2 motion-safe:transition-[translate] motion-safe:duration-base ${index === front ? '' : 'translate-y-3'}`}
                    style={{ ...placed(index), zIndex: 10 - Math.min(9, Math.abs(index - front)) }}
                />
            ))}
            {cast.map((member, index) => (
                <button
                    key={member.id}
                    ref={(node) => {
                        buttons.current[index] = node;
                    }}
                    type="button"
                    tabIndex={index === front ? 0 : -1}
                    aria-label={`${member.name}, open`}
                    aria-current={index === front || undefined}
                    className={`${BUTTON} absolute inset-y-0 z-20 w-(--slot) -translate-x-1/2`}
                    style={placed(index)}
                    onPointerEnter={(event) => event.pointerType === 'mouse' && bring(index)}
                    onClick={() => (index === now.current ? onOpen(member.id) : bring(index))}
                />
            ))}
        </div>
    );
}

/** The front Character's name and line. Every caption is laid in the one place, so it is as high as the longest and nothing below moves. */
function Caption({ cast, front }: { cast: readonly CastMember[]; front: number }) {
    return (
        <div className="px-4 pt-3 lg:px-0">
            <div className="grid max-w-[40rem]" data-caption="">
                {cast.map((member, index) => (
                    <div key={member.id} className={`[grid-area:1/1] ${index === front ? '' : 'invisible'}`} aria-hidden={index === front ? undefined : true}>
                        <p className="m-0 font-title text-[1.5625rem] leading-[1.15] [overflow-wrap:anywhere]" style={{ color: member.colour }}>
                            {member.name}
                        </p>
                        {member.introduction && <p className="mt-1 mb-0 font-story text-lg leading-[1.7] text-text [overflow-wrap:anywhere]">{member.introduction}</p>}
                    </div>
                ))}
            </div>
            {cast.length > 1 && (
                <p className="mt-1.5 mb-0 h-[1.375rem] text-[0.90625rem] text-muted [contain:strict]" data-count="">
                    {front + 1} of {cast.length}
                </p>
            )}
        </div>
    );
}
