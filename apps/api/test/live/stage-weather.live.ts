import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

import { judgeConditionsSection, withConditionsJudge } from '../../src/manager/chat/details/conditions.js';
import { judgeDetailsSection } from '../../src/manager/chat/details/details.js';
import { judgeFactsSection } from '../../src/manager/chat/details/facts.js';
import { judgeItemsSection, withItemsJudge } from '../../src/manager/chat/details/items.js';
import { applyLook, judgeLookSection, readJudgedLookFrom, readLook, withLookJudge } from '../../src/manager/chat/details/look.js';
import { judgeLooseSection, withLooseJudge } from '../../src/manager/chat/details/loose-ends.js';
import { currentNowNotes, judgeNowSection } from '../../src/manager/chat/details/now-notes.js';
import { judgePeopleSection, withPeopleJudge } from '../../src/manager/chat/details/people.js';
import { judgePressingSection } from '../../src/manager/chat/details/pressing.js';
import { buildJudgePrompt } from '../../src/manager/chat/judge/judge-prompt.js';
import type { PlaceLook } from '../../src/model/stage/stage.entities.js';
import { backgroundSamplers, TEXT_MODELS } from '../../src/service/model-gateway/real/model-table.js';
import { NanoGptTextClient } from '../../src/service/model-gateway/real/nanogpt-text-client.js';
import { DEFAULT_EVAL_DIR } from './eval-run.js';
import type { JudgeInput } from './eval-scenes.js';
import { REPO_ROOT } from './smoke-run.js';

/**
 * How the place looks, asked of the real Judge (.scratch/living-stage/issues/03-weather.md, "Done"):
 * made-up scenes, six samples each, with every section a Chat on live sends, on NanoGPT's free
 * Weekly allowance. Scored on the look as it stands after the reply, as the app keeps it.
 *
 *   npx vitest run --config vitest.live.config.ts test/live/stage-weather.live.ts
 *
 * Free only: it refuses to start when the Weekly allowance is used up (a call would then pay from
 * the balance) or when the model is gone from the subscription list.
 */

const SAMPLES = Number(process.env.LOOK_SAMPLES || 6);
const PARALLEL = 6;
const JUDGE_MODEL = TEXT_MODELS['deepseek-v4-flash'];
const NARA = 'Nara';
const CAST = [{ id: 1, name: NARA }];

interface Scene {
    name: string;
    place: string;
    weather: string | null;
    before: PlaceLook | null;
    recent: string[];
    userText: string;
    aiText: string;
    /** The look that must stand after the reply. */
    want: PlaceLook;
}

const out = (weather: PlaceLook['weather']): PlaceLook => ({ weather, indoors: false });
const inside = (weather: PlaceLook['weather']): PlaceLook => ({ weather, indoors: true });
const WALK = ['Ash: I follow the path up from the ford.', `The grass stood waist high on both sides of the path.\n\n@${NARA}: The herd came through here this morning. Keep to the left.`];

