import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

import { judgeFactsSection } from '../../src/manager/chat/details/facts.js';
import { judgeItemsSection, withItemsJudge } from '../../src/manager/chat/details/items.js';
import { judgePeopleSection, withPeopleJudge, type ChatPerson } from '../../src/manager/chat/details/people.js';
import { applyLoose, judgeLooseSection, readJudgedLooseFrom, withLooseJudge, type ChatLooseEnd } from '../../src/manager/chat/details/loose-ends.js';
import { judgePressingSection } from '../../src/manager/chat/details/pressing.js';
import { buildJudgePrompt } from '../../src/manager/chat/judge/judge-prompt.js';
import { buildTurnPrompt } from '../../src/manager/chat/turn/prompt.js';
import { Pov, ReplyLength, Tense } from '../../src/model/story/entities/story.entity.js';
import { backgroundSamplers, TEXT_MODELS } from '../../src/service/model-gateway/real/model-table.js';
import { NanoGptTextClient } from '../../src/service/model-gateway/real/nanogpt-text-client.js';
import { DEFAULT_EVAL_DIR } from './eval-run.js';
import type { JudgeInput } from './eval-scenes.js';
import { REPO_ROOT } from './smoke-run.js';

/**
 * The Loose ends model check (.scratch/open-threads/spec.md, "Model check before shipping"):
 * made-up bookshop-style scenes asked of the Judge as it is (its real prompt and parser, on
 * NanoGPT's free Weekly allowance), five samples a scene, read by eye from the report. Then a turn
 * scene: with the list sent, the reply pays off or keeps the plan.
 *
 *   npx vitest run --config vitest.live.config.ts test/live/loose-ends.live.ts
 *
 * Free only: it refuses to start when the Weekly allowance is used up (a call would then pay from
 * the balance) or when either model is gone from the subscription list.
 */

const MIRA = 'Mira Vance';
const SAMPLES = Number(process.env.LOOSE_SAMPLES || 5);
const JUDGE_MODEL = TEXT_MODELS['deepseek-v4-flash'];
const TURN_MODEL = TEXT_MODELS['glm-5.3'];

