'use client';

import Link from 'next/link';
import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';

import { announce } from '@/components/announcer';
import { useApiQuery, useConnection } from '@/components/connection';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from '@/components/icons';
import { Locator, MapView, useMapWindow, WINDOW_CLASS } from '@/components/map/map-window';
import { PlaceDot } from '@/components/map/place-dot';
import { ConfirmButton, INPUT_BOX, inputEdge } from '@/components/story-editor/fields';
import { ApiUnreachableError } from '@/lib/api';
import { chipName, clampUnit, edgeStyle, closeTo, DOT, FLOOR_LABEL, FLOORS, isPlaced, nearestEmptySpot, parseUnit, snapUnit, Spot } from '@/lib/arrange';
import { MAP_PICTURE_WIDTH, placePicturePath, placePictureUrl } from '@/lib/map';
import { Place, PlaceFloor, PlaceLayoutChange, Places, placesApi } from '@/lib/places';

// Arrange the Map (CONTEXT.md, "Map"; brief 2026-12-10-story-map-step-2a): the author puts each Place where it sits, and picks its Floor.
// Every drop or field saves at once, like the Places card; there is no draft.

const HOLD_MS = 250;
/** A finger that moves this far before the hold is a pan; a mouse that moves this far starts the drag. */
const SCROLL_SLOP = 8;
const MOUSE_SLOP = 4;
const EDGE = 48;
const EDGE_SCROLL = 6;
/** Inside the window, a finger this close to its edge pans the canvas: 8px a frame (48px a step every 200ms with reduced motion). */
const WINDOW_EDGE = 40;
const WINDOW_PAN = 8;
const WINDOW_STEP = 48;
const STEP_MS = 200;
const SAVED_MS = 2000;

const DOT_GRID = {
    backgroundImage: 'radial-gradient(circle at 0 0, color-mix(in srgb, var(--line) 40%, transparent) 1.5px, transparent 2px)',
    backgroundSize: '10% 10%',
} as const;



type Lift =
    | { kind: 'pointer'; id: number; from: Spot | null; px: number; py: number; over: 'canvas' | 'tray' | 'none'; spot: Spot | null }
    | { kind: 'key'; id: number; from: Spot | null; spot: Spot };

interface Failure {
    message: string;
    retry(): void;
}

type Status = 'idle' | 'saving' | 'saved';

/** The back door of the page: the Story editor, where the Places card is. */
function Frame({ storyId, status, children }: { storyId: string; status?: Status; children: ReactNode }) {
    const back = `/stories/${storyId}`;
    return (
        <main className="mx-auto w-full max-w-[45rem] lg:max-w-[60rem] min-[1200px]:max-w-[64rem]">
            <header className="mb-3 flex items-center gap-2 max-lg:-mx-2">
                <Link href={back} className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text lg:hidden" aria-label="Back">
                    <ChevronLeftIcon size={22} strokeWidth={2} />
                </Link>
                <h1 className="m-0 min-w-0 flex-1 truncate text-xl lg:pl-2 font-semibold not-italic">Arrange World Map</h1>
                <span role="status" className="flex-none text-sm text-muted max-[339px]:sr-only">
                    {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}
                </span>
                <Link href={back} className="button button-quiet !m-0 min-h-11 flex-none">
                    Done
                </Link>
                <Link href={back} className="bare-button press focus-ring hidden size-11 flex-none place-items-center rounded-full text-muted lg:grid" aria-label="Close">
                    <CloseIcon size={20} strokeWidth={2} />
                </Link>
            </header>
            {children}
        </main>
    );
}

