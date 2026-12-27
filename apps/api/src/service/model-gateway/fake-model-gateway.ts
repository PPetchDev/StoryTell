import { ImagePlanSettings, ImageProviderId, ImageProviderOffer, ImageQuote } from './image-routes.js';
import { ImageCatalogue } from './real/image-catalogue.js';
import { NanoGptPlayList, NanoGptPlayModel, PlayProviderId } from './play-providers.js';
import { planImage, quoteOf } from './real/image-plan.js';
import { ModelGatewayError, ProviderOutageError } from '../../errors/model-gateway.errors.js';
import { fakeEmbedding } from './fake-embedding.js';
import {
    DecisionCallKind,
    DecisionRequest,
    DecisionResult,
    EmbeddingCallKind,
    EmbeddingRequest,
    EmbeddingResult,
    ImageCallKind,
    ImageData,
    ImageGenerationRequest,
    ImageGenerationResult,
    MAX_REFERENCE_IMAGES,
    ModelGateway,
    RemainingCredit,
    SPEECH_CHARACTER_LIMIT,
    SPEECH_MODEL,
    SpeechCallKind,
    SpeechRequest,
    SpeechResult,
    SpeechVoice,
    DubVoices,
    TextCallKind,
    TextCompletionRequest,
    TextCompletionResult,
    TextStream,
    TextStreamResult,
    TranscriptionRequest,
    TranscriptionResult,
} from './model-gateway.js';
import { isEnglishVoice } from './real/own-speech-text.js';

/**
 * How `streamText` hands a scripted reply out (`completeText` ignores it): in pieces of
 * `pieceSize` characters, `pieceDelayMs` apart, failing with `failWith` (an outage by
 * default) after `failAfterPieces` pieces when that is set.
 */
export interface FakeStreamOptions {
    pieceSize?: number;
    pieceDelayMs?: number;
    failAfterPieces?: number;
    failWith?: ModelGatewayError;
    /** Holds a completeText reply back, so a test can act while the call is in flight. */
    delayMs?: number;
}

const DEFAULT_PIECE_SIZE = 12;

/** What the fake lists as NanoGPT's subscription text models (shapes as the real list gives them). */
export const FAKE_NANOGPT_PLAY_MODELS: NanoGptPlayModel[] = [
    {
        id: 'z-ai/glm-5.3',
        name: 'GLM 5.3',
        contextLength: 1_048_576,
        priceUsdPerMillion: { input: 0.6, output: 1.1 },
        reasoning: true,
        reasoningEffort: 'low',
        structuredOutput: true,
        zdr: true,
        fitsTurns: true,
    },
    {
        id: 'sao10k/l3.3-euryale-70b',
        name: 'Euryale 70B',
        contextLength: 131_072,
        priceUsdPerMillion: { input: 0.65, output: 0.75 },
        reasoning: false,
        reasoningEffort: 'none',
        structuredOutput: false,
        zdr: false,
        fitsTurns: true,
    },
    {
        id: 'gryphe/mythomax-l2-13b',
        name: 'MythoMax 13B',
        contextLength: 4_096,
        priceUsdPerMillion: { input: 0.06, output: 0.06 },
        reasoning: false,
        reasoningEffort: 'none',
        structuredOutput: false,
        zdr: false,
        fitsTurns: false,
    },
];

/** A reply is plain text, a partial result to override defaults, or an error to reject with. */
export type FakeTextReply = string | (Partial<TextCompletionResult> & FakeStreamOptions) | ModelGatewayError;
/** `delayMs` holds the reply back, so a browser test can see work in progress. */
export type FakeImageReply = (Partial<ImageGenerationResult> & { delayMs?: number }) | ModelGatewayError;

/**
 * Embeddings answer without scripting. A scripted reply is consumed by the next call of its
 * kind: `'answer'` answers as usual, an error rejects with it.
 */
export type FakeEmbeddingReply = 'answer' | ModelGatewayError;

/** A transcription is its text, a partial result (`delayMs` holds it back, as for images), or an error. */
export type FakeTranscriptionReply = string | (Partial<TranscriptionResult> & { delayMs?: number }) | ModelGatewayError;

/** A speech reply is a partial result (`delayMs` holds it back, as for images) or an error. */
export type FakeSpeechReply = (Partial<SpeechResult> & { delayMs?: number }) | ModelGatewayError;

