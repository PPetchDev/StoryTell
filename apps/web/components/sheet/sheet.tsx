'use client';

import { CSSProperties, PointerEvent, ReactNode, RefObject, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { ChevronLeftIcon, CloseIcon } from '@/components/icons';
import { InkLine } from '@/components/ink/ink';

const noSubscription = () => () => {};

/**
 * Puts a layer that covers the page (a sheet, a dialog) at the end of <body>, out of the card that
 * opens it. Left inside, an ancestor that makes its own stacking context (the Reference image column
 * is sticky on a wide screen) caps its z-index there, and the round pictures later in the page were
 * drawn over it. Nothing on the server or during hydration; the layer opens after that.
 */
export function OverPage({ children }: { children: ReactNode }) {
    const inBrowser = useSyncExternalStore(
        noSubscription,
        () => true,
        () => false,
    );
    return inBrowser ? createPortal(children, document.body) : null;
}

/** Everything Tab can land on (audit L39: a summary, a tabindex and contenteditable count too). */
const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'textarea:not([disabled])',
    'select:not([disabled])',
    'summary',
    '[tabindex]:not([tabindex="-1"])',
    '[contenteditable="true"]',
].join(', ');

/** Tab and Shift+Tab wrap around inside the panel, so focus never reaches the page behind it. */
export function keepFocusIn(panel: HTMLElement, event: KeyboardEvent) {
    const focusable = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
        event.preventDefault();
        first.focus();
    }
}

/**
 * The focus rules of a modal panel: on open, focus moves to `initial` (or the panel itself),
 * Tab stays inside, Escape closes it, and on close focus goes back to what had it before.
 * Focus is moved in an effect rather than by autoFocus, since a sheet closing in the same
 * commit hands focus back to its opener first.
 */
export function useModalFocus(
    panel: RefObject<HTMLElement | null>,
    onClose: () => void,
    initial?: RefObject<HTMLElement | null>,
) {
    const close = useRef(onClose);

    useEffect(() => {
        close.current = onClose;
    }, [onClose]);

    useEffect(() => {
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        (initial?.current ?? panel.current)?.focus();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') close.current();
            if (event.key === 'Tab' && panel.current) keepFocusIn(panel.current, event);
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            opener?.focus();
        };
    }, [panel, initial]);
}

/**
 * The focus rules of a modeless panel, which leaves the page behind it in use: focus moves
 * into it on open, Tab moves freely in and out, and Escape closes it while focus is inside.
 * On close, focus goes back to the opener only if it was still in the panel, since by then
 * the author may be typing in the page.
 */
function useModelessFocus(panel: RefObject<HTMLElement | null>, onClose: () => void) {
    const close = useRef(onClose);

    useEffect(() => {
        close.current = onClose;
    }, [onClose]);

    useEffect(() => {
        const node = panel.current;
        const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        node?.focus();
        // Where focus last went, the panel or the page. The panel is gone by cleanup, so it is kept here.
        let inPanel = true;
        const onFocusIn = (event: FocusEvent) => {
            inPanel = !!node?.contains(event.target as Node);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && node?.contains(document.activeElement)) close.current();
        };
        document.addEventListener('focusin', onFocusIn);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('focusin', onFocusIn);
            document.removeEventListener('keydown', onKey);
            if (inPanel) opener?.focus();
        };
    }, [panel]);
}

// The entrance and exit animations (audit L3: the exit, 120ms, is quicker than the 180ms entrance).
const ENTER_BACKDROP = 'motion-safe:animate-fade-in';
const EXIT_BACKDROP = 'motion-safe:animate-fade-out';
const ENTER_PANEL = 'motion-safe:animate-sheet-in';
const EXIT_PANEL = 'motion-safe:animate-sheet-out';
/** From 1024px a sheet over a dimmed page comes from the right edge. */
const ENTER_SIDE = 'lg:motion-safe:animate-panel-in';
const EXIT_SIDE = 'lg:motion-safe:animate-panel-out';
/**
 * What covers the page keeps the layer it came in on for as long as it is open. Given up as the entrance ends, it was
 * drawn anew with the page's own, and on a phone the page showed through it, undimmed, for a frame.
 */
export const KEEP_LAYER = 'will-change-[opacity]';
const KEEP_PANEL_LAYER = 'will-change-[transform,opacity]';

