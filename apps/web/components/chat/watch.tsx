'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';

import { announce } from '@/components/announcer';
import { ICON_BUTTON } from '@/components/chat/chat-classes';
import { useConnection } from '@/components/connection';
import { CloseIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet/sheet';
import { ApiError, apiFetch, ApiUnreachableError } from '@/lib/api';
import type { Chat, MessagePart } from '@/lib/chat';
import { waitedFor } from '@/lib/telling';
import { followWatch, Watch, WATCH_CHOICES, watchApi, watchCostLine, watchEndedLine } from '@/lib/watch';

/** An eye: the story plays while you watch. */
export function EyeIcon({ size = 18, className }: { size?: number; className?: string }) {
    return (
        <svg
            viewBox="0 0 24 24"
            width={size}
            height={size}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            className={className}
        >
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            <circle cx="12" cy="12" r="2.8" />
        </svg>
    );
}

export interface WatchControl {
    /** The Chat's Watch, running or ended by itself; null with none. */
    watch: Watch | null;
    running: boolean;
    /** The reply being written while Watch runs; null between replies. */
    replySoFar: MessagePart[] | null;
    /** How the last Watch ended by itself, until closed; null otherwise. */
    notice: string | null;
    /** Starts a Watch; answers the error to show, or null. */
    start(replies: number): Promise<string | null>;
    /** Stops the Watch and re-reads the Chat once its reply in progress has unwound. */
    stop(): Promise<void>;
    stopping: boolean;
    /** Lets go of the Watch here without asking the API: a send stops it there (.scratch/watch-mode/spec.md). */
    detach(): void;
    /** A turn starts with no Watch running: a read of the Chat still on its way is older than what the turn brings. */
    dropReads(): void;
    /** Closes the ended Watch's line, and forgets the Watch on the API. */
    dismiss(): void;
}

/**
 * Watch on the Chat screen (.scratch/watch-mode/spec.md): reads the Chat's Watch when it opens,
 * follows a running one's event stream (the reply as it is written, the count, the end), and
 * re-reads the Chat for each reply it adds, handing it to `onChat` (and `onReply`, for Auto-read). `onWhole`,
 * given with Check replies on, hears of a reply that comes finished, once, if it was waited for here.
 */
export function useWatch(storyId: number, chatId: number, onChat: (chat: Chat) => void, onReply?: (chat: Chat) => void, onWhole?: () => void): WatchControl {
    const { reportUnreachable } = useConnection();
    const [watch, setWatch] = useState<Watch | null>(null);
    const [replySoFar, setReplySoFar] = useState<MessagePart[] | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [stopping, setStopping] = useState(false);
    const follower = useRef<AbortController | null>(null);
    const onChatRef = useRef(onChat);
    const onReplyRef = useRef(onReply);
    const onWholeRef = useRef(onWhole);
    useEffect(() => {
        onChatRef.current = onChat;
        onReplyRef.current = onReply;
        onWholeRef.current = onWhole;
    });

    const follow = useCallback(
        (from: Watch) => {
            follower.current?.abort();
            const controller = new AbortController();
            follower.current = controller;
            let done = from.done;
            let frame = 0;
            /** Since when the next reply is waited for; null once it has come. A Watch found under way may have it ready. */
            let since: number | null = from.done === 0 ? performance.now() : null;
            /** Since when the reply that has come was waited for, until it is on the page: the wait for the next can begin before that. */
            let came: number | null = null;
            const tell = () => {
                if (came !== null && waitedFor(came)) onWholeRef.current?.();
                came = null;
            };
            /** Counts the `parts` events, so a re-read never clears the reply that came after it. */
            let partsSeen = 0;
            /** The re-reads by number, as they are asked: the last one asked, the last that found a new reply, the newest that has come. */
            let asked = 0;
            let addedAt = 0;
            let landed = 0;
            /**
             * `ended`: the Watch that has just ended. It is over on the page only with the Chat that has its last
             * reply, as a turn is: before that the reply would go, and the one over it would be told again.
             */
            const reread = (added: boolean, ended: Watch | null) => {
                const seen = partsSeen;
                const nth = ++asked;
                if (added) addedAt = nth;
                apiFetch<Chat>(`/stories/${storyId}/chats/${chatId}`).then(
                    (next) => {
                        // One that comes after a newer one is of an older Chat.
                        if (controller.signal.aborted || nth < landed) return;
                        // This one may be the first to bring a reply that a slower one was asked for.
                        const news = added || addedAt > landed;
                        landed = nth;
                        onChatRef.current(next);
                        if (ended) setWatch(ended);
                        if (partsSeen === seen) {
                            cancelAnimationFrame(frame);
                            setReplySoFar(null);
                            // Stored and read before its frame: it is on the page now.
                            tell();
                        }
                        if (!news) return;
                        onReplyRef.current?.(next);
                        const reply = next.messages.at(-1);
                        const speakers = reply?.kind === 'ai' ? [...new Set(reply.parts.flatMap((part) => (part.kind === 'speech' ? [part.speakerName] : [])))] : [];
                        announce(speakers.length > 0 ? `Reply from ${speakers.join(', ')}.` : 'New reply.');
                    },
                    (caught: unknown) => {
                        if (ended && !controller.signal.aborted) {
                            setWatch(ended);
                            setReplySoFar(null);
                        }
                        if (caught instanceof ApiUnreachableError) reportUnreachable();
                    },
                );
            };
            void followWatch(storyId, chatId, controller.signal, {
                watch: (next) => {
                    if (controller.signal.aborted) return;
                    if (!next) {
                        setWatch(null);
                        setReplySoFar(null);
                        return;
                    }
                    const ended = next.status === 'ended' ? next : null;
                    if (!ended) setWatch(next);
                    const added = next.done > done;
                    done = next.done;
                    if (added) since = performance.now();
                    if (added || ended) reread(added, ended);
                    if (ended) {
                        const line = watchEndedLine(ended);
                        setNotice(line);
                        if (line) announce(line);
                    }
                },
                parts: (parts) => {
                    partsSeen++;
                    if (since !== null) came = since;
                    since = null;
                    cancelAnimationFrame(frame);
                    // At most once a frame, as a turn's reply so far is drawn.
                    frame = requestAnimationFrame(() => {
                        if (controller.signal.aborted) return;
                        setReplySoFar(parts);
                        tell();
                    });
                },
            })
                .catch(() => {
                    // The Chat went, or the API refused: the next read of the Chat tells.
                })
                // The follower stays: the Chat may still be on its way, and a Stop, a turn or another Watch lets go of that too.
                .finally(() => cancelAnimationFrame(frame));
        },
        [storyId, chatId, reportUnreachable],
    );

    // The Chat's Watch when it opens: one running is followed, one that ended by itself says how.
    useEffect(() => {
        let cancelled = false;
        watchApi.state(storyId, chatId).then(
            (state) => {
                if (cancelled || !state.watch) return;
                setWatch(state.watch);
                if (state.watch.status === 'running') follow(state.watch);
                else setNotice(watchEndedLine(state.watch));
            },
            () => {
                // No Watch to show: play goes on as ever.
            },
        );
        return () => {
            cancelled = true;
            follower.current?.abort();
            follower.current = null;
        };
    }, [storyId, chatId, follow]);

    const start = async (replies: number): Promise<string | null> => {
        try {
            const started = await watchApi.start(storyId, chatId, replies);
            setNotice(null);
            setWatch(started);
            follow(started);
            announce(`Watching ${replies} replies.`);
            return null;
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) reportUnreachable();
            return caught instanceof ApiError ? caught.message : "Couldn't start watching.";
        }
    };

    const stop = async () => {
        follower.current?.abort();
        const controller = new AbortController();
        follower.current = controller;
        setStopping(true);
        try {
            await watchApi.stop(storyId, chatId);
            announce('Stopped watching.');
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) reportUnreachable();
        } finally {
            setStopping(false);
            setWatch(null);
            setReplySoFar(null);
            setNotice(null);
        }
        try {
            const next = await apiFetch<Chat>(`/stories/${storyId}/chats/${chatId}`);
            if (!controller.signal.aborted) onChatRef.current(next);
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) reportUnreachable();
        }
    };

    const dropReads = () => {
        follower.current?.abort();
        follower.current = null;
    };

    const detach = () => {
        dropReads();
        setWatch(null);
        setReplySoFar(null);
        setNotice(null);
    };

    const dismiss = () => {
        setNotice(null);
        setWatch(null);
        void watchApi.stop(storyId, chatId).catch(() => undefined);
    };

    const running = watch?.status === 'running';
    return { watch, running, replySoFar: running ? replySoFar : null, notice, start, stop, stopping, detach, dropReads, dismiss };
}

