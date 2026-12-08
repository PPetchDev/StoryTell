import { Logger } from '@nestjs/common';

import {
    ModelGatewayError,
    ModelRefusalError,
    OutOfCreditError,
    ProviderOutageError,
    UnparseableOutputError,
} from '../../../errors/model-gateway.errors.js';
import { AudioData, CreditBalance, DictationLanguage, ImageData } from '../model-gateway.js';
import {
    defaultSleep,
    FetchLike,
    isRetryable,
    MAX_RETRIES,
    NetworkError,
    readJson,
    retryDelayMs,
    sendRequest,
    SleepFn,
} from './http.js';
import { ImageModelSpec } from './model-table.js';

export const VENICE_BASE_URL = 'https://api.venice.ai/api/v1';

/** Every image is a 2:3 portrait (spec: "Image generation ... the fixed 2:3 size"). */
export const IMAGE_ASPECT_RATIO = '2:3';

export interface VeniceImageRequest {
    model: ImageModelSpec;
    prompt: string;
    /** Input images for multi-edit: the first is the base, the rest are layers. */
    referenceImages?: ImageData[];
    /** Sent as `resolution` on either endpoint; left out, Venice draws at 1K. */
    resolution?: '2K';
}

export interface VeniceTranscriptionRequest {
    /** Venice's model id. */
    modelId: string;
    audio: AudioData;
    language: DictationLanguage;
}

export interface VeniceTranscription {
    text: string;
    /** The audio's length in seconds, when Venice reports it. */
    durationSeconds?: number;
}

export interface VeniceSpeechRequest {
    /** Venice's model id. */
    modelId: string;
    input: string;
    voice: string;
    /** A language hint, sent only when given. */
    language?: string;
    /** A style prompt, sent only when given (Qwen 3 reads it; others ignore it). */
    prompt?: string;
}

/** What `GET /models?type=tts` says about one speech model. */
export interface VeniceSpeechModel {
    /** Every voice id it lists, in any language. */
    voices: string[];
    /** USD per million input characters. */
    priceUsdPerMillion: number;
}

/** The file extension a recording's type is sent under: some servers go by the name. */
const AUDIO_EXTENSIONS: Array<[prefix: string, extension: string]> = [
    ['audio/webm', 'webm'],
    ['audio/mp4', 'm4a'],
    ['audio/x-m4a', 'm4a'],
    ['audio/ogg', 'ogg'],
    ['audio/wav', 'wav'],
    ['audio/x-wav', 'wav'],
];

/**
 * Venice image and audio calls. Image request fields per https://docs.venice.ai/swagger.yaml
 * (GenerateImageRequest, MultiEditImageRequest) and the ticket 18 check
 * (prototypes/image-check/check.mjs). A 402 is out of image credit; a 422, a blurred result
 * or a content-violation result is a refusal.
 */
export class VeniceClient {
    private readonly logger = new Logger(VeniceClient.name);
    private promptLimits: Promise<Map<string, number>> | undefined;
    private speechModels: Promise<Map<string, VeniceSpeechModel>> | undefined;

    constructor(
        private readonly apiKey: string | undefined,
        private readonly adminKey: string | undefined,
        private readonly fetchImpl: FetchLike,
        private readonly sleep: SleepFn = defaultSleep,
        private readonly baseUrl = VENICE_BASE_URL,
    ) {}

    /** The JSON body an image request becomes. Exposed so contract tests can check it. */
    static buildBody(request: VeniceImageRequest, prompt: string): Record<string, unknown> {
        const { model } = request;
        if (model.endpoint === 'generate') {
            return {
                model: model.id,
                prompt,
                aspect_ratio: IMAGE_ASPECT_RATIO, // Qwen Image models reject width/height
                format: 'jpeg',
                safe_mode: false,
                hide_watermark: true,
                return_binary: false,
                variants: 1,
                ...(request.resolution ? { resolution: request.resolution } : {}),
            };
        }
        return {
            modelId: model.id,
            prompt,
            images: (request.referenceImages ?? []).map((image) => image.bytes.toString('base64')),
            aspect_ratio: IMAGE_ASPECT_RATIO,
            output_format: 'jpeg',
            safe_mode: false,
            ...(request.resolution ? { resolution: request.resolution } : {}),
        };
    }

