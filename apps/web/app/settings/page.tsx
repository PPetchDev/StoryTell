'use client';

import Link from 'next/link';
import { ReactNode, useState } from 'react';

import { BackupBannerView, useBackupStatus } from '@/components/backup-banner';
import { useApiQuery } from '@/components/connection';
import { ErrorState, Loading } from '@/components/query-state';
import { Autosave, useAutosave } from '@/components/story-editor/autosave';
import { SamplingFold } from '@/components/settings/sampling-fold';
import { AppSavedRepliesCard } from '@/components/saved-replies/app-saved-replies-card';
import { AppHardLimitsCard } from '@/components/hard-limits/app-hard-limits-card';
import { AppReplaceRulesCard } from '@/components/replace-rules/app-replace-rules-card';
import { SaveStatus } from '@/components/story-editor/save-status';
import { SettingsCard } from '@/components/settings/settings-card';
import { ModelsCard } from '@/components/settings/models-card';
import { nanoPlayOption, PlayModelControl, usePlayText } from '@/components/settings/play-model-control';
import { PeopleCard } from '@/components/settings/people-card';
import { AlertsSetting } from '@/components/settings/alerts-setting';
import { SignOutSetting } from '@/components/sign-in-gate';
import { useAccount } from '@/lib/account';
import { TextSizeSetting } from '@/components/text-size-setting';
import { ThreadPicturesSetting, ThreadTextSetting } from '@/components/thread-look-setting';
import { ReplyCostSetting } from '@/components/reply-cost-setting';
import { ThemeSetting } from '@/components/theme-setting';
import { apiSend } from '@/lib/api';
import {
    ImageModelOption,
    ModelOption,
    PictureRating,
    PlayModelOption,
    Settings,
    SettingsResponse,
    SnapshotSize,
} from '@/lib/types';
import { useLaterError } from '@/lib/use-settled';
import { usd } from '@/lib/types';

type ModelKey = 'playModel' | 'imageModel';

/** "$0.56 in / $2.50 out per million tokens · a long turn about $0.01" */
function priceLine(option: PlayModelOption): string {
    const { input, output } = option.priceUsdPerMillion;
    // .scratch/glm-flash-uncensored/spec.md: a model only NanoGPT serves runs on its subscription.
    // The Kyrune plan's own models: no charge per turn, and GLM-5.3 answers when Kyrune cannot.
    if (option.onlyOn === 'kyrune') {
        return "On your Kyrune plan: no charge per turn. When Kyrune can't answer, GLM-5.3 does.";
    }
    if (option.onlyOn === 'nanogpt') {
        return `On NanoGPT's subscription ($${input.toFixed(2)} in / $${output.toFixed(2)} out per million tokens past it), or on Kyrune where it is set up. Any other host answers with GLM-5.3.`;
    }
    return `On DeepInfra: $${input.toFixed(2)} in / $${output.toFixed(2)} out per million tokens · a long turn about $${option.longTurnUsd.toFixed(2)}. Usage shows the host serving now.`;
}

/** The size kept when the Snapshot model changes: the same one if the new model has it, else its smallest. */
function sizeFor(option: ImageModelOption | undefined, size: SnapshotSize): SnapshotSize {
    if (!option || option.sizes.some((entry) => entry.size === size)) return size;
    return option.sizes[0]?.size ?? '1K';
}
type NumberKey = 'textCreditCapUsd' | 'textLowCreditPercent' | 'imageCreditCapUsd' | 'imageLowCreditPercent';

/** Sends one changed setting; the API changes only the fields it is sent. */
const saveSetting = (fields: Partial<Omit<Settings, 'updatedAt'>>) => () =>
    apiSend<SettingsResponse>('PUT', '/settings', fields);

/** Ignores the answer: the fields keep what the user typed. */
const keepTyped = () => {};

/** A percent of a pool: a whole number from 0 to 100, as the API takes it. */
function checkPercent(text: string): number | string {
    const value = Number(text);
    if (text.trim() === '' || !Number.isInteger(value) || value < 0 || value > 100) {
        return 'Enter a whole number from 0 to 100.';
    }
    return value;
}

