'use client';

import { FormEvent, useState } from 'react';

import { TEXT_BOX } from '@/components/chat/chat-classes';
import { NotMetYet } from '@/components/chat/not-met-yet';
import { useApiQuery } from '@/components/connection';
import { CharacterPortrait } from '@/components/portrait/character-portrait';
import { Cast, characterColour, Portraits } from '@/lib/character-colour';
import { Chat } from '@/lib/chat';
import { PersonaList } from '@/lib/persona';

/** A form that is a page of the door (Rename, Author's note, Who's in this Chat): the sheet's head names it. */
const SHEET_FORM = 'grid gap-3 pb-1';
const SHEET_HINT = 'm-0 text-md text-muted';

/**
 * The worn identity (spec: stories 44–45): the Story's Role or any Persona, swappable at any
 * time. The next User Message is written as it; earlier ones keep the name they were sent under.
 * The door stays open after a swap, so arrowing through the list by keyboard never closes it.
 */
export function IdentitySwap({
    chat,
    disabled,
    onSwap,
}: {
    chat: Chat;
    disabled: boolean;
    onSwap(personaId: number | null): void;
}) {
    const personas = useApiQuery<PersonaList>('/personas');
    const options =
        personas.status === 'ready'
            ? personas.data.personas.map(({ id, name }) => ({ id, name }))
            : [];
    // The worn Persona stays selectable while the list loads.
    if (chat.personaId !== null && !options.some((option) => option.id === chat.personaId)) {
        options.unshift({ id: chat.personaId, name: chat.identityName });
    }
    return (
        // The row holds a picker, so the row itself is not a tap target.
        <label className="flex w-full flex-col items-start py-2.5 text-text">
            <span className="font-semibold">Playing as</span>
            {/* 44px tall, its edge 3:1 (audit M34, H14). */}
            <select
                className="mt-1.5 min-h-11 w-full rounded-[10px] border-[1.5px] border-field-line bg-surface px-2.5 py-2 font-[inherit] text-text focus-ring"
                value={chat.personaId ?? ''}
                disabled={disabled}
                onChange={(event) =>
                    onSwap(event.target.value === '' ? null : Number(event.target.value))
                }
            >
                <option value="">{chat.roleName} (Role)</option>
                {options.map((option) => (
                    <option key={option.id} value={option.id}>
                        {option.name}
                    </option>
                ))}
            </select>
        </label>
    );
}

/** Rename, as a page of the door; the sheet stays open, so the box can take focus at once. */
export function RenameForm({ title, onSave }: { title: string; onSave(title: string): void }) {
    const [value, setValue] = useState(title);
    const save = (event: FormEvent) => {
        event.preventDefault();
        if (value.trim() !== '') onSave(value.trim());
    };
    return (
        <form className={SHEET_FORM} onSubmit={save}>
            <input
                type="text"
                className={TEXT_BOX}
                aria-label="Chat title"
                value={value}
                autoFocus
                maxLength={200}
                onChange={(event) => setValue(event.target.value)}
            />
            <button type="submit" className="button w-full" disabled={value.trim() === ''}>
                Save
            </button>
        </form>
    );
}

/** The API's cap on an Author's note (.scratch/authors-note/spec.md): about 250 tokens. */
const AUTHORS_NOTE_MAX = 1_000;

/** The row's quiet line: the note's first line (the row cuts it to fit), or how to start one. */
export function noteSummary(note: string): string {
    const first = note.trim().split('\n')[0]?.trim() ?? '';
    return first === '' ? 'None: steer this Chat in your own words' : first;
}

/**
 * The Author's note, as a page of the door, like Rename (.scratch/authors-note/spec.md):
 * the user's own direction for this Chat. The box stops at the API's cap, so a longer paste
 * is cut there and Save never sends more than it accepts.
 */
