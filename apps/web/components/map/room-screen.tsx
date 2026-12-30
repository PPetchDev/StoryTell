'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';

import { useApiQuery } from '@/components/connection';
import { ChevronLeftIcon, CloseIcon } from '@/components/icons';
import { BadgeStand, CharacterStand, DoorBox, DPad, GhostRing, IsoFloor, OwnerBadge, OwnerSprite, PieceBox, SPRITE_FRAME_MS, TapRing, TileChip, useOwnerSprite, Walker, warmOwnerSprite } from '@/components/map/room-parts';
import { Locator, MapView, ROOM_WINDOW_CLASS, useMapWindow } from '@/components/map/map-window';
import { leaving } from '@/components/map/painted/leaving';
import { NoWays, wayBack, Ways, WhoIsHere } from '@/components/map/ways';
import { ApiError, apiFetch } from '@/lib/api';
import { ISO_H, ISO_SPRITE, ISO_WALL_H, ISO_W, ISO_WORLD_H, ISO_WORLD_W, IsoDrawable, isoBox, isoCellAt, isoCentre, isoDepth, isoDoorAt, isoDrawOrder, isoTap, ownerHidden, pieceHeight } from '@/lib/room-iso';
import { Box, clearSpot, leavesAt, Point } from '@/lib/painted-way';
import { chatPlacesPath, Places } from '@/lib/places';
import { mapHref, ROOM_NOT_OPEN, roomHref, RoomsList, roomPath, roomsPath, RoomView, saveRoomState } from '@/lib/room';
import {
    aheadWords,
    blockedText,
    Thing,
    Dir,
    doorSide,
    doorstepTiles,
    facing,
    floorplan,
    followScroll,
    inwardOf,
    isWalkable,
    keepOrReroll,
    nextTile,
    Occupants,
    ownerStart,
    planDoor,
    planTap,
    RoomDoor,
    RoomLayout,
    RoomPiece,
    routeBlocked,
    sameTile,
    spotWords,
    STEP_MS,
    stepFrom,
    thingAt,
    Tile,
    tileKey,
    TapPlan,
    wanderDelay,
    wanderPath,
} from '@/lib/room-walk';
import { firstWay, towardsStory, waysOf, wayToStory, whereTheStoryIs } from '@/lib/world-map';

// The Room (CONTEXT.md; brief 2026-12-21-room-isometric-brief): a Place's floor, furniture, doors and who is
// there, drawn as an isometric 2:1 room. The owner walks; nothing here changes the Chat's Place, the story,
// memory or a Turn (view only). The locked grid (15 x 18 tiles) and the 482 x 578 window are untouched.

/** Its own code: a grid Room never loads it. */
const PaintedRoomScreen = dynamic(() => import('@/components/map/painted/painted-room-screen').then((module) => module.PaintedRoomScreen), { ssr: false });
const PlacePictureScreen = dynamic(() => import('@/components/map/place-picture-screen').then((module) => module.PlacePictureScreen), { ssr: false });

const ROOM_CANVAS = { w: ISO_WORLD_W, h: ISO_WORLD_H };
const CHIP_MS = 1500;
/** A finger beside or above a door in a back wall, off the Floor, still means the door. */
const DOOR_SLACK = 12;
const CLOSED_CHIP_MS = 2000;
const FADE_MS = 250;
const LINE_MS = 600;
const SAVE_WAIT_MS = 400;

const motionQuery = '(prefers-reduced-motion: reduce)';
function useReducedMotion(): boolean {
    return useSyncExternalStore(
        (onChange) => {
            const query = window.matchMedia(motionQuery);
            query.addEventListener('change', onChange);
            return () => query.removeEventListener('change', onChange);
        },
        () => window.matchMedia(motionQuery).matches,
        () => false,
    );
}

/** The page frame: back or close, the Place's name, and the chip that says where the story is, a way there when `onChip` is given. */
function Frame({ storyId, chatId, title, chip, onChip, back = wayBack(storyId, chatId, null, null), children }: { storyId: string; chatId: string; title: string; chip?: string | null; onChip?: () => void; back?: { href: string; words: string }; children: ReactNode }) {
    return (
        <main className="mx-auto w-full max-w-[45rem] lg:max-w-[60rem]">
            <header className="flex items-center gap-2 max-lg:-mx-2">
                <Link href={back.href} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text lg:hidden" aria-label={back.words}>
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <h1 className="m-0 min-w-0 flex-1 text-xl [overflow-wrap:anywhere] lg:pl-2 font-semibold not-italic">{title}</h1>
                <Link href={mapHref(storyId, chatId)} className="bare-button press focus-ring hidden size-11 flex-none place-items-center rounded-full text-muted lg:grid" aria-label="Close">
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
            </header>
            {chip && (
                <p data-story-chip="" className="mt-1 mb-3 text-xs text-muted max-lg:px-2 lg:px-2">
                    {onChip ? (
                        <button type="button" className="bare-button press focus-ring min-h-11 cursor-pointer text-left text-sm font-semibold text-text underline underline-offset-2 [overflow-wrap:anywhere]" onClick={onChip}>
                            {chip}
                        </button>
                    ) : (
                        <span className="chip chip-muted [overflow-wrap:anywhere]">{chip}</span>
                    )}
                </p>
            )}
            {children}
        </main>
    );
}