/** Arrange page: the Places of a Story on a 4:5 canvas to move, a tray for the ones not on it, and a panel for the one picked. */
export function ArrangeMap({ storyId }: { storyId: string }) {
    const query = useApiQuery<Places>(`/stories/${storyId}/places`);
    if (query.status === 'loading') {
        return (
            <Frame storyId={storyId}>
                <div role="status" aria-label="Loading the Places…">
                    <div className={`${WINDOW_CLASS} motion-safe:animate-pulse-soft`} aria-hidden="true">
                        {[
                            [25, 30],
                            [60, 45],
                            [38, 72],
                        ].map(([x, y]) => (
                            <span key={x} className="absolute size-11 -translate-x-1/2 -translate-y-1/2 rounded-full bg-line" style={{ left: `${(x / 100) * 640}px`, top: `${(y / 100) * 800}px` }} />
                        ))}
                    </div>
                </div>
            </Frame>
        );
    }
    if (query.status === 'error') {
        return (
            <Frame storyId={storyId}>
                <div role="alert" className="notice flex flex-wrap items-center gap-x-3 gap-y-2">
                    <p className="m-0 min-w-0 flex-1 basis-48 font-semibold">Could not load the Places.</p>
                    <button type="button" className="button button-quiet !ml-0" onClick={query.retry}>
                        Try again
                    </button>
                </div>
            </Frame>
        );
    }
    if (query.data.places.length === 0) {
        return (
            <Frame storyId={storyId}>
                <section className="card grid gap-2" aria-label="No Places yet">
                    <p className="m-0 text-md">No Places yet. Add one in the Story first.</p>
                    <Link href={`/stories/${storyId}`} className="button w-full sm:w-auto sm:self-start">
                        Back to the Story
                    </Link>
                </section>
            </Frame>
        );
    }
    return <Arranger storyId={storyId} first={query.data.places} />;
}

