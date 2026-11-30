import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

import type { OwnSpeechAnswer, OwnSpeechJob } from './own-speech-worker.js';
import { isEnglishVoice } from './own-speech-text.js';

/** What usage records name it: no provider at all. */
export const OWN_SPEECH_HOST = 'local';

/** The files the model folder must hold, besides the voices. */
const MODEL_FILES = ['model_quantized.onnx', 'tokenizer.json'];

/** The worker's file beside this one: `.ts` run from the source, `.js` from the build. */
const WORKER_FILE = path.join(import.meta.dirname, `own-speech-worker${path.extname(import.meta.filename)}`);

/**
 * Kokoro run by the app itself (.scratch/own-speech/spec.md), for English voices: speech for
 * nothing, made in a worker thread that lives as long as the API, one request at a time.
 */
export class OwnSpeech {
    private worker: Worker | undefined;
    private nextId = 1;
    private readonly waiting = new Map<number, { resolve(mp3: Buffer): void; reject(error: Error): void }>();
    private last: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly modelDir: string,
        private readonly exists: (file: string) => boolean = existsSync,
        private readonly list: (dir: string) => string[] = (dir) => (existsSync(dir) ? readdirSync(dir) : []),
    ) {}

    /** Whether the model's files are there. Without them speech goes to Venice. */
    available(): boolean {
        return MODEL_FILES.every((file) => this.exists(path.join(this.modelDir, file))) && this.voices().length > 0;
    }

    /** The English voices whose files are here, sorted. */
    voices(): string[] {
        return this.list(path.join(this.modelDir, 'voices'))
            .filter((file) => file.endsWith('.bin'))
            .map((file) => file.slice(0, -'.bin'.length))
            .filter(isEnglishVoice)
            .sort();
    }

    /** Whether this voice is made here. */
    speaks(voice: string): boolean {
        return isEnglishVoice(voice) && this.available() && this.exists(path.join(this.modelDir, 'voices', `${voice}.bin`));
    }

    /** The text read in the voice, as MP3 bytes (24 kHz mono). */
    speak(text: string, voice: string): Promise<Buffer> {
        const turn = this.last.then(() => this.inTheWorker({ id: this.nextId++, text, voice }));
        this.last = turn.catch(() => undefined);
        return turn;
    }

    private inTheWorker(job: OwnSpeechJob): Promise<Buffer> {
        const worker = this.started();
        return new Promise((resolve, reject) => {
            this.waiting.set(job.id, { resolve, reject });
            // Kept alive while a request waits on it; let go once it is idle.
            worker.ref();
            worker.postMessage(job);
        });
    }

    private started(): Worker {
        if (this.worker) return this.worker;
        const worker = new Worker(WORKER_FILE, { workerData: { modelDir: this.modelDir } });
        // An idle worker does not keep the API (or a test run) alive.
        worker.unref();
        worker.on('message', (answer: OwnSpeechAnswer) => {
            const waiting = this.waiting.get(answer.id);
            if (!waiting) return;
            this.waiting.delete(answer.id);
            if (this.waiting.size === 0) worker.unref();
            if ('mp3' in answer) waiting.resolve(Buffer.from(answer.mp3));
            else waiting.reject(new Error(answer.failed));
        });
        const fail = (error: Error) => {
            for (const waiting of this.waiting.values()) waiting.reject(error);
            this.waiting.clear();
            this.worker = undefined;
        };
        worker.on('error', fail);
        worker.on('exit', (code) => fail(new Error(`The speech worker ended (exit code ${code}).`)));
        this.worker = worker;
        return worker;
    }
}
