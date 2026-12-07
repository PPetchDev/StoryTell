import { Logger } from '@nestjs/common';

import {
    ModelGatewayError,
    NoEmbeddingCreditError,
    OutOfCreditError,
    ProviderBusyError,
    ProviderOutageError,
} from '../../../errors/model-gateway.errors.js';
import {
    BACKGROUND_MODEL,
    CallKind,
    CreditBalance,
    CreditPool,
    DecisionRequest,
    DecisionResult,
    EMBEDDING_MODEL,
    EmbeddingRequest,
    EmbeddingResult,
    ImageData,
    ImageGenerationRequest,
    ImageGenerationResult,
    IMAGE_CUTOUT_MODEL,
    IMAGE_CUTOUT_PRICE_USD,
    MAX_REFERENCE_IMAGES,
    ModelGateway,
    isPlayModel,
    PLAY_MODEL_CATALOGUE,
    PlayModel,
    playModelName,
    PlaySamplers,
    RemainingCredit,
    SnapshotModel,
    SnapshotSize,
    ALIBABA_SNAPSHOT_MODEL,
    WAN_STAND_IN,
    englishVoice,
    SPEECH_MODEL,
    SpeechRequest,
    SpeechResult,
    SpeechVoice,
    DubVoices,
    DUB_SPEECH_MODEL,
    TextCompletionRequest,
    TextCompletionResult,
    TextStream,
    TextModel,
    TextStreamResult,
    TRANSCRIPTION_MODEL,
    TranscriptionRequest,
    TranscriptionResult,
} from '../model-gateway.js';
import {
    backgroundSamplers,
    BACKGROUND_BUSY_MODEL,
    drawnSize,
    PLAY_BUSY_FALLBACK,
    PLAY_BUSY_WAIT_MS,
    imageListPrice,
    EMBEDDING_MODELS,
    IMAGE_MODELS,
    imageModelForKind,
    isPlayModelKind,
    isSampledKind,
    SPEECH_MODELS,
    TEXT_MODELS,
    TRANSCRIPTION_MODELS,
    VENICE_HOST,
} from './model-table.js';
import { defaultSleep, SleepFn } from './http.js';
import { OpenRouterChatRequest, OpenRouterChatResult, SamplerRefusedError, TextBill } from './openrouter-client.js';
import { SCENE_DECISION_MODELS } from './decision-models.js';
import { NANOGPT_HOST, NanoGptTextClient } from './nanogpt-text-client.js';
import { TextHost } from './text-hosts.js';
import { AlibabaNotSetUpError, OwnCutoutUnavailableError, SoftCutoutUnsuitableError } from '../../../errors/image.errors.js';
import { OWN_CUTOUT_HOST, OWN_CUTOUT_MODEL } from './own-cutout.js';
import { OWN_EMBEDDING_HOST } from './own-embedding.js';
import { OWN_SPEECH_HOST } from './own-speech.js';
import { SOFT_CUTOUT_MODEL } from './soft-cutout.js';
import { VeniceClient } from './venice-client.js';
import { ALIBABA_HOST, AlibabaImageClient } from './alibaba-client.js';

/** How long a host that answered out of credit is passed over for the next one (.scratch/text-fallback/spec.md). */
export const OUT_OF_CREDIT_SKIP_MS = 10 * 60_000;

/** The Settings the gateway reads before each call. */
export interface GatewayModelSettings {
    playModel: PlayModel;
    imageModel: SnapshotModel;
    snapshotSize: SnapshotSize;
    /** Sampling per play model; only the current play model's values are ever read. */
    samplers: PlaySamplers;
}

export interface NewUsageRecord {
    kind: CallKind;
    pool: CreditPool;
    model: string;
    host: string;
    promptTokens: number | null;
    completionTokens: number | null;
    /** Of the prompt tokens, those the host read from its cache; left out (null) when it reported none. */
    cachedTokens?: number | null;
    images: number | null;
    /** Characters sent, for speech; left out (null) for every other kind. */
    characters?: number | null;
    costUsd: number;
    storyId: number | null;
    chatId: number | null;
    /** The AI Message the call served (.scratch/cost-view/spec.md); left out (null) for a call that served none. */
    messageId?: number | null;
}

