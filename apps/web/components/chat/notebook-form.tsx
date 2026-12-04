'use client';

import { useEffect } from 'react';

import { TEXT_BOX } from '@/components/chat/chat-classes';
import { Autosave } from '@/components/story-editor/autosave';
import { SaveStatus } from '@/components/story-editor/save-status';

/** The API's cap on the Player's notebook (.scratch/players-notebook/spec.md). */
export const NOTEBOOK_MAX = 8_000;
/** The counter shows from here on, so a long notebook is told before it fills up. */
const COUNT_FROM = 7_000;

/** The Chat menu row's quiet line: only whether there are notes, never their words. */
export function notebookSummary(notebook: string): string {
    return notebook.trim() === '' ? 'Empty: notes only you read' : 'Has notes';
}

/**
 * The Player's notebook in place of the menu's rows (.scratch/players-notebook/spec.md): the
 * user's private notes for this Chat, which no prompt ever reads. It saves itself a moment after
 * typing stops, through the top bar's autosave, and at once when the sheet closes. A counter
 * shows near the API's cap; past it nothing is cut, but it says so plainly and waits to save
 * until the notes are short enough.
 */
export function NotebookForm({ value, autosave, onChange }: { value: string; autosave: Autosave; onChange(text: string): void }) {
    // Closing the sheet sends what is waiting at once.
    const { flush } = autosave;
    useEffect(() => () => void flush(), [flush]);
    const over = value.length - NOTEBOOK_MAX;
    return (
        <div className="grid gap-3 px-1 pb-1">
            <div className="flex items-center justify-between gap-2">
                <h2 className="m-0 text-lg">Notebook</h2>
                <SaveStatus state={autosave.state} />
            </div>
            <p className="-mt-1 mb-0 text-md text-muted">The AI never reads this.</p>
            <textarea
                className={`${TEXT_BOX} min-h-40 resize-y leading-[1.4]`}
                aria-label="Player's notebook"
                aria-describedby={value.length >= COUNT_FROM ? 'notebook-count' : undefined}
                aria-invalid={over > 0}
                placeholder={'Theories, plans, things to remember.\nOnly you read them.'}
                value={value}
                autoFocus
                rows={8}
                onChange={(event) => onChange(event.target.value)}
            />
            {value.length >= COUNT_FROM && (
                <span id="notebook-count" className="-mt-2 justify-self-end text-sm text-muted tabular-nums" role="status">
                    {value.length.toLocaleString('en-US')} / {NOTEBOOK_MAX.toLocaleString('en-US')}
                </span>
            )}
            {over > 0 && (
                <p className="turn-error m-0 text-md" role="alert">
                    {over.toLocaleString('en-US')} characters over the limit. Nothing is saved until it is shorter.
                </p>
            )}
        </div>
    );
}
