'use client';

import { ReactNode, useId, useMemo, useState } from 'react';

import { CheckIcon, ChevronDownIcon } from '@/components/icons';
import { SettingsCard } from '@/components/settings/settings-card';
import { Sheet } from '@/components/sheet/sheet';
import { Autosave } from '@/components/story-editor/autosave';
import { ApiError, apiSend } from '@/lib/api';
import { ImageProvider, ImageProviderModel, ImageRoute, ImageRoutes, ImageSlot, Settings, SettingsResponse } from '@/lib/types';
import { useWideScreen } from '@/lib/use-wide-screen';

/** The picture jobs, in the order Settings lists them: Snapshot first, since the others follow it. */
const SLOTS: Array<{ slot: ImageSlot; name: string }> = [
    { slot: 'snapshot', name: 'Snapshot' },
    { slot: 'expression', name: 'Expression' },
    { slot: 'place', name: 'Place picture' },
    { slot: 'outfit_sprite', name: 'Outfit cut-out' },
    { slot: 'wardrobe', name: 'Wardrobe' },
];

/** The jobs that always draw from a Reference image, so a model that cannot take one is never listed there. */
const NEEDS_PICTURE: ImageSlot[] = ['expression', 'outfit_sprite', 'wardrobe'];

/** The provider's own name, as the owner says it. */
const PROVIDER_NAME: Record<string, string> = {
    venice: 'Venice',
    nanogpt: 'NanoGPT',
    alibaba: 'Alibaba',
    modelscope: 'ModelScope',
};

const QUOTA_CODE = '429.001.007';
const SEARCH_FROM = 8;

const providerName = (provider: ImageProvider | undefined, id: string) =>
    PROVIDER_NAME[id] ?? provider?.label ?? id;

/** The models a job may use from a provider: the ones offered for it, and only ones that edit a picture where one is always sent. */
function eligible(provider: ImageProvider, slot: ImageSlot): ImageProviderModel[] {
    return provider.models.filter(
        (model) =>
            (!model.onlyOn || model.onlyOn.includes(slot)) && (!NEEDS_PICTURE.includes(slot) || model.takesReference),
    );
}

const TAG = 'rounded-full px-2 py-0.5 text-xs leading-4 font-semibold whitespace-nowrap';

export function Tag({ kind, children }: { kind: 'muted' | 'free' | 'warning'; children: ReactNode }) {
    const look =
        kind === 'warning'
            ? 'border border-warning-line bg-warning-surface text-warning'
            : kind === 'free'
              ? 'bg-ok-surface text-ok-text'
              : 'bg-surface-raised text-muted';
    return <span className={`${TAG} ${look}`}>{children}</span>;
}

/** The plain-words tags of one model (brief 2026-12-08-settings-usage, 13.4). */
function ModelTags({ model, custom }: { model?: ImageProviderModel; custom?: boolean }) {
    if (!model) {
        return (
            <>
                {custom && <Tag kind="muted">Custom</Tag>}
            </>
        );
    }
    return (
        <>
            {model.takesReference ? <Tag kind="muted">Takes pictures</Tag> : <Tag kind="muted">Text only</Tag>}
            {model.free && !/^Paid/.test(model.priceNote) && <Tag kind="free">Free</Tag>}
            {model.takesReference && model.maxReferences === 1 && <Tag kind="muted">One picture only</Tag>}
        </>
    );
}

interface Found {
    provider: ImageProvider | undefined;
    model: ImageProviderModel | undefined;
    /** A model the provider's list does not have: a typed ModelScope id, or one no longer offered. */
    unlisted: 'custom' | 'gone' | null;
}

function find(providers: ImageProvider[], route: ImageRoute): Found {
    const provider = providers.find((item) => item.id === route.provider);
    const model = provider?.models.find((item) => item.id === route.model);
    if (model || !provider) return { provider, model, unlisted: provider ? null : 'gone' };
    return { provider, model, unlisted: provider.anyModelId ? 'custom' : 'gone' };
}

/** The label of a route's model, and where it runs: `Qwen Image 3 Pro · Alibaba`. */
function routeLine(providers: ImageProvider[], route: ImageRoute | null): string {
    if (!route) return 'Same as Snapshot';
    const { provider, model } = find(providers, route);
    return `${model?.label ?? route.model} · ${providerName(provider, route.provider)}`;
}

