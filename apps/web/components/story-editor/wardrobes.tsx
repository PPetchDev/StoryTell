'use client';

import { useEffect, useRef, useState } from 'react';

import { apiFetch } from '@/lib/api';
import { Character, CharacterWardrobe, MAX_WARDROBES, WARDROBE_NAME_MAX, WARDROBE_WORDS_MAX, Story, storyApi } from '@/lib/story';
import { SettingsResponse } from '@/lib/types';
import { ConfirmButton, FIELD_HINT, FIELD_INPUT } from './fields';
import { SUBSECTION, SUBSECTION_LEGEND } from './folding-card';
import { referenceImageUrl } from '@/lib/story';

/** The model id Settings offers only where an Alibaba key is set (apps/api's ALIBABA_SNAPSHOT_MODEL). */
const ALIBABA_MODEL = 'qwen-image-3.0-pro';

/** Whether an Alibaba key is set, as Settings says it: Qwen Image 3 Pro is offered only then. Read each time the section mounts, so a key set in Settings shows without a reload. */
function loadAlibaba(): Promise<boolean> {
    return apiFetch<SettingsResponse>('/settings').then(({ imageModels }) => imageModels.some((model) => model.id === ALIBABA_MODEL));
}

type Commit = (run: () => Promise<Story>, onError: (message: string) => void) => Promise<Story | undefined>;

interface WardrobesProps {
    storyId: number;
    character: Character;
    commit: Commit;
}

/** The first "Wardrobe n" the Character does not have yet. */
function freeName(wardrobes: CharacterWardrobe[]): string {
    const taken = new Set(wardrobes.map((wardrobe) => wardrobe.name.trim().toLowerCase()));
    for (let n = wardrobes.length + 1; ; n++) if (!taken.has(`wardrobe ${n}`)) return `Wardrobe ${n}`;
}

/**
 * A Character's Wardrobes (.scratch/outfit-references/spec.md, "Character editor"): up to four, each a
 * name and the words for the clothing, with a picture the author draws from the Reference image with
 * one press. Its words and name save when the author leaves the box.
 */
export function Wardrobes({ storyId, character, commit }: WardrobesProps) {
    const wardrobes = character.wardrobes ?? [];
    const heading = character.name.trim() === '' ? 'this Character' : character.name;
    // undefined while Settings loads: no message about the key until it has answered.
    const [alibaba, setAlibaba] = useState<boolean | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    const box = useRef<HTMLFieldSetElement>(null);
    const focusNewest = useRef(false);

    useEffect(() => {
        let live = true;
        loadAlibaba().then(
            (known) => live && setAlibaba(known),
            () => {},
        );
        return () => {
            live = false;
        };
    }, []);

    const count = wardrobes.length;
    useEffect(() => {
        if (!focusNewest.current) return;
        focusNewest.current = false;
        const names = box.current?.querySelectorAll<HTMLElement>('[data-wardrobe-name]');
        names?.[names.length - 1]?.focus();
    }, [count]);

    const add = () => {
        setAdding(true);
        setError(null);
        focusNewest.current = true;
        void commit(
            () => storyApi.addWardrobe(storyId, character.id, { name: freeName(wardrobes) }),
            (message) => {
                focusNewest.current = false;
                setError(message);
            },
        ).then(() => setAdding(false));
    };

    return (
        <fieldset ref={box} className={`${SUBSECTION} lg:col-span-2`}>
            <legend className={SUBSECTION_LEGEND}>Wardrobe</legend>
            <p className={`${FIELD_HINT} mb-3`}>
                What {heading} wears, up to {MAX_WARDROBES}: a name and the words for the clothes. A Snapshot picks the one that fits the
                place and sends its picture instead of the Reference image.
                {alibaba === false && ' Drawing a picture needs an Alibaba key.'}
                {alibaba === true && character.referenceImagePath === null && ' Drawing a picture needs a Reference image.'}
            </p>
            {wardrobes.length > 0 && (
                <ul className="m-0 mb-3 grid list-none gap-4 p-0">
                    {wardrobes.map((wardrobe, index) => (
                        <WardrobeRow
                            key={wardrobe.id}
                            storyId={storyId}
                            character={character}
                            wardrobe={wardrobe}
                            position={index + 1}
                            canDraw={alibaba === true && character.referenceImagePath !== null}
                            commit={commit}
                        />
                    ))}
                </ul>
            )}
            {error && (
                <p className="field-error" role="alert">
                    Couldn&apos;t add an Wardrobe: {error}
                </p>
            )}
            <button type="button" className="button button-quiet" aria-disabled={adding || count >= MAX_WARDROBES || undefined} onClick={adding || count >= MAX_WARDROBES ? undefined : add}>
                Add wardrobe
            </button>
            {count >= MAX_WARDROBES && <p className={`${FIELD_HINT} mt-2`}>{heading} has {MAX_WARDROBES} Wardrobes, the most there can be.</p>}
        </fieldset>
    );
}

interface WardrobeRowProps {
    storyId: number;
    character: Character;
    wardrobe: CharacterWardrobe;
    position: number;
    canDraw: boolean;
    commit: Commit;
}

