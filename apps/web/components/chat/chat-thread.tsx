'use client';

import type { FaceEmotion } from '@/lib/expressions';

import {
    CSSProperties,
    FocusEvent,
    Fragment,
    KeyboardEvent,
    memo,
    MouseEvent,
    PointerEvent,
    ReactNode,
    RefObject,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useReducer,
    useRef,
    useState,
} from 'react';

import { BookmarkAction, BookmarkedMark } from '@/components/chat/bookmarks';
import { useCastLookup } from '@/components/chat/character-profile';
import { ACTION, ACTION_ICON, ACTION_WORD, MessageTabStop } from '@/components/chat/chat-classes';
import { createLatePictures, LatePicturesContext } from '@/components/chat/late-pictures';
import { AiMessageParts, MessageBody, UserLine } from '@/components/chat/message-body';
import { usePlayerPictures } from '@/components/chat/persona-pictures';
import { ReadAloudAction, ReadAloudControls, ReadAloudToggle, readingNowOf, useReadAloud } from '@/components/chat/read-aloud';
import { MessageSnapshots } from '@/components/chat/snapshots';
import { openThread } from '@/components/chat/speaker-banner';
import { ThaiReadingAction, ThaiReadingBlock, ThaiReadings } from '@/components/chat/thai-reading';
import { MessageThoughts } from '@/components/chat/message-thoughts';
import { showFoundWords } from '@/components/chat/found-words';
import { allArticles, articlesOf, bringMessage, createNearMessages, firstUnder, NearMessages, ROOM_PX, ThreadPlace } from '@/components/chat/near-messages';
import { ReplyCostLine } from '@/components/chat/reply-cost';
import { RevealedSecretCards } from '@/components/chat/secret-reveals';
import { useShownText } from '@/components/chat/shown-text';
import { useTelling } from '@/components/chat/tell-reply';
import { ReplyCost, ReplyCosts } from '@/lib/reply-cost';
import { ArrowUpIcon, BranchIcon, CameraIcon, ChevronLeftIcon, ChevronRightIcon, MoreIcon, PencilIcon, QuoteIcon, UndoIcon } from '@/components/icons';
import { ConfirmButton } from '@/components/story-editor/fields';
import { Cast, Portraits } from '@/lib/character-colour';
import { forgetLostEdit, lostEditOf } from '@/lib/unsent-text';
import { ChatStage, isOpening, Message, MessagePart, messageText, ReplyVersions } from '@/lib/chat';
import { BroughtLine, messageLines } from '@/lib/bring-back';
import { guessHeight, ThreadLook } from '@/lib/message-height';
import { NEW_REPLIES_ID, NewReplies, newRepliesLabel } from '@/lib/reading-place';
import { BannerStage, StageMoments, stageMoments } from '@/lib/stage';
import { ChatSnapshots, Snapshot, SnapshotJob } from '@/lib/snapshot';
import { hasPicture } from '@/lib/speaker-banner';
import type { FoundWords } from '@/lib/found-words';
import type { Telling } from '@/lib/telling';
import { STORY_TEXT_SIZE, useTextSize } from '@/lib/text-size';
import { useThreadNovel, useThreadPictures } from '@/lib/thread-look';
import { useWideScreen } from '@/lib/use-wide-screen';

function messageLabel(message: Message): string {
    if (message.kind === 'user') return `${message.identityName} said`;
    if (isOpening(message)) return 'Opening';
    return message.epilogue ? 'Epilogue' : 'AI reply';
}

/** "Mira messaged you while you were away", from the Reach-out's speaker. */
function reachOutLabel(parts: MessagePart[]): string {
    const speaker = parts.find((part) => part.kind === 'speech');
    return `${speaker && speaker.kind === 'speech' ? speaker.speakerName : 'Someone'} messaged you while you were away`;
}

/** Focus back on a Message once what held it (its edit box, a menu item) is gone, unless the user is already elsewhere. */
function refocus(element: () => HTMLElement | null) {
    requestAnimationFrame(() => {
        const active = document.activeElement;
        if (!active || active === document.body) element()?.focus({ preventScroll: true });
    });
}

interface EditFormProps {
    message: Message;
    /** How many Messages come after this one; they are discarded on save, after confirming. */
    later: number;
    onSave(text: string): void;
    onCancel(): void;
}

/**
 * The in-place edit box. A User Message is edited as plain text; an AI Message as narration
 * paragraphs and `@Name:` speech lines, which the API re-splits. Saving with later Messages
 * asks first, since they go for good.
 */