/** A pool's size in USD: 0 or more, to the cent, as the API takes it. Checked as typed, so 0.07 stays 0.07. */
function checkUsd(text: string): number | string {
    if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text.trim())) return 'Enter an amount of 0 or more, to the cent.';
    return Number(text);
}

const NUMBER_KINDS = {
    percent: { check: checkPercent, max: 100, step: 1 },
    usd: { check: checkUsd, max: undefined, step: 0.01 },
};

function ModelSelect({
    id,
    label,
    value,
    options,
    note,
    onChange,
}: {
    id: string;
    label: string;
    value: string;
    options: ModelOption[];
    /** A line under the select, read with it. */
    note?: string;
    onChange(value: string): void;
}) {
    const noteId = `${id}-note`;
    return (
        <div className="field">
            <label htmlFor={id}>{label}</label>
            <select
                id={id}
                value={value}
                aria-describedby={note ? noteId : undefined}
                onChange={(event) => onChange(event.target.value)}
            >
                {options.map((option) => (
                    <option key={option.id} value={option.id}>
                        {option.label}
                    </option>
                ))}
            </select>
            {note && (
                <p id={noteId} className="muted">
                    {note}
                </p>
            )}
        </div>
    );
}

/**
 * A numeric setting, saved once it holds a valid value (spec: "Saving"). An invalid value
 * shows its error here and is not sent; the field keeps what was typed either way.
 */
function NumberField({
    id,
    label,
    initial,
    min,
    max,
    step,
    check,
    onValid,
    onInvalid,
}: {
    id: string;
    label: string;
    initial: number;
    min: number;
    max?: number;
    step: number;
    check(text: string): number | string;
    onValid(value: number): void;
    /** The field holds a value that must not be sent, nor the one typed before it. */
    onInvalid(): void;
}) {
    const [text, setText] = useState(String(initial));
    const [error, setError] = useLaterError();
    const errorId = `${id}-error`;

    const change = (next: string) => {
        setText(next);
        const checked = check(next);
        if (typeof checked === 'string') {
            setError(checked);
            onInvalid();
            return;
        }
        setError(null);
        onValid(checked);
    };

    return (
        <div className="field my-0">
            <label htmlFor={id}>{label}</label>
            <input
                id={id}
                type="number"
                inputMode="decimal"
                value={text}
                min={min}
                max={max}
                step={step}
                aria-invalid={error !== null}
                aria-describedby={error ? errorId : undefined}
                onChange={(event) => change(event.target.value)}
            />
            {error && (
                <p id={errorId} role="alert" className="field-error">
                    {error}
                </p>
            )}
        </div>
    );
}

/** A group's heading: small capitals over its cards, so whose a setting is reads at a glance (audit M14). */
const GROUP_HEADING = 'm-0 mb-1 px-1 text-xs font-semibold tracking-wide text-muted uppercase';

/**
 * A group of Settings cards under one heading (docs/ui-audit-2026-11-13.md, M14): this device, your
 * writing, the Owner's for everyone, your account. Cards' titles sit a level under it.
 */
function SettingsGroup({
    id,
    title,
    note,
    children,
}: {
    id: string;
    title: string;
    note?: string;
    children: ReactNode;
}) {
    return (
        <section aria-labelledby={id} id={`${id}-group`} className="mb-6 scroll-mt-32">
            <h2 id={id} className={GROUP_HEADING}>
                {title}
            </h2>
            {note && <p className="mt-0 mb-2 px-1 text-sm text-muted">{note}</p>}
            {children}
        </section>
    );
}

/** A jump chip: a 44px pill that scrolls to one group of Settings. */
function JumpChip({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a
            href={href}
            className="inline-flex min-h-11 flex-none items-center rounded-full border border-line px-4 text-sm font-semibold whitespace-nowrap text-text no-underline active:bg-surface-raised"
        >
            {children}
        </a>
    );
}