export type FakeGatewayCall =
    | { method: 'completeText'; request: TextCompletionRequest }
    | { method: 'embedTexts'; request: EmbeddingRequest }
    | { method: 'decide'; request: DecisionRequest }
    | { method: 'transcribe'; request: TranscriptionRequest }
    | { method: 'synthesizeSpeech'; request: SpeechRequest }
    /** `stopped` turns true when the caller's signal ended the stream. */
    | { method: 'streamText'; request: TextCompletionRequest; stopped: boolean }
    | { method: 'generateImage'; request: ImageGenerationRequest }
    | { method: 'remainingCredit' };

/** A valid 1x1 transparent PNG, the default image a scripted image call returns. */
export const FAKE_PNG: ImageData = {
    bytes: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        'base64',
    ),
    mimeType: 'image/png',
};

/**
 * Silent MPEG-1 Layer III frames (32 kb/s, 44.1 kHz, mono): a 4-byte header and zeros, about
 * 26 ms each. A browser plays them to the end, so a test can follow the player's states.
 */
export function silentMp3(frames: number): Buffer {
    const frame = Buffer.alloc(104);
    frame.set([0xff, 0xfb, 0x10, 0xc0]);
    return Buffer.concat(Array.from({ length: frames }, () => frame));
}

/** The default audio a scripted speech call answers: about a quarter of a second of silence. */
export const FAKE_MP3: SpeechResult['audio'] = { bytes: silentMp3(10), mimeType: 'audio/mpeg' };

/** The voices `speechVoices()` answers unless scripted: two American, two British; female and male. */
export const FAKE_SPEECH_VOICES: SpeechVoice[] = [
    { id: 'af_sky', label: 'Sky — American, female', accent: 'american', gender: 'female' },
    { id: 'am_adam', label: 'Adam — American, male', accent: 'american', gender: 'male' },
    { id: 'bf_emma', label: 'Emma — British, female', accent: 'british', gender: 'female' },
    { id: 'bm_george', label: 'George — British, male', accent: 'british', gender: 'male' },
];

export const FAKE_TEXT_MODEL = 'fake/text-model';
export const FAKE_IMAGE_MODEL = 'fake/image-model';
export const FAKE_EMBEDDING_MODEL = 'fake/embedding-model';
export const FAKE_TRANSCRIPTION_MODEL = 'fake/transcription-model';
export const FAKE_SPEECH_MODEL = 'fake/speech-model';

const DEFAULT_CREDIT: RemainingCredit = {
    text: { remainingUsd: 22, limitUsd: 22 },
    image: { remainingUsd: 8, limitUsd: 8 },
};

/**
 * The only test double in the suite. Tests script replies per call kind, in order, and
 * inspect the calls it received. A call with nothing scripted fails loudly instead of
 * inventing a reply, so a test never passes on output it did not choose.
 */
export class FakeModelGateway extends ModelGateway {
    readonly calls: FakeGatewayCall[] = [];
    private readonly textReplies = new Map<TextCallKind, FakeTextReply[]>();
    private readonly decisionReplies = new Map<DecisionCallKind, Array<DecisionResult | ModelGatewayError | null>>();
    private readonly imageReplies = new Map<ImageCallKind, FakeImageReply[]>();
    private readonly embeddingReplies = new Map<EmbeddingCallKind, FakeEmbeddingReply[]>();
    private readonly transcriptionReplies: FakeTranscriptionReply[] = [];
    private readonly speechReplies = new Map<SpeechCallKind, FakeSpeechReply[]>();
    private voices: SpeechVoice[] = structuredClone(FAKE_SPEECH_VOICES);
    /** Off by default: speech goes to the (fake) Venice, and a used-up pool refuses it. */
    private freeSpeech = false;
    private credit: RemainingCredit = structuredClone(DEFAULT_CREDIT);

    scriptText(kind: TextCallKind, ...replies: FakeTextReply[]): this {
        this.textReplies.set(kind, [...(this.textReplies.get(kind) ?? []), ...replies]);
        return this;
    }

    scriptImage(kind: ImageCallKind, ...replies: FakeImageReply[]): this {
        this.imageReplies.set(kind, [...(this.imageReplies.get(kind) ?? []), ...replies]);
        return this;
    }

    /** Queues what the next embedding calls of `kind` do, in order; unscripted calls answer. */
    scriptEmbedding(kind: EmbeddingCallKind, ...replies: FakeEmbeddingReply[]): this {
        this.embeddingReplies.set(kind, [...(this.embeddingReplies.get(kind) ?? []), ...replies]);
        return this;
    }

    /** Queues what the next transcriptions answer, in order (Dictation, the one audio kind so far). */
    scriptTranscription(...replies: FakeTranscriptionReply[]): this {
        this.transcriptionReplies.push(...replies);
        return this;
    }

