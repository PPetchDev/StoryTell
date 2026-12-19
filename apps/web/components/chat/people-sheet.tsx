'use client';

import { FormEvent, KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { TEXT_BOX } from '@/components/chat/chat-classes';
import { Sheet } from '@/components/sheet/sheet';
import { ChatPerson, PEOPLE_MAX, PERSON_NAME_MAX, PERSON_WHO_MAX, PersonChange } from '@/lib/chat';

interface PeopleSheetProps {
    /** The Chat's people met, in the order first recorded. */
    people: readonly ChatPerson[];
    /** Sets or deletes the user's own person. Answers an error to show, or null once saved. */
    onSave(change: PersonChange): Promise<string | null>;
    onClose(): void;
}

/**
 * The People met sheet (.scratch/people-met/spec.md): the named people this Chat's story made up,
 * who are not in the cast, each with one line on who they are. The Narrator keeps to their names
 * and roles. The Judge adds one the first time the story names them and changes the line when the
 * story changes who they are; here the user adds, corrects or deletes one, and no Again or edit of
 * a reply takes that away.
 */
export function PeopleSheet({ people, onSave, onClose }: PeopleSheetProps) {
    // One person open for editing at a time, by their name.
    const [editing, setEditing] = useState<string | null>(null);
    return (
        <Sheet label="People met" onClose={onClose}>
            <div className="grid gap-3 px-1 pb-1" data-people-sheet>
                <h2 className="m-0 text-lg">People met</h2>
                <p className="-mt-1 mb-0 text-md text-muted">
                    The named people this Chat's story made up, who are not in the cast, with one line on who they are. The Narrator keeps to their
                    names and roles. They are added as the story names them; you can fix them here.
                </p>
                {people.length === 0 ? (
                    <p className="m-0 text-md text-muted">No one yet. People are added as the story names them, or you can add one below.</p>
                ) : (
                    <ul className="m-0 grid list-none gap-2 p-0" aria-label="People met">
                        {people.map((person) => (
                            <PersonRow
                                key={person.name}
                                person={person}
                                editing={editing === person.name}
                                onEdit={(on) => setEditing(on ? person.name : null)}
                                onSave={onSave}
                            />
                        ))}
                    </ul>
                )}
                {people.length < PEOPLE_MAX ? (
                    <AddPerson onSave={onSave} />
                ) : (
                    <p className="m-0 text-md text-muted">A Chat keeps at most {PEOPLE_MAX} people met. Delete one to add another.</p>
                )}
            </div>
        </Sheet>
    );
}

/** Escape leaves a form, not the sheet: React listens on the document, as the sheet does, and was added first. */
function leaveOnEscape(event: KeyboardEvent, leave: () => void) {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    leave();
}

function PersonRow({
    person,
    editing,
    onEdit,
    onSave,
}: {
    person: ChatPerson;
    editing: boolean;
    onEdit(on: boolean): void;
    onSave(change: PersonChange): Promise<string | null>;
}) {
    const id = useId();
    const [name, setName] = useState(person.name);
    const [who, setWho] = useState(person.who);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const editButton = useRef<HTMLButtonElement>(null);
    const wasEditing = useRef(false);
    // Closing the form gives focus back to its Edit button.
    useEffect(() => {
        if (wasEditing.current && !editing) editButton.current?.focus();
        wasEditing.current = editing;
    }, [editing]);

    const start = () => {
        setName(person.name);
        setWho(person.who);
        setError(null);
        onEdit(true);
    };
    const save = async (change: PersonChange) => {
        setSaving(true);
        setError(null);
        const failed = await onSave(change);
        setSaving(false);
        if (failed === null) onEdit(false);
        else setError(failed);
    };
    const ready = name.trim() !== '';

    if (!editing) {
        return (
            <li className="flex items-start gap-2 rounded-lg bg-surface-raised px-3.5 py-2.5" data-person>
                <div className="min-w-0 flex-1">
                    <p className="m-0 font-semibold leading-normal [overflow-wrap:anywhere]">{person.name}</p>
                    {person.who && <p className="m-0 text-md [overflow-wrap:anywhere]">{person.who}</p>}
                    {person.byUser && <p className="m-0 text-xs text-muted">You set this</p>}
                </div>
                <button ref={editButton} type="button" className="button button-quiet button-small shrink-0" aria-label={`Edit ${person.name}`} onClick={start}>
                    Edit
                </button>
            </li>
        );
    }

    return (
        <li className="rounded-lg bg-surface-raised px-3.5 py-3" data-person>
            <form
                className="grid gap-2"
                aria-label={`Edit ${person.name}`}
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!ready) return;
                    void save({ name: name.trim(), who: who.trim() });
                }}
                onKeyDown={(event) => leaveOnEscape(event, () => onEdit(false))}
            >
                <label htmlFor={`${id}-name`} className="grid gap-1 text-sm text-muted">
                    Name
                    <input
                        id={`${id}-name`}
                        type="text"
                        className={TEXT_BOX}
                        value={name}
                        maxLength={PERSON_NAME_MAX}
                        enterKeyHint="next"
                        autoFocus
                        onChange={(event) => setName(event.target.value)}
                    />
                </label>
                <label htmlFor={`${id}-who`} className="grid gap-1 text-sm text-muted">
                    Who they are
                    <input
                        id={`${id}-who`}
                        type="text"
                        className={TEXT_BOX}
                        value={who}
                        maxLength={PERSON_WHO_MAX}
                        enterKeyHint="done"
                        onChange={(event) => setWho(event.target.value)}
                    />
                </label>
                {error && (
                    <p className="turn-error m-0 text-md" role="alert">
                        {error}
                    </p>
                )}
                <button type="submit" className="button w-full" disabled={saving || !ready}>
                    Save
                </button>
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        className="button button-quiet"
                        disabled={saving}
                        aria-label={`Delete ${person.name}`}
                        onClick={() => void save({ name: person.name, remove: true })}
                    >
                        Delete
                    </button>
                    <button type="button" className="button button-quiet" disabled={saving} onClick={() => onEdit(false)}>
                        Cancel
                    </button>
                </div>
            </form>
        </li>
    );
}

