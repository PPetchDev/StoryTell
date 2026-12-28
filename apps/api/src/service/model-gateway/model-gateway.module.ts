import { DynamicModule, Global, Module } from '@nestjs/common';

import { AppConfig } from '../../config/app-config.js';
import { SettingsModelModule } from '../../model/settings/settings.module.js';
import { SettingsModelService } from '../../model/settings/settings.service.js';
import { UsageRecordModelModule } from '../../model/usage-record/usage-record.module.js';
import { UsageRecordModelService } from '../../model/usage-record/usage-record.service.js';
import { AccountModelService } from '../../model/account/account.service.js';
import { CappedModelGateway } from './capped-model-gateway.js';
import { FakeModelGateway } from './fake-model-gateway.js';
import { OwnCutout } from './real/own-cutout.js';
import { OwnEmbedder } from './real/own-embedding.js';
import { CloudflareEmbedder } from './real/cloudflare-embedding.js';
import { OwnSpeech } from './real/own-speech.js';
import { SoftCutout } from './real/soft-cutout.js';
import { SpendCap } from './spend-cap.js';
import { ModelGateway } from './model-gateway.js';
import { FetchLike } from './real/http.js';
import { RealModelGateway } from './real/real-model-gateway.js';
import { buildTextHosts } from './real/text-hosts.js';
import { VeniceClient } from './real/venice-client.js';
import { AlibabaImageClient } from './real/alibaba-client.js';
import { ModelScopeImageClient } from './real/modelscope-client.js';
import { NanoGptImageClient } from './real/nanogpt-image-client.js';

/** The `fetch` the real gateway uses. A test app overrides it to replay recorded responses. */
export const GATEWAY_FETCH = Symbol('GATEWAY_FETCH');

@Global()
@Module({})
export class ModelGatewayModule {
    static forRoot(): DynamicModule {
        return {
            module: ModelGatewayModule,
            imports: [SettingsModelModule, UsageRecordModelModule],
            providers: [
                { provide: GATEWAY_FETCH, useValue: globalThis.fetch.bind(globalThis) as FetchLike },
                {
                    provide: SpendCap,
                    inject: [AccountModelService, UsageRecordModelService],
                    useFactory: (accounts: AccountModelService, usage: UsageRecordModelService) => new SpendCap(accounts, usage),
                },
                {
                    provide: ModelGateway,
                    inject: [AppConfig, GATEWAY_FETCH, SettingsModelService, UsageRecordModelService, SpendCap],
                    useFactory: (
                        config: AppConfig,
                        fetchImpl: FetchLike,
                        settings: SettingsModelService,
                        usage: UsageRecordModelService,
                        cap: SpendCap,
                    ): ModelGateway => new CappedModelGateway(gatewayFor(config, fetchImpl, settings, usage), cap),
                },
            ],
            exports: [ModelGateway, SpendCap],
        };
    }
}

/** The real gateway, or the scripted fake for tests and e2e. */
function gatewayFor(config: AppConfig, fetchImpl: FetchLike, settings: SettingsModelService, usage: UsageRecordModelService): ModelGateway {
    if (config.modelGateway === 'fake') return new FakeModelGateway();
    const keys = config.providerKeys;
    const venice = new VeniceClient(keys.venice, keys.veniceAdmin, fetchImpl);
    return new RealModelGateway({
        // .scratch/text-fallback/spec.md: TEXT_HOSTS, e.g. openrouter,venice,free; OpenRouter alone by default.
        textHosts: buildTextHosts(config.textHosts, keys, fetchImpl, venice),
        venice,
        alibaba: keys.alibaba ? new AlibabaImageClient(keys.alibaba, fetchImpl, keys.alibabaBaseUrl) : undefined,
        nanoGptImage: keys.nanoGpt ? new NanoGptImageClient(keys.nanoGpt, fetchImpl) : undefined,
        modelScope: keys.modelScope ? new ModelScopeImageClient(keys.modelScope, fetchImpl, keys.modelScopeBaseUrl) : undefined,
        ownCutout: new OwnCutout(config.cutoutModelPath),
        softCutout: new SoftCutout(config.enlargeModelPath, config.cutoutModelPath),
        ownEmbedder: new OwnEmbedder(config.embedModelDir),
        cloudflareEmbedder: keys.cloudflare ? new CloudflareEmbedder(keys.cloudflare.accountId, keys.cloudflare.apiToken, fetchImpl) : undefined,
        ownSpeech: new OwnSpeech(config.speechModelDir),
        settings: {
            current: async () => {
                const current = await settings.get();
                return {
                    playModel: current.playModel,
                    playProvider: current.playProvider,
                    nanoGptPlayModel: current.nanoGptPlayModel,
                    imageModel: current.imageModel,
                    snapshotSize: current.snapshotSize,
                    samplers: current.samplers,
                    imageRoutes: current.imageRoutes,
                };
            },
        },
        usage: { record: (record) => usage.record(record) },
    });
}