function WardrobeRow({ storyId, character, wardrobe, position, canDraw, commit }: WardrobeRowProps) {
    const [name, setName] = useState(wardrobe.name);
    const [words, setWords] = useState(wardrobe.words);
    const [drawing, setDrawing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const label = `Wardrobe ${position}`;

    // What the API answered replaces what the box held, once it has been saved.
    useEffect(() => setName(wardrobe.name), [wardrobe.name]);
    useEffect(() => setWords(wardrobe.words), [wardrobe.words]);

    /** Sends the name and words as typed, if they changed; false when the API refused them. */
    const save = async (): Promise<boolean> => {
        const fields: { name?: string; words?: string } = {};
        if (name !== wardrobe.name) fields.name = name;
        if (words !== wardrobe.words) fields.words = words;
        if (Object.keys(fields).length === 0) return true;
        setError(null);
        const saved = await commit(
            () => storyApi.updateWardrobe(storyId, character.id, wardrobe.id, fields),
            (message) => setError(message),
        );
        if (!saved) {
            setName(wardrobe.name);
            setWords(wardrobe.words);
        }
        return saved !== undefined;
    };

    const draw = async () => {
        setDrawing(true);
        setError(null);
        if (await save()) {
            await commit(
                () => storyApi.drawWardrobe(storyId, character.id, wardrobe.id),
                (message) => setError(`Couldn't draw it: ${message}`),
            );
        }
        setDrawing(false);
    };

    const removePicture = () =>
        void commit(
            () => storyApi.removeWardrobePicture(storyId, character.id, wardrobe.id),
            (message) => setError(message),
        );

    const wordsMissing = words.trim() === '';

    return (
        <li>
            <div role="group" aria-label={label} className="grid min-w-0 gap-2 rounded-sm border border-line p-3">
                <div className="flex min-w-0 gap-3">
                    {wardrobe.imagePath ? (
                        <img
                            src={referenceImageUrl(wardrobe.imagePath)}
                            srcSet={`${referenceImageUrl(wardrobe.imagePath)}?w=320 1x, ${referenceImageUrl(wardrobe.imagePath)}?w=640 2x`}
                            alt={`Picture of ${name.trim() || label}`}
                            width={64}
                            height={96}
                            loading="lazy"
                            decoding="async"
                            className="block aspect-[2/3] h-24 w-16 flex-none rounded-sm bg-surface-raised object-cover"
                        />
                    ) : (
                        <div
                            aria-hidden
                            className="grid aspect-[2/3] h-24 w-16 flex-none place-items-center rounded-sm border border-dashed border-line text-center text-xs text-muted"
                        >
                            No picture
                        </div>
                    )}
                    <div className="grid min-w-0 flex-1 content-start gap-1">
                        <label className="text-sm font-semibold text-muted" htmlFor={`wardrobe-${wardrobe.id}-name`}>
                            Name
                        </label>
                        <input
                            id={`wardrobe-${wardrobe.id}-name`}
                            data-wardrobe-name=""
                            className={FIELD_INPUT}
                            value={name}
                            maxLength={WARDROBE_NAME_MAX}
                            autoComplete="off"
                            onChange={(event) => setName(event.target.value)}
                            onBlur={() => void save()}
                        />
                    </div>
                </div>
                <div className="grid min-w-0 gap-1">
                    <label className="text-sm font-semibold text-muted" htmlFor={`wardrobe-${wardrobe.id}-words`}>
                        Words for the clothing
                    </label>
                    <textarea
                        id={`wardrobe-${wardrobe.id}-words`}
                        className={`${FIELD_INPUT} resize-y`}
                        rows={3}
                        value={words}
                        maxLength={WARDROBE_WORDS_MAX}
                        placeholder="e.g. a plain linen dress and an apron, sleeves rolled, no jewellery"
                        onChange={(event) => setWords(event.target.value)}
                        onBlur={() => void save()}
                    />
                </div>
                {wardrobe.stale && !drawing && (
                    <p className="notice m-0" role="status">
                        The words changed after this picture was drawn, so it may no longer match. Draw it again.
                    </p>
                )}
                {error && (
                    <p className="field-error m-0" role="alert">
                        {error}
                    </p>
                )}
                {drawing && (
                    <p className={`${FIELD_HINT} m-0`} role="status">
                        Drawing {name.trim() || label}… This can take a minute.
                    </p>
                )}
                <div className="flex flex-wrap gap-2">
                    {canDraw && (
                        <button
                            type="button"
                            className={wardrobe.imagePath ? 'button button-quiet' : 'button'}
                            aria-disabled={drawing || wordsMissing || undefined}
                            aria-busy={drawing || undefined}
                            aria-describedby={wordsMissing ? `wardrobe-${wardrobe.id}-need-words` : undefined}
                            onClick={drawing || wordsMissing ? undefined : () => void draw()}
                        >
                            {drawing ? 'Drawing…' : wardrobe.imagePath ? 'Draw again' : 'Draw'}
                        </button>
                    )}
                    {wardrobe.imagePath && (
                        <button type="button" className="button button-quiet" aria-disabled={drawing || undefined} onClick={drawing ? undefined : removePicture}>
                            Remove picture
                        </button>
                    )}
                    <ConfirmButton
                        label="Delete"
                        danger
                        small
                        question={`Delete ${name.trim() || label}?`}
                        confirmLabel="Delete"
                        ariaLabel={`Delete ${label}`}
                        disabled={drawing}
                        onConfirm={() =>
                            commit(
                                () => storyApi.removeWardrobe(storyId, character.id, wardrobe.id),
                                (message) => setError(message),
                            )
                        }
                    />
                </div>
                {canDraw && wordsMissing && (
                    <p id={`wardrobe-${wardrobe.id}-need-words`} className={`${FIELD_HINT} m-0`}>
                        Write the words first, then draw.
                    </p>
                )}
            </div>
        </li>
    );
}
