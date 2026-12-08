import { ModelRefusalError, ProviderOutageError, UnparseableOutputError } from '../../../errors/model-gateway.errors.js';
import { ImageData, SnapshotSize } from '../model-gateway.js';
import { FetchLike, NetworkError, readJson, sendRequest } from './http.js';

/** The Token Plan's international (Singapore) host; `ALIBABA_BASE_URL` overrides it. */
export const ALIBABA_BASE_URL = 'https://token-plan.ap-southeast-1.maas.aliyuncs.com';
export const ALIBABA_HOST = 'alibaba';
const GENERATION_PATH = '/api/v1/services/aigc/multimodal-generation/generation';

/**
 * Alibaba's picture models draw at an explicit pixel size. Both are 2:3, like Venice's Snapshots, and
 * inside Qwen Image 3 Pro's 512*512 and Wan 2.7's 768*768 to 2048*2048 total-pixel ranges, with or
 * without input pictures.
 */
export const ALIBABA_SIZES: Record<SnapshotSize, string> = { '1K': '1024*1536', '2K': '1344*2016' };
/** Kept inside the 4,500 tokens Alibaba recommends for the 3.0 series; a longer prompt is cut, as Venice's are. */
export const ALIBABA_PROMPT_LIMIT = 5_000;
/**
 * A Qwen Image 3 Pro draw took 61-208 s by hand (2026-12-04). A Wardrobe picture is waited on inside
 * its request, and the web's /api rewrite gives up after 180 s (apps/web/next.config.ts), so the
 * draw gives up a little before that and its error reaches the author in words.
 */
const GENERATE_TIMEOUT_MS = 170_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export interface AlibabaImageRequest {
    /** One of ALIBABA_OFFERS: qwen-image-3.0-pro, wan2.7-image or wan2.7-image-pro. */
    model: string;
    prompt: string;
    /** Sent before the text, each as its own picture; at most MAX_REFERENCE_IMAGES. */
    referenceImages?: ImageData[];
    size: SnapshotSize;
}

/**
 * Pictures drawn by Qwen Image 3 Pro or Wan 2.7 (Pro) on the user's Alibaba Token Plan (.scratch/alibaba-snapshots/spec.md),
 * through DashScope's multimodal-generation endpoint as the hand test of 2026-12-04 called it. The
 * answer is synchronous: a picture URL that expires in 24 hours, downloaded at once.
 *
 * It never retries: the real gateway falls back to Venice instead, so nothing reaches Alibaba
 * except the one call a user's press makes. A refusal by Alibaba's moderation (`DataInspectionFailed`)
 * is a refusal; every other failure is an outage. No error carries the key.
 */
export class AlibabaImageClient {
    constructor(
        private readonly apiKey: string,
        private readonly fetchImpl: FetchLike,
        private readonly baseUrl = ALIBABA_BASE_URL,
    ) {}

    /** The JSON body a draw becomes. */
    static buildBody(request: AlibabaImageRequest): Record<string, unknown> {
        const pictures = (request.referenceImages ?? []).map((image) => ({ image: `data:${image.mimeType};base64,${image.bytes.toString('base64')}` }));
        return {
            model: request.model,
            input: { messages: [{ role: 'user', content: [...pictures, { text: request.prompt.slice(0, ALIBABA_PROMPT_LIMIT) }] }] },
            parameters: { size: ALIBABA_SIZES[request.size], watermark: false },
        };
    }

    async generate(request: AlibabaImageRequest): Promise<ImageData> {
        const response = await this.send(`${this.baseUrl}${GENERATION_PATH}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(AlibabaImageClient.buildBody(request)),
            signal: AbortSignal.timeout(GENERATE_TIMEOUT_MS),
        });
        const json = await readJson(response);
        if (!response.ok) throw this.toError(response.status, json);
        const url = json?.output?.choices?.[0]?.message?.content?.find?.((part: { image?: unknown }) => typeof part?.image === 'string')?.image;
        if (typeof url !== 'string' || url === '') throw new UnparseableOutputError(`${request.model} returned no picture.`);

        const picture = await this.send(url, { method: 'GET', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
        const contentType = (picture.headers.get('content-type') ?? '').split(';')[0];
        if (!picture.ok || !contentType.startsWith('image/')) {
            throw new ProviderOutageError(`Alibaba: the picture could not be downloaded (HTTP ${picture.status}).`);
        }
        return { bytes: Buffer.from(await picture.arrayBuffer()), mimeType: contentType };
    }

    private async send(url: string, init: RequestInit): Promise<Response> {
        try {
            return await sendRequest(this.fetchImpl, url, init);
        } catch (error) {
            throw new ProviderOutageError(error instanceof NetworkError ? error.message : `Alibaba: ${(error as Error).message}`);
        }
    }

    private toError(status: number, json: Record<string, any> | undefined): Error {
        const code = typeof json?.code === 'string' ? json.code : `HTTP ${status}`;
        if (code === 'DataInspectionFailed') return new ModelRefusalError(`Alibaba: ${String(json?.message ?? 'refused by its content check')}`);
        // The key is never echoed: a 401 or 403 says only that it was refused.
        if (status === 401 || status === 403) return new ProviderOutageError(`Alibaba refused the key (HTTP ${status}).`);
        const message = typeof json?.message === 'string' ? json.message.split(this.apiKey).join('[key]') : '';
        return new ProviderOutageError(`Alibaba: ${code}${message ? ` ${message}` : ''}`);
    }
}
