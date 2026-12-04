import { ModelRefusalError, ProviderOutageError, UnparseableOutputError } from '../../../errors/model-gateway.errors.js';
import { ALIBABA_SNAPSHOT_MODEL, ImageData, SnapshotSize } from '../model-gateway.js';
import { FetchLike, NetworkError, readJson, sendRequest } from './http.js';

/** The Token Plan's international (Singapore) host; `ALIBABA_BASE_URL` overrides it. */
export const ALIBABA_BASE_URL = 'https://token-plan.ap-southeast-1.maas.aliyuncs.com';
export const ALIBABA_HOST = 'alibaba';
const GENERATION_PATH = '/api/v1/services/aigc/multimodal-generation/generation';

/**
 * Wan 2.7 draws at an explicit pixel size. Both are 2:3, like Venice's Snapshots, and inside the 2K
 * limit Wan keeps when it edits from input pictures.
 */
export const WAN_SIZES: Record<SnapshotSize, string> = { '1K': '1024*1536', '2K': '1344*2016' };
/** Kept well inside the prompt Alibaba documents for Wan; a longer prompt is cut, as Venice's are. */
export const WAN_PROMPT_LIMIT = 5_000;
/** A Wan draw took about 10 s by hand (2026-12-04); this leaves room for a slow one. */
const GENERATE_TIMEOUT_MS = 120_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export interface AlibabaImageRequest {
    prompt: string;
    /** Sent before the text, each as its own picture; at most MAX_REFERENCE_IMAGES. */
    referenceImages?: ImageData[];
    size: SnapshotSize;
}

/**
 * Snapshots drawn by Wan 2.7 on the user's Alibaba Token Plan (.scratch/alibaba-snapshots/spec.md),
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
            model: ALIBABA_SNAPSHOT_MODEL,
            input: { messages: [{ role: 'user', content: [...pictures, { text: request.prompt.slice(0, WAN_PROMPT_LIMIT) }] }] },
            parameters: { size: WAN_SIZES[request.size], watermark: false },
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
        if (typeof url !== 'string' || url === '') throw new UnparseableOutputError(`${ALIBABA_SNAPSHOT_MODEL} returned no picture.`);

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