/** Every setting saves as it changes, with the status in the page header. */
function SettingsForm({ initial, autosave }: { initial: SettingsResponse; autosave: Autosave }) {
    const { isOwner } = useAccount();
    // The play model when the page opened: a different one now is a Drift risk.
    const [loadedPlayModel] = useState(
        initial.settings.playProvider === 'nanogpt' && initial.settings.nanoGptPlayModel
            ? initial.settings.nanoGptPlayModel
            : initial.settings.playModel,
    );
    const playText = usePlayText(initial.settings, autosave);
    const [models, setModels] = useState<Record<ModelKey, string>>({
        playModel: initial.settings.playModel,
        imageModel: initial.settings.imageModel,
    });
    const [snapshotSize, setSnapshotSize] = useState<SnapshotSize>(initial.settings.snapshotSize);
    const [pictureRating, setPictureRating] = useState<PictureRating>(initial.settings.pictureRating);
    // The pools' sizes as typed, for the Credit card's folded line.
    const [caps, setCaps] = useState({
        text: initial.settings.textCreditCapUsd,
        image: initial.settings.imageCreditCapUsd,
    });
    const imageOption = initial.imageModels.find((option) => option.id === models.imageModel);
    const builtinOption = initial.playModels.find((option) => option.id === models.playModel);
    // On NanoGPT the chosen model is the Play model: its own name, privacy and Sampling.
    const onNano = playText.provider === 'nanogpt';
    const nanoOption =
        onNano && playText.selected && playText.nano.list ? nanoPlayOption(playText.selected, playText.nano.list) : undefined;
    const playOption = onNano ? nanoOption : builtinOption;
    const playId = onNano && playText.model ? playText.model : models.playModel;
    const playLabel = onNano ? (playOption?.label ?? playText.model ?? 'NanoGPT, no model yet') : (builtinOption?.label ?? models.playModel);

    const changeModel = (key: ModelKey, value: string) => {
        setModels((current) => ({ ...current, [key]: value }));
        if (key === 'imageModel') {
            changeSnapshot(
                value,
                sizeFor(
                    initial.imageModels.find((option) => option.id === value),
                    snapshotSize,
                ),
            );
            return;
        }
        autosave.queue(`settings.${key}`, saveSetting({ [key]: value }), keepTyped);
    };

    // The model and its size go together: the API refuses a size the model is not drawn at.
    const changeSnapshot = (imageModel: string, size: SnapshotSize) => {
        setSnapshotSize(size);
        autosave.queue('settings.snapshot', saveSetting({ imageModel, snapshotSize: size }), keepTyped);
    };

    const changeRating = (rating: PictureRating) => {
        setPictureRating(rating);
        autosave.queue('settings.pictureRating', saveSetting({ pictureRating: rating }), keepTyped);
    };

    const numberField = (key: NumberKey, id: string, label: string, kind: keyof typeof NUMBER_KINDS) => (
        <NumberField
            id={id}
            label={label}
            initial={initial.settings[key]}
            min={0}
            max={NUMBER_KINDS[kind].max}
            step={NUMBER_KINDS[kind].step}
            check={NUMBER_KINDS[kind].check}
            onValid={(value) => {
                if (key === 'textCreditCapUsd') setCaps((current) => ({ ...current, text: value }));
                if (key === 'imageCreditCapUsd') setCaps((current) => ({ ...current, image: value }));
                autosave.queue(`settings.${key}`, saveSetting({ [key]: value }), keepTyped);
            }}
            onInvalid={() => autosave.cancel(`settings.${key}`)}
        />
    );

    return (
        <>
            <SettingsGroup
                id="settings-writing"
                title="Your writing"
                note="For every Story you play, wherever you sign in."
            >
                <AppSavedRepliesCard autosave={autosave} />
                <AppReplaceRulesCard autosave={autosave} />
                <AppHardLimitsCard autosave={autosave} />
            </SettingsGroup>

            {/* The Owner chooses the Models, Sampling and credit settings for everyone (.scratch/accounts/spec.md). */}
            {isOwner && (
                <SettingsGroup
                    id="settings-owner"
                    title="Owner · for everyone"
                    note="Only you, the Owner, can change these. They apply to everyone who plays."
                >
                    <ModelsCard
                        initial={initial}
                        autosave={autosave}
                        playName={playOption && onNano ? `${playOption.label} · NanoGPT` : playLabel}
                        playFlags={[
                            ...(playOption?.zdr === false ? ['Not private.'] : []),
                            // Shown on the closed row too, so a changed model is not missed.
                            ...(playId !== loadedPlayModel ? ['Drift risk'] : []),
                        ]}
                        onSaved={(saved) => {
                            setSnapshotSize(saved.snapshotSize);
                            setModels((current) => ({ ...current, imageModel: saved.imageModel }));
                        }}
                        play={
                            <>
                                <PlayModelControl
                                    text={playText}
                                    providers={initial.playProviders ?? []}
                                    builtin={
                                        <>
                                            <ModelSelect
                                                id="play-model"
                                                label="Play model"
                                                value={models.playModel}
                                                options={initial.playModels}
                                                note={builtinOption && priceLine(builtinOption)}
                                                onChange={(value) => changeModel('playModel', value)}
                                            />
                                            {builtinOption?.zdr === false && (
                                                <p role="note" className="warning">
                                                    <strong>Not private.</strong> {builtinOption.label} cannot run with
                                                    Zero Data Retention, so its maker may use Chat text, including
                                                    mature Stories, to train its models. Other models keep it private.
                                                </p>
                                            )}
                                        </>
                                    }
                                />
                                {playId !== loadedPlayModel && (
                                    <p role="alert" className="warning">
                                        <strong>Drift warning.</strong> A different model plays Characters differently.
                                        Chats whose last reply came from the old model will show a Drift notice before
                                        the next send.
                                    </p>
                                )}
                                {playOption && (
                                    <SamplingFold
                                        option={playOption}
                                        initial={initial.settings.samplers}
                                        autosave={autosave}
                                    />
                                )}
                            </>
                        }
                    />

                    <section className="card">
                        <div className="field">
                            <label htmlFor="snapshot-size">Snapshot size</label>
                            <select
                                id="snapshot-size"
                                value={snapshotSize}
                                aria-describedby={
                                    imageOption && imageOption.sizes.length < 2 ? 'snapshot-size-note' : undefined
                                }
                                onChange={(event) =>
                                    changeSnapshot(models.imageModel, event.target.value as SnapshotSize)
                                }
                            >
                                {(imageOption?.sizes ?? [{ size: snapshotSize, priceUsd: 0 }]).map((entry) => (
                                    <option key={entry.size} value={entry.size}>
                                        {/* A size on a plan (Qwen Image 3 Pro on Alibaba) costs no money: its size alone. */}
                                        {entry.priceUsd === 0
                                            ? entry.size
                                            : `${entry.size} · $${entry.priceUsd.toFixed(2)}`}
                                    </option>
                                ))}
                            </select>
                            {imageOption && imageOption.sizes.length < 2 && (
                                <p id="snapshot-size-note" className="muted">
                                    This model draws at 1K only.
                                </p>
                            )}
                        </div>
                    </section>

                    <section className="card">
                        <div className="field">
                            <label htmlFor="picture-rating">Picture rating</label>
                            <select
                                id="picture-rating"
                                value={pictureRating}
                                aria-describedby="picture-rating-note"
                                onChange={(event) => changeRating(event.target.value as PictureRating)}
                            >
                                <option value="16+">16+</option>
                                <option value="18+">18+</option>
                            </select>
                            <p id="picture-rating-note" className="muted">
                                {pictureRating === '16+'
                                    ? 'Snapshots stay at fanservice, with no nudity, unless the story itself turns explicit.'
                                    : 'Snapshots may show whatever the scene does.'}
                            </p>
                        </div>
                    </section>

                    <PeopleCard />

                    <SettingsCard
                        foldKey="settings:credit"
                        headingId="settings-credit-heading"
                        title="Credit"
                        summary={`Text ${usd(caps.text)} · Picture and voice ${usd(caps.image)}`}
                    >
                        <p className="muted">
                            Warn when a pool&apos;s remaining credit is at or below this share of what it holds when
                            topped up. Usage shows how much is left.
                        </p>
                        <p className="mt-0 mb-3">
                            <Link href="/usage" className="inline-flex min-h-11 items-center">
                                Go to Usage
                            </Link>
                        </p>
                        {/* One column on a phone, so no label runs past two lines; the boxes of a row line up from 480px (audit L22). */}
                        <div className="mb-3 grid grid-cols-1 items-end gap-3 min-[30rem]:grid-cols-2">
                            {numberField('textCreditCapUsd', 'text-cap', 'Text credit pool (USD)', 'usd')}
                            {numberField(
                                'textLowCreditPercent',
                                'text-threshold',
                                'Text credit warning (%)',
                                'percent',
                            )}
                        </div>
                        <div className="grid grid-cols-1 items-end gap-3 min-[30rem]:grid-cols-2">
                            {numberField(
                                'imageCreditCapUsd',
                                'image-cap',
                                'Picture and voice credit pool (USD)',
                                'usd',
                            )}
                            {numberField(
                                'imageLowCreditPercent',
                                'image-threshold',
                                'Picture and voice credit warning (%)',
                                'percent',
                            )}
                        </div>
                    </SettingsCard>
                </SettingsGroup>
            )}
        </>
    );
}

