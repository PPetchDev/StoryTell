'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';

import { useApiQuery } from '@/components/connection';
import { ChevronLeftIcon, CloseIcon, LockIcon } from '@/components/icons';
import { CharacterLetter, DoorBox, DPad, floorStyle, OwnerBadge, PieceBox, RugTiles, TapRing, TileChip, Walker } from '@/components/map/room-parts';
import { Locator, MapView, ROOM_WINDOW_CLASS, useMapWindow } from '@/components/map/map-window';
import { ApiError } from '@/lib/api';
import { Places } from '@/lib/places';
import { mapHref, ROOM_NOT_OPEN, roomHref, RoomsList, roomPath, roomsPath, RoomView, saveRoomState } from '@/lib/room';
import {
    aheadWords,
    blockedText,
    COLS,
    Thing,
    Dir,
    doorSide,
    doorstepTiles,
    facing,
    floorplan,
    followScroll,
    inwardOf,
    keepOrReroll,
    nextTile,
    Occupants,
    ownerStart,
    planDoor,
    planTap,
    ROOM_H,
    ROOM_W,
    RoomDoor,
    RoomLayout,
    ROWS,
    routeBlocked,
    sameTile,
    spotWords,
    STEP_MS,
    stepFrom,
    thingAt,
    Tile,
    tileAt,
    tileCentre,
    tileKey,
    TILE,
    TapPlan,
    wanderDelay,
    wanderPath,
} from '@/lib/room-walk';
import { useWideScreen } from '@/lib/use-wide-screen';

// The Room (CONTEXT.md; brief 2026-12-11-story-map-step-2b and its open-places amendment): a Place's floor, furniture, doors and
// who is there. The owner walks; nothing here changes the Chat's Place, the story, memory or a Turn (view only).

const ROOM_CANVAS = { w: ROOM_W, h: ROOM_H };
const CHIP_MS = 1500;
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

