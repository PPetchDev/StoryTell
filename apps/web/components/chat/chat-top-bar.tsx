'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useLayoutEffect, useRef, useState } from 'react';

import { COLUMN } from '@/components/chat/chat-classes';
import { ChatDoor, ChatDoorProps } from '@/components/chat/chat-door';
import { EPILOGUE_COST } from '@/components/chat/ending-banner';
import { NOTEBOOK_MAX } from '@/components/chat/notebook-form';
import { ChaptersIcon, ChevronLeftIcon } from '@/components/icons';
import { ConfirmDialog } from '@/components/sheet/confirm-dialog';
import { useAutosave } from '@/components/story-editor/autosave';
import { Chat, chatApi } from '@/lib/chat';
import { barLine } from '@/lib/door';
import { useDoorTrail } from '@/lib/door-trail';
import { storyPageHref } from '@/lib/story-page';

const RESET_QUESTION = 'Clear every Message and start this Chat over from the Opening?';
// It says what it costs (docs/ui-audit-2026-11-16.md L7): an Epilogue is a reply from the play model, and a long one.
const END_QUESTION = `End the story here? The Narrator writes an epilogue from where it stands. You can still play on after it. ${EPILOGUE_COST}`;

/** A round 44px icon button in the bar: ‹ back and the book. */
const BAR_ICON = [
    'bare-button grid size-11 shrink-0 place-items-center rounded-full text-text',
    'cursor-pointer press focus-ring active:bg-surface-raised disabled:cursor-default disabled:text-faint',
].join(' ');

/** From side to side, 62px with the pen's lines along its foot; the Backdrop shows behind the Messages only. */
const BAR = 'ink-bar-under shrink-0 max-lg:-mx-4';
const BAR_ROW = `flex h-[62px] items-center gap-1 px-2 pb-1.5 lg:px-0 ${COLUMN}`;

const BackToStory = ({ storyId }: { storyId: number }) => (
    <Link href={storyPageHref(storyId)} className={BAR_ICON} aria-label="Back to the Story" title="Back to the Story">
        <ChevronLeftIcon size={24} strokeWidth={2} />
    </Link>
);

/**
 * Where the story is, cut with … where it does not fit. A cut line keeps the width it was given, up
 * to a letter wider than what shows, and the comma after it stood off: this one is as wide as its words.
 */
function Where({ where }: { where: string }) {
    const words = useRef<HTMLSpanElement>(null);
    useLayoutEffect(() => {
        const node = words.current;
        const line = node?.parentElement;
        const pen = document.createElement('canvas').getContext('2d');
        if (!node || !line || !pen) return;
        const fit = () => {
            node.style.width = '';
            if (node.scrollWidth <= node.clientWidth) return;
            const { fontWeight, fontSize, fontFamily } = getComputedStyle(node);
            pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
            let end = where.length;
            while (end > 0 && pen.measureText(`${where.slice(0, end).trimEnd()}…`).width > node.clientWidth) end--;
            node.style.width = `${Math.min(node.clientWidth, Math.ceil(pen.measureText(`${where.slice(0, end).trimEnd()}…`).width))}px`;
        };
        fit();
        const resized = new ResizeObserver(fit);
        resized.observe(line);
        return () => resized.disconnect();
    }, [where]);
    return (
        <span ref={words} className="min-w-0 truncate">
            {where}
        </span>
    );
}

/** The Chat's title over where the story is; both cut to one line, the time of day never (their `title` has the whole). */
function BarTitle({ chat, lineId, titleId }: { chat: Chat; titleId?: string; lineId?: string }) {
    const { where, time } = barLine(chat);
    return (
        <>
            <h1 id={titleId} className="m-0 truncate text-[1.0625rem] leading-[1.25] font-semibold not-italic">
                {chat.title}
            </h1>
            <p id={lineId} className="m-0 flex text-md leading-[1.3] text-muted" data-bar-line>
                <Where where={where} />
                {time && <span className="shrink-0 whitespace-pre">, {time}</span>}
            </p>
        </>
    );
}

/** The bar while the Chat's page still loads: the title as soon as the Chat is known; the book works once the screen is there. */
export function ChatBarLoading({ storyId, chat }: { storyId: number; chat: Chat | null }) {
    return (
        <header className={BAR}>
            <div className={BAR_ROW}>
                <BackToStory storyId={storyId} />
                <div className="flex min-w-0 flex-1 flex-col">{chat && <BarTitle chat={chat} />}</div>
                <button type="button" className={BAR_ICON} aria-label="About this Chat" disabled>
                    <ChaptersIcon size={25} />
                </button>
            </div>
        </header>
    );
}

