'use client';

import { FormEvent, KeyboardEvent, useEffect, useId, useRef, useState } from 'react';

import { TEXT_BOX } from '@/components/chat/chat-classes';
import { Sheet } from '@/components/sheet/sheet';
import { ChatLooseEnd, LOOSE_MAX_OPEN, LOOSE_TEXT_MAX, LooseEndChange, LooseState } from '@/lib/chat';

interface LooseEndsSheetProps {
    /** The Chat's loose ends, in the order first recorded. */
    looseEnds: readonly ChatLooseEnd[];
    /** Adds, marks or deletes the user's own loose end. Answers an error to show, or null once saved. */
    onSave(change: LooseEndChange): Promise<string | null>;
    onClose(): void;
}

/** A select in a Chat sheet: 44px or more, the field's edge. */
const SELECT = 'min-h-11 w-full min-w-0 rounded-md border border-field-line bg-bg px-2.5 py-2 font-[inherit] text-base text-text focus-ring';

const STILL_OPEN = 'open';
const STATE_WORDS: Record<LooseState, string> = { open: 'Open', kept: 'Kept', broken: 'Broken' };

/**
 * The Loose ends sheet (.scratch/open-threads/spec.md): the promises, plans and unanswered questions
 * of this Chat that belong to no Bond, each with a state: open, kept or broken. The Narrator reads
 * the open ones every turn; they close only on an event in the story, or by the user's own marking.
 * Here the user adds one, corrects one, marks it kept or broken, reopens it or deletes it, and no
 * Again or edit of a reply takes that away. The open ones come first, then the kept, then the broken.
 */
