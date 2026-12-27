'use client';

import Link from 'next/link';
import { useId, useRef, useState } from 'react';

import { useConnection } from '@/components/connection';
import { BranchIcon, ChevronRightIcon, EndingIcon, MoreIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet/sheet';
import { ConfirmButton } from '@/components/story-editor/fields';
import { ApiError, apiFetch, ApiUnreachableError } from '@/lib/api';
import { chatApi, ChatListItem, ChatListResponse, formatWhen } from '@/lib/chat';
import { forgetReadingPlace } from '@/lib/reading-place';
import { forgetUnsentText } from '@/lib/unsent-text';

/** Why a write failed, in words; null when it was the connection, which the app reports itself. */
export function failure(caught: unknown, reportUnreachable: () => void): string | null {
    if (caught instanceof ApiUnreachableError) {
        reportUnreachable();
        return null;
    }
    return caught instanceof ApiError ? caught.message : 'Something went wrong.';
}

/**
 * A Chat's new title (audit M55): a label you can see, Escape cancels, and a failed save says why
 * under the field, keeping what was typed.
 */
function RenameForm({
    title,
    onSave,
    onCancel,
}: {
    title: string;
    onSave(title: string): Promise<string | null>;
    onCancel(): void;
}) {
    const [value, setValue] = useState(title);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const id = useId();
    return (
        <form
            className="grid gap-2 pt-1.5 pb-2"
            onSubmit={async (event) => {
                event.preventDefault();
                setSaving(true);
                setError(await onSave(value));
                setSaving(false);
            }}
            onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                onCancel();
            }}
        >
            <div className="field my-0">
                <label htmlFor={`${id}-title`}>Chat title</label>
                <input
                    id={`${id}-title`}
                    type="text"
                    value={value}
                    autoFocus
                    aria-invalid={error !== null}
                    aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(event) => setValue(event.target.value)}
                />
                {error && (
                    <p id={`${id}-error`} role="alert" className="field-error">
                        {error}
                    </p>
                )}
            </div>
            <div className="toolbar">
                <button
                    type="submit"
                    className="button button-quiet"
                    disabled={saving}
                    aria-busy={saving || undefined}
                >
                    Save
                </button>
                <button type="button" className="button button-quiet" onClick={onCancel}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

/**
 * The Chats of one Story: open, rename, archive (one tap, with Undo) or delete after confirming.
 * Ends with a link to the archived ones while there are any (.scratch/archive-a-chat/spec.md).
 */
