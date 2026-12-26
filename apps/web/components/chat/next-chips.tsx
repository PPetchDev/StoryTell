'use client';

import { ReactNode, useEffect, useRef } from 'react';

import { CloseIcon } from '@/components/icons';
import { SCROLL_FADES, useScrollFade } from '@/lib/scroll-fade';

/** One thing set for the next message, as a chip. */
export interface NextChip {
    key: 'cue' | 'roll' | 'face' | 'speaker';
    /** What it is, for a screen reader, before what it says. */
    label: string;
    icon: ReactNode;
    /** What it says: the whole of it, but for a Cue, which is cut at the chip's width. */
    words: string;
    /** The whole Cue, as a title. */
    title?: string;
    /** Opens its sheet again; left out for one without a sheet. */
    onOpen?(): void;
    clearLabel: string;
    onClear(): void;
}

/** 38px to look at in a 44px target: the fill is drawn inside. */
const CHIP = [
    'relative isolate flex h-11 shrink-0 items-center text-[0.90625rem] font-medium text-text',
    'before:absolute before:inset-x-0 before:inset-y-[3px] before:-z-10 before:rounded-[9px] before:bg-accent-soft before:content-[""]',
    'motion-safe:animate-fade-in',
].join(' ');

const WORDS = 'flex h-11 min-w-0 items-center gap-1.5 pl-3';

/**
 * What is set for the next message, on one line above the composer's row: Cue, Roll, face, next
 * speaker. Too many for the screen scroll sideways and fade at an end that hides more; one just set
 * comes into sight.
 */
export function NextChips({ chips, locked, onCleared }: { chips: NextChip[]; locked: boolean; onCleared(): void }) {
    const row = useRef<HTMLDivElement>(null);
    const fade = useScrollFade(row);
    const keys = chips.map((chip) => chip.key).join(' ');
    const before = useRef('');
    useEffect(() => {
        const added = keys.split(' ').filter((key) => key !== '' && !before.current.split(' ').includes(key));
        before.current = keys;
        const scroller = row.current;
        const chip = added.length > 0 ? scroller?.querySelector<HTMLElement>(`[data-band="${added.at(-1)}"]`) : null;
        if (!scroller || !chip) return;
        const shown = scroller.getBoundingClientRect();
        const at = chip.getBoundingClientRect();
        if (at.right > shown.right) scroller.scrollLeft += at.right - shown.right;
        else if (at.left < shown.left) scroller.scrollLeft -= shown.left - at.left;
    }, [keys]);
    if (chips.length === 0) return null;
    return (
        <div
            ref={row}
            className={`mb-1.5 flex min-w-0 gap-2 overflow-x-auto [scrollbar-width:none] max-lg:-mr-3 [&::-webkit-scrollbar]:hidden ${SCROLL_FADES[fade]}`}
            role="group"
            aria-label="Set for the next message"
            data-band="next"
            data-fade={fade}
        >
            {chips.map((chip) => {
                const words = (
                    <>
                        <span className="shrink-0" aria-hidden="true">
                            {chip.icon}
                        </span>
                        <span className={chip.key === 'cue' ? 'truncate' : 'whitespace-nowrap'}>{chip.words}</span>
                    </>
                );
                return (
                    <div key={chip.key} className={`${CHIP} ${chip.key === 'cue' ? 'max-w-[60%]' : ''}`} role="group" aria-label={chip.label} data-band={chip.key}>
                        {chip.onOpen ? (
                            <button type="button" className={`bare-button cursor-pointer rounded-l-md press focus-ring-inset disabled:cursor-not-allowed ${WORDS}`} title={chip.title} disabled={locked} onClick={chip.onOpen}>
                                {words}
                            </button>
                        ) : (
                            <span className={WORDS} title={chip.title}>{words}</span>
                        )}
                        <button
                            type="button"
                            className="bare-button grid size-11 shrink-0 cursor-pointer place-items-center rounded-full press focus-ring-inset disabled:cursor-not-allowed disabled:text-faint"
                            aria-label={chip.clearLabel}
                            title={chip.clearLabel}
                            disabled={locked}
                            // The box keeps the focus of someone in the middle of writing.
                            onPointerDown={(event) => event.preventDefault()}
                            onClick={() => {
                                chip.onClear();
                                onCleared();
                            }}
                        >
                            <CloseIcon size={14} strokeWidth={2.4} />
                        </button>
                    </div>
                );
            })}
        </div>
    );
}
