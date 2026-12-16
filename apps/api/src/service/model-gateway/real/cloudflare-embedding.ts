import { ProviderBusyError, ProviderOutageError, UnparseableOutputError } from '../../../errors/model-gateway.errors.js';
import { FetchLike, isRetryable, NetworkError, readJson, sendRequest } from './http.js';
import { EMBEDDING_MODELS } from './model-table.js';

/**
 * bge-m3 on Cloudflare Workers AI (https://developers.cloudflare.com/workers-ai/models/bge-m3/): the
 * same model as DeepInfra's and the VM's own (CLS pooling, unit length), so stored vectors still match.
 * Read on 2026-12-16 with a live call: a ~1,300-token text took 0.5 s, where the VM's own bge-m3 takes
 * 10-15 s; the answer is `result.data` (one vector per text, in order) and `result.meta`'s input tokens.
 */
export const CLOUDFLARE_EMBEDDING_MODEL = '@cf/baai/bge-m3';

/** What UsageRecords name Cloudflare. */
export const CLOUDFLARE_EMBEDDING_HOST = 'cloudflare';

/** The model page's list price: $0.0118 per million input tokens (10,000 free neurons a day first). */
export const CLOUDFLARE_EMBEDDING_USD_PER_MILLION = 0.0118;

/** The model page's batch limit: at most 100 texts a call. */
export const CLOUDFLARE_EMBEDDING_BATCH = 100;

/** A call that takes longer is given up, and the chain answers instead: a turn's search waits on it. */
export const CLOUDFLARE_EMBEDDING_TIMEOUT_MS = 10_000;

const BASE_URL = 'https://api.cloudflare.com/client/v4/accounts';

export class CloudflareEmbedder {
    constructor(
        private readonly accountId: string,
        private readonly apiToken: string,
        private readonly fetchImpl: FetchLike,
        private readonly timeoutMs = CLOUDFLARE_EMBEDDING_TIMEOUT_MS,
    ) {}

    /** One vector per input, in input order. Never retried: a failure goes on to the next host at once. */
    async embed(inputs: string[]): Promise<{ vectors: number[][]; promptTokens: number; costUsd: number }> {
        const vectors: number[][] = [];
        let promptTokens = 0;
        for (let at = 0; at < inputs.length; at += CLOUDFLARE_EMBEDDING_BATCH) {
            const batch = await this.embedBatch(inputs.slice(at, at + CLOUDFLARE_EMBEDDING_BATCH));
            vectors.push(...batch.vectors);
            promptTokens += batch.promptTokens;
        }
        // Whole billionths of a dollar, as the gateway records list prices.
        const costUsd = Math.round(promptTokens * CLOUDFLARE_EMBEDDING_USD_PER_MILLION * 1e3) / 1e9;
        return { vectors, promptTokens, costUsd };
    }

    private async embedBatch(inputs: string[]): Promise<{ vectors: number[][]; promptTokens: number }> {
        let response: Response;
        try {
            response = await sendRequest(this.fetchImpl, `${BASE_URL}/${this.accountId}/ai/run/${CLOUDFLARE_EMBEDDING_MODEL}`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${this.apiToken}`, 'Content-Type': 'application/json' },
                // Truncated rather than refused: a text past the model's context still gets a vector.
                body: JSON.stringify({ text: inputs, truncate_inputs: true }),
                signal: AbortSignal.timeout(this.timeoutMs),
            });
        } catch (error) {
            if (error instanceof NetworkError) throw new ProviderOutageError(`Cloudflare: ${error.message}`);
            throw error;
        }
        const json = await readJson(response);
        if (!response.ok || json?.success === false) {
            const first = Array.isArray(json?.errors) ? json.errors[0] : undefined;
            const message = `Cloudflare: ${typeof first?.message === 'string' ? first.message : `HTTP ${response.status}`}`;
            throw isRetryable(response.status) ? new ProviderBusyError(message) : new ProviderOutageError(message);
        }

        const data: unknown = json?.result?.data;
        const { dimensions } = EMBEDDING_MODELS['bge-m3'];
        if (!Array.isArray(data) || data.length !== inputs.length) {
            throw new UnparseableOutputError(`Cloudflare returned ${Array.isArray(data) ? data.length : 'no'} vectors for ${inputs.length} inputs.`);
        }
        for (const vector of data) {
            if (!Array.isArray(vector) || vector.length !== dimensions || !vector.every((value) => typeof value === 'number' && Number.isFinite(value))) {
                throw new UnparseableOutputError('Cloudflare returned a vector that could not be read.');
            }
        }
        const meta = json?.result?.meta ?? {};
        const promptTokens = meta.cost_metric_name_1 === 'input_tokens' && typeof meta.cost_metric_value_1 === 'number' ? meta.cost_metric_value_1 : 0;
        return { vectors: data as number[][], promptTokens };
    }
}
