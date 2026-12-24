import { AppError } from './app-error.js';

import type { CreditPool, SamplerParam } from '../service/model-gateway/model-gateway.js';

/** A failure the Model Gateway maps a provider response to. Callers show it with Retry. */
export abstract class ModelGatewayError extends AppError {}

export class ProviderOutageError extends ModelGatewayError {
    constructor(message = 'The model provider failed or is unavailable.') {
        super('502.001.001', message);
    }
}

/**
 * Every host that embeds is out of credit, while the text chain still has a host that needs none
 * (the free model, .scratch/text-fallback/spec.md). An outage rather than out of credit, so a turn's
 * search fails softly and the turn still plays, with the newest Memories and no Documents.
 */
export class NoEmbeddingCreditError extends ProviderOutageError {}

/**
 * An outage that is only the host being busy: a 429 rate limit or a 503 overload that outlasted
 * the retries. Nothing ran, so another model on the same host may still answer.
 */
export class ProviderBusyError extends ProviderOutageError {}

/**
 * NanoGPT has no subscription pictures left today. An outage, so an Expression or a Snapshot goes on
 * to its fallback; the dressed stage reads it as a used-up quota and stops asking for now.
 */
export class NoPicturesLeftTodayError extends ProviderOutageError {}

/** The model refused, or the host stopped the output for content reasons. */
export class ModelRefusalError extends ModelGatewayError {
    constructor(message = 'The model refused to write this.') {
        super('422.001.002', message);
    }
}

export class OutOfCreditError extends ModelGatewayError {
    constructor(
        readonly pool: CreditPool,
        message = `Out of ${pool} credit.`,
    ) {
        super(pool === 'text' ? '402.001.003' : '402.001.004', message);
    }
}

/** The names Settings shows for each sampler parameter. */
const SAMPLER_NAMES: Record<SamplerParam, string> = {
    temperature: 'Temperature',
    minP: 'Min-p',
    topP: 'Top-p',
    repetitionPenalty: 'Repetition penalty',
};

/** A Sampling value for a parameter the play model's host does not list. Nothing is saved. */
export class SamplerNotOfferedError extends AppError {
    constructor(modelName: string, param: SamplerParam) {
        super('422.001.006', `${modelName} is not offered ${SAMPLER_NAMES[param]}.`);
    }
}

export class UnparseableOutputError extends ModelGatewayError {
    constructor(message = 'The model returned output that could not be read.') {
        super('502.001.005', message);
    }
}

/**
 * ModelScope answered 429 "insufficient balance": today's free quota is used up. Never retried and
 * never drawn on a paid host instead (.scratch/task-model-routes/spec.md).
 */
export class ModelScopeQuotaUsedUpError extends ModelGatewayError {
    constructor() {
        super('429.001.007', "Today's free ModelScope quota is used up.");
    }
}

/** NanoGPT chosen as the play provider where its key is not set or TEXT_HOSTS does not name it. Nothing is saved. */
export class PlayProviderNotSetUpError extends AppError {
    constructor() {
        super('409.001.008', 'NanoGPT is not set up for text here: it needs NANOGPT_API_KEY and nanogpt in TEXT_HOSTS.');
    }
}

/** A NanoGPT play model that cannot be chosen: not on the subscription list, or too small for a turn. Nothing is saved. */
export class PlayModelRefusedError extends AppError {
    constructor(message: string) {
        super('422.001.009', message);
    }
}