    /** Queues what the next speech calls of `kind` answer, in order. */
    scriptSpeech(kind: SpeechCallKind, ...replies: FakeSpeechReply[]): this {
        this.speechReplies.set(kind, [...(this.speechReplies.get(kind) ?? []), ...replies]);
        return this;
    }

    /** Replaces the voices `speechVoices()` answers, until `reset()`. */
    setSpeechVoices(voices: SpeechVoice[]): this {
        this.voices = structuredClone(voices);
        return this;
    }

    /** Makes `speechIsFree()` answer true for English Kokoro voices, as with the own speech set up, until `reset()`. */
    setFreeSpeech(free: boolean): this {
        this.freeSpeech = free;
        return this;
    }

    setRemainingCredit(credit: Partial<RemainingCredit>): this {
        this.credit = { ...this.credit, ...credit };
        return this;
    }

    /**
     * Queues what the next decision calls of `kind` answer, in order. Unscripted, a decision answers
     * null, as where no host serves decision models, so the Judge decides by itself.
     */
    scriptDecision(kind: DecisionCallKind, ...replies: Array<DecisionResult | ModelGatewayError | null>): this {
        this.decisionReplies.set(kind, [...(this.decisionReplies.get(kind) ?? []), ...replies]);
        return this;
    }

    decisionCalls(kind?: DecisionCallKind): DecisionRequest[] {
        return this.calls.flatMap((call) => (call.method === 'decide' && (!kind || call.request.kind === kind) ? [call.request] : []));
    }

    textCalls(kind?: TextCallKind): TextCompletionRequest[] {
        return this.calls.flatMap((call) =>
            (call.method === 'completeText' || call.method === 'streamText') && (!kind || call.request.kind === kind)
                ? [call.request]
                : [],
        );
    }

    imageCalls(kind?: ImageCallKind): ImageGenerationRequest[] {
        return this.calls.flatMap((call) =>
            call.method === 'generateImage' && (!kind || call.request.kind === kind)
                ? [call.request]
                : [],
        );
    }

    embeddingCalls(kind?: EmbeddingCallKind): EmbeddingRequest[] {
        return this.calls.flatMap((call) =>
            call.method === 'embedTexts' && (!kind || call.request.kind === kind) ? [call.request] : [],
        );
    }

    transcriptionCalls(): TranscriptionRequest[] {
        return this.calls.flatMap((call) => (call.method === 'transcribe' ? [call.request] : []));
    }

    speechCalls(kind?: SpeechCallKind): SpeechRequest[] {
        return this.calls.flatMap((call) =>
            call.method === 'synthesizeSpeech' && (!kind || call.request.kind === kind) ? [call.request] : [],
        );
    }

    /** Scripted replies not yet consumed, by kind. Handy for asserting a flow made no call. */
    pendingReplies(): Record<string, number> {
        const pending: Record<string, number> = {};
        for (const [kind, replies] of [
            ...this.textReplies,
            ...this.imageReplies,
            ...this.embeddingReplies,
            ...this.speechReplies,
            ['dictation', this.transcriptionReplies] as const,
        ]) {
            if (replies.length > 0) pending[kind] = replies.length;
        }
        return pending;
    }

    reset(): void {
        this.calls.length = 0;
        this.textReplies.clear();
        this.decisionReplies.clear();
        this.imageReplies.clear();
        this.embeddingReplies.clear();
        this.transcriptionReplies.length = 0;
        this.speechReplies.clear();
        this.voices = structuredClone(FAKE_SPEECH_VOICES);
        this.freeSpeech = false;
        this.credit = structuredClone(DEFAULT_CREDIT);
        this.softPlan = 'now';
        this.softCutoutGate = null;
    }

    async decide(request: DecisionRequest): Promise<DecisionResult | null> {
        this.calls.push({ method: 'decide', request });
        const reply = this.decisionReplies.get(request.kind)?.shift() ?? null;
        if (reply instanceof ModelGatewayError) throw reply;
        return reply;
    }

    async completeText(request: TextCompletionRequest): Promise<TextCompletionResult> {
        this.calls.push({ method: 'completeText', request });
        const { result, options } = this.nextTextReply(request);
        if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
        return result;
    }

