'use client';

import { ChangeEvent, useEffect, useId, useRef, useState } from 'react';

import { useConnection } from '@/components/connection';
import { FoldTitle } from '@/components/fold/fold-button';
import { initialOf } from '@/components/portrait/character-portrait';
import { PortraitImage } from '@/components/portrait/portrait-image';
import { PortraitCropper } from '@/components/story-editor/portrait-cropper';
import { Autosave } from '@/components/story-editor/autosave';
import { ExpressionSet } from '@/components/story-editor/expressions';
import { ConfirmButton } from '@/components/story-editor/fields';
import { ApiError, apiFetch, ApiUnreachableError } from '@/lib/api';
import { preparedForUpload } from '@/lib/cover';
import { expressionEndpoints } from '@/lib/expression-endpoints';
import { setFolded, useFoldedKeys } from '@/lib/folds';
import { Persona, PersonaList as PersonaListResponse, personaApi, personaImageUrl } from '@/lib/persona';
import { useWideScreen } from '@/lib/use-wide-screen';

interface PersonaCardProps {
    persona: Persona;
    autosave: Autosave;
    /** A Persona just made with "New Persona": its name is focused and selected. */
    justCreated: boolean;
    /** With two or more Personas every card is a row that folds; with one it is just the card. */
    foldable: boolean;
    open: boolean;
    onToggle(): void;
    onSaved(persona: Persona): void;
    onDelete(): Promise<unknown>;
    /** Where focus goes once this Persona is deleted (audit M50). */
    focusAfterDelete(): HTMLElement | null;
}

/**
 * One Persona, its Name and Description saved as they are typed (spec: "Saving"). What was
 * typed stays in the fields whatever the API answers, so a failed save loses nothing. Its picture
 * (.scratch/persona-image/spec.md) is uploaded from the phone and saved at once, apart from the
 * autosave: it shows beside the user's lines in a Chat that wears the Persona.
 */
