import { ModelScopeQuotaUsedUpError, ProviderOutageError, UnparseableOutputError } from '../../../errors/model-gateway.errors.js';
import { ImageData } from '../model-gateway.js';
import { defaultSleep, FetchLike, MAX_RETRIES, NetworkError, retryDelayMs, sendRequest, SleepFn } from './http.js';

/** The international host: the .cn one refuses our token. `MODELSCOPE_BASE_URL` overrides it. */
export const MODELSCOPE_BASE_URL = 'https://api-inference.modelscope.ai/v1';
export const MODELSCOPE_HOST = 'modelscope';
/** 2:3, as every Snapshot and Expression is drawn. */
export const MODELSCOPE_SIZE = '832x1248';
/** Kept as long as Qwen-Image takes comfortably; a longer prompt is cut, as Venice's are. */
export const MODELSCOPE_PROMPT_LIMIT = 4_000;
export const MODELSCOPE_POLL_MS = 5_000;
/** A Wardrobe picture is waited on inside its request and the web gives up after 180 s, as for Alibaba. */
export const MODELSCOPE_DEADLINE_MS = 170_000;
/** More than about 5 calls at once on one model is answered 429; a sixth waits its turn here. */
export const MODELSCOPE_PARALLEL_PER_MODEL = 5;
const REQUEST_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export interface ModelScopeImageRequest {
    model: string;
    prompt: string;
    /** At most one: ModelScope's edit models take a single picture. */
    referenceImages?: ImageData[];
}

/** One model's turnstile: at most MODELSCOPE_PARALLEL_PER_MODEL draws run, the rest wait in order. */
class Turnstile {
    private running = 0;
    private readonly waiting: (() => void)[] = [];

    async run<T>(work: () => Promise<T>): Promise<T> {
        if (this.running >= MODELSCOPE_PARALLEL_PER_MODEL) await new Promise<void>((resolve) => this.waiting.push(resolve));
        else this.running++;
        try {
            return await work();
        } finally {
            const next = this.waiting.shift();
            if (next) next();
            else this.running--;
        }
    }
}

/**
 * Pictures drawn on ModelScope's free daily quota (.scratch/task-model-routes/spec.md). A draw is
 * asynchronous: the POST answers a task id at once, and the task is read every 5 s until it
 * SUCCEEDs (its first picture is downloaded) or FAILs, for at most 170 s.
 *
 * A 429 is a busy host and retried with backoff, unless its text says "insufficient balance":
 * today's quota is used up, which is never retried. No error carries the token.
 */
export class ModelScopeImageClient {
    private readonly turnstiles = new Map<string, Turnstile>();

    constructor(
        private readonly token: string,
        private readonly fetchImpl: FetchLike,
        private readonly baseUrl = MODELSCOPE_BASE_URL,
        private readonly sleep: SleepFn = defaultSleep,
        private readonly now: () => number = Date.now,
    ) {}

    /** The JSON body a draw becomes: a picture goes as a data URL in `image_url`, only when there is one. */
    static buildBody(request: ModelScopeImageRequest): Record<string, unknown> {
        const pictures = (request.referenceImages ?? []).map((image) => `data:${image.mimeType};base64,${image.bytes.toString('base64')}`);
        return {
            model: request.model,
            prompt: request.prompt.slice(0, MODELSCOPE_PROMPT_LIMIT),
            size: MODELSCOPE_SIZE,
            ...(pictures.length > 0 ? { image_url: pictures } : {}),
        };
    }

    generate(request: ModelScopeImageRequest): Promise<ImageData> {
        let turnstile = this.turnstiles.get(request.model);
        if (!turnstile) {
            turnstile = new Turnstile();
            this.turnstiles.set(request.model, turnstile);
        }
        return turnstile.run(() => this.draw(request));
    }

    private async draw(request: ModelScopeImageRequest): Promise<ImageData> {
        const deadline = this.now() + MODELSCOPE_DEADLINE_MS;
        const started = await this.call(`${this.baseUrl}/images/generations`, {
            method: 'POST',
            headers: { ...this.auth(), 'Content-Type': 'application/json', 'X-ModelScope-Async-Mode': 'true' },
            body: JSON.stringify(ModelScopeImageClient.buildBody(request)),
        });
        const taskId = started?.task_id;
        if (typeof taskId !== 'string' || taskId === '') throw new UnparseableOutputError(`${request.model} on ModelScope returned no task.`);

        for (;;) {
            if (this.now() >= deadline) throw new ProviderOutageError(`ModelScope: ${request.model} took longer than ${MODELSCOPE_DEADLINE_MS / 1000} s.`);
            await this.sleep(MODELSCOPE_POLL_MS);
            const task = await this.call(`${this.baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
                method: 'GET',
                headers: { ...this.auth(), 'X-ModelScope-Task-Type': 'image_generation' },
            });
            const status = task?.task_status;
            if (status === 'SUCCEED') {
                const url = task?.output_images?.[0];
                if (typeof url !== 'string' || url === '') throw new UnparseableOutputError(`${request.model} on ModelScope returned no picture.`);
                return this.download(url);
            }
            if (status === 'FAILED') throw new ProviderOutageError(`ModelScope: ${request.model} failed to draw${this.reason(task)}.`);
        }
    }

    private auth(): Record<string, string> {
        return { Authorization: `Bearer ${this.token}` };
    }

    /** One request, its JSON answer; a busy 429 or 503 is retried with backoff, a used-up quota is not. */
    private async call(url: string, init: RequestInit): Promise<Record<string, any> | undefined> {
        for (let attempt = 0; ; attempt++) {
            const response = await this.send(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
            const text = await response.text().catch(() => '');
            if (response.ok) return parse(text);
            if (response.status === 429 && /insufficient\s+balance/i.test(text)) throw new ModelScopeQuotaUsedUpError();
            if ((response.status === 429 || response.status === 503) && attempt < MAX_RETRIES) {
                await this.sleep(retryDelayMs(attempt, response.headers.get('retry-after')));
                continue;
            }
            // The token is never echoed: a 401 or 403 says only that it was refused.
            if (response.status === 401 || response.status === 403) throw new ProviderOutageError(`ModelScope refused the token (HTTP ${response.status}).`);
            throw new ProviderOutageError(`ModelScope: HTTP ${response.status}${this.reason(parse(text))}`);
        }
    }

    private async download(url: string): Promise<ImageData> {
        const picture = await this.send(url, { method: 'GET', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        const contentType = (picture.headers.get('content-type') ?? '').split(';')[0];
        if (!picture.ok || !contentType.startsWith('image/')) {
            throw new ProviderOutageError(`ModelScope: the picture could not be downloaded (HTTP ${picture.status}).`);
        }
        return { bytes: Buffer.from(await picture.arrayBuffer()), mimeType: contentType };
    }

    private async send(url: string, init: RequestInit): Promise<Response> {
        try {
            return await sendRequest(this.fetchImpl, url, init);
        } catch (error) {
            throw new ProviderOutageError(error instanceof NetworkError ? error.message : `ModelScope: ${(error as Error).message}`);
        }
    }

    /** The provider's own words on a failure, without the token, prefixed for a sentence. */
    private reason(json: Record<string, any> | undefined): string {
        const raw = json?.errors?.message ?? json?.error?.message ?? json?.message ?? json?.Message;
        if (typeof raw !== 'string' || raw === '') return '';
        return `: ${raw.split(this.token).join('[token]').slice(0, 300)}`;
    }
}

function parse(text: string): Record<string, any> | undefined {
    try {
        return JSON.parse(text) as Record<string, any>;
    } catch {
        return undefined;
    }
}