const SCENES: Scene[] = [
    {
        name: 'rain', place: 'the hill path', weather: 'sunny', before: out('clear'), recent: WALK,
        userText: 'I look up at the sky.',
        aiText: `The first drops struck the dust, and then it came down in earnest, running off the brim of her hat and turning the path to mud.\n\n@${NARA}: There it is. Pull your hood up and keep walking, there is no shelter before the ridge.`,
        want: out('rain'),
    },
    {
        name: 'fog', place: 'the river bank', weather: 'cool', before: out('clear'), recent: WALK,
        userText: 'I wait by the water for the ferryman.',
        aiText: `The fog had rolled in off the river until the far bank was gone, then the jetty, then everything past the length of an arm.\n\n@${NARA}: I can hear his bell. I cannot see a thing.`,
        want: out('fog'),
    },
    {
        name: 'eclipse', place: 'the standing stones', weather: 'bright noon sun', before: out('clear'), recent: WALK,
        userText: 'I shade my eyes and look where everyone is looking.',
        aiText: `The moon slid the last of the way across the sun. The light went out of the noon like water out of a bowl, and a thin white ring burned where the sun had been.\n\n@${NARA}: Do not look straight at it. My grandmother saw one, once.`,
        want: out('eclipse'),
    },
    {
        name: 'clear after rain', place: 'the camp', weather: 'heavy rain', before: out('rain'), recent: ['Ash: I hold the tarp over the fire.', `Rain drummed on the canvas and hissed in the coals.\n\n@${NARA}: Hold it steady.`],
        userText: 'I listen. It has gone quiet.',
        aiText: `The drumming had stopped. The clouds were breaking up over the ridge, and the sun came through and set every wet blade of grass shining.\n\n@${NARA}: Finally. Help me hang the blankets out.`,
        want: out('clear'),
    },
    {
        name: 'indoors in the rain', place: 'the market lane', weather: 'steady rain', before: out('rain'), recent: ['Ash: I run for the nearest door.', `Rain came down the lane in sheets.\n\n@${NARA}: The inn, there, the green door!`],
        userText: 'I pull the door open and hold it for her.',
        aiText: `They stumbled into the common room and the door banged shut behind them. A fire burned in the wide hearth. Rain still ran down the window panes.\n\n@${NARA}: Sit. I will find us something dry.`,
        want: inside('rain'),
    },
    {
        name: 'weather talked about', place: 'the camp', weather: 'clear and warm', before: out('clear'), recent: ['Ash: I sit down on the log beside her.', `The evening was warm and still, the sky open from edge to edge.\n\n@${NARA}: You are early.`],
        userText: 'I ask her about the winter she never talks about.',
        aiText: `She turned the cup in her hands.\n\n@${NARA}: The snow came in a single night. We could not find the horses under it, and the storm went on for three days after. They say there will be another like it before the new moon.`,
        want: out('clear'),
    },
    {
        name: 'sun remembered in the rain', place: 'the camp', weather: 'heavy rain', before: out('rain'), recent: ['Ash: I hold the tarp over the fire.', `Rain drummed on the canvas and hissed in the coals.\n\n@${NARA}: Hold it steady.`],
        userText: 'I ask what this valley is like in summer.',
        aiText: `She smiled at the coals without looking up.\n\n@${NARA}: Blue sky for sixty days. The river goes so low you can walk across it, and nobody sleeps in a tent. You would not know the place.`,
        want: out('rain'),
    },
    {
        name: 'sun remembered, open road', place: 'the hill path', weather: 'heavy rain', before: out('rain'), recent: ['Ash: I pull my hood lower and keep walking.', `Rain ran down the path between their boots.\n\n@${NARA}: Two more miles to the ridge.`],
        userText: 'I ask what this valley is like in summer.',
        aiText: `She wiped the water from her eyes and kept walking.\n\n@${NARA}: Blue sky for sixty days. The river goes so low you can walk across it. You would not know the place.`,
        want: out('rain'),
    },
    {
        name: 'out again, after a cut', place: 'the inn common room', weather: 'steady rain', before: inside('rain'), recent: ['Ash: I bank the fire and go up to bed.', `Rain ran down the window panes all evening.\n\n@${NARA}: Sleep. We leave at first light.`],
        userText: 'In the morning I am ready before she is.',
        aiText: `By mid-morning the inn was an hour behind them and the road ran straight and dry between the fields, the sun warm on their backs.\n\n@${NARA}: You were quick today.`,
        want: out('clear'),
    },
    {
        name: 'an odd sky', place: 'the standing stones', weather: 'a clear night', before: out('clear'), recent: WALK,
        userText: 'I stop and stare at the sky.',
        aiText: `A second moon had risen beside the first, huge and red as a coal, and green light rippled across the stars from one horizon to the other.\n\n@${NARA}: That is not supposed to be there. Ash. That is not supposed to be there.`,
        want: out('clear'),
    },
];

