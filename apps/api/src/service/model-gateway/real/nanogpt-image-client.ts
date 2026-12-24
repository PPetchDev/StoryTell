import { NoPicturesLeftTodayError, ProviderOutageError, UnparseableOutputError } from '../../../errors/model-gateway.errors.js';
import { ImageData } from '../model-gateway.js';
import { defaultSleep, FetchLike, isRetryable, MAX_RETRIES, NetworkError, readJson, retryDelayMs, sendRequest, SleepFn } from './http.js';

/**
 * NanoGPT's OpenAI-style image endpoint, per
 * https://docs.nano-gpt.com/api-reference/endpoint/image-generation-openai (read 2026-12-08).
 * The docs name api.nano-gpt.com; the owner's working script calls nano-gpt.com, which serves the same path.
 */
export const NANOGPT_IMAGE_URL = 'https://nano-gpt.com/v1/images/generations';
/** The subscription's image models, public, no key: the list Settings offers. */
export const NANOGPT_IMAGE_MODELS_URL = 'https://nano-gpt.com/api/subscription/v1/image-models';
/** The docs cap each uploaded picture at 4 MB. */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const GENERATE_TIMEOUT_MS = 170_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const LIST_TIMEOUT_MS = 20_000;
/** When the list cannot say: the shortest limit among the subscription's models (z-image-turbo). */
export const NANOGPT_FALLBACK_PROMPT_LIMIT = 1_200;

/** What the subscription list says about one image model. */
export interface NanoGptImageModel {
    id: string;
    name: string;
    /** Whether it edits from pictures. */
    imageToImage: boolean;
    maxInputImages: number;
    maxPromptCharacters: number;
    /** As listed, `1024x1536` or `1024*1536`, and `auto`. */
    resolutions: string[];
}

export interface NanoGptImageRequest {
    model: string;
    prompt: string;
    referenceImages?: ImageData[];
    /** The model's listed sizes, to pick a 2:3 one; empty when unknown. */
    resolutions?: string[];
    promptLimit?: number;
}

/** 2:3 first, then the nearest portrait sizes the subscription's models list. */
const PORTRAIT_SIZES = ['1024x1536', '1024*1536', '832x1248', '832*1248', '768x1024', '768*1024'];

/**
 * Pictures drawn on the user's NanoGPT subscription (.scratch/task-model-routes/spec.md): 100 a day
 * are included and paid overage is off, so Usage records $0. The answer carries the picture as
 * base64 (asked for), or a signed URL that is downloaded at once. A 429 or 503 is retried; every
 * other failure is an outage, which the gateway answers by drawing on Venice once. No error carries the key.
 */
export class NanoGptImageClient {
    constructor(
        private readonly apiKey: string,
        private readonly fetchImpl: FetchLike,
        private readonly url = NANOGPT_IMAGE_URL,
        private readonly sleep: SleepFn = defaultSleep,
        private readonly listUrl = NANOGPT_IMAGE_MODELS_URL,
    ) {}

    /** The size to ask for: the model's own choice when editing, else the most portrait size it lists. */
    static sizeFor(resolutions: string[], hasReferences: boolean): string | undefined {
        if (hasReferences && resolutions.includes('auto')) return 'auto';
        return PORTRAIT_SIZES.find((size) => resolutions.includes(size));
    }

    /** The JSON body a draw becomes: one picture as `imageDataUrl`, more as `imageDataUrls`. */
    static buildBody(request: NanoGptImageRequest): Record<string, unknown> {
        const pictures = (request.referenceImages ?? []).map((image) => {
            if (image.bytes.length > MAX_UPLOAD_BYTES) throw new ProviderOutageError('NanoGPT takes pictures of at most 4 MB.');
            return `data:${image.mimeType};base64,${image.bytes.toString('base64')}`;
        });
        const size = NanoGptImageClient.sizeFor(request.resolutions ?? [], pictures.length > 0);
        return {
            model: request.model,
            prompt: request.prompt.slice(0, request.promptLimit ?? NANOGPT_FALLBACK_PROMPT_LIMIT),
            n: 1,
            response_format: 'b64_json',
            ...(size ? { size } : {}),
            ...(pictures.length === 1 ? { imageDataUrl: pictures[0] } : {}),
            ...(pictures.length > 1 ? { imageDataUrls: pictures } : {}),
        };
    }

