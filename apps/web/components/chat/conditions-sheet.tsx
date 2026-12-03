'use client';

import { FormEvent, useId, useState } from 'react';

import { TEXT_BOX } from '@/components/chat/chat-classes';
import { Sheet } from '@/components/sheet/sheet';
import { ChatCondition, CONDITION_MAX } from '@/lib/chat';

interface ConditionsSheetProps {
    /** How each person is now; the user's has `characterId` null. */
    conditions: readonly ChatCondition[];
    /** The Story's Characters, each of whom can have one. */
    characters: readonly { id: number; name: string }[];
    /** Sets or clears one. Answers an error to show, or null once saved. */
    onSave(characterId: number | null, text: string): Promise<string | null>;
    onClose(): void;
}

/**
 * The Conditions sheet (.scratch/scene-state/spec.md): how the user and each Character are right
 * now in body or senses, such as "left ankle twisted, cannot run". The Narrator keeps to them until
 * the story ends them. The Judge records them as the story shows them; here the user changes or
 * clears one, and no Again or edit of a reply takes that away.
 */
export function ConditionsSheet({ conditions, characters, onSave, onClose }: ConditionsSheetProps) {
    const people: Array<{ characterId: number | null; name: string }> = [{ characterId: null, name: 'You' }, ...characters.map((character) => ({ characterId: character.id, name: character.name }))];
    return (
        <Sheet label="Conditions" onClose={onClose}>
            <div className="grid gap-3 px-1 pb-1" data-conditions-sheet>
                <h2 className="m-0 text-lg">Conditions</h2>
                <p className="-mt-1 mb-0 text-md text-muted">
                    How each of you is right now in body or senses: hurt, soaked, drunk, tied up. The Narrator keeps to them until the story ends them. They
                    change as the story shows them; you can fix them here.
                </p>
                <ul className="m-0 grid list-none gap-3 p-0">
                    {people.map((person) => (
                        <ConditionRow
                            key={person.characterId ?? 'you'}
                            name={person.name}
                            current={conditions.find((entry) => entry.characterId === person.characterId)?.condition ?? ''}
                            onSave={(text) => onSave(person.characterId, text)}
                        />
                    ))}
                </ul>
            </div>
        </Sheet>
    );
}

function ConditionRow({ name, current, onSave }: { name: string; current: string; onSave(text: string): Promise<string | null> }) {
    const id = useId();
    const [text, setText] = useState(current);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // A new value from the story shows once the user is not mid-edit.
    const [shown, setShown] = useState(current);
    if (current !== shown) {
        setShown(current);
        if (text === shown) setText(current);
    }
    const save = async (value: string) => {
        setSaving(true);
        setError(null);
        const failed = await onSave(value);
        setSaving(false);
        if (failed) setError(failed);
        else setText(value.trim());
    };
    const submit = (event: FormEvent) => {
        event.preventDefault();
        void save(text);
    };
    const changed = text.trim() !== current;
    return (
        <li className="m-0">
            <form className="grid gap-1.5" onSubmit={submit}>
                <label htmlFor={id} className="text-md font-semibold text-text">
                    {name}
                </label>
                <input
                    id={id}
                    className={TEXT_BOX}
                    value={text}
                    maxLength={CONDITION_MAX}
                    placeholder="None"
                    autoComplete="off"
                    onChange={(event) => setText(event.target.value)}
                />
                {error && (
                    <p className="turn-error m-0 text-md" role="alert">
                        {error}
                    </p>
                )}
                {(changed || current !== '') && (
                    <div className="grid grid-cols-2 gap-2">
                        <button type="submit" className="button" disabled={saving || !changed}>
                            Save
                        </button>
                        <button type="button" className="button button-quiet" disabled={saving || current === ''} aria-label={`Clear ${name}’s Condition`} onClick={() => void save('')}>
                            Clear
                        </button>
                    </div>
                )}
            </form>
        </li>
    );
}