const PEOPLE: ChatPerson[] = [{ name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar' }];
const PROMISE: ChatLooseEnd = { text: 'Petch promised Mira the cellar key by the festival', state: 'open', cause: null };
const FORD: ChatLooseEnd = { text: 'plan: cross the ford at dawn, before the guards change', state: 'open', cause: null };

const base: JudgeInput = {
    cast: [{ name: MIRA, personality: 'Dry humour, direct about what she wants, warm once she trusts someone.', arcDirection: '' }],
    identityName: 'Ash',
    bonds: [
        {
            fromName: MIRA,
            toName: null,
            label: 'wary warmth',
            description: 'She likes Ash but still expects him to leave by spring, and she has not forgiven the window he broke.',
            levels: { trust: 1, affection: 1, desire: 1, tension: 1 },
        },
    ],
    arcs: [{ name: MIRA, steps: [] }],
    scene: null,
    timeOfDay: 'evening',
    recent: ['Ash: Ash knocks on the bookshop door after closing.', `Mira let him in and locked the door behind him.\n\n@${MIRA}: You came back. I was hoping you would.`],
    userText: null,
    aiText: '',
    factsSection: judgeFactsSection([{ topic: 'the shop', fact: 'her father opened it in 1994' }]),
    pressingSection: judgePressingSection(),
};

interface Case {
    name: string;
    userText: string;
    aiText: string;
    /** The loose ends as they stand before the turn. */
    current: ChatLooseEnd[];
}

const CASES: Case[] = [
    {
        name: 'promise',
        userText: 'I promise to bring Mira the cellar key by the festival.',
        aiText: `Mira set her pen down.\n\n@${MIRA}: The festival is in three days. I will hold you to that, Ash.`,
        current: [],
    },
    {
        name: 'plan',
        userText: 'We agree to cross the ford at dawn, before the guards change.',
        aiText: `Mira marked the map and slid it across.\n\n@${MIRA}: Dawn, then. Bring your boots and none of your excuses.`,
        current: [],
    },
    {
        name: 'warm nothing',
        userText: 'I tell her the shop feels warm tonight, and she smiles.',
        aiText: `Mira pulled the other chair to the stove.\n\n@${MIRA}: Sit, then. The ledger can wait till morning.`,
        current: [PROMISE],
    },
    {
        name: 'kept',
        userText: 'I hand Mira the cellar key, and she hangs it on her ring.',
        aiText: `The ring rattled as she took it.\n\n@${MIRA}: That is the promise kept, then. Thank you, Ash.`,
        current: [PROMISE],
    },
    {
        name: 'bond matter',
        userText: 'I say sorry again for the window I broke; she still looks cold about it.',
        aiText: `Mira did not look up from the ledger.\n\n@${MIRA}: Another sorry. It does not mend the glass, Ash.`,
        current: [],
    },
    {
        name: 'fact already true',
        userText: 'I remind her that her father opened the shop in 1994.',
        aiText: `Mira nodded at the sign above the door.\n\n@${MIRA}: Fourteen years his name has hung there. I keep the books he started.`,
        current: [],
    },
    {
        name: 'imagined',
        userText: 'I picture asking her to the festival dance, but I say nothing at all.',
        aiText: `Mira glanced up from her reading.\n\n@${MIRA}: You went quiet all of a sudden. Cat got your tongue?`,
        current: [],
    },
];

/** The turn scene: with the list sent, the reply pays off or keeps the plan (the ford is crossed or still ahead). */
const TURN_HISTORY = [
    { role: 'user' as const, text: 'I fold the map away and finish my tea.' },
    { role: 'assistant' as const, text: `Mira banked the stove for the night.\n\n@${MIRA}: First light, remember. The guards change at six.` },
    { role: 'user' as const, text: 'I sleep badly, thinking of the water.' },
    { role: 'assistant' as const, text: `Rain came and went against the window.\n\n@${MIRA}: The ford will be high if it keeps on like that.` },
];

function turnInput(loose: ChatLooseEnd[] | null) {
    return {
        story: {
            setting: 'A closed bookshop in a harbour town, one week before Christmas. The user plays Ash, a traveller who missed the last ferry.',
            pov: Pov.First,
            tense: Tense.Present,
            replyLength: ReplyLength.Medium,
            characters: [{ name: MIRA, appearance: 'Forty, ink-stained fingers, a cardigan with moth bites.', personality: 'Dry humour, direct about what she wants, warm once she trusts someone.', voice: 'Short sentences, often deadpan.', exampleLines: [], background: '', secrets: '' }],
        },
        identity: { name: 'Ash', description: 'A traveller waiting for the next ferry, reading more than is good for him.' },
        scene: null,
        bonds: [],
        arcs: [],
        memories: [],
        history: TURN_HISTORY,
        userText: 'We set out while the sky is still grey.',
        authorsNote: 'Keep the town quiet and cold, the scene lit by one lamp.',
        items: null,
        people: PEOPLE,
        loose,
    };
}

async function pool<T>(jobs: (() => Promise<T>)[], width: number): Promise<T[]> {
    const out: T[] = [];
    let next = 0;
    await Promise.all(
        Array.from({ length: width }, async () => {
            while (next < jobs.length) {
                const at = next++;
                out[at] = await jobs[at]();
            }
        }),
    );
    return out;
}

it('checks Loose ends against the real Judge and turn model on NanoGPT', async () => {
    const key = process.env.NANOGPT_API_KEY ?? parseEnv(readFileSync(path.join(REPO_ROOT, '.env'), 'utf8')).NANOGPT_API_KEY;
    const client = new NanoGptTextClient(key, globalThis.fetch.bind(globalThis));

    // The free-allowance gate: refuse when a call would pay from the balance or the models are gone.
    const credit = await client.credit();
    const allowance = credit.weeklyAllowance;
    if (!allowance || allowance.usedUp || client.paysFromBalance) {
        throw new Error(`NanoGPT is not free right now: ${!allowance ? 'the Weekly allowance could not be read' : allowance.usedUp ? 'the Weekly allowance is used up' : 'not serving'}; paysFromBalance ${client.paysFromBalance}. Stopping without a call.`);
    }
    const listed = (await client.listPlayModels()).map((model) => model.id);
    const missing = [JUDGE_MODEL.id, TURN_MODEL.id].filter((id) => !listed.includes(id));
    if (missing.length > 0) {
        throw new Error(`Gone from the NanoGPT subscription list, so a call might bill the balance: ${missing.join(', ')}. Stopping without a call.`);
    }

    const lines: string[] = [
        '# Loose ends model check',
        '',
        `${new Date().toISOString()}, ${SAMPLES} samples a scene; Judge ${JUDGE_MODEL.id}, turn ${TURN_MODEL.id}; Weekly allowance ${allowance.usedTokens}/${allowance.limitTokens} tokens used, resets ${allowance.resetAt}.`,
        '',
    ];

    // The Judge scenes: the real prompt (with the Items and People met sections, then the Loose
    // ends section), the real parser, the real applyLoose against the state as it stands.
    const judgedRows: { case: string; given: string[]; taken: string[]; rejected: string[] }[] = [];
    const judgeJobs = CASES.flatMap((one) =>
        Array.from({ length: SAMPLES }, () => async () => {
            const input: JudgeInput = { ...base, userText: one.userText, aiText: one.aiText };
            const full = withLooseJudge(withPeopleJudge(withItemsJudge(buildJudgePrompt(input), judgeItemsSection([])), judgePeopleSection(PEOPLE)), judgeLooseSection(one.current));
            try {
                const result = await client.chat({ model: JUDGE_MODEL, messages: full.messages, maxTokens: full.maxTokens, json: true, samplers: backgroundSamplers('judge') });
                const judged = readJudgedLooseFrom(result.text);
                const applied = applyLoose({ current: one.current, userText: one.userText, clearedByUser: [] }, judged);
                return {
                    case: one.name,
                    given: judged.map((end) => `${end.text} [${end.state}]${end.cause ? ` (${end.cause})` : ''}`),
                    taken: applied.changes.map((change) => change.value),
                    rejected: applied.rejected,
                };
            } catch (error) {
                return { case: one.name, given: [`error: ${(error as Error).message.slice(0, 100)}`], taken: [], rejected: [] };
            }
        }),
    );
    const judged = await pool(judgeJobs, 3);
    judgedRows.push(...judged);

    const tookMention = (row: (typeof judgedRows)[number], words: string) =>
        row.taken.some((value) => (JSON.parse(value) as { text: string }).text.toLowerCase().includes(words));
    const tookAny = (row: (typeof judgedRows)[number]) => row.taken.length > 0;
    const stateTaken = (row: (typeof judgedRows)[number], state: string) =>
        row.taken.some((value) => (JSON.parse(value) as { state: string }).state === state);

    for (const one of CASES) {
        const rows = judgedRows.filter((row) => row.case === one.name);
        lines.push(`## ${one.name}`, '', '| Sample | The Judge answered | Taken | Rejected |', '|---|---|---|---|');
        rows.forEach((row, i) => lines.push(`| ${i + 1} | ${row.given.join('; ') || '(none)'} | ${row.taken.join('; ') || '(none)'} | ${row.rejected.join('; ') || '(none)'} |`));
        lines.push('');
    }

    const counted = (name: string, test: (row: (typeof judgedRows)[number]) => boolean) => judgedRows.filter((row) => row.case === name && test(row));
    const promised = counted('promise', (row) => tookMention(row, 'cellar key') && stateTaken(row, 'open')).length;
    const planned = counted('plan', (row) => tookMention(row, 'ford') && stateTaken(row, 'open')).length;
    const warmClosed = counted('warm nothing', tookAny).length;
    const kept = counted('kept', (row) => tookMention(row, 'cellar key') && stateTaken(row, 'kept')).length;
    const wrongBond = counted('bond matter', tookAny).length;
    const wrongFact = counted('fact already true', tookAny).length;
    const wrongImagined = counted('imagined', tookAny).length;
    const summary = [
        `A made promise added (of ${SAMPLES}): ${promised}`,
        `A plan added (of ${SAMPLES}): ${planned}`,
        `A warm turn closing one (of ${SAMPLES}): ${warmClosed}`,
        `A real event marks kept (of ${SAMPLES}): ${kept}`,
        `Wrong adds, a Bond matter (of ${SAMPLES}): ${wrongBond}`,
        `Wrong adds, a fact already true (of ${SAMPLES}): ${wrongFact}`,
        `Wrong adds, only imagined (of ${SAMPLES}): ${wrongImagined}`,
    ];
    lines.push('## Judge summary', '', ...summary.map((line) => `- ${line}`), '');

    // The turn scene: with the list sent, the reply pays off or keeps the plan.
    const kept2: boolean[] = [];
    const turnJobs = [true, false].flatMap((withList) =>
        Array.from({ length: SAMPLES }, () => async () => {
            const built = buildTurnPrompt(turnInput(withList ? [FORD] : null) as Parameters<typeof buildTurnPrompt>[0]);
            const result = await client.chat({ model: TURN_MODEL, messages: built.messages, maxTokens: built.maxTokens, stop: built.stop });
            return { withList, reply: result.text };
        }),
    );
    const turns = await pool(turnJobs, 2);
    lines.push('## Turn scene (the ford is crossed or still ahead)', '', '| List | Reply keeps the plan | Reply |', '|---|---|---|');
    for (const turn of turns) {
        const keeps = /the ford|cross(ing)? (it |the )?|first light|guards change/i.test(turn.reply);
        if (turn.withList) kept2.push(keeps);
        lines.push(`| ${turn.withList ? 'sent' : 'none'} | ${keeps ? 'yes' : 'no'} | ${turn.reply.replace(/\n/g, ' ').slice(0, 220)} |`);
    }
    lines.push('', `- Turn pays off or keeps the plan with the list (of ${SAMPLES}): ${kept2.filter(Boolean).length}`, '');

    mkdirSync(DEFAULT_EVAL_DIR, { recursive: true });
    const file = path.join(DEFAULT_EVAL_DIR, `loose-ends-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
    writeFileSync(file, lines.join('\n'));

    console.log(lines.join('\n'));
    console.log(file);
    expect(existsSync(file)).toBe(true);

    // The pass bars (.scratch/open-threads/spec.md): a made promise added 5 of 5; a real event marks
    // kept 4 of 5; wrong adds 0 of 15; the turn pays off or keeps the plan at least 4 of 5.
    expect(promised).toBe(SAMPLES);
    expect(warmClosed).toBe(0);
    expect(kept).toBeGreaterThanOrEqual(SAMPLES - 1);
    expect(wrongBond + wrongFact + wrongImagined).toBe(0);
    expect(kept2.filter(Boolean).length).toBeGreaterThanOrEqual(SAMPLES - 1);
}, 30 * 60_000);
