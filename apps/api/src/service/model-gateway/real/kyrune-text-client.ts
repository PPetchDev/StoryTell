import { ModelGatewayError, OutOfCreditError, ProviderBusyError } from '../../../errors/model-gateway.errors.js';
import { CreditBalance, KYRUNE_MODEL_IDS, PLAY_MODELS, SamplerParam, TextModel, TextStream } from '../model-gateway.js';
import { defaultSleep, FetchLike, SleepFn } from './http.js';
import { TEXT_MODELS } from './model-table.js';
import { reasoningEffort } from './nanogpt-text-client.js';
import { OpenRouterChatRequest, OpenRouterChatResult, OpenRouterClient, OpenRouterEmbeddingRequest, OpenRouterStreamResult, TextBill } from './openrouter-client.js';

/** What UsageRecords name Kyrune. */
export const KYRUNE_HOST = 'kyrune';

/** Kyrune's base URL, as its API reference gives it; `KYRUNE_PROXY_URL` overrides it. */
export const KYRUNE_DEFAULT_URL = 'https://kyrune.red/api/v1';

/**
 * `KYRUNE_PROXY_URL` as the base URL calls go under. Kyrune answers only under `/api/v1` (`/v1/models`
 * at the site root is a 404, KYRUNE_NOT_FOUND), so a URL of the site alone, or of `/api`, gets the rest.
 */
export function kyruneBaseUrl(url: string): string {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (/\/v1$/.test(trimmed)) return trimmed;
    if (/\/api$/.test(trimmed)) return `${trimmed}/v1`;
    return `${trimmed}/api/v1`;
}

const KYRUNE_SAMPLER_NAMES: Record<SamplerParam, string> = {
    temperature: 'temperature',
    minP: 'min_p',
    topP: 'top_p',
    repetitionPenalty: 'repetition_penalty',
};

/** Kyrune's id for a model-table entry, by the entry's own id; undefined where Kyrune has none. */
const KYRUNE_IDS_BY_SPEC: Record<string, string> = Object.fromEntries(
    PLAY_MODELS.flatMap((model) => (KYRUNE_MODEL_IDS[model] ? [[TEXT_MODELS[model].id, KYRUNE_MODEL_IDS[model]!]] : [])),
);

/**
 * Kyrune's error codes that leave the key unable to write for a while: a daily limit (all models or
 * this one) and a pause for too many requests at once. Read as out of credit, so the chain passes
 * Kyrune over for a while rather than asking it again on every call.
 */
const KYRUNE_OUT_CODES = new Set(['KYRUNE_DAILY_LIMIT', 'KYRUNE_MODEL_DAILY_LIMIT', 'KYRUNE_PAUSED']);

/**
 * Kyrune's error codes that a second try may not get: a reply still being written on the key (429; Kyrune
 * writes one reply at a time), a request it could not start (429 or 400), and an empty reply (200).
 * Also a Chat too long for Kyrune (413): too long for Kyrune Mini (KYRUNE_CHAT_FULL) or for the Free
 * plan's 8,000 tokens (KYRUNE_PLAN_CHAT_LIMIT). Read as busy, the call moves on once as the stand-in
 * and Kyrune is not passed over, as the next Chat may be shorter.
 */
const KYRUNE_BUSY_CODES = new Set(['KYRUNE_BUSY_WRITING', 'KYRUNE_TRY_AGAIN', 'KYRUNE_EMPTY_REPLY', 'KYRUNE_CHAT_FULL', 'KYRUNE_PLAN_CHAT_LIMIT']);

/**
 * Text on Kyrune (.scratch/kyrune-provider/spec.md), an OpenAI-compatible proxy for roleplay apps:
 * the OpenRouter client with Kyrune's body, $0 per call (the plan is paid already), and no balance
 * to read. Play models only, and none of them with Zero Data Retention. No embeddings.
 *
 * Sampling: the samplers are sent as the play model's Settings give them. Kyrune's API has no field
 * that says to use them; a model Kyrune runs as a preset, or one where the account's "Use my app's
 * settings" switch is off on Kyrune's site, takes Kyrune's own values instead.
 */
