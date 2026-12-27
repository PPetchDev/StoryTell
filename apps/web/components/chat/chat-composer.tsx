'use client';

import Link from 'next/link';
import { FormEvent, ReactNode, RefObject, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import { BAND, BAND_BUTTON, COLUMN, ICON_BUTTON, LABEL_CAPS, PANEL_NOTE, ROW_KEY, SHORT_HIDDEN } from '@/components/chat/chat-classes';
import { ActionGlyph, CueGlyph, MicGlyph, SavedGlyph, SendGlyph, SuggestGlyph } from '@/components/chat/chat-glyphs';
import { ChatCreditBand, PictureCreditBand, usePictureCreditLow } from '@/components/low-credit';
import { useConnection } from '@/components/connection';
import { useShortName } from '@/components/chat/character-profile';
import { FaceSheet } from '@/components/chat/face-picker';
import { usePersonaPictureCrop } from '@/components/chat/persona-pictures';
import { MoreWay, MoreWaysSheet, NextSpeakers } from '@/components/chat/more-ways-sheet';
import { NextChip, NextChips } from '@/components/chat/next-chips';
import { ArrowUpIcon, ChevronDownIcon, DiceIcon, FaceIcon, PencilIcon, PeopleIcon, PlayIcon, PlusIcon, StopIcon } from '@/components/icons';
import { PortraitImage } from '@/components/portrait/portrait-image';
import { EMOTION_LABEL, Expression, FaceEmotion } from '@/lib/expressions';
import { ApiUnreachableError } from '@/lib/api';
import { backgroundNotice, Chat, chatApi, SuggestedReply, RollStat, signedStat } from '@/lib/chat';
import { insertSavedReply, SavedReply, TraySavedReply } from '@/lib/saved-replies';
import { useFadeBelow } from '@/lib/scroll-fade';
import { referenceImageUrl } from '@/lib/story';
import { dictationNote, hasDictationStatus, RecordingBar, useDictation } from './dictation';
import { SavedRepliesTray } from './saved-replies-tray';

/**
 * A status region that is there from the first paint and fills when it has something to say
 * (audit L12): a region mounted already holding its words is often never read. Empty, it takes
 * no room.
 */
function Status({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div role="status" className={className}>
            {children}
        </div>
    );
}

interface NoticesProps {
    chat: Chat;
    /** How many of the Chat's Snapshots failed, their automatic retry too. */
    failedSnapshots: number;
    /** Read aloud was tapped in this Chat. */
    readAsked: boolean;
    /** Reruns everything that failed in the background. */
    onRetryBackground(): void;
    retrying: boolean;
}

const driftKey = (chatId: number) => `storytell:drift-dismissed:${chatId}`;

/**
 * The Drift notice, unless the user closed it for this very change (the model that wrote the last
 * reply and the play model now). It is kept on this device; a different change shows it again, and
 * a reply from the play model clears it as before.
 */
function useDismissableDrift(chat: Chat): [Chat['drift'], () => void] {
    const change = chat.drift ? `${chat.drift.lastModel}>${chat.drift.playModel}` : null;
    const [dismissed, setDismissed] = useState<string | null>(null);
    useEffect(() => {
        try {
            setDismissed(window.localStorage.getItem(driftKey(chat.id)));
        } catch {
            // No storage (a private window): the notice shows until closed on this page.
        }
    }, [chat.id]);
    const dismiss = () => {
        if (change === null) return;
        setDismissed(change);
        try {
            window.localStorage.setItem(driftKey(chat.id), change);
        } catch {
            // As above: closed for this visit only.
        }
    };
    return [change !== null && change !== dismissed ? chat.drift : null, dismiss];
}

/** What stands between the user and the next turn, if anything: each in a region of its own, mounted throughout. */
function Notices({ chat, failedSnapshots, readAsked, onRetryBackground, retrying }: NoticesProps) {
    // One notice, in plain words, for everything that didn't save; one Retry reruns all of it.
    const failed = backgroundNotice(chat, failedSnapshots);
    const [drift, dismissDrift] = useDismissableDrift(chat);
    return (
        <>
            {/* The Chat's one credit band (brief 2026-12-08-chat, section 7), first in the notice slot. */}
            <Status>
                <ChatCreditBand textOut={chat.textCreditOut} />
            </Status>
            {/* Read aloud has no room of its own to say it in: a tap on it brings the band here. */}
            <Status>{readAsked && <PictureCreditBand hides className="mb-2" />}</Status>
            <Status>
                {failed && (
                    <div className={BAND}>
                        <p className="m-0 min-w-0 flex-1 py-2.5 leading-[1.35]">{failed}</p>
                        <button type="button" className={BAND_BUTTON} disabled={retrying} onClick={onRetryBackground}>
                            {retrying ? 'Retrying…' : 'Retry'}
                        </button>
                    </div>
                )}
            </Status>
            <Status>
                {!chat.playable && (
                    <p className="notice">
                        Sending is blocked: the Story has empty fields. Still to fill in: {chat.missing.map((field) => field.label).join(', ')}.{' '}
                        <Link href={`/stories/${chat.storyId}`}>Edit Story</Link>
                    </p>
                )}
            </Status>
            <Status>
                {drift && (
                    <p className="notice flex items-start gap-2">
                        <span className="min-w-0 flex-1">
                            Drift notice: the last reply came from {drift.lastModelLabel}; the play model is now {drift.playModelLabel}. Characters may sound different
                            from here on.
                        </span>
                        <button type="button" className={`${BAND_BUTTON} -my-2 -mr-2`} aria-label="Dismiss the Drift notice" onClick={dismissDrift}>
                            Dismiss
                        </button>
                    </p>
                )}
            </Status>
        </>
    );
}

/** The cards ⚡ shows: nothing, the short wait, the three, or a failed ask. */
type Suggestions =
    | { status: 'closed' }
    | { status: 'loading'; afterMessageId: number | null }
    | { status: 'ready'; afterMessageId: number | null; replies: SuggestedReply[] }
    | { status: 'failed'; afterMessageId: number | null };

/**
 * Spec: "Suggested replies". ⚡ asks for three, and ⚡ again closes them. They are made for
 * the Chat as it stands, so once a new Message arrives (a send, Continue, an edit) they are
 * gone: never cached across turns. An answer that comes back after they were closed is dropped.
 */
function useSuggestedReplies(chat: Chat) {
    const { reportUnreachable } = useConnection();
    const [state, setState] = useState<Suggestions>({ status: 'closed' });
    const asked = useRef(0);
    const newestId = chat.messages[chat.messages.length - 1]?.id ?? null;
    const shown: Suggestions = state.status !== 'closed' && state.afterMessageId === newestId ? state : { status: 'closed' };

    const close = () => {
        asked.current++;
        setState({ status: 'closed' });
    };

    const toggle = async () => {
        if (shown.status !== 'closed') return close();
        const ask = ++asked.current;
        setState({ status: 'loading', afterMessageId: newestId });
        try {
            const { suggestions } = await chatApi.suggest(chat.storyId, chat.id);
            if (asked.current === ask) setState({ status: 'ready', afterMessageId: newestId, replies: suggestions });
        } catch (caught) {
            if (asked.current !== ask) return;
            if (caught instanceof ApiUnreachableError) {
                setState({ status: 'closed' });
                reportUnreachable();
            } else {
                setState({ status: 'failed', afterMessageId: newestId });
            }
        }
    };

    return { shown, toggle, close };
}

/** ✍️ Write for me: nothing to show, the wait, or a failed ask. */
type Writing = 'idle' | 'writing' | 'failed';

/**
 * .scratch/write-for-me/spec.md, "Web". ✍️ sends the box's text as the draft and puts the answer
 * in its place; Undo puts the draft back while the box still holds exactly the answer. A Suggested
 * reply taken over words already typed (`take`) has the same Undo. A second
 * tap while it waits cancels: the answer is dropped when it arrives (its credit is already spent).
 */
function useWriteForMe(
    chat: Chat,
    draft: string,
    onDraft: (text: string) => void,
    box: RefObject<HTMLTextAreaElement | null>,
    /** A turn or a Chat write started from elsewhere (Retry, ↺ Again, an edit): a late answer is dropped. */
    chatBusy: boolean,
) {
    const { reportUnreachable } = useConnection();
    const [status, setStatus] = useState<Writing>('idle');
    const [undo, setUndo] = useState<{ before: string; written: string; by: 'writer' | 'card' } | null>(null);
    const asked = useRef(0);
    // Leaving the Chat drops a late answer too.
    useEffect(() => () => void asked.current++, []);
    // So does a turn or write started from the thread meanwhile: ✍️ is disabled then, so it can't be cancelled.
    useEffect(() => {
        if (!chatBusy) return;
        asked.current++;
        setStatus((current) => (current === 'writing' ? 'idle' : current));
    }, [chatBusy]);
    // Any change to the box (typing, a Suggested reply, a send) ends the Undo, for good.
    const offered = undo !== null && draft === undo.written;
    useEffect(() => {
        if (undo !== null && draft !== undo.written) setUndo(null);
    }, [draft, undo]);
    // A failure says so until the box changes or ⚡ or ✍️ is tapped; the draft itself is untouched.
    useEffect(() => {
        setStatus((current) => (current === 'failed' ? 'idle' : current));
    }, [draft]);

    const cancel = () => {
        asked.current++;
        setStatus('idle');
    };

    const toggle = async () => {
        if (status === 'writing') return cancel();
        const ask = ++asked.current;
        const before = draft;
        // A new Write for me ends the last one's Undo; a tap on it meanwhile would fight the answer.
        setUndo(null);
        setStatus('writing');
        try {
            const { text } = await chatApi.writeForMe(chat.storyId, chat.id, before);
            if (asked.current !== ask) return;
            setStatus('idle');
            setUndo({ before, written: text, by: 'writer' });
            onDraft(text);
            requestAnimationFrame(() => {
                const el = box.current;
                if (!el) return;
                el.focus();
                el.setSelectionRange(text.length, text.length);
            });
        } catch (caught) {
            if (asked.current !== ask) return;
            if (caught instanceof ApiUnreachableError) {
                setStatus('idle');
                reportUnreachable();
            } else {
                setStatus('failed');
            }
        }
    };

    const restore = () => {
        if (!undo) return;
        setUndo(null);
        onDraft(undo.before);
    };

    /**
     * Puts a Suggested reply in the box. Over words of the player's own it can be undone; a second
     * card keeps the way back to those words. `ownWords` is false over nothing, or over a card.
     */
    const take = (text: string, ownWords: boolean) => {
        if (text === draft) return;
        if (ownWords) setUndo({ before: draft, written: text, by: 'card' });
        else if (offered) setUndo({ ...undo, written: text, by: 'card' });
        onDraft(text);
    };

    /** The failure is the panel's only while nothing else has replaced it. */
    const dismiss = () => setStatus((current) => (current === 'failed' ? 'idle' : current));

    return { status, toggle, cancel, dismiss, offered: offered ? undo.by : null, restore, take };
}

const SUGGESTION_KIND_LABEL: Record<SuggestedReply['kind'], string> = {
    action: 'Do',
    speech: 'Say',
    move: 'Bold move',
};

/**
 * Above the row: the three cards, each two buttons in one frame. The text only fills the box; the
 * arrow sends it at once. While the box holds words of the player's own there are no arrows, so a
 * tap can't take those words away. The wait and a failure are the panel's lines.
 */
function SuggestionCards({
    suggestions,
    draft,
    cantSend,
    onPick,
    onSend,
    onHide,
}: {
    suggestions: Suggestions;
    draft: string;
    cantSend: boolean;
    /** `ownWords`: the box holds words of the player's own, which the card replaces. */
    onPick(text: string, ownWords: boolean): void;
    onSend(text: string): void;
    onHide(): void;
}) {
    const list = useRef<HTMLUListElement>(null);
    const fade = useFadeBelow(list);
    if (suggestions.status !== 'ready') return null;
    const ownWords = draft.trim() !== '' && !suggestions.replies.some((reply) => reply.text === draft);
    return (
        // Never more than 40% of the screen, so the reply it answers stays in sight: the cards scroll, their heading and Hide stay.
        <div className="mb-2 flex max-h-[40dvh] flex-col">
            <PanelHead title="Suggested replies" hideLabel="Hide the Suggested replies" onHide={onHide} />
            <ul ref={list} className={`m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto overscroll-contain p-0 ${fade}`} aria-label="Suggested replies">
                {suggestions.replies.map((reply) => (
                    <li key={reply.kind} className="flex shrink-0 overflow-hidden rounded-[10px] border-[1.5px] border-field-line bg-surface">
                        <button
                            type="button"
                            className="bare-button flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col px-3 pt-2 pb-2.5 text-left text-text press focus-ring-inset active:bg-surface-raised"
                            onClick={() => onPick(reply.text, ownWords)}
                        >
                            <span className={LABEL_CAPS}>{SUGGESTION_KIND_LABEL[reply.kind]}</span>
                            <span className="font-story text-[1.0625rem] leading-[1.55] [overflow-wrap:anywhere]">{reply.text}</span>
                        </button>
                        {!ownWords && (
                            <button
                                type="button"
                                className="bare-button grid w-11 shrink-0 cursor-pointer place-items-center border-l-[1.5px] border-line bg-surface text-accent press focus-ring-inset disabled:cursor-not-allowed disabled:text-faint"
                                aria-label={`Send: ${reply.text}`}
                                title="Send this now"
                                disabled={cantSend}
                                onClick={() => onSend(reply.text)}
                            >
                                <ArrowUpIcon size={20} />
                            </button>
                        )}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The heading of a panel above the row, with the way to close it: what opened it is behind `+`, or gone once the box holds text. */
function PanelHead({ title, hideLabel, onHide }: { title: string; hideLabel: string; onHide(): void }) {
    return (
        <div className="flex shrink-0 items-center justify-between">
            <h2 className="m-0 text-note font-semibold text-text">{title}</h2>
            <button type="button" className={`${BAND_BUTTON} -mr-3`} aria-label={hideLabel} onClick={onHide}>
                Hide
            </button>
        </div>
    );
}

/**
 * The Saved replies tray's lines and whether it is open (.scratch/saved-replies-and-replace-rules/spec.md:
 * "Composer"). The lines come with the Chat; a draft saved from the tray joins its group at once.
 */
function useSavedRepliesTray(chat: Chat) {
    const [open, setOpen] = useState(false);
    const chatKey = JSON.stringify(chat.savedReplies);
    const [lines, setLines] = useState<{ key: string; lines: TraySavedReply[] }>({
        key: chatKey,
        lines: chat.savedReplies,
    });
    // A fresh Chat answer (after a send, say) carries the lines as stored.
    if (lines.key !== chatKey) setLines({ key: chatKey, lines: chat.savedReplies });

    const saved = (scope: TraySavedReply['scope'], scopeLines: SavedReply[]) =>
        setLines((current) => ({
            key: current.key,
            lines: [
                ...(scope === 'story' ? scopeLines.map((line) => ({ ...line, scope })) : current.lines.filter((line) => line.scope === 'story')),
                ...(scope === 'app' ? scopeLines.map((line) => ({ ...line, scope })) : current.lines.filter((line) => line.scope === 'app')),
            ],
        }));

    return { open, setOpen, lines: lines.lines, saved };
}

/**
 * Sets the box's height to its text's, which the CSS max-height caps. The box scrolls only once
 * the text is taller than that: left to scroll whenever it could, a phone whose pixels don't
 * divide evenly rounded the fitted height a hair short and drew a scrollbar down the side of an
 * empty box (seen on a 360px phone, 2026-11-15).
 */
function fitToText(box: HTMLTextAreaElement) {
    // Measured at one row: its place keeps its height meanwhile, or the thread above grows for that instant and slips off its end.
    const place = box.parentElement;
    if (place) place.style.minHeight = `${place.offsetHeight}px`;
    box.style.height = 'auto';
    const borders = box.offsetHeight - box.clientHeight;
    box.style.height = `${box.scrollHeight + borders}px`;
    box.style.overflowY = box.scrollHeight > box.clientHeight + 1 ? 'auto' : 'hidden';
    if (place) place.style.minHeight = '';
}

/**
 * Fits the box to its text, from one row up to about five lines, past which it scrolls
 * (spec: "Composer"). A new width rewraps the text, so it fits again then: a turned phone, or the
 * button beside it changing its word. `there` is false while the recording bar stands in for the box.
 */
function useAutoGrow(value: string, there: boolean) {
    const ref = useRef<HTMLTextAreaElement>(null);
    useLayoutEffect(() => {
        if (ref.current) fitToText(ref.current);
    }, [value, there]);
    useEffect(() => {
        const box = ref.current;
        if (!box) return;
        let width = box.offsetWidth;
        const resized = new ResizeObserver(() => {
            // Its height is ours to set; only a new width asks for a new fit.
            if (box.offsetWidth === width) return;
            width = box.offsetWidth;
            fitToText(box);
        });
        resized.observe(box);
        return () => resized.disconnect();
    }, [there]);
    return ref;
}

/**
 * Mark as an action: the selected text becomes `*text*` with the caret after it; with nothing
 * selected, an empty `**` pair opens with the caret inside.
 */
export function wrapAction(text: string, start: number, end: number): { next: string; caret: number } {
    const selected = text.slice(start, end);
    const next = `${text.slice(0, start)}*${selected}*${text.slice(end)}`;
    return { next, caret: selected === '' ? start + 1 : end + 2 };
}

/**
 * Enter sends on a physical keyboard (spec: "Composer"). A phone's on-screen keyboard has no
 * Shift+Enter, so where no fine pointer is present, Enter is a new line and the button sends.
 */
function enterSends(): boolean {
    return window.matchMedia('(any-pointer: fine)').matches;
}

/** A pointer press that leaves focus where it was: the box keeps it, and a phone keeps its keyboard up. */
const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();

/** In the Visual novel view, where ⌄ stands in the row too, a phone's key is its icon, its word for screen readers. */
const COMPACT_KEY = 'max-[399px]:w-[57px]';
const COMPACT_WORD = 'max-[399px]:sr-only';

/**
 * The longest name the box's placeholder says ("Write as Petch…"): a longer one was cut off with no
 * "…" on a phone (docs/ui-audit-2026-11-16.md L5), so the placeholder is just "Write…" then, and on
 * the narrowest phones always. The top bar says who the user plays, and the box's name for a screen
 * reader keeps the whole of it.
 */
const PLACEHOLDER_NAME_MAX = 12;
const NARROW = '(max-width: 359px)';

function useNarrow(): boolean {
    return useSyncExternalStore(
        (onChange) => {
            const query = window.matchMedia(NARROW);
            query.addEventListener('change', onChange);
            return () => query.removeEventListener('change', onChange);
        },
        () => window.matchMedia(NARROW).matches,
        () => false,
    );
}

/** The box in the pen's frame: one row that grows to five, then scrolls; text of 1rem or more keeps a phone from zooming in. */
const BOX = [
    'block min-h-[50px] w-full min-w-0 resize-none overflow-y-auto',
    'max-h-[calc(5*1.45em_+_1.5rem)] py-3 pl-4',
    // Its fill says that it is being written in: the frame round it is the pen's.
    'bg-transparent font-story text-[1.0625rem] leading-[1.45] text-text outline-none',
    // The placeholder stays on its one line: the box is sized by its text, so a wrapped placeholder was cut in half.
    'placeholder:overflow-hidden placeholder:text-ellipsis placeholder:whitespace-nowrap',
].join(' ');

interface ChatComposerProps {
    chat: Chat;
    draft: string;
    /** A turn is being written. */
    writing: boolean;
    /** The turn being written answers a Message of the user's, in the thread already but not stored yet. */
    sending: boolean;
    /** A write that runs no turn is in flight (an edit, Reset, a retry). */
    busy: boolean;
    /** Sending is blocked: the Story isn't playable or text credit is out. */
    blocked: boolean;
    error: string | null;
    rollback: string | null;
    snapshotError: string | null;
    /** The Chat's failed Snapshots, for the background notice. */
    failedSnapshots: number;
    /** Read aloud was tapped in this Chat, so its credit is being spent. */
    readAsked: boolean;
    onDraft(text: string): void;
    /** Sends the box's text, or `text` in its place: a Suggested reply's arrow. */
    onSend(text?: string): void;
    /** ▶ on an empty box: the story goes on without a line from the user. */
    onContinue(): void;
    /** ■ Stop, in place of the send button while a reply is written. */
    onStop(): void;
    onRetry(): void;
    /** The background notice's one Retry: the failed judge, extraction and Snapshots again. */
    onRetryBackground(): void;
    /** Who can be asked to speak next, behind `+`. */
    speakers: NextSpeakers;
    /**
     * Reading in the Visual novel view (.scratch/novel-reading/spec.md): the composer has ⌄ to put it
     * away (with `onTuck`).
     */
    compact?: boolean;
    /**
     * Put away while reading: the whole composer is out of sight until the user asks for it (the
     * stage's ✎), unless something is under way in it (a draft, a panel, a Cue or Roll, Write for me,
     * Dictation). `onTuck` puts it away again.
     */
    tucked?: boolean;
    onTuck?(): void;
    /** The Cue set for the next reply (CONTEXT.md, "Cue"), or null. */
    cue: string | null;
    /** Opens the Cue sheet. */
    onCue(): void;
    onClearCue(): void;
    /** The face picked for the next Message (.scratch/your-faces/spec.md), or null. */
    face?: FaceEmotion | null;
    onFace?(next: FaceEmotion | null): void;
    /** The worn Role's or Persona's Expressions, for the face picker's pictures. */
    faces?: Expression[];
    /** Whether the next Message is sent with a Roll (CONTEXT.md, "Roll"). */
    roll: boolean;
    onRoll(next: boolean): void;
    /** The Stat the armed Roll adds, from a Roll offer taken (.scratch/judge-rolls/spec.md); null or left out for none. */
    rollStat?: RollStat | null;
    /** The Roll offer band (.scratch/judge-rolls/spec.md), above what is set for the next turn; nothing while none is pending. */
    rollOfferBand?: ReactNode;
    /**
     * Watch runs (.scratch/watch-mode/spec.md): the box and Send stay free, since a send stops Watch;
     * ▶, Suggest, Write, the Cue and the Roll wait.
     */
    watching?: boolean;
    /** A Message is being edited: its Save is the yellow key then, and this one the second. */
    editing?: boolean;
    /** Watch's band: how far it has got and Stop, or how it ended; nothing without one. */
    watchBand?: ReactNode;
}

/**
 * Under the thread: what blocks or failed, and the box the user writes in. The box stays
 * writable while a reply is written (audit H8): the next line can be drafted, only sending
 * waits, and focus never leaves it for Send or comes back to nothing after a turn.
 */
export function ChatComposer({
    chat,
    draft,
    writing,
    sending,
    busy,
    blocked,
    error,
    rollback,
    snapshotError,
    failedSnapshots,
    readAsked,
    onDraft,
    onSend,
    onContinue,
    onStop,
    onRetry,
    onRetryBackground,
    speakers,
    compact = false,
    tucked = false,
    onTuck,
    cue,
    onCue,
    onClearCue,
    roll,
    onRoll,
    face = null,
    onFace,
    faces = [],
    rollStat = null,
    rollOfferBand,
    watching = false,
    watchBand,
    editing = false,
}: ChatComposerProps) {
    const dictation = useDictation(chat.storyId, chat.id, draft, onDraft);
    const box = useAutoGrow(draft, !dictation.recording);
    const narrow = useNarrow();
    const [sheet, setSheet] = useState<'more' | 'face' | null>(null);
    const plusRef = useRef<HTMLButtonElement>(null);
    /** Whether the box was being written in as `+` was tapped. */
    const cameFromBox = useRef(false);
    /** Focus is in the composer (the box or one of its tools): the user is writing. */
    const [focusWithin, setFocusWithin] = useState(false);
    // Asked for from the novel view: the box takes the focus, ready to write.
    const wasTucked = useRef(tucked);
    useEffect(() => {
        if (wasTucked.current && !tucked) box.current?.focus();
        wasTucked.current = tucked;
    }, [tucked, box]);
    const boxId = useId();
    const suggestions = useSuggestedReplies(chat);
    const tray = useSavedRepliesTray(chat);
    /** Whether the box has been focused since the Chat opened: until then a Saved reply goes at the end. */
    const boxFocused = useRef(false);
    const writer = useWriteForMe(chat, draft, onDraft, box, writing || busy);
    /** ✍️ is waiting: the box is read-only and nothing else may change or send it. */
    const writingForMe = writer.status === 'writing';
    /** A recording or its transcription is under way: ⚡ and ✍️ wait, and the box takes nothing new. */
    const dictating = dictation.active;
    const empty = draft.trim() === '';
    /** Sending waits on every write in flight (audit M28), not only on a turn. */
    const cantSend = writing || busy || blocked || writingForMe || dictating;
    const sendNow = (text?: string) => {
        if (cantSend) return;
        suggestions.close();
        tray.setOpen(false);
        onSend(text);
    };
    const send = (event: FormEvent) => {
        event.preventDefault();
        // Enter on an empty box does nothing; only a tap on ▶ lets the story go on.
        if (!empty) sendNow();
    };
    /** Where the caret or the selection was: the box keeps it while a sheet has the focus. Never written in, its end. */
    const selection = () => {
        const el = box.current;
        return el && boxFocused.current ? { start: el.selectionStart, end: el.selectionEnd } : { start: draft.length, end: draft.length };
    };
    const putText = (next: string, caret: number) => {
        onDraft(next);
        requestAnimationFrame(() => {
            const el = box.current;
            if (!el) return;
            el.focus();
            el.setSelectionRange(caret, caret);
        });
    };
    /** A Saved reply goes in at the caret (spec: "Composer"); nothing is sent. */
    const pickSavedReply = (line: string) => {
        const { next, caret } = insertSavedReply(draft, line, chat.identityName, selection());
        putText(next, caret);
    };

    /** Closes the sheet inside the tap, focus back on `+`; or on the box, for a choice about its text. */
    const closeMore = (then: 'plus' | 'box' = 'plus') => {
        flushSync(() => setSheet(null));
        if (then === 'box') box.current?.focus({ preventScroll: true });
    };
    /** Focus that had nowhere left to go, its chip or line gone, lands on `+`. */
    const refocus = () =>
        requestAnimationFrame(() => {
            const active = document.activeElement;
            if (!active || active === document.body) plusRef.current?.focus({ preventScroll: true });
        });

    // Whether the user was last in the composer: a tap anywhere else, or focus elsewhere, says not.
    const footerRef = useRef<HTMLElement>(null);
    const ownsFocus = useRef(false);
    useEffect(() => {
        const onDown = (event: Event) => {
            if (!footerRef.current?.contains(event.target as Node)) ownsFocus.current = false;
        };
        document.addEventListener('pointerdown', onDown, true);
        document.addEventListener('focusin', onDown, true);
        return () => {
            document.removeEventListener('pointerdown', onDown, true);
            document.removeEventListener('focusin', onDown, true);
        };
    }, []);

    // A turn that ends with focus nowhere (■ Stop or ▶ went with it) gives it back to the box (audit H8).
    const wasWriting = useRef(writing);
    useEffect(() => {
        const ended = wasWriting.current && !writing;
        wasWriting.current = writing;
        if (!ended || !ownsFocus.current) return;
        const active = document.activeElement;
        if (!active || active === document.body) box.current?.focus({ preventScroll: true });
    }, [writing, box]);

    // The recording bar going (Done, Cancel) hands focus back to `+` (audit H9), not the box, which would raise a phone's keyboard.
    const wasRecording = useRef(dictation.recording);
    useEffect(() => {
        const ended = wasRecording.current && !dictation.recording;
        wasRecording.current = dictation.recording;
        if (!ended) return;
        requestAnimationFrame(() => {
            const active = document.activeElement;
            if (!active || active === document.body) plusRef.current?.focus({ preventScroll: true });
        });
    }, [dictation.recording]);

    // The panel holds one thing at a time: dictation's line, then Write for me's, then the tray, then ⚡'s cards.
    const panel = hasDictationStatus(dictation) ? 'dictation' : writer.status !== 'idle' ? 'writer' : tray.open ? 'tray' : 'suggestions';
    const panelStatus =
        panel === 'dictation'
            ? dictationNote(dictation)
            : panel === 'writer'
              ? writer.status === 'writing'
                  ? 'Writing for you…'
                  : null
              : panel === 'suggestions' && suggestions.shown.status === 'loading'
                ? 'Thinking up replies…'
                : null;
    const panelAlert =
        panel === 'dictation' && dictation.phase.kind === 'failed' ? (
            <p role="alert" className="turn-error">
                {dictation.phase.message}{' '}
                <button type="button" className="button button-quiet" onClick={dictation.retry}>
                    Retry
                </button>{' '}
                <button type="button" className="button button-quiet" onClick={dictation.discard}>
                    Discard
                </button>
            </p>
        ) : panel === 'writer' && writer.status === 'failed' ? (
            <p role="alert" className="turn-error">
                Couldn&apos;t write it, try again
            </p>
        ) : panel === 'suggestions' && suggestions.shown.status === 'failed' ? (
            <p role="alert" className="turn-error">
                Couldn&apos;t suggest replies, try again
            </p>
        ) : null;

    /** What the wait can be ended with; dictation's has none. */
    const cancelWait = panel === 'writer' ? writer.cancel : panel === 'suggestions' ? suggestions.close : null;

    // What is set for the next message, one chip each.
    const shortName = useShortName();
    const nextSpeaker = speakers.nudge === null ? undefined : speakers.characters.find((character) => character.id === speakers.nudge);
    const ownCrop = usePersonaPictureCrop(chat.personaId);
    const facePicture = face ? faces.find((one) => one.emotion === face) : undefined;
    const chips: NextChip[] = [];
    if (cue !== null) chips.push({ key: 'cue', label: 'Cue for the next reply', icon: <CueGlyph size={16} />, words: `Cue: ${cue}`, title: cue, onOpen: onCue, clearLabel: 'Clear the Cue', onClear: onClearCue });
    if (roll) {
        chips.push({
            key: 'roll',
            label: 'Roll for your next message',
            icon: <DiceIcon size={16} />,
            // From a Roll offer taken (.scratch/judge-rolls/spec.md): what its Stat adds.
            words: `${chat.rollTarget} or more${rollStat ? `, ${signedStat(rollStat.bonus)} ${rollStat.name}` : ''}`,
            clearLabel: 'Roll off',
            onClear: () => onRoll(false),
        });
    }
    if (face && onFace) {
        chips.push({
            key: 'face',
            label: 'Your face for your next message',
            icon: facePicture ? <PortraitImage portrait={{ src: referenceImageUrl(facePicture.imagePath), crop: facePicture.crop ?? ownCrop }} className="size-6" /> : <FaceIcon size={16} />,
            words: EMOTION_LABEL[face],
            onOpen: () => setSheet('face'),
            clearLabel: 'No face',
            onClear: () => onFace(null),
        });
    }
    if (nextSpeaker) chips.push({ key: 'speaker', label: 'Who speaks next', icon: <PeopleIcon size={16} />, words: `${shortName(nextSpeaker)} next`, title: `${nextSpeaker.name} next`, clearLabel: `Take back ${nextSpeaker.name}`, onClear: () => speakers.onNudge(null) });

    // Why a tool behind `+` can't be used now, in words; null while it can.
    const blockedWhy = !chat.playable ? 'The Story has empty fields' : blocked ? 'Text credit is used up' : null;
    const turnWhy = writing || writingForMe ? 'Wait for the current write to finish' : dictating ? 'Wait for the dictation to finish' : null;
    const anyWhy = blockedWhy ?? turnWhy ?? (busy ? 'Wait for the current write to finish' : watching ? 'Watch is running' : null);
    const pictureCreditLow = usePictureCreditLow();
    const ways: MoreWay[] = [
        {
            key: 'write',
            icon: <PencilIcon size={20} />,
            name: 'Write for me',
            line: writingForMe ? 'Writing now. Tap to cancel' : empty ? 'The AI writes your message. Uses credit' : 'Turns your notes into your message. Uses credit',
            whyNot: writingForMe ? null : anyWhy,
            set: writingForMe,
            onTap: () => {
                suggestions.close();
                closeMore('box');
                void writer.toggle();
            },
        },
        // .scratch/dictation/spec.md: only where the browser can record.
        ...(dictation.supported
            ? [
                  {
                      key: 'dictate',
                      icon: <MicGlyph />,
                      name: 'Dictate',
                      line: `Speak instead of typing. ${pictureCreditLow ?? 'Uses credit'}`,
                      whyNot: chat.imageCreditOut ? 'Venice credit is used up' : (turnWhy ?? (busy ? 'Wait for the current write to finish' : null)),
                      onTap: () => {
                          // First, and inside the tap: a phone gives the microphone to nothing else.
                          dictation.start();
                          setSheet(null);
                      },
                  },
              ]
            : []),
        {
            key: 'action',
            icon: <ActionGlyph size={20} />,
            name: 'Mark as an action',
            line: 'Puts *stars* round what you do',
            whyNot: blockedWhy ?? turnWhy,
            onTap: () => {
                const { start, end } = selection();
                const { next, caret } = wrapAction(draft, start, end);
                closeMore('box');
                putText(next, caret);
            },
        },
        // .scratch/your-faces/spec.md: the face the user makes as they send; the Narrator is told it.
        ...(onFace
            ? [
                  {
                      key: 'face',
                      icon: <FaceIcon size={20} />,
                      name: 'Your face',
                      line: face ? `${EMOTION_LABEL[face]} is set. Tap to take it back` : 'How you look as you say it',
                      whyNot: anyWhy,
                      set: face !== null,
                      onTap: () => {
                          if (face === null) return setSheet('face');
                          closeMore();
                          onFace(null);
                      },
                  },
              ]
            : []),
        // CONTEXT.md, "Roll": arms the dice for the Message about to be sent; the app throws them, never the browser.
        {
            key: 'roll',
            icon: <DiceIcon size={20} />,
            name: 'Roll the dice',
            line: roll ? 'On for your next message. Tap to turn it off' : `${chat.rollTarget} or more succeeds`,
            whyNot: anyWhy,
            set: roll,
            onTap: () => {
                closeMore();
                onRoll(!roll);
            },
        },
        // CONTEXT.md, "Cue": it rides on the next Send, Continue or Again.
        {
            key: 'cue',
            icon: <CueGlyph size={20} />,
            name: 'Cue the Narrator',
            line: cue !== null ? 'Set for the next reply. Tap to take it back' : 'A few words for the next reply only',
            whyNot: anyWhy,
            set: cue !== null,
            onTap: () => {
                closeMore();
                if (cue !== null) onClearCue();
                else onCue();
            },
        },
        // .scratch/saved-replies-and-replace-rules/spec.md: lines kept for this Story or all. With none kept yet, only while there is a draft to keep.
        ...(tray.lines.length > 0 || tray.open || !empty
            ? [
                  {
                      key: 'saved',
                      icon: <SavedGlyph size={20} />,
                      name: 'Saved replies',
                      line: tray.open ? 'Open above the box. Tap to close them' : tray.lines.length > 0 ? 'Put one of your own lines in the box' : 'Keep what you wrote, to use again',
                      whyNot: null,
                      set: tray.open,
                      onTap: () => {
                          writer.dismiss();
                          suggestions.close();
                          closeMore(cameFromBox.current ? 'box' : 'plus');
                          tray.setOpen(!tray.open);
                      },
                  },
              ]
            : []),
    ];

    // Put away while reading in the novel view, unless something is under way in it.
    const underWay = draft.trim() !== '' || panel !== 'suggestions' || suggestions.shown.status !== 'closed' || sheet !== null || chips.length > 0 || writingForMe || dictating;
    const away = tucked && !underWay;
    /** ⚡ stands in the empty box while it can be used. */
    const suggests = empty && !writing && !chat.textCreditOut;
    return (
        <footer
            ref={footerRef}
            // From side to side, as the top bar; what is in it keeps to the Chat's column.
            className={`shrink-0 max-lg:-mx-4 ${away ? 'pb-[env(safe-area-inset-bottom)]' : 'ink-bar pt-3.5 pb-[max(9px,env(safe-area-inset-bottom))] lg:pt-4 lg:pb-[max(11px,env(safe-area-inset-bottom))]'}`}
            data-tucked={away ? '' : undefined}
            onFocus={(event) => {
                ownsFocus.current = footerRef.current?.contains(event.target as Node) ?? false;
                setFocusWithin(true);
            }}
            onBlur={(event) => {
                // Still writing while focus moves to another of its own controls.
                if (!footerRef.current?.contains(event.relatedTarget as Node | null)) setFocusWithin(false);
            }}
        >
            <div className={`max-lg:px-3 ${COLUMN}`}>
            <Status>{rollback && <p className={`${BAND} mt-0 border-rollback-line bg-rollback-surface py-2.5 pr-3`}>{rollback}</p>}</Status>
            <Notices chat={chat} failedSnapshots={failedSnapshots} readAsked={readAsked} onRetryBackground={onRetryBackground} retrying={busy} />
            {error && (
                <p role="alert" className="turn-error">
                    {error}
                </p>
            )}
            <Status>
                {chat.awaitingReply && !writing && (
                    <div className={BAND}>
                        <p className="m-0 min-w-0 flex-1 py-2.5 leading-[1.35]">The last turn failed. Your message is kept.</p>
                        <button type="button" className={BAND_BUTTON} disabled={blocked} onClick={onRetry}>
                            Retry
                        </button>
                    </div>
                )}
            </Status>
            {snapshotError && (
                <p role="alert" className="turn-error">
                    {snapshotError}
                </p>
            )}
            {/* Top to bottom: the panel, what the story offers, what is set for the next message, the one row. No gap: an empty line takes no room. */}
            <form className="flex flex-col" onSubmit={send} aria-label="Composer" hidden={away}>
                {/* The first-Chat hint (brief 2026-12-08-chat, section 8.5): only until the Chat has a User Message. Gone as it
                    is sent, not once it is stored: the reply is being read by then, and would move with it. */}
                {!sending && !chat.messages.some((message) => message.kind === 'user') && (
                    <p className={`mt-0 mb-2 text-md leading-snug text-muted ${SHORT_HIDDEN}`} data-hint="first-chat">
                        Write what you do or say as {chat.identityName}, then Send. Or tap Continue to let the story go on.{' '}
                        <span role="img" aria-label="The lightning button" className="inline-block align-[-0.15em]">
                            <SuggestGlyph size={14} />
                        </span>{' '}
                        suggests replies. Each uses a little text credit.
                    </p>
                )}
                {/* Band 1, the panel: one thing at a time. Its status line is a region of its own, there throughout. */}
                <div className="flex items-center justify-between gap-2">
                    <Status>{panelStatus && <p className={PANEL_NOTE}>{panelStatus}</p>}</Status>
                    {panelStatus && cancelWait && (
                        <button
                            type="button"
                            className={`${BAND_BUTTON} -mr-3`}
                            aria-label={panel === 'writer' ? 'Cancel Write for me' : 'Cancel the Suggested replies'}
                            onClick={() => {
                                cancelWait();
                                refocus();
                            }}
                        >
                            Cancel
                        </button>
                    )}
                </div>
                {panelAlert}
                {panel === 'tray' && (
                    <SavedRepliesTray
                        head={
                            <PanelHead
                                title="Saved replies"
                                hideLabel="Hide the Saved replies"
                                onHide={() => {
                                    tray.setOpen(false);
                                    refocus();
                                }}
                            />
                        }
                        storyId={chat.storyId}
                        lines={tray.lines}
                        draft={draft}
                        locked={writing || blocked || writingForMe || dictating}
                        onPick={pickSavedReply}
                        onSaved={tray.saved}
                    />
                )}
                {panel === 'suggestions' && (
                    <SuggestionCards
                        suggestions={suggestions.shown}
                        draft={draft}
                        cantSend={cantSend}
                        onPick={writer.take}
                        onSend={sendNow}
                        onHide={() => {
                            suggestions.close();
                            refocus();
                        }}
                    />
                )}
                <div className="flex flex-col gap-1 pb-1 empty:hidden">
                    {rollOfferBand}
                    {watchBand}
                </div>
                {/* The way back from Write for me, or from a card over words already typed, only while the box holds exactly what came; puts the draft back, empty included. */}
                {writer.offered && (
                    <div className={BAND} data-band="undo">
                        <span className="min-w-0 flex-1 truncate">{writer.offered === 'writer' ? 'Written for you' : 'Your words were replaced'}</span>
                        <button
                            type="button"
                            className={BAND_BUTTON}
                            onClick={() => {
                                writer.restore();
                                refocus();
                            }}
                        >
                            Undo
                        </button>
                    </div>
                )}
                <NextChips chips={chips} locked={writing} onCleared={refocus} />
                {!dictation.recording && (
                    <label htmlFor={boxId} className="sr-only">
                        Write as {chat.identityName}
                    </label>
                )}
                {/*
                 * The one row: `+`, the box with ⚡ inside it, and Continue, Send or Stop. `+` and the key stay at the
                 * box's last line as it grows. On a phone the row reaches the screen's edges, but for 4px before `+`
                 * and 8px after the key. While recording, the recording bar takes all of it.
                 */}
                {dictation.recording ? (
                    <div className="max-lg:-mr-1 max-lg:-ml-2" data-band="box">
                        <RecordingBar dictation={dictation} />
                    </div>
                ) : (
                    <div className="flex min-w-0 items-end gap-1 max-lg:-mr-1 max-lg:-ml-2" data-band="box">
                        {compact && onTuck && (
                            // Back to reading (.scratch/novel-reading/spec.md).
                            <button type="button" className={`${ICON_BUTTON} mb-1.5`} aria-label="Hide the composer" title="Hide the composer" onClick={onTuck}>
                                <ChevronDownIcon size={20} />
                            </button>
                        )}
                        <button
                            ref={plusRef}
                            type="button"
                            className={`${ICON_BUTTON} mb-1.5 text-text`}
                            aria-label="More ways to answer"
                            title="More ways to answer"
                            aria-haspopup="dialog"
                            onPointerDown={() => {
                                cameFromBox.current = document.activeElement === box.current;
                            }}
                            onClick={(event) => {
                                // A press gives a button no focus in Safari: the sheet would hand it back to the box, and the keyboard would jump up.
                                event.currentTarget.focus({ preventScroll: true });
                                setSheet('more');
                            }}
                        >
                            <PlusIcon size={27} />
                        </button>
                        <div className={`relative mr-[9px] mb-[5px] ml-[3px] min-w-0 flex-1 pen-frame has-[textarea:focus]:bg-paper ${empty ? '' : 'bg-paper'}`}>
                            <textarea
                                ref={box}
                                id={boxId}
                                className={`${BOX} ${suggests ? 'pr-[47px]' : 'pr-2'}`}
                                aria-label={`Write as ${chat.identityName}`}
                                placeholder={
                                    chat.textCreditOut
                                        ? 'Text credit is used up.'
                                        : narrow || chat.identityName.length > PLACEHOLDER_NAME_MAX
                                          ? 'Write…'
                                          : `Write as ${chat.identityName}…`
                                }
                                value={draft}
                                rows={1}
                                disabled={blocked}
                                readOnly={writingForMe || dictating}
                                onChange={(event) => onDraft(event.target.value)}
                                onFocus={() => {
                                    boxFocused.current = true;
                                }}
                                onKeyDown={(event) => {
                                    if (event.key !== 'Enter' || event.shiftKey || !enterSends()) return;
                                    // An Enter that confirms an input method's word (Thai, say) only confirms it; Safari reports it as 229.
                                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                                    event.preventDefault();
                                    event.currentTarget.form?.requestSubmit();
                                }}
                            />
                            {/* Spec: "Suggested replies". Asks only when tapped, so they never spend credit unasked. */}
                            {suggests && (
                                <button
                                    type="button"
                                    className={`${ICON_BUTTON} absolute right-[3px] bottom-[3px] text-text`}
                                    aria-label="Suggest replies"
                                    title="Suggest replies: the AI offers a few. Uses a little text credit."
                                    aria-pressed={suggestions.shown.status !== 'closed'}
                                    aria-busy={suggestions.shown.status === 'loading'}
                                    disabled={busy || blocked || writingForMe || dictating || watching}
                                    onClick={() => {
                                        writer.dismiss();
                                        tray.setOpen(false);
                                        void suggestions.toggle();
                                    }}
                                >
                                    <SuggestGlyph size={22} />
                                </button>
                            )}
                        </div>
                        {/* The send slot: a pill with its word, at the box's end, at its foot when the text grows (brief 2026-12-08-chat, 8.2). */}
                        {writing ? (
                            // Spec: streaming replies. Ends the reply; the API keeps nothing of it.
                            <button type="button" className={`${ROW_KEY} button-quiet ${compact ? COMPACT_KEY : ''}`} title="Stop the reply" onPointerDown={keepFocus} onClick={onStop}>
                                <StopIcon size={19} />
                                <span className={compact ? COMPACT_WORD : ''}>Stop</span>
                            </button>
                        ) : empty ? (
                            // Spec: "Continue". Refused while a User Message awaits its reply: Retry is the way on.
                            <button
                                type="button"
                                className={`${ROW_KEY} ${editing ? 'button-quiet' : ''} ${compact ? COMPACT_KEY : ''}`}
                                title="Let the story go on. Uses a little text credit."
                                disabled={busy || blocked || chat.awaitingReply || writingForMe || dictating || watching}
                                onPointerDown={keepFocus}
                                onClick={() => {
                                    suggestions.close();
                                    onContinue();
                                }}
                            >
                                <PlayIcon size={19} />
                                <span className={compact ? COMPACT_WORD : ''}>Continue</span>
                            </button>
                        ) : (
                            <button
                                type="submit"
                                className={`${ROW_KEY} ${editing ? 'button-quiet' : ''} ${compact ? COMPACT_KEY : ''}`}
                                title="Send your message. Uses a little text credit."
                                disabled={cantSend}
                                onPointerDown={keepFocus}
                            >
                                <SendGlyph />
                                <span className={compact ? COMPACT_WORD : ''}>Send</span>
                            </button>
                        )}
                    </div>
                )}
            </form>
            </div>
            {sheet === 'more' && (
                <MoreWaysSheet
                    ways={ways}
                    speakers={speakers}
                    speakersDisabled={writing || busy || writingForMe || dictating}
                    onNudge={(characterId) => {
                        closeMore();
                        speakers.onNudge(characterId);
                    }}
                    onClose={() => setSheet(null)}
                />
            )}
            {sheet === 'face' && onFace && (
                <FaceSheet
                    face={face}
                    onFace={onFace}
                    faces={faces}
                    crop={ownCrop}
                    name={chat.identityName}
                    // Where a worn identity's pictures are added (page 8).
                    addHref={chat.personaId === null ? `/stories/${chat.storyId}?tab=role` : '/personas'}
                    addWhere={chat.personaId === null ? "the Story's Role tab" : 'Personas'}
                    onClose={() => setSheet(null)}
                />
            )}
        </footer>
    );
}
