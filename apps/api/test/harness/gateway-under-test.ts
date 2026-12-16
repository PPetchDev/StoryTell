import { TextHost as TextHostName } from '../../src/config/app-config.js';
import { FetchLike, SleepFn } from '../../src/service/model-gateway/real/http.js';
import {
    GatewayModelSettings,
    NewUsageRecord,
    RealModelGateway,
} from '../../src/service/model-gateway/real/real-model-gateway.js';
import { buildTextHosts } from '../../src/service/model-gateway/real/text-hosts.js';
import { CloudflareEmbedder } from '../../src/service/model-gateway/real/cloudflare-embedding.js';
import { AlibabaImageClient } from '../../src/service/model-gateway/real/alibaba-client.js';
import { ModelScopeImageClient } from '../../src/service/model-gateway/real/modelscope-client.js';
import { NanoGptImageClient } from '../../src/service/model-gateway/real/nanogpt-image-client.js';
import { VeniceClient } from '../../src/service/model-gateway/real/venice-client.js';

export const TEST_KEYS = {
    openRouter: 'sk-or-test-not-a-real-key',
    venice: 'venice-test-not-a-real-key',
    veniceAdmin: 'venice-admin-test-not-a-real-key',
    nanoGpt: 'sk-nano-test-not-a-real-key',
    kyrune: 'kammii-test-not-a-real-key',
    kyruneUrl: 'https://kyrune.red/api/v1',
    alibaba: 'sk-sp-alibaba-test-not-a-real-key',
    modelScope: 'ms-test-not-a-real-token',
};

export interface GatewayUnderTest {
    gateway: RealModelGateway;
    settings: GatewayModelSettings;
    records: NewUsageRecord[];
    sleeps: number[];
    /** The clock the out-of-credit memory reads; move `now` to let time pass. */
    clock: { now: number };
}

/**
 * The real gateway wired to a scripted `fetch`, in-memory Settings and an in-memory usage
 * log, with sleeps recorded instead of waited. Contract tests drive it exactly as the app
 * module does, minus the database.
 */
export function gatewayUnderTest(
    fetchImpl: FetchLike,
    options: {
        settings?: Partial<GatewayModelSettings>;
        veniceAdminKey?: string | undefined;
        textOnVenice?: boolean;
        textHosts?: TextHostName[];
        /** The app's own background remover; none by default, as without its model file. */
        ownCutout?: { available(): boolean; removeBackground(image: { bytes: Buffer; mimeType: string }): Promise<{ bytes: Buffer; mimeType: string }> };
        /** The soft cut-out; none by default. */
        softCutout?: { removeBackground(image: { bytes: Buffer; mimeType: string }): Promise<{ bytes: Buffer; mimeType: string }>; plan?(image: { bytes: Buffer; mimeType: string }): Promise<'now' | 'later'>; enlarges?(): boolean };
        /** The embeddings backup (.scratch/own-embeddings/spec.md); none by default, as without its model files. */
        ownEmbedder?: { available(): boolean; embed(inputs: string[]): Promise<{ vectors: number[][]; promptTokens: number }> };
        /** Cloudflare Workers AI embeddings, on the same scripted fetch; none by default, as without CLOUDFLARE_* keys. */
        cloudflare?: { accountId: string; apiToken: string };
        /** The app's own speech (.scratch/own-speech/spec.md); none by default, as without its model files. */
        ownSpeech?: { available(): boolean; voices(): string[]; speaks(voice: string): boolean; speak(text: string, voice: string): Promise<Buffer> };
        /** An Alibaba key, so the Alibaba model can draw Snapshots; none by default. */
        alibabaKey?: string;
        /** A ModelScope token, so routes may name ModelScope; none by default. */
        modelScopeKey?: string;
        /** Pictures on the NanoGPT subscription (its key is TEST_KEYS.nanoGpt); off by default. */
        nanoGptImages?: boolean;
        /** How long a balance reading is reused; 0 (read every time) by default. */
        creditCacheMs?: number;
    } = {},
): GatewayUnderTest {
    const settings: GatewayModelSettings = {
        playModel: 'glm-5.3',
        imageModel: 'seedream-v4-edit',
        snapshotSize: '1K',
        samplers: {},
        ...options.settings,
    };
    const records: NewUsageRecord[] = [];
    const sleeps: number[] = [];
    const sleep: SleepFn = async (ms) => {
        sleeps.push(ms);
    };
    const venice = new VeniceClient(TEST_KEYS.venice, 'veniceAdminKey' in options ? options.veniceAdminKey : TEST_KEYS.veniceAdmin, fetchImpl, sleep);
    const clock = { now: 1_000_000 };
    const gateway = new RealModelGateway({
        // .scratch/text-fallback/spec.md: TEXT_HOSTS; `textOnVenice` is TEXT_HOST=venice from before the chain.
        textHosts: buildTextHosts(options.textHosts ?? (options.textOnVenice ? ['venice'] : ['openrouter']), TEST_KEYS, fetchImpl, venice, sleep),
        venice,
        alibaba: options.alibabaKey ? new AlibabaImageClient(options.alibabaKey, fetchImpl) : undefined,
        modelScope: options.modelScopeKey ? new ModelScopeImageClient(options.modelScopeKey, fetchImpl, undefined, sleep, () => clock.now) : undefined,
        nanoGptImage: options.nanoGptImages ? new NanoGptImageClient(TEST_KEYS.nanoGpt, fetchImpl, undefined, sleep) : undefined,
        ownCutout: options.ownCutout,
        softCutout: options.softCutout,
        ownEmbedder: options.ownEmbedder,
        cloudflareEmbedder: options.cloudflare ? new CloudflareEmbedder(options.cloudflare.accountId, options.cloudflare.apiToken, fetchImpl) : undefined,
        ownSpeech: options.ownSpeech,
        settings: { current: async () => ({ ...settings }) },
        usage: {
            record: async (record) => {
                records.push(record);
            },
        },
        creditCacheMs: options.creditCacheMs ?? 0,
        sleep,
        now: () => clock.now,
    });
    return { gateway, settings, records, sleeps, clock };
}