/**
 * Plays the exit on a still copy of the sheet, laid over the page for the moment it takes:
 * inert, hidden from assistive tech and from taps. The sheet itself closes at once, so its focus
 * goes back at once, and opening it again straight away is never lost to a closing one.
 */
function playExit(root: HTMLElement | null) {
    if (!root || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ghost = root.cloneNode(true) as HTMLElement;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.style.pointerEvents = 'none';
    ghost.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    const panel = ghost.querySelector<HTMLElement>('[data-sheet-frame]');
    if (ghost.classList.contains(ENTER_BACKDROP)) ghost.classList.replace(ENTER_BACKDROP, EXIT_BACKDROP);
    ghost.querySelector('[role="dialog"]')?.removeAttribute('role');
    panel?.classList.replace(ENTER_PANEL, EXIT_PANEL);
    panel?.classList.replace(ENTER_SIDE, EXIT_SIDE);
    document.body.appendChild(ghost);
    const remove = () => ghost.remove();
    panel?.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 400);
}

/** Closing: the exit plays on a copy of `root` (playExit), and `onClose` runs now. */
function useExit(root: RefObject<HTMLElement | null>, onClose: () => void) {
    return useCallback(() => {
        playExit(root.current);
        onClose();
    }, [root, onClose]);
}

/** How far down the head must be dragged to close the sheet, in px, or a quarter of its height. */
const DRAG_CLOSE_PX = 96;

/**
 * Drag the sheet's head down to close (audit L1): the panel follows the finger, and a long enough
 * drag closes it, else it springs back. Close and Escape do the same without a drag.
 */
function useDragToClose(panel: RefObject<HTMLElement | null>, close: () => void, sideways = false) {
    const start = useRef<number | null>(null);
    const moved = useRef(0);

    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || (event.target as Element).closest('button')) return;
        // Only a sheet from the bottom is dragged down.
        if (sideways && window.matchMedia('(min-width: 1024px)').matches) return;
        start.current = event.clientY;
        moved.current = 0;
        event.currentTarget.setPointerCapture(event.pointerId);
        if (panel.current) panel.current.style.transition = 'none';
    };
    const onPointerMove = (event: PointerEvent<HTMLElement>) => {
        if (start.current === null || !panel.current) return;
        moved.current = Math.max(0, event.clientY - start.current);
        panel.current.style.transform = `translateY(${moved.current}px)`;
    };
    const onPointerEnd = () => {
        const node = panel.current;
        if (start.current === null || !node) return;
        start.current = null;
        if (moved.current > Math.min(DRAG_CLOSE_PX, node.offsetHeight / 4)) {
            close();
            return;
        }
        node.style.transition = 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
        node.style.transform = '';
    };
    return { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd };
}

interface SheetTopProps {
    title?: string;
    onClose(): void;
    onBack?(): void;
    drag: ReturnType<typeof useDragToClose>;
}

function SheetTop({ title, onClose, onBack, drag }: SheetTopProps) {
    const close = (
        <button
            type="button"
            className="bare-button press focus-ring absolute top-0 -right-2.5 grid size-11 place-items-center rounded-full text-text"
            aria-label="Close"
            onClick={onClose}
        >
            <CloseIcon size={25} strokeWidth={2} />
        </button>
    );
    if (title) {
        return (
            <div className="flex-none touch-none pb-1" {...drag}>
                <div className="relative flex min-h-11 items-center pr-9">
                    {onBack && (
                        <button type="button" className="bare-button press focus-ring -ml-3 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-text" aria-label="Back" title="Back" onClick={onBack} data-sheet-back>
                            <ChevronLeftIcon size={24} strokeWidth={2} />
                        </button>
                    )}
                    <h2 className="m-0 min-w-0 truncate pr-1 font-title text-2xl leading-11 max-[359px]:text-xl max-[359px]:leading-11">{title}</h2>
                    {close}
                </div>
            </div>
        );
    }
    return (
        <div className="relative min-h-11 flex-none touch-none" {...drag}>
            {close}
        </div>
    );
}

interface SheetProps {
    label: string;
    /** A heading in the first row, beside Close. */
    title?: string;
    onClose(): void;
    children: ReactNode;
    /**
     * Half the screen tall, over a page that stays in use: no dimming, no focus trap, and a tap
     * on the page doesn't close it. The page leaves `--sheet-half` of room at its end.
     */
    modeless?: boolean;
    /** A page inside the sheet: Back beside its title, and what Escape does there. Close still closes the whole sheet. */
    onBack?(): void;
}