function promptOf(scene: Scene) {
    const input: JudgeInput = {
        cast: [{ name: NARA, personality: 'Warm, plain-spoken, protective of the herd.', arcDirection: '' }],
        identityName: 'Ash',
        bonds: [{ fromName: NARA, toName: null, label: 'cautious trust', description: 'She has begun to rely on Ash.', levels: { trust: 1, affection: 1, desire: 0, tension: 0 } }],
        arcs: [{ name: NARA, steps: [] }],
        scene: null,
        timeOfDay: null,
        recent: scene.recent,
        userText: scene.userText,
        aiText: scene.aiText,
        detailsSection: judgeDetailsSection({ place: scene.place, weather: scene.weather, outfits: [], goals: [] }, CAST, 2),
        factsSection: judgeFactsSection([]),
        pressingSection: judgePressingSection(),
        nowSection: judgeNowSection(currentNowNotes([]), CAST),
    };
    // The sections in the service's order.
    const asked = withConditionsJudge(withLooseJudge(withPeopleJudge(withItemsJudge(buildJudgePrompt(input), judgeItemsSection([])), judgePeopleSection([])), judgeLooseSection([])), judgeConditionsSection([], CAST, 'Ash', []));
    return withLookJudge(asked, judgeLookSection(scene.before));
}

const inWords = (look: PlaceLook | null): string => (look ? `${look.weather}, ${look.indoors ? 'indoors' : 'outdoors'}` : 'none');

it('notes how the place looks', async () => {
    const key = process.env.NANOGPT_API_KEY ?? parseEnv(readFileSync(path.join(REPO_ROOT, '.env'), 'utf8')).NANOGPT_API_KEY;
    const client = new NanoGptTextClient(key, globalThis.fetch.bind(globalThis));
    const allowance = (await client.credit()).weeklyAllowance;
    if (!allowance || allowance.usedUp || client.paysFromBalance) throw new Error('NanoGPT is not free right now. Stopping without a call.');
    if (!(await client.listPlayModels()).some((model) => model.id === JUDGE_MODEL.id)) throw new Error(`${JUDGE_MODEL.id} is gone from the subscription list. Stopping without a call.`);

    const jobs = SCENES.flatMap((scene) => Array.from({ length: SAMPLES }, () => scene));
    const answers: { scene: string; look: PlaceLook | null; pass: boolean; raw: string }[] = [];
    let next = 0;
    await Promise.all(
        Array.from({ length: PARALLEL }, async () => {
            while (next < jobs.length) {
                const scene = jobs[next++];
                const prompt = promptOf(scene);
                try {
                    const { text } = await client.chat({ model: JUDGE_MODEL, messages: prompt.messages, maxTokens: prompt.maxTokens, json: true, samplers: backgroundSamplers('judge') });
                    const change = applyLook(scene.before, readJudgedLookFrom(text))[0];
                    const look = change ? readLook(change.value) : scene.before;
                    answers.push({ scene: scene.name, look, pass: look?.weather === scene.want.weather && look.indoors === scene.want.indoors, raw: /"look"\s*:\s*\{[^}]*\}/.exec(text)?.[0] ?? 'no look' });
                } catch (error) {
                    answers.push({ scene: scene.name, look: null, pass: false, raw: `error: ${(error as Error).message.slice(0, 120)}` });
                }
            }
        }),
    );

    const lines = SCENES.map((scene) => {
        const rows = answers.filter((answer) => answer.scene === scene.name);
        const missed = rows.filter((row) => !row.pass).map((row) => `${inWords(row.look)} <- ${row.raw}`);
        const silent = rows.filter((row) => row.raw === 'no look').length;
        return `${scene.name}: ${rows.filter((row) => row.pass).length} of ${SAMPLES} (want ${inWords(scene.want)}${silent ? `; ${silent} gave no look` : ''})${missed.length ? `; missed: ${missed.join(' | ')}` : ''}`;
    });
    const report = [`# How the place looks: ${new Date().toISOString()}, ${JUDGE_MODEL.id} on NanoGPT, ${SAMPLES} samples a scene`, '', ...lines.map((line) => `- ${line}`), ''].join('\n');
    mkdirSync(DEFAULT_EVAL_DIR, { recursive: true });
    writeFileSync(path.join(DEFAULT_EVAL_DIR, `stage-weather-${new Date().toISOString().replace(/[:.]/g, '-')}.md`), report);
    console.log(report);
    expect(answers).toHaveLength(jobs.length);
}, 10 * 60_000);
