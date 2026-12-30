'use client';

import Link from 'next/link';
import { PointerEvent as ReactPointerEvent, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import { ChevronLeftIcon, CloseIcon, LockIcon } from '@/components/icons';
import { fitMap, holdMap, LEAST_SCALE, MAP_LIGHTS, MapFit, mapPicturePath, MapSpot, openMap, PaintedMapData, placePlates, Point, showPlate, Size } from '@/lib/painted-map';
import { clearSpot } from '@/lib/painted-way';
import type { PlaceLight } from '@/lib/places';

// The World Map as one painting (brief 2026-12-30-world-map-brief, section 3). The painting is the same for every Chat; what
// lies over it differs: mist where the Chat has not been, the names, and the pin where the story is. Pictures and CSS only.

/** A finger that moved more than this was a drag. */
const DRAG_PX = 8;
const KEY_PX = 60;
/** The scale the marks and the smoke were drawn at: 390 x 844. */
const DRAWN_AT = 0.469;
/** From its place in the data to the pin's foot on the ground, in px of the page. */
const PIN_FOOT = 33;
const PUFFS = 5;
const SMOKE_SECONDS = 6;
/** Beside each other from here on: the painting and the List. */
const BESIDE = '(min-width: 48rem)';

const PLATE = 'border-painted-line bg-painted-plate text-on-picture-text';
const NOTE = `pointer-events-auto rounded-md border ${PLATE} px-3 py-2 text-center text-sm [overflow-wrap:anywhere]`;

export interface PaintedSpot {
    at: MapSpot;
    name: string;
    /** `sheet`: no Chat says whether it was there. */
    state: 'open' | 'closed' | 'sheet';
    /** What is said of the Place the story is in; null for the others. */
    story: string | null;
    href: string | null;
}

/** A tap on a Place not visited yet: its words stand near the finger (px of the page), near its name for the keyboard, or in the List's row. */
export interface ClosedTap {
    placeId: number;
    words: string;
    on: Point | 'name' | 'list';
}

interface PaintedMapProps {
    storyName: string;
    back: string;
    map: PaintedMapData;
    /** The Place with the story first, then as the Story lists them. */
    spots: PaintedSpot[];
    light: PlaceLight;
    view: 'map' | 'list';
    onView(view: 'map' | 'list'): void;
    /** A tap on one that is no link. */
    onTap(placeId: number, on: Point | 'name'): void;
    closed: ClosedTap | null;
    /** How many big Places lie nowhere on the painting. */
    more: number;
    /** What else is to be said, at its foot. */
    foot: ReactNode;
    list: ReactNode;
    children?: ReactNode;
}

function useBeside(): boolean {
    return useSyncExternalStore(
        (onChange) => {
            const query = window.matchMedia(BESIDE);
            query.addEventListener('change', onChange);
            return () => query.removeEventListener('change', onChange);
        },
        () => window.matchMedia(BESIDE).matches,
        () => false,
    );
}

export function PaintedMap({ storyName, back, map, spots, light, view, onView, onTap, closed, more, foot, list, children }: PaintedMapProps) {
    const beside = useBeside();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const showsMap = !failed && (beside || view === 'map');
    return (
        // Fills the page as a painted Room does, so the bar at the bottom makes way for it too.
        <main data-painted-room="" data-world-map={map.key} className="fixed inset-0 left-(--rail-width) z-raised m-0 flex max-w-none flex-col font-sans md:px-4">
            <header className="mx-auto flex h-[calc(60px+env(safe-area-inset-top))] w-full max-w-[64rem] flex-none items-center gap-1 px-1.5 pt-[env(safe-area-inset-top)] max-lg:pl-[max(0.375rem,env(safe-area-inset-left))] md:px-0">
                <Link href={back} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text lg:hidden" aria-label="Back">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <div className="min-w-0 flex-1">
                    <h1 className="m-0 truncate text-xl leading-tight font-semibold not-italic">World Map</h1>
                    <p className="m-0 truncate text-sm leading-tight text-muted" title={storyName}>
                        {storyName}
                    </p>
                </div>
                {!beside && !failed && (
                    <button type="button" className="bare-button press focus-ring mr-1.5 min-h-11 min-w-16 flex-none cursor-pointer rounded-full border border-field-line px-4 text-sm font-semibold text-text" onClick={() => onView(view === 'map' ? 'list' : 'map')}>
                        {view === 'map' ? 'List' : 'World Map'}
                    </button>
                )}
                <Link href={back} className="bare-button press focus-ring hidden size-11 flex-none place-items-center rounded-full text-muted lg:grid" aria-label="Close">
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
            </header>
            <div className="mx-auto flex min-h-0 w-full max-w-[64rem] flex-1 md:gap-4 md:pb-4">
                {showsMap && (
                    <Window key={attempt} map={map} spots={spots} light={light} whole={beside} onTap={onTap} closed={closed} onFail={() => setFailed(true)}>
                        {(foot || (more > 0 && !beside)) && (
                            <>
                                {foot}
                                {more > 0 && !beside && (
                                    <button type="button" className={`bare-button press min-h-11 cursor-pointer ${NOTE} focus-visible:outline-2 focus-visible:outline-painted-name`} onClick={() => onView('list')}>
                                        {more} more {more === 1 ? 'Place' : 'Places'} in the List
                                    </button>
                                )}
                            </>
                        )}
                    </Window>
                )}
                {(beside || !showsMap) && (
                    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:min-w-[17rem] md:px-1">
                        {failed && (
                            <div role="alert" className="notice mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                                <p className="m-0 min-w-0 flex-1 basis-48 font-semibold">Couldn&apos;t load the World Map picture.</p>
                                <button
                                    type="button"
                                    className="button button-quiet !ml-0"
                                    onClick={() => {
                                        setFailed(false);
                                        setAttempt((count) => count + 1);
                                    }}
                                >
                                    Try again
                                </button>
                            </div>
                        )}
                        {list}
                    </div>
                )}
            </div>
            {children}
        </main>
    );
}

/** A line at the foot of the painting. */
export const MapNote = ({ children }: { children: ReactNode }) => <p className={`m-0 ${NOTE}`}>{children}</p>;

/** As wide as its height asks, so the List gets the rest; the List keeps 17rem and the gap. */
const besideList = ({ width, height }: Size) => ({ aspectRatio: `${width} / ${height}`, minWidth: `min(${width * LEAST_SCALE}px, 100% - 18rem)`, maxWidth: `min(${width}px, 100% - 18rem)` });

/** What is seen of the painting. On a small phone it is dragged; the page itself never moves. */
function Window({ map, spots, light, whole, onTap, closed, onFail, children }: { map: PaintedMapData; spots: PaintedSpot[]; light: PlaceLight; whole: boolean; onTap(placeId: number, on: Point | 'name'): void; closed: ClosedTap | null; onFail(): void; children: ReactNode }) {
    const roomRef = useRef<HTMLDivElement>(null);
    const groundRef = useRef<HTMLDivElement>(null);
    const [room, setRoom] = useState<Size | null>(null);
    const [moved, setMoved] = useState<{ fit: string; corner: Point } | null>(null);
    const [ready, setReady] = useState(false);

    useLayoutEffect(() => {
        const element = roomRef.current!;
        const measure = () => setRoom((old) => (old?.width === element.clientWidth && old.height === element.clientHeight ? old : { width: element.clientWidth, height: element.clientHeight }));
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const fit = room && room.width > 0 && room.height > 0 ? fitMap(map, room, whole) : null;
    const fitKey = room ? `${room.width}x${room.height}` : '';
    const story = spots.find((spot) => spot.story !== null);
    // A turned phone opens on the story again.
    const corner = fit ? (moved?.fit === fitKey ? moved.corner : openMap(fit, story?.at.nameAt ?? null)) : { x: 0, y: 0 };
    const moveTo = useCallback((to: Point) => setMoved({ fit: fitKey, corner: to }), [fitKey]);

    // A plate's place needs its size, which the type and the words give: measured after every drawing, and when the type has come.
    const settle = () => {
        const plates = [...(groundRef.current?.querySelectorAll<HTMLElement>('[data-plate]') ?? [])];
        if (!fit || plates.length !== spots.length) return;
        const places = placePlates(plates.map((plate, i) => ({ at: spots[i].at.nameAt, size: { width: plate.offsetWidth, height: plate.offsetHeight } })), corner, fit);
        plates.forEach((plate, i) => {
            const { left, top } = spots[i].at.touch;
            plate.style.left = `${places[i].x - left * fit.scale}px`;
            plate.style.top = `${places[i].y - top * fit.scale}px`;
        });
    };
    const latestSettle = useRef(settle);
    useLayoutEffect(() => {
        latestSettle.current = settle;
        settle();
    });
    useEffect(() => {
        void document.fonts?.ready.then(() => latestSettle.current());
    }, []);

    // ---- dragging: by hand on the element itself, so nothing is drawn anew before the finger lifts ---------------------

    const drag = useRef<{ id: number; x: number; y: number; at: Point; on: boolean } | null>(null);
    const dragged = useRef(false);
    const onDown = (event: ReactPointerEvent) => {
        dragged.current = false;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        drag.current ??= { id: event.pointerId, x: event.clientX, y: event.clientY, at: corner, on: false };
    };
    const onMove = (event: ReactPointerEvent) => {
        const now = drag.current;
        if (!now || now.id !== event.pointerId || !fit) return;
        const by = { x: event.clientX - now.x, y: event.clientY - now.y };
        if (!now.on && Math.hypot(by.x, by.y) <= DRAG_PX) return;
        if (!now.on) {
            now.on = dragged.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        if (!fit.drags) return;
        now.at = holdMap({ x: corner.x + by.x, y: corner.y + by.y }, fit);
        groundRef.current!.style.transform = `translate(${now.at.x}px, ${now.at.y}px)`;
    };
    const onUp = (event: ReactPointerEvent) => {
        const now = drag.current;
        if (now?.id !== event.pointerId) return;
        drag.current = null;
        if (now.on && fit?.drags) moveTo(now.at);
    };

    useEffect(() => {
        if (!fit?.drags) return;
        const onKey = (event: KeyboardEvent) => {
            const by = ({ ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [1, 0], ArrowRight: [-1, 0] } as const)[event.key as 'ArrowUp'];
            if (!by || event.ctrlKey || event.metaKey || event.altKey || (document.activeElement !== document.body && document.activeElement !== null)) return;
            event.preventDefault();
            moveTo(holdMap({ x: corner.x + by[0] * KEY_PX, y: corner.y + by[1] * KEY_PX }, fit));
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    return (
        <div ref={roomRef} className={`relative min-h-0 ${whole ? 'h-full flex-none' : 'min-w-0 flex-1'}`} style={whole ? besideList(map) : undefined}>
            {fit && (
                <div
                    data-map-window=""
                    data-drags={fit.drags}
                    className={`relative touch-none overflow-clip select-none [-webkit-touch-callout:none] ${whole ? 'rounded-lg' : ''} ${fit.drags ? 'cursor-grab active:cursor-grabbing' : ''}`}
                    style={{ width: fit.window.width, height: fit.window.height }}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={onUp}
                    onClickCapture={(event) => {
                        if (!dragged.current) return;
                        dragged.current = false;
                        event.preventDefault();
                        event.stopPropagation();
                    }}
                >
                    <div ref={groundRef} data-map-ground="" className={`absolute top-0 left-0 ${ready ? 'motion-safe:transition-opacity motion-safe:duration-300' : 'opacity-0'}`} style={{ width: fit.ground.width, height: fit.ground.height, transform: `translate(${corner.x}px, ${corner.y}px)` }}>
                        <Lights map={map} spots={spots} light={light} scale={fit.scale} onReady={() => setReady(true)} onFail={onFail} />
                        {story && <StoryMark at={story.at} scale={fit.scale} />}
                        {ready && (
                            <ul role="list" aria-label="Places on the World Map" className="m-0 list-none p-0">
                                {spots.map((spot) => (
                                    <Spot key={spot.at.placeId} spot={spot} fit={fit} onTap={(on) => onTap(spot.at.placeId, on)} onSeen={(plate) => fit.drags && moveTo(showPlate(plate, corner, fit))} />
                                ))}
                            </ul>
                        )}
                    </div>
                    {ready && closed && closed.on !== 'list' && <NotThere key={`${closed.placeId}`} tap={{ ...closed, on: closed.on }} />}
                    {ready && children && <div data-map-foot="" className="pointer-events-none absolute inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-30 flex flex-col items-center gap-2">{children}</div>}
                </div>
            )}
            {!ready && <p role="status" className="sr-only">Loading the World Map…</p>}
        </div>
    );
}

/** Over the finger, and over no name. */
const OVER_TAP = 20;
const NOTE_AIR = 6;
function NotThere({ tap }: { tap: ClosedTap & { on: Point | 'name' } }) {
    const ref = useRef<HTMLParagraphElement>(null);
    useLayoutEffect(() => {
        const note = ref.current!;
        const seen = note.parentElement!.getBoundingClientRect();
        const size = { width: note.offsetWidth, height: note.offsetHeight };
        const boxOf = (element: Element) => {
            const { left, top, right, bottom } = element.getBoundingClientRect();
            return { left: left - seen.left, top: top - seen.top, right: right - seen.left, bottom: bottom - seen.top };
        };
        const name = boxOf(note.parentElement!.querySelector(`[data-spot="${tap.placeId}"] [data-plate]`)!);
        const [x, y] = tap.on === 'name' ? [(name.left + name.right) / 2, name.top] : [tap.on.x - seen.left, tap.on.y - seen.top - OVER_TAP];
        const others = [...note.parentElement!.querySelectorAll('[data-plate], [data-map-foot] > *')].map(boxOf);
        const at = clearSpot({ x: x - size.width / 2, y: y - size.height }, size, { left: 8, top: 8, right: seen.width - 8, bottom: seen.height - 8 }, others, NOTE_AIR);
        note.style.visibility = 'visible';
        Object.assign(note.style, at ? { left: `${at.x}px`, top: `${at.y}px` } : { left: '8px', top: '8px' });
    }, [tap]);
    return (
        <p ref={ref} role="status" data-closed-chip="" className={`pointer-events-none invisible absolute top-0 left-0 z-40 m-0 w-max max-w-[calc(100%-1rem)] ${NOTE}`}>
            {tap.words}
        </p>
    );
}

/** The painting with its mist and smoke in one light. A new light comes over the old one, which goes once that is there. */
function Lights({ map, spots, light, scale, onReady, onFail }: { map: PaintedMapData; spots: PaintedSpot[]; light: PlaceLight; scale: number; onReady(): void; onFail(): void }) {
    const [under, setUnder] = useState<PlaceLight | null>(null);
    const [top, setTop] = useState({ light, there: false });
    if (light !== top.light) {
        // Changed while the page is open. One that never came is not worth keeping under the next.
        if (top.there) setUnder(top.light);
        setTop({ light, there: false });
    }
    const layer = (one: PlaceLight, there: boolean, over: boolean) => {
        const { picture, clouds, veil, smoke } = MAP_LIGHTS[one];
        const closed = spots.filter((spot) => spot.state === 'closed');
        const chimneys = [...map.chimneys, ...spots.flatMap((spot) => (spot.state === 'closed' ? [] : spot.at.chimneys))];
        return (
            <div
                key={one}
                aria-hidden="true"
                data-map-light={one}
                className={`pointer-events-none absolute inset-0 ${over ? 'motion-safe:transition-opacity motion-safe:duration-600' : ''} ${there ? '' : 'opacity-0'}`}
                onTransitionEnd={(event) => event.target === event.currentTarget && setUnder(null)}
            >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={mapPicturePath(map.key, picture)}
                    alt=""
                    draggable={false}
                    className="absolute inset-0 size-full max-w-none"
                    onLoad={() => {
                        setTop((old) => (old.light === one ? { light: one, there: true } : old));
                        onReady();
                    }}
                    onError={() => (under === null ? onFail() : undefined)}
                />
                {closed.map(({ at }) => (
                    <div key={at.placeId} data-mist={at.placeId}>
                        <span className="absolute rounded-full" style={{ left: (at.veil.x - at.veil.across) * scale, top: (at.veil.y - at.veil.down) * scale, width: at.veil.across * 2 * scale, height: at.veil.down * 2 * scale, background: `radial-gradient(closest-side, rgb(${veil} / 0.52), rgb(${veil} / 0.4) 55%, transparent)` }} />
                        {at.mist.map((cloud, i) => (
                            <span key={i} className="absolute" style={{ left: cloud.x * scale, top: cloud.y * scale, width: cloud.width * scale, opacity: cloud.strength, transform: 'translate(-50%, -50%)' }}>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={mapPicturePath(map.key, `${clouds}/${cloud.picture}.webp`)} alt="" draggable={false} className="block w-full max-w-none animate-map-drift motion-reduce:animate-none" style={{ '--drift': `${10 * scale}px`, animationDuration: `${40 + ((at.placeId * 7 + i * 9) % 21)}s`, animationDelay: `${-((at.placeId * 13 + i * 17) % 40)}s` } as React.CSSProperties} />
                            </span>
                        ))}
                    </div>
                ))}
                {chimneys.map((chimney) => (
                    <span key={`${chimney.x},${chimney.y}`} data-smoke="" className="absolute size-0" style={{ left: chimney.x * scale, top: chimney.y * scale, opacity: smoke, transform: `scale(${scale / DRAWN_AT})` }}>
                        {/* Reduced motion: the puffs stand where they are, one plume. */}
                        {Array.from({ length: PUFFS }, (_, k) => (
                            <span key={k} className="absolute -top-[11px] -left-[11px] size-[22px] animate-map-smoke rounded-full bg-[radial-gradient(closest-side,rgb(240_236_244),transparent)] motion-reduce:[animation-play-state:paused]" style={{ animationDelay: `${-((k + 0.4 + (chimney.x % 7) / 7) / PUFFS) * SMOKE_SECONDS}s` }} />
                        ))}
                    </span>
                ))}
            </div>
        );
    };
    return (
        <>
            {under && under !== top.light && layer(under, true, false)}
            {layer(top.light, top.there, under !== null)}
        </>
    );
}

/** The pin and the ring on the ground where the story is; the same in every light. */
function StoryMark({ at, scale }: { at: MapSpot; scale: number }) {
    return (
        <div aria-hidden="true" data-story-pin="" className="pointer-events-none">
            <span
                className="absolute h-10 w-[92px] animate-map-ring rounded-[50%] border-3 border-(--accent-fill) shadow-[0_0_12px_var(--accent-fill),inset_0_0_14px_color-mix(in_srgb,var(--accent-fill)_70%,transparent)] motion-reduce:animate-none"
                style={{ left: at.ring.x * scale, top: at.ring.y * scale, transform: `translate(-50%, -50%) scale(${scale / DRAWN_AT})` }}
            />
            <svg className="absolute" style={{ left: at.pin.x * scale - 17, top: at.pin.y * scale + (PIN_FOOT * scale) / DRAWN_AT - 43 }} width="34" height="44" viewBox="0 0 34 44">
                <path d="M17 43C10 31 2 26 2 16a15 15 0 0 1 30 0c0 10-8 15-15 27z" fill="var(--accent-fill)" stroke="var(--accent-text)" strokeWidth="2.5" />
                <circle cx="17" cy="16" r="6" fill="var(--accent-text)" />
            </svg>
        </div>
    );
}

/** One big Place: its ground and its plate answer as one. The keyboard's ring goes round the plate. */
function Spot({ spot, fit, onTap, onSeen }: { spot: PaintedSpot; fit: MapFit; onTap(on: Point | 'name'): void; onSeen(plate: Point & Size): void }) {
    const { at, name, state, story, href } = spot;
    const label = state === 'closed' ? `${name}. Not visited yet.` : [name, story].filter((one) => one !== null).join('. ') + '.';
    const look = story ? 'border-2 !border-(--accent-fill) px-3 py-1' : `border px-2.5 py-1 ${state === 'closed' ? 'border-dashed !text-painted-muted' : ''}`;
    const shared = {
        'aria-label': label,
        'data-spot': at.placeId,
        draggable: false,
        className: 'group bare-button absolute block cursor-pointer p-0 no-underline outline-none',
        style: { left: at.touch.left * fit.scale, top: at.touch.top * fit.scale, width: (at.touch.right - at.touch.left) * fit.scale, height: (at.touch.bottom - at.touch.top) * fit.scale },
        // By the keyboard only: a finger is where it looks already.
        onFocus: ({ currentTarget: target }: React.FocusEvent<HTMLElement>) => {
            const plate = target.querySelector<HTMLElement>('[data-plate]');
            if (plate && target.matches(':focus-visible')) onSeen({ x: target.offsetLeft + plate.offsetLeft, y: target.offsetTop + plate.offsetTop, width: plate.offsetWidth, height: plate.offsetHeight });
        },
        children: (
            <span
                data-plate=""
                className={`absolute z-10 flex w-max flex-col items-center rounded-lg group-focus-visible:outline-3 group-focus-visible:outline-offset-2 group-focus-visible:outline-on-picture-text ${PLATE} ${look}`}
                style={{ maxWidth: Math.max(fit.window.width * (story ? 0.72 : 0.6), 120) }}
            >
                <span className={`flex max-w-full items-center gap-1.5 ${story ? 'text-[1.0625rem] leading-tight font-semibold' : 'text-note leading-snug font-medium'}`}>
                    {state === 'closed' && <LockIcon size={14} className="flex-none" />}
                    <span className="truncate">{name}</span>
                </span>
                {story && <span className="text-center text-xs font-medium text-(--accent-fill)">{story}</span>}
            </span>
        ),
    };
    return (
        <li>
            {href && state === 'open' ? (
                <Link {...shared} href={href} />
            ) : (
                <button {...shared} type="button" aria-disabled={state === 'closed' ? true : undefined} onClick={(event) => onTap(event.detail === 0 ? 'name' : { x: event.clientX, y: event.clientY })} />
            )}
        </li>
    );
}
