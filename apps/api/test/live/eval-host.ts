import { ProviderOutageError } from '../../src/errors/model-gateway.errors.js';
import { PLAY_MODEL_CATALOGUE, PlayModel, PlayModelFacts } from '../../src/service/model-gateway/model-gateway.js';
import { FetchLike, NetworkError, readJson, sendRequest } from '../../src/service/model-gateway/real/http.js';
import { TEXT_MODELS, TextModelSpec } from '../../src/service/model-gateway/real/model-table.js';
import { NanoGptTextClient } from '../../src/service/model-gateway/real/nanogpt-text-client.js';
import {
    OpenRouterChatRequest,
    OpenRouterChatResult,
    OpenRouterClient,
    OpenRouterEmbeddingRequest,
    OpenRouterEmbeddingResult,
} from '../../src/service/model-gateway/real/openrouter-client.js';

/**
 * Eval-only models on the Alibaba Token Plan host (OpenAI-compatible chat), named `alibaba/<id>`
 * with `--model`. Never in the app: no play model, no Settings, no text chain. The plan's terms ban
 * automation scripts and custom application backends (.scratch/alibaba-key-models.md), so a call
 * is sent once, with no retry.
 */
export const ALIBABA_EVAL_MODELS = {
    'alibaba/glm-5.4': { name: 'GLM-5.4 (Alibaba)', id: 'glm-5.4' },
    'alibaba/glm-5.3': { name: 'GLM-5.3 (Alibaba)', id: 'glm-5.3' },
    // Qwen limits thinking by a token budget (`thinking_budget`), not by `reasoning_effort`.
    'alibaba/qwen4-max': { name: 'Qwen 4 Max (Alibaba)', id: 'qwen4-max' },
} as const;

/**
 * Eval-only models on NanoGPT, named `nanogpt/<name>` with `--model`, played with `--host nanogpt`
 * only. Never in the app. Each is included in the subscription (NanoGPT's public models list,
 * 2026-12-06), so a call spends the Weekly allowance, not credit, and goes with Zero Data Retention
 * required, as the app's own NanoGPT calls do.
 */
export const NANOGPT_EVAL_MODELS = {
    'nanogpt/qwen4-35b-a3b-abliterated': { name: 'Qwen4 35B A3B abliterated (NanoGPT)', id: 'qwen/qwen4-35b-a3b-abliterated' },
    'nanogpt/kimi-k2.6': { name: 'Kimi K2.6 (NanoGPT)', id: 'moonshotai/kimi-k2.6' },
} as const;

/** Qwen's thinking budget for each `--think` effort, and with none given (`low`). */
const QWEN_THINKING_BUDGET = { low: 500, medium: 1_000, high: 2_000 } as const;
export type AlibabaEvalModel = keyof typeof ALIBABA_EVAL_MODELS;
export type NanoGptEvalModel = keyof typeof NANOGPT_EVAL_MODELS;
/** A model an eval run can play: an app play model, or an eval-only Alibaba or NanoGPT one. */
export type EvalModel = PlayModel | AlibabaEvalModel | NanoGptEvalModel;

export function isNanoGptEvalModel(model: string): model is NanoGptEvalModel {
    return Object.hasOwn(NANOGPT_EVAL_MODELS, model);
}

/** Every eval-only model's name on the command line. */
export const EVAL_ONLY_MODELS = [...Object.keys(ALIBABA_EVAL_MODELS), ...Object.keys(NANOGPT_EVAL_MODELS)];

/** The NanoGPT ids of the eval-only NanoGPT models. */
const NANOGPT_EVAL_IDS: ReadonlySet<string> = new Set(Object.values(NANOGPT_EVAL_MODELS).map((one) => one.id));

const ALIBABA_HOST = 'alibaba';
/** Tokens added to an Alibaba call's max_tokens for its thinking: the eval's own `--think` room. */
const ALIBABA_THINKING_ROOM = 8_000;
const ALIBABA_CHAT_URL = 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions';

export function isAlibabaEvalModel(model: string): model is AlibabaEvalModel {
    return Object.hasOwn(ALIBABA_EVAL_MODELS, model);
}

export function evalModelName(model: EvalModel): string {
    if (isAlibabaEvalModel(model)) return ALIBABA_EVAL_MODELS[model].name;
    if (isNanoGptEvalModel(model)) return NANOGPT_EVAL_MODELS[model].name;
    return PLAY_MODEL_CATALOGUE[model].name;
}

