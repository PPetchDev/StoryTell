'use client';

import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { ChevronDownIcon } from '@/components/icons';
import { ModelChoice, Tag } from '@/components/settings/models-card';
import { Sheet } from '@/components/sheet/sheet';
import { Autosave } from '@/components/story-editor/autosave';
import { ApiError, apiFetch, apiSend } from '@/lib/api';
import {
    NanoGptPlayList,
    NanoGptPlayModel,
    PlayModelOption,
    PlayProvider,
    PlayProviderId,
    Settings,
    SettingsResponse,
} from '@/lib/types';

const NOT_SET_UP = '409.001.008';
const NOT_ON_LIST = '422.001.009';

/** Plain words for what the API refuses (docs/error-codes.md). */
function problemWords(error: ApiError): string {
    if (error.code === NOT_SET_UP) return 'NanoGPT is not set up on this server, so it cannot write Chat text yet.';
    if (error.code === NOT_ON_LIST) {
        return 'That model is not on the NanoGPT list now, or it is too small for a turn. Pick another one.';
    }
    return error.message;
}

/** The NanoGPT subscription list, read once when it is first needed. */
export function useNanoGptList(auto: boolean) {
    const [state, setState] = useState<{ list: NanoGptPlayList | null; failed: boolean; loading: boolean }>({
        list: null,
        failed: false,
        loading: false,
    });
    const started = useRef(false);
    const load = useCallback(() => {
        if (started.current) return;
        started.current = true;
        setState({ list: null, failed: false, loading: true });
        apiFetch<NanoGptPlayList>('/settings/nanogpt-play-models')
            .then((list) => setState({ list, failed: list.status.listFailed, loading: false }))
            .catch(() => {
                started.current = false;
                setState({ list: null, failed: true, loading: false });
            });
    }, []);
    useEffect(() => {
        if (auto) load();
    }, [auto, load]);
    return { ...state, load };
}

/** Which host writes Chat text, and which NanoGPT model: saved as it is picked. */
export function usePlayText(initial: Settings, autosave: Autosave) {
    const [provider, setProvider] = useState<PlayProviderId>(initial.playProvider ?? 'builtin');
    const [model, setModel] = useState<string | null>(initial.nanoGptPlayModel ?? null);
    const [problem, setProblem] = useState<string | null>(null);
    const nano = useNanoGptList(provider === 'nanogpt');

    const save = (next: { provider: PlayProviderId; model: string | null }, fields: object) => {
        const before = { provider, model };
        setProvider(next.provider);
        setModel(next.model);
        setProblem(null);
        autosave.queue<SettingsResponse | undefined>(
            'settings.playProvider',
            async () => {
                try {
                    return await apiSend<SettingsResponse>('PATCH', '/settings', fields);
                } catch (error) {
                    if (error instanceof ApiError) {
                        setProblem(problemWords(error));
                        setProvider(before.provider);
                        setModel(before.model);
                    }
                    throw error;
                }
            },
            () => {},
            () => {},
        );
    };

    return {
        provider,
        model,
        problem,
        nano,
        selected: nano.list?.models.find((entry) => entry.id === model),
        /** NanoGPT chosen but no model yet: the sheet opens to pick one. */
        choosing: provider === 'nanogpt' && model === null,
        changeProvider(next: PlayProviderId) {
            if (next === provider) return;
            if (next === 'builtin') save({ provider: 'builtin', model }, { playProvider: 'builtin' });
            else if (model) save({ provider: 'nanogpt', model }, { playProvider: 'nanogpt', nanoGptPlayModel: model });
            else {
                setProblem(null);
                setProvider('nanogpt');
            }
        },
        pick(id: string) {
            save({ provider: 'nanogpt', model: id }, { playProvider: 'nanogpt', nanoGptPlayModel: id });
        },
    };
}

export type PlayText = ReturnType<typeof usePlayText>;

/** The PlayModelOption the Sampling fold wants, built from a NanoGPT model: temperature and top-p only. */
export function nanoPlayOption(model: NanoGptPlayModel, list: NanoGptPlayList): PlayModelOption {
    return {
        id: model.id,
        label: model.name,
        priceUsdPerMillion: { ...model.priceUsdPerMillion, cachedInput: 0 },
        longTurnUsd: 0,
        zdr: model.zdr,
        samplers: list.samplers,
    };
}

function tokens(count: number): string {
    return count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : `${Math.round(count / 1000)}k`;
}

const price = (model: NanoGptPlayModel) =>
    `$${model.priceUsdPerMillion.input.toFixed(2)} in / $${model.priceUsdPerMillion.output.toFixed(2)} out per million tokens`;

/** What a model line says: where it comes from, how much it holds, what it costs. */
const modelLine = (model: NanoGptPlayModel) => `${model.id} · ${tokens(model.contextLength)} tokens · ${price(model)}`;

const SEARCH_ID = 'play-nanogpt-search';