/** The page frame: back or close, the Place's name, and the chip that says where the story is. */
function Frame({ storyId, chatId, title, chip, children }: { storyId: string; chatId: string; title: string; chip?: string | null; children: ReactNode }) {
    const back = mapHref(storyId, chatId);
    return (
        <main className="mx-auto w-full max-w-[45rem] lg:max-w-[60rem]">
            <header className="flex items-center gap-2 max-lg:-mx-2">
                <Link href={back} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text lg:hidden" aria-label="Back to Map">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <h1 className="m-0 min-w-0 flex-1 text-xl [overflow-wrap:anywhere] lg:pl-2">{title}</h1>
                <Link href={back} className="bare-button press focus-ring hidden size-11 flex-none place-items-center rounded-full text-muted lg:grid" aria-label="Close">
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
            </header>
            {chip && (
                <p data-story-chip="" className="mt-1 mb-3 text-xs text-muted max-lg:px-2 lg:px-2">
                    <span className="chip chip-muted [overflow-wrap:anywhere]">{chip}</span>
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
                            Back to Map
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
    const places = useApiQuery<Places>(`/stories/${storyId}/places`);

    const failed = [view, rooms, places].find((one) => one.status === 'error');
    if (failed && failed.status === 'error') {
        const error: ApiError = failed.error;
        const retry = () => {
            view.retry();
            rooms.retry();
            places.retry();
        };
        if (error.code === ROOM_NOT_OPEN) {
            return <Message storyId={storyId} chatId={chatId} title="Room" text="You haven't been to this Place yet." />;
        }
        if (error.status === 404) return <Message storyId={storyId} chatId={chatId} title="Room" text="This Place isn't here any more." />;
        return <Message storyId={storyId} chatId={chatId} title="Room" text="Couldn't open this room." onRetry={retry} />;
    }
    if (view.status !== 'ready' || rooms.status !== 'ready' || places.status !== 'ready') {
        return (
            <Frame storyId={storyId} chatId={chatId} title="Room">
                <div className="lg:grid lg:grid-cols-[482px_minmax(0,1fr)] lg:gap-8">
                    <div className={`${ROOM_WINDOW_CLASS} grid place-items-center`} role="status">
                        <p className="m-0 text-md text-muted">Opening the room…</p>
                    </div>
                    <div className="mt-3 flex justify-end">
                        <DPad onStep={() => {}} disabled />
                    </div>
                </div>
            </Frame>
        );
    }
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
}

interface Sim {
    owner: Tile;
    dir: Dir;
    path: Tile[];
    goal: { target: Tile } | { door: RoomDoor } | null;
    /** Walk to this closed door's doorstep, then say it is closed. */
    pendingClosed: RoomDoor | null;
    ownerMoveAt: number;
    walkers: Walking[];
    busy: boolean;
}

interface ChipState {
    id: number;
    text: string;
    more?: string;
    tile: Tile;
    rows: number;
}

/** Where a blocked chip sits: above the blocked piece's top edge, so it never covers the piece. */
function chipAt(thing: Thing, tile: Tile, shown: { text: string; more?: string }, ms = CHIP_MS): [string, Tile, string | undefined, number, number] {
    if (thing.kind === 'piece') return [shown.text, { col: tile.col, row: thing.piece.row }, shown.more, ms, thing.piece.h];
    return [shown.text, tile, shown.more, ms, 1];
}

function Room({ storyId, chatId, view, rooms, places, from }: { storyId: string; chatId: string; view: RoomView; rooms: RoomsList; places: Places; from: number | null }) {
    const router = useRouter();
    const wide = useWideScreen();
    const reduced = useReducedMotion();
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
            walkers.push({ id: character.characterId, name: character.name, tile, dir: 'down', path: [], moveAt: 0, wanderAt: performance.now() + wanderDelay(Math.random, false) });
        }
        const owner = ownerStart(plan, view.owner, from, taken);
        const sim: Sim = { owner, dir: 'down', path: [], goal: null, pendingClosed: null, ownerMoveAt: 0, walkers, busy: false };
        return { sim, rolled: rolled || view.owner === null || from !== null };
    });
    const sim = start.sim;
    const [, bump] = useReducer((count: number) => count + 1, 0);

    const centre = tileCentre(sim.owner);
    const win = useMapWindow({ x: (centre.x / ROOM_W) * 100, y: (centre.y / ROOM_H) * 100 }, ROOM_CANVAS);
    const canvasRef = win.canvasRef;

    const [chip, setChip] = useState<ChipState | null>(null);
    const chipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [note, setNote] = useState<{ n: number; text: string }>({ n: 0, text: '' });
    const [ring, setRing] = useState<{ n: number; tile: Tile } | null>(null);
    const [saveFailed, setSaveFailed] = useState(false);
    const [following, setFollowing] = useState(true);
    const followingRef = useRef(true);
    const [fade, setFade] = useState<{ name: string; phase: 'out' | 'line' } | null>(null);
    const [veil, setVeil] = useState(from !== null && !reduced);
    const [hintLine, setHintLine] = useState<string | null>(from !== null && reduced ? `You walk into ${view.place.name}` : null);
    const [closedRow, setClosedRow] = useState<number | null>(null);
    const [doorsOpen, setDoorsOpen] = useState<boolean | null>(null);
    const closedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const say = useCallback((text: string) => setNote((old) => ({ n: old.n + 1, text })), []);
    const showChip = useCallback((text: string, tile: Tile, more?: string, ms = CHIP_MS, rows = 1) => {
        if (chipTimer.current) clearTimeout(chipTimer.current);
        setChip((old) => ({ id: (old?.id ?? 0) + 1, text, more, tile, rows }));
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
            if (closedTimer.current) clearTimeout(closedTimer.current);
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
        const where = tileCentre(sim.owner);
        const left = followScroll(el.scrollLeft, where.x, el.clientWidth, ROOM_W);
        const top = followScroll(el.scrollTop, where.y, el.clientHeight, ROOM_H);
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
            showChip(shown.text, nextTile(sim.owner, sim.dir === 'up' ? 'up' : inwardOf(door) === 'down' ? 'up' : 'down'), shown.more, CLOSED_CHIP_MS);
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
                        showChip(...chipAt(blocker, next, shown));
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
                    showChip(...chipAt(result.thing, target, shown));
                    say(shown.text);
                    return;
                }
                case 'no-route':
                    showChip("Can't get there.", sim.owner);
                    say("Can't get there.");
                    return;
                case 'walk':
                case 'closed-door':
                    sim.path = result.path.slice();
                    sim.goal = goal;
                    sim.pendingClosed = result.kind === 'closed-door' ? result.door : null;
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
                showChip(...chipAt(result.thing, nextTile(sim.owner, dir), shown, result.thing.kind === 'door' ? CLOSED_CHIP_MS : CHIP_MS));
                say(`${shown.text}${shown.more ? ` ${shown.more}` : ''}`);
                bump();
                return;
            }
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
        const target = tileAt(event.clientX - rect.left, event.clientY - rect.top);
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

    const goThroughDoor = (door: RoomDoor) => {
        if (!door.open) {
            setClosedRow(door.toPlaceId);
            say(`You haven't been to ${placeName(door.toPlaceId)} yet.`);
            if (closedTimer.current) clearTimeout(closedTimer.current);
            closedTimer.current = setTimeout(() => setClosedRow(null), CLOSED_CHIP_MS);
            return;
        }
        startWalk(planDoor(plan, sim.owner, door, occupants()), sim.owner, { door });
    };

    // "Find me" shows when the owner is not at least 44px inside the window after a pan.
    const where = tileCentre(sim.owner);
    const { view: seen } = win;
    const inside = where.x - 22 >= seen.left && where.x + 22 <= seen.left + seen.width && where.y - 22 >= seen.top && where.y + 22 <= seen.top + seen.height;
    const findMe = seen.pannable && !following && !inside;

    const ownerDoor = layout.doors.find((door) => {
        const doorTiles = [...Array(door.w * door.h)].map((_, index) => ({ col: door.col + (index % door.w), row: door.row + Math.floor(index / door.w) }));
        return doorTiles.some((tile) => Math.abs(tile.col - sim.owner.col) + Math.abs(tile.row - sim.owner.row) <= 1);
    });

    const here = view.characters;
    const showDoors = doorsOpen ?? wide;
    const currentName = view.currentPlaceId === null ? null : view.currentPlaceId === placeId ? view.place.name : places.places.find((one) => one.id === view.currentPlaceId)?.name ?? null;
    const storyChip = currentName === null ? null : view.currentPlaceId === placeId ? 'The story is here.' : `The story is at ${currentName}.`;
    const empty = layout.pieces.length === 0;

    const marks = [
        { x: (where.x / ROOM_W) * 100, y: (where.y / ROOM_H) * 100, accent: true },
        ...layout.doors.map((door) => ({
            x: ((door.col + door.w / 2) / COLS) * 100,
            y: ((door.row + door.h / 2) / ROWS) * 100,
            accent: false,
            tick: { w: door.w >= 2 ? 5 : 2, h: door.w >= 2 ? 2 : 5, faint: !door.open },
        })),
    ];

    return (
        <Frame storyId={storyId} chatId={chatId} title={view.place.name} chip={storyChip}>
            <div className="lg:grid lg:grid-cols-[482px_minmax(0,1fr)] lg:items-start lg:gap-8">
                <div className="min-w-0">
                    <div className="relative">
                        <MapView win={win} label={`Room of ${view.place.name}`} panFromDots windowClass={ROOM_WINDOW_CLASS} onPan={() => { followingRef.current = false; setFollowing(false); }} role="application" tabIndex={0} onKeyDown={onKeyDown}>
                            <div className="absolute inset-0 bg-surface-raised" data-floor={view.place.floor ?? 'stone'} style={floorStyle(view.place.floor)} onClick={onTap}>
                                {view.place.floor === 'rug' && <RugTiles />}
                                {layout.pieces.map((piece, index) => (
                                    <PieceBox key={index} piece={piece} />
                                ))}
                                {layout.doors.map((door) => (
                                    <DoorBox key={`${door.col},${door.row}`} door={door} />
                                ))}
                                {ring && <TapRing tile={ring.tile} />}
                                {sim.walkers.map((walker) => (
                                    <Walker key={walker.id} col={walker.tile.col} row={walker.tile.row} facing={walker.dir} name={walker.name}>
                                        <CharacterLetter name={walker.name} />
                                    </Walker>
                                ))}
                                <Walker col={sim.owner.col} row={sim.owner.row} facing={sim.dir} owner>
                                    <OwnerBadge />
                                </Walker>
                                {ownerDoor && !fade && !chip && <DoorChip door={ownerDoor} name={placeName(ownerDoor.toPlaceId)} />}
                                {chip && <TileChip key={chip.id} tile={chip.tile} text={chip.text} more={chip.more} below={chip.tile.row < 2} rows={chip.rows} />}
                            </div>
                        </MapView>
                        {findMe && (
                            <button
                                type="button"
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
                                {hintLine ?? (win.view.pannable ? 'Tap the floor to walk. Drag to look around.' : 'Tap the floor to walk, or use the arrow keys.')}
                            </p>
                            {empty && <p className="m-0">Nothing in this room yet.</p>}
                            {saveFailed && (
                                <p role="status" className="m-0 flex flex-wrap items-center gap-2 text-text">
                                    <span>Couldn&apos;t remember where you stand.</span>
                                    <button type="button" className="button button-small button-quiet !min-h-11" onClick={() => saveNow()}>
                                        Try again
                                    </button>
                                </p>
                            )}
                            <Locator win={win} marks={marks} />
                        </div>
                        <DPad onStep={stepOwner} />
                    </div>

                    <section aria-label="In this room">
                        {here.length > 0 ? (
                            <>
                                <h2 className="m-0 mb-1 text-md font-bold text-muted">In this room</h2>
                                <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                    {here.map((character) => (
                                        <li key={character.characterId} className="flex items-center gap-2">
                                            <CharacterLetter name={character.name} />
                                            <span className="min-w-0 truncate" title={character.name}>
                                                {character.name}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        ) : (
                            <p className="m-0 text-sm text-muted">Nobody is here right now.</p>
                        )}
                    </section>

                    <section aria-label="Doors">
                        <button
                            type="button"
                            className="bare-button press focus-ring flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md text-left text-md font-bold text-muted"
                            aria-expanded={showDoors}
                            aria-controls="room-doors"
                            onClick={() => setDoorsOpen(!showDoors)}
                        >
                            <span aria-hidden="true">{showDoors ? '▾' : '▸'}</span>
                            Doors ({layout.doors.length})
                        </button>
                        {showDoors && (
                            <ul id="room-doors" className="m-0 flex list-none flex-col gap-1 p-0">
                                {layout.doors.length === 0 && <li className="text-sm text-muted">This room has no doors yet.</li>}
                                {[...layout.doors.filter((door) => door.open), ...layout.doors.filter((door) => !door.open)].map((door) => (
                                    <li key={door.toPlaceId}>
                                        {door.open ? (
                                            <button type="button" className="button button-quiet !m-0 min-h-11 w-full !justify-start text-left" onClick={() => goThroughDoor(door)}>
                                                <span className="min-w-0 [overflow-wrap:anywhere]">{placeName(door.toPlaceId)}</span>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                aria-disabled="true"
                                                className="press focus-ring flex min-h-11 w-full cursor-not-allowed items-center gap-2 rounded-md border border-dashed border-line bg-quiet-fill px-3 py-1 text-left"
                                                onClick={() => goThroughDoor(door)}
                                            >
                                                <span className="flex min-w-0 flex-1 flex-col">
                                                    <span className="text-muted [overflow-wrap:anywhere]">{placeName(door.toPlaceId)}</span>
                                                    <span className="text-sm text-faint">Not visited yet</span>
                                                    {closedRow === door.toPlaceId && <span className="text-sm text-text">{`You haven't been to ${placeName(door.toPlaceId)} yet.`}</span>}
                                                </span>
                                                <LockIcon size={16} className="flex-none text-faint" />
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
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
    const inward = inwardOf(door);
    const base: React.CSSProperties = { maxWidth: 176 };
    // Two tiles in from the doorstep, so the owner on the doorstep is never covered.
    const centreX = (door.col + door.w / 2) * TILE;
    const centreY = (door.row + door.h / 2) * TILE;
    let style: React.CSSProperties;
    if (inward === 'down') style = { ...base, left: Math.min(Math.max(centreX, 90), ROOM_W - 90), top: (door.row + door.h + 1) * TILE + 4, transform: 'translateX(-50%)' };
    else if (inward === 'up') style = { ...base, left: Math.min(Math.max(centreX, 90), ROOM_W - 90), top: (door.row - 1) * TILE - 4, transform: 'translate(-50%, -100%)' };
    else if (inward === 'right') style = { ...base, left: (door.col + 2) * TILE + 4, top: centreY, transform: 'translateY(-50%)' };
    else style = { ...base, left: door.col * TILE - TILE - 4, top: centreY, transform: 'translate(-100%, -50%)' };
    return (
        <div data-door-chip={side} aria-hidden="true" className="pointer-events-none absolute z-[55] w-max rounded-md border border-line bg-surface px-2 py-1 text-xs leading-snug font-semibold text-text shadow-md" style={style}>
            {label}
        </div>
    );
}
