// Wardrobe picking with the real scene writer (.scratch/outfit-references/spec.md, "Not yet measured").
// The app's own Snapshot scene-writer prompt (snapshotPromptMessages) and parser, sent as the app sends
// a `snapshot_prompt` call: the background model, DeepSeek V4 Flash, on NanoGPT with ZDR, JSON, 600 tokens.
// Made-up Story and Characters only; no image call. One call at a time; stops on 401/402/403/429.
// Start: WP_SPEND=yes npx vitest run --config vitest.live.config.ts test/live/wardrobe-pick.live.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

import { parseSnapshotScene, pickedWardrobe, SNAPSHOT_PROMPT_MAX_TOKENS, SnapshotCastMember, snapshotPromptMessages, SnapshotPromptInput } from '../../src/manager/snapshot/prompt.js';
import { Pov } from '../../src/model/story/entities/story.entity.js';
import { backgroundSamplers, TEXT_MODELS } from '../../src/service/model-gateway/real/model-table.js';
import { NANOGPT_ALLOWANCE_URL, NanoGptTextClient } from '../../src/service/model-gateway/real/nanogpt-text-client.js';

const SAMPLES = Number(process.env.WP_SAMPLES ?? 6);
// Under git-ignored .data (as the eval reports are), so a run never leaves a stray file in git status; WP_OUT still overrides.
const OUT = process.env.WP_OUT ?? path.resolve('.data/wardrobe-pick-results.json');
mkdirSync(path.dirname(OUT), { recursive: true });

interface Dressed extends SnapshotCastMember {
    /** Words that only the Appearance's old clothing uses, for each Wardrobe the scene must not keep them under. */
    oldClothing: string[];
    /** One word from each Wardrobe's clothing that the scene should name. */
    marks: Record<string, string[]>;
}

const CELESTINE: Dressed = {
    name: 'Celestine',
    appearance: 'A tall woman in her twenties with long silver hair, grey eyes and a small scar on her chin. She wears an ivory silk gown embroidered with silver moons and a silver circlet.',
    wardrobes: [
        { name: 'Day to day', words: 'A plain linen dress in soft blue, a knitted grey shawl, low leather boots, hair in a loose braid, no jewellery.' },
        { name: 'Court', words: 'An ivory silk gown embroidered with silver moons, long white gloves and a silver circlet.' },
    ],
    oldClothing: ['ivory', 'silk', 'circlet', 'moons'],
    marks: { 'Day to day': ['linen', 'shawl'], Court: ['ivory', 'silk', 'circlet'] },
};
const MARGUERITE: Dressed = {
    name: 'Marguerite',
    appearance: 'A short, round-faced woman with freckles and chestnut curls pinned up. She wears a deep green velvet gown with gold trim and a pearl necklace.',
    wardrobes: [
        { name: 'Day to day', words: 'A brown wool dress with a white apron, sleeves rolled up, a plain wooden hairpin.' },
        { name: 'Court', words: 'A deep green velvet gown with gold trim and a pearl necklace.' },
    ],
    oldClothing: ['velvet', 'pearl'],
    marks: { 'Day to day': ['apron', 'wool'], Court: ['velvet', 'pearl'] },
};
const BRAM: Dressed = {
    name: 'Bram',
    appearance: 'A broad-shouldered man with close-cropped black hair, a short beard and a once-broken nose. He wears a polished breastplate over a crimson tabard with the royal crest.',
    wardrobes: [
        { name: 'Day to day', words: 'A loose undyed linen shirt, a brown leather jerkin, dark trousers and worn boots.' },
        { name: 'Court', words: 'A polished breastplate over a crimson tabard with the royal crest, and a ceremonial sword at his hip.' },
    ],
    oldClothing: ['breastplate', 'tabard'],
    marks: { 'Day to day': ['jerkin', 'shirt'], Court: ['breastplate', 'tabard'] },
};
/** No Wardrobes: drawn as today. */
const TOBIN = { name: 'Tobin', appearance: 'A wiry old man with white stubble and sun-browned skin, in a straw hat and a patched green smock.' };