function EditForm({ message, later, onSave, onCancel }: EditFormProps) {
    const [value, setValue] = useState(() => lostEditOf(message.id) ?? messageText(message));
    const empty = value.trim() === '';
    const what = message.kind === 'user' ? 'and the AI replies afresh' : 'and the Chat waits for you';
    return (
        <form
            className="grid gap-2"
            aria-label={`Edit ${messageLabel(message)}`}
            onSubmit={(event) => {
                event.preventDefault();
                if (!empty && later === 0) onSave(value);
            }}
        >
            <textarea
                className="mx-[5px] mt-1.5 mb-1 min-w-0 resize-y bg-paper px-4 py-3 font-story text-[length:var(--story-size,1.125rem)] leading-[1.7] text-text pen-frame"
                aria-label="Message text"
                value={value}
                rows={Math.min(10, Math.max(3, value.split('\n').length + 1))}
                autoFocus
                onChange={(event) => setValue(event.target.value)}
            />
            {message.kind === 'ai' && <p className="m-0 text-md text-muted">Speech goes on `@Name:` lines; a blank line starts narration.</p>}
            <div className="toolbar">
                {later === 0 ? (
                    <button type="submit" className="button" disabled={empty}>
                        Save
                    </button>
                ) : (
                    <ConfirmButton
                        label="Save"
                        main
                        question={`This discards the ${later === 1 ? 'Message' : `${later} Messages`} after it ${what}.`}
                        confirmLabel="Save and rewind"
                        onConfirm={() => onSave(value)}
                        focusAfter={() => document.getElementById(messageAnchor(message.id))}
                        disabled={empty}
                    />
                )}
                <button type="button" className="button button-quiet" onClick={onCancel}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

/** A Message's element id: the `#message-N` that dashboard and Memory links land on. */
function messageAnchor(messageId: number): string {
    return `message-${messageId}`;
}

/** Taps on these inside a Message do their own thing and never show or hide its Edit. */
const OWN_CONTROLS = 'button, a, input, textarea, select, form';

/** ✎ Edit, in the action row and under a tapped Message. */
function EditAction({ onEdit }: { onEdit(): void }) {
    return (
        <button type="button" className={ACTION} onClick={onEdit}>
            <PencilIcon size={16} className={ACTION_ICON} />
            Edit
        </button>
    );
}

/** ⑂ Branch (.scratch/branch/spec.md): always the last action, in the action row and under a tapped Message. */
function BranchAction({ onBranch }: { onBranch(): void }) {
    return (
        <button type="button" className={ACTION} title="New Chat from here. The original stays." onClick={onBranch}>
            <BranchIcon size={16} className={ACTION_ICON} />
            Branch
        </button>
    );
}

/** ❝ Bring back (.scratch/bring-a-line-back/spec.md): just before ⑂ Branch, in the action row and under a tapped Message. */
function BringBackAction({ onBringBack }: { onBringBack(): void }) {
    return (
        <button type="button" className={ACTION} title="Put a line into the Cue for the next reply. Free." onClick={onBringBack}>
            <QuoteIcon size={16} className={ACTION_ICON} />
            Bring back
        </button>
    );
}

interface OverflowItem {
    key: string;
    node: ReactNode;
    /** How it stands in the "⋯" menu, in words; left out, as it stands in the row. */
    menu?: ReactNode;
}

const NO_ITEMS: OverflowItem[] = [];

/**
 * A row of actions on one line (integration: "Message actions"): whatever doesn't fit moves, from
 * the end, into a "⋯" menu, so the row never runs past the screen. Each item's natural width is
 * read off a hidden copy of the row, again whenever the row changes size. The menu closes on
 * Escape, when focus leaves it and after a choice, and hands focus back to ⋯ (audit M23).
 * What is in `always` is in the menu at any width.
 */
function OverflowActions({
    label,
    className,
    items,
    always = NO_ITEMS,
    gap: gapClass = 'gap-2',
    more: moreClass = ACTION,
    moreWord,
    moreIcon = 18,
}: {
    label: string;
    className: string;
    items: OverflowItem[];
    always?: OverflowItem[];
    gap?: string;
    /** The ⋯ button's look, the word under it, and how large its icon is. */
    more?: string;
    moreWord?: string;
    moreIcon?: number;
}) {
    const rowRef = useRef<HTMLDivElement>(null);
    const measureRef = useRef<HTMLDivElement>(null);
    const moreRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLSpanElement>(null);
    const [fit, setFit] = useState(items.length);
    const [open, setOpen] = useState(false);
    const keys = items.map((item) => item.key).join(' ');
    const hasMenu = always.length > 0;

    useLayoutEffect(() => {
        const row = rowRef.current;
        const measure = measureRef.current;
        if (!row || !measure) return;
        const measureFit = () => {
            const gap = parseFloat(getComputedStyle(measure).columnGap) || 0;
            const widths = [...measure.children].map((child) => child.getBoundingClientRect().width);
            // The hidden copy ends with the ⋯ button.
            const more = widths.pop() ?? 0;
            const room = row.clientWidth;
            const all = widths.reduce((sum, width, index) => sum + width + (index > 0 ? gap : 0), 0);
            if (!hasMenu && all <= room) {
                setFit(widths.length);
                return;
            }
            // Half a pixel of slack: widths are fractions, the row's own is a whole number.
            let used = more;
            let count = 0;
            while (count < widths.length && used + gap + widths[count] <= room + 0.5) used += gap + widths[count++];
            setFit(count);
        };
        measureFit();
        const observer = new ResizeObserver(measureFit);
        observer.observe(row);
        return () => observer.disconnect();
    }, [keys, hasMenu]);

    // A tap anywhere else closes the menu.
    useEffect(() => {
        if (!open) return;
        const onClick = (event: Event) => {
            if (!rowRef.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('click', onClick, true);
        return () => document.removeEventListener('click', onClick, true);
    }, [open]);

    // An open menu near the thread's end scrolls into view rather than hanging past it.
    useEffect(() => {
        if (open) menuRef.current?.scrollIntoView({ block: 'nearest' });
    }, [open]);

    /** Closes the menu; focus that had nowhere left to go lands back on ⋯. */
    const close = () => {
        setOpen(false);
        refocus(() => moreRef.current);
    };

    const hidden = [...items.slice(fit), ...always];
    return (
        <div ref={rowRef} className={`${className} relative flex min-w-0 flex-nowrap ${gapClass} *:shrink-0`} role="group" aria-label={label}>
            {items.slice(0, fit).map((item) => (
                <Fragment key={item.key}>{item.node}</Fragment>
            ))}
            {hidden.length > 0 && (
                <span
                    className="relative"
                    onKeyDown={(event) => {
                        if (event.key !== 'Escape' || !open) return;
                        event.stopPropagation();
                        setOpen(false);
                        moreRef.current?.focus();
                    }}
                    onBlur={(event: FocusEvent<HTMLSpanElement>) => {
                        if (open && !event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
                    }}
                >
                    <button
                        ref={moreRef}
                        type="button"
                        className={moreClass}
                        aria-label="More actions"
                        title="More actions"
                        aria-expanded={open}
                        onClick={() => setOpen((current) => !current)}
                    >
                        <MoreIcon size={moreIcon} className={ACTION_ICON} />
                        {moreWord}
                    </button>
                    {open && (
                        <span
                            ref={menuRef}
                            className="absolute top-full right-0 z-popover mt-1 flex flex-col items-stretch gap-2 rounded-md border-[1.5px] border-line bg-surface p-1.5 whitespace-nowrap shadow-lg shadow-shadow-soft"
                            role="group"
                            aria-label="More actions"
                            onClick={close}
                        >
                            {hidden.map((item) => (
                                <Fragment key={item.key}>{item.menu ?? item.node}</Fragment>
                            ))}
                        </span>
                    )}
                </span>
            )}
            {/* Clipped to nothing, so the copy never widens the row or the thread. */}
            <div className="pointer-events-none invisible absolute top-0 left-0 size-0 overflow-hidden" aria-hidden="true" inert>
                <div ref={measureRef} className={`flex w-max ${gapClass} whitespace-nowrap *:shrink-0`}>
                    {items.map((item) => (
                        <Fragment key={item.key}>{item.node}</Fragment>
                    ))}
                    <span className={moreClass}>
                        <MoreIcon size={moreIcon} />
                        {moreWord}
                    </span>
                </div>
            </div>
        </div>
    );
}

/** How far a finger must travel sideways on a reply before a swipe changes its version, in CSS pixels. */
const SWIPE_VERSION_PX = 60;

interface VersionSwitchProps {
    versions: ReplyVersions;
    onVersion(version: number): void;
}

const VERSION_STEP = [
    'bare-button grid h-[54px] w-7 place-items-center rounded-md text-text',
    'cursor-pointer press focus-ring',
    'disabled:cursor-not-allowed disabled:text-faint',
].join(' ');

/** ‹ n/m › (.scratch/swipe/spec.md), in the row of icons with their words: steps through the newest reply's Reply versions. */
export function VersionSwitch({ versions, onVersion }: VersionSwitchProps) {
    const { current, count } = versions;
    return (
        <span
            className="inline-flex items-center text-note font-semibold text-text"
            role="group"
            aria-label="Reply versions"
        >
            <button type="button" className={VERSION_STEP} aria-label="Previous version" disabled={current <= 1} onClick={() => onVersion(current - 1)}>
                <ChevronLeftIcon size={18} />
            </button>
            <span className="min-w-8 text-center tabular-nums" aria-label={`Version ${current} of ${count}`}>
                {current}/{count}
            </span>
            <button type="button" className={VERSION_STEP} aria-label="Next version" disabled={current >= count} onClick={() => onVersion(current + 1)}>
                <ChevronRightIcon size={18} />
            </button>
        </span>
    );
}

/** How much of the thread's edge a reply's own top keeps clear of, for the focus ring round it. */
const START_GAP_PX = 6;

/**
 * "To the start of this reply": at the right end of the newest reply's row, and only while the reply
 * is taller than the thread's view. It brings the reply's top to the view's top and moves the focus to
 * the Message; the thread has left its end by then, so nothing pulls it back.
 */
function ToStart() {
    const place = useRef<HTMLSpanElement>(null);
    const [tall, setTall] = useState(false);
    useLayoutEffect(() => {
        const article = place.current?.closest('article');
        const thread = article?.closest('[data-thread]');
        if (!article || !thread) return;
        const measure = () => setTall(article.offsetHeight > thread.clientHeight);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(article);
        observer.observe(thread);
        return () => observer.disconnect();
    }, []);
    const go = () => {
        const article = place.current?.closest('article');
        const thread = article?.closest('[data-thread]');
        if (!article || !thread) return;
        const top = thread.scrollTop + article.getBoundingClientRect().top - thread.getBoundingClientRect().top - START_GAP_PX;
        thread.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
        article.focus({ preventScroll: true });
    };
    return (
        <span ref={place} className="ml-auto flex shrink-0">
            {tall && (
                <button type="button" className={ACTION_WORD} aria-label="To the start of this reply" title="To the start of this reply" onClick={go}>
                    <ArrowUpIcon size={23} className="text-text" />
                    To start
                </button>
            )}
        </span>
    );
}

interface ActionRowProps {
    /** ↺ Again; null where it isn't offered (the Opening, an older reply, or sending blocked). */
    onAgain: (() => void) | null;
    onEdit(): void;
    onSnapshot(): void;
    onBranch(): void;
    onBringBack(): void;
    /** ‹ n/m ›; null while the reply has only one version. */
    versions: VersionSwitchProps | null;
    /** Read aloud; null in a Chat with no player. */
    read: ReactNode;
    thai: ReactNode;
    /** 🔖 Bookmark (.scratch/chat-search/spec.md). */
    bookmark: ReactNode;
}

/**
 * Under the newest AI Message while no turn is in flight (spec: "Action row"): ‹ n/m › when the reply
 * has versions, Read aloud, ↺ Again (never on the Opening) and Snapshot, each an icon over its word, then "⋯"
 * with the rest, and "To the start of this reply" at the right end. Too narrow for all of them, they go
 * into "⋯" from the end.
 */
function ActionRow({ onAgain, onEdit, onSnapshot, onBranch, onBringBack, versions, read, thai, bookmark }: ActionRowProps) {
    const wide = useWideScreen();
    const items: OverflowItem[] = [];
    if (versions) items.push({ key: 'versions', node: <VersionSwitch {...versions} /> });
    if (read) items.push({ key: 'read', node: read });
    if (onAgain) {
        const title = 'Write this reply again. Uses credit like a reply.';
        items.push({
            key: 'again',
            node: (
                <button type="button" className={ACTION_WORD} aria-label="Again" title={`Again: ${title}`} onClick={onAgain}>
                    <UndoIcon size={23} className="text-text" />
                    Again
                </button>
            ),
            menu: (
                <button type="button" className={ACTION} title={title} onClick={onAgain}>
                    <UndoIcon size={16} className={ACTION_ICON} />
                    Again
                </button>
            ),
        });
    }
    const snapshot: OverflowItem = {
        key: 'snapshot',
        node: (
            <button type="button" className={ACTION_WORD} aria-label="Snapshot" title="Snapshot: draw this moment. Asks first." onClick={onSnapshot}>
                <CameraIcon size={23} className="text-text" />
                Snapshot
            </button>
        ),
        menu: (
            <button type="button" className={ACTION} title="Draw this moment. Asks first." onClick={onSnapshot}>
                <CameraIcon size={16} className={ACTION_ICON} />
                Snapshot
            </button>
        ),
    };
    // On a phone the versions take its place in the row.
    const inMenu = versions !== null && !wide;
    if (!inMenu) items.push(snapshot);
    const always: OverflowItem[] = [
        ...(inMenu ? [snapshot] : []),
        { key: 'edit', node: <EditAction onEdit={onEdit} /> },
        { key: 'thai', node: thai },
        { key: 'bookmark', node: bookmark },
        { key: 'bring-back', node: <BringBackAction onBringBack={onBringBack} /> },
        { key: 'branch', node: <BranchAction onBranch={onBranch} /> },
    ];
    return (
        // Each word stands in the middle of its target: the first one's lines up with the text.
        <div className="mt-3 -mx-2 flex items-center" data-action-row="">
            <OverflowActions label="Message actions" className="flex-1 items-center" gap="gap-0" more={ACTION_WORD} moreWord="More" moreIcon={23} items={items} always={always} />
            <ToStart />
        </div>
    );
}

/** The Chat screen's callbacks and the thread's own, through one object that never changes. */
interface RowHandlers extends Handlers {
    /** Whether a tap on a Message may show its Edit now: no turn or write in flight, no edit open. */
    canTap(): boolean;
    /** Shows or hides a Message's Edit. */
    onTap(messageId: number): void;
    onThaiToggle(message: Message): void;
    onThaiRetry(messageId: number): void;
}

/**
 * One Message's props: each is a primitive, a stable object, or the Message itself, compared by
 * content (audit M32). So a finished reply, which refetches the Chat and gives every Message a
 * new object, redraws only the rows whose content or place changed.
 */
interface MessageViewProps {
    message: Message;
    cast: Cast;
    portraits: Portraits;
    /** How many Messages come after it, while it is edited (saving discards them); 0 otherwise. */
    later: number;
    editing: boolean;
    /** The thread's one tab stop (audit H10): the others take focus from the arrow keys. */
    tabStop: boolean;
    /** Tells the Message what the arrow keys move to. */
    keysHintId: string;
    /** It carries the action row: the latest AI Message, while Edit and Branch are offered. */
    withRow: boolean;
    /** With the action row, it is also the newest Message: ↺ Again and its Reply versions. */
    newest: boolean;
    /** Its Edit shows after a tap. */
    tapped: boolean;
    /** Sending is blocked; read only where the action row or a tapped Message's tools show. */
    blocked: boolean;
    /** The Chat has a Read aloud player. */
    readable: boolean;
    /** It is the Message the player reads (or last read). */
    beingRead: boolean;
    /** The part and paragraph being read out, while it is being read. */
    readPart: number | null;
    readParagraph: number | null;
    thaiShown: boolean;
    thaiBusy: boolean;
    thaiFailed: boolean;
    /** Its Snapshots and Snapshot jobs. */
    snapshots: Snapshot[];
    jobs: SnapshotJob[];
    /** What it cost, while "Show cost per reply" is on (.scratch/cost-view/spec.md); null otherwise. */
    cost: ReplyCost | null;
    /** The place and its speakers' outfits at this Message, for their banners; null with Pictures in the Chat off. */
    pictures: BannerStage | null;
    /** Chat text: Novel, else Bubbles. */
    novel: boolean;
    /** Whether what is in it stands now, or its box alone. */
    near: NearMessages;
    handlers: RowHandlers;
}

/**
 * A Message reaches 20px past its text on each side, on a phone to the screen's edges, and 8px over and
 * under it: what is drawn there (a picture's sides, a piece, a pen line) is inside its box, which may then
 * be cut there (KEPT). Its focus ring and a link's outline are drawn inside those edges and over the
 * pictures, which would cover an outline of its own.
 */
const MESSAGE_BOX = 'relative -mx-5 -mt-2 px-5 py-2 outline-none';
const MESSAGE = [
    MESSAGE_BOX,
    'after:pointer-events-none after:absolute after:inset-0 after:z-raised after:rounded-sm after:border-2 after:border-transparent',
    'focus-visible:after:border-accent',
    // A Dashboard or Memory link's Message, outlined (ticket 27); `message-target` is set by script.
    '[&.message-target]:after:border-accent',
].join(' ');

/** The room under a Message, with its own 8px: as between its lines; after the player's, more, so the next picture does not stand on their words. */
const AFTER = { ai: 'mb-1.5', user: 'mb-6' } as const;

/**
 * Drawn by itself, so a scroll does not draw it again: with a pen line round every picture and balloon, a
 * long Chat scrolled at half the frames without it. Only while nothing hangs out of it, as the ⋯ menu does.
 */
const KEPT = 'contain-content';

/** Far from the view a Message is its box alone (near-messages.ts), its height set on it. A long Chat has hundreds, so they have no more styles than that. */
const BOX = `${MESSAGE_BOX} contain-strict`;

/**
 * A Message that shows its Edit on a tap, while the thread allows taps (`data-can-tap`, set while
 * Edit is offered). The thread's attribute, not a prop, so a turn starting or ending redraws no
 * Message. The pointer is set on hover only, and the tap flash is off for good: both are inherited,
 * and switching either on every Message restyled the whole thread twice a turn (audit M32).
 */
const TAPPABLE = '[[data-can-tap]_&:hover]:cursor-pointer [-webkit-tap-highlight-color:transparent]';

/** Same story text, speaker and versions: what a Message row draws from (the rest is in its other props). */
function sameMessage(a: Message, b: Message): boolean {
    if (a === b) return true;
    if (a.id !== b.id || a.thaiReading !== b.thaiReading) return false;
    if (a.kind === 'ai' && b.kind === 'ai' && (a.thoughts?.length ?? 0) !== (b.thoughts?.length ?? 0)) return false;
    if (a.kind === 'ai' && b.kind === 'ai' && (a.meanwhile?.length ?? 0) !== (b.meanwhile?.length ?? 0)) return false;
    if (a.kind === 'user' || b.kind === 'user') {
        // The Judge gives a face some seconds after the Message is sent.
        return (
            a.kind === 'user' && b.kind === 'user' && a.text === b.text && a.identityName === b.identityName && a.personaId === b.personaId && a.face?.emotion === b.face?.emotion && JSON.stringify(a.roll) === JSON.stringify(b.roll)
        );
    }
    return (
        a.model === b.model &&
        a.versions?.current === b.versions?.current &&
        a.versions?.count === b.versions?.count &&
        a.parts.length === b.parts.length &&
        a.parts.every((part, index) => sameFields(part, b.parts[index]))
    );
}

/** The same keys holding the same values, one level deep. */
function sameFields(a: object, b: object): boolean {
    const keys = Object.keys(a) as (keyof typeof a)[];
    return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** Snapshots and jobs come back as new objects on every re-read; compared by what they hold. */
function sameItems<T extends object>(a: T[], b: T[]): boolean {
    return a === b || (a.length === b.length && a.every((item, index) => JSON.stringify(item) === JSON.stringify(b[index])));
}

function sameRow(prev: MessageViewProps, next: MessageViewProps): boolean {
    for (const key of Object.keys(next) as (keyof MessageViewProps)[]) {
        if (key === 'message') {
            if (!sameMessage(prev.message, next.message)) return false;
        } else if (key === 'snapshots' || key === 'jobs') {
            if (!sameItems<object>(prev[key], next[key])) return false;
        } else if (key === 'cost' || key === 'pictures') {
            // Read again as new objects after every reply: compared by what they hold.
            if (JSON.stringify(prev[key]) !== JSON.stringify(next[key])) return false;
        } else if (!Object.is(prev[key], next[key])) return false;
    }
    return true;
}

/** The thread's own keys on a Message: up and down to the Messages beside it, Home and End to the ends. */
function moveBetweenMessages(event: KeyboardEvent<HTMLElement>): boolean {
    const keys: Record<string, (all: HTMLElement[], at: number) => number> = {
        ArrowUp: (_, at) => at - 1,
        ArrowDown: (_, at) => at + 1,
        Home: () => 0,
        End: (all) => all.length - 1,
    };
    const step = keys[event.key];
    const thread = event.currentTarget.closest('[data-thread]');
    if (!step || !thread) return false;
    const all = allArticles(thread);
    const target = all[step(all, all.indexOf(event.currentTarget))];
    event.preventDefault();
    if (target) bringMessage(Number(target.dataset.messageId))?.focus();
    return true;
}

/** The words of a Message whose box stands alone, for the browser's own search: it opens the box where it finds them (near-messages.ts). */
function WordsToFind({ message }: { message: Message }) {
    const shown = useShownText();
    const words = message.kind === 'user' ? `${message.identityName}: ${message.text}` : message.parts.map((part) => (part.kind === 'speech' ? `${part.speakerName}: ${shown(part.text)}` : shown(part.text))).join('\n');
    // Set by hand: React knows `hidden` as on or off alone.
    return <div ref={(element) => element?.setAttribute('hidden', 'until-found')}>{words}</div>;
}

/**
 * One Message, with what goes under it: its Thai reading, Snapshots, tools and Read aloud controls.
 * Memoised (audit M32): it redraws only when its own props change, compared by `sameRow`.
 */
const MessageView = memo(function MessageView({
    message,
    cast,
    portraits,
    later,
    editing,
    tabStop,
    keysHintId,
    withRow,
    newest,
    tapped,
    blocked,
    readable,
    beingRead,
    readPart,
    readParagraph,
    thaiShown,
    thaiBusy,
    thaiFailed,
    snapshots,
    jobs,
    cost,
    pictures,
    novel,
    near,
    handlers,
}: MessageViewProps) {
    const standing = near.standing(message.id);
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    // Not useSyncExternalStore: that listens some time after the first drawing, and a change made before then came too late to hold the view.
    useLayoutEffect(() => near.subscribe(message.id, redraw), [near, message.id]);
    // What it is drawn from changed: as a box it may be of another height now.
    useLayoutEffect(() => near.changed(message.id), [near, message, snapshots, jobs, cost, pictures, novel, thaiShown, thaiBusy, thaiFailed]);
    const readingNow = useMemo(() => (readPart === null ? null : { partIndex: readPart, paragraph: readParagraph }), [readPart, readParagraph]);
    const readings = useMemo<ThaiReadings>(
        () => ({
            shown: () => thaiShown,
            busy: () => thaiBusy,
            failed: () => thaiFailed,
            toggle: handlers.onThaiToggle,
            retry: handlers.onThaiRetry,
        }),
        [thaiShown, thaiBusy, thaiFailed, handlers],
    );

    const edit = () => handlers.onEdit(message.id);
    const branch = () => handlers.onBranch(message.id);
    // Its lines as the thread shows them, read when the action is tapped.
    const shownText = useShownText();
    const bringBack = () => handlers.onBringBack(message.id, messageLines(message, shownText));
    /** ▶ Read aloud for an AI Message, unless it is the one being read (its controls show instead). */
    const read = message.kind === 'ai' && readable && !beingRead ? <ReadAloudAction messageId={message.id} /> : null;
    // Only the newest reply has Reply versions, and they change only while no turn or write is in flight.
    const versions = newest && message.kind === 'ai' ? message.versions : null;
    let tools: ReactNode = null;
    if (withRow) {
        // ↺ Again runs a turn: only on a reply that is the newest Message, never the Opening.
        const again = newest && !isOpening(message) && !blocked;
        tools = (
            <ActionRow
                onAgain={again ? () => handlers.onAgain(message.id) : null}
                onEdit={edit}
                onSnapshot={handlers.onSnapshot}
                onBranch={branch}
                onBringBack={bringBack}
                versions={versions ? { versions, onVersion: (version) => handlers.onVersion(message.id, version) } : null}
                read={message.kind === 'ai' && readable ? <ReadAloudToggle messageId={message.id} /> : null}
                thai={<ThaiReadingAction message={message} readings={readings} />}
                bookmark={<BookmarkAction messageId={message.id} />}
            />
        );
    } else if (tapped) {
        // A User Message edit runs a turn, so it waits while sending is blocked; a Branch runs none.
        const editable = message.kind === 'ai' || !blocked;
        const items: OverflowItem[] = [];
        if (editable) items.push({ key: 'edit', node: <EditAction onEdit={edit} /> });
        if (read) items.push({ key: 'read', node: read });
        items.push({ key: 'thai', node: <ThaiReadingAction message={message} readings={readings} /> });
        items.push({ key: 'bookmark', node: <BookmarkAction messageId={message.id} /> });
        items.push({ key: 'bring-back', node: <BringBackAction onBringBack={bringBack} /> });
        items.push({ key: 'branch', node: <BranchAction onBranch={branch} /> });
        tools = <OverflowActions label="Message tools" className={message.kind === 'user' ? 'mt-3.5 justify-end' : 'mt-3.5'} items={items} />;
    }

    /** A tap shows or hides its Edit, while the thread allows it; the action row's Message has its Edit already. */
    const canTap = () => !withRow && handlers.canTap();
    /** A sideways swipe: 1 for the next Reply version (a swipe left), -1 for the one before; null when it has none. */
    const onSwipe =
        versions && !editing
            ? (by: 1 | -1) => {
                  const version = versions.current + by;
                  if (version >= 1 && version <= versions.count) handlers.onVersion(message.id, version);
              }
            : null;

    // Where a finger went down on a reply with versions; a sideways move past the threshold steps.
    const swipeRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
    const swipeStart = (event: PointerEvent<HTMLElement>) => {
        // A swipe may start on a button too: a finger that moves sideways never clicks it.
        if (!onSwipe || !event.isPrimary || event.pointerType === 'mouse') return;
        swipeRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const swipeEnd = (event: PointerEvent<HTMLElement>) => {
        const start = swipeRef.current;
        swipeRef.current = null;
        if (!onSwipe || start?.pointerId !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) < SWIPE_VERSION_PX || Math.abs(dx) <= Math.abs(dy)) return;
        onSwipe(dx < 0 ? 1 : -1);
    };
    const tap = (event: MouseEvent<HTMLElement>) => {
        // A drag that selects text is reading, not a tap.
        const selecting = (window.getSelection()?.toString() ?? '') !== '';
        if (!selecting && !(event.target as Element).closest(OWN_CONTROLS) && canTap()) handlers.onTap(message.id);
    };
    // The same from the keyboard, so Edit stays reachable without a pointer; the arrows move between Messages.
    const key = (event: KeyboardEvent<HTMLElement>) => {
        if (event.target !== event.currentTarget) return;
        if (moveBetweenMessages(event)) return;
        if ((event.key === 'Enter' || event.key === ' ') && canTap()) {
            event.preventDefault();
            handlers.onTap(message.id);
        }
    };
    const self = () => document.getElementById(messageAnchor(message.id));
    const whole = standing.as === 'whole';
    const inside = () => (
        <MessageTabStop.Provider value={tabStop}>
            {editing ? (
                <EditForm
                    message={message}
                    later={later}
                    onSave={(text) => {
                        handlers.onSave(message, text);
                        refocus(self);
                    }}
                    onCancel={() => {
                        forgetLostEdit(message.id);
                        handlers.onCancelEdit();
                        refocus(self);
                    }}
                />
            ) : (
                <>
                    {/* The story's closing passage says what it is (.scratch/endings/spec.md). */}
                    {message.kind === 'ai' && message.epilogue && (
                        <p className="mt-0 mb-2 text-sm font-semibold tracking-widest text-muted uppercase" data-epilogue-label>
                            Epilogue
                        </p>
                    )}
                    {/* A Character wrote first while the user was away (.scratch/reach-outs/spec.md). */}
                    {message.kind === 'ai' && message.reachOut && (
                        <p className={`mb-3.5 ${BETWEEN_LINES} text-muted`} data-reach-out-label>
                            <span>{reachOutLabel(message.parts)}</span>
                        </p>
                    )}
                    <MessageBody message={message} cast={cast} portraits={portraits} readingNow={readingNow} pictures={pictures} novel={novel} />
                    {/* What each Character thought before it, behind a tap (.scratch/character-minds/spec.md). */}
                    {/* And, with "Show cost per reply" on, what it cost, in the same row (.scratch/cost-view/spec.md). */}
                    {message.kind === 'ai' && <MessageThoughts thoughts={message.thoughts} meanwhile={message.meanwhile} after={cost ? <ReplyCostLine cost={cost} /> : undefined} />}
                    {/* A Secret this reply told the user (.scratch/secret-reveals/spec.md). */}
                    {message.kind === 'ai' && <RevealedSecretCards messageId={message.id} />}
                </>
            )}
            {/* Its Thai reading, or why one failed: under the story text, above the Snapshots. */}
            {!editing && <ThaiReadingBlock message={message} readings={readings} />}
            {message.kind === 'ai' && (
                <MessageSnapshots snapshots={snapshots} jobs={jobs} onOpen={handlers.onOpenSnapshot} onDismiss={handlers.onDismissSnapshot} />
            )}
            {/* A bookmarked Message says so, so the marks show while scrolling (.scratch/chat-search/spec.md). */}
            {!editing && <BookmarkedMark messageId={message.id} end={message.kind === 'user'} />}
            {!editing && tools}
            {/* Read aloud's Pause, Resume and Stop while it is being read, whether or not its tools show. */}
            {!editing && message.kind === 'ai' && beingRead && <ReadAloudControls messageId={message.id} />}
        </MessageTabStop.Provider>
    );
    return (
        <article
            id={messageAnchor(message.id)}
            data-message-id={message.id}
            data-reply={message.kind === 'ai' ? '' : undefined}
            className={
                whole
                    ? [MESSAGE, AFTER[message.kind], !withRow && !tapped && !editing && !beingRead && KEPT, !withRow && TAPPABLE, onSwipe && 'touch-pan-y'].filter(Boolean).join(' ')
                    : `${BOX} ${AFTER[message.kind]}`
            }
            style={whole ? undefined : { height: standing.height }}
            aria-label={messageLabel(message)}
            aria-describedby={keysHintId}
            tabIndex={tabStop ? 0 : -1}
            onClick={tap}
            onKeyDown={key}
            onPointerDown={swipeStart}
            onPointerUp={swipeEnd}
            onPointerCancel={() => (swipeRef.current = null)}
        >
            {whole ? (
                inside()
            ) : standing.as === 'trying' ? (
                // As the Message itself would hold it: read once for its height, and never seen.
                <div className="-mx-5 -my-2 flow-root px-5 py-2" data-trying="">
                    {inside()}
                </div>
            ) : (
                standing.known && <WordsToFind message={message} />
            )}
        </article>
    );
}, sameRow);

/**
 * The Message whose Edit shows after a tap (spec: "Action row"). A second tap on it, or a tap
 * anywhere outside it, hides it again.
 */
function useTappedMessage(canEdit: boolean) {
    const [tapped, setTapped] = useState<number | null>(null);
    // A turn or a write hides every action, and a Message tapped before it stays hidden after.
    const [couldEdit, setCouldEdit] = useState(canEdit);
    if (couldEdit !== canEdit) {
        setCouldEdit(canEdit);
        if (!canEdit) setTapped(null);
    }
    useEffect(() => {
        if (tapped === null) return;
        const onClick = (event: Event) => {
            const message = document.getElementById(messageAnchor(tapped));
            if (!message?.contains(event.target as Node)) setTapped(null);
        };
        // Capture, so a tap on another Message hides this one before that one shows its own.
        document.addEventListener('click', onClick, true);
        return () => document.removeEventListener('click', onClick, true);
    }, [tapped]);
    return [tapped, setTapped] as const;
}

/** Where the newest reply begins in the thread's content, wherever that is scrolled to; null for none. */
function replyStart(content: HTMLElement): number | null {
    const reply = [...content.querySelectorAll('[data-reply]')].at(-1);
    return reply ? reply.getBoundingClientRect().top - content.getBoundingClientRect().top : null;
}

/** The first thing in the thread's view, as a way to ask where it stands on the screen: a block of a reply, or an edge of a Message none of whose blocks are. */
function firstInView(thread: HTMLElement): (() => number) | null {
    const { top } = thread.getBoundingClientRect();
    const inView = (element: Element) => element.getBoundingClientRect().bottom > top;
    const articles = articlesOf(thread);
    const article = articles[firstUnder(articles, top)];
    if (!article) return null;
    const block = [...article.querySelectorAll('[data-parts] > *')].find(inView);
    if (block) return () => block.getBoundingClientRect().top;
    // One that begins in the view, as where a link leads to, stays where it begins.
    const edge = article.getBoundingClientRect().top >= top - 1 ? 'top' : 'bottom';
    return () => article.getBoundingClientRect()[edge];
}

/** How close to the end, in pixels, still counts as reading at the end. */
const AT_END_SLACK = 48;
/**
 * The same, while the user is the one scrolling: any move up of their own leaves the end. With the
 * wider slack a drag had to clear 48px before the thread stopped following, and a thread that
 * changed size under the finger went back to its end each time, so it could not be scrolled at all.
 */
const AT_END_SLACK_BY_HAND = 4;
/** How much of what is over a reply longer than the view stays in sight as it comes: the end of the user's own line. */
const ABOVE_REPLY = 72;
/** The reply that comes whole and is told, and the view placed for it. */
interface HeldReply {
    /** The app put the view where it is, and the user has not scrolled since. */
    placed: boolean;
    /** All of it stands. */
    told: boolean;
    /** It is a stored Message by now. */
    stored: boolean;
    /** Where it begins in the content, as last seen. */
    start: number | null;
}
/** How long after the user's last touch, wheel or key a scroll still counts as theirs: a fling goes on that long. */
const BY_HAND_MS = 1_500;

/**
 * Keeps the thread at its end (spec: "Scrolling"). It opens at the end, or on the Message a
 * dashboard or Memory link names in the URL hash. It goes back to the end whenever `followKey`
 * changes (a Message added or replaced, the writing indicator shown or gone), and stays there
 * while the content or the thread itself changes size (a Snapshot loading, a notice showing,
 * a streamed reply growing), unless the user has scrolled up to read. A streamed reply that
 * finishes while the user reads further up leaves them where they are (spec: streaming
 * replies, story 4).
 *
 * The thread never moves under the user's finger: while a touch is on it nothing puts it back at
 * its end, and a scroll of the user's own (touch, wheel, keys) leaves the end as soon as it moves
 * up at all. On a phone the thread can change size while it is dragged (the composer, the
 * keyboard, the browser's own bars), and following the end through that undid every drag.
 *
 * Only a move up leaves the end. The browser tells of a scroll a frame late: the app's own move to
 * the end was heard once the cards had opened or the box had grown, the end was far off by then, and
 * it read as the user leaving, so the end of the story stayed hidden under the composer.
 *
 * A reply that is told (lib/telling.ts) comes whole: the view goes to its end, or to its first line where
 * it is longer than the view, once, as it comes. Then the reply stays there on the screen, over the change to
 * the stored Message and what comes, goes or grows round it, so what is being read never moves. The content is
 * kept as tall as that view needs, and no taller: that room goes as the user scrolls off it, or anything makes
 * it out of date. Another width, height or text size places the reply again, until the user has scrolled.
 */
function useFollowEnd(followKey: string, streaming: boolean, writing: boolean, openAt: OpenAt | null, telling: Telling | null, nearMessages: (place: ThreadPlace) => NearMessages, guess: () => (messageId: number) => number) {
    const threadRef = useRef<HTMLElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const atEndRef = useRef(true);
    /** Where the thread stood when last at its end: a scroll that is not above it is no one leaving. */
    const placedRef = useRef(0);
    const openedRef = useRef(false);
    /** The turn being written has shown words, even if they are gone again (a Stop, a failure). */
    const streamedRef = useRef(false);
    /** The key the thread opened at a Message under: a second run for it (React's dev double run) keeps that place. */
    const openedAtRef = useRef<string | null>(null);
    /** The thread's heights after a change that already kept its place: the size observer has nothing to follow there. */
    const keptRef = useRef<{ content: number; view: number } | null>(null);
    /** The reply the view has been placed for. */
    const heldRef = useRef<HeldReply | null>(null);
    /** Puts the view at that reply, where it can be read from its start, and keeps it there. */
    const [view] = useState(() => {
        const at = (from: number) => {
            const thread = threadRef.current!;
            // First the room, or the browser would not go that far.
            contentRef.current!.style.minHeight = `${Math.ceil(from + thread.clientHeight)}px`;
            thread.scrollTop = from;
            placedRef.current = thread.scrollTop;
        };
        return {
            place() {
                const thread = threadRef.current;
                const content = contentRef.current;
                if (!thread || !content) return;
                content.style.minHeight = '';
                const end = Math.max(0, thread.scrollHeight - thread.clientHeight);
                const reply = replyStart(content);
                const start = reply === null ? end : Math.max(0, reply - ABOVE_REPLY);
                at(Math.min(end, start));
                atEndRef.current = start >= end - 1;
            },
            /** What stands over the reply came, went or changed size: the view goes with the reply. */
            hold() {
                const thread = threadRef.current;
                const held = heldRef.current;
                const start = contentRef.current && replyStart(contentRef.current);
                if (!thread || !held || start === null) return;
                const moved = held.start === null ? 0 : start - held.start;
                const inSight = held.start !== null && held.start < thread.scrollTop + thread.clientHeight;
                held.start = start;
                // Never written where nothing moved: it would stop a fling.
                if (inSight && Math.abs(moved) > 0.01) at(Math.max(0, thread.scrollTop + moved));
            },
            /** Gives back the room that nothing in view needs. */
            trim() {
                const thread = threadRef.current;
                const content = contentRef.current;
                if (!thread || !content || content.style.minHeight === '') return;
                const room = Math.min(parseFloat(content.style.minHeight), Math.ceil(thread.scrollTop + thread.clientHeight));
                content.style.minHeight = `${room}px`;
                if (content.offsetHeight > room) content.style.minHeight = '';
                keptRef.current = { content: thread.scrollHeight, view: thread.clientHeight };
            },
        };
    });
    /** A thread is scrolled by whole pixels of the screen: what was left over the last time, and where the thread stood then. */
    const owedRef = useRef({ px: 0, top: -1 });
    /** Makes a change with the first line in view held where it is on the screen. */
    const [keep] = useState(() => (change: () => void) => {
        const thread = threadRef.current;
        if (!thread) return change();
        // Scrolled up a moment ago, and the browser has not told of it yet: the end is left (onScroll), whatever the change moves.
        if (thread.scrollTop < placedRef.current - 1) atEndRef.current = false;
        const where = firstInView(thread);
        const owed = owedRef.current.top === thread.scrollTop ? owedRef.current.px : 0;
        const before = (where?.() ?? 0) - owed;
        change();
        const moved = where ? where() - before : 0;
        // Never written where nothing moved: it would stop a fling.
        if (Math.abs(moved) > 0.01) {
            thread.scrollTop += moved;
            const left = where!() - before;
            owedRef.current = { px: Math.abs(left) < 1 ? left : 0, top: thread.scrollTop };
            if (atEndRef.current || heldRef.current) placedRef.current = thread.scrollTop;
        }
        if (heldRef.current && contentRef.current) heldRef.current.start = replyStart(contentRef.current);
        keptRef.current = { content: thread.scrollHeight, view: thread.clientHeight };
    });
    const [late] = useState(() => createLatePictures({ thread: () => threadRef.current, atEnd: () => atEndRef.current, keep }));
    const busyRef = useRef(false);
    const [near] = useState(() => nearMessages({ thread: () => threadRef.current, keep, busy: () => busyRef.current }));
    const guessRef = useRef(guess);
    useLayoutEffect(() => {
        busyRef.current = writing || telling !== null;
        guessRef.current = guess;
    });

    // A turn starts and the thread goes to its end: nothing on the screen stays where it is.
    useLayoutEffect(() => {
        if (writing) late.drawAll();
    }, [writing, late]);

    useLayoutEffect(() => {
        if (streaming) streamedRef.current = true;
    }, [streaming]);

    useLayoutEffect(() => {
        const thread = threadRef.current;
        const content = contentRef.current;
        if (!thread || !content) return;
        const held = heldRef.current;
        if (!telling) {
            if (!held) return;
            held.told = true;
            // At its end the thread follows that again; a user who has scrolled has their own place.
            if (atEndRef.current || !held.placed) heldRef.current = null;
            view.trim();
            return;
        }
        const placed = atEndRef.current;
        if (placed) view.place();
        else {
            const from = thread.scrollTop;
            content.style.minHeight = `${Math.ceil(from + thread.clientHeight)}px`;
        }
        heldRef.current = { placed, told: false, stored: false, start: replyStart(content) };
    }, [telling, view]);

    useLayoutEffect(() => {
        const thread = threadRef.current;
        if (!thread) return;
        if (openedAtRef.current === followKey) return;
        openedAtRef.current = null;
        // The view is where the reply being told put it, until the thread changes again once that is stored.
        const held = heldRef.current;
        if (held && !held.told && !held.stored) {
            if (!writing) {
                streamedRef.current = false;
                held.stored = true;
            }
            view.hold();
            return;
        }
        heldRef.current = null;
        if (contentRef.current) contentRef.current.style.minHeight = '';
        const streamed = streamedRef.current;
        if (!writing) streamedRef.current = false;
        // A turn whose reply streamed is over: following it was the user's to stop.
        if (streamed && !atEndRef.current) return;
        if (!openedRef.current) {
            openedRef.current = true;
            // At the Message the Visual novel view showed (its top), else the one the URL's hash names.
            const shown = openAt ? document.getElementById(messageAnchor(openAt.messageId)) : null;
            const hash = window.location.hash.slice(1);
            const hashed = hash ? document.getElementById(hash) : null;
            const target = shown ?? hashed;
            if (target) {
                target.scrollIntoView({ block: shown && !openAt?.mark ? 'start' : 'center' });
                // Where it was left: that much of the Message above the thread's top.
                if (shown && openAt?.offset !== undefined) thread.scrollTop += target.getBoundingClientRect().top - thread.getBoundingClientRect().top + openAt.offset;
                if (!shown || openAt?.mark) target.classList.add('message-target');
                if (shown) showFoundWords(target, openAt?.found);
                atEndRef.current = false;
                openedAtRef.current = followKey;
                return;
            }
            // Else at the replies that came while the user was away, under their line (.scratch/pick-up-where-you-stopped/spec.md).
            const line = document.getElementById(NEW_REPLIES_ID);
            if (line) {
                line.scrollIntoView({ block: 'start' });
                atEndRef.current = false;
                openedAtRef.current = followKey;
                return;
            }
        }
        thread.scrollTop = thread.scrollHeight;
        placedRef.current = thread.scrollTop;
        atEndRef.current = true;
        // `writing` is read here too, and it is part of `followKey`.
    }, [followKey]);

    useLayoutEffect(() => {
        const thread = threadRef.current;
        const content = contentRef.current;
        if (!thread || !content) return;
        let touching = false;
        let byHandUntil = 0;
        const byHand = () => {
            byHandUntil = performance.now() + BY_HAND_MS;
        };
        const toEnd = () => {
            thread.scrollTop = thread.scrollHeight;
            placedRef.current = thread.scrollTop;
        };
        const onScroll = () => {
            const own = touching || performance.now() < byHandUntil;
            const held = heldRef.current;
            if (held && Math.abs(thread.scrollTop - placedRef.current) > 1) {
                if (held.told) heldRef.current = null;
                else if (own) held.placed = false;
            }
            if (!held || held.told) view.trim();
            restSoon();
            const fromEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight;
            const slack = own ? AT_END_SLACK_BY_HAND : AT_END_SLACK;
            if (fromEnd <= slack) {
                atEndRef.current = true;
                placedRef.current = thread.scrollTop;
            } else if (thread.scrollTop < placedRef.current - 1) atEndRef.current = false;
        };
        const onTouchStart = () => {
            touching = true;
            byHand();
        };
        const onTouchEnd = (event: TouchEvent) => {
            // The last finger off: a fling may carry on, and is still the user's.
            touching = event.touches.length > 0;
            byHand();
            // What changed size under a finger that never moved is caught up with now.
            if (atEndRef.current && !touching && !heldRef.current) toEnd();
        };
        const inner = content.querySelector<HTMLElement>('[data-thread-inner]')!;
        const lines = () => `${thread.clientWidth} ${thread.style.getPropertyValue('--story-size')}`;
        const look = () => `${lines()} ${thread.clientHeight}`;
        let looked = look();
        let lined = lines();
        /** What is being read, and where it stands on the screen, as the thread last rested. */
        let reading: { where: () => number; at: number } | null = null;
        let resting = 0;
        const rest = () => {
            const where = firstInView(thread);
            reading = where && { where, at: where() - thread.getBoundingClientRect().top };
        };
        const restSoon = () => {
            window.clearTimeout(resting);
            resting = window.setTimeout(rest, 150);
        };
        let tall = inner.offsetHeight;
        const observer = new ResizeObserver(() => {
            const held = heldRef.current;
            const other = look() !== looked;
            const otherLines = lines() !== lined;
            lined = lines();
            if (otherLines) near.guess(guessRef.current());
            const shorter = inner.offsetHeight < tall;
            looked = look();
            tall = inner.offsetHeight;
            if (other && held?.placed && !touching) {
                view.place();
                held.start = replyStart(content);
                if (held.told) {
                    if (atEndRef.current) heldRef.current = null;
                    view.trim();
                }
                late.resized();
                return;
            }
            const kept = keptRef.current;
            keptRef.current = null;
            if (kept?.content === thread.scrollHeight && kept.view === thread.clientHeight) return;
            if (held && !held.told) view.hold();
            // Room for a view of another size, or under a thread that has less in it now.
            else if (other || shorter) content.style.minHeight = '';
            else view.trim();
            if (atEndRef.current && !touching && !heldRef.current) toEnd();
            // The phone was turned, or the text is of another size: what was being read stays where it was.
            else if (otherLines && !heldRef.current && reading) thread.scrollTop += reading.where() - thread.getBoundingClientRect().top - reading.at;
            near.look();
            late.resized();
        });
        const unfollow = late.follow();
        const unwatch = near.follow();
        restSoon();
        const passive = { passive: true } as const;
        thread.addEventListener('scroll', onScroll, passive);
        thread.addEventListener('touchstart', onTouchStart, passive);
        thread.addEventListener('touchmove', byHand, passive);
        thread.addEventListener('touchend', onTouchEnd, passive);
        thread.addEventListener('touchcancel', onTouchEnd, passive);
        thread.addEventListener('wheel', byHand, passive);
        thread.addEventListener('keydown', byHand);
        observer.observe(thread);
        observer.observe(content);
        // What is in it can get shorter with the content as tall as before.
        observer.observe(inner);
        return () => {
            thread.removeEventListener('scroll', onScroll);
            thread.removeEventListener('touchstart', onTouchStart);
            thread.removeEventListener('touchmove', byHand);
            thread.removeEventListener('touchend', onTouchEnd);
            thread.removeEventListener('touchcancel', onTouchEnd);
            thread.removeEventListener('wheel', byHand);
            thread.removeEventListener('keydown', byHand);
            observer.disconnect();
            window.clearTimeout(resting);
            unfollow();
            unwatch();
        };
    }, [late, near, view]);

    return { threadRef, contentRef, late, near };
}

/** Where the thread opens instead of its end: a Message, outlined when a link led there. */
export interface OpenAt {
    messageId: number;
    mark?: boolean;
    /** The words a Search result found in it, which it opens at. */
    found?: FoundWords;
    /** How much of it stands above the thread's top, in px; left out, it opens at its first line. */
    offset?: number;
}

/** An edit of a user's Message that is being answered. */
export interface Rewinding {
    id: number;
    /** Its new words. */
    text: string;
}

/** A line the user just sent, shown before the API has answered (spec: "Send feedback"). */
export interface PendingLine {
    text: string;
    identityName: string;
    /** The Persona worn as it was sent; null or left out for the Role. */
    personaId?: number | null;
    /** Sent with a Roll (CONTEXT.md, "Roll"): shown as "Rolling…" until the API answers with the number. */
    roll?: boolean;
    /** The face it was sent with (.scratch/your-faces/spec.md). */
    face?: FaceEmotion | null;
}

/** "Writing…" with three pulsing dots, where the reply will appear (the thread, the Visual novel view's box). */
export function WritingLine({ className = '' }: { className?: string }) {
    return (
        <p className={`flex items-center gap-2 text-note text-muted ${className}`} role="status">
            <span className="inline-flex gap-1" aria-hidden="true">
                {['', '[animation-delay:200ms]', '[animation-delay:400ms]'].map((delay) => (
                    <i key={delay} className={`size-[7px] rounded-full bg-accent motion-safe:animate-pulse-soft ${delay}`} />
                ))}
            </span>
            Writing…
        </p>
    );
}

interface ChatThreadProps {
    messages: Message[];
    cast: Cast;
    /** The cast's Reference images, beside their lines. */
    portraits: Portraits;
    pending: PendingLine | null;
    /** A turn is being written: the indicator shows where the reply will appear. */
    writing: boolean;
    /** The reply so far while the turn streams, shown before the indicator. */
    replySoFar: MessagePart[] | null;
    /** The reply just waited for that comes whole and is told line by line (lib/telling.ts); null for none. */
    telling?: Telling | null;
    /** All of it stands. */
    onTold?(telling: Telling): void;
    /** The Message being edited in place, if any. */
    editing: number | null;
    /** Edit and Branch are offered at all (no turn or write in flight, no other edit open). */
    canEdit: boolean;
    /** User Messages can't be edited while sending is blocked, since an edit runs a turn; Branch runs none, so it stays. */
    blocked: boolean;
    snapshots: ChatSnapshots;
    /** The reply ↺ Again is replacing: hidden while its replacement is written in its place. */
    replacing: number | null;
    /** The Message whose edit is being answered: the API takes away all after it, so that is gone once the new reply is told. */
    rewinding?: Rewinding | null;
    /** ↺ Again on the newest reply. */
    onAgain(messageId: number): void;
    /** Shows another Reply version of the newest reply (‹ n/m › or a swipe). */
    onVersion(messageId: number, version: number): void;
    onEdit(messageId: number): void;
    /** ⑂ Branch: a new Chat from this Message. */
    onBranch(messageId: number): void;
    /** ❝ Bring back: a Message's lines, to quote one into the Cue (.scratch/bring-a-line-back/spec.md). */
    onBringBack(messageId: number, lines: BroughtLine[]): void;
    onSave(message: Message, text: string): void;
    onCancelEdit(): void;
    /** 📷 in the action row: a Snapshot of the latest AI Message. */
    onSnapshot(): void;
    onOpenSnapshot(snapshot: Snapshot): void;
    onDismissSnapshot(job: SnapshotJob): void;
    /** ไทย on each Message, and which readings show. */
    thaiReadings: ThaiReadings;
    /** Opens at this Message rather than the end (coming from the Visual novel view); read once, on opening. */
    openAt?: OpenAt | null;
    /** Each reply's cost while "Show cost per reply" is on (.scratch/cost-view/spec.md); null while it is off. */
    costs?: ReplyCosts | null;
    /** The dressed stage: the place and the outfits behind and on a speaker in their banner; null with it off. */
    stage?: ChatStage | null;
    /** The replies that came while the user was away, under their line; null when none did. */
    newReplies?: NewReplies | null;
    /** A Message read to its end: its bottom edge has been in view (.scratch/pick-up-where-you-stopped/spec.md). */
    onRead?(messageId: number): void;
}

type Handlers = Pick<
    ChatThreadProps,
    'onAgain' | 'onVersion' | 'onEdit' | 'onBranch' | 'onBringBack' | 'onSave' | 'onCancelEdit' | 'onSnapshot' | 'onOpenSnapshot' | 'onDismissSnapshot'
>;

interface MessageListProps {
    shown: Message[];
    cast: Cast;
    portraits: Portraits;
    editing: number | null;
    canEdit: boolean;
    blocked: boolean;
    snapshots: ChatSnapshots;
    thaiReadings: ThaiReadings;
    costs: ReplyCosts | null;
    /** The stage at each Message, for the banners; null with Pictures in the Chat off. */
    moments: StageMoments | null;
    novel: boolean;
    near: NearMessages;
    newReplies: NewReplies | null;
    tapped: number | null;
    /** The Message that is the thread's tab stop. */
    tabStop: number | null;
    keysHintId: string;
    /** The callbacks, through one object that never changes, so a streamed chunk never redraws this list. */
    handlers: RowHandlers;
}

const NONE: never[] = [];

/** Each Message's Snapshots and jobs, by Message id. */
function byMessage<T extends { messageId: number | null }>(items: T[]): Map<number, T[]> {
    const map = new Map<number, T[]>();
    for (const item of items) {
        if (item.messageId === null) continue;
        const list = map.get(item.messageId);
        if (list) list.push(item);
        else map.set(item.messageId, [item]);
    }
    return map;
}

/** The place at a Message and the outfits of those who speak in it: what its banners show, and no more. */
function picturesOf(message: Message, moments: StageMoments | null): BannerStage | null {
    const moment = moments?.at.get(message.id);
    if (!moment) return null;
    if (message.kind === 'user') return { placePicturePath: moment.placePicturePath, outfits: {} };
    const outfits: Record<number, BannerStage['outfits'][number]> = {};
    for (const part of message.parts) {
        if (part.kind === 'speech' && part.characterId !== null && moment.outfits[part.characterId]) outfits[part.characterId] = moment.outfits[part.characterId];
    }
    return { placePicturePath: moment.placePicturePath, outfits };
}

/**
 * The stored Messages (audit M32): memoised, so a reply streaming in below them redraws only
 * itself. Its props hold still while a turn streams; the callbacks reach the screen's latest.
 * Each row is memoised too and gets only what it uses, so when the Chat changes (a finished
 * reply refetches it) only the Messages whose content or place changed redraw.
 */
const MessageList = memo(function MessageList({
    shown,
    cast,
    portraits,
    editing,
    canEdit,
    blocked,
    snapshots,
    thaiReadings,
    costs,
    moments,
    novel,
    near,
    newReplies,
    tapped,
    tabStop,
    keysHintId,
    handlers,
}: MessageListProps) {
    const player = useReadAloud();
    const now = readingNowOf(player);
    const last = shown[shown.length - 1];
    // The action row goes under the latest AI Message (the Opening counts), the one a Snapshot is taken of.
    const newestAiMessage = shown.findLast((message) => message.kind === 'ai');
    const snapshotsOf = useMemo(() => byMessage(snapshots.snapshots), [snapshots.snapshots]);
    const jobsOf = useMemo(() => byMessage(snapshots.jobs), [snapshots.jobs]);

    const toCome = near.toCome();
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    useLayoutEffect(() => near.onCome(redraw), [near]);
    let room = 0;

    return shown.map((message, index) => {
        // Boxes that are still to come are one room, under the last of them.
        if (toCome.has(message.id)) {
            room += ROOM_PX;
            const more = index + 1 < shown.length && toCome.has(shown[index + 1].id);
            if (more) return null;
            const height = room;
            room = 0;
            return <div key={`room-${message.id}`} style={{ height }} />;
        }
        const isEditing = editing === message.id;
        const withRow = canEdit && message === newestAiMessage;
        const isTapped = canEdit && !withRow && tapped === message.id;
        const reading = now?.messageId === message.id ? now : null;
        return (
            <Fragment key={message.id}>
            {newReplies?.firstId === message.id && <NewRepliesLine count={newReplies.count} />}
            <MessageView
                message={message}
                cast={cast}
                portraits={portraits}
                // Read only by its edit box: the others stay 0, so a new Message redraws none of them.
                later={isEditing ? shown.length - index - 1 : 0}
                editing={isEditing}
                tabStop={message.id === tabStop}
                keysHintId={keysHintId}
                withRow={withRow}
                newest={withRow && message === last}
                tapped={isTapped}
                blocked={(withRow || isTapped) && blocked}
                readable={player !== null}
                beingRead={player !== null && player.messageId === message.id}
                readPart={reading ? reading.partIndex : null}
                readParagraph={reading ? reading.paragraph : null}
                thaiShown={thaiReadings.shown(message)}
                thaiBusy={thaiReadings.busy(message.id)}
                thaiFailed={thaiReadings.failed(message.id)}
                snapshots={snapshotsOf.get(message.id) ?? NONE}
                jobs={jobsOf.get(message.id) ?? NONE}
                cost={costs?.get(message.id) ?? null}
                pictures={picturesOf(message, moments)}
                novel={novel}
                near={near}
                handlers={handlers}
            />
            </Fragment>
        );
    });
});

/** Words in the middle of a thin line: what stands between two parts of the thread. */
const BETWEEN_LINES = "mt-0 flex items-center gap-3 text-md font-semibold before:h-[1.5px] before:flex-1 before:bg-accent-line before:content-[''] after:h-[1.5px] after:flex-1 after:bg-accent-line after:content-['']";

/** "3 new replies" above the first reply that came while the user was away. */
function NewRepliesLine({ count }: { count: number }) {
    const label = newRepliesLabel(count);
    return (
        <div id={NEW_REPLIES_ID} role="separator" aria-label={label} className={`mb-3.5 scroll-mt-2 ${BETWEEN_LINES} text-accent`}>
            <span aria-hidden="true">{label}</span>
        </div>
    );
}

/**
 * Reports the newest Message whose bottom edge is inside the thread's view, a few times a second
 * while the thread scrolls or grows (.scratch/pick-up-where-you-stopped/spec.md, "Read").
 */
function useReadMessages(threadRef: RefObject<HTMLElement | null>, contentRef: RefObject<HTMLDivElement | null>, onRead: ((messageId: number) => void) | undefined) {
    const onReadRef = useRef(onRead);
    useLayoutEffect(() => {
        onReadRef.current = onRead;
    });
    useEffect(() => {
        const thread = threadRef.current;
        const content = contentRef.current;
        if (!thread || !content) return;
        let timer = 0;
        const check = () => {
            timer = 0;
            const bottom = thread.getBoundingClientRect().bottom;
            const articles = thread.querySelectorAll<HTMLElement>('article[data-message-id]');
            for (let i = articles.length - 1; i >= 0; i--) {
                if (articles[i].getBoundingClientRect().bottom <= bottom + 2) {
                    onReadRef.current?.(Number(articles[i].dataset.messageId));
                    return;
                }
            }
        };
        const schedule = () => {
            if (timer === 0) timer = window.setTimeout(check, 250);
        };
        // Leaving the page (a phone putting the app away) saves at once, not 250ms later.
        const flush = (event: Event) => {
            if ((event.type === 'pagehide' || document.visibilityState === 'hidden') && timer !== 0) {
                window.clearTimeout(timer);
                check();
            }
        };
        thread.addEventListener('scroll', schedule, { passive: true });
        document.addEventListener('visibilitychange', flush);
        window.addEventListener('pagehide', flush);
        const observer = new ResizeObserver(schedule);
        observer.observe(content);
        schedule();
        return () => {
            window.clearTimeout(timer);
            thread.removeEventListener('scroll', schedule);
            document.removeEventListener('visibilitychange', flush);
            window.removeEventListener('pagehide', flush);
            observer.disconnect();
        };
    }, [threadRef, contentRef]);
}

/** From where the thread's column has one width, that of its lines of text there, and what stands beside them on a phone. */
const WIDE_PX = 1024;
const WIDE_COLUMN_PX = 672;
const NARROW_SIDES_PX = 40;

/**
 * The Chat's Messages in order, as their own scroll area between the top bar and the composer.
 * It is one stop in the Tab order (audit H10): Tab lands on one Message, the arrow keys move to
 * the others, and Tab again goes on to that Message's controls and then the composer.
 */
export function ChatThread(props: ChatThreadProps) {
    const { messages, cast, portraits, pending, writing, replySoFar, editing, canEdit, blocked, snapshots, replacing, thaiReadings, openAt = null, costs = null, stage = null, newReplies = null, telling = null, rewinding = null } =
        props;
    const streaming = writing && replySoFar !== null && replySoFar.length > 0;
    const rewound = streaming && telling !== null ? rewinding : null;
    const shown = useMemo(() => {
        if (rewound !== null) {
            // With its new words, so nothing over the reply changes when the stored Chat comes.
            const at = messages.findIndex((message) => message.id === rewound.id);
            return messages.slice(0, at + 1).map((message) => (message.id === rewound.id && message.kind === 'user' ? { ...message, text: rewound.text } : message));
        }
        // ↺ Again replaces the reply in place: it leaves the thread while the writing indicator shows.
        return replacing === null ? messages : messages.filter((message) => message.id !== replacing);
    }, [messages, replacing, rewound]);
    // Worked out once for the thread; the reply being written is at the newest moment.
    const picturesOn = useThreadPictures();
    const novel = useThreadNovel();
    const moments = useMemo(() => (picturesOn ? stageMoments(stage, messages.map((message) => message.id)) : null), [picturesOn, stage, messages]);
    const last = shown[shown.length - 1];
    // The newest Message's text is in the key too: an edit replaces it in place, under its id.
    const newest = last ? `${last.id}:${messageText(last)}` : '';
    // A growing reply is followed by the size observer, and only while the user is at the end.
    const size = STORY_TEXT_SIZE[useTextSize()];
    const character = useCastLookup();
    const playerPictured = usePlayerPictures();
    /** How high each Message will be, about, in the thread as it is now. */
    const guess = () => {
        const wide = window.innerWidth >= WIDE_PX;
        const look: ThreadLook = { width: wide ? WIDE_COLUMN_PX : window.innerWidth - NARROW_SIDES_PX, size: parseFloat(size) * 16, wide, pictured: picturesOn ? (id) => hasPicture(character(id)) : null, player: playerPictured };
        const byId = new Map(shown.map((message) => [message.id, message]));
        return (id: number) => (byId.has(id) ? guessHeight(byId.get(id)!, look) : 0);
    };
    const { threadRef, contentRef, late, near } = useFollowEnd(`${shown.length}:${newest}:${pending !== null}:${writing}`, streaming, writing, openAt, telling, (place) => {
        const ids = shown.map((message) => message.id);
        const named = /^#message-(\d+)$/.exec(window.location.hash);
        const target = [openAt?.messageId, named ? Number(named[1]) : null, newReplies?.firstId].find((id) => typeof id === 'number' && ids.includes(id));
        return createNearMessages(place, ids, target === undefined ? ids.length - 1 : ids.indexOf(target!), guess(), window.innerHeight);
    }, guess);
    useLayoutEffect(() => near.inOrder(shown.map((message) => message.id)), [near, shown]);
    useTelling(threadRef, telling, `${streaming}:${newest}`, !streaming, (told) => props.onTold?.(told));
    useReadMessages(threadRef, contentRef, props.onRead);
    // After the scroll is where it opens.
    useLayoutEffect(() => {
        if (threadRef.current) openThread(threadRef.current);
    }, [threadRef]);
    // The stored reply takes the place of this one, and must not bring pictures that this one did not have.
    useLayoutEffect(() => {
        if (replySoFar && replySoFar.length > 0) late.writing(replySoFar);
    }, [replySoFar, late]);
    const storySize = { '--story-size': size } as CSSProperties;
    const [tapped, setTapped] = useTappedMessage(canEdit);
    const keysHintId = useId();

    // The Message last focused is the tab stop; until there is one, the one being edited or the newest.
    const [focused, setFocused] = useState<number | null>(null);
    const tabStop = shown.some((message) => message.id === focused) ? focused : (editing ?? last?.id ?? null);

    // The callbacks change with every render of the screen; the list reads them through this one object.
    const latest = useRef<ChatThreadProps>(props);
    useLayoutEffect(() => {
        latest.current = props;
    });
    const handlers = useMemo<RowHandlers>(
        () => ({
            onAgain: (id) => latest.current.onAgain(id),
            onVersion: (id, version) => latest.current.onVersion(id, version),
            onEdit: (id) => {
                setTapped(null);
                latest.current.onEdit(id);
            },
            onBranch: (id) => latest.current.onBranch(id),
            onBringBack: (id, lines) => {
                setTapped(null);
                latest.current.onBringBack(id, lines);
            },
            onSave: (message, text) => latest.current.onSave(message, text),
            onCancelEdit: () => latest.current.onCancelEdit(),
            onSnapshot: () => latest.current.onSnapshot(),
            onOpenSnapshot: (snapshot) => latest.current.onOpenSnapshot(snapshot),
            onDismissSnapshot: (job) => latest.current.onDismissSnapshot(job),
            canTap: () => latest.current.canEdit,
            onTap: (id) => setTapped((current) => (current === id ? null : id)),
            onThaiToggle: (message) => latest.current.thaiReadings.toggle(message),
            onThaiRetry: (id) => latest.current.thaiReadings.retry(id),
        }),
        [setTapped],
    );

    return (
        <LatePicturesContext.Provider value={late}>
        <section
            ref={threadRef}
            data-thread=""
            data-can-tap={canEdit ? '' : undefined}
            // No browser scroll anchoring: the thread follows its end itself. A checked reply lands whole, and anchoring on
            // the writing line moved the thread by a few pixels, a scroll that read as leaving the end, so it stopped following.
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none] max-lg:-mx-4 lg:[scrollbar-gutter:stable_both-edges]"
            style={storySize}
            aria-label="Messages"
            onFocus={(event) => {
                const article = (event.target as Element).closest<HTMLElement>('article[data-message-id]');
                if (article) setFocused(Number(article.dataset.messageId));
            }}
        >
            <p id={keysHintId} hidden>
                Up and down arrows move between Messages. Enter shows a Message&apos;s actions.
            </p>
            {/*
             * On a phone the scroller reaches the screen's edges, for the banners; the page's 1rem is given back inside it. On a
             * desktop, the top bar's and the composer's 48rem and the 4px a picture stands out on each side, with room kept for
             * a scrollbar on both sides, so none moves it. The pictures take their width from this box (.ink-slopes).
             */}
            <div ref={contentRef} className="px-5 pt-[18px] pb-4 [container-type:inline-size] lg:mx-auto lg:w-[48.5rem] lg:max-w-[calc(100%-2.5rem)] lg:px-1 lg:pt-6">
                <div className="ink-slopes">
                {/* As tall as what is in it, whatever room the view keeps under it. */}
                <div data-thread-inner="">
                <MessageList
                    shown={shown}
                    cast={cast}
                    portraits={portraits}
                    editing={editing}
                    canEdit={canEdit}
                    blocked={blocked}
                    snapshots={snapshots}
                    thaiReadings={thaiReadings}
                    costs={costs}
                    moments={moments}
                    novel={novel}
                    near={near}
                    newReplies={newReplies}
                    tapped={tapped}
                    tabStop={tabStop}
                    keysHintId={keysHintId}
                    handlers={handlers}
                />
                {pending && (
                    <article className={`${MESSAGE} ${AFTER.user}`} aria-label={`${pending.identityName} said`} aria-busy="true">
                        <UserLine identityName={pending.identityName} text={pending.text} roll={pending.roll ? 'pending' : null} personaId={pending.personaId} face={pending.face ?? null} pictures={moments?.now ?? null} />
                    </article>
                )}
                {streaming && (
                    <article className={`${MESSAGE} ${AFTER.ai}`} aria-label="AI reply" aria-busy="true" data-reply="">
                        <LatePicturesContext.Provider value={null}>
                            <AiMessageParts parts={replySoFar} cast={cast} portraits={portraits} pictures={moments?.now ?? null} novel={novel} writing={!telling} />
                        </LatePicturesContext.Provider>
                    </article>
                )}
                {/* A reply that is told is written already: the room its tools will take, so they move nothing. */}
                {writing && (telling?.tools && streaming ? <div className="h-[60px]" /> : <WritingLine className="mt-0 mb-4" />)}
                </div>
                </div>
            </div>
        </section>
        </LatePicturesContext.Provider>
    );
}