export function LooseEndsSheet({ looseEnds, onSave, onClose }: LooseEndsSheetProps) {
    // One loose end open for editing at a time, by its line.
    const [editing, setEditing] = useState<string | null>(null);
    // The row whose edit just closed: its Edit button takes focus back, wherever the lists moved it
    // (a kept or broken one remounts in another list, so a ref held across the move is lost).
    const [refocus, setRefocus] = useState<string | null>(null);
    const open = looseEnds.filter((end) => end.state === 'open');
    const kept = looseEnds.filter((end) => end.state === 'kept');
    const broken = looseEnds.filter((end) => end.state === 'broken');
    const row = (end: ChatLooseEnd) => (
        <LooseEndRow
            key={end.text}
            end={end}
            editing={editing === end.text}
            refocus={refocus === end.text}
            onEdit={(on) => {
                setEditing(on ? end.text : null);
                setRefocus(on ? null : end.text);
            }}
            onRefocused={() => setRefocus(null)}
            onSave={onSave}
        />
    );
    return (
        <Sheet label="Loose ends" onClose={onClose}>
            <div className="grid gap-3 px-1 pb-1" data-loose-ends-sheet>
                <h2 className="m-0 text-lg">Loose ends</h2>
                <p className="-mt-1 mb-0 text-md text-muted">
                    The promises, plans and unanswered questions of this Chat that belong to no Bond. The Narrator reads the open ones every turn, and
                    never closes one itself. They are added as the story makes them; you can mark, fix or delete them here.
                </p>
                {open.length === 0 ? (
                    <p className="m-0 text-md text-muted">Nothing is promised or planned yet. Loose ends are added as the story makes them, or you can add one below.</p>
                ) : (
                    <ul className="m-0 grid list-none gap-2 p-0" aria-label="Open loose ends">
                        {open.map(row)}
                    </ul>
                )}
                {kept.length > 0 && (
                    <>
                        <h3 className="m-0 text-md font-semibold">Kept</h3>
                        <ul className="m-0 grid list-none gap-2 p-0" aria-label="Kept loose ends">
                            {kept.map(row)}
                        </ul>
                    </>
                )}
                {broken.length > 0 && (
                    <>
                        <h3 className="m-0 text-md font-semibold">Broken</h3>
                        <ul className="m-0 grid list-none gap-2 p-0" aria-label="Broken loose ends">
                            {broken.map(row)}
                        </ul>
                    </>
                )}
                {open.length < LOOSE_MAX_OPEN ? (
                    <AddLooseEnd onSave={onSave} />
                ) : (
                    <p className="m-0 text-md text-muted">A Chat keeps at most {LOOSE_MAX_OPEN} loose ends open. Keep or break one to add another.</p>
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

function LooseEndRow({
    end,
    editing,
    refocus,
    onEdit,
    onRefocused,
    onSave,
}: {
    end: ChatLooseEnd;
    editing: boolean;
    /** The sheet gives focus back to this row's Edit button after its edit closed. */
    refocus: boolean;
    onEdit(on: boolean): void;
    onRefocused(): void;
    onSave(change: LooseEndChange): Promise<string | null>;
}) {
    const id = useId();
    const [text, setText] = useState(end.text);
    const [state, setState] = useState<string>(end.state);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const editButton = useRef<HTMLButtonElement>(null);
    // Closing the form gives focus back to its Edit button, also after a move remounted the row.
    useEffect(() => {
        if (!editing && refocus) {
            editButton.current?.focus();
            onRefocused();
        }
    }, [editing, refocus, onRefocused]);

    const start = () => {
        setText(end.text);
        setState(end.state);
        setError(null);
        onEdit(true);
    };
    const save = async (change: LooseEndChange) => {
        setSaving(true);
        setError(null);
        const failed = await onSave(change);
        setSaving(false);
        if (failed === null) onEdit(false);
        else setError(failed);
    };
    const ready = text.trim() !== '';

    if (!editing) {
        return (
            <li className="flex items-start gap-2 rounded-lg bg-surface-raised px-3.5 py-2.5" data-loose-end>
                <div className="min-w-0 flex-1">
                    <p className={`m-0 font-semibold leading-normal [overflow-wrap:anywhere] ${end.state === 'open' ? 'text-text' : 'text-muted'}`}>{end.text}</p>
                    {end.state !== 'open' && (
                        <p className="m-0 text-md text-muted">
                            {STATE_WORDS[end.state]}
                            {end.cause ? ` · ${end.cause}` : ''}
                        </p>
                    )}
                    {end.byUser && <p className="m-0 text-xs text-muted">You set this</p>}
                </div>
                <button ref={editButton} type="button" className="button button-quiet button-small shrink-0" aria-label={`Edit ${end.text}`} onClick={start}>
                    Edit
                </button>
            </li>
        );
    }

    return (
        <li className="rounded-lg bg-surface-raised px-3.5 py-3" data-loose-end>
            <form
                className="grid gap-2"
                aria-label={`Edit ${end.text}`}
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!ready) return;
                    void save({ text: text.trim(), state: state as LooseState });
                }}
                onKeyDown={(event) => leaveOnEscape(event, () => onEdit(false))}
            >
                <label htmlFor={`${id}-text`} className="grid gap-1 text-sm text-muted">
                    Loose end
                    <input
                        id={`${id}-text`}
                        type="text"
                        className={TEXT_BOX}
                        value={text}
                        maxLength={LOOSE_TEXT_MAX}
                        enterKeyHint="next"
                        autoFocus
                        onChange={(event) => setText(event.target.value)}
                    />
                </label>
                <label htmlFor={`${id}-state`} className="text-sm text-muted">
                    State
                </label>
                <select id={`${id}-state`} className={`${SELECT} -mt-1`} value={state} onChange={(event) => setState(event.target.value)}>
                    <option value={STILL_OPEN}>Open</option>
                    <option value="kept">Kept</option>
                    <option value="broken">Broken</option>
                </select>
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
                        aria-label={`Delete ${end.text}`}
                        onClick={() => void save({ text: end.text, remove: true })}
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

function AddLooseEnd({ onSave }: { onSave(change: LooseEndChange): Promise<string | null> }) {
    const [text, setText] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const textBox = useRef<HTMLInputElement>(null);
    const ready = text.trim() !== '';

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!ready) return;
        setSaving(true);
        setError(null);
        const failed = await onSave({ text: text.trim(), state: 'open' });
        setSaving(false);
        if (failed !== null) return setError(failed);
        setText('');
        textBox.current?.focus();
    };

    return (
        <form className="grid gap-2 border-t border-line pt-3" aria-label="Add a loose end" onSubmit={(event) => void submit(event)}>
            <h3 className="m-0 text-md font-semibold">Add a loose end</h3>
            <label className="grid gap-1 text-sm text-muted">
                Loose end
                <input
                    ref={textBox}
                    type="text"
                    className={TEXT_BOX}
                    placeholder="I promised Nara the key by the festival"
                    value={text}
                    maxLength={LOOSE_TEXT_MAX}
                    enterKeyHint="done"
                    onChange={(event) => setText(event.target.value)}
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