    async streamText(request: TextCompletionRequest, stream: TextStream): Promise<TextStreamResult> {
        const call = { method: 'streamText' as const, request, stopped: false };
        this.calls.push(call);
        const { result, options } = this.nextTextReply(request);
        stream.onRoute?.({ model: result.model, host: 'fake' });
        const { pieceDelayMs, failAfterPieces } = options;
        const fail = () => options.failWith ?? new ProviderOutageError('The fake stream failed partway.');
        const size = Math.max(1, options.pieceSize ?? DEFAULT_PIECE_SIZE);
        let sent = '';
        for (let at = 0, pieces = 0; at < result.text.length; at += size, pieces++) {
            if (failAfterPieces !== undefined && pieces >= failAfterPieces) throw fail();
            if (pieceDelayMs) await abortableDelay(pieceDelayMs, stream.signal);
            if (stream.signal.aborted) {
                call.stopped = true;
                return { ...result, text: sent, usage: { promptTokens: 0, completionTokens: 0 }, costUsd: 0, stopped: true };
            }
            const piece = result.text.slice(at, at + size);
            sent += piece;
            stream.onText(piece);
        }
        // Set, and every piece is out: the stream fails before it completes.
        if (failAfterPieces !== undefined) throw fail();
        return { ...result, stopped: false };
    }

    /** The next scripted reply for the call's kind, split into its result and its stream options. */
    private nextTextReply(request: TextCompletionRequest): { result: TextCompletionResult; options: FakeStreamOptions } {
        const reply = this.textReplies.get(request.kind)?.shift();
        if (reply === undefined) {
            throw new Error(`FakeModelGateway: no scripted reply for text call "${request.kind}"`);
        }
        if (reply instanceof ModelGatewayError) throw reply;

        const { pieceSize, pieceDelayMs, failAfterPieces, failWith, delayMs, ...partial } = typeof reply === 'string' ? { text: reply } : reply;
        return {
            result: { text: '', model: FAKE_TEXT_MODEL, usage: { promptTokens: 0, completionTokens: 0 }, costUsd: 0, ...partial },
            options: { pieceSize, pieceDelayMs, failAfterPieces, failWith, delayMs },
        };
    }

    async generateImage(request: ImageGenerationRequest): Promise<ImageGenerationResult> {
        this.calls.push({ method: 'generateImage', request });
        const referenceCount = request.referenceImages?.length ?? 0;
        if (referenceCount > MAX_REFERENCE_IMAGES) {
            throw new RangeError(
                `FakeModelGateway: at most ${MAX_REFERENCE_IMAGES} reference images, got ${referenceCount}`,
            );
        }
        const reply = this.imageReplies.get(request.kind)?.shift();
        // A cut-out nobody scripted succeeds (.scratch/stage-pictures/spec.md): every drawn Expression asks for one.
        if (request.kind === 'image_cutout' && request.cutoutBy === 'soft' && this.softCutoutGate) await this.softCutoutGate;
        if (reply === undefined && request.kind === 'image_cutout') return { image: FAKE_PNG, model: 'fake-background-remove', costUsd: 0 };
        if (reply === undefined) {
            throw new Error(`FakeModelGateway: no scripted reply for image call "${request.kind}"`);
        }
        if (reply instanceof ModelGatewayError) throw reply;

        const { delayMs, ...result } = reply;
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        return { image: FAKE_PNG, model: FAKE_IMAGE_MODEL, costUsd: 0, ...result };
    }

    embeddingModel(): string {
        return FAKE_EMBEDDING_MODEL;
    }

    /** Deterministic vectors from each input's words (see `fakeEmbedding`), unless scripted to fail. */
    async embedTexts(request: EmbeddingRequest): Promise<EmbeddingResult> {
        this.calls.push({ method: 'embedTexts', request });
        if (request.inputs.length === 0) throw new RangeError('FakeModelGateway: embedTexts needs at least one input');
        const reply = this.embeddingReplies.get(request.kind)?.shift();
        if (reply instanceof ModelGatewayError) throw reply;
        return {
            vectors: request.inputs.map(fakeEmbedding),
            model: FAKE_EMBEDDING_MODEL,
            usage: { promptTokens: request.inputs.reduce((sum, input) => sum + Math.ceil(input.length / 4), 0) },
            costUsd: 0,
        };
    }

    /** The next scripted transcription, trimmed as the real gateway trims it. */
    async transcribe(request: TranscriptionRequest): Promise<TranscriptionResult> {
        this.calls.push({ method: 'transcribe', request });
        const reply = this.transcriptionReplies.shift();
        if (reply === undefined) {
            throw new Error(`FakeModelGateway: no scripted reply for transcription "${request.kind}"`);
        }
        if (reply instanceof ModelGatewayError) throw reply;

        const { delayMs, ...partial } = typeof reply === 'string' ? { text: reply } : reply;
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        const result = { text: '', model: FAKE_TRANSCRIPTION_MODEL, costUsd: 0, ...partial };
        return { ...result, text: result.text.trim() };
    }

