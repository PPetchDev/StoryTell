'use client';

import { ChangeEvent, useRef, useState } from 'react';

import { PortraitImage } from '@/components/portrait/portrait-image';
import { PortraitCropper } from './portrait-cropper';

import { useConnection } from '@/components/connection';
import { initialOf } from '@/components/portrait/character-portrait';
import { ApiError, ApiUnreachableError } from '@/lib/api';
import { preparedCutout, preparedForUpload } from '@/lib/cover';
import { personaImageUrl } from '@/lib/persona';
import { PortraitCrop, referenceImageUrl, Story, storyApi } from '@/lib/story';
import { usd } from '@/lib/types';
import { useCutoutPrices } from './expressions';
import { ConfirmButton } from './fields';
import { EDITOR_CARD, NOTE } from './folding-card';

interface RolePictureProps {
    storyId: number;
    roleName: string;
    imagePath: string | null;
    /** The picture's face square (.scratch/your-faces/spec.md); null uses the default. */
    imageCrop?: PortraitCrop | null;
    /** Its stage cut-out (.scratch/role-image-cutout/spec.md); null without a current one. */
    imageCutoutPath?: string | null;
    /** The Story as the API answered, once a picture is saved or removed. */
    onSaved(story: Story): void;
}

/**
 * The Role's own picture, on the Role tab (.scratch/role-image/spec.md): uploaded from the phone,
 * made ready in the browser as a Cover is, and saved at once. It shows beside your lines in a Chat
 * written as the Role; no model ever sees it.
 */
