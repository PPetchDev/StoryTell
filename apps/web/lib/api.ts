import { noteFailure, onWake, whenBack } from './connection';

/** The API could not be reached at all: the PC is off, the API is down, or no network. */
export class ApiUnreachableError extends Error {
    /** `again`: the same request may be sent once more without doing its work twice (see `safeAgain`). */
    constructor(readonly again = false) {
        super("Can't reach the Storytell API.");
    }
}

/** The API answered with a typed error. Route on `code` (catalogue: docs/error-codes.md). */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

/** A removal answered "there is no such thing": it has gone, often by this very removal, its first answer lost. */
export class GoneError extends ApiError {}

interface ErrorBody {
    error: { code: string; message: string };
}

export function isErrorBody(body: unknown): body is ErrorBody {
    return (
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof (body as ErrorBody).error?.code === 'string'
    );
}

/** A browser sends at most 64 KB of keepalive bodies at once; a bigger write goes as a plain one. */
const KEEPALIVE_MAX = 60_000;

/**
 * A write made while the page is hidden (the tab switched away, the app closed: autosave sends
 * what is waiting then) is a keepalive request, so it still reaches the API after the page is
 * gone (audit H1).
 */
function keepaliveFor(init?: RequestInit): boolean {
    if (!init?.method || init.method === 'GET' || typeof document === 'undefined') return false;
    if (document.visibilityState !== 'hidden') return false;
    return init.body === undefined || init.body === null || (typeof init.body === 'string' && init.body.length < KEEPALIVE_MAX);
}

/** Losses of one read, the API answering in between, before it is given up. */
const MAX_LOSSES = 6;
/** A read with no answer in this time is dropped and asked again; the time doubles for each loss. */
const READ_TIMEOUT_MS = 40_000;

interface ApiInit extends RequestInit {
    /** A read whose caller asks again by itself: one loss ends it. */
    once?: boolean;
}

/**
 * Every request goes straight to the network: the app is online-only, with no cached data
 * and nothing queued (spec: "PWA"), but for the autosaved edits ConnectionBoundary holds through an outage.
 * A read that is lost waits until the API answers and asks again (.scratch/connection/issues/01-a-lost-request.md);
 * a write is sent once.
 */
export async function apiFetch<T>(path: string, { once = false, ...init }: ApiInit = {}): Promise<T> {
    const method = init.method ?? 'GET';
    if (method === 'GET') return read<T>(path, init, once);
    const again = safeAgain(method);
    try {
        const response = await fetch(`/api${path}`, {
            ...init,
            keepalive: init.keepalive || keepaliveFor(init),
            cache: 'no-store',
            headers: { Accept: 'application/json', ...init.headers },
        });
        return await readJsonAnswer<T>(response);
    } catch (caught) {
        if (caught instanceof ApiError) throw method === 'DELETE' && caught.status === 404 ? new GoneError(caught.status, caught.code, caught.message) : caught;
        noteFailure();
        throw new ApiUnreachableError(again);
    }
}

/**
 * Whether a lost write may be sent once more: it sets a value or removes one thing by its id, so twice
 * is as once; or the browser knew it was offline, so it never left the device.
 */
function safeAgain(method: string): boolean {
    return method === 'PUT' || method === 'PATCH' || method === 'DELETE' || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

async function read<T>(path: string, init: RequestInit, once: boolean): Promise<T> {
    const { signal } = init;
    for (let losses = 0; ; ) {
        const attempt = new AbortController();
        let woken = false;
        const drop = () => attempt.abort();
        // One whose caller asks again by itself is left to that caller.
        const timeout = once ? undefined : setTimeout(drop, READ_TIMEOUT_MS * 2 ** losses);
        const sleep = onWake(() => {
            woken = true;
            drop();
        });
        signal?.addEventListener('abort', drop);
        try {
            if (signal?.aborted) drop();
            const response = await fetch(`/api${path}`, {
                ...init,
                signal: attempt.signal,
                cache: 'no-store',
                headers: { Accept: 'application/json', ...init.headers },
            });
            return await readJsonAnswer<T>(response);
        } catch (caught) {
            if (caught instanceof ApiError) throw caught;
        } finally {
            clearTimeout(timeout);
            sleep();
            signal?.removeEventListener('abort', drop);
        }
        if (signal?.aborted) throw new ApiUnreachableError();
        // Dropped here because the page woke up: asked again at once.
        if (woken && !once) continue;
        noteFailure();
        losses += 1;
        if (once || losses >= MAX_LOSSES) throw new ApiUnreachableError();
        await whenBack(signal);
        // The API answers and this read does not get through: longer each time.
        if (losses > 1) await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** (losses - 2)));
        if (signal?.aborted) throw new ApiUnreachableError();
    }
}