export function ChatList({
    storyId,
    initial,
    initialArchivedCount = 0,
    emptyFocus,
}: {
    storyId: number;
    initial: ChatListItem[];
    initialArchivedCount?: number;
    emptyFocus?(): HTMLElement | null;
}) {
    const { reportUnreachable, showStored } = useConnection();
    const [chats, setChats] = useState(initial);
    const [archivedCount, setArchivedCount] = useState(initialArchivedCount);
    /** The Chat just archived, and where it stood, for Undo. */
    const [justArchived, setJustArchived] = useState<{ chat: ChatListItem; at: number } | null>(
        null,
    );
    const undoButton = useRef<HTMLButtonElement>(null);
    const [renaming, setRenaming] = useState<number | null>(null);
    /** The Chat whose More menu is open (brief 4.1). */
    const [menuFor, setMenuFor] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const list = useRef<HTMLUListElement>(null);

    /** Focus on a Chat's More button once React has drawn it again. */
    const focusRename = (chatId: number) =>
        requestAnimationFrame(() =>
            list.current
                ?.querySelector<HTMLElement>(`[data-chat-id="${chatId}"] [data-chat-more]`)
                ?.focus(),
        );

    /** An Archive or an Undo whose answer was lost: the lists as they are stored. */
    const failedMove = async (caught: unknown) => {
        if (!(caught instanceof ApiUnreachableError)) return setError(failure(caught, reportUnreachable));
        await showStored(async () => {
            const stored = await apiFetch<ChatListResponse>(`/stories/${storyId}/chats`);
            setChats(stored.chats);
            setArchivedCount(stored.archivedCount);
            setJustArchived(null);
        });
    };

    const rename = async (chatId: number, title: string): Promise<string | null> => {
        try {
            const saved = await chatApi.rename(storyId, chatId, title);
            setChats((current) =>
                current.map((chat) =>
                    chat.id === chatId ? { ...chat, title: saved.title } : chat,
                ),
            );
            setRenaming(null);
            focusRename(chatId);
            return null;
        } catch (caught) {
            return failure(caught, reportUnreachable);
        }
    };

    const remove = async (chatId: number) => {
        setError(null);
        try {
            await chatApi.remove(storyId, chatId);
            forgetUnsentText(chatId);
            forgetReadingPlace(chatId);
            setChats((current) => current.filter((chat) => chat.id !== chatId));
        } catch (caught) {
            setError(failure(caught, reportUnreachable));
        }
    };

    const archive = async (chat: ChatListItem) => {
        setError(null);
        try {
            await chatApi.archive(storyId, chat.id);
            const at = chats.findIndex((item) => item.id === chat.id);
            setChats((current) => current.filter((item) => item.id !== chat.id));
            setArchivedCount((count) => count + 1);
            setJustArchived({ chat, at });
            // Focus stays near: on Undo, which is where the Chat went.
            requestAnimationFrame(() => undoButton.current?.focus());
        } catch (caught) {
            await failedMove(caught);
        }
    };

    const undoArchive = async () => {
        if (!justArchived) return;
        const { chat, at } = justArchived;
        setError(null);
        try {
            await chatApi.unarchive(storyId, chat.id);
            setChats((current) => [...current.slice(0, at), chat, ...current.slice(at)]);
            setArchivedCount((count) => Math.max(0, count - 1));
            setJustArchived(null);
            requestAnimationFrame(() =>
                list.current?.querySelector<HTMLElement>(`[data-chat-id="${chat.id}"] a`)?.focus(),
            );
        } catch (caught) {
            await failedMove(caught);
        }
    };

    const archivedNotice = justArchived && (
        <p
            role="status"
            className="notice flex flex-wrap items-center gap-x-2"
            data-archived-notice
        >
            <span className="min-w-0 [overflow-wrap:anywhere]">
                Archived “{justArchived.chat.title}”
            </span>
            <button
                ref={undoButton}
                type="button"
                className="button button-quiet button-small"
                onClick={() => void undoArchive()}
            >
                Undo
            </button>
        </p>
    );

    const archivedLink = archivedCount > 0 && (
        <p className="mt-4 mb-0">
            <Link
                href={`/stories/${storyId}/chats/archived`}
                className="text-sm font-semibold"
                data-archived-link
            >
                Archived ({archivedCount})
            </Link>
        </p>
    );

    /** After a delete, focus goes to the Chat that took its place, or the one before it (audit H2). */
    const focusAfter = (chatId: number) => {
        const at = chats.findIndex((chat) => chat.id === chatId);
        const next = chats[at + 1] ?? chats[at - 1];
        return () =>
            (next && list.current?.querySelector<HTMLElement>(`[data-chat-id="${next.id}"] a`)) ||
            list.current?.querySelector<HTMLElement>(`[data-chat-id="${chatId}"] button`) ||
            emptyFocus?.();
    };

    const menuChat = chats.find((chat) => chat.id === menuFor);

    if (chats.length === 0) {
        // Every Chat archived: only the way to them (.scratch/archive-a-chat/spec.md, story 19).
        return (
            <>
                {error && (
                    <p role="alert" className="turn-error">
                        {error}
                    </p>
                )}
                {archivedNotice}
                {archivedCount === 0 && (
                    <p className="muted">No Chats yet. Start one to play this Story.</p>
                )}
                {archivedLink}
            </>
        );
    }

    return (
        <>
            {error && (
                <p role="alert" className="turn-error">
                    {error}
                </p>
            )}
            {archivedNotice}
            <p className="mt-0 mb-3 text-md text-muted" data-chats-intro>
                Each Chat is one playthrough. Open one to keep playing.
            </p>
            <ul ref={list} className="m-0 grid list-none gap-3.5 p-0" aria-label="Chats">
                {chats.map((chat) => (
                    <li
                        key={chat.id}
                        data-chat-id={chat.id}
                        className="relative rounded-lg bg-surface px-4 py-3"
                    >
                        {renaming === chat.id ? (
                            <RenameForm
                                title={chat.title}
                                onSave={(title) => rename(chat.id, title)}
                                onCancel={() => {
                                    setRenaming(null);
                                    focusRename(chat.id);
                                }}
                            />
                        ) : (
                            // The whole card above the buttons opens the Chat, and says so with a › (docs/ui-audit-2026-11-13.md, M1).
                            <Link
                                href={`/stories/${storyId}/chats/${chat.id}`}
                                className="-mx-2 grid gap-1 rounded-md py-1.5 pr-12 pl-2 text-text no-underline press active:bg-surface-raised"
                            >
                                <span className="flex items-start justify-between gap-3">
                                    <span className="font-semibold">{chat.title}</span>
                                    <ChevronRightIcon
                                        size={20}
                                        className="mt-0.5 shrink-0 text-muted"
                                    />
                                </span>
                                {chat.branchedFrom && (
                                    <span className="flex items-center gap-1 text-sm text-muted italic">
                                        <BranchIcon size={14} />
                                        Branched from {chat.branchedFrom.title}
                                    </span>
                                )}
                                <span className="text-xs font-bold tracking-wide text-accent">
                                    {chat.sceneName ?? 'Free play'}
                                </span>
                                {chat.ending && (
                                    <span
                                        className="flex items-center gap-1 text-sm text-text"
                                        data-chat-ending
                                    >
                                        <EndingIcon size={14} className="shrink-0 text-accent" />
                                        Ending: {chat.ending.name}
                                    </span>
                                )}
                                {chat.latestLine && (
                                    <span className="line-clamp-2 text-md text-text">
                                        {chat.latestLine}
                                    </span>
                                )}
                                <span className="text-sm text-muted">
                                    Started {formatWhen(chat.createdAt)} · Last played{' '}
                                    {formatWhen(chat.lastPlayedAt)}
                                </span>
                            </Link>
                        )}
                        {renaming !== chat.id && (
                            <button
                                type="button"
                                data-chat-more
                                className="bare-button press absolute top-1.5 right-1.5 grid size-11 place-items-center rounded-full text-muted"
                                aria-label={`Chat actions for ${chat.title}`}
                                aria-haspopup="dialog"
                                onClick={() => setMenuFor(chat.id)}
                            >
                                <MoreIcon size={20} />
                            </button>
                        )}
                    </li>
                ))}
            </ul>
            {archivedLink}
            {menuChat && (
                <Sheet label="Chat actions" title={menuChat.title} onClose={() => setMenuFor(null)}>
                    <div className="grid pb-2" data-chat-menu>
                        <button
                            type="button"
                            data-rename
                            className="button button-quiet min-h-12 w-full justify-start"
                            aria-label={`Rename ${menuChat.title}`}
                            onClick={() => {
                                setMenuFor(null);
                                setRenaming(menuChat.id);
                            }}
                        >
                            Rename
                        </button>
                        <button
                            type="button"
                            className="button button-quiet min-h-12 w-full justify-start"
                            aria-label={`Archive ${menuChat.title}`}
                            onClick={() => {
                                setMenuFor(null);
                                void archive(menuChat);
                            }}
                        >
                            Archive
                        </button>
                        <ConfirmButton
                            label="Delete"
                            ariaLabel={`Delete ${menuChat.title}`}
                            className="min-h-12 w-full justify-start text-danger"
                            question={`Delete "${menuChat.title}" and everything in it?`}
                            confirmLabel="Delete"
                            onConfirm={async () => {
                                await remove(menuChat.id);
                                setMenuFor(null);
                            }}
                            focusAfter={focusAfter(menuChat.id)}
                        />
                    </div>
                </Sheet>
            )}
        </>
    );
}
