'use client';

import { PointerEvent, ReactNode, RefObject, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { ChevronLeftIcon, CloseIcon } from '@/components/icons';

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
/** A `side` sheet comes from the right edge on a wide screen. */
const ENTER_SIDE = 'lg:motion-safe:animate-panel-in';
const EXIT_SIDE = 'lg:motion-safe:animate-panel-out';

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
    const panel = ghost.querySelector<HTMLElement>('[role="dialog"]');
    if (ghost.classList.contains(ENTER_BACKDROP)) ghost.classList.replace(ENTER_BACKDROP, EXIT_BACKDROP);
    panel?.removeAttribute('role');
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

/** How far down the grip must be dragged to close the sheet, in px, or a quarter of its height. */
const DRAG_CLOSE_PX = 96;

/**
 * Drag the grip row down to close (audit L1): the panel follows the finger, and a long enough
 * drag closes it, else it springs back. Close and Escape do the same without a drag.
 */
function useDragToClose(panel: RefObject<HTMLElement | null>, close: () => void, sideways = false) {
    const start = useRef<number | null>(null);
    const moved = useRef(0);

    const onPointerDown = (event: PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || (event.target as Element).closest('button')) return;
        // At the side of a wide screen there is no grip: only a sheet from the bottom is dragged down.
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
    side?: boolean;
    drag: ReturnType<typeof useDragToClose>;
}

function SheetTop({ title, onClose, onBack, side = false, drag }: SheetTopProps) {
    const close = (
        <button
            type="button"
            className="bare-button press absolute top-0 -right-2 grid size-11 place-items-center rounded-full text-muted"
            aria-label="Close"
            onClick={onClose}
        >
            <CloseIcon size={20} strokeWidth={2} />
        </button>
    );
    // A title gets a row of its own under the grip, so the two never overlap.
    if (title) {
        return (
            <div className="flex-none touch-none" {...drag}>
                <div className={`flex h-5 items-center justify-center ${side ? 'lg:h-3 lg:*:hidden' : ''}`}>
                    <span className="h-1 w-10 cursor-grab rounded-full bg-field-line" aria-hidden="true" />
                </div>
                <div className="relative flex min-h-11 items-center pr-13">
                    {onBack && (
                        <button type="button" className="bare-button press focus-ring -ml-3 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-text" aria-label="Back" title="Back" onClick={onBack} data-sheet-back>
                            <ChevronLeftIcon size={22} strokeWidth={2} />
                        </button>
                    )}
                    <h2 className="m-0 min-w-0 truncate text-base leading-11">{title}</h2>
                    {close}
                </div>
            </div>
        );
    }
    return (
        <div className="relative flex min-h-10 flex-none touch-none items-center justify-center" {...drag}>
            <span className="h-1 w-10 cursor-grab rounded-full bg-field-line" aria-hidden="true" />
            {close}
        </div>
    );
}

interface SheetProps {
    label: string;
    /** A heading in the grip row, beside Close. */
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
    /** From 1024px, a panel at the right edge, as tall as the screen (about 400px wide). */
    side?: boolean;
}

/**
 * A panel that slides up from the bottom of the screen over a dimmed page. Tapping the dimmed
 * page, the Close button, Escape or dragging the grip down closes it, with a short slide out
 * (only Close, Escape, the backdrop and the grip play it: a parent that unmounts it just ends it);
 * focus moves into it on open and back on close. A `modeless` sheet leaves the page usable instead.
 */
export function Sheet({ modeless, ...props }: SheetProps) {
    return <OverPage>{modeless ? <ModelessSheet {...props} /> : <ModalSheet {...props} />}</OverPage>;
}

/** The panel's look, shared by both kinds: it scrolls on its own and never scrolls the page (L2). */
const PANEL =
    'w-full max-w-[40rem] overscroll-contain rounded-t-2xl bg-surface px-4 pt-1 pb-[calc(1rem+env(safe-area-inset-bottom))] focus:outline-none';

const SIDE = 'max-h-[92dvh] lg:h-dvh lg:max-h-none lg:max-w-[25rem] lg:rounded-none lg:border-l lg:border-line lg:pt-0';

function ModalSheet({ label, title, onClose, onBack, side = false, children }: Omit<SheetProps, 'modeless'>) {
    const root = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const close = useExit(root, onClose);
    const drag = useDragToClose(panel, close, side);
    useModalFocus(panel, onBack ?? close);

    return (
        <div ref={root} className={`fixed inset-0 z-sheet flex items-end justify-center bg-scrim ${side ? 'lg:justify-end' : ''} ${ENTER_BACKDROP}`} onClick={close}>
            <div
                ref={panel}
                className={`${PANEL} overflow-y-auto ${side ? `${SIDE} ${ENTER_SIDE}` : 'max-h-[85dvh]'} ${ENTER_PANEL}`}
                role="dialog"
                aria-modal="true"
                aria-label={label}
                tabIndex={-1}
                onClick={(event) => event.stopPropagation()}
            >
                <SheetTop title={title} onClose={close} onBack={onBack} side={side} drag={drag} />
                {children}
            </div>
        </div>
    );
}

function ModelessSheet({ label, title, onClose, children }: Omit<SheetProps, 'modeless' | 'onBack' | 'side'>) {
    const root = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const close = useExit(root, onClose);
    const drag = useDragToClose(panel, close);
    useModelessFocus(panel, close);

    return (
        <div ref={root} className="pointer-events-none fixed inset-x-0 bottom-0 z-sheet flex justify-center">
            <div
                ref={panel}
                className={`${PANEL} pointer-events-auto flex h-(--sheet-half) flex-col overflow-hidden border-t border-line shadow-[0_-10px_40px_var(--shadow-strong)] ${ENTER_PANEL}`}
                role="dialog"
                aria-label={label}
                tabIndex={-1}
            >
                <SheetTop title={title} onClose={close} drag={drag} />
                {children}
            </div>
        </div>
    );
}
