import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

import { cleanForSpeech, fixPhonemes, packPhonemes, sentences, splitPunctuation, tokenIds } from './own-speech-text.ts';

/**
 * The worker thread the app's own speech runs in (.scratch/own-speech/spec.md). onnxruntime-node
 * runs the model on the thread that asks and stops its event loop for the whole run, so the API
 * never runs it itself. It is started as a file, from the source in tests and from the build on a
 * server; its import of this folder is written `.ts` (the build rewrites it), and it holds only
 * syntax Node runs as it is.
 */

/** What the API sends: one piece of text to read in one voice. */
export interface OwnSpeechJob {
    id: number;
    text: string;
    voice: string;
}

/** What the worker answers: the MP3's bytes, or why it failed. */
export type OwnSpeechAnswer = { id: number; mp3: Uint8Array } | { id: number; failed: string };

/** Kokoro's sample rate. */
const SAMPLE_RATE = 24_000;
/** A short pause between runs, so joined sentences don't run into each other. */
const GAP_SECONDS = 0.12;

interface LoadedSpeech {
    run(ids: number[], style: Float32Array): Promise<Float32Array>;
    vocab: Record<string, number>;
    phonemize(text: string, language: string): Promise<string[]>;
    Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => { encodeBuffer(pcm: Int16Array): Int8Array | Uint8Array; flush(): Int8Array | Uint8Array };
}

const modelDir: string = workerData.modelDir;
const voices = new Map<string, Float32Array>();
let loaded: Promise<LoadedSpeech> | undefined;

async function load(): Promise<LoadedSpeech> {
    const [ort, { phonemize }, { Mp3Encoder }] = await Promise.all([import('onnxruntime-node'), import('phonemizer'), import('@breezystack/lamejs')]);
    // One inference thread: the other core is the app's.
    const session = await ort.InferenceSession.create(path.join(modelDir, 'model_quantized.onnx'), { intraOpNumThreads: 1, interOpNumThreads: 1 });
    const vocab = JSON.parse(readFileSync(path.join(modelDir, 'tokenizer.json'), 'utf8')).model.vocab as Record<string, number>;
    const output = session.outputNames.includes('waveform') ? 'waveform' : session.outputNames[0];
    const input = session.inputNames.includes('input_ids') ? 'input_ids' : session.inputNames[0];
    return {
        vocab,
        phonemize,
        Mp3Encoder: Mp3Encoder as LoadedSpeech['Mp3Encoder'],
        run: async (ids, style) => {
            const result = await session.run({
                [input]: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
                style: new ort.Tensor('float32', style, [1, 256]),
                speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
            });
            return result[output].data as Float32Array;
        },
    };
}

/** A voice's styles: 510 rows of 256, one per length of input. */
function voiceStyles(voice: string): Float32Array {
    let styles = voices.get(voice);
    if (!styles) {
        const bytes = readFileSync(path.join(modelDir, 'voices', `${voice}.bin`));
        styles = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
        voices.set(voice, styles);
    }
    return styles;
}

async function phonemesOf(model: LoadedSpeech, sentence: string, american: boolean): Promise<string> {
    const language = american ? 'en-us' : 'en';
    const parts = await Promise.all(
        splitPunctuation(sentence).map(async (part) => (part.punctuation ? part.text : (await model.phonemize(part.text, language)).join(' '))),
    );
    return fixPhonemes(parts.join(''), american);
}

function toMp3(model: LoadedSpeech, samples: Float32Array): Uint8Array {
    const encoder = new model.Mp3Encoder(1, SAMPLE_RATE, 64);
    const pcm = Int16Array.from(samples, (sample) => Math.max(-32768, Math.min(32767, Math.round(sample * 32767))));
    const chunks: Buffer[] = [];
    for (let at = 0; at < pcm.length; at += 1152) chunks.push(Buffer.from(encoder.encodeBuffer(pcm.subarray(at, at + 1152))));
    chunks.push(Buffer.from(encoder.flush()));
    return new Uint8Array(Buffer.concat(chunks));
}

async function speak(job: OwnSpeechJob): Promise<Uint8Array> {
    loaded ??= load();
    loaded.catch(() => (loaded = undefined));
    const model = await loaded;
    const american = job.voice.startsWith('a');
    const styles = voiceStyles(job.voice);
    const phonemes = await Promise.all(sentences(cleanForSpeech(job.text)).map((sentence) => phonemesOf(model, sentence, american)));
    const gap = new Float32Array(Math.round(GAP_SECONDS * SAMPLE_RATE));
    const pieces: Float32Array[] = [];
    for (const run of packPhonemes(phonemes.filter((text) => text.length > 0))) {
        const ids = tokenIds(run, model.vocab);
        const row = Math.min(Math.max(ids.length - 2, 0), 509) * 256;
        if (pieces.length > 0) pieces.push(gap);
        pieces.push(await model.run(ids, styles.slice(row, row + 256)));
    }
    const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
    const samples = new Float32Array(total);
    let at = 0;
    for (const piece of pieces) {
        samples.set(piece, at);
        at += piece.length;
    }
    return toMp3(model, samples);
}

parentPort?.on('message', async (job: OwnSpeechJob) => {
    let answer: OwnSpeechAnswer;
    try {
        answer = { id: job.id, mp3: await speak(job) };
    } catch (error) {
        answer = { id: job.id, failed: error instanceof Error ? error.message : String(error) };
    }
    parentPort?.postMessage(answer);
});