const BASE: Omit<SnapshotPromptInput, 'cast' | 'messages' | 'timeOfDay' | 'place'> = {
    identity: { name: 'Ash', description: 'A travelling scholar staying at the palace as a guest.' },
    pov: Pov.Second,
    setting: 'Valmoor, a small northern kingdom. The story is set in and around its old stone palace, where a princess, her lady-in-waiting and her knight look after a guest from abroad.',
    imageStyle: 'anime illustration, soft cel shading, pastel colour palette, clean linework',
    memories: [],
    hint: '',
    hintNames: [],
};

interface Scene {
    name: string;
    input: SnapshotPromptInput;
    /** The Wardrobe each dressed Character should get, or null for none. */
    expected: Record<string, string | null>;
}

const SCENES: Scene[] = [
    {
        name: 'breakfast',
        input: {
            ...BASE,
            cast: [CELESTINE, MARGUERITE, BRAM],
            timeOfDay: 'early morning',
            place: 'the palace kitchen',
            messages: [
                { speaker: 'Ash', text: 'I come down to the kitchen, still yawning, and ask if there is any porridge left.' },
                {
                    speaker: 'Story',
                    text: 'Celestine looks up from the long wooden table, a bowl of porridge in front of her, and pushes a second bowl toward you. Marguerite is at the stove stirring the pot and laughs at your hair. Bram comes in through the yard door with an armful of firewood and drops it by the hearth.',
                },
            ],
        },
        expected: { Celestine: 'Day to day', Marguerite: 'Day to day', Bram: 'Day to day' },
    },
    {
        name: 'garden',
        input: {
            ...BASE,
            cast: [CELESTINE, MARGUERITE, BRAM],
            timeOfDay: 'mid-afternoon',
            place: 'the palace kitchen garden',
            messages: [
                { speaker: 'Ash', text: 'I ask Celestine to show me the gardens after lunch.' },
                {
                    speaker: 'Story',
                    text: 'Celestine takes you along the gravel path between the herb beds, stopping to rub a sprig of rosemary between her fingers. Bram walks a few steps behind, hands loose at his sides, glancing at the wall now and then. Marguerite stayed inside.',
                },
            ],
        },
        expected: { Celestine: 'Day to day', Bram: 'Day to day' },
    },
    {
        name: 'ball',
        input: {
            ...BASE,
            cast: [CELESTINE, MARGUERITE, BRAM],
            timeOfDay: 'late evening',
            place: 'the great hall during the midwinter court ball',
            messages: [
                { speaker: 'Ash', text: 'I step into the great hall as the musicians start the first dance of the midwinter ball.' },
                {
                    speaker: 'Story',
                    text: 'Candlelight from three iron chandeliers falls over the crowd of nobles. Celestine stands at the foot of the dais, greeting the ambassadors one by one. Marguerite hovers at her shoulder with a fan, whispering names. Bram stands guard beside the dais, his eyes on the doors.',
                },
            ],
        },
        expected: { Celestine: 'Court', Marguerite: 'Court', Bram: 'Court' },
    },
    {
        name: 'tracked',
        input: {
            ...BASE,
            cast: [
                { ...CELESTINE, outfit: 'the ivory silk gown with silver moons and the silver circlet, still on from the coronation' },
                MARGUERITE,
                { ...BRAM, outfit: "a borrowed monk's brown wool robe, hood down, for sneaking out of the city" },
            ],
            timeOfDay: 'night',
            place: 'the palace kitchen',
            messages: [
                { speaker: 'Ash', text: 'I find the three of them in the kitchen long after midnight.' },
                {
                    speaker: 'Story',
                    text: 'Celestine sits on the edge of the kitchen table, too tired to change after the coronation, picking at a heel of bread. Marguerite pours her a cup of milk. Bram leans by the back door in the monk’s robe he borrowed, ready to slip out to the city.',
                },
            ],
        },
        expected: { Celestine: 'Court', Marguerite: 'Day to day', Bram: null },
    },
    {
        name: 'no-wardrobes',
        input: {
            ...BASE,
            cast: [CELESTINE, TOBIN],
            timeOfDay: 'morning',
            place: 'the rose garden',
            messages: [
                { speaker: 'Ash', text: 'I wander out to the rose garden.' },
                {
                    speaker: 'Story',
                    text: 'Old Tobin is on his knees in the rose bed, pruning shears in hand, grumbling at the aphids. Celestine kneels beside him holding a basket for the cuttings, laughing at something he muttered.',
                },
            ],
        },
        expected: { Celestine: 'Day to day' },
    },
];