    async generate(request: NanoGptImageRequest): Promise<ImageData> {
        const body = JSON.stringify(NanoGptImageClient.buildBody(request));
        let response: Response;
        for (let attempt = 0; ; attempt++) {
            response = await this.send(this.url, {
                method: 'POST',
                headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
                body,
                signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
            });
            if (!isRetryable(response.status) || attempt >= MAX_RETRIES) break;
            await this.sleep(retryDelayMs(attempt, response.headers.get('retry-after')));
        }
        const json = await readJson(response);
        if (!response.ok) throw this.toError(response.status, json);

        const first = json?.data?.[0];
        if (typeof first?.b64_json === 'string' && first.b64_json !== '') {
            const bytes = Buffer.from(first.b64_json, 'base64');
            return { bytes, mimeType: sniffImageType(bytes) };
        }
        if (typeof first?.url === 'string' && first.url !== '') return this.download(first.url);
        throw new UnparseableOutputError(`${request.model} on NanoGPT returned no picture.`);
    }

    /** The subscription's image models. Public, so no key is sent; throws when the list cannot be read. */
    async listModels(): Promise<NanoGptImageModel[]> {
        const response = await sendRequest(this.fetchImpl, this.listUrl, { method: 'GET', signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
        const json = await readJson(response);
        if (!response.ok || !Array.isArray(json?.data)) throw new Error(`GET subscription image-models answered ${response.status}`);
        const models: NanoGptImageModel[] = [];
        for (const entry of json.data) {
            if (typeof entry?.id !== 'string' || entry.id === '') continue;
            const params = entry.supported_parameters ?? {};
            const imageToImage = entry.capabilities?.image_to_image === true;
            models.push({
                id: entry.id,
                name: typeof entry.name === 'string' && entry.name !== '' ? entry.name : entry.id,
                imageToImage,
                maxInputImages: imageToImage ? (typeof params.max_input_images === 'number' ? params.max_input_images : 1) : 0,
                maxPromptCharacters: typeof params.max_prompt_characters === 'number' ? params.max_prompt_characters : NANOGPT_FALLBACK_PROMPT_LIMIT,
                resolutions: Array.isArray(params.resolutions) ? params.resolutions.filter((r: unknown): r is string => typeof r === 'string') : [],
            });
        }
        return models;
    }

    private async download(url: string): Promise<ImageData> {
        const picture = await this.send(url, { method: 'GET', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        const contentType = (picture.headers.get('content-type') ?? '').split(';')[0];
        if (!picture.ok || !contentType.startsWith('image/')) {
            throw new ProviderOutageError(`NanoGPT: the picture could not be downloaded (HTTP ${picture.status}).`);
        }
        return { bytes: Buffer.from(await picture.arrayBuffer()), mimeType: contentType };
    }

    private async send(url: string, init: RequestInit): Promise<Response> {
        try {
            return await sendRequest(this.fetchImpl, url, init);
        } catch (error) {
            throw new ProviderOutageError(error instanceof NetworkError ? error.message : `NanoGPT: ${(error as Error).message}`);
        }
    }

    private toError(status: number, json: Record<string, any> | undefined): Error {
        // The key is never echoed: a 401 or 403 says only that it was refused.
        if (status === 401 || status === 403) return new ProviderOutageError(`NanoGPT refused the key (HTTP ${status}).`);
        // Overage is off, so a 402 means today's included pictures are used up; the gateway decides who draws instead.
        if (status === 402) return new NoPicturesLeftTodayError('NanoGPT: no subscription pictures are left today (HTTP 402).');
        const raw = json?.error?.message ?? json?.message ?? json?.error;
        const message = typeof raw === 'string' ? raw.split(this.apiKey).join('[key]').slice(0, 300) : '';
        return new ProviderOutageError(`NanoGPT: HTTP ${status}${message ? ` ${message}` : ''}`);
    }
}

/** The picture's type from its first bytes; NanoGPT's base64 answer carries none. */
export function sniffImageType(bytes: Buffer): string {
    if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
    if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
    return 'image/png';
}
