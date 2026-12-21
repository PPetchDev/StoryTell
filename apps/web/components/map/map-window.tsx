'use client';

import { CSSProperties, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { DOT, Spot } from '@/lib/arrange';

// The Map is always 640 x 800 px (480 x 600 before Phase 3A) (amendment 2026-12-10-story-map-step-2a-amendment-fixed-size). Where the page column is narrower
// (a phone) the canvas sits behind a window that pans by a finger or the mouse. Dots stay 44px; nothing is scaled.

export const CANVAS_W = 640;
export const CANVAS_H = 800;
/** Panning smaller than this is not worth a hint or a locator (the 2px of the window border on a 640px column). */
const PAN_ROOM = 4;
const TOUCH_SLOP = 3;
const MOUSE_SLOP = 4;
const LOCATOR_W = 40;
const LOCATOR_H = 50;

/** The window: the page column wide (the Map at most 642px with its border, the Room 482px), and shorter than the screen on a phone so the page can still be dragged. */
const WINDOW_BASE = 'relative mx-auto w-full overflow-hidden rounded-lg border border-line bg-surface-raised overscroll-contain ';
export const WINDOW_CLASS =
    `${WINDOW_BASE}max-w-[642px] h-[802px] ` +
    'max-[511px]:h-[clamp(320px,calc(100svh-200px),802px)] min-[512px]:h-[clamp(480px,calc(100svh-96px),802px)] min-[512px]:[@media(max-height:399px)]:h-[320px]';
/** The Room's window (brief 2026-12-11-story-map-step-2b, section 3): 578px high, shorter on a phone so the D-pad row fits under it. */
export const ROOM_WINDOW_CLASS =
    `${WINDOW_BASE}max-w-[482px] h-[578px] ` + 'max-[511px]:h-[clamp(280px,calc(100svh-330px),578px)] min-[512px]:[@media(max-height:399px)]:h-[320px]';

export interface CanvasSize {
    w: number;
    h: number;
}
const MAP_CANVAS: CanvasSize = { w: CANVAS_W, h: CANVAS_H };

interface View {
    left: number;
    top: number;
    width: number;
    height: number;
    pannable: boolean;
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The pixel centre of a dot on the canvas: its spot, kept 22px inside so the whole dot shows. */
const pixelOf = (spot: Spot, canvas: CanvasSize) => ({
    x: clamp((spot.x / 100) * canvas.w, DOT / 2, canvas.w - DOT / 2),
    y: clamp((spot.y / 100) * canvas.h, DOT / 2, canvas.h - DOT / 2),
});

export type MapWindowState = ReturnType<typeof useMapWindow>;

/** The window onto the canvas: where it starts, where it looks, and how to move it. `start` is a spot to centre on at open (not remembered). */
export function useMapWindow(start: Spot | null, canvas: CanvasSize = MAP_CANVAS) {
    const winRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<View>({ left: 0, top: 0, width: canvas.w, height: canvas.h, pannable: false });

    const sync = useCallback(() => {
        const el = winRef.current;
        if (!el) return;
        const next: View = {
            left: el.scrollLeft,
            top: el.scrollTop,
            width: el.clientWidth,
            height: el.clientHeight,
            pannable: el.scrollWidth - el.clientWidth > PAN_ROOM || el.scrollHeight - el.clientHeight > PAN_ROOM,
        };
        setView((old) => (old.left === next.left && old.top === next.top && old.width === next.width && old.height === next.height && old.pannable === next.pannable ? old : next));
    }, []);

    useLayoutEffect(() => {
        const el = winRef.current;
        if (!el) return;
        const middle = start ? pixelOf(start, canvas) : { x: canvas.w / 2, y: canvas.h / 2 };
        el.scrollLeft = middle.x - el.clientWidth / 2;
        el.scrollTop = middle.y - el.clientHeight / 2;
        sync();
        const observer = new ResizeObserver(sync);
        observer.observe(el);
        el.addEventListener('scroll', sync, { passive: true });
        return () => {
            observer.disconnect();
            el.removeEventListener('scroll', sync);
        };
        // The start is read once, when the page opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /** Moves the window by (dx, dy) px; false when it is already at that edge. */
    const panBy = useCallback((dx: number, dy: number): boolean => {
        const el = winRef.current;
        if (!el) return false;
        const left = clamp(el.scrollLeft + dx, 0, el.scrollWidth - el.clientWidth);
        const top = clamp(el.scrollTop + dy, 0, el.scrollHeight - el.clientHeight);
        const moved = left !== el.scrollLeft || top !== el.scrollTop;
        el.scrollLeft = left;
        el.scrollTop = top;
        return moved;
    }, []);

    /** Centres a dot when it is not wholly inside the window; a dot already inside does not move it. */
    const reveal = useCallback((spot: Spot) => {
        const el = winRef.current;
        if (!el) return;
        const { x, y } = pixelOf(spot, canvas);
        const inside = x - DOT / 2 >= el.scrollLeft && x + DOT / 2 <= el.scrollLeft + el.clientWidth && y - DOT / 2 >= el.scrollTop && y + DOT / 2 <= el.scrollTop + el.clientHeight;
        if (inside) return;
        el.scrollTo({
            left: clamp(x - el.clientWidth / 2, 0, el.scrollWidth - el.clientWidth),
            top: clamp(y - el.clientHeight / 2, 0, el.scrollHeight - el.clientHeight),
            behavior: reduced() ? 'auto' : 'smooth',
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /** Scrolls to a pixel position (clamped); with `ease` it glides, unless motion is reduced. */
    const scrollTo = useCallback((left: number, top: number, ease: boolean) => {
        const el = winRef.current;
        if (!el) return;
        el.scrollTo({
            left: clamp(left, 0, el.scrollWidth - el.clientWidth),
            top: clamp(top, 0, el.scrollHeight - el.clientHeight),
            behavior: ease && !reduced() ? 'smooth' : 'auto',
        });
    }, []);

    return { winRef, canvasRef, view, panBy, reveal, scrollTo, canvas };
}

interface MapViewProps {
    win: MapWindowState;
    label: string;
    /** Mouse: a drag that starts on a dot pans too (the Map page); on the Arrange page it moves the dot. */
    panFromDots: boolean;
    /** True while a Place is held (lifted): the window then never pans by the finger. */
    isHolding?: () => boolean;
    canvasStyle?: CSSProperties;
    /** The window's classes; the Map's by default. */
    windowClass?: string;
    /** Called when a drag starts to pan (the Room stops following the owner then). */
    onPan?: () => void;
    /** The canvas' `role=application` and focus, for the Room. */
    role?: 'group' | 'application';
    tabIndex?: number;
    onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
    children: ReactNode;
}

/** The window and the 480 x 600 canvas inside it (role group, `label`): its children are positioned in the canvas. */
export function MapView({ win, label, panFromDots, isHolding, canvasStyle, windowClass = WINDOW_CLASS, onPan, role = 'group', tabIndex, onKeyDown, children }: MapViewProps) {
    const { winRef, canvasRef, panBy } = win;
    const pannableRef = useRef(win.view.pannable);
    pannableRef.current = win.view.pannable;
    const moved = useRef(false);
    const stop = useRef<(() => void) | null>(null);

    // The wheel pans the axis that has room; at its edge it goes on to scroll the page.
    useEffect(() => {
        const el = winRef.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            if (!pannableRef.current) return;
            const unit = event.deltaMode === 1 ? 16 : 1;
            let dx = event.deltaX * unit;
            let dy = event.deltaY * unit;
            if (event.shiftKey && dx === 0) {
                dx = dy;
                dy = 0;
            }
            const left = clamp(el.scrollLeft + dx, 0, el.scrollWidth - el.clientWidth);
            const top = clamp(el.scrollTop + dy, 0, el.scrollHeight - el.clientHeight);
            if (left === el.scrollLeft && top === el.scrollTop) return;
            event.preventDefault();
            el.scrollLeft = left;
            el.scrollTop = top;
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [winRef]);

    useEffect(() => () => stop.current?.(), []);

    const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        const el = winRef.current;
        if (!el || !pannableRef.current) return;
        const mouse = event.pointerType === 'mouse';
        if (mouse && event.button !== 0) return;
        const onDot = (event.target as HTMLElement).closest('[data-dot],[data-place]') !== null;
        if (mouse && onDot && !panFromDots) return;
        stop.current?.();
        moved.current = false;
        const slop = mouse ? MOUSE_SLOP : onDot && isHolding ? 8 : TOUCH_SLOP;
        const from = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop, id: event.pointerId };
        let panning = false;
        const move = (next: PointerEvent) => {
            if (next.pointerId !== from.id) return;
            if (isHolding?.()) {
                cleanup();
                return;
            }
            const dx = next.clientX - from.x;
            const dy = next.clientY - from.y;
            if (!panning && Math.hypot(dx, dy) > slop) {
                panning = true;
                moved.current = true;
                onPan?.();
                el.style.cursor = 'grabbing';
            }
            if (panning) {
                el.scrollLeft = from.left - dx;
                el.scrollTop = from.top - dy;
            }
        };
        const end = (next: PointerEvent) => {
            if (next.pointerId === from.id) cleanup();
        };
        const cleanup = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            el.style.cursor = '';
            stop.current = null;
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
        stop.current = cleanup;
    };

    return (
        <div
            ref={winRef}
            className={`${windowClass} touch-none ${win.view.pannable ? 'cursor-grab' : ''} ${role === 'application' ? 'focus-ring' : ''}`}
            role={role === 'application' ? 'application' : undefined}
            aria-label={role === 'application' ? label : undefined}
            tabIndex={tabIndex}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            // A drag that panned is not a tap on the dot it ended on.
            onClickCapture={(event) => {
                if (!moved.current) return;
                moved.current = false;
                event.stopPropagation();
                event.preventDefault();
            }}
        >
            <div
                ref={canvasRef}
                role={role === 'group' ? 'group' : undefined}
                aria-label={role === 'group' ? label : undefined}
                className="relative"
                style={{ width: win.canvas.w, height: win.canvas.h, ...canvasStyle }}
            >
                {children}
            </div>
        </div>
    );
}

export interface LocatorMark {
    x: number;
    y: number;
    accent: boolean;
    /** A tick on an edge instead of a dot (the Room's doors): its size in px, and a fainter tone for a closed one. */
    tick?: { w: number; h: number; faint?: boolean };
}

/** "Where am I": a 40 x 50 sketch of the whole Map with the window drawn on it. Only when the window is smaller than the canvas. */
export function Locator({ win, marks, size }: { win: MapWindowState; marks: readonly LocatorMark[]; size?: { w: number; h: number } }) {
    const { view } = win;
    if (!view.pannable) return null;
    // The Map's 40 x 50 box by default; the Room passes its own, so its 792 x 444 world keeps its wide shape.
    const width = size?.w ?? LOCATOR_W;
    const height = size?.h ?? LOCATOR_H;
    return (
        <div
            className="relative flex-none overflow-hidden rounded-md border border-line bg-surface-raised"
            style={{ width, height }}
            aria-hidden="true"
            data-locator=""
        >
            {marks.map((mark, index) => (
                <span
                    key={index}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 ${mark.tick ? '' : 'size-[3px] rounded-full'} ${mark.accent ? 'z-[1] bg-accent' : mark.tick?.faint ? 'bg-faint' : 'bg-muted'}`}
                    style={{ left: `${mark.x}%`, top: `${mark.y}%`, ...(mark.tick ? { width: mark.tick.w, height: mark.tick.h } : {}) }}
                />
            ))}
            <span
                className="absolute border-[1.5px] border-accent"
                style={{
                    left: (view.left / win.canvas.w) * width,
                    top: (view.top / win.canvas.h) * height,
                    width: (Math.min(view.width, win.canvas.w) / win.canvas.w) * width,
                    height: (Math.min(view.height, win.canvas.h) / win.canvas.h) * height,
                }}
            />
        </div>
    );
}