interface WatchBandProps {
    control: WatchControl;
}

/**
 * Over the composer's tools while Watch runs: how far it has got, and Stop. Once it ended by
 * itself, how it ended, until closed. One row on a 320px phone: the words truncate before Stop.
 */
export function WatchBand({ control }: WatchBandProps) {
    const { watch, running, notice } = control;
    if (running && watch) {
        const at = Math.min(watch.done + 1, watch.replies);
        return (
            <div className="flex min-w-0 items-center gap-2 rounded-[10px] bg-accent-soft pl-3 text-md" role="group" aria-label="Watch" data-band="watch">
                <EyeIcon size={16} className="shrink-0 text-rewrite-text" />
                <span className="min-w-0 flex-1 truncate" aria-live="polite">
                    <span className="font-semibold text-rewrite-text">Watching</span> · {at} of {watch.replies}
                </span>
                <span
                    className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-surface max-[359px]:hidden"
                    role="progressbar"
                    aria-label="Replies watched"
                    aria-valuemin={0}
                    aria-valuemax={watch.replies}
                    aria-valuenow={watch.done}
                >
                    <span className="block h-full bg-accent-fill" style={{ width: `${(100 * watch.done) / watch.replies}%` }} />
                </span>
                <button
                    type="button"
                    className="bare-button inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-md font-semibold text-text press focus-ring disabled:cursor-not-allowed disabled:text-faint"
                    disabled={control.stopping}
                    onClick={() => void control.stop()}
                >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
                        <rect x="6.5" y="6.5" width="11" height="11" rx="1.5" />
                    </svg>
                    {control.stopping ? 'Stopping…' : 'Stop'}
                </button>
            </div>
        );
    }
    if (!notice) return null;
    return (
        <div className="flex min-w-0 items-center gap-1 rounded-[10px] bg-accent-soft pl-3 text-md" data-band="watch-ended">
            <EyeIcon size={16} className="shrink-0 text-rewrite-text" />
            <p className="m-0 min-w-0 flex-1 truncate" title={notice}>
                {notice}
            </p>
            <button type="button" className={ICON_BUTTON} aria-label="Close" onClick={control.dismiss}>
                <CloseIcon size={18} />
            </button>
        </div>
    );
}

