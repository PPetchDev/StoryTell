import { existsSync } from 'node:fs';
import path from 'node:path';

import { FetchLike } from '../src/service/model-gateway/real/http.js';
import { OwnSpeech } from '../src/service/model-gateway/real/own-speech.js';
import { cleanForSpeech, fixPhonemes, isEnglishVoice, MAX_PHONEMES, packPhonemes, sentences, splitPunctuation, tokenIds } from '../src/service/model-gateway/real/own-speech-text.js';
import { gatewayUnderTest } from './harness/gateway-under-test.js';

/**
 * The app's own speech (.scratch/own-speech/spec.md): Kokoro on this computer reads English voices
 * for nothing, recorded as host `local`; Japanese dubs and voices with no file still go to Venice.
 */

describe('Own speech', () => {
    describe('the text', () => {
        it('spells out years, times, money and titles, and plain-quotes the text', () => {
            expect(cleanForSpeech('In 1990, at 3:05, Mr. Vale paid $2.50 for “tea”.')).toBe('In 19 90, at 3 oh 5, Mister Vale paid 2 dollars and 50 cents for "tea".');
        });

        it('keeps punctuation apart from the words espeak-ng reads', () => {
            expect(splitPunctuation('Well then, who? Rin!')).toEqual([
                { text: 'Well then', punctuation: false },
                { text: ', ', punctuation: true },
                { text: 'who', punctuation: false },
                { text: '? ', punctuation: true },
                { text: 'Rin', punctuation: false },
                { text: '!', punctuation: true },
            ]);
        });

        it("fixes espeak-ng's phonemes the way Kokoro was trained, with the American flap only for American voices", () => {
            expect(fixPhonemes('ræx nˈaɪnti', true)).toBe('ɹæk nˈaɪndi');
            expect(fixPhonemes('ræx nˈaɪnti', false)).toBe('ɹæk nˈaɪnti');
        });

        it('cuts at sentence ends and packs short sentences into one run', () => {
            expect(sentences('One. Two!  Three?\nFour')).toEqual(['One.', 'Two!', 'Three?', 'Four']);
            expect(packPhonemes(['wˈʌn.', 'tˈuː!'])).toEqual(['wˈʌn. tˈuː!']);
        });

        it('cuts a sentence longer than one run at a comma or a space, never past the limit', () => {
            const long = Array.from({ length: 200 }, () => 'ɐbˈa,').join(' ');
            const runs = packPhonemes([long]);
            expect(runs.length).toBeGreaterThan(1);
            for (const run of runs) expect([...run].length).toBeLessThanOrEqual(MAX_PHONEMES);
            expect(runs.join(' ')).toBe(long);
        });

        it('turns phonemes into token ids between two 0s, skipping what the vocabulary lacks', () => {
            expect(tokenIds('ab?x', { a: 43, b: 44, '?': 6 })).toEqual([0, 43, 44, 6, 0]);
        });

        it('takes only English Kokoro voices', () => {
            expect(['af_sky', 'bm_george', 'jf_alpha', 'Ono_Anna', 'af-sky'].map(isEnglishVoice)).toEqual([true, true, false, false, false]);
        });
    });

    describe('the model folder', () => {
        const dir = path.join('models', 'kokoro');
        const files = (present: string[]) => (file: string) => present.includes(path.relative(dir, file).split(path.sep).join('/'));

        it('is there only with the model, the tokenizer and at least one English voice', () => {
            const voices = ['af_sky.bin', 'bm_george.bin', 'jf_alpha.bin', 'readme.txt'];
            const all = new OwnSpeech(dir, files(['model_quantized.onnx', 'tokenizer.json', 'voices/af_sky.bin', 'voices/bm_george.bin']), () => voices);
            expect(all.available()).toBe(true);
            expect(all.voices()).toEqual(['af_sky', 'bm_george']);
            expect(all.speaks('af_sky')).toBe(true);
            expect(all.speaks('af_bella')).toBe(false);
            expect(all.speaks('jf_alpha')).toBe(false);

            expect(new OwnSpeech(dir, files(['tokenizer.json', 'voices/af_sky.bin']), () => voices).available()).toBe(false);
            expect(new OwnSpeech(dir, files(['model_quantized.onnx', 'tokenizer.json']), () => []).available()).toBe(false);
        });
    });

    describe('in the gateway', () => {
        /** Venice answers speech with a few MP3 bytes and lists Kokoro and Qwen 3; every call is kept. */
        function venice(): { fetchImpl: FetchLike; sent: string[] } {
            const sent: string[] = [];
            const fetchImpl: FetchLike = async (url) => {
                sent.push(String(url));
                if (String(url).includes('/models')) {
                    return Response.json({ data: [{ id: 'tts-kokoro', model_spec: { voices: ['af_sky', 'af_bella'], pricing: { input: { usd: 3.5 } } } }] });
                }
                if (String(url).endsWith('/audio/speech')) return new Response(new Uint8Array([0xff, 0xfb, 1, 2]), { headers: { 'content-type': 'audio/mpeg' } });
                return Response.json({ data: { balances: { USD: 5 } } });
            };
            return { fetchImpl, sent };
        }

        function fakeOwn(voices = ['af_sky', 'bm_george']) {
            const asked: Array<{ text: string; voice: string }> = [];
            return {
                asked,
                own: {
                    available: () => voices.length > 0,
                    voices: () => voices,
                    speaks: (voice: string) => voices.includes(voice),
                    speak: async (text: string, voice: string) => {
                        asked.push({ text, voice });
                        return Buffer.from([0xff, 0xfb, 9, 9]);
                    },
                },
            };
        }

        it('reads an English voice here, for nothing, recorded as host local, with no Venice call', async () => {
            const { fetchImpl, sent } = venice();
            const { own, asked } = fakeOwn();
            const t = gatewayUnderTest(fetchImpl, { ownSpeech: own });

            expect(t.gateway.speechIsFree({ voice: 'af_sky' })).toBe(true);
            const result = await t.gateway.synthesizeSpeech({ kind: 'read_aloud', text: 'Hello there.', voice: 'af_sky', servedFor: { storyId: 7, chatId: 9 } });

            expect(asked).toEqual([{ text: 'Hello there.', voice: 'af_sky' }]);
            expect(result).toMatchObject({ model: 'kokoro', characters: 12, costUsd: 0, audio: { mimeType: 'audio/mpeg' } });
            expect(sent.filter((url) => url.endsWith('/audio/speech'))).toEqual([]);
            expect(t.records).toEqual([expect.objectContaining({ kind: 'read_aloud', model: 'kokoro', host: 'local', costUsd: 0, characters: 12, storyId: 7, chatId: 9 })]);
        });

        it('sends a voice with no file here, a Japanese voice and a Qwen 3 dub to Venice', async () => {
            const { fetchImpl, sent } = venice();
            const { own, asked } = fakeOwn();
            const t = gatewayUnderTest(fetchImpl, { ownSpeech: own });

            expect(t.gateway.speechIsFree({ voice: 'af_bella' })).toBe(false);
            expect(t.gateway.speechIsFree({ voice: 'jf_alpha' })).toBe(false);
            expect(t.gateway.speechIsFree({ voice: 'af_sky', model: 'qwen3' })).toBe(false);
            await t.gateway.synthesizeSpeech({ kind: 'read_aloud', text: 'Hi.', voice: 'af_bella' });

            expect(asked).toEqual([]);
            expect(sent.filter((url) => url.endsWith('/audio/speech'))).toHaveLength(1);
            expect(t.records[0]).toMatchObject({ host: 'venice' });
            expect(t.records[0].costUsd).toBeGreaterThan(0);
        });

        it('lists the English voices whose files are here, and Venice’s without the model', async () => {
            const { fetchImpl } = venice();
            const withOwn = gatewayUnderTest(fetchImpl, { ownSpeech: fakeOwn(['af_sky', 'bm_george']).own });
            expect((await withOwn.gateway.speechVoices()).map((voice) => voice.id)).toEqual(['af_sky', 'bm_george']);

            const without = gatewayUnderTest(fetchImpl, { ownSpeech: fakeOwn([]).own });
            expect(without.gateway.speechIsFree({ voice: 'af_sky' })).toBe(false);
        });
    });

    // The real model, where its files are on this computer (OWN_SPEECH_MODEL_DIR): skipped otherwise.
    const realDir = process.env.OWN_SPEECH_MODEL_DIR;
    const withModel = realDir && existsSync(path.join(realDir, 'model_quantized.onnx')) ? it : it.skip;
    withModel(
        'reads two sentences in a worker thread as MP3, without stopping the event loop',
        async () => {
            const speech = new OwnSpeech(realDir!);
            let ticks = 0;
            const timer = setInterval(() => ticks++, 50);
            const mp3 = await speech.speak('Rin set down her basket. "Well then, who wants tea?"', 'af_sky');
            clearInterval(timer);
            expect(mp3.subarray(0, 3).toString('latin1') === 'ID3' || mp3[0] === 0xff).toBe(true);
            expect(mp3.length).toBeGreaterThan(10_000);
            expect(ticks).toBeGreaterThan(5);
        },
        120_000,
    );
});
