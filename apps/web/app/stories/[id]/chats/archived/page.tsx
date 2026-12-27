'use client';

import Link from 'next/link';
import { use, useState } from 'react';

import { useApiQuery, useConnection } from '@/components/connection';
import { ArrowLeftIcon, ChevronRightIcon, EndingIcon } from '@/components/icons';
import { ErrorState, Loading } from '@/components/query-state';
import { failure } from '@/components/chat/chat-list';
import { ApiError, ApiUnreachableError } from '@/lib/api';
import { ArchivedChatsResponse, chatApi, formatWhen } from '@/lib/chat';
import { Story, storyTitle } from '@/lib/story';

/**
 * A Story's archived Chats (.scratch/archive-a-chat/spec.md), newest archived first: each opens to be
 * read, and Unarchive puts it back in the Chat list.
 */
export default function ArchivedChatsPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const storyId = Number(id);
    const { reportUnreachable, showStored } = useConnection();
    const story = useApiQuery<Story>(`/stories/${id}`);
    const archived = useApiQuery<ArchivedChatsResponse>(`/stories/${id}/chats/archived`);
    /** The Chats unarchived from this page, gone from it. */
    const [unarchived, setUnarchived] = useState<number[]>([]);
    const [error, setError] = useState<string | null>(null);

    if (story.status === 'loading' || archived.status === 'loading') {
        return (
            <main>
                <Loading label="Loading the archived Chats…" />
            </main>
        );
    }
    if (story.status === 'error' || archived.status === 'error') {
        const failed =
            story.status === 'error' ? story.error : (archived as { error: ApiError }).error;
        return (
            <main>
                <ErrorState
                    error={failed}
                    title="Couldn't load the archived Chats."
                    onRetry={() => {
                        if (story.status === 'error') story.retry();
                        if (archived.status === 'error') archived.retry();
                    }}
                />
                <Link href={`/stories/${storyId}/chats`} className="inline-flex min-h-11 items-center">
                    Back to the Chats
                </Link>
            </main>
        );
    }

    const unarchive = async (chatId: number) => {
        setError(null);
        try {
            await chatApi.unarchive(storyId, chatId);
            setUnarchived((current) => [...current, chatId]);
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) await showStored(async () => archived.retry());
            else setError(failure(caught, reportUnreachable));
        }
    };

    const chats = archived.data.chats.filter((chat) => !unarchived.includes(chat.id));
    return (
        <main>
            <nav className="breadcrumbs" aria-label="Breadcrumb">
                <Link href={`/stories/${storyId}/chats`}>
                    <ArrowLeftIcon size={18} />
                    {storyTitle(story.data)}
                </Link>
            </nav>
            <div className="page-header">
                <h1>Archived Chats</h1>
            </div>
            {error && (
                <p role="alert" className="turn-error">
                    {error}
                </p>
            )}
            {unarchived.length > 0 && (
                <p role="status" className="notice">
                    {unarchived.length === 1
                        ? 'Back in the Chat list.'
                        : `${unarchived.length} Chats are back in the Chat list.`}
                </p>
            )}
            {chats.length === 0 ? (
                <>
                    <p className="muted mb-1">No archived Chats.</p>
                    <p className="mt-0 text-md text-muted">
                        Archive a Chat from its menu to keep it out of the list. You can bring it
                        back any time.
                    </p>
                </>
            ) : (
                <ul className="m-0 grid list-none gap-3.5 p-0" aria-label="Archived Chats">
                    {chats.map((chat) => (
                        <li
                            key={chat.id}
                            data-chat-id={chat.id}
                            className="rounded-lg bg-surface px-4 pt-3 pb-4"
                        >
                            <Link
                                href={`/stories/${storyId}/chats/${chat.id}`}
                                className="-mx-2 grid gap-1 rounded-md px-2 pt-1.5 pb-3 text-text no-underline press active:bg-surface-raised"
                            >
                                <span className="flex items-start justify-between gap-3">
                                    <span className="font-semibold">{chat.title}</span>
                                    <ChevronRightIcon
                                        size={20}
                                        className="mt-0.5 shrink-0 text-muted"
                                    />
                                </span>
                                {chat.ending && (
                                    <span className="flex items-center gap-1 text-sm text-text">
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
                                    Last played {formatWhen(chat.lastPlayedAt)}
                                    {chat.archivedAt &&
                                        ` · Archived ${formatWhen(chat.archivedAt)}`}
                                </span>
                            </Link>
                            <div className="toolbar">
                                <button
                                    type="button"
                                    className="button button-quiet"
                                    onClick={() => void unarchive(chat.id)}
                                    aria-label={`Unarchive ${chat.title}`}
                                >
                                    Unarchive
                                </button>
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </main>
    );
}
