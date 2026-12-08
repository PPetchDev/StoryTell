import { ReplyLength } from '../../model/story/entities/story.entity.js';
import { TextHost } from '../../config/app-config.js';
import {
    modelOnKyrune,
    PLAY_MODEL_CATALOGUE,
    PLAY_MODELS,
    PlayModel,
    SAMPLER_PARAMS,
    SAMPLER_RANGES,
    SamplerParam,
} from '../../service/model-gateway/model-gateway.js';
import { REPLY_LENGTH_WORDS, TURN_PROMPT_TOKEN_BUDGET } from '../chat/turn/prompt.js';
import { MIN_PLAY_CONTEXT_TOKENS, NANOGPT_PLAY_SAMPLERS, NanoGptPlayList, NanoGptPlayModel } from '../../service/model-gateway/play-providers.js';

export interface PlayModelOption {
    id: PlayModel;
    /**
     * Its name. The host is left out: text goes through a chain of hosts (.scratch/text-fallback/spec.md),
     * and Settings says the price is DeepInfra's (docs/ui-audit-2026-11-17.md, M6).
     */
    label: string;
    priceUsdPerMillion: { input: number; output: number; cachedInput: number };
    /** Roughly what a long turn costs: the full turn prompt uncached plus a Long reply, to the cent; 0 on a plan paid by the month (Kyrune). */
    longTurnUsd: number;
    /** The one host that serves it, where only one does (.scratch/glm-flash-uncensored/spec.md, .scratch/kyrune-provider/spec.md); else null. */
    onlyOn: 'nanogpt' | 'kyrune' | null;
    /**
     * False when its calls cannot require Zero Data Retention, so its maker may train on Chat text;
     * Settings warns. Also false while `TEXT_HOSTS` names Kyrune and Kyrune would serve it
     * (.scratch/kyrune-provider/spec.md): Kyrune has no Zero Data Retention.
     */
    zdr: boolean;
    /** The parameters this model is offered, in SAMPLER_PARAMS order. */
    samplers: Array<{ param: SamplerParam; min: number; max: number; step: number; suggested: number | null }>;
}

/**
 * The play models Settings offers, in PLAY_MODELS order, from the catalogue and the `TEXT_HOSTS` chain.
 * A model only Kyrune serves is offered only while the chain names Kyrune (.scratch/kyrune-provider/spec.md).
 */
export function playModelOptions(textHosts: readonly TextHost[] = ['openrouter']): PlayModelOption[] {
    const onKyrune = textHosts.includes('kyrune');
    return PLAY_MODELS.filter((id) => onKyrune || PLAY_MODEL_CATALOGUE[id].onlyOn?.host !== 'kyrune').map((id) => {
        const facts = PLAY_MODEL_CATALOGUE[id];
        return {
            id,
            label: facts.name,
            priceUsdPerMillion: { ...facts.priceUsdPerMillion },
            longTurnUsd: longTurnUsd(facts.priceUsdPerMillion),
            onlyOn: facts.onlyOn?.host ?? null,
            zdr: facts.zdr !== false && !(onKyrune && modelOnKyrune(id) !== null),
            samplers: SAMPLER_PARAMS.filter((param) => facts.samplers.includes(param)).map((param) => ({
                param,
                ...SAMPLER_RANGES[param],
                suggested: facts.suggested[param] ?? null,
            })),
        };
    });
}

/** Spec: the turn prompt budget at the uncached input price plus the Long reply's `maxTokens` at the output price; at least $0.01, except $0 for a model with no price per token. */
function longTurnUsd(price: { input: number; output: number }): number {
    if (price.input === 0 && price.output === 0) return 0;
    const usd =
        (TURN_PROMPT_TOKEN_BUDGET * price.input + REPLY_LENGTH_WORDS[ReplyLength.Long].maxTokens * price.output) / 1_000_000;
    return Math.max(0.01, Math.round(usd * 100) / 100);
}

/** NanoGPT's subscription text models as Settings lists them (.scratch/task-model-routes/spec.md, "Text"). */
export interface NanoGptPlayOptions {
    /** Every listed model, by name; only one with `fitsTurns` can be chosen. */
    models: NanoGptPlayModel[];
    /** The samplers every listed model is offered, with their ranges; no maker suggestions. */
    samplers: PlayModelOption['samplers'];
    /** The least context a model needs to be chosen, in tokens. */
    minContextTokens: number;
    status: NanoGptPlayList['status'];
}

export function nanoGptPlayOptions(list: NanoGptPlayList): NanoGptPlayOptions {
    return {
        models: list.models,
        samplers: SAMPLER_PARAMS.filter((param) => NANOGPT_PLAY_SAMPLERS.includes(param)).map((param) => ({ param, ...SAMPLER_RANGES[param], suggested: null })),
        minContextTokens: MIN_PLAY_CONTEXT_TOKENS,
        status: list.status,
    };
}