export interface RealModelGatewayDeps {
    /**
     * The hosts text and embeddings go to, in the order they are tried (.scratch/text-fallback/spec.md).
     * At least one; OpenRouter alone by default.
     */
    textHosts: TextHost[];
    venice: VeniceClient;
    /**
     * The app's own background remover (.scratch/own-cutout/spec.md). Where it is there and its model
     * file is too, a cut-out is made on this computer for nothing; else Venice makes it.
     */
    ownCutout?: { available(): boolean; removeBackground(image: ImageData): Promise<ImageData> };
    /** The soft cut-out (.scratch/soft-cutout/spec.md): made on this computer for nothing, only when asked for by name. */
    softCutout?: { removeBackground(image: ImageData): Promise<ImageData>; plan?(image: ImageData): Promise<'now' | 'later'>; enlarges?(): boolean };
    /**
     * The embeddings backup (.scratch/own-embeddings/spec.md): bge-m3 on this computer, for nothing.
     * Asked only when no host that embeds can answer, and only where its model files are there.
     */
    ownEmbedder?: { available(): boolean; embed(inputs: string[]): Promise<{ vectors: number[][]; promptTokens: number }> };
    /**
     * The app's own speech (.scratch/own-speech/spec.md): Kokoro on this computer, for nothing, for
     * every English voice whose file is here. Other speech goes to Venice.
     */
    ownSpeech?: { available(): boolean; voices(): string[]; speaks(voice: string): boolean; speak(text: string, voice: string): Promise<Buffer> };
    /**
     * Wan 2.7 on the user's Alibaba Token Plan (.scratch/alibaba-snapshots/spec.md): draws Snapshots
     * only, and only when it is the Settings model. Absent without ALIBABA_API_KEY.
     */
    alibaba?: AlibabaImageClient;
    settings: { current(): Promise<GatewayModelSettings> };
    usage: { record(record: NewUsageRecord): Promise<void> };
    /** How long a credit reading is reused, so the banner doesn't hit the providers per page. */
    creditCacheMs?: number;
    /** How a stopped generation's bill lookup waits between tries. */
    sleep?: SleepFn;
    /** How long a host that answered out of credit is passed over; OUT_OF_CREDIT_SKIP_MS by default. */
    outOfCreditSkipMs?: number;
    /** The clock the out-of-credit memory reads; tests move it. */
    now?: () => number;
}

/** How many times a stopped generation's bill is asked for: about 30 s with the backoff. */
const GENERATION_LOOKUPS = 5;

/**
 * The gateway bound when MODEL_GATEWAY=real. It picks the model from the call kind and
 * Settings, sends through the pinned provider client, and writes one UsageRecord per call
 * that was answered (a refused or failed call is not billed, so none is written for it).
 */
/** Kokoro's Japanese voices on Venice, read on 2026-11-19, for when its list can't be read. */
const JAPANESE_NARRATION_FALLBACK = ['jf_alpha', 'jf_gongitsune', 'jf_nezumi', 'jf_tebukuro', 'jm_kumo'] as const;

export class RealModelGateway extends ModelGateway {
    private readonly logger = new Logger(RealModelGateway.name);
    private readonly creditCacheMs: number;
    private readonly sleep: SleepFn;
    private creditCache: { readAt: number; credit: RemainingCredit } | undefined;
    private readonly outOfCreditSkipMs: number;
    private readonly now: () => number;
    /** Each host that answered out of credit, and until when it is passed over. */
    private readonly outUntil = new Map<TextHost['name'], number>();
    /** Each host's last balance reading, reused for `creditCacheMs`; a reading in flight is shared. */
    private readonly hostCredit = new Map<TextHost['name'], { readAt: number; reading: Promise<CreditBalance> }>();
    /** Each host passed over for a balance at or below zero, and until when that is not logged again. */
    private readonly usedUpLoggedUntil = new Map<TextHost['name'], number>();

    constructor(private readonly deps: RealModelGatewayDeps) {
        super();
        if (deps.textHosts.length === 0) throw new RangeError('The gateway needs at least one text host.');
        this.creditCacheMs = deps.creditCacheMs ?? 30_000;
        this.sleep = deps.sleep ?? defaultSleep;
        this.outOfCreditSkipMs = deps.outOfCreditSkipMs ?? OUT_OF_CREDIT_SKIP_MS;
        this.now = deps.now ?? Date.now;
    }

    /**
     * A text call, on the first host of the chain that answers it (`onHosts`). A background call
     * whose model's host stays busy through every retry goes once more to the same model on
     * BACKGROUND_BUSY_MODEL's endpoint; its UsageRecord names that endpoint. A busy play call waits
     * and asks once more, then moves to its PLAY_BUSY_FALLBACK model (`onBusyPlay`); the result names
     * the model that answered.
     */
    async completeText(request: TextCompletionRequest): Promise<TextCompletionResult> {
        const { modelName: askedFirst, chat: chatFirst, settings } = await this.textCall(request);
        const { result: answer, host } = await this.onHosts(request.kind, this.hostsFor(askedFirst, settings), (host) => {
            const { asked, chat } = this.servedOn(host, request, askedFirst, chatFirst, settings);
            return settings
                ? this.onBusyPlay(host, request, asked, chat, settings, (sent) => host.client.chat(sent))
                : this.chatOn(host, request, asked, chat);
        });
        const { modelName, result, endpoint } = answer;
        await this.recordText(request, modelName, result, host, endpoint);
        return {
            text: result.text,
            model: modelName,
            usage: { promptTokens: result.promptTokens, completionTokens: Math.max(0, result.completionTokens - (result.reasoningTokens ?? 0)) },
            costUsd: result.costUsd,
        };
    }

    /** One host's answer to a text call, with the busy background model's one move to its priority endpoint. */
    private async chatOn(
        host: TextHost,
        request: TextCompletionRequest,
        modelName: TextModel,
        chat: OpenRouterChatRequest,
    ): Promise<{ modelName: TextModel; result: OpenRouterChatResult; endpoint?: string }> {
        try {
            return { modelName, result: await host.client.chat(chat) };
        } catch (error) {
            // A host with its own model (the free one) has no other endpoint to send it to, and a host
            // that moves on when busy (NanoGPT) leaves it to the next host in the chain.
            if (!(error instanceof ProviderBusyError) || modelName !== BACKGROUND_MODEL || host.ownModel || host.movesOnWhenBusy) throw forUser(error, modelName);
            const endpoint = BACKGROUND_BUSY_MODEL.host;
            this.logger.warn(`${request.kind} on ${BACKGROUND_MODEL} stayed busy (${error.message}); sending it to ${endpoint}.`);
            return { modelName, result: await host.client.chat({ ...chat, model: BACKGROUND_BUSY_MODEL }), endpoint };
        }
    }

