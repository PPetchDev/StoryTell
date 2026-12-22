import {
    EmbeddingModel,
    ImageCallKind,
    ImageModel,
    PlayModel,
    PlayModelFacts,
    REFERENCE_IMAGE_MODEL,
    SNAPSHOT_MODEL_PRICES,
    SnapshotModel,
    SnapshotSize,
    SPEECH_CHARACTER_LIMIT,
    SamplerValues,
    SpeechModel,
    TEXT_ONLY_SNAPSHOT_MODELS,
    veniceSnapshotModel,
    TextCallKind,
    TextModel,
    TranscriptionModel,
} from '../model-gateway.js';

/**
 * How reasoning is turned off, or as low as it goes, on a host: `effort` where OpenRouter maps
 * it (`none` or `minimal`), else `enabled: false`. A model from NanoGPT's list may list only `xhigh` or
 * `max` as its least effort.
 */
export type ReasoningSetting = { effort: 'minimal' } | { effort: 'none' } | { enabled: false } | { effort: ThinkingEffort } | { effort: 'xhigh' | 'max' };

/** How hard a model thinks before it answers, where it is let think at all (an eval run's `--think`). */
export type ThinkingEffort = 'low' | 'medium' | 'high';

/**
 * Spec: "Model Gateway", model table. Each text model is pinned to one OpenRouter host with
 * `allow_fallbacks: false`, and carries the reasoning setting that host needs.
 */
export interface TextModelSpec {
    /** The OpenRouter model id. */
    id: string;
    /** The OpenRouter provider slug sent in `provider.only`. */
    host: string;
    /**
     * GLM-5.3 can't turn reasoning off on DeepInfra ("mandatory"), so it gets the minimal
     * effort; the DeepSeek models take `enabled: false`.
     */
    reasoning: ReasoningSetting;
    /** False for a host that ignores `stop` (GMICloud did), so stop strings are never sent there. */
    stopStrings: boolean;
    /**
     * Tokens added to a play call's `max_tokens` for a model that thinks: its reasoning counts in
     * its completion tokens, so without the room it would eat the reply's.
     */
    thinkingRoomTokens?: number;
}

export const TEXT_MODELS: Record<TextModel, TextModelSpec> = {
    'glm-5.3': {
        id: 'z-ai/glm-5.3',
        host: 'deepinfra',
        reasoning: { effort: 'minimal' },
        stopStrings: true,
    },
    // On DeepInfra since 2026-11-05: GMICloud's terms ban "obscene" material, and it ignored `stop`.
    'deepseek-v4-pro': {
        id: 'deepseek/deepseek-v4-pro',
        host: 'deepinfra',
        reasoning: { enabled: false },
        stopStrings: true,
    },
    'deepseek-v4-flash': {
        id: 'deepseek/deepseek-v4-flash',
        host: 'deepinfra',
        reasoning: { enabled: false },
        stopStrings: true,
    },
    // .scratch/glm-flash-uncensored/spec.md: on NanoGPT only, so OpenRouter never gets this id (the
    // gateway sends GLM-5.3 there instead). It always thinks; at `minimal` it used no reasoning tokens.
    'glm-5.3-flash-uncensored': {
        id: 'z-ai/glm-5.3-flash-uncensored',
        host: 'nanogpt',
        reasoning: { effort: 'minimal' },
        stopStrings: true,
    },
    // On NanoGPT only, like the one above; it thinks, as the user asked (2026-12-06). On one made-up
    // turn that day: `low` thought 1,541 tokens in 7 s, `medium` 3,012 in 22 s, `high` 3,238 in 21 s.
    // `stop` was taken without an error.
    'muse-spark-1.3-contributor': {
        id: 'meta/muse-spark-1.3-contributor',
        host: 'nanogpt',
        reasoning: { effort: 'low' },
        stopStrings: true,
        thinkingRoomTokens: 4_000,
    },
    // .scratch/kyrune-provider/spec.md: on Kyrune only, by Kyrune's ids; OpenRouter never gets them
    // (the gateway sends GLM-5.3 elsewhere). Neither thinks; Kyrune takes reasoning_effort "none".
    'kyrune-mini-1.0-free': {
        id: 'kyrune-mini-1.0-free',
        host: 'kyrune',
        reasoning: { effort: 'none' },
        stopStrings: true,
    },
    'euryale-70b-v2.3': {
        id: 'euryale-70b-v2.3',
        host: 'kyrune',
        reasoning: { effort: 'none' },
        stopStrings: true,
    },
};