const has = (text: string, word: string) => new RegExp(`\\b${word}`, 'i').test(text);

it('the scene writer picks Wardrobes on DeepSeek V4 Flash', async () => {
    for (const scene of SCENES) {
        const prompt = snapshotPromptMessages(scene.input);
        expect(prompt[1].content).toContain('Wardrobes:');
    }
    console.log(`prompts build; ${SCENES.length} scenes × ${SAMPLES} samples = ${SCENES.length * SAMPLES} calls`);
    if (process.env.WP_SPEND !== 'yes') return;

    const key = parseEnv(readFileSync(path.resolve('../../.env'), 'utf8')).NANOGPT_API_KEY;
    const allowance = async () => {
        const response = await fetch(NANOGPT_ALLOWANCE_URL, { headers: { authorization: `Bearer ${key}` } });
        const json = (await response.json()) as { weeklyInputTokens?: { used?: number; remaining?: number } };
        return json.weeklyInputTokens ?? null;
    };
    const before = await allowance();
    console.log(`allowance before: ${JSON.stringify(before)}`);
    const client = new NanoGptTextClient(key, fetch);
    const results: unknown[] = [];
    for (const scene of SCENES) {
        const messages = snapshotPromptMessages(scene.input);
        for (let sample = 1; sample <= SAMPLES; sample++) {
            const started = Date.now();
            const row: Record<string, unknown> = { scene: scene.name, sample };
            try {
                const samplers = backgroundSamplers('snapshot_prompt');
                const result = await client.chat({ model: TEXT_MODELS['deepseek-v4-flash'], messages, maxTokens: SNAPSHOT_PROMPT_MAX_TOKENS, json: true, ...(samplers ? { samplers } : {}) });
                Object.assign(row, { ms: Date.now() - started, finish: result.finishReason, promptTokens: result.promptTokens, completionTokens: result.completionTokens, raw: result.text });
                const parsed = parseSnapshotScene(result.text);
                const checks = Object.entries(scene.expected).map(([name, want]) => {
                    const member = scene.input.cast.find((one) => one.name === name) as Dressed;
                    const written = Object.entries(parsed.wardrobePicks).find(([who]) => who.toLowerCase() === name.toLowerCase())?.[1];
                    const picked = pickedWardrobe(member, parsed.wardrobePicks)?.name ?? null;
                    const madeUp = typeof written === 'string' && picked === null;
                    const inFrame = parsed.inFrame.some((one) => one.toLowerCase() === name.toLowerCase());
                    const named = picked ? has(parsed.scene, picked.replace(/ /g, '\\s+')) : null;
                    const clothing = picked ? member.marks[picked].some((word) => has(parsed.scene, word)) : null;
                    const oldKept = picked === 'Day to day' ? member.oldClothing.filter((word) => has(parsed.scene, word)) : [];
                    return { name, want, written: written ?? '(absent)', picked, fits: picked === want, madeUp, inFrame, named, clothing, oldKept };
                });
                const extra = Object.keys(parsed.wardrobePicks).filter((who) => !Object.keys(scene.expected).some((name) => name.toLowerCase() === who.toLowerCase()));
                Object.assign(row, { ok: true, inFrame: parsed.inFrame, picks: parsed.wardrobePicks, checks, extraKeys: extra, sceneText: parsed.scene });
            } catch (error) {
                const message = (error as Error).message;
                Object.assign(row, { ok: false, ms: Date.now() - started, error: message });
                if (/\b(401|402|403|429)\b/.test(message)) {
                    results.push(row);
                    writeFileSync(OUT, JSON.stringify({ before, results }, null, 2));
                    throw new Error(`STOPPED: ${message}`);
                }
            }
            results.push(row);
            const checks = (row.checks as Array<{ name: string; picked: string | null; fits: boolean }> | undefined) ?? [];
            console.log(`${scene.name} #${sample}: ${row.ok ? checks.map((c) => `${c.name}=${c.picked ?? 'none'}${c.fits ? '' : ' ✗'}`).join(', ') : `ERROR ${row.error}`}`);
            writeFileSync(OUT, JSON.stringify({ before, results }, null, 2));
        }
    }
    const after = await allowance();
    console.log(`allowance after: ${JSON.stringify(after)}`);
    writeFileSync(OUT, JSON.stringify({ before, after, results }, null, 2));
}, 60 * 60_000);
