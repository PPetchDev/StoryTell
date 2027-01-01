'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyboardEvent, ReactNode, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

import { ChevronLeftIcon, CloseIcon, LockIcon } from '@/components/icons';
import { warmOwnerSprite } from '@/components/map/room-parts';
import { NoWays, wayBack, Ways, WhoIsHere } from '@/components/map/ways';
import { Sheet } from '@/components/sheet/sheet';
import { apiFetch } from '@/lib/api';
import { lightOf, paintedArtPath, PaintedRoomInChat, tucksAway } from '@/lib/painted-room';
import { guestThings } from '@/lib/painted-seated';
import { Push, Said, Town, Usable } from '@/lib/painted-town';
import { Places } from '@/lib/places';
import { mapHref, roomHref, roomPath, RoomsList, RoomView, saveRoomState } from '@/lib/room';
import { characterSprite } from '@/lib/room-iso';
import { TextSize, useTextSize } from '@/lib/text-size';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { towardsStory, waysOf, wayToStory, whereTheStoryIs } from '@/lib/world-map';
import { OPENING, placedThings, RoomLoader } from './files';
import { leaving as left } from './leaving';
import { Badge } from './painter';
import { isWalkingKey, keyOf, Speed, Stage } from './stage';

// The painted Room (CONTEXT.md; brief 2026-12-29-valcrest-painted-room-brief): the picture fills the screen, and what a
// grid Room has around it (back, title, who is here, the pad) lies on top. The walking is lib/painted-town, the drawing
// painter.ts and the clock and hands stage.ts; this is the page around them. Nothing here changes the story (view only).

const FADE_MS = 250;
const LINE_MS = 600;
const SAVE_WAIT_MS = 400;
const CHIP_MS = 1500;

const PLATE = 'rounded-md border border-painted-line bg-painted-plate text-on-picture-text';
/** Over the picture the page's own accent ring is hard to see on yellow stone, so it stands on the plate's dark. */
const RING = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-painted-name';

const BADGE_PX = 56;
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Today's letter badge, and the owner's own, as a picture for the drawing: twice its size. */
function badge(name: string, letter: string | null): Badge {
    const picture = document.createElement('canvas');
    picture.width = picture.height = BADGE_PX;
    const pen = picture.getContext('2d')!;
    const middle = BADGE_PX / 2;
    pen.beginPath();
    pen.arc(middle, middle, middle - 2, 0, Math.PI * 2);
    pen.fillStyle = token(letter === null ? '--accent-fill' : '--surface-raised');
    pen.fill();
    pen.lineWidth = 4;
    pen.strokeStyle = token(letter === null ? '--accent' : '--line');
    pen.stroke();
    pen.fillStyle = token(letter === null ? '--accent-text' : '--text');
    if (letter === null) {
        pen.translate(12, 12);
        pen.scale(2, 2);
        pen.fill(new Path2D('M8 2.4a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2zM2.8 14c0-3 2.3-4.8 5.2-4.8s5.2 1.8 5.2 4.8z'));
    } else {
        pen.font = `700 26px ${getComputedStyle(document.body).fontFamily}`;
        pen.textAlign = 'center';
        pen.textBaseline = 'middle';
        pen.fillText(letter, middle, middle + 2);
    }
    return { name, picture };
}
const letterOf = (name: string) => Array.from(name.trim())[0]?.toUpperCase() ?? '?';

type Phase = { kind: 'loading'; share: number } | { kind: 'failed' } | { kind: 'open' };

interface Props {
    storyId: string;
    chatId: string;
    view: RoomView;
    painted: PaintedRoomInChat;
    /** Both null until they have come: only what is said of the story and of the Places inside needs them. */
    places: Places | null;
    rooms: RoomsList | null;
    from: number | null;
}