function NanoGptSheet({
    list,
    loading,
    failed,
    current,
    onPick,
    onClose,
}: {
    list: NanoGptPlayList | null;
    loading: boolean;
    failed: boolean;
    current: string | null;
    onPick(id: string): void;
    onClose(): void;
}) {
    const [search, setSearch] = useState('');
    const needle = search.trim().toLowerCase();
    const models = list?.models ?? [];
    const shown = models.filter((model) => !needle || `${model.name} ${model.id}`.toLowerCase().includes(needle));
    return (
        <Sheet label="Play model · NanoGPT subscription" title="Play model · NanoGPT subscription" onClose={onClose}>
            <div className="sticky top-0 z-10 -mx-1 bg-surface px-1 pb-2">
                <input
                    id={SEARCH_ID}
                    type="search"
                    aria-label="Search models"
                    placeholder="Search by name or id"
                    className="min-h-11 w-full rounded-lg border border-field-line bg-bg px-3 text-text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                />
            </div>
            {loading && <p className="muted">Loading the list…</p>}
            {!loading && (failed || models.length === 0) && (
                <p className="muted">Could not load the NanoGPT list. Try again later.</p>
            )}
            {list && models.length > 0 && (
                <p className="muted m-0 mb-2">
                    {models.filter((model) => model.fitsTurns).length} of {models.length} can be chosen. A model needs
                    room for {tokens(list.minContextTokens)} tokens to play a turn.
                </p>
            )}
            <ul className="m-0 list-none p-0">
                {shown.map((model) => (
                    <li key={model.id} className="border-t border-line">
                        <ModelChoice
                            label={model.name}
                            note={modelLine(model)}
                            tags={
                                <>
                                    {!model.zdr && <Tag kind="warning">Not private.</Tag>}
                                    {!model.fitsTurns && <Tag kind="muted">Too small for a turn</Tag>}
                                    {model.fitsTurns && !model.structuredOutput && (
                                        <Tag kind="muted">Story drafts by GLM 5.3</Tag>
                                    )}
                                </>
                            }
                            checked={model.id === current}
                            disabled={!model.fitsTurns}
                            onClick={() => onPick(model.id)}
                        />
                    </li>
                ))}
            </ul>
            {list && shown.length === 0 && models.length > 0 && (
                <p className="muted">No model matches “{search.trim()}”.</p>
            )}
        </Sheet>
    );
}

/**
 * The Play model row: the host first, then its model. The built-in list is the caller's select;
 * the NanoGPT subscription's model is picked from its own searchable list.
 */
export function PlayModelControl({
    text,
    providers,
    builtin,
}: {
    text: PlayText;
    providers: PlayProvider[];
    /** The built-in list's select and its notes. */
    builtin: ReactNode;
}) {
    const [picking, setPicking] = useState(false);
    const { selected, nano } = text;
    const open = picking || text.choosing;
    const all = providers.length > 0 ? providers : [{ id: 'builtin' as const, label: 'Built-in list', available: true }];
    return (
        <>
            <div className="field">
                <label htmlFor="play-provider">Provider</label>
                <select
                    id="play-provider"
                    value={text.provider}
                    onChange={(event) => text.changeProvider(event.target.value as PlayProviderId)}
                >
                    {all.map((provider) => (
                        <option
                            key={provider.id}
                            value={provider.id}
                            disabled={!provider.available && provider.id !== text.provider}
                        >
                            {provider.label}
                            {provider.available ? '' : ' (not set up)'}
                        </option>
                    ))}
                </select>
            </div>
            {text.problem && (
                <p role="alert" className="warning">
                    {text.problem}
                </p>
            )}
            {text.provider === 'builtin' ? (
                builtin
            ) : (
                <>
                    <div className="field">
                        <span className="text-sm font-semibold text-muted">Model</span>
                        <button
                            type="button"
                            className="bare-button flex min-h-12 w-full items-center gap-2 rounded-lg border border-field-line bg-bg px-[0.625rem] py-2 text-left text-text"
                            aria-label="NanoGPT model"
                            aria-haspopup="dialog"
                            onClick={() => {
                                nano.load();
                                setPicking(true);
                            }}
                        >
                            <span className="flex min-w-0 flex-1 flex-col gap-1">
                                <span className="[overflow-wrap:anywhere]">
                                    {selected?.name ?? text.model ?? 'Choose a model'}
                                </span>
                                {selected && !selected.zdr && (
                                    <span className="flex flex-wrap gap-1">
                                        <Tag kind="warning">Not private.</Tag>
                                    </span>
                                )}
                            </span>
                            <ChevronDownIcon size={20} strokeWidth={2.2} className="flex-none text-muted" />
                        </button>
                        <p className="muted m-0">
                            {selected
                                ? modelLine(selected)
                                : 'Runs on your NanoGPT subscription. Its list has the models it offers now.'}
                        </p>
                    </div>
                    {selected && !selected.zdr && (
                        <p role="note" className="warning">
                            <strong>Not private.</strong> {selected.name} cannot run with Zero Data Retention, so its
                            maker may use Chat text, including mature Stories, to train its models. Other models keep it
                            private.
                        </p>
                    )}
                    {selected && !selected.structuredOutput && (
                        <p className="muted">Story drafts and Reply checks are written by GLM 5.3 instead.</p>
                    )}
                </>
            )}
            {open && text.provider === 'nanogpt' && (
                <NanoGptSheet
                    list={nano.list}
                    loading={nano.loading}
                    failed={nano.failed}
                    current={text.model}
                    onPick={(id) => {
                        setPicking(false);
                        if (id !== text.model) text.pick(id);
                    }}
                    onClose={() => {
                        setPicking(false);
                        // Closed with no model: NanoGPT was not chosen after all.
                        if (text.choosing) text.changeProvider('builtin');
                    }}
                />
            )}
        </>
    );
}