    /**
     * A play call on one host, and what it does when its model stays busy through the client's retries:
     * it waits PLAY_BUSY_WAIT_MS and asks once more, at no extra cost, then goes once to its
     * PLAY_BUSY_FALLBACK model with that model's own Sampling. Only on OpenRouter, where the model
     * table pins DeepInfra; `mayRetry` stops it once a stream has begun or was stopped.
     */
    private async onBusyPlay<T>(
        host: TextHost,
        request: TextCompletionRequest,
        modelName: TextModel,
        chat: OpenRouterChatRequest,
        settings: GatewayModelSettings,
        send: (chat: OpenRouterChatRequest) => Promise<T>,
        mayRetry: () => boolean = () => true,
    ): Promise<{ modelName: TextModel; result: T; endpoint?: string }> {
        try {
            return { modelName, result: await send(chat) };
        } catch (error) {
            const movable = error instanceof ProviderBusyError && isPlayModel(modelName) && host.recordedHost === undefined && !host.ownModel;
            if (!movable || !mayRetry()) throw forUser(error, modelName);
            this.logger.warn(`${request.kind} on ${modelName} stayed busy (${error.message}); asking again in ${PLAY_BUSY_WAIT_MS / 1000} s.`);
            await this.sleep(PLAY_BUSY_WAIT_MS);
            if (!mayRetry()) throw forUser(error, modelName);
            try {
                return { modelName, result: await send(chat) };
            } catch (again) {
                const fallback = PLAY_BUSY_FALLBACK[modelName as PlayModel];
                if (!(again instanceof ProviderBusyError) || !fallback || !mayRetry()) throw forUser(again, modelName);
                this.logger.warn(`${request.kind} on ${modelName} is still busy (${again.message}); sending it to ${fallback}.`);
                try {
                    return { modelName: fallback, result: await send(this.playChat(request, fallback, settings)) };
                } catch (fallbackError) {
                    throw forUser(fallbackError, fallback);
                }
            }
        }
    }

    /**
     * Runs a call on the chain of hosts (.scratch/text-fallback/spec.md). A host that answers out
     * of credit is remembered for `outOfCreditSkipMs`, and the call goes once to the next host, with
     * the same request, if `mayMoveOn` still allows it. A remembered host is passed over while a
     * host follows it, and so is one whose balance reads at or below zero, before anything is sent
     * to it; the last host is always tried, so a chain of one behaves as before the chain.
     */
    private async onHosts<T>(
        what: string,
        hosts: TextHost[],
        call: (host: TextHost) => Promise<T>,
        mayMoveOn: () => boolean = () => true,
    ): Promise<{ result: T; host: TextHost }> {
        const tried = hosts.filter((host, at) => at === hosts.length - 1 || !this.isOutOfCredit(host));
        for (let at = 0; ; at++) {
            const host = tried[at];
            const following = tried[at + 1];
            // A host below zero may still serve small calls on credit it doesn't have (OpenRouter does), so its balance is read first.
            if (following && (await this.readsUsedUp(what, host, following))) continue;
            try {
                const result = await call(host);
                this.outUntil.delete(host.name);
                return { result, host };
            } catch (error) {
                const next = tried[at + 1];
                // .scratch/nanogpt-provider/spec.md: a busy NanoGPT moves on, once, without being remembered as out.
                if (error instanceof ProviderBusyError && host.movesOnWhenBusy && next && mayMoveOn()) {
                    this.logger.warn(`${what}: skipped ${host.name}, busy (${error.message}); sending it to ${next.name}.`);
                    continue;
                }
                if (error instanceof ProviderOutageError && host.movesOnWhenDown && next && mayMoveOn()) {
                    this.logger.warn(`${what}: skipped ${host.name}, failed (${error.message}); sending it to ${next.name}.`);
                    continue;
                }
                if (!(error instanceof OutOfCreditError)) throw error;
                this.rememberOutOfCredit(host);
                if (!next || !mayMoveOn()) throw error;
                this.logger.warn(
                    `${what}: skipped ${host.name}, out of credit (${error.message}); sending it to ${next.name}, and passing ${host.name} over for ${Math.round(this.outOfCreditSkipMs / 60_000)} min.`,
                );
            }
        }
    }

    private isOutOfCredit(host: TextHost): boolean {
        return (this.outUntil.get(host.name) ?? 0) > this.now();
    }

    /**
     * Whether a host's balance reads at or below zero, so a call passes it over for `next` without
     * asking it. An unknown balance never does. Logged once per host per `outOfCreditSkipMs` while
     * it stays used up, and again after a reading above zero.
     */
    private async readsUsedUp(what: string, host: TextHost, next: TextHost): Promise<boolean> {
        const { remainingUsd } = await this.creditOf(host);
        if (remainingUsd === null || remainingUsd > 0) {
            this.usedUpLoggedUntil.delete(host.name);
            return false;
        }
        if ((this.usedUpLoggedUntil.get(host.name) ?? 0) <= this.now()) {
            this.usedUpLoggedUntil.set(host.name, this.now() + this.outOfCreditSkipMs);
            this.logger.warn(
                `${what}: passing ${host.name} over, its balance reads ${remainingUsd < 0 ? '-' : ''}$${Math.abs(remainingUsd)} (at or below zero); sending calls to ${next.name} until it reads above zero. Said once per ${Math.round(this.outOfCreditSkipMs / 60_000)} min.`,
            );
        }
        return true;
    }