export function PaintedRoomScreen({ storyId, chatId, view, painted, places, rooms, from }: Props) {
    const router = useRouter();
    const reduced = useReducedMotion();
    const placeId = view.place.id;
    const [phase, setPhase] = useState<Phase>({ kind: 'loading', share: 0 });
    const [attempt, setAttempt] = useState(0);
    const [loader] = useState(() => new RoomLoader(painted.key, [...new Set(view.characters.flatMap((one) => characterSprite(one.name) ?? []))]));
    const [town, setTown] = useState<Town | null>(null);
    const stage = useRef<Stage | null>(null);

    const canvas = useRef<HTMLCanvasElement>(null);
    const picture = useRef<HTMLDivElement>(null);
    const topBar = useRef<HTMLElement>(null);
    const labelRef = useRef<HTMLButtonElement>(null);
    const wayRef = useRef<HTMLButtonElement>(null);
    const chipRef = useRef<HTMLDivElement>(null);
    const hintRef = useRef<HTMLDivElement>(null);
    const padRef = useRef<HTMLDivElement>(null);

    const [label, setLabel] = useState<{ usable: Usable; words: string } | null>(null);
    /** Until the first step: the door the way out goes through; 'none' while no door is open. */
    const [way, setWay] = useState<{ usable: Usable; words: string } | 'none' | null>(null);
    const [said, setSaid] = useState<Said | null>(null);
    const [chip, setChip] = useState<{ n: number; text: string } | null>(null);
    const [listOpen, setListOpen] = useState(false);
    const [walked, setWalked] = useState(false);
    const [hintTop, setHintTop] = useState<number | null>(null);
    const [cameBy, setCameBy] = useState(from !== null && reduced);
    const [saveFailed, setSaveFailed] = useState(false);
    const [leaving, setLeaving] = useState<{ name: string; phase: 'out' | 'line' } | null>(null);
    const [note, setNote] = useState({ n: 0, text: '' });
    const [currentPlaceId, setCurrentPlaceId] = useState(view.currentPlaceId);
    const [light, setLight] = useState(() => lightOf(painted.timeOfDay));
    const [speed, setSpeed] = useState<Speed | null>(null);
    const [showSpeed] = useState(() => new URLSearchParams(window.location.search).has('fps'));
    /** Where the label at first look leads, for a Town that is made while the pictures come. */
    const towards = useRef<readonly number[]>([]);
    useEffect(() => {
        towards.current = towardsStory(places?.places ?? [], placeId, currentPlaceId);
        if (townRef.current) townRef.current.towards = towards.current;
    }, [currentPlaceId, placeId, places]);
    /** The ring around the whole picture waits for a first key: opening the Room focuses the picture, whoever opened it. */
    const [keyed, setKeyed] = useState(false);

    const say = useCallback((text: string) => setNote((old) => ({ n: old.n + 1, text })), []);

    // ---- remembering where everyone stands, as a grid Room does --------------------------------------------------------

    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const townRef = useRef<Town | null>(null);
    const saveNow = useCallback(
        (keepalive = false, owner?: { col: number; row: number }) => {
            if (saveTimer.current) clearTimeout(saveTimer.current);
            saveTimer.current = null;
            if (!townRef.current) return;
            saveRoomState(storyId, chatId, placeId, townRef.current.spots(owner), keepalive).then(
                () => setSaveFailed(false),
                () => setSaveFailed(true),
            );
        },
        [chatId, placeId, storyId],
    );
    const saveSoon = useCallback(() => {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => saveNow(), SAVE_WAIT_MS);
    }, [saveNow]);

    // ---- opening -------------------------------------------------------------------------------------------------------

    /** What the Room calls back, always the newest: the Room itself is opened once. */
    const on = useRef({ enter: (_: { place: string; toPlaceId: number; step: { col: number; row: number } }) => {}, stopped: () => {} });
    useEffect(() => {
        on.current = {
            enter: (door) => {
                saveNow(true, door.step);
                say(`You walk into ${door.place}.`);
                // The grid Room behind the door draws the owner from other files: they come while the words are read.
                void warmOwnerSprite();
                const go = () => router.replace(roomHref(storyId, chatId, door.toPlaceId, placeId));
                left.through = { from: placeId, toPlaceId: door.toPlaceId, to: door.place };
                if (reduced) return go();
                setLeaving({ name: door.place, phase: 'out' });
                setTimeout(() => setLeaving({ name: door.place, phase: 'line' }), FADE_MS);
                setTimeout(go, FADE_MS + LINE_MS);
            },
            stopped: () => {
                saveSoon();
                // After what the stop itself uses: the talk box is then read, not the label.
                setTimeout(() => {
                    const now = townRef.current;
                    if (now?.current && !now.busy) say(`${now.label(now.current)}. Press E.`);
                });
            },
        };
    }, [chatId, placeId, reduced, router, saveNow, saveSoon, say, storyId]);

    useEffect(() => {
        const leave = new AbortController();
        const { signal } = leave;
        // What still comes after one has failed is kept for Try again, and changes nothing on the page.
        (async () => {
            const files = await loader.load(signal, (share) => !signal.aborted && setPhase((old) => (old.kind !== 'loading' || share - old.share < 0.02 ? old : { kind: 'loading', share })));
            // After the drawing was dropped the town goes on where it was: who stands where, and which doors are open now.
            const placed = placedThings(files.data, files.atlas);
            const things = [...placed, ...guestThings(files.data.townspeople, placed)];
            const next = townRef.current ?? new Town(
                files.data,
                painted,
                { owner: view.owner, from, characters: view.characters.map((one) => ({ id: one.characterId, name: one.name, at: one.col === null || one.row === null ? null : { col: one.col, row: one.row }, look: characterSprite(one.name) ?? `letter-${one.characterId}` })), hidden: (spot) => things.some((thing) => tucksAway(thing, spot)), pictures: new Set(Object.keys(files.atlas.rects)) },
                {
                    say: (words) => {
                        stage.current?.letGo();
                        setSaid(words);
                    },
                    enter: (door) => on.current.enter(door),
                    stopped: () => on.current.stopped(),
                    effect: (kind, at) => stage.current?.effect(kind, at),
                },
            );
            next.towards = towards.current;
            next.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const badges = [badge('owner', null), ...next.characters.map((one) => badge(one.look, letterOf(one.name)))];
            const opened = await Stage.open(
                canvas.current!,
                picture.current!,
                next,
                files,
                badges,
                () => ({ label: labelRef.current, way: wayRef.current, chip: chipRef.current, top: topBar.current, hint: hintRef.current, pad: padRef.current }),
                light,
                {
                    label: setLabel,
                    way: setWay,
                    inTheWay: ({ name }) => {
                        setChip((old) => ({ n: (old?.n ?? 0) + 1, text: `${name} is in the way.` }));
                        say(`${name} is in the way.`);
                    },
                    walked: () => setWalked(true),
                    tappedWhileTalking: () => setSaid(null),
                    hintAt: setHintTop,
                    speed: setSpeed,
                    lost: () => setPhase({ kind: 'failed' }),
                    back: () => setPhase({ kind: 'open' }),
                },
            );
            if (signal.aborted) return opened.close();
            stage.current = opened;
            townRef.current = next;
            setTown(next);
            setPhase({ kind: 'open' });
            const here = next.characters.map((one) => one.name);
            const doors = next.doors.flatMap((one) => (one.kind === 'door' ? [one.door.open ? one.door.place : `${one.door.place}, closed`] : []));
            say(`${view.place.name}. Here: ${here.length ? here.join(', ') : 'nobody'}. Doors: ${doors.length ? doors.join(', ') : 'none'}.`);
            // The first time a Chat opens this Room, or a new spot for somebody: remembered at once.
            if (view.owner === null || from !== null || view.characters.some((one) => one.col === null)) saveNow();
            // The Room is there: now those with a picture of their own, one after the other as they come. Whoever does not is left out.
            for (const [look, file] of Object.entries(files.data.townspeople.sheets ?? {})) {
                if (files.people.some((one) => one.look === look)) continue;
                void loader.person(look, file, signal).then((one) => (one && !signal.aborted ? opened.add(one) : undefined)).catch(() => {});
            }
        })().catch(() => {
            if (!signal.aborted) setPhase({ kind: 'failed' });
        });
        return () => {
            leave.abort();
            stage.current?.close();
            stage.current = null;
        };
        // Once a try: the Room keeps itself up to date after that.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attempt]);

    useEffect(() => {
        if (from !== null) window.history.replaceState(null, '', roomHref(storyId, chatId, placeId) + (showSpeed ? '?fps' : ''));
        const timer = setTimeout(() => setCameBy(false), 2000);
        return () => clearTimeout(timer);
    }, [chatId, from, placeId, showSpeed, storyId]);

    useEffect(() => stage.current?.setLight(light), [light, town]);
    useEffect(() => {
        if (townRef.current) townRef.current.reduced = reduced;
    }, [reduced, town]);

    // Away from the page: what stands where is saved. Back on it: the story may have moved on, its light and its doors.
    useEffect(() => {
        const onChange = () => {
            if (document.visibilityState === 'hidden') {
                if (townRef.current) saveNow(true);
                return;
            }
            apiFetch<RoomView>(roomPath(storyId, chatId, placeId)).then(
                (now) => {
                    if (!now.painted) return;
                    setCurrentPlaceId(now.currentPlaceId);
                    townRef.current?.follow(now.painted);
                    setLight(lightOf(now.painted.timeOfDay));
                },
                () => {},
            );
        };
        document.addEventListener('visibilitychange', onChange);
        return () => document.removeEventListener('visibilitychange', onChange);
    }, [chatId, placeId, saveNow, storyId]);
    useEffect(
        () => () => {
            if (saveTimer.current) saveNow(true);
        },
        [saveNow],
    );

    useEffect(() => {
        const onKey = () => setKeyed(true);
        window.addEventListener('keydown', onKey, { capture: true, once: true });
        return () => window.removeEventListener('keydown', onKey, { capture: true });
    }, []);

    useEffect(() => {
        if (!chip) return;
        const timer = setTimeout(() => setChip(null), CHIP_MS);
        return () => clearTimeout(timer);
    }, [chip]);

    // ---- using things ----------------------------------------------------------------------------------------------------

    const closeTalk = useCallback(() => setSaid(null), []);
    const talked = useRef(false);
    useEffect(() => {
        if (said) {
            talked.current = true;
            return;
        }
        if (!talked.current) return;
        talked.current = false;
        townRef.current?.listenAgain();
        picture.current?.focus({ preventScroll: true });
    }, [said]);

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.ctrlKey || event.metaKey || event.altKey || !town) return;
        const key = keyOf(event);
        if (key === 'e') {
            if (!event.repeat && town.current) town.use(town.current);
        } else if (event.repeat ? !isWalkingKey(key) : !stage.current?.keyDown(key)) return;
        event.preventDefault();
    };

    const walkToUse = (usable: Usable | undefined) => {
        setListOpen(false);
        // Once the sheet has given the focus back.
        setTimeout(() => {
            picture.current?.focus({ preventScroll: true });
            if (usable) stage.current?.walkToUse(usable);
        });
    };

    const storyLine = whereTheStoryIs(places?.places ?? [], placeId, currentPlaceId);
    /** Into a Place that no door here leads to: at once. */
    const goInto = (to: { placeId: number; name: string }) => {
        saveNow(true);
        say(`You walk into ${to.name}.`);
        left.through = { from: placeId, toPlaceId: to.placeId, to: to.name };
        router.replace(roomHref(storyId, chatId, to.placeId, placeId));
    };
    const storyWay = () => wayToStory(places?.places ?? [], placeId, currentPlaceId, town?.doors.map((one) => one.door) ?? []);
    const goToStory = () => {
        const to = storyWay();
        if (to?.by === 'door') walkToUse(town?.doors.find((one) => one.door === to.door));
        else if (to?.by === 'inside') goInto(to);
        else if (to) router.push(mapHref(storyId, chatId));
    };
    const open = phase.kind === 'open' && town !== null;
    // Opened, or back after a failure whose own button had the focus: the keys work at once.
    useEffect(() => {
        const { activeElement } = document;
        if (open && (activeElement === null || activeElement === document.body)) picture.current?.focus({ preventScroll: true });
    }, [open]);
    const back = wayBack(storyId, chatId, placeId, places);
    const onBack = () => {
        if (back.bigger) left.through = { from: placeId, toPlaceId: back.bigger.id, to: back.bigger.name };
    };
    const noWayOut = way === 'none';
    const showHint = open && !said && (saveFailed || cameBy || noWayOut || !walked);
    useEffect(() => stage.current?.overlayChanged(), [open, said, showHint, hintTop, saveFailed, storyLine, walked, noWayOut, cameBy]);

    return (
        <main data-painted-room={painted.key} data-light={light} className="fixed inset-0 left-(--rail-width) isolate m-0 max-w-none z-raised overflow-hidden overscroll-none bg-viewer-stage font-sans text-on-picture-text select-none [-webkit-touch-callout:none]">
            {phase.kind !== 'failed' && from === null && (
                // Somebody who comes through a door stands elsewhere: their words cover the page instead (below).
                // 800 px of the drawing from top to bottom, and no smaller than the drawing's own scale (startZoom), so nothing jumps when that comes.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={paintedArtPath(painted.key, OPENING)} alt="" className="absolute top-1/2 left-0 h-[max(100%,800px)] w-full max-w-none -translate-y-1/2 object-cover min-[700px]:h-[max(100%,840px)]" draggable={false} />
            )}
            {/* A new one for every try: a canvas whose drawing the phone dropped may never draw again. */}
            <canvas key={attempt} ref={canvas} aria-hidden="true" className={`absolute inset-0 size-full ${from === null ? 'motion-safe:transition-opacity motion-safe:duration-250' : ''} ${open ? 'opacity-100' : 'opacity-0'}`} />

            {/* Back or Close is first for the keyboard and last to the eye on a wide screen. */}
            <header ref={topBar} className="pointer-events-none absolute inset-x-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-popover flex items-start gap-2 *:pointer-events-auto max-lg:pl-[env(safe-area-inset-left)] max-lg:pr-[env(safe-area-inset-right)]">
                <Link href={mapHref(storyId, chatId)} aria-label="Close" className={`${PLATE} ${RING} press order-3 hidden size-[3.25rem] flex-none place-items-center lg:grid ${open ? '' : 'ml-auto'}`}>
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
                <div className={`${PLATE} order-1 flex min-h-[3.25rem] min-w-0 items-center max-lg:pr-4 lg:px-4`}>
                    <Link href={back.href} aria-label={back.words} onClick={onBack} className={`press ${RING} grid size-11 flex-none place-items-center rounded-md text-on-picture-text lg:hidden`}>
                        <ChevronLeftIcon size={22} strokeWidth={2} />
                    </Link>
                    <div className="min-w-0 py-1">
                        <h1 className="m-0 text-lg leading-tight font-semibold not-italic [overflow-wrap:anywhere]">{view.place.name}</h1>
                        {phase.kind !== 'failed' && storyLine &&
                            (open && storyWay() ? (
                                // As high as a finger, over the name, which is no button.
                                <button type="button" data-story-chip="" className={`bare-button relative m-0 block cursor-pointer p-0 text-left text-xs leading-snug text-painted-muted underline underline-offset-2 [overflow-wrap:anywhere] before:absolute before:-inset-x-2 before:-top-6 before:-bottom-2 ${RING}`} onClick={goToStory}>
                                    {storyLine}
                                </button>
                            ) : (
                                <p data-story-chip="" className="m-0 line-clamp-2 text-xs leading-snug text-painted-muted [overflow-wrap:anywhere]">{storyLine}</p>
                            ))}
                    </div>
                </div>
                {open && (
                    <button type="button" aria-haspopup="dialog" className={`${PLATE} ${RING} press order-2 ml-auto min-h-[3.25rem] flex-none cursor-pointer px-3.5 text-md font-semibold`} onClick={() => setListOpen(true)}>
                        In this Place
                    </button>
                )}
            </header>

            <div
                ref={picture}
                role="application"
                aria-label={view.place.name}
                tabIndex={open ? 0 : -1}
                onKeyDown={onKeyDown}
                onKeyUp={(event) => stage.current?.keyUp(keyOf(event))}
                className={`absolute inset-0 touch-none ${open ? 'cursor-pointer' : ''} ${keyed ? 'focus-visible:outline-3 focus-visible:-outline-offset-4 focus-visible:outline-painted-name' : 'outline-none'}`}
            />

            {open && label && !said && (
                <button
                    ref={labelRef}
                    type="button"
                    data-words={label.words}
                    data-label=""
                    className={`${PLATE} ${RING} press invisible absolute top-0 left-0 z-raised flex min-h-11 max-w-[calc(100%-1.25rem)] cursor-pointer items-center gap-2 px-3.5 py-1.5 text-note font-medium`}
                    onClick={() => town?.use(label.usable)}
                >
                    <kbd className="hidden rounded-sm border border-painted-line px-1.5 py-0.5 font-sans text-xs leading-none font-semibold pointer-fine:inline">E</kbd>
                    {label.usable.kind === 'door' && !label.usable.door.open && <LockIcon size={16} className="flex-none text-painted-muted" />}
                    <span className="min-w-0">{label.words}</span>
                </button>
            )}
            {open && way && way !== 'none' && !said && (
                <button
                    ref={wayRef}
                    type="button"
                    data-words={way.words}
                    data-way=""
                    className={`${PLATE} ${RING} press invisible absolute top-0 left-0 z-raised flex min-h-11 max-w-[calc(100%-1.25rem)] cursor-pointer items-center px-3.5 py-1.5 text-note font-medium`}
                    onClick={() => walkToUse(way.usable)}
                >
                    <span className="min-w-0">{way.words}</span>
                </button>
            )}
            {chip && (
                <div key={chip.n} ref={chipRef} data-chip="" aria-hidden="true" className={`${PLATE} pointer-events-none invisible absolute top-0 left-0 z-raised w-max max-w-56 px-3 py-1.5 text-sm`}>
                    {chip.text}
                </div>
            )}

            {phase.kind === 'loading' && from === null && (
                <div role="status" className="absolute inset-0 grid place-content-center justify-items-center gap-4 [text-shadow:0_1px_6px_var(--painted-plate)]">
                    <p className="m-0 text-md font-semibold">Opening the Place…</p>
                    <div className="h-1 w-44 overflow-hidden rounded-full bg-painted-plate" aria-hidden="true">
                        <div data-progress="" className="h-full origin-left bg-painted-name" style={{ transform: `scaleX(${phase.share})` }} />
                    </div>
                </div>
            )}
            {phase.kind === 'failed' && (
                <div role="alert" className="picture-keys absolute inset-0 grid bg-painted-plate place-content-center justify-items-center gap-3 px-4 text-center">
                    <p className="m-0 text-md font-semibold">Couldn&apos;t open this Place.</p>
                    <div className="flex flex-wrap justify-center gap-2">
                        <button
                            type="button"
                            className="button button-quiet button-small"
                            onClick={() => {
                                setPhase({ kind: 'loading', share: 0 });
                                setLabel(null);
                                setWay(null);
                                setSaid(null);
                                setAttempt((count) => count + 1);
                            }}
                        >
                            Try again
                        </button>
                        <Link href={back.href} className="button button-quiet button-small" onClick={onBack}>
                            {back.words}
                        </Link>
                    </div>
                </div>
            )}

            {open && !said && (
                <div className="picture-keys">
                    {/* The pad's own width stays free beside it, at the bottom and under the title alike. */}
                    <div
                        ref={hintRef}
                        data-hint=""
                        className={showHint ? `${PLATE} absolute left-4 max-w-[calc(100%-2rem-92px-1rem)] px-3 py-2 text-sm leading-snug ${hintTop === null ? 'bottom-[calc(1rem+env(safe-area-inset-bottom))]' : ''}` : 'hidden'}
                        style={hintTop === null ? undefined : { top: hintTop }}
                    >
                        {saveFailed ? (
                            <div role="status" className="flex flex-wrap items-center gap-2">
                                <span>Couldn&apos;t remember where you stand.</span>
                                <button type="button" className="button button-small button-quiet" onClick={() => saveNow()}>
                                    Try again
                                </button>
                            </div>
                        ) : cameBy ? (
                            `You walk into ${view.place.name}`
                        ) : noWayOut ? (
                            // Every Room has a way back: whoever finds no open door is given it here.
                            <div data-no-way-out="" className="flex flex-col items-start gap-2">
                                <span>No door here is open yet. You can look around, or go back.</span>
                                <Link href={back.href} className="button button-quiet button-small !m-0" onClick={onBack}>
                                    {back.words}
                                </Link>
                            </div>
                        ) : (
                            <>
                                <span className="pointer-fine:hidden">Tap to walk, or hold the arrows. Tap a label to use it.</span>
                                <span className="hidden pointer-fine:inline">Tap or click to walk, or use the arrow keys. E talks, enters and uses things. Scroll to look closer.</span>
                            </>
                        )}
                    </div>
                    <Pad ref={padRef} onDown={(push) => stage.current?.padDown(push)} onUp={() => stage.current?.padUp()} onTap={(push) => town.tapPush(push)} />
                </div>
            )}

            {open && said && <Talk said={said} onClose={closeTalk} toChat={said.inChat ? `/stories/${storyId}/chats/${chatId}` : null} topFor={(box) => stage.current?.talkTop(box) ?? null} />}
            {showSpeed && speed && (
                <p data-speed="" className={`${PLATE} pointer-events-none absolute top-[calc(5rem+env(safe-area-inset-top))] right-3 m-0 px-2.5 py-1 text-xs tabular-nums`}>
                    {Math.round(speed.fps)} fps, lowest {Math.round(speed.lowest)}
                    <br />
                    left out: {speed.without.length ? speed.without.join(', ') : 'nothing'}
                </p>
            )}

            {/* The same words on the same ground as the Room they left ended on, until this one is there; over all but the title and its way back. */}
            {from !== null && phase.kind !== 'failed' && (
                <div data-arriving="" aria-hidden={open} className={`pointer-events-none absolute inset-0 z-raised grid place-items-center bg-bg text-text motion-safe:transition-opacity motion-safe:duration-250 ${open ? 'opacity-0' : ''}`}>
                    <p role="status" className="m-0 px-4 text-center text-md font-semibold [overflow-wrap:anywhere]">You walk into {view.place.name}</p>
                    <div className="absolute top-[calc(50%+1.75rem)] h-1 w-44 overflow-hidden rounded-full bg-quiet-fill" aria-hidden="true">
                        {phase.kind === 'loading' && <div data-progress="" className="h-full origin-left bg-accent-fill" style={{ transform: `scaleX(${phase.share})` }} />}
                    </div>
                </div>
            )}
            <div aria-hidden="true" data-veil="" className={`pointer-events-none absolute inset-0 z-popover grid place-items-center bg-bg text-text motion-safe:transition-opacity motion-safe:duration-250 ${leaving ? 'opacity-100' : 'opacity-0'}`}>
                {leaving?.phase === 'line' && <p className="m-0 px-4 text-center text-md font-semibold [overflow-wrap:anywhere]">You walk into {leaving.name}</p>}
            </div>
            <p role="status" aria-live="polite" className="sr-only" data-live="">
                {note.text}
                {note.n % 2 === 0 ? '' : '\u200b'}
            </p>

            {listOpen && town && (
                <Sheet label="In this Place" title="In this Place" onClose={() => setListOpen(false)}>
                    <Lists town={town} name={view.place.name} placeId={placeId} current={currentPlaceId} places={places} rooms={rooms} back={back} onPick={walkToUse} onGo={goInto} say={say} />
                </Sheet>
            )}
        </main>
    );
}

