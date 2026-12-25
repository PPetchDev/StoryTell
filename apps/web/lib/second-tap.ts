/** Longer than the gap between the two taps of a fast double tap, shorter than it takes to read what came. */
const HOLD_MS = 350;
/** And never less than this from the tap itself: a page that came at once would let go just as a slow second tap falls. */
const FROM_TAP_MS = 550;
/** How long after a tap a change under it still counts as what the tap brought: a page may take a while to come. */
const WATCH_MS = 2000;
/** The spot that takes no tap: as wide as a thumb wanders between two taps (size-24). */
const SPOT_PX = 96;
const SPOT = 'pointer-events-none fixed z-toast size-24 -translate-1/2 rounded-full';
const CONTROL = 'button, a, input, select, textarea, label, summary, [role], [tabindex]';

interface Tap {
    x: number;
    y: number;
    at: number;
    /** What was under it when last looked at: the control, or the element itself. */
    under: Element | null;
    /** The spot has been covered for it already. */
    held?: boolean;
}

let tap: Tap | null = null;
let shield: HTMLElement | null = null;
let observer: MutationObserver | null = null;

/** What moves under the finger by itself, step by step: each tap there is meant, however fast. */
const STEPS = '[data-tap-steps]';

function sameSteps(one: Element | null, other: Element | null): boolean {
    const steps = one?.closest(STEPS);
    return !!steps && steps === other?.closest(STEPS);
}

function underTap({ x, y }: Tap): Element | null {
    const element = document.elementsFromPoint(x, y).find((one) => one !== shield) ?? null;
    return element?.closest(CONTROL) ?? element;
}

/** Covers the tapped spot for a moment. Only while its animation runs, so one left behind could never lock the page. */
function hold({ x, y, at }: Tap): void {
    shield?.remove();
    const layer = document.createElement('div');
    layer.className = SPOT;
    layer.style.left = `${x}px`;
    layer.style.top = `${y}px`;
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('data-tap-shield', '');
    document.body.append(layer);
    shield = layer;
    layer.animate([{ pointerEvents: 'auto' }, { pointerEvents: 'auto' }], Math.max(HOLD_MS, at + FROM_TAP_MS - performance.now())).onfinish = () => layer.remove();
}

function look(): void {
    if (!tap) return;
    if (performance.now() - tap.at > WATCH_MS) {
        tap = null;
        observer?.disconnect();
        return;
    }
    const now = underTap(tap);
    if (now === tap.under) return;
    const step = sameSteps(tap.under, now);
    tap.under = now;
    if (step) return;
    tap.held = true;
    hold(tap);
}

/** Something stopped moving, a sheet that slid in: what lies under the spot now came with the change already covered. */
function settle(): void {
    if (tap?.held) tap.under = underTap(tap);
    else look();
}

/**
 * One guard for the whole app (docs: .scratch/app-rework/issues/05-home-and-story-page.md): a fast
 * second tap was meant for what was there at the first. When what is under the finger is swapped
 * for something else, a page, a sheet, a row that moved up, that spot takes no tap for a moment.
 * Two taps on a control that stays are two taps, and so are two on a row that steps along under the
 * finger (`data-tap-steps`: the cast on the Story page). The keyboard and a screen reader's own press go on
 * as ever. Answers how to stop.
 */
export function guardSecondTaps(): () => void {
    // Told of a change as soon as the script that made it ends, so before any tap that waited for it.
    observer = new MutationObserver(look);
    const onClick = (event: MouseEvent) => {
        // The keyboard, a screen reader, a script.
        if (event.detail === 0) return;
        const next: Tap = { x: event.clientX, y: event.clientY, at: performance.now(), under: null };
        next.under = underTap(next);
        tap = next;
        observer?.observe(document.body, { childList: true, subtree: true });
    };
    // Scrolling moves things under the spot too, and the next flick starts there: that is no second tap.
    const forget = () => {
        tap = null;
        observer?.disconnect();
    };
    // A press that falls past the cover is a new tap: nothing it sets off may cover the spot before its own click.
    const onPress = (event: PointerEvent) => {
        if (!tap || event.target === shield) return;
        const near = Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= SPOT_PX / 2;
        if (!near || performance.now() - tap.at > FROM_TAP_MS) forget();
        else look();
    };
    // Whoever writes or picks something else has read what came: their next tap is meant.
    const onInput = (event: Event) => {
        if (!tap || !(event.target instanceof Element) || event.target.closest(CONTROL) === tap.under) return;
        forget();
        shield?.remove();
    };
    window.addEventListener('click', onClick, true);
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('input', onInput, true);
    window.addEventListener('transitionend', settle, true);
    window.addEventListener('animationend', settle, true);
    window.addEventListener('touchmove', forget, { capture: true, passive: true });
    window.addEventListener('wheel', forget, { capture: true, passive: true });
    return () => {
        window.removeEventListener('click', onClick, true);
        window.removeEventListener('pointerdown', onPress, true);
        window.removeEventListener('input', onInput, true);
        window.removeEventListener('transitionend', settle, true);
        window.removeEventListener('animationend', settle, true);
        window.removeEventListener('touchmove', forget, true);
        window.removeEventListener('wheel', forget, true);
        forget();
        observer = null;
    };
}

/** For a page that comes in the same place with the same control under the finger (Back in a sheet, Next in a tour): it is another page all the same. */
export function pageChanged(): void {
    if (tap && performance.now() - tap.at <= WATCH_MS) hold(tap);
}