function AddPerson({ onSave }: { onSave(change: PersonChange): Promise<string | null> }) {
    const [name, setName] = useState('');
    const [who, setWho] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const nameBox = useRef<HTMLInputElement>(null);
    const ready = name.trim() !== '';

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!ready) return;
        setSaving(true);
        setError(null);
        const failed = await onSave({ name: name.trim(), who: who.trim() });
        setSaving(false);
        if (failed !== null) return setError(failed);
        setName('');
        setWho('');
        nameBox.current?.focus();
    };

    return (
        <form className="grid gap-2 border-t border-line pt-3" aria-label="Add a person" onSubmit={(event) => void submit(event)}>
            <h3 className="m-0 text-md font-semibold">Add a person</h3>
            <label className="grid gap-1 text-sm text-muted">
                Name
                <input
                    ref={nameBox}
                    type="text"
                    className={TEXT_BOX}
                    placeholder="Bertram"
                    value={name}
                    maxLength={PERSON_NAME_MAX}
                    enterKeyHint="next"
                    onChange={(event) => setName(event.target.value)}
                />
            </label>
            <label className="grid gap-1 text-sm text-muted">
                Who they are
                <input
                    type="text"
                    className={TEXT_BOX}
                    placeholder="innkeeper of the Grey Stag; lent you a horse"
                    value={who}
                    maxLength={PERSON_WHO_MAX}
                    enterKeyHint="done"
                    onChange={(event) => setWho(event.target.value)}
                />
            </label>
            {error && (
                <p className="turn-error m-0 text-md" role="alert">
                    {error}
                </p>
            )}
            <button type="submit" className="button w-full" disabled={saving || !ready}>
                Add
            </button>
        </form>
    );
}