/** Sent on `window` when an API answer says the session ran out (.scratch/sign-in/spec.md: "Web"). */
export const SIGNED_OUT_EVENT = 'storytell:signed-out';
const SIGN_IN_REQUIRED = '401.010.001';

/** A typed API error, after telling the sign-in gate when it says the session is gone. */
export function apiError(status: number, code: string, message: string): ApiError {
    if (code === SIGN_IN_REQUIRED && typeof window !== 'undefined') window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    return new ApiError(status, code, message);
}

/** An API answer read as JSON: the body, or its typed error. */
export async function readJsonAnswer<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T;
    const body: unknown = await response.json().catch(() => undefined);
    if (response.ok && body !== undefined) return body as T;
    if (isErrorBody(body)) {
        throw apiError(response.status, body.error.code, body.error.message);
    }
    // The API always answers in JSON, and its errors always carry a code. Anything else came
    // from the proxy in front of it, which means the API itself was not there.
    throw new ApiUnreachableError();
}

/** The user stopped a streamed request (its signal aborted). Not a failure to show. */
export class StreamStoppedError extends Error {
    constructor() {
        super('Stopped.');
    }
}

/** A stream broke off before its answer: the connection dropped, or the phone slept. */
export class StreamBrokenError extends Error {
    constructor() {
        super('The reply was cut off. Try again.');
    }
}

/**
 * A turn the API no longer knows (.scratch/resume-reply/spec.md): its request never arrived, or
 * it ended too long ago, or the API restarted. What happened is in the Chat as stored.
 */
export class TurnLostError extends StreamBrokenError {}

/**
 * The events of a server-sent event stream, their data parsed as JSON. Comments are skipped,
 * but every chunk that arrives, a comment too, is told to `onChunk`: the stream is alive.
 */
export async function* serverSentEvents(body: ReadableStream<Uint8Array>, onChunk?: () => void): AsyncGenerator<{ event: string; data: unknown }> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) return;
            onChunk?.();
            buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n');
            let end: number;
            while ((end = buffer.indexOf('\n\n')) >= 0) {
                const block = buffer.slice(0, end);
                buffer = buffer.slice(end + 2);
                let event = 'message';
                const data: string[] = [];
                for (const line of block.split('\n')) {
                    if (line.startsWith('event:')) event = line.slice(6).trim();
                    else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
                }
                if (data.length > 0) yield { event, data: JSON.parse(data.join('\n')) as unknown };
            }
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
}

/**
 * A POST answered with audio (a voice sample, a Read aloud item): the audio as a Blob, or the
 * typed error the API answered with instead. Aborting `signal` rejects with an AbortError.
 */
export async function apiAudio(path: string, signal?: AbortSignal): Promise<Blob> {
    let response: Response;
    try {
        response = await fetch(`/api${path}`, { method: 'POST', cache: 'no-store', signal });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new ApiUnreachableError();
    }
    if (response.ok && (response.headers.get('content-type') ?? '').startsWith('audio/')) return response.blob();
    return readJsonAnswer<never>(response);
}

/** A JSON write. `body` is sent as the request body; a 204 answer resolves to `undefined`. */
export function apiSend<T>(method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, body?: object): Promise<T> {
    return apiFetch<T>(path, jsonWrite(method, body));
}

/**
 * Removes one thing by its id. Gone already is done. With `wait`, a lost answer is asked for again once the
 * API is back (twice removes no more); an autosaved removal does without, as the autosave keeps it itself.
 */
export async function apiRemove(path: string, { wait = false }: { wait?: boolean } = {}): Promise<void> {
    for (let losses = 1; ; losses++) {
        try {
            await apiSend<void>('DELETE', path);
            return;
        } catch (caught) {
            if (caught instanceof GoneError) return;
            if (!wait || !(caught instanceof ApiUnreachableError) || losses >= MAX_LOSSES) throw caught;
        }
        await whenBack();
    }
}

/** A write's method, and its body as JSON when it has one. */
export function jsonWrite(method: string, body: object | undefined): RequestInit {
    return {
        method,
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    };
}
