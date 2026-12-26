import { createContext } from 'react';

/*
 * Class lists the Chat screen repeats across its components (docs/adr/0004-tailwind-css.md: a long
 * list goes in a constant). Only the Chat screen's own pieces use them.
 */

/**
 * Whether the Message around a control is the thread's one tab stop (audit H10). Inside the
 * others, the controls every Message repeats (a speaker's Portrait, a Snapshot) leave the Tab
 * order, so Tab goes from the thread to the composer in a step or two; the arrow keys reach
 * the rest. Outside a thread (the Opening preview) everything stays in the Tab order.
 */
export const MessageTabStop = createContext(true);

/**
 * A Message action (✎ Edit, ↺ Again, ▶ Read aloud, ไทย, ⑂ Branch …): a quiet outlined button, 44px
 * tall (audit H27), its edge 3:1 on the page (H14), with pressed, disabled and busy looks (M25).
 */
export const ACTION = [
    'bare-button inline-flex items-center gap-1',
    'min-h-11 px-3.5',
    'rounded-[10px] border-[1.5px] border-field-line bg-surface',
    'text-md font-semibold whitespace-nowrap text-text',
    'cursor-pointer press focus-ring',
    'aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-text',
    'disabled:cursor-not-allowed disabled:border-line disabled:text-faint',
    'aria-busy:cursor-progress motion-safe:aria-busy:animate-pulse-soft',
].join(' ');

/** The icon inside an ACTION, in the text colour so it reads beside the muted label. */
export const ACTION_ICON = 'shrink-0 text-text';

/** A Message action under the newest reply: its icon over its word. */
export const ACTION_WORD = [
    'bare-button flex h-[54px] min-w-[62px] shrink-0 flex-col items-center justify-center gap-[3px] rounded-[10px] px-[5px]',
    'text-sm font-medium whitespace-nowrap text-muted max-[359px]:min-w-[52px] max-[359px]:px-[3px] max-[359px]:text-xs',
    'cursor-pointer press focus-ring aria-pressed:bg-accent-soft aria-pressed:text-text',
    'disabled:cursor-not-allowed disabled:text-faint',
].join(' ');

/**
 * A composer tool: an icon and a short label side by side, 44px tall (docs/ui-audit-2026-11-13.md,
 * M3: four bare icons gave no hint what they did on a phone). The label is the start of the
 * button's name, so voice control finds it by what it shows.
 */
export const TOOL_CHIP = [
    'bare-button inline-flex shrink-0 items-center gap-1',
    // Five tools on one row: at px-2 they are 352px wide, which wrapped the fifth (Cue) on a 360px
    // phone, so below 400px each gives up 4px a side (312px), and below 350px a little more, which
    // fits a 320px one (282px). The row never wraps; see the composer.
    'min-h-11 rounded-full px-1 text-xs font-semibold min-[400px]:px-2 max-[349px]:gap-0.5 max-[349px]:px-0.5',
    'text-muted',
    'cursor-pointer press focus-ring',
    'active:bg-surface-raised',
    // The pressed label is small text, so it takes the accent made for text (4.5:1 on the tint in both themes), not the icon accent.
    'aria-pressed:bg-accent-soft aria-pressed:text-rewrite-text',
    'disabled:cursor-not-allowed disabled:text-faint aria-disabled:cursor-not-allowed aria-disabled:text-faint',
].join(' ');

/**
 * A round icon button (the top bar's ‹ and ⋯, Undo, 🎤): 44px (audit H28), a quiet tint while
 * pressed, the faint colour when it can't be used.
 */
export const ICON_BUTTON = [
    'bare-button grid shrink-0 place-items-center',
    'size-11 rounded-full',
    'text-muted',
    'cursor-pointer press focus-ring',
    'active:bg-surface-raised',
    'aria-pressed:bg-accent-soft aria-pressed:text-accent',
    'disabled:cursor-not-allowed disabled:text-faint aria-disabled:cursor-not-allowed aria-disabled:text-faint',
].join(' ');

/** The key at the end of the box row (Send, Continue, Stop, Done): its icon over its word, and beside it from 1024px. */
export const ROW_KEY = 'button w-[92px] shrink-0 flex-col gap-px px-1 text-[0.90625rem] leading-[1.2] max-[359px]:w-[84px] lg:w-auto lg:min-w-[9.5rem] lg:flex-row lg:gap-[9px] lg:px-6 lg:text-lg';

/** A notice over the writing box: one line and what to do about it. */
export const BAND = 'mb-2 flex min-h-11 min-w-0 items-center gap-1 rounded-[10px] border-[1.5px] border-notice-line bg-notice-surface pr-1 pl-[13px] text-md font-medium text-text';

/** A text box in a Chat sheet or form: the pen's frame, whose room is left round it, and the shared focus ring (M2). */
export const TEXT_BOX = [
    'mx-[5px] my-1.5 block w-[calc(100%-10px)] min-w-0 min-h-[50px] px-4 py-3',
    'pen-frame bg-transparent',
    'font-story text-[1.0625rem] font-normal text-text',
    'focus-ring',
].join(' ');

/**
 * A band's one way to close it, as a word (brief 2026-12-08-chat, section 6.3): Dismiss, Clear, Hide,
 * Got it. 44px tall; its name for screen readers adds what it closes ("Clear the Cue").
 */
export const BAND_BUTTON = [
    'bare-button inline-flex min-h-11 shrink-0 items-center px-3',
    'text-md font-semibold text-text whitespace-nowrap underline underline-offset-3',
    'cursor-pointer press focus-ring-inset',
    'disabled:cursor-not-allowed disabled:text-faint',
].join(' ');

/** A small heading over a group of lines (the Saved replies tray, Suggested reply kinds). */
export const LABEL_CAPS = 'text-sm font-semibold text-muted';

/** A quiet line under the box or in a panel: "Thinking up replies…", "Transcribing…". */
export const PANEL_NOTE = 'mt-0 mb-1 text-md text-muted';

/** A small turning arc: busy, drawn still when motion is reduced (it still reads as "loading"). */
export function Spinner({ size = 16 }: { size?: number }) {
    return (
        <svg
            viewBox="0 0 24 24"
            width={size}
            height={size}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
            className="shrink-0 motion-safe:animate-spin"
        >
            <path d="M21 12a9 9 0 1 1-9-9" />
        </svg>
    );
}

/**
 * The Chat's reading column on a PC (spec: "Desktop layout"): the top bar, the toasts
 * and the composer keep about 48rem in the middle while the thread scrolls across the page.
 */
export const COLUMN = 'lg:mx-auto lg:w-[min(100%_-_3rem,48rem)]';

/**
 * What stands between the top bar and the thread gives way on a short screen
 * (docs/ui-audit-2026-11-16.md H1): the keyboard shrinks the page, and the Scene strip of then, the Sudden event
 * and the Ending together left the thread no room at all. Under 560px of height (a phone with its
 * keyboard up) the Ending goes and the Sudden event is one line; under 440px (a phone on its side,
 * a small phone's keyboard) they all go. They are back as soon as there is room.
 */
export const SHORT_HIDDEN = '[@media(max-height:560px)]:hidden';
/** Shown only on that short screen: what the one line says in place of what went. */
export const SHORT_ONLY = 'hidden [@media(max-height:560px)]:inline';
export const SHORTEST_HIDDEN = '[@media(max-height:440px)]:hidden';