function TaskRow({
    id,
    name,
    summary,
    flags,
    open,
    onToggle,
    children,
}: {
    id: string;
    name: string;
    summary: string;
    /** Words in the warning look that show on the closed row, so nothing hides inside it. */
    flags: string[];
    open: boolean;
    onToggle(): void;
    children: ReactNode;
}) {
    return (
        <div className="border-t border-line first:border-t-0">
            <h4 className="m-0 text-[length:inherit]">
                <button
                    type="button"
                    className="group bare-button flex min-h-14 w-full items-center gap-2 rounded-[0.6rem] py-1 text-left text-text [-webkit-tap-highlight-color:transparent] active:bg-surface-raised"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={onToggle}
                >
                    <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-bold">{name}</span>
                        <span className="text-sm font-normal text-muted [overflow-wrap:anywhere]">{summary}</span>
                        {flags.length > 0 && (
                            <span className="mt-1 flex flex-wrap gap-1">
                                {flags.map((flag) => (
                                    <Tag key={flag} kind="warning">
                                        {flag}
                                    </Tag>
                                ))}
                            </span>
                        )}
                    </span>
                    <ChevronDownIcon
                        size={20}
                        strokeWidth={2.2}
                        className={`flex-none text-muted motion-safe:transition-transform motion-safe:duration-150 ${open ? 'rotate-180' : ''}`}
                    />
                </button>
            </h4>
            <div id={id} hidden={!open} className="pb-2">
                {children}
            </div>
        </div>
    );
}

/** The model list of one provider, in a sheet: a search box on a long list, and a typed id where the host takes any. */
function ModelSheet({
    title,
    provider,
    models,
    current,
    onPick,
    onClose,
}: {
    title: string;
    provider: ImageProvider;
    models: ImageProviderModel[];
    current: string | null;
    onPick(model: string): void;
    onClose(): void;
}) {
    const [search, setSearch] = useState('');
    const [typed, setTyped] = useState('');
    const needle = search.trim().toLowerCase();
    const shown = models.filter((model) => !needle || `${model.label} ${model.id}`.toLowerCase().includes(needle));
    const typedId = typed.trim();
    // A saved id the list lacks is shown at the top, tagged, so it can be seen and kept.
    const extra = current && !models.some((model) => model.id === current) ? current : null;
    return (
        <Sheet label={title} title={title} onClose={onClose}>
            {(models.length > SEARCH_FROM || provider.anyModelId) && (
                <div className="sticky top-0 z-10 -mx-1 bg-surface px-1 pb-2">
                    <input
                        type="search"
                        aria-label="Search models"
                        placeholder="Search models"
                        className="min-h-11 w-full rounded-lg border border-field-line bg-bg px-3 text-text"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </div>
            )}
            {provider.anyModelId && (
                <div className="mb-2 flex items-end gap-2">
                    <div className="field my-0 flex-1">
                        <label htmlFor="route-typed-id">Type a model id</label>
                        <input
                            id="route-typed-id"
                            value={typed}
                            autoCapitalize="off"
                            autoCorrect="off"
                            spellCheck={false}
                            placeholder="owner/name"
                            onChange={(event) => setTyped(event.target.value)}
                        />
                    </div>
                    <button
                        type="button"
                        className="button min-h-11"
                        disabled={typedId === ''}
                        onClick={() => onPick(typedId)}
                    >
                        Use
                    </button>
                </div>
            )}
            {provider.status.listFailed && (
                <p className="muted m-0 mb-2">Could not load the list. Showing the built-in list.</p>
            )}
            <ul className="m-0 list-none p-0">
                {extra && (
                    <li className="border-t border-line">
                        <ModelChoice
                            label={extra}
                            tags={<Tag kind="muted">Custom</Tag>}
                            checked
                            onClick={() => onPick(extra)}
                        />
                    </li>
                )}
                {shown.map((model) => (
                    <li key={model.id} className="border-t border-line">
                        <ModelChoice
                            label={model.label}
                            note={model.priceNote}
                            tags={<ModelTags model={model} />}
                            checked={model.id === current}
                            onClick={() => onPick(model.id)}
                        />
                    </li>
                ))}
            </ul>
            {shown.length === 0 && <p className="muted">No model matches “{search.trim()}”.</p>}
        </Sheet>
    );
}

export function ModelChoice({
    label,
    note,
    tags,
    checked,
    disabled,
    onClick,
}: {
    label: string;
    note?: string;
    tags: ReactNode;
    checked: boolean;
    /** Shown but not to be chosen. */
    disabled?: boolean;
    onClick(): void;
}) {
    return (
        <button
            type="button"
            className="bare-button flex min-h-14 w-full items-center gap-2 py-2 text-left text-text active:bg-surface-raised"
            aria-pressed={checked}
            disabled={disabled}
            onClick={onClick}
        >
            <span className={`flex min-w-0 flex-1 flex-col gap-1 ${disabled ? 'opacity-60' : ''}`}>
                <span className="font-semibold [overflow-wrap:anywhere]">{label}</span>
                {note && <span className="text-xs text-muted">{note}</span>}
                <span className="flex flex-wrap gap-1">{tags}</span>
            </span>
            {checked && <CheckIcon size={20} strokeWidth={2.4} className="flex-none text-accent-text" />}
        </button>
    );
}

