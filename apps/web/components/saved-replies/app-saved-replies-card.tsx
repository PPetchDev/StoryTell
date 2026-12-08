'use client';

import { useState } from 'react';

import { useApiQuery } from '@/components/connection';
import { ErrorState, Loading } from '@/components/query-state';
import type { Autosave } from '@/components/story-editor/autosave';
import { appSavedReplies, SavedReplyList as SavedReplyListAnswer } from '@/lib/saved-replies';
import { SettingsCard } from '@/components/settings/settings-card';
import { SavedReplyList } from './saved-reply-list';

/** Settings' "Saved replies" card: the lines for every Story (.scratch/saved-replies-and-replace-rules/spec.md). */
export function AppSavedRepliesCard({ autosave }: { autosave: Autosave }) {
    const lines = useApiQuery<SavedReplyListAnswer>('/saved-replies');
    const [count, setCount] = useState<number | null>(null);
    return (
        <SettingsCard foldKey="settings:saved-replies" title="Saved replies" ariaLabel="Saved replies" summary={count === null ? undefined : count === 0 ? 'None yet' : `${count} saved`}>
            <p className="muted">
                Lines you send often, for every Story. Tap one in the composer&apos;s Saved replies tray to put it in the box;{' '}
                <code>{'{user}'}</code> becomes the name you wear in that Chat.
            </p>
            {lines.status === 'loading' && <Loading label="Loading Saved replies…" lines={2} />}
            {lines.status === 'error' && <ErrorState title="Couldn't load the Saved replies." error={lines.error} onRetry={lines.retry} />}
            {lines.status === 'ready' && (
                <SavedReplyList initial={lines.data.savedReplies} store={appSavedReplies} autosave={autosave} saveKey="savedReplies.app" onCount={setCount} />
            )}
        </SettingsCard>
    );
}