/**
 * Where a background call goes when its host stays busy (a 429 or 503 through every retry): the
 * same model, DeepSeek V4 Flash, on DeepInfra's priority endpoint, served ahead of the standard one
 * at 1.5 times its price. It was DeepSeek V4 Pro on the same host until 2026-11-19, 13-20 times the
 * price: on live that day 21 busy background calls cost $0.54 on Pro, where Flash would have cost
 * about $0.03. Still DeepInfra, whose terms are the ones checked (docs/research/text-llm-for-adult-roleplay.md);
 * OpenRouter takes the endpoint's tag in `provider.only` (tried on 2026-11-19, billed at the priority price).
 */
export const BACKGROUND_BUSY_MODEL: TextModelSpec = { ...TEXT_MODELS['deepseek-v4-flash'], host: 'deepinfra/fp8/priority' };

/**
 * A play call whose model stays busy through every retry (a 429 or 503: DeepInfra rate-limited V4 Pro
 * upstream on live, 2026-11-19, and the turn failed) is asked once more after this wait, at no extra
 * cost, before it moves on.
 */
export const PLAY_BUSY_WAIT_MS = 8_000;

/**
 * Where a play call goes when its model is still busy after the wait: another play model on
 * DeepInfra, the host whose terms are checked, for that one call. GLM-5.3 costs less than V4 Pro
 * ($0.5625 / $2.50 per million against $1.30 / $2.60); V4 Pro on the priority endpoint would have
 * cost 1.5 times as much, which the user turned down (2026-11-19). The AI Message records the model
 * that wrote it, so the Drift notice shows the change. GLM-5.3 has none: its busy call fails as before.
 */
export const PLAY_BUSY_FALLBACK: Partial<Record<PlayModel, PlayModel>> = { 'deepseek-v4-pro': 'glm-5.3' };

/** An embedding model, pinned to one OpenRouter host like the text models. */
export interface EmbeddingModelSpec {
    /** The OpenRouter model id. */
    id: string;
    /** The OpenRouter provider slug sent in `provider.only`. */
    host: string;
    /** How many numbers each vector has. */
    dimensions: number;
    /** The host's list price, recorded when OpenRouter reports no cost (as image calls record list prices). */
    priceUsdPerMillion: number;
}

/**
 * Spec: Documents. OpenRouter's endpoints API for `baai/bge-m3`, read on 2026-11-09: DeepInfra
 * serves it (fp32) at $0.01 per million prompt tokens, with an 8,192-token context. DeepInfra
 * for the same reason as chat: no adult clause in its terms, and no storing or training on
 * inference data.
 */
export const EMBEDDING_MODELS: Record<EmbeddingModel, EmbeddingModelSpec> = {
    'bge-m3': {
        id: 'baai/bge-m3',
        host: 'deepinfra',
        dimensions: 1024,
        priceUsdPerMillion: 0.01,
    },
};

/**
 * A candidate play model (.scratch/models-and-samplers/spec.md: "More play models"): a
 * provisional, pinned entry that only the live smoke run reads. It is outside PLAY_MODELS and
 * the catalogue, so neither Settings nor the DTO can choose it. A candidate that passes moves to
 * PLAY_MODELS, TEXT_MODELS (with the reasoning setting and stop-string support the run
 * confirmed) and PLAY_MODEL_CATALOGUE, and its entry here goes.
 */
export interface CandidateModelSpec {
    /** The OpenRouter model id. */
    id: string;
    /** Always DeepInfra, whose terms are already checked, with no fallback. */
    host: 'deepinfra';
    /** The reasoning settings to try, in order; the smoke run plays on the one with fewest reasoning tokens. */
    reasoningToTry: ReasoningSetting[];
    /** Assumed on until the smoke run's stop probe says otherwise. */
    stopStrings: boolean;
    /** What the catalogue entry would hold: name, prices, offered samplers, the maker's suggestions. */
    facts: PlayModelFacts;
}