    /** The next scripted speech reply for the call's kind; `characters` is the text's length unless scripted. */
    async synthesizeSpeech(request: SpeechRequest): Promise<SpeechResult> {
        this.calls.push({ method: 'synthesizeSpeech', request });
        if (request.text.length === 0 || request.text.length > SPEECH_CHARACTER_LIMIT) {
            throw new RangeError(`FakeModelGateway: speech text must be 1 to ${SPEECH_CHARACTER_LIMIT} characters, got ${request.text.length}`);
        }
        const reply = this.speechReplies.get(request.kind)?.shift();
        if (reply === undefined) {
            throw new Error(`FakeModelGateway: no scripted reply for speech call "${request.kind}"`);
        }
        if (reply instanceof ModelGatewayError) throw reply;

        const { delayMs, ...partial } = reply;
        if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
        return { audio: FAKE_MP3, model: FAKE_SPEECH_MODEL, characters: request.text.length, costUsd: 0, ...partial };
    }

    /** The scripted voices, else FAKE_SPEECH_VOICES. Not recorded as a call: it costs nothing. */
    /** A dub's voices: three of Qwen 3's and two Japanese Kokoro ones (.scratch/japanese-dub/spec.md). */
    async dubVoices(): Promise<DubVoices> {
        return { speech: ['Ono_Anna', 'Vivian', 'Ryan'], narration: ['jf_alpha', 'jm_kumo'] };
    }

    async speechVoices(): Promise<SpeechVoice[]> {
        return structuredClone(this.voices);
    }

    speechIsFree(request: Pick<SpeechRequest, 'voice' | 'model'>): boolean {
        return this.freeSpeech && (request.model ?? SPEECH_MODEL) === SPEECH_MODEL && isEnglishVoice(request.voice);
    }

    /** The fake has both cut-out makers, as the live app does, so tests and e2e see both buttons. */
    cutoutPriceUsd(): number {
        return 0;
    }

    ownCutoutAvailable(): boolean {
        return true;
    }

    /** Whether the fake says an Alibaba key is set: yes unless a test turns it off, so Settings offers the Alibaba model in e2e. */
    alibaba = true;

    alibabaAvailable(): boolean {
        return this.alibaba;
    }

    /** Whether the fake says a NanoGPT key and a ModelScope token are set: yes unless a test turns one off. */
    nanoGpt = true;
    modelScope = true;
    /** The fake reads no list: each provider offers its fixed models. */
    private readonly imageCatalogue = new ImageCatalogue({});

    imageProviderAvailable(provider: ImageProviderId): boolean {
        switch (provider) {
            case 'venice':
                return true;
            case 'alibaba':
                return this.alibaba;
            case 'nanogpt':
                return this.nanoGpt;
            case 'modelscope':
                return this.modelScope;
        }
    }

    imageProviders(): Promise<ImageProviderOffer[]> {
        return this.imageCatalogue.providers((provider) => this.imageProviderAvailable(provider));
    }

    /** NanoGPT as the play provider goes with the `nanoGpt` key above. */
    playProviderAvailable(provider: PlayProviderId): boolean {
        return provider === 'builtin' || this.nanoGpt;
    }

    /** The fake's NanoGPT text list: a few fixed models, one too small for a turn; a test may replace it. */
    nanoGptPlayList: NanoGptPlayList = { models: FAKE_NANOGPT_PLAY_MODELS, status: { listFetchedAt: '2026-12-08T00:00:00.000Z', listFailed: false } };

    async nanoGptPlayModels(): Promise<NanoGptPlayList> {
        return this.nanoGptPlayList;
    }

    async quoteImage(kind: ImageCallKind, referenceCount: number, settings: ImagePlanSettings): Promise<ImageQuote> {
        return quoteOf(await planImage(kind, referenceCount, settings, { available: (p) => this.imageProviderAvailable(p), catalogue: this.imageCatalogue }));
    }

    /**
     * How the fake answers `softCutoutPlan`: `now` unless a test sets it, as on a computer that
     * enlarges nothing. With `later`, the cut-out's call waits on `softCutoutGate` where a test set one.
     */
    softPlan: 'now' | 'later' = 'now';
    softCutoutGate: Promise<void> | null = null;

    async softCutoutPlan(): Promise<'now' | 'later'> {
        return this.softPlan;
    }

    softCutoutEnlarges(): boolean {
        return this.softPlan === 'later';
    }

    async remainingCredit(): Promise<RemainingCredit> {
        this.calls.push({ method: 'remainingCredit' });
        return structuredClone(this.credit);
    }
}

/** Waits `ms`, or less when `signal` aborts first. */
function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        if (signal.aborted) return resolve();
        const done = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener('abort', done);
    });
}