interface ChatTopBarProps extends ChatDoorProps {
    /** The Player's notebook as the API saved it, so the Chat holds it without being read again. */
    onNotebookSaved(notebook: string): void;
    /** A row is about to lead to another page: the Chat keeps its place, for coming back. */
    onKeepPlace(): void;
}

/**
 * One thin row above the thread (brief 2026-12-24-app-rework-step-2-door, part 1): back to the
 * Story page, the Chat's title over where the story is, and the open book, which opens "About
 * this Chat" with everything else. A tap on the title opens it too.
 */
export function ChatTopBar({ onNotebookSaved, onKeepPlace, ...door }: ChatTopBarProps) {
    const { chat } = door;
    const router = useRouter();
    const trail = useDoorTrail();
    const book = useRef<HTMLButtonElement>(null);
    const titleId = useId();
    const lineId = useId();
    const [confirming, setConfirming] = useState(false);
    const [ending, setEnding] = useState(false);

    // The Player's notebook saves itself (.scratch/players-notebook/spec.md); the autosave lives here,
    // past the sheet, so a save sent as the sheet closes still lands in the Chat.
    const notebookSave = useAutosave();
    const [notebookDraft, setNotebookDraft] = useState<string | null>(null);
    const typeNotebook = (text: string) => {
        setNotebookDraft(text);
        // Past the cap the API would refuse it: kept here, and saved once it is short enough.
        if (text.length > NOTEBOOK_MAX) {
            notebookSave.cancel('notebook');
            return;
        }
        notebookSave.queue(
            'notebook',
            () => chatApi.setNotebook(chat.storyId, chat.id, text),
            (saved) => {
                onNotebookSaved(saved.notebook);
                // Typing since keeps its own draft until its own save lands.
                setNotebookDraft((draft) => (draft === text ? null : draft));
            },
        );
    };

    const open = () => {
        // From the title too: whatever the door leads to hands focus back to the book.
        book.current?.focus({ preventScroll: true });
        trail.open();
    };
    const isOpen = trail.trail.length > 0;

    return (
        <>
            <header className={BAR}>
                <div className={BAR_ROW}>
                <BackToStory storyId={chat.storyId} />
                <div className="relative flex min-w-0 flex-1 flex-col rounded-md leading-tight" title={`${chat.title}\n${Object.values(barLine(chat)).filter(Boolean).join(', ')}`}>
                    <BarTitle chat={chat} titleId={titleId} lineId={lineId} />
                    {/* Over both lines, so the title stays the page's heading. */}
                    <button
                        type="button"
                        className="bare-button absolute -inset-y-1 inset-x-0 cursor-pointer rounded-md focus-ring"
                        aria-labelledby={`${titleId} ${lineId}`}
                        aria-haspopup="dialog"
                        aria-expanded={isOpen}
                        onClick={open}
                        data-bar-title
                    />
                </div>
                <button ref={book} type="button" className={BAR_ICON} aria-label="About this Chat" title="About this Chat" aria-haspopup="dialog" aria-expanded={isOpen} onClick={open} data-chat-door>
                    <ChaptersIcon size={25} />
                </button>
                </div>
            </header>

            {isOpen && (
                <ChatDoor
                    {...door}
                    trail={trail}
                    notebook={{ text: notebookDraft ?? chat.notebook, autosave: notebookSave, onChange: typeNotebook }}
                    onLeave={(href) => {
                        onKeepPlace();
                        trail.close(() => router.push(href));
                    }}
                    onEndStory={() => setEnding(true)}
                    onReset={() => setConfirming(true)}
                />
            )}

            {ending && (
                <ConfirmDialog
                    plain
                    question={END_QUESTION}
                    confirmLabel="Write the epilogue"
                    onCancel={() => setEnding(false)}
                    onConfirm={() => {
                        setEnding(false);
                        door.onEndStory();
                    }}
                />
            )}
            {confirming && (
                <ConfirmDialog
                    question={RESET_QUESTION}
                    confirmLabel="Reset"
                    onCancel={() => setConfirming(false)}
                    onConfirm={() => {
                        setConfirming(false);
                        door.onReset();
                    }}
                />
            )}
        </>
    );
}