/**
 * Prices and `supported_parameters` from OpenRouter's endpoints API for the DeepInfra endpoint,
 * read on 2026-11-09 (all three list the four sampler parameters). Reasoning settings and maker
 * suggestions from docs/research/models-samplers-embeddings.md.
 */
export const CANDIDATE_MODELS = {
    // No maker suggestion published.
    'kimi-k3.1-pro': {
        id: 'moonshotai/kimi-k3.1-pro',
        host: 'deepinfra',
        reasoningToTry: [{ effort: 'none' }, { effort: 'minimal' }, { enabled: false }],
        stopStrings: true,
        facts: {
            name: 'Kimi K3.1-Pro',
            priceUsdPerMillion: { input: 1.9, output: 9.5, cachedInput: 0.19 },
            samplers: ['temperature', 'minP', 'topP', 'repetitionPenalty'],
            suggested: {},
        },
    },
    // The card's instant mode: temperature 0.6, top_p 0.95. Output is capped at 16,384 tokens.
    'kimi-k2.6': {
        id: 'moonshotai/kimi-k2.6',
        host: 'deepinfra',
        reasoningToTry: [{ enabled: false }, { effort: 'none' }],
        stopStrings: true,
        facts: {
            name: 'Kimi K2.6',
            priceUsdPerMillion: { input: 0.75, output: 3.5, cachedInput: 0.15 },
            samplers: ['temperature', 'minP', 'topP', 'repetitionPenalty'],
            suggested: { temperature: 0.6, topP: 0.95 },
        },
    },
    // The card's non-thinking mode: temperature 0.7, top_p 0.8.
    'qwen3.5-397b': {
        id: 'qwen/qwen3.5-397b-a17b',
        host: 'deepinfra',
        reasoningToTry: [{ enabled: false }, { effort: 'none' }],
        stopStrings: true,
        facts: {
            name: 'Qwen3.5-397B',
            priceUsdPerMillion: { input: 0.45, output: 3, cachedInput: 0.22 },
            samplers: ['temperature', 'minP', 'topP', 'repetitionPenalty'],
            suggested: { temperature: 0.7, topP: 0.8 },
        },
    },
} as const satisfies Record<string, CandidateModelSpec>;

export type CandidateModel = keyof typeof CANDIDATE_MODELS;

/** A candidate as the OpenRouter client takes a model, with one of its reasoning settings. */
export function candidateTextModel(candidate: CandidateModel, reasoning: ReasoningSetting): TextModelSpec {
    const spec: CandidateModelSpec = CANDIDATE_MODELS[candidate];
    return { id: spec.id, host: spec.host, reasoning, stopStrings: spec.stopStrings };
}

/** The play model serves these kinds; every other text kind is a background call. */
const PLAY_MODEL_KINDS: ReadonlySet<TextCallKind> = new Set<TextCallKind>([
    'turn',
    'story_draft',
    'field_rewrite',
    'story_assistant',
    'suggested_replies',
    'write_for_me',
    'diary_entry',
    // A Chapter retold as novel prose (.scratch/chat-novel/spec.md): the story's own voice.
    'book_chapter',
    // A speech line said again in the Character's own voice (.scratch/natural-speech/line-repair.md);
    // `speech_repair_fallback`, the same call when the play model is slow or fails, is a background call.
    'speech_repair',
    // A Character's Thought before the reply (.scratch/character-minds/spec.md): the background model
    // let slip what a Character never saw (5 of 10 on the eval's moved-key scene; the play models 10 of 10).
    'character_thought',
    // The Scene note, the Reply check and the rewrite (.scratch/characters-think-first/spec.md): they read
    // the story the way the reply does, and the rewrite is the reply.
    'scene_note',
    'reply_check',
    'reply_rewrite',
]);

export function isPlayModelKind(kind: TextCallKind): boolean {
    return PLAY_MODEL_KINDS.has(kind);
}

/**
 * The play-model kinds that send the user's Sampling (spec: "Which calls use them"). Story
 * drafting, the Story assistant and field rewrites stay on host defaults: their JSON and
 * structured answers were tuned there.
 */
const SAMPLED_KINDS: ReadonlySet<TextCallKind> = new Set<TextCallKind>(['turn', 'reply_rewrite', 'suggested_replies', 'write_for_me', 'diary_entry', 'book_chapter']);

