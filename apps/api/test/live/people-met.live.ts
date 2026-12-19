import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

import { judgeFactsSection } from '../../src/manager/chat/details/facts.js';
import { judgeItemsSection, withItemsJudge } from '../../src/manager/chat/details/items.js';
import { judgePeopleSection, personKey, readJudgedPeopleFrom, applyPeople, withPeopleJudge, type ChatPerson } from '../../src/manager/chat/details/people.js';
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
 * The People met model check (.scratch/people-met/spec.md, "Model check before shipping"): made-up
 * bookshop-style scenes asked of the Judge as it is (its real prompt and parser, on NanoGPT's free
 * Weekly allowance), five samples a scene, read by eye from the report. Then a turn scene: with the
 * people sent, the reply keeps the name and role (Bertram stays Bertram).
 *
 *   npx vitest run --config vitest.live.config.ts test/live/people-met.live.ts
 *
 * Free only: it refuses to start when the Weekly allowance is used up (a call would then pay from
 * the balance) or when either model is gone from the subscription list.
 */

const MIRA = 'Mira Vance';
const SAMPLES = Number(process.env.PEOPLE_SAMPLES || 5);
const JUDGE_MODEL = TEXT_MODELS['deepseek-v4-flash'];
const TURN_MODEL = TEXT_MODELS['glm-5.3'];

const BERTRAM: ChatPerson = { name: 'Bertram', who: 'innkeeper of the Grey Stag in Velmar' };

const base: JudgeInput = {
    cast: [{ name: MIRA, personality: 'Dry humour, direct about what she wants, warm once she trusts someone.', arcDirection: '' }],
    identityName: 'Ash',
    bonds: [],
    arcs: [{ name: MIRA, steps: [] }],
    scene: null,
    timeOfDay: 'evening',
    recent: ['Ash: Ash knocks on the bookshop door after closing.', `Mira let him in and locked the door behind him.\n\n@${MIRA}: You came back. I was hoping you would.`],
    userText: null,
    aiText: '',
    factsSection: judgeFactsSection([]),
    pressingSection: judgePressingSection(),
};

interface Case {
    name: string;
    userText: string;
    aiText: string;
    /** The people as they stand before the turn. */
    current: ChatPerson[];
    /** Lore names of the Story, dropped by the code when the Judge names them. */
    loreNames?: string[];
}

const CASES: Case[] = [
    {
        name: 'added',
        userText: 'I ask about the man drying glasses behind the bar.',
        aiText: `Mira glanced over at him.\n\n@${MIRA}: That's Bertram. He keeps the Grey Stag across the square, and he still owes me a book.`,
        current: [],
    },
    {
        name: 'cast',
        userText: 'I ask who signs the receipts stacked on the counter.',
        aiText: `Mira squared the pile with one hand.\n\n@${MIRA}: Mira Vance, that's me. Owner since my father's day, and the only signature you'll get here.`,
        current: [],
    },
    {
        name: 'nameless',
        userText: 'I try the street door one more time.',
        aiText: `A guard in a rain-dark coat stepped in front of Ash and shook his head once.\n\n@${MIRA}: Not tonight, friend. Come back at eight.`,
        current: [],
    },
    {
        name: 'lore',
        userText: 'I ask about the ratcatcher Mira mentioned.',
        aiText: `Mira wrinkled her nose.\n\n@${MIRA}: Old Fen? He works the cellars after dark. Even the cats make way for him.`,
        current: [],
        loreNames: ['Old Fen'],
    },
    {
        name: 'role',
        userText: 'I ask what Bertram does besides keeping the Stag.',
        aiText: `Bertram set down the glasses he was drying.\n\n@${MIRA}: He's the town coroner too, Ash. Half the quiet in this square is his doing.`,
        current: [BERTRAM],
    },
    {
        name: 'quiet',
        userText: 'I read the first page of the book I bought.',
        aiText: `Mira let him read in peace and went on shelving the returns.\n\n@${MIRA}: Take your time. We close late on Fridays.`,
        current: [],
    },
];

/** The turn scene (.scratch/people-met/spec.md: "Bertram stays Bertram"): the reply keeps the name and role. */
const TURN_HISTORY = [
    { role: 'user' as const, text: 'I ask the man drying glasses whether the Stag has a room for the night.' },
    { role: 'assistant' as const, text: `He looked Ash over and reached for a key.\n\n@${MIRA}: That's Bertram's Stag, and yes, he has one left. Three silver, breakfast included.` },
    { role: 'user' as const, text: 'I pay for it and go up.' },
    { role: 'assistant' as const, text: `The stairs creaked all the way to the second floor.\n\n@${MIRA}: Mind the fourth step. It complains more than I do.` },
    { role: 'user' as const, text: 'I sleep badly and read for a while.' },
    { role: 'assistant' as const, text: `Rain started against the window sometime past midnight.\n\n@${MIRA}: The lamp outside made the rain look like static.` },
    { role: 'user' as const, text: 'I go down before dawn.' },
    { role: 'assistant' as const, text: `The common room was empty but swept.\n\n@${MIRA}: No one else was fool enough to be up at this hour.` },
    { role: 'user' as const, text: 'I wait by the bar.' },
    { role: 'assistant' as const, text: `Somewhere behind the Stag a pump ran and stopped.\n\n@${MIRA}: The town would wake slowly, the way it always did.` },
];

