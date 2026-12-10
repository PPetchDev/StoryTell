'use client';

import { CSSProperties, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { DOT, Spot } from '@/lib/arrange';

// The Map is always 480 x 600 px (amendment 2026-12-10-story-map-step-2a-amendment-fixed-size). Where the page column is narrower
// (a phone) the canvas sits behind a window that pans by a finger or the mouse. Dots stay 44px; nothing is scaled.

export const CANVAS_W = 480;
export const CANVAS_H = 600;
/** Panning smaller than this is not worth a hint or a locator (the 2px of the window border on a 480px column). */
const PAN_ROOM = 4;
const TOUCH_SLOP = 3;
const MOUSE_SLOP = 4;
const LOCATOR_W = 40;
const LOCATOR_H = 50;

/** The window: the page column wide (at most 482px with its border), and shorter than the screen on a phone so the page can still be dragged. */
export const WINDOW_CLASS =
    'relative mx-auto h-[602px] w-full max-w-[482px] overflow-hidden rounded-lg border border-line bg-surface-raised overscroll-contain ' +
    'max-[511px]:h-[clamp(320px,calc(100svh-200px),602px)] min-[512px]:[@media(max-height:399px)]:h-[320px]';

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
const pixelOf = (spot: Spot) => ({
    x: clamp((spot.x / 100) * CANVAS_W, DOT / 2, CANVAS_W - DOT / 2),
    y: clamp((spot.y / 100) * CANVAS_H, DOT / 2, CANVAS_H - DOT / 2),
});

export type MapWindowState = ReturnType<typeof useMapWindow>;

/** The window onto the canvas: where it starts, where it looks, and how to move it. `start` is a spot to centre on at open (not remembered). */
export function useMapWindow(start: Spot | null) {
    const winRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<View>({ left: 0, top: 0, width: CANVAS_W, height: CANVAS_H, pannable: false });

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
        const middle = start ? pixelOf(start) : { x: CANVAS_W / 2, y: CANVAS_H / 2 };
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
        const { x, y } = pixelOf(spot);
        const inside = x - DOT / 2 >= el.scrollLeft && x + DOT / 2 <= el.scrollLeft + el.clientWidth && y - DOT / 2 >= el.scrollTop && y + DOT / 2 <= el.scrollTop + el.clientHeight;
        if (inside) return;
        el.scrollTo({
            left: clamp(x - el.clientWidth / 2, 0, el.scrollWidth - el.clientWidth),
            top: clamp(y - el.clientHeight / 2, 0, el.scrollHeight - el.clientHeight),
            behavior: reduced() ? 'auto' : 'smooth',
        });
    }, []);

    return { winRef, canvasRef, view, panBy, reveal };
}

interface MapViewProps {
    win: MapWindowState;
    label: string;
    /** Mouse: a drag that starts on a dot pans too (the Map page); on the Arrange page it moves the dot. */
    panFromDots: boolean;
    /** True while a Place is held (lifted): the window then never pans by the finger. */
    isHolding?: () => boolean;
    canvasStyle?: CSSProperties;
    children: ReactNode;
}

/** The window and the 480 x 600 canvas inside it (role group, `label`): its children are positioned in the canvas. */
export function MapView({ win, label, panFromDots, isHolding, canvasStyle, children }: MapViewProps) {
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
            className={`${WINDOW_CLASS} touch-none ${win.view.pannable ? 'cursor-grab' : ''}`}
            onPointerDown={onPointerDown}
            // A drag that panned is not a tap on the dot it ended on.
            onClickCapture={(event) => {
                if (!moved.current) return;
                moved.current = false;
                event.stopPropagation();
                event.preventDefault();
            }}
        >
            <div ref={canvasRef} role="group" aria-label={label} className="relative" style={{ width: CANVAS_W, height: CANVAS_H, ...canvasStyle }}>
                {children}
            </div>
        </div>
    );
}

export interface LocatorMark {
    x: number;
    y: number;
    accent: boolean;
}

/** "Where am I": a 40 x 50 sketch of the whole Map with the window drawn on it. Only when the window is smaller than the canvas. */
export function Locator({ win, marks }: { win: MapWindowState; marks: readonly LocatorMark[] }) {
    const { view } = win;
    if (!view.pannable) return null;
    return (
        <div
            className="relative flex-none overflow-hidden rounded-md border border-line bg-surface-raised"
            style={{ width: LOCATOR_W, height: LOCATOR_H }}
            aria-hidden="true"
            data-locator=""
        >
            {marks.map((mark, index) => (
                <span
                    key={index}
                    className={`absolute size-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full ${mark.accent ? 'z-[1] bg-accent' : 'bg-muted'}`}
                    style={{ left: `${mark.x}%`, top: `${mark.y}%` }}
                />
            ))}
            <span
                className="absolute border-[1.5px] border-accent"
                style={{
                    left: (view.left / CANVAS_W) * LOCATOR_W,
                    top: (view.top / CANVAS_H) * LOCATOR_H,
                    width: (Math.min(view.width, CANVAS_W) / CANVAS_W) * LOCATOR_W,
                    height: (Math.min(view.height, CANVAS_H) / CANVAS_H) * LOCATOR_H,
                }}
            />
        </div>
    );
}