interface WatchSheetProps {
    storyId: number;
    chatId: number;
    identityName: string;
    onStart(replies: number): Promise<string | null>;
    onClose(): void;
}

/** A choice of how many replies: one of three segments, as Settings' Text size picks. */
const CHOICE = [
    'relative flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-field-line px-2 text-md font-semibold text-text',
    'has-checked:border-accent-fill has-checked:bg-accent-fill has-checked:text-accent-text not-has-checked:active:bg-surface-raised',
    'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
].join(' ');

/**
 * Starting Watch (.scratch/watch-mode/spec.md, "Web"): how many replies, what they will roughly cost
 * (from this Chat's own replies, as the Cost view counts them), and Start.
 */
export function WatchSheet({ storyId, chatId, identityName, onStart, onClose }: WatchSheetProps) {
    const [replies, setReplies] = useState<number>(5);
    const [perReplyUsd, setPerReplyUsd] = useState<number | null | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);

    useEffect(() => {
        let cancelled = false;
        watchApi.state(storyId, chatId).then(
            (state) => {
                if (!cancelled) setPerReplyUsd(state.perReplyUsd);
            },
            () => {
                if (!cancelled) setPerReplyUsd(null);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [storyId, chatId]);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (starting) return;
        setStarting(true);
        setError(null);
        const failure = await onStart(replies);
        if (failure) {
            setError(failure);
            setStarting(false);
            return;
        }
        onClose();
    };

    return (
        <Sheet label="Watch the story" title="Watch the story" onClose={onClose}>
            <form className="grid gap-3 pb-1" onSubmit={(event) => void submit(event)}>
                <p className="m-0 text-note text-muted">
                    The Characters play on by themselves while {identityName} stays in the background. Stop at any time, or just write to step back in.
                </p>
                <fieldset className="m-0 grid gap-1.5 border-0 p-0">
                    <legend className="mb-1.5 p-0 text-md font-semibold">How many replies</legend>
                    <div className="grid grid-cols-3 gap-2">
                        {WATCH_CHOICES.map((choice) => (
                            <label key={choice} className={CHOICE}>
                                <input
                                    type="radio"
                                    name="watch-replies"
                                    value={choice}
                                    aria-label={`${choice} replies`}
                                    className="absolute inset-0 m-0 cursor-pointer opacity-0"
                                    checked={replies === choice}
                                    onChange={() => setReplies(choice)}
                                />
                                {choice}
                            </label>
                        ))}
                    </div>
                </fieldset>
                <p role="status" className="m-0 text-md text-muted" data-watch-cost>
                    {perReplyUsd === undefined ? 'Working out the cost…' : watchCostLine(perReplyUsd, replies)}
                </p>
                {error && (
                    <p role="alert" className="turn-error m-0">
                        {error}
                    </p>
                )}
                <button type="submit" className="button w-full" disabled={starting}>
                    {starting ? 'Starting…' : 'Start watching'}
                </button>
                <button type="button" className="button button-quiet w-full" onClick={onClose}>
                    Cancel
                </button>
            </form>
        </Sheet>
    );
}