export function isSampledKind(kind: TextCallKind): boolean {
    return SAMPLED_KINDS.has(kind);
}

/**
 * Fixed values a background kind always sends, never the user's Sampling (.scratch/scene-flow/spec.md,
 * "Judge temperature"): replayed on real Chats, the Judge gave the same Bond changes call after call
 * at 0.3, where the host default swung between none and six.
 */
const BACKGROUND_SAMPLERS: Partial<Record<TextCallKind, SamplerValues>> = { judge: { temperature: 0.3 }, bond_stretch: { temperature: 0.3 } };

export function backgroundSamplers(kind: TextCallKind): SamplerValues | undefined {
    return BACKGROUND_SAMPLERS[kind];
}

export interface ImageModelSpec {
    /** Venice's model id, sent as `model` (generate) or `modelId` (multi-edit). */
    id: string;
    endpoint: 'generate' | 'multi-edit';
    /**
     * Venice reports no per-image cost, so UsageRecords carry the list price of the size drawn.
     * A model with no 2K price is drawn at 1K only.
     */
    prices: { '1K': number; '2K'?: number };
    /** The list price of each input image past the first, where Venice charges for them (`pricing.inputImages`). */
    extraInputImageUsd?: number;
    /** How many input images the price includes before extraInputImageUsd applies (Venice's `inputImages.included`); 1 when not set. */
    includedInputImages?: number;
    /**
     * `GET /models` reports `constraints.promptCharacterLimit`; this is the value read on
     * 2026-11-04, used when that call fails.
     */
    fallbackPromptCharacterLimit: number;
}

export const IMAGE_MODELS: Record<ImageModel, ImageModelSpec> = {
    'seedream-v4-edit': {
        id: 'seedream-v4-edit',
        endpoint: 'multi-edit',
        prices: SNAPSHOT_MODEL_PRICES['seedream-v4-edit'],
        fallbackPromptCharacterLimit: 10_000,
    },
    // Venice's `GET /models` on 2026-11-05: one input image included, $0.00345 per further one.
    'seedream-v5-pro-edit': {
        id: 'seedream-v5-pro-edit',
        endpoint: 'multi-edit',
        prices: SNAPSHOT_MODEL_PRICES['seedream-v5-pro-edit'],
        extraInputImageUsd: 0.00345,
        fallbackPromptCharacterLimit: 10_000,
    },
    'qwen-edit-uncensored': {
        id: 'qwen-edit-uncensored',
        endpoint: 'multi-edit',
        prices: SNAPSHOT_MODEL_PRICES['qwen-edit-uncensored'],
        fallbackPromptCharacterLimit: 1500,
    },
    'seedream-v4': {
        id: 'seedream-v4',
        endpoint: 'generate',
        prices: { '1K': 0.05 },
        fallbackPromptCharacterLimit: 10_000,
    },
    'seedream-v5-pro': {
        id: 'seedream-v5-pro',
        endpoint: 'generate',
        prices: { '1K': 0.06, '2K': 0.11 },
        fallbackPromptCharacterLimit: 10_000,
    },
    // Venice's `GET /models` on 2026-11-05: $0.04 at both 1K and 2K, so it always draws at 2K.
    'qwen-image-3': {
        id: 'qwen-image-3',
        endpoint: 'generate',
        prices: { '1K': 0.04, '2K': 0.04 },
        fallbackPromptCharacterLimit: 10_000,
    },
};

export const VENICE_HOST = 'venice';

export interface TranscriptionModelSpec {
    /** Venice's model id. */
    id: string;
    /** List price per second of audio, recorded since Venice reports no cost per call. */
    priceUsdPerSecond: number;
}

/** Venice's pricing page, read 2026-11-08: Whisper Large V3 at $0.0001 per audio second. */
export const TRANSCRIPTION_MODELS: Record<TranscriptionModel, TranscriptionModelSpec> = {
    'whisper-large-v3': { id: 'openai/whisper-large-v3', priceUsdPerSecond: 0.0001 },
};

export interface SpeechModelSpec {
    /** Venice's model id. */
    id: string;
    /** USD per million characters, used when `GET /models?type=tts` can't be read. */
    fallbackPriceUsdPerMillion: number;
    /** Every voice id, used when `GET /models?type=tts` can't be read; the English ones are offered. */
    fallbackVoices: readonly string[];
    /** The most characters one request may carry. */
    requestCharacterLimit: number;
}