function PersonaCard({ persona, autosave, justCreated, foldable, open, onToggle, onSaved, onDelete, focusAfterDelete }: PersonaCardProps) {
    const [name, setName] = useState(persona.name);
    const [description, setDescription] = useState(persona.description);
    const idPrefix = `persona-${persona.id}`;
    const bodyId = `${idPrefix}-body`;
    const card = useRef<HTMLLIElement>(null);
    // A Persona just made opens under the sticky header, with its Name focused (the input's autoFocus).
    useEffect(() => {
        if (justCreated && foldable) card.current?.scrollIntoView({ block: 'start' });
        // Once, when it is made.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const nameMissing = name.trim() === '';
    const { reportUnreachable } = useConnection();
    const [picture, setPicture] = useState(persona.imagePath);
    /** What is happening to the picture, in words, while it is: "Uploading…", "Removing…". */
    const [pictureBusy, setPictureBusy] = useState<string | null>(null);
    const [pictureError, setPictureError] = useState<string | null>(null);
    /** Its Expressions (.scratch/your-faces/spec.md), as the last write answered them. */
    const [faces, setFaces] = useState(persona.expressions ?? []);
    /** Its picture's face square, and picking it. */
    const [crop, setCrop] = useState(persona.imageCrop ?? null);
    const [cropping, setCropping] = useState(false);
    const [cropError, setCropError] = useState<string | null>(null);
    const took = (saved: Persona) => {
        setFaces(saved.expressions ?? []);
        setPicture(saved.imagePath);
        setCrop(saved.imageCrop ?? null);
        onSaved(saved);
    };
    const fileInput = useRef<HTMLInputElement>(null);
    const pictureButton = useRef<HTMLButtonElement>(null);

    const savePicture = async (doing: string, save: () => Promise<Persona>) => {
        setPictureBusy(doing);
        setPictureError(null);
        try {
            took(await save());
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) reportUnreachable();
            setPictureError(caught instanceof ApiError ? caught.message : "Couldn't save the picture. Try again.");
        } finally {
            setPictureBusy(null);
        }
    };

    const upload = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        // Cleared, so choosing the same file again still counts as a change.
        event.target.value = '';
        // Re-encoded first, as a Cover is: that drops what a phone writes into a photo, where it was taken included.
        if (file)
            void savePicture('Uploading…', async () => {
                const prepared = await preparedForUpload(file);
                return personaApi.uploadImage(persona.id, prepared.picture, prepared.filename);
            });
    };

    const changeName = (value: string) => {
        setName(value);
        const key = `persona.${persona.id}.name`;
        // An empty name is shown as an error and not sent, nor is the name typed before it.
        if (value.trim() === '') autosave.cancel(key);
        else autosave.queue(key, () => personaApi.update(persona.id, { name: value }), onSaved);
    };

    const changeDescription = (value: string) => {
        setDescription(value);
        autosave.queue(`persona.${persona.id}.description`, () => personaApi.update(persona.id, { description: value }), onSaved);
    };

    return (
        <li ref={card} id={idPrefix} className={`card m-0 grid scroll-mt-20 gap-2${foldable && !open ? ' py-1.5' : ''}`} aria-label={persona.name}>
            {foldable && (
                <FoldTitle foldKey={`personas:${persona.id}`} controls={bodyId} as="h2" foldedNow={!open} onToggle={onToggle} buttonClassName="min-h-14">
                    {open ? (
                        <span className="min-w-0 truncate">{name.trim() === '' ? 'Unnamed Persona' : name}</span>
                    ) : (
                        <>
                            {picture ? (
                                <PortraitImage portrait={{ src: personaImageUrl(picture, 320), crop }} className="size-10 shrink-0" />
                            ) : (
                                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-fill text-base leading-none font-bold text-accent-text" aria-hidden="true">
                                    {initialOf(name)}
                                </span>
                            )}
                            <span className="grid min-w-0 gap-0.5">
                                <span className="truncate">{name.trim() === '' ? 'Unnamed Persona' : name}</span>
                                <span className="truncate text-sm font-normal text-muted">{description.trim() === '' ? 'No description yet' : description}</span>
                            </span>
                        </>
                    )}
                </FoldTitle>
            )}
            <div id={bodyId} hidden={!open} className="grid gap-2">
            <div className="flex items-center gap-3">
                {picture ? (
                    <PortraitImage portrait={{ src: personaImageUrl(picture, 320), crop }} className="size-16 shrink-0" alt={`Picture of ${persona.name}`} />
                ) : (
                    <span className="grid size-16 shrink-0 place-items-center rounded-full bg-accent-fill text-2xl leading-none font-bold text-accent-text" aria-hidden="true">
                        {initialOf(name)}
                    </span>
                )}
                <div className="grid min-w-0 gap-1.5">
                    <div className="toolbar">
                        <button
                            ref={pictureButton}
                            type="button"
                            className="button button-quiet"
                            disabled={pictureBusy !== null}
                            aria-label={`${picture ? 'Change picture' : 'Add a picture'} of ${persona.name}`}
                            onClick={() => fileInput.current?.click()}
                        >
                            {picture ? 'Change picture' : 'Add a picture'}
                        </button>
                        {picture && (
                            <button
                                type="button"
                                className="button button-quiet"
                                disabled={pictureBusy !== null}
                                aria-label={`Pick the face in the picture of ${persona.name}`}
                                onClick={() => setCropping(true)}
                            >
                                Pick the face
                            </button>
                        )}
                        {/* Reset, as a Character's Expressions have (docs/ui-audit-2026-11-21.md, L7): back to the picture's own face square. */}
                        {picture && crop !== null && (
                            <ConfirmButton
                                label="Reset"
                                ariaLabel={`Reset the face of ${persona.name}`}
                                disabled={pictureBusy !== null}
                                question={`Reset the face of ${persona.name} to the picture's own square?`}
                                confirmLabel="Reset"
                                onConfirm={() => savePicture('Resetting…', () => personaApi.setImageCrop(persona.id, null))}
                                focusAfter={() => pictureButton.current}
                            />
                        )}
                        {picture && (
                            <ConfirmButton
                                label="Remove picture"
                                ariaLabel={`Remove picture of ${persona.name}`}
                                danger
                                disabled={pictureBusy !== null}
                                question="Remove the picture?"
                                confirmLabel="Remove"
                                onConfirm={() => savePicture('Removing…', () => personaApi.clearImage(persona.id))}
                                focusAfter={() => pictureButton.current}
                            />
                        )}
                    </div>
                    <p className="hint m-0">Shown beside your lines in a Chat that wears this Persona.</p>
                </div>
                <input
                    ref={fileInput}
                    className="visually-hidden"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label={`Picture for ${persona.name}`}
                    tabIndex={-1}
                    onChange={upload}
                />
            </div>
            <p className={pictureBusy ? 'm-0 text-md text-muted' : 'sr-only'} role="status">
                {pictureBusy}
            </p>
            {cropping && picture && (
                <PortraitCropper
                    name={persona.name}
                    src={personaImageUrl(picture)}
                    initial={crop}
                    saving={pictureBusy !== null}
                    error={cropError}
                    onSave={(next) => {
                        setCropError(null);
                        setPictureBusy('Saving the face…');
                        personaApi.setImageCrop(persona.id, next).then(
                            (saved) => {
                                took(saved);
                                setCropping(false);
                                setPictureBusy(null);
                            },
                            (caught: unknown) => {
                                if (caught instanceof ApiUnreachableError) reportUnreachable();
                                setCropError(caught instanceof ApiError ? caught.message : "Couldn't save the face. Try again.");
                                setPictureBusy(null);
                            },
                        );
                    }}
                    onClose={() => {
                        setCropping(false);
                        setCropError(null);
                    }}
                    sheetLabel={`Face in the picture of ${persona.name}`}
                    title="Pick the face"
                    imageAlt={`Picture of ${persona.name}`}
                />
            )}
            {pictureError && (
                <p className="field-error" role="alert">
                    {pictureError}
                </p>
            )}
            <div className="field">
                <label htmlFor={`${idPrefix}-name`}>Name</label>
                <input
                    id={`${idPrefix}-name`}
                    type="text"
                    value={name}
                    autoFocus={justCreated}
                    onFocus={justCreated ? (event) => event.target.select() : undefined}
                    aria-invalid={nameMissing}
                    aria-describedby={nameMissing ? `${idPrefix}-name-error` : undefined}
                    onChange={(event) => changeName(event.target.value)}
                />
                {nameMissing && (
                    <p id={`${idPrefix}-name-error`} role="alert" className="field-error">
                        A Persona needs a name.
                    </p>
                )}
            </div>
            <div className="field">
                <label htmlFor={`${idPrefix}-description`}>Description</label>
                <textarea
                    id={`${idPrefix}-description`}
                    rows={3}
                    value={description}
                    aria-describedby={`${idPrefix}-description-hint`}
                    onChange={(event) => changeDescription(event.target.value)}
                />
                {/* What to write, kept in view while writing it (audit L21). */}
                <p id={`${idPrefix}-description-hint`} className="hint">
                    Who you are while wearing it: what Characters can see and know about you.
                </p>
            </div>
            <ExpressionSet<Persona>
                owner={{
                    key: `persona-${persona.id}`,
                    name: name.trim() === '' ? 'this Persona' : name,
                    expressions: faces,
                    picturePath: picture,
                    defaultCrop: crop,
                    pictureName: 'picture',
                    squareName: "the picture's face square",
                    plainName: 'its picture',
                }}
                api={expressionEndpoints<Persona>(`/personas/${persona.id}`)}
                commit={async (run, onError) => {
                    try {
                        const saved = await run();
                        took(saved);
                        return saved;
                    } catch (caught) {
                        if (caught instanceof ApiUnreachableError) reportUnreachable();
                        onError(caught instanceof Error ? caught.message : 'Something went wrong.');
                        return undefined;
                    }
                }}
                flush={async () => {}}
                onDrawn={took}
                reload={() => personaApi.get(persona.id)}
            />
            <div className="toolbar">
                <ConfirmButton
                    label="Delete"
                    danger
                    ariaLabel={`Delete ${persona.name}`}
                    question={`Delete "${persona.name}"? Chats wearing it go back to their Role; Messages keep the name.`}
                    confirmLabel="Delete"
                    onConfirm={onDelete}
                    focusAfter={focusAfterDelete}
                />
            </div>
            </div>
        </li>
    );
}