/** Something the room cannot show: its words and the way back. */
function Message({ storyId, chatId, title, text, onRetry }: { storyId: string; chatId: string; title: string; text: string; onRetry?: () => void }) {
    return (
        <Frame storyId={storyId} chatId={chatId} title={title}>
            <div className={`${ROOM_WINDOW_CLASS} grid place-items-center px-4`}>
                <div role="alert" className="grid justify-items-center gap-3 text-center">
                    <p className="m-0 text-md font-semibold">{text}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                        {onRetry && (
                            <button type="button" className="button button-quiet min-h-11" onClick={onRetry}>
                                Try again
                            </button>
                        )}
                        <Link href={mapHref(storyId, chatId)} className="button button-quiet min-h-11">
                            Back to the World Map
                        </Link>
                    </div>
                </div>
            </div>
        </Frame>
    );
}

export function RoomScreen({ storyId, chatId, placeId, from }: { storyId: string; chatId: string; placeId: string; from: number | null }) {
    const view = useApiQuery<RoomView>(roomPath(storyId, chatId, placeId));
    const rooms = useApiQuery<RoomsList>(roomsPath(storyId, chatId));
    const places = useApiQuery<Places>(chatPlacesPath(storyId, chatId));

    // The owner's sprite loads while the rest of the room's data loads, so it never flashes in (brief section 5). Not before
    // the Room is known to be a grid one: a painted Room has the same pictures on one sheet, and would load them twice.
    const grid = view.status === 'ready' && !view.data.painted;
    useEffect(() => {
        if (grid) void warmOwnerSprite();
    }, [grid]);

    if (view.status === 'ready' && view.data.painted) {
        return <PaintedRoomScreen storyId={storyId} chatId={chatId} view={view.data} painted={view.data.painted} places={places.status === 'ready' ? places.data : null} rooms={rooms.status === 'ready' ? rooms.data : null} from={from} />;
    }

    const failed = [view, rooms, places].find((one) => one.status === 'error');
    if (failed && failed.status === 'error') {
        const error: ApiError = failed.error;
        const retry = () => {
            view.retry();
            rooms.retry();
            places.retry();
        };
        if (error.code === ROOM_NOT_OPEN) {
            return <Message storyId={storyId} chatId={chatId} title="Place" text="You haven't been to this Place yet." />;
        }
        if (error.status === 404) return <Message storyId={storyId} chatId={chatId} title="Place" text="This Place isn't here any more." />;
        return <Message storyId={storyId} chatId={chatId} title="Place" text="Couldn't open this Place." onRetry={retry} />;
    }
    if (view.status !== 'ready' || rooms.status !== 'ready' || places.status !== 'ready') {
        // Out of a painted Room or into one, which fills the page: the last words stay until this one is there.
        if (leaving.through && leaving.through.from === from && String(leaving.through.toPlaceId) === placeId) {
            return (
                <main data-painted-room="" className="fixed inset-0 left-(--rail-width) z-raised m-0 grid max-w-none place-items-center bg-bg font-sans text-text">
                    <p role="status" className="m-0 px-4 text-center text-md font-semibold [overflow-wrap:anywhere]">
                        You walk into {leaving.through.to}
                    </p>
                </main>
            );
        }
        return (
            <Frame storyId={storyId} chatId={chatId} title="Place">
                <div className="lg:grid lg:grid-cols-[482px_minmax(0,1fr)] lg:gap-8">
                    <div className={`${ROOM_WINDOW_CLASS} grid place-items-center`} role="status">
                        <p className="m-0 text-md text-muted">Opening the Place…</p>
                    </div>
                    <div className="mt-3 flex justify-end">
                        <DPad onStep={() => {}} disabled />
                    </div>
                </div>
            </Frame>
        );
    }
    // Nobody has laid it out: there is a picture to look at, and no bare floor to be lost on.
    if (!view.data.room || view.data.room.pieces.length === 0) return <PlacePictureScreen key={placeId} storyId={storyId} chatId={chatId} view={view.data} rooms={rooms.data} places={places.data} />;
    return <Room key={placeId} storyId={storyId} chatId={chatId} view={view.data} rooms={rooms.data} places={places.data} from={from} />;
}

interface Walking {
    id: number;
    name: string;
    tile: Tile;
    dir: Dir;
    path: Tile[];
    moveAt: number;
    wanderAt: number;
    /** On the move, from the first step to the end of the last slide: its walk frames play. */
    walking: boolean;
}

interface Sim {
    owner: Tile;
    dir: Dir;
    path: Tile[];
    goal: { target: Tile } | { door: RoomDoor } | null;
    /** Walk to this closed door's doorstep, then say it is closed. */
    pendingClosed: RoomDoor | null;
    ownerMoveAt: number;
    /** When the owner's walk frames started: a route restarts them, a single step plays one loop. */
    walkAt: number;
    walkers: Walking[];
    busy: boolean;
    /** The owner has taken a step since the Room opened. */
    stepped: boolean;
}

interface ChipState {
    id: number;
    text: string;
    more?: string;
    tile: Tile;
    /** The chip of a piece sits over that piece's top face, not the cell's. */
    piece?: { w: number; h: number; height: number };
}

