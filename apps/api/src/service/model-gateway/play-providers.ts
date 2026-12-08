import type { PlayModel, SamplerParam } from './model-gateway.js';

/**
 * Where the play model is chosen from (.scratch/task-model-routes/spec.md, "Text"): the app's own list
 * (PLAY_MODELS, as before) or any text model on the user's NanoGPT subscription.
 */
export const PLAY_PROVIDERS = ['builtin', 'nanogpt'] as const;
export type PlayProviderId = (typeof PLAY_PROVIDERS)[number];

export const PLAY_PROVIDER_LABELS: Record<PlayProviderId, string> = {
    builtin: 'Built-in list',
    nanogpt: 'NanoGPT subscription',
};

/** One play provider as Settings offers it. */
export interface PlayProviderOffer {
    id: PlayProviderId;
    label: string;
    /** Whether it can be chosen here: NanoGPT needs its key and `nanogpt` in TEXT_HOSTS. */
    available: boolean;
}

/**
 * The safe defaults every model taken from NanoGPT's list plays with (the spec): only these samplers,
 * on the same kinds as the built-in models; GLM-5.3 wherever NanoGPT cannot serve the call.
 */
export const NANOGPT_PLAY_SAMPLERS: readonly SamplerParam[] = ['temperature', 'topP'];
export const NANOGPT_PLAY_STAND_IN: PlayModel = 'glm-5.3';

/**
 * The least context a listed model needs to be chosen: the turn's prompt budget (TURN_PROMPT_TOKEN_BUDGET,
 * 32,000) and room for the reply and its thinking. 260 of the 299 models listed on 2026-12-08 have it.
 */
export const MIN_PLAY_CONTEXT_TOKENS = 40_000;

/** Reasoning efforts NanoGPT names, least first. */
export const NANOGPT_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type NanoGptEffort = (typeof NANOGPT_EFFORTS)[number];

/** One text model from NanoGPT's subscription list, with what the app sends it. */
export interface NanoGptPlayModel {
    /** NanoGPT's id, as saved in Settings and recorded in UsageRecords. */
    id: string;
    name: string;
    contextLength: number;
    /** NanoGPT's list price, for display: the subscription pays it while the Weekly allowance lasts. */
    priceUsdPerMillion: { input: number; output: number };
    /** Whether it thinks; such a model gets the least effort it lists and room to think. */
    reasoning: boolean;
    /** The `reasoning_effort` it is sent. */
    reasoningEffort: NanoGptEffort;
    /** Whether it keeps to a JSON answer; a play call that needs JSON goes to GLM-5.3 when it does not. */
    structuredOutput: boolean;
    /** Whether calls require a Zero Data Retention route: only for the few the app checked; Settings shows `Not private.` otherwise. */
    zdr: boolean;
    /** Whether its context holds a turn (MIN_PLAY_CONTEXT_TOKENS); only such a model can be chosen. */
    fitsTurns: boolean;
}

export interface NanoGptPlayList {
    models: NanoGptPlayModel[];
    status: { listFetchedAt: string | null; listFailed: boolean };
}

/**
 * The least effort in a model's list. A model that does not think gets `none`; one that thinks but
 * lists no efforts gets `low`, which every thinking model on NanoGPT took in the app's calls.
 */
export function leastEffort(reasoning: boolean, efforts: readonly string[] | null | undefined): NanoGptEffort {
    if (!reasoning) return 'none';
    const listed = NANOGPT_EFFORTS.filter((effort) => efforts?.includes(effort));
    return listed[0] ?? 'low';
}

/** The Settings fields that name the play model. */
export interface PlayChoice {
    playModel: PlayModel;
    playProvider: PlayProviderId;
    nanoGptPlayModel: string | null;
}

/**
 * The play model turns are written with, as AI Messages record it: the NanoGPT model when that
 * provider is chosen, else the built-in one. (A NanoGPT model that has left the list plays as
 * DEFAULT_PLAY_MODEL; the Drift notice then shows the change.)
 */
export function chosenPlayModel(choice: PlayChoice): string {
    return choice.playProvider === 'nanogpt' && choice.nanoGptPlayModel ? choice.nanoGptPlayModel : choice.playModel;
}
