'use client';

import { useRouter } from 'next/navigation';
import { ChangeEvent, useEffect, useRef, useState } from 'react';

import { announce } from '@/components/announcer';
import { CardImport } from '@/components/home/card-import';
import { TextCreditBand } from '@/components/low-credit';
import { ApiUnreachableError } from '@/lib/api';
import { whenBack } from '@/lib/connection';
import { CARD_FILE_TYPES, FROM_CARD_PARAM } from '@/lib/character-card';
import { storyApi } from '@/lib/story';

type NewStoryState =
    | { kind: 'open' }
    | { kind: 'drafting' }
    | { kind: 'blank' }
    /** A Character card is picked: the form shows the import form instead of the idea. */
    | { kind: 'card'; file: File }
    | { kind: 'error'; message: string };

/** A quiet choice with its one-line explanation inside the button, left aligned. */
const CHOICE = 'button button-quiet w-full flex-col! items-start! gap-0.5 rounded-xl! text-left';

/**
 * The New Story form, moved from Home to the Make page (brief home-make-me, section 6) with the
 * behaviour it had: Draft from idea, Start blank, a Character card; Cancel stops waiting while one
 * is under way; a Story made after Cancel still shows up in the list (`onMadeAfterCancel`).
 */
export function NewStoryForm({ onMadeAfterCancel }: { onMadeAfterCancel(): void }) {
    const router = useRouter();
    const [state, setState] = useState<NewStoryState>({ kind: 'open' });
    const [idea, setIdea] = useState('');
    const cardInput = useRef<HTMLInputElement>(null);
    const ideaInput = useRef<HTMLTextAreaElement>(null);
    /** Bumped by Cancel, so a write still on its way when it was cancelled doesn't open its Story. */
    const attempt = useRef(0);

    // The Idea takes focus on a desktop only: on a phone the keyboard would cover the buttons.
    useEffect(() => {
        if (window.matchMedia('(min-width: 1024px)').matches) ideaInput.current?.focus();
    }, []);

    const run = async (create: () => Promise<{ id: number }>, busy: NewStoryState) => {
        const mine = ++attempt.current;
        setState(busy);
        try {
            const story = await create();
            if (mine !== attempt.current) onMadeAfterCancel();
            else router.push(`/stories/${story.id}`);
        } catch (error) {
            if (mine !== attempt.current) return;
            if (error instanceof ApiUnreachableError) {
                // Made all the same, it is in the list under this form.
                await whenBack();
                onMadeAfterCancel();
                setState({ kind: 'error', message: 'The connection dropped. If the Story was made, it is under Your stories.' });
            } else setState({ kind: 'error', message: error instanceof Error ? error.message : 'Something went wrong.' });
        }
    };
    /** Draft from idea (spec: "Story drafting"): one call, the Story opens once it is saved. */
    const draft = () => void run(() => storyApi.draft(idea), { kind: 'drafting' });
    /** The blank path from ticket 21, kept beside drafting. */
    const startBlank = () => void run(() => storyApi.create(), { kind: 'blank' });

    /** Cancel works at every step (audit M37): a draft still being written is left to finish on its own. */
    const cancel = () => {
        if (state.kind === 'drafting' || state.kind === 'blank') {
            announce('Stopped waiting. If the Story is made after all, it shows up in your Stories.');
        }
        attempt.current++;
        setState({ kind: 'open' });
        // The form is where it was; put the cursor back in the Idea.
        setTimeout(() => ideaInput.current?.focus(), 0);
    };

    /** From a Character card (spec: "Character cards"): the phone's file picker, then the import form. */
    const chooseCard = () => {
        if (cardInput.current) cardInput.current.value = '';
        cardInput.current?.click();
    };
    const cardPicked = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) setState({ kind: 'card', file });
    };

    const busy = state.kind === 'drafting' || state.kind === 'blank';
    const noIdea = idea.trim() === '';

    return (
        <section className="card mb-5" aria-label="New Story">
            <h2>New Story</h2>
            <input
                ref={cardInput}
                className="sr-only"
                type="file"
                accept={CARD_FILE_TYPES}
                aria-label="Character card file"
                tabIndex={-1}
                onChange={cardPicked}
            />
            {state.kind === 'card' ? (
                <CardImport
                    key={`${state.file.name}-${state.file.size}-${state.file.lastModified}`}
                    file={state.file}
                    onImported={(story) => router.push(`/stories/${story.id}?${FROM_CARD_PARAM}=1`)}
                    onChooseAnother={chooseCard}
                    onCancel={cancel}
                    onMadeAfterCancel={onMadeAfterCancel}
                />
            ) : (
                <>
                    <div className="field">
                        <label htmlFor="new-story-idea">Idea</label>
                        <textarea
                            ref={ideaInput}
                            id="new-story-idea"
                            rows={5}
                            value={idea}
                            readOnly={busy}
                            placeholder="A line or a page: who, where, what is about to happen…"
                            aria-describedby="new-story-idea-hint"
                            onChange={(event) => setIdea(event.target.value)}
                        />
                        <p id="new-story-idea-hint" className="hint">
                            The AI drafts the whole Story from this: Setting, Opening, Style, your Role and the Characters. It uses a
                            little credit, like one reply. You can change every field afterwards.
                        </p>
                    </div>
                    {state.kind === 'error' && (
                        <p role="alert" className="field-error">
                            <span>Couldn&apos;t draft the Story: {state.message}</span>{' '}
                            <button type="button" className="button button-quiet button-small" onClick={draft}>
                                Retry
                            </button>
                        </p>
                    )}
                    {state.kind === 'drafting' && (
                        <p className="muted" role="status">
                            Drafting… this takes a little while.
                        </p>
                    )}
                    <TextCreditBand className="mb-3" />
                    <button
                        type="button"
                        className="button w-full"
                        onClick={draft}
                        disabled={busy || noIdea}
                        aria-busy={state.kind === 'drafting' || undefined}
                        aria-describedby={noIdea && !busy ? 'draft-needs-idea' : undefined}
                    >
                        {state.kind === 'drafting' ? 'Drafting…' : 'Draft from idea'}
                    </button>
                    {noIdea && !busy && (
                        <p id="draft-needs-idea" className="muted mt-2 mb-0 text-md">
                            Write your idea first.
                        </p>
                    )}
                    <div className="my-4 flex items-center gap-3 text-md text-muted" aria-hidden="true">
                        <span className="h-px flex-1 bg-line" />
                        or
                        <span className="h-px flex-1 bg-line" />
                    </div>
                    <div className="flex flex-col gap-2">
                        <button
                            type="button"
                            className={CHOICE}
                            onClick={startBlank}
                            disabled={busy}
                            aria-busy={state.kind === 'blank' || undefined}
                        >
                            {state.kind === 'blank' ? 'Creating…' : 'Start blank'}
                            <span className="text-md font-normal text-muted">Fill in every part yourself. No AI call.</span>
                        </button>
                        <button type="button" className={CHOICE} onClick={chooseCard} disabled={busy}>
                            From a Character card
                            <span className="text-md font-normal text-muted">
                                Use a card file from another roleplay app. It makes a new Story.
                            </span>
                        </button>
                        {busy && (
                            <button
                                type="button"
                                className="button button-quiet w-full"
                                aria-describedby={state.kind === 'drafting' ? 'cancel-draft-note' : undefined}
                                onClick={cancel}
                            >
                                Cancel
                            </button>
                        )}
                    </div>
                    {/* The draft is already paid for, so Cancel stops waiting and lets it finish (audit M37). */}
                    {state.kind === 'drafting' && (
                        <p id="cancel-draft-note" className="hint mb-0">
                            Cancel stops waiting. A draft already under way still finishes and appears in your Stories.
                        </p>
                    )}
                </>
            )}
        </section>
    );
}