/**
 * The user's Personas (spec: "Personas: create, read, update, delete"), app-wide, Name and
 * Description only. Any Chat can wear one in place of its Story's Role. Renaming or deleting
 * one never changes the name on Messages already written; a Chat wearing a deleted one goes
 * back to its Role. Edits save as they are typed, with the status in the page header.
 */
export function PersonaList({ initial, autosave }: { initial: Persona[]; autosave: Autosave }) {
    const [personas, setPersonas] = useState(initial);
    const readAll = async () => setPersonas((await apiFetch<PersonaListResponse>('/personas')).personas);
    const [justCreated, setJustCreated] = useState<number | null>(null);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const newButton = useRef<HTMLButtonElement>(null);
    const wide = useWideScreen();
    // Cards start folded: the stored key means "open" (lib/folds.ts), as for the Settings cards.
    const openKeys = useFoldedKeys();
    const foldable = personas.length >= 2;
    const isOpen = (id: number) => !foldable || openKeys.has(personaFoldKey(id));

    /** Opens or folds one row. On a phone one row is open at a time; from 1024px several may be. */
    const setOpen = (id: number, open: boolean, others: Persona[] = personas) => {
        if (open && !wide) for (const other of others) if (other.id !== id) setFolded(personaFoldKey(other.id), false);
        setFolded(personaFoldKey(id), open);
    };

    const saved = (persona: Persona) =>
        setPersonas((current) => current.map((each) => (each.id === persona.id ? persona : each)));

    /** Makes a Persona at once, named "New Persona", to be renamed in place. */
    const create = async () => {
        setError(null);
        setCreating(true);
        await autosave.commit(
            () => personaApi.create({ name: 'New Persona', description: '' }),
            (created) => {
                // Its row opens by itself (the others fold on a phone) before it is drawn, so its Name takes focus.
                setOpen(created.id, true);
                setPersonas((current) => [...current, created]);
                setJustCreated(created.id);
            },
            setError,
            readAll,
        );
        setCreating(false);
    };

    const remove = (personaId: number) => {
        setError(null);
        return autosave.commit(
            () => personaApi.remove(personaId),
            () => setPersonas((current) => current.filter((persona) => persona.id !== personaId)),
            setError,
            readAll,
        );
    };

    return (
        <>
            <button ref={newButton} type="button" className="button" disabled={creating} aria-busy={creating || undefined} onClick={() => void create()}>
                New Persona
            </button>

            {error && (
                <p role="alert" className="field-error">
                    {error}
                </p>
            )}

            {personas.length === 0 ? (
                <p className="muted">No Personas yet. Until you make one, every Chat is played as its Story&apos;s Role.</p>
            ) : (
                <ul className={`mt-4 mb-0 grid list-none p-0 ${foldable ? 'gap-3' : 'gap-4'}`} aria-label="Personas">
                    {personas.map((persona, index) => (
                        <PersonaCard
                            key={persona.id}
                            persona={persona}
                            autosave={autosave}
                            justCreated={persona.id === justCreated}
                            foldable={foldable}
                            open={isOpen(persona.id)}
                            onToggle={() => setOpen(persona.id, !isOpen(persona.id))}
                            onSaved={saved}
                            onDelete={() => remove(persona.id)}
                            focusAfterDelete={() => {
                                // Still there: the delete failed, and focus goes back to its button.
                                if (document.getElementById(`persona-${persona.id}`)) return null;
                                const next = personas[index + 1] ?? personas[index - 1];
                                if (!next) return newButton.current;
                                // A folded row opens first, so its Name can take focus and focus never falls to the page.
                                if (personas.length > 2 && !isOpen(next.id)) setOpen(next.id, true, []);
                                const name = document.getElementById(`persona-${next.id}-name`);
                                return name && !name.closest('[hidden]') ? name : null;
                            }}
                        />
                    ))}
                </ul>
            )}
        </>
    );
}

const personaFoldKey = (id: number) => `personas:${id}`;