/**
 * The price the cap sizes a call by. The plan bills Credits, not dollars, so an Alibaba call records
 * $0; it is sized at GLM-5.3's list price, so the cap still bounds how many calls a run sends.
 */
export function evalModelPrice(model: EvalModel): PlayModelFacts['priceUsdPerMillion'] {
    return PLAY_MODEL_CATALOGUE[isAlibabaEvalModel(model) || isNanoGptEvalModel(model) ? 'glm-5.3' : model].priceUsdPerMillion;
}

/** The spec a play call goes with. An Alibaba model's spec reads reasoning off so the run adds no thinking room of its own; the router sends the host's least effort instead (the host refuses thinking off) and adds the room to max_tokens itself. */
export function evalModelSpec(model: EvalModel): TextModelSpec {
    // The eval-only NanoGPT models take `none`, thinking not at all; with --think, at the run's effort.
    if (isNanoGptEvalModel(model)) return { id: NANOGPT_EVAL_MODELS[model].id, host: 'nanogpt', reasoning: { enabled: false }, stopStrings: true };
    if (!isAlibabaEvalModel(model)) return TEXT_MODELS[model];
    return { id: ALIBABA_EVAL_MODELS[model].id, host: ALIBABA_HOST, reasoning: { enabled: false }, stopStrings: true };
}

/** Sends `alibaba` calls to the Token Plan host, once each; every other call to `inner` as before. */
class EvalAlibabaRouter extends OpenRouterClient {
    constructor(
        private readonly inner: OpenRouterClient,
        private readonly alibabaKey: string | undefined,
        private readonly alibabaFetch: FetchLike,
    ) {
        super(undefined, alibabaFetch);
    }

    embed(request: OpenRouterEmbeddingRequest): Promise<OpenRouterEmbeddingResult> {
        return this.inner.embed(request);
    }

    /** Set by a refusal that puts the key at risk (401, 403, 429, a ban or a suspension): no Alibaba call is sent after it. */
    private halted: string | null = null;