/**
 * .scratch/read-aloud/spec.md, "Model table". Venice's `GET /models?type=tts`, read 2026-11-09:
 * `tts-kokoro` at $3.50 per million characters. Its English voices differ a little from
 * upstream VOICES.md (Venice adds af_jadzia and has no bf_isabella), so the fallback is Venice's.
 */
export const SPEECH_MODELS: Record<SpeechModel, SpeechModelSpec> = {
    kokoro: {
        id: 'tts-kokoro',
        fallbackPriceUsdPerMillion: 3.5,
        fallbackVoices: [
            'af_alloy',
            'af_aoede',
            'af_bella',
            'af_heart',
            'af_jadzia',
            'af_jessica',
            'af_kore',
            'af_nicole',
            'af_nova',
            'af_river',
            'af_sarah',
            'af_sky',
            'am_adam',
            'am_echo',
            'am_eric',
            'am_fenrir',
            'am_liam',
            'am_michael',
            'am_onyx',
            'am_puck',
            'am_santa',
            'bf_alice',
            'bf_emma',
            'bf_lily',
            'bm_daniel',
            'bm_fable',
            'bm_george',
            'bm_lewis',
        ],
        requestCharacterLimit: SPEECH_CHARACTER_LIMIT,
    },
    // .scratch/japanese-dub/spec.md: `tts-qwen3-1-7b`, $112.50 per million characters as Venice
    // listed it on 2026-11-19, with these nine voices; Ono_Anna is its native Japanese one.
    qwen3: {
        id: 'tts-qwen3-1-7b',
        fallbackPriceUsdPerMillion: 112.5,
        fallbackVoices: ['Aiden', 'Dylan', 'Eric', 'Ono_Anna', 'Ryan', 'Serena', 'Sohee', 'Uncle_Fu', 'Vivian'],
        requestCharacterLimit: SPEECH_CHARACTER_LIMIT,
    },
};

/**
 * The size an image is drawn at: the one asked for when the model has it, and 2K whenever it
 * costs no more than 1K. Reference images ask for 2K, Expressions 1K; Snapshots ask for the Settings size.
 */
export function drawnSize(model: ImageModelSpec, wanted: SnapshotSize): SnapshotSize {
    const twoK = model.prices['2K'];
    if (twoK === undefined) return '1K';
    return wanted === '2K' || twoK <= model.prices['1K'] ? '2K' : '1K';
}

/** The list price of one image of `model` at `size`, with Venice's price for each input image past the first. */
export function imageListPrice(model: ImageModelSpec, size: SnapshotSize, inputImages: number): number {
    const extra = (model.extraInputImageUsd ?? 0) * Math.max(0, inputImages - (model.includedInputImages ?? 1));
    // Whole millionths of a dollar, so $0.06 + 2 × $0.00345 records as 0.0669 and not 0.06690000000000001.
    return Math.round(((model.prices[size] ?? model.prices['1K']) + extra) * 1e6) / 1e6;
}

/**
 * What a Snapshot drawn now with `referenceCount` Reference images will cost, at the list price its
 * usage record will carry (.scratch/cost-view/spec.md: "Snapshot price"): the model and size the
 * real gateway would draw it with.
 */
export function snapshotListPrice(settings: { imageModel: SnapshotModel; snapshotSize: SnapshotSize }, referenceCount: number): number {
    const model = IMAGE_MODELS[imageModelForKind('snapshot_image', settings.imageModel, referenceCount)];
    return imageListPrice(model, drawnSize(model, settings.snapshotSize), referenceCount);
}

/** A Snapshot with no reference image goes to its model's text-to-image sibling, which needs no base image. */
export function imageModelForKind(kind: ImageCallKind, snapshotModel: SnapshotModel, referenceCount: number): ImageModel {
    if (kind === 'reference_image') return REFERENCE_IMAGE_MODEL;
    // The Alibaba model is not on Venice: its stand-in draws here (.scratch/alibaba-snapshots/spec.md).
    const model = veniceSnapshotModel(snapshotModel);
    return referenceCount === 0 ? TEXT_ONLY_SNAPSHOT_MODELS[model] : model;
}