function Arranger({ storyId, first }: { storyId: string; first: Place[] }) {
    const { reportUnreachable } = useConnection();
    const [items, setItems] = useState<Place[]>(first);
    const [selectedId, setSelectedId] = useState<number>(first[0].id);
    const [lift, setLift] = useState<Lift | null>(null);
    const [status, setStatus] = useState<Status>('idle');
    const [failure, setFailure] = useState<Failure | null>(null);
    const [fieldError, setFieldError] = useState<string | null>(null);
    const hintId = useId();

    const win = useMapWindow(first.find(isPlaced) ?? null);
    const trayRef = useRef<HTMLDivElement>(null);
    const itemsRef = useRef(items);
    itemsRef.current = items;
    const liftRef = useRef<Lift | null>(null);
    liftRef.current = lift;
    const focusAfter = useRef<number | null>(null);
    const suppressClick = useRef(false);
    const newest = useRef(0);
    const inflight = useRef(0);
    const savedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const keyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

    const total = items.length;
    const selected = items.find((one) => one.id === selectedId) ?? items[0];
    const numberOf = (place: Place) => items.indexOf(place) + 1;
    const placedCount = items.filter(isPlaced).length;

    // After a dot moves between the tray and the canvas it is a new button: put focus on it again.
    useEffect(() => {
        if (focusAfter.current === null) return;
        document.querySelector<HTMLElement>(`[data-dot="${focusAfter.current}"]`)?.focus();
        focusAfter.current = null;
    });
    useEffect(() => () => {
        clearTimeout(savedTimer.current);
        clearTimeout(keyTimer.current);
    }, []);

    // ---- saving -------------------------------------------------------------------------------------------

    const apply = (changes: PlaceLayoutChange[]) =>
        setItems((current) =>
            current.map((place) => {
                const change = changes.find((one) => one.id === place.id);
                if (!change) return place;
                return {
                    ...place,
                    ...(change.x !== undefined ? { x: change.x } : {}),
                    ...(change.y !== undefined ? { y: change.y } : {}),
                    ...(change.floor !== undefined ? { floor: change.floor } : {}),
                };
            }),
        );

    /**
     * Shows `changes` at once and writes them. A failure puts `previous` back and says why in `fail`;
     * with several changes in flight the later one wins, and the message belongs to the last.
     */
    const save = useCallback(
        async (changes: PlaceLayoutChange[], previous: PlaceLayoutChange[], options: { said: string; failed: string; where: 'strip' | 'field' }): Promise<void> => {
            const mine = ++newest.current;
            inflight.current += 1;
            clearTimeout(savedTimer.current);
            setStatus('saving');
            setFailure(null);
            setFieldError(null);
            apply(changes);
            try {
                let answer: Places | null = null;
                for (let from = 0; from < changes.length; from += 30) answer = await placesApi.layout(Number(storyId), changes.slice(from, from + 30));
                if (answer && mine === newest.current) setItems(answer.places);
                announce(options.said);
                inflight.current -= 1;
                if (inflight.current === 0) {
                    setStatus('saved');
                    savedTimer.current = setTimeout(() => setStatus('idle'), SAVED_MS);
                }
            } catch (caught) {
                inflight.current -= 1;
                if (inflight.current === 0) setStatus('idle');
                if (mine !== newest.current) return;
                apply(previous);
                if (caught instanceof ApiUnreachableError) {
                    reportUnreachable();
                    return;
                }
                if (options.where === 'strip') setFailure({ message: options.failed, retry: () => void save(changes, previous, options) });
                else setFieldError(options.failed);
                announce(options.failed, 'assertive');
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [storyId, reportUnreachable],
    );

    const spotChange = (place: Place, spot: Spot | null, said: string): void => {
        void save(
            [{ id: place.id, x: spot ? spot.x : null, y: spot ? spot.y : null }],
            [{ id: place.id, x: place.x, y: place.y }],
            { said, failed: "Couldn't save that move. The Place is back where it was.", where: 'strip' },
        );
    };
    const dropAt = (place: Place, spot: Spot) => spotChange(place, spot, `Dropped ${place.name} at across ${spot.x}, down ${spot.y}. Saved.`);
    const takeOff = (place: Place) => spotChange(place, null, `${place.name} is off the World Map. Saved.`);

    // ---- touch and mouse ----------------------------------------------------------------------------------

    const hit = (clientX: number, clientY: number): { over: 'canvas' | 'tray' | 'none'; spot: Spot | null } => {
        const frame_ = win.winRef.current?.getBoundingClientRect();
        const canvas = win.canvasRef.current?.getBoundingClientRect();
        if (frame_ && canvas && clientX >= frame_.left && clientX <= frame_.right && clientY >= frame_.top && clientY <= frame_.bottom) {
            return {
                over: 'canvas',
                spot: { x: snapUnit(((clientX - canvas.left) / canvas.width) * 100), y: snapUnit(((clientY - canvas.top) / canvas.height) * 100) },
            };
        }
        const tray = trayRef.current?.getBoundingClientRect();
        if (tray && clientX >= tray.left && clientX <= tray.right && clientY >= tray.top && clientY <= tray.bottom) return { over: 'tray', spot: null };
        return { over: 'none', spot: null };
    };

    const press = useRef<{ id: number; pointerId: number; type: string; x: number; y: number; lifted: boolean } | null>(null);
    const stopListening = useRef<(() => void) | null>(null);

    const startPointer = (event: React.PointerEvent<HTMLButtonElement>, place: Place) => {
        if (liftRef.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
        stopListening.current?.();
        const state = { id: place.id, pointerId: event.pointerId, type: event.pointerType, x: event.clientX, y: event.clientY, lifted: false };
        press.current = state;
        const from: Spot | null = isPlaced(place) ? { x: place.x, y: place.y } : null;
        let frame = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        // Listening from the first touch: a handler added later is too late to stop the page scrolling.
        const block = (touch: TouchEvent) => {
            if (state.lifted && touch.cancelable) touch.preventDefault();
        };
        document.addEventListener('touchmove', block, { passive: false });

        const update = () => {
            const where = hit(state.x, state.y);
            setLift({ kind: 'pointer', id: place.id, from, px: state.x, py: state.y, ...where });
        };
        const doLift = () => {
            if (state.lifted) return;
            state.lifted = true;
            setSelectedId(place.id);
            setFieldError(null);
            navigator.vibrate?.(10);
            announce(`Picked up ${place.name}.`);
            update();
            const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            let lastStep = 0;
            const scroll = (now: number) => {
                const box = win.winRef.current?.getBoundingClientRect();
                if (box && state.x >= box.left && state.x <= box.right && state.y >= box.top && state.y <= box.bottom) {
                    // Inside the window its own edge zone wins: the canvas pans so the dot can go further.
                    const by = calm ? (now - lastStep >= STEP_MS ? WINDOW_STEP : 0) : WINDOW_PAN;
                    const dx = state.x - box.left < WINDOW_EDGE ? -by : box.right - state.x < WINDOW_EDGE ? by : 0;
                    const dy = state.y - box.top < WINDOW_EDGE ? -by : box.bottom - state.y < WINDOW_EDGE ? by : 0;
                    if ((dx !== 0 || dy !== 0) && win.panBy(dx, dy)) {
                        lastStep = now;
                        update();
                    }
                } else if (state.y < EDGE) window.scrollBy(0, -EDGE_SCROLL);
                else if (state.y > window.innerHeight - EDGE) window.scrollBy(0, EDGE_SCROLL);
                frame = requestAnimationFrame(scroll);
            };
            frame = requestAnimationFrame(scroll);
        };
        const cleanup = () => {
            clearTimeout(timer);
            cancelAnimationFrame(frame);
            document.removeEventListener('touchmove', block);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cancel);
            window.removeEventListener('scroll', onScroll);
            stopListening.current = null;
            press.current = null;
        };
        const move = (next: PointerEvent) => {
            if (next.pointerId !== state.pointerId) return;
            const dragged = Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY);
            state.x = next.clientX;
            state.y = next.clientY;
            if (!state.lifted) {
                if (state.type === 'mouse' ? dragged > MOUSE_SLOP : dragged > SCROLL_SLOP) {
                    if (state.type === 'mouse') doLift();
                    else cleanup(); // the finger is panning the window or scrolling the page
                }
                return;
            }
            update();
        };
        const onScroll = () => state.lifted && update();
        const finish = (dropped: boolean) => {
            const wasLifted = state.lifted;
            const where = hit(state.x, state.y);
            cleanup();
            if (!wasLifted) return;
            suppressClick.current = true;
            setTimeout(() => (suppressClick.current = false), 60);
            setLift(null);
            if (dropped && where.over === 'canvas' && where.spot) {
                if (!from || from.x !== where.spot.x || from.y !== where.spot.y) dropAt(place, where.spot);
                else announce('Put back.');
            } else if (dropped && where.over === 'tray') {
                if (from) takeOff(place);
                else announce('Put back.');
            } else announce('Put back.');
        };
        const up = (next: PointerEvent) => next.pointerId === state.pointerId && finish(true);
        const cancel = (next: PointerEvent) => next.pointerId === state.pointerId && finish(false);

        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cancel);
        window.addEventListener('scroll', onScroll, { passive: true });
        stopListening.current = cleanup;
        if (state.type !== 'mouse') timer = setTimeout(doLift, HOLD_MS);
    };

    useEffect(() => () => stopListening.current?.(), []);

    // ---- keyboard -----------------------------------------------------------------------------------------

    const onDotClick = (place: Place, event: React.MouseEvent) => {
        if (suppressClick.current) return;
        if (event.detail > 0) {
            setSelectedId(place.id);
            return;
        }
        // Enter or Space: pick up, or drop.
        const holding = liftRef.current;
        if (holding?.kind === 'key' && holding.id === place.id) {
            setLift(null);
            focusAfter.current = place.id;
            dropAt(place, holding.spot);
            return;
        }
        if (holding) return;
        const spot = isPlaced(place) ? { x: place.x, y: place.y } : nearestEmptySpot(items, place.id);
        setSelectedId(place.id);
        setLift({ kind: 'key', id: place.id, from: isPlaced(place) ? { x: place.x, y: place.y } : null, spot });
        focusAfter.current = place.id;
        announce(`Picked up ${place.name}.`);
    };

    const onDotKeyDown = (place: Place, event: React.KeyboardEvent) => {
        const holding = liftRef.current;
        if (holding?.kind !== 'key' || holding.id !== place.id) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            setLift(null);
            focusAfter.current = place.id;
            announce('Put back.');
            return;
        }
        const step = event.shiftKey ? 5 : 1;
        const delta = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[event.key];
        if (!delta) return;
        event.preventDefault();
        const spot = { x: clampUnit(holding.spot.x + delta[0]), y: clampUnit(holding.spot.y + delta[1]) };
        setLift({ ...holding, spot });
        clearTimeout(keyTimer.current);
        keyTimer.current = setTimeout(() => announce(`${place.name}, across ${spot.x}, down ${spot.y}.`), 300);
    };

    // ---- the panel ----------------------------------------------------------------------------------------

    const [across, setAcross] = useState('');
    const [down, setDown] = useState('');
    useEffect(() => {
        setAcross(selected.x === null ? '' : String(selected.x));
        setDown(selected.y === null ? '' : String(selected.y));
        setFieldError(null);
    }, [selected.id, selected.x, selected.y]);

    const commitFields = (event?: FormEvent) => {
        event?.preventDefault();
        const a = across.trim();
        const d = down.trim();
        if (!isPlaced(selected) && (a === '' || d === '')) return;
        const x = parseUnit(a);
        const y = parseUnit(d);
        if (x === null || y === null) {
            setFieldError('Use a whole number from 0 to 100.');
            return;
        }
        if (selected.x === x && selected.y === y) return;
        void save([{ id: selected.id, x, y }], [{ id: selected.id, x: selected.x, y: selected.y }], {
            said: `${selected.name}, across ${x}, down ${y}. Saved.`,
            failed: "Couldn't save that move.",
            where: 'field',
        });
    };
    const pickFloor = (floor: PlaceFloor) => {
        if (selected.floor === floor) return;
        void save([{ id: selected.id, floor }], [{ id: selected.id, floor: selected.floor }], {
            said: `${selected.name} floor: ${FLOOR_LABEL[floor]}. Saved.`,
            failed: "Couldn't save the Floor.",
            where: 'field',
        });
    };
    const step = (by: number) => {
        const index = items.indexOf(selected);
        setSelectedId(items[(index + by + items.length) % items.length].id);
    };
    const reset = async () => {
        const placed = items.filter(isPlaced);
        await save(
            placed.map((place) => ({ id: place.id, x: null, y: null })),
            placed.map((place) => ({ id: place.id, x: place.x, y: place.y })),
            { said: 'Layout reset.', failed: "Couldn't reset the layout. Nothing changed.", where: 'strip' },
        );
    };

    const holdingNow = () => press.current?.lifted === true || liftRef.current !== null;
    const spotOf = (place: Place): Spot | null => (lift?.kind === 'key' && lift.id === place.id ? lift.spot : isPlaced(place) ? { x: place.x, y: place.y } : null);
    const onCanvas = items.filter((place) => spotOf(place) !== null);
    const inTray = items.filter((place) => spotOf(place) === null);
    const near = selected && spotOf(selected) ? closeTo(spotOf(selected)!, items.map((place) => (lift?.kind === 'key' && lift.id === place.id ? { ...place, ...lift.spot } : place)), selected.id) : null;

    // A Place that is not wholly in the window comes into it: picked, typed, put on the Map, moved by key.
    const selectedSpot = spotOf(selected);
    useEffect(() => {
        if (selectedSpot) win.reveal(selectedSpot);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected.id, selectedSpot?.x, selectedSpot?.y]);

    const dotLabel = (place: Place) => {
        const spot = isPlaced(place) ? place : null;
        const where = spot ? `across ${spot.x}, down ${spot.y}` : 'not on the World Map';
        return `${place.name}, ${numberOf(place)} of ${total}, ${where}`;
    };

    const dotProps = (place: Place, className: string) => ({
        type: 'button' as const,
        'data-dot': place.id,
        className: `bare-button focus-ring select-none ${className}`,
        'aria-label': dotLabel(place),
        'aria-describedby': hintId,
        style: { WebkitTouchCallout: 'none' } as const,
        onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => startPointer(event, place),
        onClick: (event: React.MouseEvent) => onDotClick(place, event),
        onKeyDown: (event: React.KeyboardEvent) => onDotKeyDown(place, event),
        onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
        onFocus: () => isPlaced(place) && win.reveal(place),
    });

    const ghost = lift?.kind === 'pointer' ? items.find((place) => place.id === lift.id) : null;
    const canvasBox = win.canvasRef.current?.getBoundingClientRect();
    const ghostAt =
        lift?.kind === 'pointer' && lift.over === 'canvas' && lift.spot && canvasBox
            ? {
                  left: Math.min(canvasBox.right - DOT / 2, Math.max(canvasBox.left + DOT / 2, canvasBox.left + (lift.spot.x / 100) * canvasBox.width)),
                  top: Math.min(canvasBox.bottom - DOT / 2, Math.max(canvasBox.top + DOT / 2, canvasBox.top + (lift.spot.y / 100) * canvasBox.height)),
              }
            : lift?.kind === 'pointer'
              ? { left: lift.px, top: lift.py }
              : null;

    return (
        <Frame storyId={storyId} status={status}>
            <p id={hintId} className="sr-only">
                Press Enter to pick it up, arrow keys to move, Enter to drop, Escape to cancel.
            </p>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 min-[1200px]:grid-cols-[642px_320px] min-[1200px]:justify-center min-[1200px]:gap-8">
                <div className="min-w-0">
                    <MapView win={win} label="Places on the World Map" panFromDots={false} isHolding={holdingNow} canvasStyle={DOT_GRID}>
                        {placedCount === 0 && lift === null && (
                            <span className="pointer-events-none absolute inset-0 grid place-items-center text-md text-faint" aria-hidden="true">
                                Drag Places here.
                            </span>
                        )}
                        {onCanvas.map((place) => {
                            const spot = spotOf(place)!;
                            const picked = (lift?.kind === 'key' && lift.id === place.id) || (lift?.kind === 'pointer' && lift.id === place.id);
                            const isSelected = place.id === selected.id;
                            const align = spot.x <= 25 ? 'left-0' : spot.x >= 75 ? 'right-0' : 'left-1/2 -translate-x-1/2';
                            return (
                                <div key={place.id} className={`absolute size-11 -translate-x-1/2 -translate-y-1/2 motion-safe:transition-[left,top] ${isSelected ? 'z-[2]' : ''}`} style={edgeStyle(spot.x, spot.y)}>
                                    <button
                                        {...dotProps(place, `grid size-11 place-items-center rounded-full ${lift?.kind === 'pointer' && lift.id === place.id ? 'opacity-40' : 'cursor-grab'}`)}
                                    >
                                        <PlaceDot url={placePictureUrl(placePicturePath(place.pictures), MAP_PICTURE_WIDTH)} ringed={isSelected} lifted={lift?.kind === 'key' && picked} number={numberOf(place)} />
                                    </button>
                                    {isSelected && (
                                        <span className={`pointer-events-none absolute bottom-full z-10 mb-1.5 max-w-[11rem] truncate rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-text ${align}`}>
                                            {chipName(place.name)}
                                        </span>
                                    )}
                                    {lift?.kind === 'key' && lift.id === place.id && (
                                        <span className="pointer-events-none absolute top-full left-1/2 mt-1 -translate-x-1/2 rounded-full bg-surface px-2 text-xs font-bold whitespace-nowrap text-text">
                                            {spot.x}, {spot.y}
                                        </span>
                                    )}
                                </div>
                            );
                        })}
                    </MapView>
                    {failure && (
                        <div role="alert" className="field-error mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                            <p className="m-0 min-w-0 flex-1 basis-48">{failure.message}</p>
                            <button type="button" className="button button-quiet !ml-0" onClick={failure.retry}>
                                Try again
                            </button>
                        </div>
                    )}
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <div className="order-1 flex items-start gap-3">
                        <p className="m-0 min-w-0 flex-1 text-sm text-muted">
                            {win.view.pannable ? 'Drag empty space to look around. ' : ''}Hold a Place a moment, then drag it. Or pick one and type where it goes.
                        </p>
                        <Locator win={win} marks={onCanvas.map((place) => ({ x: spotOf(place)!.x, y: spotOf(place)!.y, accent: place.id === selected.id }))} />
                    </div>

                    <section className="order-2 lg:order-3" aria-labelledby={`${hintId}-tray`}>
                        <h2 id={`${hintId}-tray`} className="m-0 mb-1 text-md font-bold text-muted">
                            Not on the World Map yet
                        </h2>
                        <div ref={trayRef} className="flex min-h-14 items-center gap-2 overflow-x-auto p-1.5 lg:flex-wrap lg:overflow-visible">
                            {inTray.length === 0 ? (
                                <p className="m-0 text-sm text-muted">Every Place is on the World Map.</p>
                            ) : (
                                inTray.map((place) => (
                                    <button
                                        key={place.id}
                                        {...dotProps(place, `grid size-11 flex-none touch-pan-x touch-pan-y place-items-center rounded-full ${lift?.kind === 'pointer' && lift.id === place.id ? 'opacity-40' : 'cursor-grab'}`)}
                                    >
                                        <PlaceDot url={placePictureUrl(placePicturePath(place.pictures), MAP_PICTURE_WIDTH)} ringed={place.id === selected.id} number={numberOf(place)} />
                                    </button>
                                ))
                            )}
                        </div>
                    </section>

                    <section className="card order-3 grid gap-3 lg:order-2" aria-label="Selected Place">
                        <div className="flex items-center gap-2">
                            <button type="button" className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text" aria-label="Previous Place" onClick={() => step(-1)}>
                                <ChevronLeftIcon size={22} strokeWidth={2} />
                            </button>
                            <div className="min-w-0 flex-1 text-center">
                                <p className="m-0 text-xs font-bold text-muted">
                                    {numberOf(selected)} of {total}
                                </p>
                                <p className="m-0 font-semibold [overflow-wrap:anywhere]">{selected.name}</p>
                            </div>
                            <button type="button" className="bare-button press focus-ring grid size-11 flex-none place-items-center rounded-full text-text" aria-label="Next Place" onClick={() => step(1)}>
                                <ChevronRightIcon size={22} strokeWidth={2} />
                            </button>
                        </div>

                        <form className="grid gap-2" onSubmit={commitFields}>
                            <div className="flex gap-3">
                                <label className="grid min-w-0 flex-1 gap-1">
                                    <span className="text-md font-bold text-muted">Across</span>
                                    <input
                                        className={`${INPUT_BOX} w-full ${inputEdge()}`}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={across}
                                        placeholder="–"
                                        aria-invalid={fieldError !== null || undefined}
                                        onChange={(event) => setAcross(event.target.value)}
                                        onBlur={() => commitFields()}
                                        onKeyDown={(event) => { if (event.key === 'Enter') commitFields(event); }}
                                    />
                                </label>
                                <label className="grid min-w-0 flex-1 gap-1">
                                    <span className="text-md font-bold text-muted">Down</span>
                                    <input
                                        className={`${INPUT_BOX} w-full ${inputEdge()}`}
                                        inputMode="numeric"
                                        autoComplete="off"
                                        value={down}
                                        placeholder="–"
                                        aria-invalid={fieldError !== null || undefined}
                                        onChange={(event) => setDown(event.target.value)}
                                        onBlur={() => commitFields()}
                                        onKeyDown={(event) => { if (event.key === 'Enter') commitFields(event); }}
                                    />
                                </label>
                            </div>
                            {fieldError && (
                                <p className="field-error m-0" role="alert">
                                    {fieldError}
                                </p>
                            )}
                        </form>

                        {near && (
                            <p className="hint m-0">Close to {near.name}. Their dots may touch.</p>
                        )}

                        {isPlaced(selected) ? (
                            <button type="button" className="button button-quiet w-full" onClick={() => takeOff(selected)}>
                                Take off the World Map
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="button button-quiet w-full"
                                onClick={() => {
                                    const spot = nearestEmptySpot(items, selected.id);
                                    spotChange(selected, spot, `Dropped ${selected.name} at across ${spot.x}, down ${spot.y}. Saved.`);
                                }}
                            >
                                Put on the World Map
                            </button>
                        )}

                        <fieldset className="m-0 grid min-w-0 gap-1 border-0 p-0">
                            <legend className="mb-1 p-0 text-md font-bold text-muted">Floor</legend>
                            <div role="radiogroup" aria-label="Floor" className="grid grid-cols-2 gap-2 min-[400px]:max-lg:grid-cols-4">
                                {FLOORS.map((floor) => (
                                    <label
                                        key={floor}
                                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-field-line px-2 text-sm font-semibold text-text has-checked:border-accent has-checked:ring-2 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
                                    >
                                        <input
                                            type="radio"
                                            name={`floor-${selected.id}`}
                                            className="sr-only"
                                            checked={selected.floor === floor}
                                            onChange={() => pickFloor(floor)}
                                        />
                                        <FloorSwatch floor={floor} />
                                        {FLOOR_LABEL[floor]}
                                    </label>
                                ))}
                            </div>
                            {selected.floor === null && <p className="hint m-0">Not chosen. This Place will use Stone.</p>}
                        </fieldset>
                    </section>

                    <div className="order-4">
                        <ConfirmButton
                            label="Reset to auto layout"
                            question="Reset the layout?"
                            warning="Every Place goes back to the automatic layout. Floors stay."
                            confirmLabel="Reset"
                            disabled={placedCount === 0}
                            className="w-full"
                            onConfirm={reset}
                        />
                    </div>
                </div>
            </div>
            {ghost && ghostAt && lift?.kind === 'pointer' && (
                <div className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2" style={ghostAt} aria-hidden="true">
                    <PlaceDot url={placePictureUrl(placePicturePath(ghost.pictures), MAP_PICTURE_WIDTH)} ringed lifted number={numberOf(ghost)} />
                    {lift.over === 'canvas' && lift.spot && (
                        <span className="absolute bottom-full left-1/2 mb-2 -translate-x-1/2 rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-bold whitespace-nowrap text-text">
                            {lift.spot.x}, {lift.spot.y}
                        </span>
                    )}
                </div>
            )}
        </Frame>
    );
}

/** A flat 24px token fill with one line of pattern: the real tiles come with the room. */
function FloorSwatch({ floor }: { floor: PlaceFloor }) {
    const mark = 'color-mix(in srgb, var(--text) 45%, transparent)';
    const style =
        floor === 'wood'
            ? { backgroundImage: `repeating-linear-gradient(90deg, ${mark} 0 1px, transparent 1px 6px)` }
            : floor === 'stone'
              ? { backgroundImage: `linear-gradient(${mark} 1px, transparent 1px), linear-gradient(90deg, ${mark} 1px, transparent 1px)`, backgroundSize: '8px 8px' }
              : floor === 'grass'
                ? { backgroundImage: `radial-gradient(circle, ${mark} 1px, transparent 1.5px)`, backgroundSize: '5px 5px' }
                : { boxShadow: `inset 0 0 0 3px var(--surface), inset 0 0 0 4px ${mark}` };
    return <span className="size-6 flex-none rounded-sm border border-field-line bg-quiet-fill" style={style} aria-hidden="true" />;
}
