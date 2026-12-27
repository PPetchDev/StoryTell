'use client';

import { ReactNode, useRef, useState } from 'react';

import { useConnection } from '@/components/connection';
import { ApiError, ApiUnreachableError } from '@/lib/api';
import { useFadeBelow } from '@/lib/scroll-fade';
import { appSavedReplies, SavedReply, storySavedReplies, TraySavedReply } from '@/lib/saved-replies';

import { LABEL_CAPS } from '@/components/chat/chat-classes';

/** A Saved reply: two lines of its text at most, 44px or more to tap (audit M34). */
const LINE = [
    'bare-button line-clamp-2 min-h-11 w-full overflow-hidden',
    'rounded-[10px] border-[1.5px] border-field-line bg-surface px-3 py-2.5',
    'text-left font-story text-base leading-snug text-text [overflow-wrap:anywhere]',
    'cursor-pointer press focus-ring active:bg-surface-raised',
    'disabled:cursor-not-allowed disabled:text-muted',
].join(' ');

/** Whose lines the tray shows: this Story's, then the app-wide ones (.scratch/saved-replies-and-replace-rules/spec.md). */
const GROUPS = [
    { scope: 'story', heading: 'This Story' },
    { scope: 'app', heading: 'All Stories' },
] as const;

interface SavedRepliesTrayProps {
    /** Its heading, with the way to close it. */
    head: ReactNode;
    storyId: number;
    lines: TraySavedReply[];
    /** The box's text, which "Save this draft" keeps as it is. */
    draft: string;
    /** Nothing may change the box now (a turn is written, or ✍️ waits). */
    locked: boolean;
    onPick(text: string): void;
    /** A scope's new list, after "Save this draft". */
    onSaved(scope: TraySavedReply['scope'], lines: SavedReply[]): void;
}

/**
 * The composer's Saved replies tray, a panel (spec: "Composer"). A tap on a line only fills the
 * box; nothing here sends. "Save this draft" keeps the box's text for this Story or for all.
 */
export function SavedRepliesTray({ head, storyId, lines, draft, locked, onPick, onSaved }: SavedRepliesTrayProps) {
    const { showStored } = useConnection();
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const empty = draft.trim() === '';
    const scroller = useRef<HTMLDivElement>(null);
    const fade = useFadeBelow(scroller);

    const save = async (scope: TraySavedReply['scope']) => {
        const store = scope === 'story' ? storySavedReplies(storyId) : appSavedReplies;
        setSaving(true);
        setError(null);
        try {
            const saved = await store.add(draft);
            onSaved(scope, saved);
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) await showStored(async () => onSaved(scope, await store.read()));
            else setError(caught instanceof ApiError ? caught.message : 'Something went wrong.');
        } finally {
            setSaving(false);
        }
    };

    return (
        // At most 40% of the screen: the lines scroll, their heading and Hide stay.
        <section className="mb-2 flex max-h-[40dvh] flex-col" aria-label="Saved replies">
            {head}
            <div ref={scroller} className={`min-h-0 overflow-y-auto overscroll-contain ${fade}`}>
            {lines.length === 0 && (
                <p className="mt-0 mb-2 text-md text-muted">
                    No saved replies yet. Save a draft here, or add them in Settings or the Story editor&apos;s Style tab.
                </p>
            )}
            {GROUPS.map(({ scope, heading }) => {
                const group = lines.filter((line) => line.scope === scope);
                if (group.length === 0) return null;
                return (
                    <div key={scope} role="group" aria-label={heading}>
                        {/* h3 under the tray's h2, which sits under the page's h1, the Chat's title (audit M12). */}
                        <h3 className={`mt-0 mb-1 ${LABEL_CAPS}`}>{heading}</h3>
                        <ul className="m-0 mb-2 flex list-none flex-col gap-2 p-0">
                            {group.map((line) => (
                                <li key={line.id}>
                                    <button
                                        type="button"
                                        className={LINE}
                                        disabled={locked}
                                        // Keep the box's focus and caret: a tap on a button would otherwise take them.
                                        onPointerDown={(event) => event.preventDefault()}
                                        onClick={() => onPick(line.text)}
                                    >
                                        {line.text}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                );
            })}
            <div className="flex flex-wrap items-center gap-2 text-md text-muted" role="group" aria-label="Save this draft">
                <span className="mr-auto">Save this draft</span>
                <button
                    type="button"
                    className="button button-quiet button-small min-h-11"
                    disabled={empty || saving || locked}
                    onClick={() => void save('story')}
                >
                    For this Story
                </button>
                <button
                    type="button"
                    className="button button-quiet button-small min-h-11"
                    disabled={empty || saving || locked}
                    onClick={() => void save('app')}
                >
                    For all Stories
                </button>
            </div>
            {error && (
                <p role="alert" className="turn-error">
                    {error}
                </p>
            )}
            </div>
        </section>
    );
}