/**
 * A panel over a dimmed page: up from the bottom of a phone's screen, its upper edge slanted with a pen
 * line along it, and from 1024px at the right, 420px wide and as tall as the screen. Tapping the dimmed
 * page, the Close button, Escape or dragging its head down closes it, with a short slide out
 * (only Close, Escape, the backdrop and the drag play it: a parent that unmounts it just ends it);
 * focus moves into it on open and back on close. A `modeless` sheet leaves the page usable instead.
 */
export function Sheet({ modeless, ...props }: SheetProps) {
    return <OverPage>{modeless ? <ModelessSheet {...props} /> : <ModalSheet {...props} />}</OverPage>;
}

/** The panel's look, shared by both kinds: it scrolls on its own and never scrolls the page (L2). Its upper edge is 16px lower at the left. */
const PANEL = [
    'ink-sheet min-h-0 w-full overscroll-contain px-4 pt-[26px] pb-[calc(0.875rem+env(safe-area-inset-bottom))] focus:outline-none',
    '[background:var(--ink-grain)_0_0/128px,var(--bg)] [clip-path:polygon(0_16px,100%_0,100%_100%,0_100%)]',
].join(' ');
const FRAME = 'relative flex w-full max-w-[40rem] flex-col';

/** The pen line along the panel's upper edge; outside the panel, which scrolls and is cut there. */
const TopEdge = ({ className = '' }: { className?: string }) => (
    <span className={`pointer-events-none absolute inset-x-0 top-0 block h-0 [container-type:inline-size] ${className}`}>
        <InkLine from={['0px', '16px']} to={['100cqw', '0px']} over="5px" />
    </span>
);

function ModalSheet({ label, title, onClose, onBack, children }: Omit<SheetProps, 'modeless'>) {
    const root = useRef<HTMLDivElement>(null);
    const frame = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const close = useExit(root, onClose);
    const drag = useDragToClose(frame, close, true);
    useModalFocus(panel, onBack ?? close);

    return (
        // Cut, not hidden: a box that can scroll is scrolled by the focus as far as the pen line runs out of it.
        <div ref={root} className={`fixed inset-0 z-sheet flex items-end justify-center overflow-clip bg-scrim lg:justify-end ${KEEP_LAYER} ${ENTER_BACKDROP}`} onClick={close}>
            <div ref={frame} className={`${FRAME} max-h-[92dvh] lg:h-dvh lg:max-h-none lg:max-w-[420px] ${KEEP_PANEL_LAYER} ${ENTER_PANEL} ${ENTER_SIDE}`} data-sheet-frame="" onClick={(event) => event.stopPropagation()}>
                <div
                    ref={panel}
                    className={`${PANEL} overflow-y-auto lg:flex-1 lg:px-[22px] lg:pt-5 lg:[clip-path:none]`}
                    role="dialog"
                    aria-modal="true"
                    aria-label={label}
                    tabIndex={-1}
                >
                    <SheetTop title={title} onClose={close} onBack={onBack} drag={drag} />
                    {children}
                </div>
                <TopEdge className="lg:hidden" />
                <InkLine from={['1px', '0px']} to={['1px', '100dvh']} className="max-lg:hidden" style={{ '--dx': '0px' } as CSSProperties} />
            </div>
        </div>
    );
}

function ModelessSheet({ label, title, onClose, children }: Omit<SheetProps, 'modeless' | 'onBack'>) {
    const root = useRef<HTMLDivElement>(null);
    const frame = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const close = useExit(root, onClose);
    const drag = useDragToClose(frame, close);
    useModelessFocus(panel, close);

    return (
        <div ref={root} className="pointer-events-none fixed inset-x-0 bottom-0 z-sheet flex justify-center overflow-x-clip">
            <div ref={frame} className={`${FRAME} pointer-events-auto h-(--sheet-half) ${KEEP_PANEL_LAYER} ${ENTER_PANEL}`} data-sheet-frame="">
                <div ref={panel} className={`${PANEL} flex flex-1 flex-col overflow-hidden`} role="dialog" aria-label={label} tabIndex={-1}>
                    <SheetTop title={title} onClose={close} drag={drag} />
                    {children}
                </div>
                <TopEdge />
            </div>
        </div>
    );
}