/** What is said, by this device's text size: 17 px is the usual one here. */
const SAID_SIZE: Record<TextSize, string> = { S: 'text-base', M: 'text-[1.0625rem]', L: 'text-xl' };

/** One thing said, and Close. The town goes on behind it. */
function Talk({ said, onClose, toChat, topFor }: { said: Said; onClose(): void; toChat: string | null; topFor(atBottom: DOMRect): number | null }) {
    const box = useRef<HTMLDivElement>(null);
    const close = useRef<HTMLButtonElement>(null);
    const size = useTextSize();
    useEffect(() => close.current?.focus({ preventScroll: true }), []);
    // At the bottom, unless the owner stands there: then under the title. Measured before it is seen, and again when the phone turns.
    const place = useEffectEvent(() => {
        const { style } = box.current!;
        style.top = style.bottom = '';
        const top = topFor(box.current!.getBoundingClientRect());
        if (top !== null) Object.assign(style, { top: `${top}px`, bottom: 'auto' });
    });
    useLayoutEffect(() => {
        place();
        // After the picture itself has taken its new size.
        const onResize = () => requestAnimationFrame(() => requestAnimationFrame(() => box.current && place()));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [said, size]);
    return (
        <div
            ref={box}
            role="dialog"
            aria-labelledby="painted-talk-name"
            aria-describedby="painted-talk-line"
            data-talk=""
            className={`${PLATE} picture-keys absolute bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-1/2 z-raised flex max-h-[45%] w-[calc(100%-1.5rem)] max-w-[680px] -translate-x-1/2 flex-col px-4.5 pt-4 pb-3.5`}
            onKeyDown={(event) => {
                const key = keyOf(event);
                if (event.repeat || !(key === 'Escape' || key === 'e' || isWalkingKey(key))) return;
                event.preventDefault();
                onClose();
            }}
        >
            <p id="painted-talk-name" className="m-0 mb-1 flex-none text-note font-semibold text-painted-name">
                {said.name}
            </p>
            <div id="painted-talk-line" className={`min-h-0 overflow-y-auto overscroll-contain font-story leading-normal text-pretty select-text ${SAID_SIZE[size]}`}>
                <p className="m-0">{said.line}</p>
                {said.more && <p className="m-0 mt-2 text-note text-painted-muted">{said.more}</p>}
            </div>
            <div className="mt-3 flex flex-none flex-wrap gap-2">
                {toChat && (
                    <Link href={toChat} className="button button-quiet button-small !m-0">
                        Back to the Chat
                    </Link>
                )}
                <button ref={close} type="button" className="button button-quiet button-small !m-0" onClick={onClose}>
                    Close
                </button>
            </div>
        </div>
    );
}

const PAD: Array<{ push: Push; glyph: string; name: string }> = [
    { push: { cols: -1, rows: 0 }, glyph: '↖', name: 'Walk up and left' },
    { push: { cols: 0, rows: -1 }, glyph: '↗', name: 'Walk up and right' },
    { push: { cols: 0, rows: 1 }, glyph: '↙', name: 'Walk down and left' },
    { push: { cols: 1, rows: 0 }, glyph: '↘', name: 'Walk down and right' },
];

/** A grid Room's four keys, but held they walk on without a stop. A short tap is one tile. */
function Pad({ ref, onDown, onUp, onTap }: { ref: React.Ref<HTMLDivElement>; onDown(push: Push): void; onUp(): void; onTap(push: Push): void }) {
    return (
        <div ref={ref} role="group" aria-label="Walk" data-dpad="" className="absolute right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] grid grid-cols-[repeat(2,44px)] grid-rows-[repeat(2,44px)] gap-1">
            {PAD.map(({ push, glyph, name }) => (
                <button
                    key={name}
                    type="button"
                    aria-label={name}
                    title={name}
                    className="button button-quiet press !m-0 grid size-11 !min-h-11 !min-w-11 touch-none place-items-center !p-0"
                    // The picture keeps the focus, so the keys go on working beside the mouse.
                    onMouseDown={(event) => event.preventDefault()}
                    onContextMenu={(event) => event.preventDefault()}
                    onPointerDown={(event) => {
                        if (event.pointerType === 'mouse' && event.button !== 0) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        onDown(push);
                    }}
                    onPointerUp={onUp}
                    onPointerCancel={onUp}
                    onLostPointerCapture={onUp}
                    onClick={(event) => {
                        if (event.detail === 0) onTap(push);
                    }}
                >
                    <span aria-hidden="true" className="text-sm leading-none">
                        {glyph}
                    </span>
                </button>
            ))}
        </div>
    );
}

const Heading = ({ children }: { children: ReactNode }) => <h3 className="m-0 mt-4 mb-1.5 text-md font-bold text-muted">{children}</h3>;
const ROW = 'button button-quiet button-small !m-0 w-full !justify-start text-left';

/** Everything the picture holds, without walking by hand: a row walks the owner there and uses it. */
function Lists({ town, name, placeId, current, places, rooms, back, onPick, onGo, say }: { town: Town; name: string; placeId: number; current: number | null; places: Places | null; rooms: RoomsList | null; back: { href: string; words: string }; onPick(usable: Usable | undefined): void; onGo(to: { placeId: number; name: string }): void; say(words: string): void }) {
    const doors = town.doors.map((one) => one.door);
    // While the Places have not come, or never do, the doors say their own names.
    const known = places?.places ?? doors.map((door) => ({ id: door.toPlaceId, name: door.place, insideId: null }));
    const ways = waysOf(placeId, doors, { places: known, rooms: rooms?.places ?? [], current });
    const walkTo = (door: (typeof doors)[number]) => onPick(town.doors.find((one) => one.door === door));
    const [people] = useState(() => town.folk);
    // They go in and out while the list is open.
    const namesOutside = useCallback(() => people.flatMap((person) => (town.personNamed(person.name) ? [person.name] : [])).join('\n'), [people, town]);
    const [outside, setOutside] = useState(namesOutside);
    useEffect(() => {
        const timer = setInterval(() => setOutside(namesOutside()), 1000);
        return () => clearInterval(timer);
    }, [namesOutside]);
    const isOutside = (name: string) => outside.split('\n').includes(name);
    return (
        <div className="pb-2">
            <WhoIsHere characters={town.characters.map((one) => ({ characterId: one.id, name: one.name }))} />
            {town.across.map((one) => (
                <button key={one.who.id} type="button" className={`${ROW} mt-1.5!`} onClick={() => onPick(one)}>
                    {town.label(one)}
                </button>
            ))}
            <Ways name={name} ways={ways} heading="h3" say={say} onGo={(row) => (row.door ? walkTo(row.door) : onGo(row))} onClosed={(row) => walkTo(row.door)} />
            {ways.inside.length + ways.out.length === 0 && <NoWays href={back.href} words={back.words} />}
            <section aria-label="Things to use">
                <Heading>Things to use ({town.things.length})</Heading>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {town.things.map((usable) =>
                        usable.kind === 'thing' ? (
                            <li key={usable.use.key}>
                                <button type="button" className={ROW} onClick={() => onPick(usable)}>
                                    {usable.use.name}
                                </button>
                            </li>
                        ) : null,
                    )}
                </ul>
            </section>
            {people.length > 0 && (
                <section aria-label="Townspeople">
                    <Heading>Townspeople ({people.length})</Heading>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                        {people.map((person) => (
                            <li key={person.key}>
                                {isOutside(person.name) ? (
                                    <button type="button" className={ROW} onClick={() => onPick(town.personNamed(person.name))}>
                                        {person.name}
                                    </button>
                                ) : (
                                    <div className="flex min-h-11 flex-col justify-center rounded-md border border-dashed border-line bg-quiet-fill px-3 py-1">
                                        <span className="text-muted [overflow-wrap:anywhere]">{person.name}</span>
                                        <span className="text-sm text-faint">{town.data.indoors ? 'Not here right now.' : 'Not outside right now.'}</span>
                                    </div>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