    /** A host's balance, read at most once per `creditCacheMs`: the up-front skip and the text pool share it. */
    private creditOf(host: TextHost): Promise<CreditBalance> {
        const cached = this.hostCredit.get(host.name);
        if (cached && this.now() - cached.readAt < this.creditCacheMs) return cached.reading;
        const reading = this.readCredit('text', () => host.credit());
        const entry = { readAt: this.now(), reading };
        this.hostCredit.set(host.name, entry);
        // Only a provider error is read as unknown; anything else fails this call and is read again next time.
        reading.catch(() => {
            if (this.hostCredit.get(host.name) === entry) this.hostCredit.delete(host.name);
        });
        return reading;
    }

    private rememberOutOfCredit(host: TextHost): void {
        this.outUntil.set(host.name, this.now() + this.outOfCreditSkipMs);
        // The text pool may now read from the next host.
        this.creditCache = undefined;
    }

    /**
     * A turn streamed, on the first host of the chain that answers it: a host that refuses for
     * credit before any text has streamed passes it to the next; once text has streamed, never.
     * A finished stream is recorded as `completeText` records a call. A stopped one has no usage
     * chunk, so on OpenRouter its bill is read from the generation endpoint in the background,
     * once OpenRouter knows it, and recorded then: the caller does not wait for it. A stream
     * stopped before its first chunk carries no generation id to look up, so nothing is recorded
     * for it; nor is one stopped on Venice, which has no such lookup, or on the free model.
     */
    async streamText(request: TextCompletionRequest, stream: TextStream): Promise<TextStreamResult> {
        const { modelName: askedFirst, chat: chatFirst, settings } = await this.textCall(request);
        let streamed = false;
        const watched: TextStream = {
            ...stream,
            onText: (piece) => {
                streamed = true;
                stream.onText(piece);
            },
        };
        const mayMoveOn = () => !streamed && !stream.signal.aborted;
        const { result: answer, host } = await this.onHosts(
            request.kind,
            this.hostsFor(askedFirst, settings),
            (host) => {
                const { asked, chat } = this.servedOn(host, request, askedFirst, chatFirst, settings);
                return settings
                    ? this.onBusyPlay(host, request, asked, chat, settings, (sent) => host.client.chatStream(sent, watched), mayMoveOn)
                    : host.client.chatStream(chat, watched).then(
                          (result) => ({ modelName: asked, result }),
                          (error: unknown) => {
                              throw forUser(error, asked);
                          },
                      );
            },
            mayMoveOn,
        );
        const { modelName, result } = answer;
        if (!result.stopped) {
            await this.recordText(request, modelName, result, host);
        } else if (result.generationId && host.looksUpStoppedBills) {
            const generationId = result.generationId;
            void this.billOf(host, generationId)
                .then((bill) => (bill ? this.recordText(request, modelName, bill, host) : undefined))
                .catch((error: unknown) =>
                    this.logger.warn(`Could not record the stopped generation ${generationId}: ${(error as Error).message}`),
                );
        }
        return {
            text: result.text,
            model: modelName,
            usage: { promptTokens: result.promptTokens, completionTokens: result.completionTokens },
            costUsd: result.costUsd,
            stopped: result.stopped,
        };
    }

    /**
     * The model a text call runs on, from its kind and Settings, and the request OpenRouter gets;
     * with the Settings read for a play call, which its busy fallback needs.
     */
    private async textCall(request: TextCompletionRequest): Promise<{ modelName: TextModel; chat: OpenRouterChatRequest; settings?: GatewayModelSettings }> {
        const { messages, maxTokens, json, stop } = request;
        if (!isPlayModelKind(request.kind)) {
            const samplers = backgroundSamplers(request.kind);
            return {
                modelName: BACKGROUND_MODEL,
                chat: { model: TEXT_MODELS[BACKGROUND_MODEL], messages, maxTokens, json, stop, ...(samplers ? { samplers } : {}) },
            };
        }
        const settings = await this.deps.settings.current();
        const modelName = settings.playModel;
        return { modelName, chat: this.playChat(request, modelName, settings), settings };
    }

    /**
     * The model and request one host gets: a play model that only one host serves goes to any other
     * host as its stand-in, with the stand-in's own Sampling (.scratch/glm-flash-uncensored/spec.md).
     * The free host answers with its own model whatever it is sent.
     */
    private servedOn(
        host: TextHost,
        request: TextCompletionRequest,
        asked: TextModel,
        chat: OpenRouterChatRequest,
        settings: GatewayModelSettings | undefined,
    ): { asked: TextModel; chat: OpenRouterChatRequest } {
        const onlyOn = settings && isPlayModel(asked) ? PLAY_MODEL_CATALOGUE[asked].onlyOn : undefined;
        // A host that serves the model itself (Kyrune serves GLM-5.3 Flash Uncensored) gets it as asked.
        if (!settings || !onlyOn || host.name === onlyOn.host || host.ownModel || host.serves?.(asked)) return { asked, chat };
        return { asked: onlyOn.standIn, chat: this.playChat(request, onlyOn.standIn, settings) };
    }