export function AuthorsNoteForm({
    note,
    onSave,
    onCancel,
}: {
    note: string;
    onSave(text: string): void;
    onCancel(): void;
}) {
    const [value, setValue] = useState(note);
    const save = (event: FormEvent) => {
        event.preventDefault();
        onSave(value);
    };
    return (
        <form className={SHEET_FORM} onSubmit={save}>
            <p className={SHEET_HINT}>Your direction for this Chat. The Narrator reads it every turn.</p>
            <textarea
                className={`${TEXT_BOX} min-h-28 resize-y leading-[1.4]`}
                aria-label="Author's note"
                aria-describedby="authors-note-count"
                placeholder={'Keep it a slow burn.\nIt rains all day.'}
                value={value}
                autoFocus
                rows={5}
                maxLength={AUTHORS_NOTE_MAX}
                onChange={(event) => setValue(event.target.value)}
            />
            <span id="authors-note-count" className="-mt-2 justify-self-end text-sm text-muted tabular-nums">
                {value.length.toLocaleString('en-US')} / {AUTHORS_NOTE_MAX.toLocaleString('en-US')}
            </span>
            <button type="submit" className="button w-full">
                Save
            </button>
            <div className="grid grid-cols-2 gap-2">
                <button type="button" className="button button-quiet" disabled={note === ''} onClick={() => onSave('')}>
                    Clear
                </button>
                <button type="button" className="button button-quiet" onClick={onCancel}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

/** Names in a sentence: "Mira", "Mira and Kai", "Mira, Kai and Oren". */
function nameList(names: string[]): string {
    return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The row's quiet line (.scratch/speaker-controls/spec.md): "Everyone is in", or who is sitting out. */
export function sittingOutSummary(names: string[]): string {
    if (names.length === 0) return 'Everyone is in';
    return `${nameList(names)} ${names.length === 1 ? 'is' : 'are'} sitting out`;
}

/** A pill that says On, In the story, or the like: the accent fill while on. */
const PILL_ON = 'border-accent-fill bg-accent-fill text-accent-text';
const PILL_OFF = 'border-field-line text-muted';

/**
 * "Who's in this Chat", as a page of the door (.scratch/speaker-controls/spec.md): every
 * Character with their Portrait, name and a switch between "In the story" and "Sitting out".
 * Each switch saves the whole set at once, as a write; the sheet stays open, so several can be
 * switched in a row, and the switches wait while a turn or a write is in flight.
 */
export function WhosInForm({
    chat,
    cast,
    characters,
    unmet,
    portraits,
    busy,
    error,
    onSave,
}: {
    chat: Chat;
    cast: Cast;
    characters: readonly { id: number; name: string }[];
    unmet: boolean;
    portraits: Portraits;
    busy: boolean;
    error: string | null;
    onSave(characterIds: number[]): void;
}) {
    const toggle = (characterId: number) => {
        const out = chat.sittingOut.includes(characterId);
        onSave(out ? chat.sittingOut.filter((id) => id !== characterId) : [...chat.sittingOut, characterId]);
    };
    return (
        <div className={SHEET_FORM}>
            <p className={SHEET_HINT}>Tap a name to bring someone in or send them away. Someone sitting out takes no part in the story until you bring them back.</p>
            <ul className="m-0 grid list-none gap-1 p-0" aria-busy={busy}>
                {characters.map((character) => {
                    const inStory = !chat.sittingOut.includes(character.id);
                    const nameId = `who-${character.id}`;
                    const switchId = `who-${character.id}-switch`;
                    return (
                        <li key={character.id} className="flex min-h-12 items-center gap-3">
                            <CharacterPortrait
                                name={character.name}
                                colour={characterColour(character.id, cast)}
                                portrait={portraits[character.id]}
                                ring
                                className="size-10 shrink-0 text-base"
                            />
                            <span id={nameId} className="min-w-0 flex-1 truncate font-semibold" title={character.name}>
                                {character.name}
                            </span>
                            <button
                                id={switchId}
                                type="button"
                                role="switch"
                                aria-checked={inStory}
                                // The name, then the words on the switch (audit L10: what is seen is in what is said).
                                aria-labelledby={`${nameId} ${switchId}`}
                                className={`bare-button min-h-11 min-w-30 shrink-0 cursor-pointer rounded-full border px-3 py-2 text-md font-semibold press focus-ring disabled:cursor-not-allowed disabled:opacity-55 ${inStory ? `${PILL_ON} before:content-['✓_']` : PILL_OFF}`}
                                disabled={busy}
                                onClick={() => toggle(character.id)}
                            >
                                {/* A mark besides the colour, so on and off differ without it (page 8). */}
                                {inStory ? 'In the story' : 'Sitting out'}
                            </button>
                        </li>
                    );
                })}
                {/* The rest stay a surprise; "Show the whole cast" lets one sit out (.scratch/hide-characters-not-met/spec.md). */}
                {unmet && <NotMetYet as="li" className="flex min-h-12 items-center" />}
            </ul>
            {error && (
                <p role="alert" className="turn-error">
                    {error}
                </p>
            )}
        </div>
    );
}