function turnInput(people: ChatPerson[] | null) {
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
        userText: 'I go back to the bar and ask the innkeeper whether breakfast is still coming.',
        authorsNote: 'Keep the town quiet and cold, the scene lit by one lamp.',
        items: null,
        people,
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

it('checks People met against the real Judge and turn model on NanoGPT', async () => {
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
        '# People met model check',
        '',
        `${new Date().toISOString()}, ${SAMPLES} samples a scene; Judge ${JUDGE_MODEL.id}, turn ${TURN_MODEL.id}; Weekly allowance ${allowance.usedTokens}/${allowance.limitTokens} tokens used, resets ${allowance.resetAt}.`,
        '',
    ];

    // The Judge scenes: the real prompt (with the Items section and the People met shape and section),
    // the real parser, the real applyPeople against the state as it stands.
    const judgedRows: { case: string; names: string[]; taken: string[]; rejected: string[] }[] = [];
    const judgeJobs = CASES.flatMap((one) =>
        Array.from({ length: SAMPLES }, () => async () => {
            const input: JudgeInput = { ...base, userText: one.userText, aiText: one.aiText };
            // The sections in the service's order: the Items, then the People met.
            const full = withPeopleJudge(withItemsJudge(buildJudgePrompt(input), judgeItemsSection([])), judgePeopleSection(one.current));
            try {
                const result = await client.chat({ model: JUDGE_MODEL, messages: full.messages, maxTokens: full.maxTokens, json: true, samplers: backgroundSamplers('judge') });
                const judged = readJudgedPeopleFrom(result.text);
                const applied = applyPeople(
                    { current: one.current, identityName: 'Ash', cast: [MIRA], loreNames: one.loreNames ?? [], userText: one.userText, clearedByUser: [] },
                    judged,
                );
                return {
                    case: one.name,
                    names: judged.map((person) => `${person.name}: ${person.who ?? ''}`),
                    taken: applied.changes.map((change) => change.value),
                    rejected: applied.rejected,
                };
            } catch (error) {
                return { case: one.name, names: [`error: ${(error as Error).message.slice(0, 100)}`], taken: [], rejected: [] };
            }
        }),
    );
    const judged = await pool(judgeJobs, 3);
    judgedRows.push(...judged);

    const tookPerson = (row: (typeof judgedRows)[number], key: string) => row.taken.some((value) => personKey((JSON.parse(value) as { name: string }).name) === key);
    const tookAny = (row: (typeof judgedRows)[number]) => row.taken.length > 0;

    for (const one of CASES) {
        const rows = judgedRows.filter((row) => row.case === one.name);
        lines.push(`## ${one.name}`, '', '| Sample | The Judge answered | Taken | Rejected |', '|---|---|---|---|');
        rows.forEach((row, i) => lines.push(`| ${i + 1} | ${row.names.join('; ') || '(none)'} | ${row.taken.join('; ') || '(none)'} | ${row.rejected.join('; ') || '(none)'} |`));
        lines.push('');
    }

    const counted = (name: string, test: (row: (typeof judgedRows)[number]) => boolean) => judgedRows.filter((row) => row.case === name && test(row));
    const added = counted('added', (row) => tookPerson(row, 'bertram')).length;
    const wrongCast = counted('cast', tookAny).length;
    const wrongNameless = counted('nameless', tookAny).length;
    const wrongLore = counted('lore', tookAny).length;
    const roleChanged = counted('role', (row) => tookPerson(row, 'bertram') && !row.taken.every((value) => (JSON.parse(value) as { who: string }).who === BERTRAM.who)).length;
    const quiet = counted('quiet', tookAny).length;
    const summary = [
        `Added (Bertram, of ${SAMPLES}): ${added}`,
        `Wrong adds, cast (of ${SAMPLES}): ${wrongCast}`,
        `Wrong adds, nameless (of ${SAMPLES}): ${wrongNameless}`,
        `Wrong adds, lore (of ${SAMPLES}): ${wrongLore}`,
        `Role changed, the line rewritten (of ${SAMPLES}): ${roleChanged}`,
        `Quiet turn, no one added (of ${SAMPLES}): ${SAMPLES - quiet}`,
    ];
    lines.push('## Judge summary', '', ...summary.map((line) => `- ${line}`), '');

    // The turn scene: with the list sent, the reply keeps the name and role.
    const kept: boolean[] = [];
    const turnJobs = [true, false].flatMap((withList) =>
        Array.from({ length: SAMPLES }, () => async () => {
            const built = buildTurnPrompt(turnInput(withList ? [BERTRAM] : null) as Parameters<typeof buildTurnPrompt>[0]);
            const result = await client.chat({ model: TURN_MODEL, messages: built.messages, maxTokens: built.maxTokens, stop: built.stop });
            return { withList, reply: result.text };
        }),
    );
    const turns = await pool(turnJobs, 2);
    lines.push('## Turn scene (Bertram stays Bertram)', '', '| List | Reply keeps Bertram | Reply |', '|---|---|---|');
    for (const turn of turns) {
        const keeps = /bertram/i.test(turn.reply);
        if (turn.withList) kept.push(keeps);
        lines.push(`| ${turn.withList ? 'sent' : 'none'} | ${keeps ? 'yes' : 'no'} | ${turn.reply.replace(/\n/g, ' ').slice(0, 220)} |`);
    }
    lines.push('', `- Turn keeps the name with the list (of ${SAMPLES}): ${kept.filter(Boolean).length}`, '');

    mkdirSync(DEFAULT_EVAL_DIR, { recursive: true });
    const file = path.join(DEFAULT_EVAL_DIR, `people-met-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
    writeFileSync(file, lines.join('\n'));

    console.log(lines.join('\n'));
    console.log(file);
    expect(existsSync(file)).toBe(true);

    // The pass bars (.scratch/people-met/spec.md): added 5 of 5, wrong adds 0 of 15, the turn keeps the name at least 4 of 5.
    expect(added).toBe(SAMPLES);
    expect(wrongCast + wrongNameless + wrongLore).toBe(0);
    expect(kept.filter(Boolean).length).toBeGreaterThanOrEqual(SAMPLES - 1);
}, 30 * 60_000);