    /**
     * The hosts of the chain that serve a call, in order: a host that does not serve the model it would
     * be sent (.scratch/kyrune-provider/spec.md: Kyrune has play models only) is passed over before
     * anything is sent to it. Start-up refuses a chain where that could leave none.
     */
    private hostsFor(asked: TextModel, settings: GatewayModelSettings | undefined): TextHost[] {
        const onlyOn = settings && isPlayModel(asked) ? PLAY_MODEL_CATALOGUE[asked].onlyOn : undefined;
        const hosts = this.deps.textHosts.filter((host) => {
            if (!host.serves) return true;
            return host.serves(asked) || (onlyOn !== undefined && host.name !== onlyOn.host && host.serves(onlyOn.standIn));
        });
        if (hosts.length === 0) throw new ProviderOutageError(`No text host in TEXT_HOSTS serves ${asked}.`);
        if (!onlyOn) return hosts;
        // A model one host serves goes there first, wherever the chain puts it; the others follow with its
        // stand-in (Kyrune Mini on nanogpt,kyrune,openrouter goes to Kyrune, then to NanoGPT as GLM-5.3).
        const servesAsAsked = (host: TextHost) => host.name === onlyOn.host || host.serves?.(asked) === true;
        return [...hosts.filter(servesAsAsked), ...hosts.filter((host) => !servesAsAsked(host))];
    }

    /**
     * A play call's request on one play model: only that model's Sampling values, and only on a
     * sampled kind; a model that thinks gets its thinking room on top of the length cap.
     */
    private playChat(request: TextCompletionRequest, modelName: PlayModel, settings: GatewayModelSettings): OpenRouterChatRequest {
        const { messages, json, stop } = request;
        const model = TEXT_MODELS[modelName];
        const maxTokens = request.maxTokens !== undefined && model.thinkingRoomTokens ? request.maxTokens + model.thinkingRoomTokens : request.maxTokens;
        const samplers = isSampledKind(request.kind) ? settings.samplers[modelName] : undefined;
        return { model, messages, maxTokens, json, stop, ...(samplers ? { samplers } : {}) };
    }

    /**
     * A Scene decision (.scratch/scene-decisions/spec.md): the decision models in order on NanoGPT,
     * the first that answers deciding by its own threshold. Null when no host in the chain is NanoGPT.
     */
    async decide(request: DecisionRequest): Promise<DecisionResult | null> {
        const host = this.deps.textHosts.find((candidate) => candidate.client instanceof NanoGptTextClient);
        if (!host) return null;
        const client = host.client as NanoGptTextClient;
        const failures: string[] = [];
        for (const model of SCENE_DECISION_MODELS) {
            try {
                const { answers, inputTokens } = await client.decisions(model.id, request.state, model.questions);
                const probability = model.probability(answers);
                if (!Number.isFinite(probability)) throw new ProviderOutageError(`${model.name} gave no probability`);
                await this.deps.usage.record({
                    kind: request.kind,
                    pool: 'text',
                    model: model.name,
                    host: host.recordedHost ?? NANOGPT_HOST,
                    promptTokens: inputTokens,
                    completionTokens: 0,
                    images: null,
                    costUsd: 0,
                    storyId: request.servedFor?.storyId ?? null,
                    chatId: request.servedFor?.chatId ?? null,
                    messageId: request.servedFor?.messageId ?? null,
                });
                return { met: probability >= model.threshold, probability, model: model.name };
            } catch (error) {
                failures.push(`${model.name}: ${(error as Error).message}`);
                this.logger.warn(`${request.kind}: ${model.name} failed (${(error as Error).message}).`);
            }
        }
        throw new ProviderOutageError(`No decision model answered ${request.kind}: ${failures.join('; ')}`);
    }