interface Problem {
    code: string;
    message: string;
}

/**
 * The Models card (brief 2026-12-08-settings-usage, 13): each job is a row that folds, with its
 * provider and then its model. Picture rows are chosen here; the Play model row is the caller's,
 * until the text hosts can be chosen too.
 */
export function ModelsCard({
    initial,
    autosave,
    play,
    playName,
    playFlags,
    onSaved,
}: {
    initial: SettingsResponse;
    autosave: Autosave;
    /** The Play model's controls, as they were: its select, notes and Sampling. */
    play: ReactNode;
    /** The Play model's label, for the closed lines. */
    playName: string;
    playFlags: string[];
    /** The Settings the API sent back after a picture route was saved. */
    onSaved(settings: Settings): void;
}) {
    const wide = useWideScreen();
    const baseId = useId();
    const providers = useMemo(() => initial.imageProviders ?? [], [initial.imageProviders]);
    const [routes, setRoutes] = useState<ImageRoutes>(initial.settings.imageRoutes);
    const [opened, setOpened] = useState<Record<string, boolean>>({});
    const [problems, setProblems] = useState<Partial<Record<ImageSlot, Problem>>>({});
    const [picking, setPicking] = useState<ImageSlot | null>(null);

    const rowIds = ['play', ...SLOTS.map((item) => item.slot)];
    // A row with a problem opens to say it, until it is folded by hand; its closed row keeps the problem's tag.
    const isOpen = (key: string, problem: boolean) => opened[key] ?? (problem || (wide && (key === 'play' || key === 'snapshot')));
    const toggle = (key: string) => {
        const next = !isOpen(key, Boolean(problems[key as ImageSlot]));
        // A phone has room for one open row; a wide screen keeps what is open.
        setOpened((current) =>
            wide ? { ...current, [key]: next } : Object.fromEntries(rowIds.map((id) => [id, id === key && next])),
        );
    };

    const save = (slot: ImageSlot, route: ImageRoute | null) => {
        const before = routes;
        setRoutes((current) => ({ ...current, [slot]: route }));
        setProblems((current) => ({ ...current, [slot]: undefined }));
        autosave.queue<SettingsResponse | undefined>(
            `settings.route.${slot}`,
            async () => {
                try {
                    return await apiSend<SettingsResponse>('PUT', '/settings', { imageRoutes: { [slot]: route } });
                } catch (error) {
                    if (error instanceof ApiError) {
                        setProblems((current) => ({ ...current, [slot]: { code: error.code, message: error.message } }));
                        // What the owner picked did not take: the row shows what is still set.
                        setRoutes(before);
                    }
                    throw error;
                }
            },
            (response) => {
                if (response) {
                    setRoutes(response.settings.imageRoutes);
                    onSaved(response.settings);
                }
            },
            () => {},
        );
    };

    const snapshot = routes.snapshot;
    const rowFlags = (slot: ImageSlot): string[] => {
        const route = routes[slot];
        if (!route) return [];
        return find(providers, route).unlisted === 'gone' ? ['No longer offered'] : [];
    };
    const flagged = SLOTS.flatMap((item) => rowFlags(item.slot));
    const quota = SLOTS.some((item) => problems[item.slot]?.code === QUOTA_CODE);
    const cardFlags = [...new Set([...playFlags, ...flagged, ...(quota ? ["Today's free quota is used up."] : [])])];
    const summary = (
        <>
            Play {playName} · Snapshot {snapshot ? routeLine(providers, snapshot) : 'not set'}
            {cardFlags.length > 0 && <> · {cardFlags.join(' · ')}</>}
        </>
    );

    return (
        <SettingsCard foldKey="settings:models" headingId="settings-models-heading" title="Models" summary={summary}>
            <p className="muted mt-0">Pick where each job runs. Pictures left empty follow Snapshot.</p>

            <TaskRow
                id={`${baseId}-play`}
                name="Play model"
                summary={playName}
                flags={playFlags}
                open={isOpen('play', false)}
                onToggle={() => toggle('play')}
            >
                {play}
            </TaskRow>

            <h4 className="mt-3 mb-0 border-t border-line pt-3 text-sm font-bold text-muted">Pictures</h4>
            {SLOTS.map(({ slot, name }) => {
                const route = routes[slot];
                const problem = problems[slot];
                const found = route ? find(providers, route) : null;
                const chosen = route ? providers.find((item) => item.id === route.provider) : undefined;
                const needsPicture = NEEDS_PICTURE.includes(slot);
                const key = `${baseId}-${slot}`;
                const quotaHit = problem?.code === QUOTA_CODE;
                const flags = [...rowFlags(slot), ...(quotaHit ? ["Today's free quota is used up."] : [])];
                return (
                    <TaskRow
                        key={slot}
                        id={key}
                        name={name}
                        summary={routeLine(providers, route)}
                        flags={flags}
                        open={isOpen(slot, Boolean(problem))}
                        onToggle={() => toggle(slot)}
                    >
                        {quotaHit && (
                            <div role="status" className="warning">
                                <strong>Today&apos;s free quota is used up.</strong>
                                <span className="muted block">
                                    Pictures on ModelScope work again tomorrow. Pick another provider to draw now.
                                </span>
                            </div>
                        )}
                        {problem && !quotaHit && (
                            <p role="alert" className="warning">
                                {problem.message}
                            </p>
                        )}
                        <div className="grid items-start gap-x-3 lg:grid-cols-2">
                            <div className="field">
                                <label htmlFor={`${key}-provider`}>Provider</label>
                                <select
                                    id={`${key}-provider`}
                                    aria-label={`${name} provider`}
                                    value={route?.provider ?? ''}
                                    onChange={(event) => {
                                        const id = event.target.value;
                                        if (id === '') return save(slot, null);
                                        const provider = providers.find((item) => item.id === id);
                                        const first = provider && eligible(provider, slot)[0];
                                        if (first) save(slot, { provider: id, model: first.id });
                                    }}
                                >
                                    {slot !== 'snapshot' && <option value="">Same as Snapshot</option>}
                                    {providers.map((provider) => {
                                        const usable = provider.available && eligible(provider, slot).length > 0;
                                        return (
                                            <option
                                                key={provider.id}
                                                value={provider.id}
                                                disabled={!usable && provider.id !== route?.provider}
                                            >
                                                {providerName(provider, provider.id)}
                                                {provider.available ? '' : ' (not set up)'}
                                            </option>
                                        );
                                    })}
                                </select>
                                {needsPicture && (
                                    <p className="muted m-0">
                                        Needs a picture, so only models that take one are listed.
                                    </p>
                                )}
                            </div>
                            {route && chosen && (
                                <div className="field">
                                    <span className="text-sm font-semibold text-muted" id={`${key}-model-label`}>
                                        Model
                                    </span>
                                    <button
                                        type="button"
                                        className="bare-button flex min-h-12 w-full items-center gap-2 rounded-lg border border-field-line bg-bg px-[0.625rem] py-2 text-left text-text"
                                        aria-label={`${name} model`}
                                        aria-describedby={`${key}-model-note`}
                                        aria-haspopup="dialog"
                                        onClick={() => setPicking(slot)}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                                            <span className="[overflow-wrap:anywhere]">
                                                {found?.model?.label ?? route.model}
                                            </span>
                                            <span className="flex flex-wrap gap-1">
                                                <ModelTags model={found?.model} custom={found?.unlisted === 'custom'} />
                                                {found?.unlisted === 'gone' && <Tag kind="warning">No longer offered</Tag>}
                                            </span>
                                        </span>
                                        <ChevronDownIcon size={20} strokeWidth={2.2} className="flex-none text-muted" />
                                    </button>
                                    <p id={`${key}-model-note`} className="muted m-0">
                                        {found?.model?.priceNote ?? 'Drawn as saved.'}
                                        {!needsPicture && found?.model && !found.model.takesReference
                                            ? `${found.model.priceNote && !/[.!?]$/.test(found.model.priceNote) ? '.' : ''} Used only when there is no picture to follow.`
                                            : ''}
                                    </p>
                                </div>
                            )}
                        </div>
                        {picking === slot && route && chosen && (
                            <ModelSheet
                                title={`${name} · ${providerName(chosen, chosen.id)}`}
                                provider={chosen}
                                models={eligible(chosen, slot)}
                                current={route.model}
                                onPick={(model) => {
                                    setPicking(null);
                                    if (model !== route.model) save(slot, { provider: chosen.id, model });
                                }}
                                onClose={() => setPicking(null)}
                            />
                        )}
                    </TaskRow>
                );
            })}
        </SettingsCard>
    );
}