export class KyruneTextClient extends OpenRouterClient {
    protected readonly label = 'Kyrune';
    protected readonly keyName = 'KYRUNE_API_KEY';

    constructor(apiKey: string | undefined, fetchImpl: FetchLike, sleep: SleepFn = defaultSleep, baseUrl = KYRUNE_DEFAULT_URL) {
        super(apiKey, fetchImpl, sleep, kyruneBaseUrl(baseUrl));
    }

    /** Whether Kyrune serves a model, by the app's name for it. */
    static serves(model: TextModel): boolean {
        return TEXT_MODELS[model].id in KYRUNE_IDS_BY_SPEC;
    }

    /** The JSON body a request becomes on Kyrune. Exposed so contract tests can check it. */
    static buildKyruneBody(request: OpenRouterChatRequest): Record<string, unknown> {
        const id = KYRUNE_IDS_BY_SPEC[request.model.id];
        if (!id) throw new RangeError(`No Kyrune model for ${request.model.id}`);
        const body: Record<string, unknown> = {
            model: id,
            messages: request.messages,
            reasoning_effort: reasoningEffort(request.model.reasoning),
        };
        if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
        // Kyrune accepts `response_format` and drops it: the prompt asks for JSON in words as well.
        if (request.json) body.response_format = { type: 'json_object' };
        if (request.model.stopStrings && request.stop?.length) body.stop = request.stop;
        for (const [param, value] of Object.entries(request.samplers ?? {}) as Array<[SamplerParam, number | undefined]>) {
            if (value !== undefined) body[KYRUNE_SAMPLER_NAMES[param]] = value;
        }
        return body;
    }

    protected chatBody(request: OpenRouterChatRequest): Record<string, unknown> {
        return KyruneTextClient.buildKyruneBody(request);
    }

    async chat(request: OpenRouterChatRequest): Promise<OpenRouterChatResult> {
        return emptyIsBusy(await super.chat(request));
    }

    async chatStream(request: OpenRouterChatRequest, stream: TextStream): Promise<OpenRouterStreamResult> {
        const result = await super.chatStream(request, stream);
        return result.stopped ? result : emptyIsBusy(result);
    }

    protected streamExtras(): Record<string, unknown> {
        // The last chunk then carries usage (it did on 2026-12-07).
        return { stream_options: { include_usage: true } };
    }

    protected embeddingBody(_request: OpenRouterEmbeddingRequest): Record<string, unknown> {
        throw new RangeError('Kyrune has no embeddings.');
    }

    /** The plan is paid by the month: a call costs nothing more. */
    protected costOf(): number {
        return 0;
    }

    protected toError(status: number, json: Record<string, any> | undefined, requiredParameters = false): ModelGatewayError {
        const code = json?.error?.code;
        const message = typeof json?.error?.message === 'string' ? json.error.message : `HTTP ${status}`;
        if (typeof code === 'string' && KYRUNE_OUT_CODES.has(code)) return new OutOfCreditError('text', `Kyrune: ${message} (${code})`);
        if (typeof code === 'string' && KYRUNE_BUSY_CODES.has(code)) return new ProviderBusyError(`Kyrune: ${message} (${code})`);
        return super.toError(status, json, requiredParameters);
    }

    /** Kyrune has no lookup of a stopped stream's bill, and the plan bills nothing per call. */
    async generation(): Promise<TextBill | undefined> {
        return undefined;
    }

    /** Kyrune has no balance to read: unknown, which never blocks a call. Its daily limit shows as a 403 instead. */
    async credit(): Promise<CreditBalance> {
        return { remainingUsd: null, limitUsd: null };
    }
}

/** A finished answer with no text, as a busy refusal the chain can move on from. */
function emptyIsBusy<T extends OpenRouterChatResult>(result: T): T {
    if (result.text.trim() !== '') return result;
    throw new ProviderBusyError(`Kyrune: an answer with no text (${result.completionTokens} completion tokens, finish ${result.finishReason ?? 'unknown'})`);
}