    /** One text-pool UsageRecord for what a call billed, naming the host (and its own model, if it has one) that answered. */
    private recordText(request: TextCompletionRequest, modelName: TextModel, bill: TextBill, host: TextHost, endpoint?: string): Promise<void> {
        return this.deps.usage.record({
            kind: request.kind,
            pool: 'text',
            model: host.ownModel ?? modelName,
            host: host.recordedHost ?? endpoint ?? TEXT_MODELS[modelName].host,
            promptTokens: bill.promptTokens,
            completionTokens: bill.completionTokens,
            cachedTokens: bill.cachedTokens ?? null,
            images: null,
            costUsd: bill.costUsd,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
    }

    /** A generation's bill, asked for until OpenRouter knows it (it 404s for a moment after a stream closes). */
    private async billOf(host: TextHost, generationId: string): Promise<TextBill | undefined> {
        for (let attempt = 0; attempt < GENERATION_LOOKUPS; attempt++) {
            const bill = await host.client.generation(generationId);
            if (bill) return bill;
            await this.sleep(1000 * 2 ** attempt);
        }
        this.logger.warn(`OpenRouter never reported the stopped generation ${generationId}; its cost is not recorded.`);
        return undefined;
    }

    /**
     * Vectors from the embedding model, pinned to its host. One text-pool UsageRecord per call,
     * with the cost OpenRouter reports, or the list price times the prompt tokens when it
     * reports none.
     */
    embeddingModel(): string {
        return EMBEDDING_MODEL;
    }

    async embedTexts(request: EmbeddingRequest): Promise<EmbeddingResult> {
        if (request.inputs.length === 0) throw new RangeError('embedTexts needs at least one input');
        const modelName = EMBEDDING_MODEL;
        const model = EMBEDDING_MODELS[modelName];
        const hosts = this.deps.textHosts.filter((host) => host.embeds);
        const backup = this.deps.ownEmbedder?.available() ? this.deps.ownEmbedder : undefined;
        if (hosts.length === 0) {
            if (backup) return this.embedOnBackup(request, backup, 'no host in TEXT_HOSTS embeds');
            // Only the free model in the chain: nothing can embed, which a turn's search survives.
            throw new NoEmbeddingCreditError('No host in TEXT_HOSTS has an embedding model.');
        }
        let answered: { result: Awaited<ReturnType<TextHost['client']['embed']>>; host: TextHost };
        try {
            answered = await this.onHosts(request.kind, hosts, (host) => host.client.embed({ model, inputs: request.inputs }));
        } catch (error) {
            // Out of credit, busy or down (busy and no-credit-for-embeddings are outages too).
            if (backup && (error instanceof OutOfCreditError || error instanceof ProviderOutageError)) {
                return this.embedOnBackup(request, backup, error.message);
            }
            if (error instanceof OutOfCreditError && this.deps.textHosts.some((host) => !host.embeds)) {
                throw new NoEmbeddingCreditError(`No host with an embedding model has credit; text goes on on the free model. ${error.message}`);
            }
            throw error;
        }
        const { result, host } = answered;
        // Whole billionths of a dollar: a search is about $0.000005.
        const costUsd = result.costUsd ?? Math.round(result.promptTokens * model.priceUsdPerMillion * 1e3) / 1e9;
        await this.deps.usage.record({
            kind: request.kind,
            pool: 'text',
            model: modelName,
            host: host.recordedHost ?? model.host,
            promptTokens: result.promptTokens,
            completionTokens: 0,
            images: null,
            costUsd,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
        return { vectors: result.vectors, model: modelName, usage: { promptTokens: result.promptTokens }, costUsd };
    }

    /** The call answered by the app's own bge-m3: the same vectors, slower, for nothing. */
    private async embedOnBackup(
        request: EmbeddingRequest,
        backup: NonNullable<RealModelGatewayDeps['ownEmbedder']>,
        reason: string,
    ): Promise<EmbeddingResult> {
        this.logger.warn(`${request.kind}: answered by the app's own bge-m3, as no embedding host could (${reason}).`);
        const { vectors, promptTokens } = await backup.embed(request.inputs);
        await this.deps.usage.record({
            kind: request.kind,
            pool: 'text',
            model: EMBEDDING_MODEL,
            host: OWN_EMBEDDING_HOST,
            promptTokens,
            completionTokens: 0,
            images: null,
            costUsd: 0,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
        return { vectors, model: EMBEDDING_MODEL, usage: { promptTokens }, costUsd: 0 };
    }

    async generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
        if (request.kind === 'image_cutout') return this.cutOut(request);
        const referenceCount = request.referenceImages?.length ?? 0;
        if (referenceCount > MAX_REFERENCE_IMAGES) {
            throw new RangeError(`At most ${MAX_REFERENCE_IMAGES} reference images, got ${referenceCount}`);
        }
        if (request.kind === 'wardrobe_reference') return this.drawWardrobeOnAlibaba(request);
        const settings = await this.deps.settings.current();
        if (request.kind === 'snapshot_image' && settings.imageModel === ALIBABA_SNAPSHOT_MODEL && this.deps.alibaba) {
            const drawn = await this.drawOnAlibaba(this.deps.alibaba, request, settings.snapshotSize);
            if (drawn) return drawn;
        }
        const modelName = imageModelForKind(request.kind, settings.imageModel, referenceCount);
        const model = IMAGE_MODELS[modelName];
        // Reference images ask for 2K, Expressions for 1K (their price in the editor), Snapshots for the Settings size.
        const wanted = request.kind === 'reference_image' ? '2K' : request.kind === 'snapshot_image' ? settings.snapshotSize : '1K';
        const size = drawnSize(model, wanted);

        const image = await this.deps.venice.generate({
            model,
            prompt: request.prompt,
            referenceImages: request.referenceImages,
            ...(size === '2K' ? { resolution: '2K' as const } : {}),
        });
        const costUsd = imageListPrice(model, size, referenceCount);

        await this.deps.usage.record({
            kind: request.kind,
            pool: 'image',
            model: modelName,
            host: VENICE_HOST,
            promptTokens: null,
            completionTokens: null,
            images: 1,
            costUsd,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });

        return { image, model: modelName, costUsd };
    }

    /**
     * One Wan draw, recorded at $0 under its own host. Any failure, a refusal by Alibaba's moderation
     * included, answers undefined so the same press redraws the Snapshot on Venice.
     */
    private async drawOnAlibaba(alibaba: AlibabaImageClient, request: ImageGenerationRequest, size: SnapshotSize): Promise<ImageGenerationResult | undefined> {
        let image: ImageData;
        try {
            image = await alibaba.generate({ prompt: request.prompt, referenceImages: request.referenceImages, size });
        } catch (error) {
            this.logger.warn(`Snapshot: Alibaba could not draw it, so ${WAN_STAND_IN} on Venice draws it instead (${(error as Error).message}).`);
            return undefined;
        }
        await this.recordAlibabaDraw(request);
        return { image, model: ALIBABA_SNAPSHOT_MODEL, costUsd: 0 };
    }

    /**
     * A Wardrobe's picture (.scratch/outfit-references/spec.md): one Wan 2.7 edit at 1024×1536 on the
     * author's press. Unlike a Snapshot it has no Venice fallback: a failure is the error, in words.
     */
    private async drawWardrobeOnAlibaba(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
        if (!this.deps.alibaba) throw new AlibabaNotSetUpError();
        const image = await this.deps.alibaba.generate({ prompt: request.prompt, referenceImages: request.referenceImages, size: '1K' });
        await this.recordAlibabaDraw(request);
        return { image, model: ALIBABA_SNAPSHOT_MODEL, costUsd: 0 };
    }

    /** A Wan draw, recorded at $0 under its own host: the Alibaba plan's Credits pay for it. */
    private async recordAlibabaDraw(request: ImageGenerationRequest): Promise<void> {
        await this.deps.usage.record({
            kind: request.kind,
            pool: 'image',
            model: ALIBABA_SNAPSHOT_MODEL,
            host: ALIBABA_HOST,
            promptTokens: null,
            completionTokens: null,
            images: 1,
            costUsd: 0,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
    }

    cutoutPriceUsd(): number {
        return this.ownCutoutAvailable() ? 0 : IMAGE_CUTOUT_PRICE_USD;
    }

    ownCutoutAvailable(): boolean {
        return this.deps.ownCutout?.available() ?? false;
    }

    alibabaAvailable(): boolean {
        return this.deps.alibaba !== undefined;
    }

    async softCutoutPlan(image: ImageData): Promise<'now' | 'later'> {
        if (!this.deps.softCutout) throw new SoftCutoutUnsuitableError();
        return (await this.deps.softCutout.plan?.(image)) ?? 'now';
    }

    softCutoutEnlarges(): boolean {
        return this.deps.softCutout?.enlarges?.() ?? false;
    }

    /**
     * The one reference image with its background taken away (`image_cutout`): by the app's own
     * remover where it is set up, recorded at no cost, else on Venice, in the image pool.
     */
    private async cutOut(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
        const source = request.referenceImages?.[0];
        if (!source || request.referenceImages!.length !== 1) throw new RangeError('image_cutout takes exactly one reference image');
        if (request.cutoutBy === 'own' && !this.ownCutoutAvailable()) throw new OwnCutoutUnavailableError();
        const soft = request.cutoutBy === 'soft' ? this.deps.softCutout : undefined;
        if (request.cutoutBy === 'soft' && !soft) throw new SoftCutoutUnsuitableError();
        // Asked for by name, else the app's own where it is set up.
        const own = soft ?? (request.cutoutBy !== 'venice' && this.ownCutoutAvailable() ? this.deps.ownCutout : undefined);
        const image = own ? await own.removeBackground(source) : await this.deps.venice.removeBackground(source);
        const costUsd = own ? 0 : IMAGE_CUTOUT_PRICE_USD;
        const model = soft ? SOFT_CUTOUT_MODEL : own ? OWN_CUTOUT_MODEL : IMAGE_CUTOUT_MODEL;
        await this.deps.usage.record({
            kind: request.kind,
            pool: 'image',
            model,
            host: own ? OWN_CUTOUT_HOST : VENICE_HOST,
            promptTokens: null,
            completionTokens: null,
            images: 1,
            costUsd,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
        return { image, model, costUsd };
    }

    /**
     * Whisper on Venice, in the language asked for. One Venice-pool UsageRecord per answered
     * call at list price: Venice reports no cost, so it is the audio's length (Venice's when it
     * reports one, else the browser's) in whole seconds, clamped to 1–120.
     */
    async transcribe(request: TranscriptionRequest): Promise<TranscriptionResult> {
        const modelName = TRANSCRIPTION_MODEL;
        const model = TRANSCRIPTION_MODELS[modelName];
        const answer = await this.deps.venice.transcribe({ modelId: model.id, audio: request.audio, language: request.language });
        const seconds = Math.min(120, Math.max(1, Math.ceil(answer.durationSeconds ?? request.durationSeconds)));
        // Whole millionths of a dollar, so 13 s records as 0.0013.
        const costUsd = Math.round(seconds * model.priceUsdPerSecond * 1e6) / 1e6;

        await this.deps.usage.record({
            kind: request.kind,
            pool: 'image',
            model: modelName,
            host: VENICE_HOST,
            promptTokens: null,
            completionTokens: null,
            images: null,
            costUsd,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
        return { text: answer.text.trim(), model: modelName, costUsd };
    }

    /**
     * Kokoro on Venice. One Venice-pool UsageRecord per answered call at list price: Venice
     * reports no cost, so it is the characters sent times `pricing.input` (or the stored price
     * when the models list can't be read), in whole millionths of a dollar.
     */
    async synthesizeSpeech(request: SpeechRequest): Promise<SpeechResult> {
        const modelName = request.model ?? SPEECH_MODEL;
        const model = SPEECH_MODELS[modelName];
        const characters = request.text.length;
        if (characters === 0 || characters > model.requestCharacterLimit) {
            throw new RangeError(`Speech text must be 1 to ${model.requestCharacterLimit} characters, got ${characters}`);
        }
        const own = this.speechIsFree(request);
        let bytes: Buffer;
        let costUsd = 0;
        if (own) {
            bytes = await this.deps.ownSpeech!.speak(request.text, request.voice);
        } else {
            const listed = await this.deps.venice.speechModel(model.id);
            const priceUsdPerMillion = listed?.priceUsdPerMillion ?? model.fallbackPriceUsdPerMillion;
            bytes = await this.deps.venice.speak({ modelId: model.id, input: request.text, voice: request.voice, language: request.language, prompt: request.prompt });
            costUsd = Math.round(characters * priceUsdPerMillion) / 1e6;
        }

        await this.deps.usage.record({
            kind: request.kind,
            pool: 'image',
            model: modelName,
            host: own ? OWN_SPEECH_HOST : VENICE_HOST,
            promptTokens: null,
            completionTokens: null,
            images: null,
            characters,
            costUsd,
            storyId: request.servedFor?.storyId ?? null,
            chatId: request.servedFor?.chatId ?? null,
            messageId: request.servedFor?.messageId ?? null,
        });
        return { audio: { bytes, mimeType: 'audio/mpeg' }, model: modelName, characters, costUsd };
    }

    speechIsFree(request: Pick<SpeechRequest, 'voice' | 'model'>): boolean {
        return (request.model ?? SPEECH_MODEL) === SPEECH_MODEL && (this.deps.ownSpeech?.speaks(request.voice) ?? false);
    }

    /**
     * The English voices made on this computer when the own speech is set up; else those Venice
     * lists for Kokoro, or the stored ones when the list can't be read.
     */
    async speechVoices(): Promise<SpeechVoice[]> {
        if (this.deps.ownSpeech?.available()) return this.deps.ownSpeech.voices().flatMap((id) => englishVoice(id) ?? []);
        const model = SPEECH_MODELS[SPEECH_MODEL];
        const ids = (await this.deps.venice.speechModel(model.id))?.voices ?? model.fallbackVoices;
        return ids.flatMap((id) => englishVoice(id) ?? []);
    }

    /** Qwen 3's voices and Kokoro's Japanese ones as Venice lists them, or the stored ones. */
    async dubVoices(): Promise<DubVoices> {
        const qwen = SPEECH_MODELS[DUB_SPEECH_MODEL];
        const kokoro = SPEECH_MODELS[SPEECH_MODEL];
        const speech = [...((await this.deps.venice.speechModel(qwen.id))?.voices ?? qwen.fallbackVoices)];
        const listed = (await this.deps.venice.speechModel(kokoro.id))?.voices ?? [];
        const japanese = listed.filter((id) => /^j[fm]_[a-z]+$/.test(id));
        return { speech, narration: japanese.length > 0 ? japanese : [...JAPANESE_NARRATION_FALLBACK] };
    }

    async remainingCredit(): Promise<RemainingCredit> {
        const now = Date.now();
        if (this.creditCache && now - this.creditCache.readAt < this.creditCacheMs) {
            return structuredClone(this.creditCache.credit);
        }
        const [text, image] = await Promise.all([this.textCredit(), this.readCredit('image', () => this.deps.venice.credit())]);
        const credit = { text, image };
        this.creditCache = { readAt: now, credit };
        return structuredClone(credit);
    }

    /**
     * The text pool: the balance of the first host in the chain that can still serve a call, named
     * by `host`. A host passed over for credit, or whose balance reads used up, gives way to the next;
     * the last host's balance stands whatever it reads, so the pool reads out only when every host is
     * out. The free model's balance is unknown, which never blocks a call.
     */
    private async textCredit(): Promise<CreditBalance> {
        const hosts = this.deps.textHosts;
        // A Weekly allowance read on the way stays on the pool, so the app can say it is used up.
        let weeklyAllowance: CreditBalance['weeklyAllowance'];
        for (let at = 0; ; at++) {
            const host = hosts[at];
            const last = at === hosts.length - 1;
            if (!last && this.isOutOfCredit(host)) continue;
            const reading = await this.creditOf(host);
            weeklyAllowance ??= reading.weeklyAllowance;
            if (!last && reading.remainingUsd !== null && reading.remainingUsd <= 0) continue;
            return { ...reading, host: host.name, ...(weeklyAllowance ? { weeklyAllowance } : {}) };
        }
    }

    /** A provider that can't be asked leaves its pool unknown rather than failing the view. */
    private async readCredit(pool: CreditPool, read: () => Promise<CreditBalance>): Promise<CreditBalance> {
        try {
            return await read();
        } catch (error) {
            if (error instanceof ModelGatewayError) {
                this.logger.warn(`Could not read ${pool} credit: ${error.message}`);
                return { remainingUsd: null, limitUsd: null };
            }
            throw error;
        }
    }
}

/** A host refusing a Sampling value, worded so the user knows what to do about it. */
function forUser(error: unknown, modelName: TextModel): unknown {
    // Only a play model runs on the user's Sampling; a background kind's fixed values are not theirs to reset.
    if (!(error instanceof SamplerRefusedError) || !isPlayModel(modelName)) return error;
    return new ProviderOutageError(
        `DeepInfra no longer takes one of the Sampling values for ${playModelName(modelName)}. Reset Sampling for it in Settings.`,
    );
}

/** An image's list price: the model's price, plus each input image past the first where the model charges for them. */