    /**
     * `POST /image/background-remove`, per https://docs.venice.ai/api-reference/endpoint/image/background-remove
     * (read 2026-11-18): the image as base64 in `image`; the answer is a PNG with transparency.
     */
    async removeBackground(image: ImageData): Promise<ImageData> {
        const response = await this.send('/image/background-remove', {
            method: 'POST',
            headers: { ...this.inferenceHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ image: image.bytes.toString('base64') }),
        });
        if (!response.ok) {
            throw this.toError(response.status, await readJson(response));
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.startsWith('image/')) throw new UnparseableOutputError('background-remove returned no image.');
        return { bytes: Buffer.from(await response.arrayBuffer()), mimeType: contentType.split(';')[0] };
    }

    async generate(request: VeniceImageRequest): Promise<ImageData> {
        const prompt = await this.fitPrompt(request.model, request.prompt);
        const body = VeniceClient.buildBody(request, prompt);
        const path = request.model.endpoint === 'generate' ? '/image/generate' : '/image/multi-edit';
        const response = await this.send(path, {
            method: 'POST',
            headers: { ...this.inferenceHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (!response.ok) {
            throw this.toError(response.status, await readJson(response));
        }
        if (response.headers.get('x-venice-is-content-violation') === 'true') {
            throw new ModelRefusalError('Venice flagged the image as a content violation.');
        }
        if (response.headers.get('x-venice-is-blurred') === 'true') {
            throw new ModelRefusalError('Venice returned the image blurred.');
        }

        const contentType = response.headers.get('content-type') ?? '';
        if (contentType.startsWith('image/')) {
            return {
                bytes: Buffer.from(await response.arrayBuffer()),
                mimeType: contentType.split(';')[0],
            };
        }
        const json = await readJson(response);
        const base64 = json?.images?.[0];
        if (typeof base64 !== 'string' || base64.length === 0) {
            if (Number(response.headers.get('x-venice-content-violation-count')) > 0) {
                throw new ModelRefusalError('Venice rejected the image under its content policy.');
            }
            throw new UnparseableOutputError(`${request.model.id} returned no image.`);
        }
        return { bytes: Buffer.from(base64, 'base64'), mimeType: 'image/jpeg' };
    }

    // Audio: transcription (Dictation), and speech and the voice list (Read aloud). Same headers,
    // retries and error mapping as images.

    /**
     * `POST /audio/speech`, per https://docs.venice.ai/api-reference/endpoint/audio/speech (read
     * 2026-11-09): `model`, `input`, `voice`, `response_format`, `speed`; the answer is the audio's
     * bytes. Not streamed.
     */
    async speak(request: VeniceSpeechRequest): Promise<Buffer> {
        const response = await this.send('/audio/speech', {
            method: 'POST',
            headers: { ...this.inferenceHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: request.modelId,
                input: request.input,
                voice: request.voice,
                response_format: 'mp3',
                speed: 1,
                ...(request.language ? { language: request.language } : {}),
                ...(request.prompt ? { prompt: request.prompt.slice(0, 500) } : {}),
            }),
        });
        if (!response.ok) throw this.toError(response.status, await readJson(response));
        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.startsWith('audio/')) {
            throw new UnparseableOutputError(`${request.modelId} returned no audio.`);
        }
        return Buffer.from(await response.arrayBuffer());
    }

    /**
     * A speech model's voices and price from `GET /models?type=tts`: its `voices` array and
     * `pricing.input` (USD per million characters). Read once per process, like the image prompt
     * limits, and read again after a failure. Undefined when the list can't be read or doesn't
     * carry the model, so the caller uses its stored fallback.
     */
    async speechModel(modelId: string): Promise<VeniceSpeechModel | undefined> {
        this.speechModels ??= this.loadSpeechModels().catch((error: Error) => {
            this.logger.warn(`Could not read Venice speech models (${error.message}); using fallbacks.`);
            this.speechModels = undefined; // try again on the next call
            return new Map<string, VeniceSpeechModel>();
        });
        return (await this.speechModels).get(modelId);
    }

    private async loadSpeechModels(): Promise<Map<string, VeniceSpeechModel>> {
        const response = await sendRequest(this.fetchImpl, `${this.baseUrl}/models?type=tts`, {
            method: 'GET',
            headers: this.inferenceHeaders(),
        });
        const json = await readJson(response);
        if (!response.ok || !Array.isArray(json?.data)) {
            throw new Error(`GET /models?type=tts answered ${response.status}`);
        }
        const models = new Map<string, VeniceSpeechModel>();
        for (const entry of json.data) {
            const spec = entry?.model_spec;
            const voices = spec?.voices;
            // `pricing.input` is `{ usd, diem }` today; a bare number is read the same.
            const input = spec?.pricing?.input;
            const price = typeof input === 'number' ? input : input?.usd;
            if (typeof entry?.id !== 'string' || !Array.isArray(voices) || typeof price !== 'number') continue;
            models.set(entry.id, {
                voices: voices.filter((voice: unknown): voice is string => typeof voice === 'string'),
                priceUsdPerMillion: price,
            });
        }
        return models;
    }

    /**
     * `POST /audio/transcriptions`, multipart, per
     * https://docs.venice.ai/api-reference/endpoint/audio/transcriptions (read 2026-11-09):
     * `file`, `model`, `language` (Whisper only), `response_format` and `timestamps`; the
     * answer is `{ text, duration? }`. `fetch` writes the multipart boundary itself.
     */
    async transcribe(request: VeniceTranscriptionRequest): Promise<VeniceTranscription> {
        const form = new FormData();
        const file = new Blob([new Uint8Array(request.audio.bytes)], { type: request.audio.mimeType });
        form.append('file', file, `dictation.${audioExtension(request.audio.mimeType)}`);
        form.append('model', request.modelId);
        form.append('language', request.language);
        form.append('response_format', 'json');
        form.append('timestamps', 'false');

        const response = await this.send('/audio/transcriptions', {
            method: 'POST',
            headers: this.inferenceHeaders(),
            body: form,
        });
        const json = await readJson(response);
        if (!response.ok) throw this.toError(response.status, json);
        if (typeof json?.text !== 'string') {
            throw new UnparseableOutputError(`${request.modelId} returned no text.`);
        }
        const duration = json.duration;
        return {
            text: json.text,
            ...(typeof duration === 'number' && Number.isFinite(duration) && duration > 0 ? { durationSeconds: duration } : {}),
        };
    }

    /**
     * Remaining Venice credit, which images, audio and text on Venice all spend. With an Admin key,
     * `GET /billing/balance`; without one, `GET /api_keys/rate_limits`, which answers to the ordinary
     * inference key (.scratch/text-fallback/spec.md, "Venice's balance without an Admin key"). With
     * neither key the balance is unknown and the usage view shows spend alone.
     */
    async credit(): Promise<CreditBalance> {
        if (this.adminKey) return this.adminBalance();
        if (!this.apiKey) return { remainingUsd: null, limitUsd: null };
        const response = await this.send('/api_keys/rate_limits', { method: 'GET', headers: this.inferenceHeaders() });
        const json = await readJson(response);
        if (!response.ok) throw this.toError(response.status, json);
        // `{ data: { balances: { USD, DIEM, BUNDLED_CREDITS } } }`, measured 2026-11-17. Only USD is
        // dollars, as `usd` is on the admin path; DIEM and bundled credits are left out of both.
        const usd = json?.data?.balances?.USD;
        if (usd !== null && typeof usd !== 'number') {
            throw new UnparseableOutputError('Venice returned a balance that could not be read.');
        }
        return { remainingUsd: Math.max(0, usd ?? 0), limitUsd: null };
    }

    /** `GET /billing/balance`, which answers only to an Admin key. */
    private async adminBalance(): Promise<CreditBalance> {
        const response = await this.send('/billing/balance', {
            method: 'GET',
            headers: { Authorization: `Bearer ${this.adminKey}` },
        });
        const json = await readJson(response);
        if (!response.ok) throw this.toError(response.status, json);
        const usd = json?.balances?.usd;
        if (usd !== null && typeof usd !== 'number') {
            throw new UnparseableOutputError('Venice returned a balance that could not be read.');
        }
        // Null means zero. A prepaid balance has no cap to report.
        return { remainingUsd: Math.max(0, usd ?? 0), limitUsd: null };
    }

    /**
     * Prompt limits differ by model (1500 characters for qwen-edit-uncensored). They are read
     * once from `GET /models`, and a longer prompt is cut to fit rather than refused.
     */
    private async fitPrompt(model: ImageModelSpec, prompt: string): Promise<string> {
        const limit = (await this.promptLimit(model)) ?? model.fallbackPromptCharacterLimit;
        if (prompt.length <= limit) return prompt;
        this.logger.warn(`Prompt of ${prompt.length} characters cut to ${limit} for ${model.id}.`);
        return prompt.slice(0, limit);
    }

    private async promptLimit(model: ImageModelSpec): Promise<number | undefined> {
        this.promptLimits ??= this.loadPromptLimits().catch((error: Error) => {
            this.logger.warn(`Could not read Venice model limits (${error.message}); using fallbacks.`);
            this.promptLimits = undefined; // try again on the next call
            return new Map<string, number>();
        });
        return (await this.promptLimits).get(model.id);
    }

    private async loadPromptLimits(): Promise<Map<string, number>> {
        const limits = new Map<string, number>();
        // Edit models are listed under `inpaint`, generation models under `image`.
        for (const type of ['image', 'inpaint']) {
            const response = await sendRequest(this.fetchImpl, `${this.baseUrl}/models?type=${type}`, {
                method: 'GET',
                headers: this.inferenceHeaders(),
            });
            const json = await readJson(response);
            if (!response.ok || !Array.isArray(json?.data)) {
                throw new Error(`GET /models?type=${type} answered ${response.status}`);
            }
            for (const entry of json.data) {
                const limit = entry?.model_spec?.constraints?.promptCharacterLimit;
                if (typeof entry?.id === 'string' && typeof limit === 'number') {
                    limits.set(entry.id, limit);
                }
            }
        }
        return limits;
    }

    /**
     * The raw `data` entries of `GET /models?type=image` (draws from text) or `?type=inpaint`
     * (edits from pictures), for Settings' image model list (.scratch/task-model-routes/spec.md).
     * Free to read; throws when the list cannot be read, so the caller keeps its fixed list.
     */
    async listImageModels(type: 'image' | 'inpaint'): Promise<Record<string, any>[]> {
        const response = await sendRequest(this.fetchImpl, `${this.baseUrl}/models?type=${type}`, {
            method: 'GET',
            headers: this.inferenceHeaders(),
            signal: AbortSignal.timeout(20_000),
        });
        const json = await readJson(response);
        if (!response.ok || !Array.isArray(json?.data)) throw new Error(`GET /models?type=${type} answered ${response.status}`);
        return json.data.filter((entry: unknown): entry is Record<string, any> => typeof entry === 'object' && entry !== null);
    }

    private inferenceHeaders(): Record<string, string> {
        if (!this.apiKey) throw new ProviderOutageError('VENICE_API_KEY is not set.');
        return { Authorization: `Bearer ${this.apiKey}` };
    }

    /** Retries a 429 or 503 on the same model; both are refused before inference, so never billed. */
    private async send(path: string, init: RequestInit): Promise<Response> {
        for (let attempt = 0; ; attempt++) {
            let response: Response;
            try {
                response = await sendRequest(this.fetchImpl, `${this.baseUrl}${path}`, init);
            } catch (error) {
                if (error instanceof NetworkError) throw new ProviderOutageError(error.message);
                throw error;
            }
            if (!isRetryable(response.status) || attempt >= MAX_RETRIES) return response;
            const delay = retryDelayMs(attempt, response.headers.get('retry-after'));
            this.logger.warn(`Venice answered ${response.status} on ${path}; retrying in ${delay} ms`);
            await this.sleep(delay);
        }
    }

    private toError(status: number, json: Record<string, any> | undefined): ModelGatewayError {
        const detail = typeof json?.error === 'string' ? json.error : `HTTP ${status}`;
        const details = json?.details ? ` ${JSON.stringify(json.details)}` : '';
        if (status === 402) return new OutOfCreditError('image', `Venice: ${detail}`);
        if (status === 422) return new ModelRefusalError(`Venice: ${detail}`);
        return new ProviderOutageError(`Venice: ${detail}${details}`);
    }
}

function audioExtension(mimeType: string): string {
    const type = mimeType.toLowerCase();
    return AUDIO_EXTENSIONS.find(([prefix]) => type.startsWith(prefix))?.[1] ?? 'webm';
}