export function RolePicture({ storyId, roleName, imagePath, imageCrop = null, imageCutoutPath = null, onSaved }: RolePictureProps) {
    /** Picking the face square (.scratch/your-faces/spec.md): the picture is round, so its face must be in the circle. */
    const [cropping, setCropping] = useState(false);
    const [cropError, setCropError] = useState<string | null>(null);
    const { reportUnreachable } = useConnection();
    /** What is happening to the picture, in words, while it is: "Uploading…", "Removing…". */
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const cutoutInput = useRef<HTMLInputElement>(null);
    const cutouts = useCutoutPrices();
    /** Said after a soft cut-out was asked for where a small picture is enlarged first: that one comes minutes later. */
    const [later, setLater] = useState(false);
    const pictureButton = useRef<HTMLButtonElement>(null);
    const name = roleName.trim() || 'the Role';

    const save = async (doing: string, write: () => Promise<Story>): Promise<boolean> => {
        setBusy(doing);
        setError(null);
        setLater(false);
        try {
            onSaved(await write());
            return true;
        } catch (caught) {
            if (caught instanceof ApiUnreachableError) reportUnreachable();
            setError(caught instanceof ApiError ? caught.message : "Couldn't save the picture. Try again.");
            return false;
        } finally {
            setBusy(null);
        }
    };

    /** A see-through picture made elsewhere becomes the cut-out, sent as it is so its transparency stays. */
    const uploadCutout = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file)
            void save('Uploading the cut-out…', async () => {
                const { picture, filename } = await preparedCutout(file);
                return storyApi.uploadRoleCutout(storyId, picture, filename);
            });
    };

    const upload = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        // Cleared, so choosing the same file again still counts as a change.
        event.target.value = '';
        // Re-encoded first, as a Cover is: that drops what a phone writes into a photo, where it was taken included.
        if (file)
            void save('Uploading…', async () => {
                const prepared = await preparedForUpload(file);
                return storyApi.uploadRoleImage(storyId, prepared.picture, prepared.filename);
            });
    };

    return (
        <section className={EDITOR_CARD} aria-label="Role picture" data-role-picture>
            <h2 className="mt-0 mb-1 text-lg font-semibold">Picture</h2>
            <p className={NOTE}>Optional. Shown beside your lines in a Chat when you play this Role.</p>
            <div className="flex items-center gap-3">
                {imagePath ? (
                    <PortraitImage portrait={{ src: personaImageUrl(imagePath, 320), crop: imageCrop }} className="size-16 shrink-0" alt={`Picture of ${name}`} />
                ) : (
                    <span className="grid size-16 shrink-0 place-items-center rounded-full bg-accent-fill text-2xl leading-none font-bold text-accent-text" aria-hidden="true">
                        {initialOf(roleName)}
                    </span>
                )}
                <div className="toolbar">
                    <button
                        ref={pictureButton}
                        type="button"
                        className="button button-quiet"
                        disabled={busy !== null}
                        aria-label={`${imagePath ? 'Change picture' : 'Add a picture'} of ${name}`}
                        onClick={() => fileInput.current?.click()}
                    >
                        {imagePath ? 'Change picture' : 'Add a picture'}
                    </button>
                    {imagePath && (
                        <button
                            type="button"
                            className="button button-quiet"
                            disabled={busy !== null}
                            aria-label={`Pick the face in the picture of ${name}`}
                            onClick={() => setCropping(true)}
                        >
                            Pick the face
                        </button>
                    )}
                    {/* Reset, as a Character's Expressions have (docs/ui-audit-2026-11-21.md, L7): back to the picture's own face square. */}
                    {imagePath && imageCrop !== null && (
                        <ConfirmButton
                            label="Reset"
                            ariaLabel={`Reset the face of ${name}`}
                            disabled={busy !== null}
                            question={`Reset the face of ${name} to the picture's own square?`}
                            confirmLabel="Reset"
                            onConfirm={() => save('Resetting…', () => storyApi.setRoleImageCrop(storyId, null))}
                            focusAfter={() => pictureButton.current}
                        />
                    )}
                    {imagePath && (
                        <ConfirmButton
                            label="Remove picture"
                            ariaLabel={`Remove picture of ${name}`}
                            danger
                            disabled={busy !== null}
                            question="Remove the picture?"
                            confirmLabel="Remove"
                            onConfirm={() => save('Removing…', () => storyApi.clearRoleImage(storyId))}
                            focusAfter={() => pictureButton.current}
                        />
                    )}
                </div>
                <input
                    ref={fileInput}
                    className="visually-hidden"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label={`Picture for ${name}`}
                    tabIndex={-1}
                    onChange={upload}
                />
            </div>
            <p className={busy ? 'mt-2 mb-0 text-md text-muted' : 'sr-only'} role="status">
                {busy}
            </p>
            {error && (
                <p className="field-error mt-2 mb-0" role="alert">
                    {error}
                </p>
            )}
            {/* The picture's stage cut-out (.scratch/role-image-cutout/spec.md): made by the same makers as an Expression's, or uploaded. */}
            {imagePath && (
                <div className="mt-3 flex flex-wrap items-center gap-3" role="group" aria-label={`Cut-out of ${name}`} data-role-cutout>
                    {imageCutoutPath && (
                        // On a checkerboard, so what is see-through shows as such.
                        // eslint-disable-next-line @next/next/no-img-element -- served by the API from the image folder
                        <img
                            className="h-24 w-auto shrink-0 rounded-lg border border-faint object-contain"
                            style={{ background: 'repeating-conic-gradient(#bbb 0% 25%, #eee 0% 50%) 50% / 12px 12px' }}
                            src={`${referenceImageUrl(imageCutoutPath)}?w=320`}
                            alt={`Cut-out of ${name}`}
                            draggable={false}
                        />
                    )}
                    <div className="flex min-w-40 flex-1 flex-col gap-2">
                        <p className={`${NOTE} m-0`}>
                            {imageCutoutPath
                                ? 'Cut out: stands on the Backdrop in the novel view for your lines with no face.'
                                : 'Not cut out: your lines with no face show no picture in the novel view. Upload cut-out takes a see-through PNG or WebP made elsewhere, free.'}
                        </p>
                        <div className="toolbar">
                            <button
                                type="button"
                                className="button button-quiet"
                                disabled={busy !== null}
                                aria-label={`Cut out the picture of ${name}`}
                                onClick={() => void save('Cutting out…', () => storyApi.cutOutRoleImage(storyId, cutouts.freeCutout ? 'own' : undefined))}
                            >
                                {cutouts.freeCutout ? 'Cut out · free' : `Cut out · ~${usd(cutouts.veniceCutout)}`}
                            </button>
                            {cutouts.freeCutout && (
                                <button
                                    type="button"
                                    className="button button-quiet"
                                    disabled={busy !== null}
                                    aria-label={`Cut out the picture of ${name} with Venice`}
                                    onClick={() => void save('Cutting out…', () => storyApi.cutOutRoleImage(storyId, 'venice'))}
                                >
                                    {`Venice cut-out · ~${usd(cutouts.veniceCutout)}`}
                                </button>
                            )}
                            <button
                                type="button"
                                className="button button-quiet"
                                disabled={busy !== null}
                                aria-label={`Soft cut-out for the picture of ${name}`}
                                title="For a picture drawn on one flat colour that is not white, grey or black: a smooth edge, fine fur kept."
                                onClick={() => void save('Cutting out…', () => storyApi.cutOutRoleImage(storyId, 'soft')).then((asked) => setLater(asked && cutouts.softEnlarges))}
                            >
                                Soft cut-out · free
                            </button>
                            <button
                                type="button"
                                className="button button-quiet"
                                disabled={busy !== null}
                                aria-label={`Upload a cut-out for the picture of ${name}`}
                                onClick={() => cutoutInput.current?.click()}
                            >
                                Upload cut-out
                            </button>
                        </div>
                    </div>
                    <input
                        ref={cutoutInput}
                        className="visually-hidden"
                        type="file"
                        accept="image/png,image/webp"
                        aria-label={`See-through cut-out for ${name}`}
                        tabIndex={-1}
                        onChange={uploadCutout}
                    />
                </div>
            )}
            {later && !error && (
                <p className="mt-2 mb-0 text-sm text-muted" role="status">
                    A small picture is enlarged two times before its soft cut-out. That takes several minutes; reload this page to see it.
                </p>
            )}
            {cropping && imagePath && (
                <PortraitCropper
                    name={name}
                    src={personaImageUrl(imagePath)}
                    initial={imageCrop}
                    saving={busy !== null}
                    error={cropError}
                    onSave={(crop) => {
                        setCropError(null);
                        setBusy('Saving the face…');
                        storyApi.setRoleImageCrop(storyId, crop).then(
                            (saved) => {
                                onSaved(saved);
                                setCropping(false);
                                setBusy(null);
                            },
                            (caught: unknown) => {
                                if (caught instanceof ApiUnreachableError) reportUnreachable();
                                setCropError(caught instanceof ApiError ? caught.message : "Couldn't save the face. Try again.");
                                setBusy(null);
                            },
                        );
                    }}
                    onClose={() => {
                        setCropping(false);
                        setCropError(null);
                    }}
                    sheetLabel={`Face in the picture of ${name}`}
                    title="Pick the face"
                    imageAlt={`Picture of ${name}`}
                />
            )}
        </section>
    );
}