export default function SettingsPage() {
    const settings = useApiQuery<SettingsResponse>('/settings');
    const autosave = useAutosave();
    const backup = useBackupStatus();
    const { status, isOwner } = useAccount();
    // The rest has arrived (or failed): Account goes under it, so nothing lands on top of Sign out.
    const settled = settings.status === 'error' || (settings.status === 'ready' && backup !== undefined);

    return (
        <main>
            <div className="sticky top-0 z-sticky mb-2 bg-across">
                <div className="page-header mb-0 py-2">
                    <h1>Settings</h1>
                    {settings.status === 'ready' && (
                        <div className="flex items-center gap-2">
                            <SaveStatus state={autosave.state} />
                        </div>
                    )}
                </div>
                {/* A phone's way down a long page: each group's chip scrolls to it (brief 2026-12-08-settings-usage, 4.3). */}
                {settings.status === 'ready' && (
                    <nav aria-label="Jump to" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2 lg:hidden">
                        <JumpChip href="#settings-device-group">This device</JumpChip>
                        <JumpChip href="#settings-writing-group">Your writing</JumpChip>
                        {isOwner && <JumpChip href="#settings-owner-group">Owner</JumpChip>}
                    </nav>
                )}
            </div>
            <p className="mt-0 mb-4 text-md text-muted">Changes save by themselves.</p>
            {/*
             * This device's settings come first: they are there at once, so nothing that loads after
             * them (the form, the backup banner) pushes them down under a finger. The banner and the
             * form wait for each other, so neither arrives above the other once it shows (audit M38).
             * Then your writing, the Owner's settings for everyone, and your Account (audit M14).
             */}
            <SettingsGroup id="settings-device" title="This device">
                <ThemeSetting />
                <TextSizeSetting />
                <ThreadPicturesSetting />
                <ThreadTextSetting />
                <ReplyCostSetting />
                {/* Last in the group: it shows only once the server says alerts are set up. */}
                <AlertsSetting />
            </SettingsGroup>
            {(settings.status === 'loading' || backup === undefined) && settings.status !== 'error' && (
                <Loading label="Loading Settings…" className="card" />
            )}
            {backup !== undefined && settings.status !== 'loading' && <BackupBannerView status={backup} />}
            {settings.status === 'error' && (
                <ErrorState title="Couldn't load Settings." error={settings.error} onRetry={settings.retry} />
            )}
            {settings.status === 'ready' && backup !== undefined && (
                <SettingsForm initial={settings.data} autosave={autosave} />
            )}
            {/* Last: signing out is the rarest thing done here (audit M14). */}
            {settled && status?.required && status.account && (
                <SettingsGroup id="settings-account" title="Account">
                    <SignOutSetting />
                </SettingsGroup>
            )}
        </main>
    );
}