    async chat(request: OpenRouterChatRequest): Promise<OpenRouterChatResult> {
        if (request.model.host !== ALIBABA_HOST) return this.inner.chat(request);
        if (!this.alibabaKey) throw new ProviderOutageError('ALIBABA_API_KEY is not set.');
        if (this.halted) throw new ProviderOutageError(`Alibaba not called: the run stopped after ${this.halted}`);
        // GLM-5.4 here refuses thinking off ("enable_thinking ... restricted to True", 2026-12-06); `low` is the
        // least effort Alibaba documents for GLM-5.3, and its max_tokens counts the thinking, so room is added for it.
        // With --think the run sets the effort and has already added its own room for the thinking.
        const reasoning = request.model.reasoning;
        const runEffort = 'effort' in reasoning && ['low', 'medium', 'high'].includes(reasoning.effort) ? reasoning.effort : null;
        const effort = (runEffort ?? 'low') as keyof typeof QWEN_THINKING_BUDGET;
        const body: Record<string, unknown> = request.model.id.startsWith('qwen')
            ? { model: request.model.id, messages: request.messages, enable_thinking: true, thinking_budget: QWEN_THINKING_BUDGET[effort] }
            : { model: request.model.id, messages: request.messages, enable_thinking: true, reasoning_effort: effort };
        if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens + (runEffort ? 0 : ALIBABA_THINKING_ROOM);
        if (request.json) body.response_format = { type: 'json_object' };
        if (request.stop?.length) body.stop = request.stop;
        // Only the OpenAI samplers: min_p and repetition_penalty are not in the host's OpenAI shape.
        if (request.samplers?.temperature !== undefined) body.temperature = request.samplers.temperature;
        if (request.samplers?.topP !== undefined) body.top_p = request.samplers.topP;
        let response: Response;
        try {
            response = await sendRequest(this.alibabaFetch, ALIBABA_CHAT_URL, {
                method: 'POST',
                headers: { Authorization: `Bearer ${this.alibabaKey}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
        } catch (error) {
            if (error instanceof NetworkError) throw new ProviderOutageError(`Alibaba: ${error.message}`);
            throw error;
        }
        const json = await readJson(response);
        if (!response.ok || json?.error) {
            const error = json?.error ?? {};
            const said = `Alibaba answered ${response.status}: ${error.code ?? json?.code ?? ''} ${error.message ?? json?.message ?? ''}`.trim();
            // A refused parameter (400 invalid_parameter) fails every call alike, so it stops the run too.
            if ([401, 403, 429].includes(response.status) || /suspend|banned|\bban\b|arrearage|quota|invalid_parameter/i.test(said)) {
                this.halted = said;
                console.log(`STOPPED: ${said}. No more Alibaba calls this run.`);
            }
            throw new ProviderOutageError(said);
        }
        const choice = json?.choices?.[0];
        const usage = json?.usage ?? {};
        return {
            text: typeof choice?.message?.content === 'string' ? choice.message.content : '',
            promptTokens: usage.prompt_tokens ?? 0,
            completionTokens: usage.completion_tokens ?? 0,
            cachedTokens: typeof usage.prompt_tokens_details?.cached_tokens === 'number' ? usage.prompt_tokens_details.cached_tokens : null,
            costUsd: 0,
            finishReason: choice?.finish_reason ?? undefined,
            reasoningTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
        };
    }
}

/** The hosts an eval run can send its text calls to (`--host`, .scratch/nanogpt-provider/spec.md: "Evals"). */
export const EVAL_HOSTS = ['openrouter', 'nanogpt'] as const;
export type EvalHost = (typeof EVAL_HOSTS)[number];

/** `EVAL_HOST`, OpenRouter when unset, so a run compares with the runs before it. */
export function evalHost(env: NodeJS.ProcessEnv): EvalHost {
    const host = env.EVAL_HOST || 'openrouter';
    if (!(EVAL_HOSTS as readonly string[]).includes(host)) throw new RangeError(`--host must be one of ${EVAL_HOSTS.join(', ')}, got "${host}"`);
    return host as EvalHost;
}

/** NanoGPT for text, OpenRouter for embeddings: bge-m3 is not on NanoGPT's subscription. */
class EvalNanoGptClient extends NanoGptTextClient {
    constructor(
        key: string | undefined,
        fetchImpl: FetchLike,
        private readonly embeddings: OpenRouterClient,
    ) {
        super(key, fetchImpl);
    }

    embed(request: OpenRouterEmbeddingRequest): Promise<OpenRouterEmbeddingResult> {
        return this.embeddings.embed(request);
    }

    /** An eval-only NanoGPT model is not in the app's NanoGPT table: its body is built here, in the same shape. */
    protected chatBody(request: OpenRouterChatRequest): Record<string, unknown> {
        if (!NANOGPT_EVAL_IDS.has(request.model.id)) return super.chatBody(request);
        const reasoning = request.model.reasoning;
        const body: Record<string, unknown> = {
            model: request.model.id,
            messages: request.messages,
            reasoning_effort: 'effort' in reasoning ? reasoning.effort : 'none',
            provider: { zdr: true },
        };
        if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
        if (request.json) body.response_format = { type: 'json_object' };
        if (request.stop?.length) body.stop = request.stop;
        // Its one provider declares temperature, top_p, max_tokens and stop only.
        if (request.samplers?.temperature !== undefined) body.temperature = request.samplers.temperature;
        if (request.samplers?.topP !== undefined) body.top_p = request.samplers.topP;
        return body;
    }
}

/**
 * The client an eval run sends its text calls through. On NanoGPT they spend the Weekly allowance,
 * not credit, and each costs $0; embeddings still go to OpenRouter. Says which host once per run.
 */
export function evalTextClient(env: NodeJS.ProcessEnv, fetchImpl: FetchLike): OpenRouterClient {
    const openRouter = new OpenRouterClient(env.OPENROUTER_API_KEY, fetchImpl);
    const host = evalHost(env);
    console.log(`Text host: ${host}${host === 'nanogpt' ? " (spends NanoGPT's Weekly allowance, $0 a call; embeddings stay on OpenRouter)" : ''}`);
    const client = host === 'nanogpt' ? new EvalNanoGptClient(env.NANOGPT_API_KEY, fetchImpl, openRouter) : openRouter;
    if (!(env.EVAL_MODEL ?? '').includes(`${ALIBABA_HOST}/`)) return client;
    console.log('Alibaba models: their play calls go to the Token Plan host (plan Credits, recorded as $0); every other call as above.');
    return new EvalAlibabaRouter(client, env.ALIBABA_API_KEY, fetchImpl);
}

/** What a run spends, for its refusal without --spend: credit on OpenRouter, the Weekly allowance on NanoGPT. */
export function spendsWhat(env: NodeJS.ProcessEnv): string {
    return evalHost(env) === 'nanogpt' ? "spends NanoGPT's Weekly allowance (no credit for text; any embeddings still on OpenRouter)" : 'spends OpenRouter credit';
}