type ChipSpec = Omit<ChipState, 'id'>;

/** What draws on the Floor: a piece, a Character, or the owner, each with the box its depth comes from. */
type Drawable =
    | (IsoDrawable & { kind: 'piece'; box: RoomPiece; piece: RoomPiece })
    | (IsoDrawable & { kind: 'character'; box: Tile; walker: Walking })
    | (IsoDrawable & { kind: 'owner'; box: Tile });

/** Where a blocked chip sits: over the blocked piece's top face, so it never covers the piece. */
function chipAt(thing: Thing, tile: Tile, shown: { text: string; more?: string }): ChipSpec {
    if (thing.kind === 'piece') return { text: shown.text, tile: { col: thing.piece.col, row: thing.piece.row }, more: shown.more, piece: { w: thing.piece.w, h: thing.piece.h, height: pieceHeight(thing.piece.piece) } };
    return { text: shown.text, tile, more: shown.more };
}

function Room({ storyId, chatId, view, rooms, places, from }: { storyId: string; chatId: string; view: RoomView; rooms: RoomsList; places: Places; from: number | null }) {
    const router = useRouter();
    const reduced = useReducedMotion();
    const spriteReady = useOwnerSprite();
    const placeId = view.place.id;
    const placeName = useCallback((id: number) => places.places.find((one) => one.id === id)?.name ?? 'another Place', [places]);
    const openById = useMemo(() => new Map(rooms.places.map((one) => [one.id, one.open])), [rooms]);

    // The layout: a door to a Place that is gone is hidden; each door knows whether its Place is open.
    const layout = useMemo<RoomLayout>(
        () => ({
            pieces: view.room?.pieces ?? [],
            doors: (view.room?.doors ?? []).filter((door) => places.places.some((one) => one.id === door.toPlaceId)).map((door) => ({ ...door, open: openById.get(door.toPlaceId) ?? false })),
        }),
        [view, places, openById],
    );
    const plan = useMemo(() => floorplan(layout), [layout]);

    // Where everyone stands when the room opens: saved spots that are still free, else rolled; the owner last.
    const [start] = useState(() => {
        const taken: Tile[] = [];
        let rolled = false;
        const walkers: Walking[] = [];
        for (const character of view.characters) {
            const saved = character.col !== null && character.row !== null ? { col: character.col, row: character.row } : null;
            const tile = keepOrReroll(plan, saved, taken, Math.random);
            if (!tile) continue;
            if (!saved || !sameTile(saved, tile)) rolled = true;
            taken.push(tile);
            walkers.push({ id: character.characterId, name: character.name, tile, dir: 'down', path: [], moveAt: 0, wanderAt: performance.now() + wanderDelay(Math.random, false), walking: false });
        }
        const owner = ownerStart(plan, view.owner, from, taken);
        const sim: Sim = { owner, dir: 'down', path: [], goal: null, pendingClosed: null, ownerMoveAt: 0, walkAt: 0, walkers, busy: false, stepped: false };
        return { sim, rolled: rolled || view.owner === null || from !== null };
    });
    const sim = start.sim;
    const [, bump] = useReducer((count: number) => count + 1, 0);

    const centre = isoCentre(sim.owner);
    const win = useMapWindow({ x: (centre.x / ISO_WORLD_W) * 100, y: (centre.y / ISO_WORLD_H) * 100 }, ROOM_CANVAS);
    const canvasRef = win.canvasRef;

    const [chip, setChip] = useState<ChipState | null>(null);
    const chipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [note, setNote] = useState<{ n: number; text: string }>({ n: 0, text: '' });
    const [ring, setRing] = useState<{ n: number; tile: Tile } | null>(null);
    const [spriteFailed, setSpriteFailed] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const [following, setFollowing] = useState(true);
    const followingRef = useRef(true);
    const [fade, setFade] = useState<{ name: string; phase: 'out' | 'line' } | null>(null);
    const [veil, setVeil] = useState(from !== null && !reduced);
    const [hintLine, setHintLine] = useState<string | null>(from !== null && reduced ? `You walk into ${view.place.name}` : null);

    const say = useCallback((text: string) => setNote((old) => ({ n: old.n + 1, text })), []);
    const showChip = useCallback((state: ChipSpec, ms = CHIP_MS) => {
        if (chipTimer.current) clearTimeout(chipTimer.current);
        setChip((old) => ({ id: (old?.id ?? 0) + 1, ...state }));
        chipTimer.current = setTimeout(() => setChip(null), ms);
    }, []);

    const occupants = useCallback((): Occupants => new Map(sim.walkers.map((walker) => [tileKey(walker.tile), walker.name])), [sim]);

    // Remembering where everyone stands. A failure is shown quietly; walking goes on and the next stop tries again.
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const statePayload = useCallback(
        (owner: Tile) => ({ owner, characters: sim.walkers.map((walker) => ({ characterId: walker.id, col: walker.tile.col, row: walker.tile.row })) }),
        [sim],
    );
    const saveNow = useCallback(
        (owner?: Tile, keepalive = false) => {
            if (saveTimer.current) clearTimeout(saveTimer.current);
            saveTimer.current = null;
            saveRoomState(storyId, chatId, placeId, statePayload(owner ?? sim.owner), keepalive).then(
                () => setSaveFailed(false),
                () => setSaveFailed(true),
            );
        },
        [chatId, placeId, sim, statePayload, storyId],
    );
    const saveSoon = useCallback(() => {
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => saveNow(), SAVE_WAIT_MS);
    }, [saveNow]);

    // The first time a Chat opens this room (or a spot was re-rolled), remember the new spots at once.
    useEffect(() => {
        if (start.rolled) saveNow();
        if (from !== null) window.history.replaceState(null, '', roomHref(storyId, chatId, placeId));
        const timer = from !== null && !reduced ? setTimeout(() => setVeil(false), 30) : null;
        const line = from !== null && reduced ? setTimeout(() => setHintLine(null), 2000) : null;
        // Opening the room: where the owner is, who is here, and the doors.
        const here = view.characters.map((character) => character.name);
        const doors = layout.doors.map((door) => (door.open ? placeName(door.toPlaceId) : `${placeName(door.toPlaceId)}, closed`));
        say(`${view.place.name}. You are at ${spotWords(sim.owner)}. Here: ${here.length ? here.join(', ') : 'nobody'}. Doors: ${doors.length ? doors.join(', ') : 'none'}.`);
        return () => {
            if (timer) clearTimeout(timer);
            if (line) clearTimeout(line);
        };
        // Once, when the room opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // The pending timers go with the page.
    useEffect(
        () => () => {
            if (chipTimer.current) clearTimeout(chipTimer.current);
            if (saveTimer.current) clearTimeout(saveTimer.current);
        },
        [],
    );

    // Leaving the tab saves where everyone stands, so nothing is lost.
    useEffect(() => {
        const onHide = () => {
            if (document.visibilityState === 'hidden' && !sim.busy) saveNow(undefined, true);
        };
        document.addEventListener('visibilitychange', onHide);
        return () => document.removeEventListener('visibilitychange', onHide);
    }, [saveNow, sim]);

    const resumeFollow = useCallback(() => {
        followingRef.current = true;
        setFollowing(true);
    }, []);

    // Following: the window keeps the owner in its middle third, a glide per step.
    const ownerKey = tileKey(sim.owner);
    useEffect(() => {
        if (!followingRef.current) return;
        const el = win.winRef.current;
        if (!el) return;
        const where = isoCentre(sim.owner);
        const left = followScroll(el.scrollLeft, where.x, el.clientWidth, ISO_WORLD_W);
        const top = followScroll(el.scrollTop, where.y, el.clientHeight, ISO_WORLD_H);
        if (left !== null || top !== null) win.scrollTo(left ?? el.scrollLeft, top ?? el.scrollTop, true);
        // The camera answers the owner's tile.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ownerKey]);

    const beginDoor = useCallback(
        (door: RoomDoor) => {
            if (sim.busy) return;
            sim.busy = true;
            sim.path = [];
            sim.goal = null;
            const name = placeName(door.toPlaceId);
            // The owner is remembered on the doorstep, not in the doorway.
            const doorstep = doorstepTiles(door).find((tile) => tile.col === sim.owner.col || tile.row === sim.owner.row) ?? doorstepTiles(door)[0];
            saveNow(doorstep, true);
            say(`You walk into ${name}.`);
            // Into a painted Room the words stay on the whole page until it is there; a grid Room opens as it always has.
            apiFetch<RoomView>(roomPath(storyId, chatId, door.toPlaceId)).then(
                (next) => {
                    if (next.painted) leaving.through = { from: placeId, toPlaceId: door.toPlaceId, to: name };
                },
                () => {},
            );
            const go = () => router.replace(roomHref(storyId, chatId, door.toPlaceId, placeId));
            if (reduced) {
                go();
                return;
            }
            setFade({ name, phase: 'out' });
            setTimeout(() => setFade({ name, phase: 'line' }), FADE_MS);
            setTimeout(go, FADE_MS + LINE_MS);
        },
        [chatId, placeId, placeName, reduced, router, saveNow, say, sim, storyId],
    );

    /** One tile for the owner, wherever it came from; false when something is in the way. */
    const moveOwner = useCallback(
        (to: Tile, door?: RoomDoor) => {
            sim.dir = facing(sim.owner, to, sim.dir);
            sim.owner = to;
            sim.stepped = true;
            sim.ownerMoveAt = performance.now();
            if (door) {
                beginDoor(door);
            } else saveSoon();
            bump();
        },
        [beginDoor, saveSoon],
    );

    const aheadOf = useCallback((from: Tile, dir: Dir) => aheadWords(thingAt(plan, nextTile(from, dir), occupants()), placeName), [occupants, placeName, plan]);

    const arrive = useCallback(() => {
        if (sim.pendingClosed) {
            const door = sim.pendingClosed;
            sim.pendingClosed = null;
            const shown = blockedText({ kind: 'door', door }, placeName);
            showChip({ text: shown.text, tile: nextTile(sim.owner, sim.dir === 'up' ? 'up' : inwardOf(door) === 'down' ? 'up' : 'down'), more: shown.more }, CLOSED_CHIP_MS);
            say(`${shown.text} ${shown.more}`);
            return;
        }
        say(`Arrived. Ahead: ${aheadOf(sim.owner, sim.dir)}.`);
    }, [aheadOf, placeName, say, showChip, sim]);

    // The clock: every Character and the owner's route advance a tile every 160ms.
    useEffect(() => {
        const timer = setInterval(() => {
            if (sim.busy || document.visibilityState === 'hidden') return;
            const now = performance.now();
            let changed = false;
            // The owner's route.
            if (sim.path.length > 0 && now - sim.ownerMoveAt >= STEP_MS) {
                const occ = occupants();
                const next = sim.path[0];
                if (routeBlocked(plan, next, occ) && !(plan.doorAt(next)?.open ?? false)) {
                    const goal = sim.goal;
                    const blocker = thingAt(plan, next, occ);
                    let replanned: TapPlan | null = null;
                    if (goal && blocker.kind === 'character') replanned = 'door' in goal ? planDoor(plan, sim.owner, goal.door, occ) : planTap(plan, sim.owner, goal.target, occ);
                    if (replanned && (replanned.kind === 'walk' || replanned.kind === 'closed-door')) sim.path = replanned.path.slice();
                    else {
                        sim.path = [];
                        sim.pendingClosed = null;
                        const shown = blockedText(blocker, placeName);
                        showChip(chipAt(blocker, next, shown));
                        say(`${shown.text}${shown.more ? ` ${shown.more}` : ''}`);
                    }
                    changed = true;
                } else {
                    const door = plan.doorAt(next);
                    sim.path.shift();
                    moveOwner(next, door?.open ? door : undefined);
                    if (sim.path.length === 0 && !door) arrive();
                    changed = false;
                }
            } else if (sim.path.length === 0 && sim.pendingClosed && now - sim.ownerMoveAt >= STEP_MS) {
                // Already on the doorstep: say the door is closed.
                arrive();
            }
            // The owner's walk frames advance while a route (or a single step's slide) runs.
            if (sim.path.length > 0 || now - sim.walkAt < STEP_MS + SPRITE_FRAME_MS) changed = true;
            // The Characters.
            const everyone = [sim.owner, ...sim.walkers.map((walker) => walker.tile)];
            for (const walker of sim.walkers) {
                if (walker.path.length > 0) {
                    if (now - walker.moveAt < STEP_MS) continue;
                    const next = walker.path[0];
                    const others = everyone.filter((tile) => !sameTile(tile, walker.tile));
                    if (others.some((tile) => sameTile(tile, next)) || !plan.isFloor(next)) {
                        walker.path = [];
                        continue;
                    }
                    walker.dir = facing(walker.tile, next, walker.dir);
                    walker.tile = next;
                    walker.path.shift();
                    walker.moveAt = now;
                    everyone[everyone.findIndex((tile) => sameTile(tile, walker.tile) && false)] = next;
                    changed = true;
                } else if (now >= walker.wanderAt) {
                    const others = everyone.filter((tile) => !sameTile(tile, walker.tile));
                    walker.path = wanderPath(plan, walker.tile, others, Math.random);
                    walker.wanderAt = now + wanderDelay(Math.random, reduced) + walker.path.length * STEP_MS;
                }
            }
            for (const walker of sim.walkers) {
                // Between two steps of a path it stays as it was, so the frames never stop mid-walk or start before the first step.
                const walking = now - walker.moveAt < STEP_MS || (walker.walking && walker.path.length > 0);
                if (walking !== walker.walking) {
                    walker.walking = walking;
                    changed = true;
                }
            }
            if (changed) bump();
        }, 40);
        return () => clearInterval(timer);
    }, [arrive, moveOwner, occupants, placeName, plan, reduced, say, showChip, sim]);

    const startWalk = useCallback(
        (result: TapPlan, target: Tile, goal: Sim['goal']) => {
            resumeFollow();
            switch (result.kind) {
                case 'nothing':
                    return;
                case 'blocked': {
                    const shown = blockedText(result.thing, placeName);
                    showChip(chipAt(result.thing, target, shown));
                    say(shown.text);
                    return;
                }
                case 'no-route':
                    showChip({ text: "Can't get there.", tile: sim.owner });
                    say("Can't get there.");
                    return;
                case 'walk':
                case 'closed-door':
                    sim.path = result.path.slice();
                    sim.goal = goal;
                    sim.pendingClosed = result.kind === 'closed-door' ? result.door : null;
                    sim.walkAt = performance.now();
                    setRing((old) => ({ n: (old?.n ?? 0) + 1, tile: target }));
                    say(`Walking to ${spotWords(target)}.`);
                    if (result.path.length === 0 && result.kind === 'closed-door') arrive();
                    bump();
            }
        },
        [arrive, placeName, resumeFollow, say, showChip, sim],
    );

    useEffect(() => {
        if (!ring) return;
        const timer = setTimeout(() => setRing(null), 120);
        return () => clearTimeout(timer);
    }, [ring]);

    const stepOwner = useCallback(
        (dir: Dir) => {
            if (sim.busy) return;
            const now = performance.now();
            if (now - sim.ownerMoveAt < STEP_MS - 10) return;
            resumeFollow();
            sim.path = [];
            sim.goal = null;
            sim.pendingClosed = null;
            sim.dir = dir;
            const result = stepFrom(plan, sim.owner, dir, occupants());
            if (result.kind === 'blocked') {
                const shown = blockedText(result.thing, placeName);
                showChip(chipAt(result.thing, nextTile(sim.owner, dir), shown), result.thing.kind === 'door' ? CLOSED_CHIP_MS : CHIP_MS);
                say(`${shown.text}${shown.more ? ` ${shown.more}` : ''}`);
                bump();
                return;
            }
            sim.walkAt = performance.now();
            moveOwner(result.to, result.door);
            if (!result.door) say(`Moved ${dir}. Ahead: ${aheadOf(result.to, dir)}.`);
        },
        [aheadOf, moveOwner, occupants, placeName, plan, resumeFollow, say, showChip, sim],
    );

    const onTap = (event: React.MouseEvent) => {
        // A click with no pointer (Enter on the window) is not a tap on the floor.
        if (event.detail === 0 || sim.busy) return;
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        const walkOut = (door: RoomDoor) => startWalk(planDoor(plan, sim.owner, door, occupants()), { col: door.col, row: door.row }, { door });
        // The opening in a back wall stands over the Floor's edge: a tap on it is for the door, whatever stands beside it.
        const opening = isoDoorAt(point.x, point.y, layout.doors);
        if (opening) return walkOut(opening);
        // A tap on a piece's own drawn box counts as its base cell (brief section 1); anything else is the diamond under the tap.
        const hit = [...layout.pieces]
            .filter((piece) => !isWalkable(piece.piece))
            .sort((a, b) => isoDepth(b) - isoDepth(a))
            .find((piece) => {
                const { rect: box } = isoBox(piece, pieceHeight(piece.piece));
                return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
            });
        const target = hit ? { col: hit.col, row: hit.row } : isoCellAt(point.x, point.y);
        if (!target) {
            const near = isoDoorAt(point.x, point.y, layout.doors, DOOR_SLACK);
            if (near) walkOut(near);
            return;
        }
        const result = planTap(plan, sim.owner, target, occupants());
        const door = plan.doorAt(target);
        startWalk(result, target, door ? { door } : { target });
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
        const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[event.key as 'ArrowUp'];
        if (!dir) return;
        event.preventDefault();
        stepOwner(dir);
    };

    const goThroughDoor = (door: RoomDoor) => startWalk(planDoor(plan, sim.owner, door, occupants()), sim.owner, { door });

    const ways = waysOf(placeId, layout.doors, { places: places.places, rooms: rooms.places, current: view.currentPlaceId });
    /** By the door that leads there, or at once where none does. */
    const goTo = (to: { placeId: number; name: string; door: RoomDoor | null }) => {
        if (to.door) return goThroughDoor(to.door);
        if (sim.busy) return;
        saveNow(undefined, true);
        say(`You walk into ${to.name}.`);
        leaving.through = { from: placeId, toPlaceId: to.placeId, to: to.name };
        router.replace(roomHref(storyId, chatId, to.placeId, placeId));
    };
    const back = wayBack(storyId, chatId, placeId, places);
    const storyWay = wayToStory(places.places, placeId, view.currentPlaceId, layout.doors);
    const goToStory = () => {
        if (storyWay?.by === 'door') goThroughDoor(storyWay.door);
        else if (storyWay?.by === 'inside') goTo({ ...storyWay, door: null });
        else router.push(mapHref(storyId, chatId));
    };

    // "Find me" shows when the owner is not at least 44px inside the window after a pan.
    const where = isoCentre(sim.owner);
    const { view: seen } = win;
    const inside = where.x - 22 >= seen.left && where.x + 22 <= seen.left + seen.width && where.y - 22 >= seen.top && where.y + 22 <= seen.top + seen.height;
    const findMe = seen.pannable && !following && !inside;

    const ownerDoor = layout.doors.find((door) => {
        const doorTiles = [...Array(door.w * door.h)].map((_, index) => ({ col: door.col + (index % door.w), row: door.row + Math.floor(index / door.w) }));
        return doorTiles.some((tile) => Math.abs(tile.col - sim.owner.col) + Math.abs(tile.row - sim.owner.row) <= 1);
    });

    // Until the first step: the way out, where the way there leaves the window; a door the owner stands at says its own name.
    const firstDoor = sim.stepped || sim.busy ? null : firstWay(layout.doors, towardsStory(places.places, placeId, view.currentPlaceId));
    const firstPath = firstDoor && firstDoor !== ownerDoor ? planDoor(plan, sim.owner, firstDoor, new Map()) : null;
    const firstTiles = firstPath?.kind === 'walk' ? [sim.owner, ...firstPath.path] : null;
    const noWayOut = !sim.stepped && !layout.doors.some((door) => door.open);

    const marks = [
        { x: (where.x / ISO_WORLD_W) * 100, y: (where.y / ISO_WORLD_H) * 100, accent: true },
        ...layout.doors.map((door) => {
            const { T, B } = isoBox(door);
            return {
                x: (((T.x + B.x) / 2) / ISO_WORLD_W) * 100,
                y: (((T.y + B.y) / 2) / ISO_WORLD_H) * 100,
                accent: false,
                tick: { w: door.w >= 2 ? 5 : 2, h: door.w >= 2 ? 2 : 5, faint: !door.open },
            };
        }),
    ];

    // What stands on the Floor, and in what order it draws: by the far-front cell's depth, pieces under Characters under the owner.
    const drawables: Drawable[] = [
        ...layout.pieces.map((piece) => ({ kind: 'piece' as const, box: piece, piece })),
        ...sim.walkers.map((walker) => ({ kind: 'character' as const, box: walker.tile, walker })),
        { kind: 'owner' as const, box: sim.owner },
    ].sort(isoDrawOrder);
    const now = performance.now();
    const walking = !reduced && (sim.path.length > 0 || now - sim.walkAt < STEP_MS);
    const frame = walking ? Math.floor((now - sim.walkAt) / SPRITE_FRAME_MS) % 8 : 0;
    const showSprite = spriteReady && !spriteFailed;
    const hidden = ownerHidden(sim.owner, layout.pieces);
    const ownerStand = showSprite ? (
        <OwnerSprite facing={sim.dir} walking={walking} frame={frame} onFail={() => setSpriteFailed(true)} />
    ) : (
        <BadgeStand>
            <OwnerBadge />
        </BadgeStand>
    );

    return (
        <Frame storyId={storyId} chatId={chatId} title={view.place.name} chip={whereTheStoryIs(places.places, placeId, view.currentPlaceId)} onChip={storyWay ? goToStory : undefined} back={back}>
            <div className="lg:grid lg:grid-cols-[482px_minmax(0,1fr)] lg:items-start lg:gap-8">
                <div className="min-w-0">
                    <div className="relative">
                        <MapView win={win} label={view.place.name} panFromDots windowClass={`${ROOM_WINDOW_CLASS} !bg-bg`} onPan={() => { followingRef.current = false; setFollowing(false); }} role="application" tabIndex={0} onKeyDown={onKeyDown}>
                            <div className="absolute inset-0 bg-bg" data-floor={view.place.floor ?? 'stone'} onClick={onTap}>
                                <IsoFloor floor={view.place.floor} doors={layout.doors} />
                                {layout.doors.map((door) => (
                                    <DoorBox key={`${door.col},${door.row}`} door={door} />
                                ))}
                                {drawables.map((item, index) => {
                                    const z = 10 + index;
                                    if (item.kind === 'piece') return <PieceBox key={`piece-${item.piece.col},${item.piece.row}`} piece={item.piece} z={z} />;
                                    if (item.kind === 'character')
                                        return (
                                            <Walker key={item.walker.id} col={item.walker.tile.col} row={item.walker.tile.row} facing={item.walker.dir} name={item.walker.name} z={z}>
                                                <CharacterStand name={item.walker.name} facing={item.walker.dir} walking={!reduced && item.walker.walking} />
                                            </Walker>
                                        );
                                    return (
                                        <Walker key="owner" col={sim.owner.col} row={sim.owner.row} facing={sim.dir} owner z={z}>
                                            {ownerStand}
                                        </Walker>
                                    );
                                })}
                                {hidden && (
                                    <div aria-hidden="true" className="pointer-events-none absolute z-[80] opacity-50" style={{ left: where.x - ISO_SPRITE / 2, top: where.y + 2 - ISO_SPRITE, width: ISO_SPRITE, height: ISO_SPRITE }}>
                                        {ownerStand}
                                        <GhostRing />
                                    </div>
                                )}
                                {ring && <TapRing tile={ring.tile} />}
                                {ownerDoor && !fade && !chip && <DoorChip door={ownerDoor} name={placeName(ownerDoor.toPlaceId)} />}
                                {chip && <TileChip key={chip.id} tile={chip.tile} piece={chip.piece} text={chip.text} more={chip.more} owner={{ x: where.x, headY: where.y + 2 - ISO_SPRITE - 4 }} />}
                            </div>
                        </MapView>
                        {firstDoor && firstTiles && !veil && (
                            <WayOut words={`Go to ${placeName(firstDoor.toPlaceId)}`} way={firstTiles.map((tile) => ({ x: isoCentre(tile).x - seen.left, y: isoCentre(tile).y - seen.top }))} width={seen.width} height={seen.height} onGo={() => goThroughDoor(firstDoor)} />
                        )}
                        {findMe && (
                            <button
                                type="button"
                                data-find-me=""
                                className="button button-small button-quiet absolute top-2 right-2 z-40 !min-h-11 !min-w-11 shadow-md"
                                onClick={() => {
                                    resumeFollow();
                                    const w = win.winRef.current;
                                    if (w) win.scrollTo(where.x - w.clientWidth / 2, where.y - w.clientHeight / 2, true);
                                }}
                            >
                                Find me
                            </button>
                        )}
                        <div
                            aria-hidden="true"
                            data-veil=""
                            className={`pointer-events-none absolute inset-0 z-50 grid place-items-center rounded-lg bg-bg motion-safe:transition-opacity motion-safe:duration-250 ${fade || veil ? 'opacity-100' : 'opacity-0'}`}
                        >
                            {fade?.phase === 'line' && <p className="m-0 px-4 text-center text-md font-semibold [overflow-wrap:anywhere]">You walk into {fade.name}</p>}
                        </div>
                    </div>
                </div>

                <div className="mt-3 grid gap-3 lg:mt-0">
                    <div className="flex items-start gap-3">
                        <div className="grid min-w-0 flex-1 gap-1 text-sm text-muted">
                            <p className="m-0" data-hint="">
                                {hintLine ?? (noWayOut ? 'No door here is open yet. You can look around, or go back.' : win.view.pannable ? 'Tap the floor to walk. Drag to look around.' : 'Tap the floor to walk, or use the arrow keys.')}
                            </p>
                            {saveFailed && (
                                <p role="status" className="m-0 flex flex-wrap items-center gap-2 text-text">
                                    <span>Couldn&apos;t remember where you stand.</span>
                                    <button type="button" className="button button-small button-quiet !min-h-11" onClick={() => saveNow()}>
                                        Try again
                                    </button>
                                </p>
                            )}
                            <Locator win={win} marks={marks} size={{ w: 50, h: 28 }} />
                        </div>
                        <DPad onStep={stepOwner} />
                    </div>

                    <section aria-label="In this Place">
                        <h2 className="m-0 mb-1 text-md font-bold text-muted">In this Place</h2>
                        <WhoIsHere characters={view.characters} />
                    </section>
                    <div>
                        <Ways name={view.place.name} ways={ways} heading="h2" onGo={goTo} say={say} />
                        {ways.inside.length + ways.out.length === 0 && <NoWays href={back.href} words={back.words} />}
                    </div>
                </div>
            </div>
            <p role="status" aria-live="polite" className="sr-only" data-live="">
                {note.text}
                {note.n % 2 === 0 ? '' : '​'}
            </p>
        </Frame>
    );
}

/** "Door to <Place>" beside a door, for as long as the owner stays; never over the owner. */
function DoorChip({ door, name }: { door: RoomDoor; name: string }) {
    const side = doorSide(door);
    const label = door.open ? `Door to ${name}` : `Door to ${name} (closed)`;
    const { T, B } = isoBox(door);
    const centreX = (T.x + B.x) / 2;
    const centreY = (T.y + B.y) / 2;
    // Back doors sit above the wall opening; near doors sit above their mat.
    const offset: Record<'top' | 'bottom' | 'left' | 'right', { x: number; y: number }> = {
        top: { x: 0, y: -(ISO_WALL_H + 16) },
        left: { x: -ISO_W, y: -16 },
        bottom: { x: 0, y: ISO_H + 4 },
        right: { x: ISO_W, y: ISO_H + 4 },
    };
    const at = offset[side];
    const x = Math.min(Math.max(centreX + at.x, 90), ISO_WORLD_W - 90);
    const y = Math.max(centreY + at.y, 4);
    return (
        <div data-door-chip={side} aria-hidden="true" className="pointer-events-none absolute z-[85] w-max rounded-md border border-line bg-surface px-2 py-1 text-xs leading-snug font-semibold text-text shadow-md" style={{ left: x, top: y, maxWidth: 176, transform: 'translate(-50%, -100%)' }}>
            {label}
        </div>
    );
}

/** The label stands this far above the way, or above a door that is in sight, inside the window by this much, and this far from anything else on it. */
const OVER_WAY = 14;
const OVER_DOOR = ISO_WALL_H + 20;
const IN_WINDOW = 8;
const WAY_AIR = 6;

/** The way out at first look, as in a painted Room: where the way to its door leaves the window; never over the owner, who stands at its start. */
function WayOut({ words, way, width, height, onGo }: { words: string; way: Point[]; width: number; height: number; onGo(): void }) {
    const ref = useRef<HTMLButtonElement>(null);
    // Measured after every drawing: the window may have moved.
    useLayoutEffect(() => {
        const label = ref.current!;
        const around = label.parentElement!.getBoundingClientRect();
        const end = leavesAt(way, { left: 0, top: 0, right: width, bottom: height });
        const size = { width: label.offsetWidth, height: label.offsetHeight };
        const [owner] = way;
        const others: Box[] = [{ left: owner.x - 20, top: owner.y - ISO_SPRITE, right: owner.x + 20, bottom: owner.y + 6 }];
        for (const one of label.parentElement!.querySelectorAll('[data-door-chip], [data-find-me]')) {
            const box = one.getBoundingClientRect();
            others.push({ left: box.left - around.left, top: box.top - around.top, right: box.right - around.left, bottom: box.bottom - around.top });
        }
        const area = { left: IN_WINDOW, top: IN_WINDOW, right: width - IN_WINDOW, bottom: height - IN_WINDOW };
        const at = clearSpot({ x: end.x - size.width / 2, y: end.y - (end.leaves ? OVER_WAY : OVER_DOOR) - size.height }, size, area, others, WAY_AIR);
        label.style.visibility = at ? 'visible' : 'hidden';
        if (at) label.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    });
    return (
        <button ref={ref} type="button" data-way="" className="bare-button press focus-ring invisible absolute top-0 left-0 z-40 min-h-11 max-w-[calc(100%-1rem)] cursor-pointer rounded-md border border-line bg-surface px-3 py-1 text-left text-sm font-semibold text-text shadow-md [overflow-wrap:anywhere]" onClick={onGo}>
            {words}
        </button>
    );
}
