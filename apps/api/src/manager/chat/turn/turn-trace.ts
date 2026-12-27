import { AsyncLocalStorage } from 'node:async_hooks';

import { Logger } from '@nestjs/common';

import { AppError } from '../../../errors/app-error.js';
import { TurnStoppedError } from './turn-stream.js';

/**
 * One log line for every turn (.scratch/speed/issues/01-before-the-first-word-api.md): where its time
 * went, on which model and route, and how it ended. Only ids, names of steps and models, times in
 * milliseconds and an error's code: never a word of a Chat, a name or a prompt, nor an error's message,
 * which may quote one.
 *
 *     turn=send chat=9 message=3222 ended=done code=- model=glm-5.3 route=nanogpt first=7012 shown=21870 stored=22010 end=22210 | load=95 gate=3 …
 *
 * `first` is the model's first piece of text, `shown` the first the client was sent, `stored` the reply
 * in the database and `end` the whole answer, each counted from the start. After the bar, how long each
 * step took; the search, the Thoughts and the Scene note run beside each other, and so do the check and
 * the repair of the draft.
 */

/** A moment of the turn, counted from its start. */
type Moment = 'first' | 'shown' | 'stored';

const running = new AsyncLocalStorage<TurnTrace>();
const logger = new Logger('Turn');

export class TurnTrace {
    private readonly startedAt = performance.now();
    private readonly moments = new Map<Moment, number>();
    private readonly steps = new Map<string, number>();
    private messageId: number | undefined;
    private model: string | undefined;
    private route: string | undefined;
    /** Whether the turn came to its gate: an edit of an AI Message, or a request refused as wrong, is no turn. */
    private atGate = false;

    constructor(
        private readonly kind: string,
        private readonly chatId: number,
    ) {}

    /** The turn asks to be let in; everything before it was loading. */
    gate(): void {
        this.atGate = true;
        this.steps.set('load', this.elapsed());
    }

    /** Notes a moment, the first time it comes. */
    at(moment: Moment): void {
        if (!this.moments.has(moment)) this.moments.set(moment, this.elapsed());
    }

    /** Runs a step and notes how long it took, also when it fails. A step run again adds up. */
    async time<T>(step: string, work: () => Promise<T>): Promise<T> {
        const from = performance.now();
        try {
            return await work();
        } finally {
            this.steps.set(step, (this.steps.get(step) ?? 0) + performance.now() - from);
        }
    }

    /** The model and the host a call is sent to: the last one told is the one that answered. */
    servedBy({ model, host }: { model: string; host?: string }): void {
        this.model = model;
        if (host !== undefined) this.route = host;
    }

    wrote(messageId: number): void {
        this.messageId = messageId;
    }

    end(error?: unknown): void {
        if (!this.atGate) return;
        const ended = error === undefined ? 'done' : error instanceof TurnStoppedError ? 'stopped' : 'failed';
        const code = ended !== 'failed' ? undefined : error instanceof AppError ? error.code : '500.000.000';
        const ms = (value: number | undefined) => (value === undefined ? '-' : String(Math.round(value)));
        const fields = {
            turn: this.kind,
            chat: this.chatId,
            message: this.messageId ?? '-',
            ended,
            code: code ?? '-',
            model: this.model ?? '-',
            route: this.route ?? '-',
            first: ms(this.moments.get('first')),
            shown: ms(this.moments.get('shown')),
            stored: ms(this.moments.get('stored')),
            end: ms(this.elapsed()),
        };
        const line = (entries: Array<[string, unknown]>) => entries.map(([name, value]) => `${name}=${String(value)}`).join(' ');
        const text = `${line(Object.entries(fields))} | ${line([...this.steps].map(([step, took]) => [step, Math.round(took)]))}`;
        if (ended === 'failed') logger.warn(text);
        else logger.log(text);
    }

    private elapsed(): number {
        return performance.now() - this.startedAt;
    }
}

/** The trace of the turn this code runs in; outside any, one that nobody reads. */
export function turnTrace(): TurnTrace {
    return running.getStore() ?? new TurnTrace('none', 0);
}

/** Runs a turn with a trace of its own, and logs its line however it ends. */
export async function traced<T>(kind: string, chatId: number, work: () => Promise<T>): Promise<T> {
    const trace = new TurnTrace(kind, chatId);
    try {
        const result = await running.run(trace, work);
        trace.end();
        return result;
    } catch (error) {
        trace.end(error);
        throw error;
    }
}

/** On a manager method `(storyId, chatId, …)` that writes a turn: `traced` around it. */
export function Traced(kind: string) {
    return (_target: object, _name: string | symbol, descriptor: PropertyDescriptor): void => {
        const method = descriptor.value as (...args: unknown[]) => Promise<unknown>;
        descriptor.value = function (this: unknown, ...args: unknown[]) {
            return traced(kind, args[1] as number, () => method.apply(this, args));
        };
    };
}
