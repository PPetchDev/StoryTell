'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { BAND_BUTTON, COLUMN, SHORT_HIDDEN } from '@/components/chat/chat-classes';
import { useConnection } from '@/components/connection';
import { ApiError, ApiUnreachableError } from '@/lib/api';
import { RecapEntry, recapApi } from '@/lib/recap';

interface RecapCardProps {
    storyId: number;
    chatId: number;
    /** The Chat's newest Message: the card shows only a Recap written at it, and goes once another follows. */
    newestMessageId: number | null;
    /** Counts the asks from "Previously on…" in "What has happened"; each new one shows the card. */
    openRequest: number;
}

type Phase = 'writing' | 'written' | 'failed' | 'nothing';

/** The API's answer for a Chat with nothing after its Opening (docs/error-codes.md). */
const NOTHING_TO_RECAP = '409.004.120';

/**
 * "Previously on…" (.scratch/previously-on/spec.md): coming back to a Chat after 6 hours or more, a
 * short recap of where the story stands sits above the thread until the user dismisses it; the Chat
 * menu shows it on demand. A failed write shows a quiet Try again, never an error. It gives way on a
 * short screen (the keyboard up), and goes as soon as a new Message follows the one it tells of.
 */
export function RecapCard({ storyId, chatId, newestMessageId, openRequest }: RecapCardProps) {
    const { reportUnreachable } = useConnection();
    const [open, setOpen] = useState(false);
    const [phase, setPhase] = useState<Phase>('writing');
    const [recap, setRecap] = useState<RecapEntry | null>(null);
    /** Folded to three lines until asked: open in full, it left a short phone no room for the story (docs/ui-audit-2026-11-21.md, H3). */
    const [whole, setWhole] = useState(false);
    /** Folded, it hides lines: only then is there more to read. */
    const [cut, setCut] = useState(false);
    /** The text as an element, not a ref: it is a new element once it moves into its Read more button, and that one is measured. */
    const [textEl, setTextEl] = useState<HTMLSpanElement | null>(null);
    // A new recap, or the card shown again, starts folded.
    useEffect(() => {
        setWhole(false);
    }, [recap?.messageId, open]);
    // Measured on every change of size too: hidden on a short screen it measures nothing, and a turned phone re-wraps it.
    useEffect(() => {
        if (!textEl || whole) return;
        const measure = () => {
            // Hidden (a short screen), it has no size to tell.
            if (textEl.clientHeight === 0) return;
            setCut(textEl.scrollHeight > textEl.clientHeight + 1);
        };
        measure();
        const resized = new ResizeObserver(measure);
        resized.observe(textEl);
        return () => resized.disconnect();
    }, [textEl, whole, recap, phase, open]);
    const alive = useRef(true);
    const newestRef = useRef(newestMessageId);
    newestRef.current = newestMessageId;

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const quiet = useCallback(
        (caught: unknown) => {
            if (caught instanceof ApiUnreachableError) reportUnreachable();
        },
        [reportUnreachable],
    );

    const write = useCallback(async () => {
        setPhase('writing');
        try {
            const view = await recapApi.write(storyId, chatId);
            if (!alive.current) return;
            setRecap(view.recap);
            setPhase(view.recap ? 'written' : 'failed');
        } catch (caught) {
            if (!alive.current) return;
            quiet(caught);
            setPhase(caught instanceof ApiError && caught.code === NOTHING_TO_RECAP ? 'nothing' : 'failed');
        }
    }, [storyId, chatId, quiet]);

    // Opening the Chat: shown by itself when one is due, written first if there is none yet.
    useEffect(() => {
        let current = true;
        void (async () => {
            try {
                const view = await recapApi.get(storyId, chatId);
                if (!current || !view.due) return;
                setOpen(true);
                if (view.recap) {
                    setRecap(view.recap);
                    setPhase('written');
                } else {
                    await write();
                }
            } catch (caught) {
                // Nothing shows when it can't even be read: the Chat itself says so.
                if (current) quiet(caught);
            }
        })();
        return () => {
            current = false;
        };
    }, [storyId, chatId, write, quiet]);

    // "Previously on…" in "What has happened": the one for the newest Message, or a new one.
    useEffect(() => {
        if (openRequest === 0) return;
        setOpen(true);
        if (recap && recap.messageId === newestRef.current) {
            setPhase('written');
            return;
        }
        setRecap(null);
        void write();
        // Only a new ask opens it, never a change of what it shows.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openRequest]);

    // A new Message (sent, continued, or one taken back): the recap no longer tells where the story is.
    useEffect(() => {
        if (recap && recap.messageId !== newestMessageId) {
            setOpen(false);
            setRecap(null);
        }
    }, [recap, newestMessageId]);

    if (!open) return null;

    const dismiss = () => {
        setOpen(false);
        if (recap && !recap.dismissed) {
            setRecap({ ...recap, dismissed: true });
            recapApi.dismiss(storyId, chatId).catch(quiet);
        }
    };

    return (
        <section
            className={`-mx-2 shrink-0 border-b border-line bg-surface px-2 pb-1.5 max-lg:-mx-4 max-lg:px-4 ${COLUMN} ${SHORT_HIDDEN}`}
            aria-labelledby={`recap-heading-${chatId}`}
            data-recap
        >
            {/* The heading and its one way to close, a word (brief 2026-12-08-chat, R1, R4): in every state. */}
            <div className="flex items-center gap-2">
                <h2 id={`recap-heading-${chatId}`} className="m-0 min-w-0 flex-1 text-sm font-semibold italic text-text">
                    Previously on…
                </h2>
                <button type="button" className={`${BAND_BUTTON} -mr-3`} aria-label="Dismiss the recap" onClick={dismiss}>
                    Dismiss
                </button>
            </div>
            {phase === 'written' && recap ? (
                (() => {
                    // Two lines at first; whole, at most half the window, scrolling inside (R2, R3).
                    const text = (
                        <span
                            ref={setTextEl}
                            id={`recap-text-${chatId}`}
                            className={[
                                // No display class beside line-clamp-2: a block would undo its clamp.
                                'text-sm whitespace-pre-wrap text-text [overflow-wrap:anywhere]',
                                whole ? 'block max-h-[50dvh] overflow-y-auto overscroll-contain leading-relaxed' : 'line-clamp-2 leading-snug',
                            ].join(' ')}
                            data-recap-text
                        >
                            {recap.text}
                        </span>
                    );
                    return cut || whole ? (
                        // The text itself is what to tap, with its Read more or Show less.
                        <button
                            type="button"
                            className="bare-button block w-full cursor-pointer rounded-md text-left focus-ring-inset"
                            aria-expanded={whole}
                            aria-controls={`recap-text-${chatId}`}
                            onClick={() => setWhole((was) => !was)}
                        >
                            {text}
                            <span className="block text-sm leading-5 font-semibold text-rewrite-text">{whole ? 'Show less' : 'Read more'}</span>
                        </button>
                    ) : (
                        // Room under the second line, as under Read more (review, R2).
                        <p className="m-0 pb-1">{text}</p>
                    );
                })()
            ) : phase === 'writing' ? (
                <p role="status" className="m-0 pb-1 text-sm text-muted motion-safe:animate-pulse-soft">
                    Writing a recap of where the story stands…
                </p>
            ) : phase === 'nothing' ? (
                <p className="m-0 pb-1 text-sm text-muted">Nothing has happened yet: play a little first.</p>
            ) : (
                <div className="flex flex-wrap items-center justify-between gap-x-2 pb-1">
                    <p className="m-0 text-sm text-muted">Couldn’t write the recap.</p>
                    <button type="button" className="button button-quiet button-small min-h-11" onClick={() => void write()}>
                        Try again
                    </button>
                </div>
            )}
        </section>
    );
}
