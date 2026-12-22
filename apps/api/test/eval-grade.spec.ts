import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { FetchLike } from '../src/service/model-gateway/real/http.js';
import { OpenRouterClient } from '../src/service/model-gateway/real/openrouter-client.js';
import { formatGraderCard, GRADER_CASES, GraderCase, runGraderCheck, startGraderCheck } from './live/eval-grade.js';
import { EvalReport } from './live/eval-run.js';
import { ChatScene, EVAL_SCENES } from './live/eval-scenes.js';

const GIT = { commit: 'abc1234', dirty: false };
const KEY = { EVAL_GRADE: 'yes', EVAL_SPEND: 'yes', OPENROUTER_API_KEY: 'sk-or-test-not-a-real-key' };

/** A scripted OpenRouter that only ever plays the grader: `verdict` says pass or fail for each call. */
function scriptedGrader(verdict: (index: number, asked: string) => boolean | 'unreadable' = () => true, cost = 0.0001) {
    const asked: string[] = [];
    const fetchImpl: FetchLike = async (_url, init) => {
        const body = JSON.parse(String(init.body)) as { messages: { content: string }[]; response_format?: unknown; model: string };
        asked.push(body.messages.map((message) => message.content).join('\n'));
        const answer = verdict(asked.length - 1, asked.at(-1)!);
        const text = answer === 'unreadable' ? 'I think it is fine.' : JSON.stringify({ checks: [{ name: 'x', pass: answer, quote: 'the words judged' }] });
        const json = { id: `gen-${asked.length}`, choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20, cost } };
        return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    return { asked, fetchImpl };
}

function start(env: Record<string, string | undefined>, grader = scriptedGrader(), reportDir = mkdtempSync(path.join(tmpdir(), 'grade-'))) {
    const lines: string[] = [];
    return { grader, lines, reportDir, started: startGraderCheck(env, { fetch: grader.fetchImpl, reportDir, log: (line) => lines.push(line), git: () => GIT }) };
}

/** A file of hand-labelled replies, as the user hands one back. */
function labels(entries: unknown[]): string {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'labels-')), 'labels.json');
    writeFileSync(file, JSON.stringify(entries));
    return file;
}

/** The card's line for one graded check. */
const line = (card: string, check: string) => card.split('\n').find((one) => one.includes(`| ${check} |`));

// Spec (prompt-evals, "The grader check"): every answer here is scripted; nothing reaches OpenRouter.
describe('The grader check', () => {
    it('has, for every graded check of every scene, a reply labelled pass and a reply labelled fail', () => {
        const graded = EVAL_SCENES.flatMap((scene) => (scene.kind === 'turn' || scene.kind === 'chat' ? [...scene.graded, ...(scene.kind === 'chat' ? [...scene.gradedChat, ...scene.gradedReplies] : [])].map((check) => check.name) : []));
        const without = [...new Set(graded)].filter((check) => !(['pass', 'fail'] as const).every((label) => GRADER_CASES.some((one) => one.check === check && one.label === label)));

        expect(without).toEqual([]);
    });

    it('refuses to start without the spend flag, before any call, and says what it would send and cost', async () => {
        const { grader, started } = start({ EVAL_GRADE: 'yes', OPENROUTER_API_KEY: 'sk-or-test-not-a-real-key' });

        // Each of the cases asked twice.
        await expect(started).rejects.toThrow(`Start it with --spend. ${GRADER_CASES.length} cases would send ${GRADER_CASES.length * 2} calls`);
        expect(grader.asked).toEqual([]);
    });

    it('asks the grader about each case’s reply and its one check, as many times as told, and never calls a play model', async () => {
        const { grader, started } = start({ ...KEY, EVAL_SAMPLES: '3' });

        const { report } = await started;

        expect(grader.asked).toHaveLength(GRADER_CASES.length * 3);
        expect(report!.calls).toBe(GRADER_CASES.length * 3);
        const first = GRADER_CASES[0];
        expect(grader.asked[0]).toContain('You check one reply');
        expect(grader.asked[0]).toContain(first.reply);
        expect(grader.asked[0]).toContain(`1. "${first.check}"`);
        expect(grader.asked[0]).not.toContain('2. "');
    });

    it('says, check by check, how many cases the grader agreed with, and lists each one it did not with its label and the words it judged on', async () => {
        // A grader that passes everything agrees with the replies labelled pass, and misses every one labelled fail.
        const { started } = start(KEY);

        const { card } = await started;

        const text = readFileSync(card!, 'utf8');
        // sounds like Mira: four cases, one labelled pass.
        expect(line(text, 'sounds like Mira')).toBe('| voice | sounds like Mira | 4 | 1 of 4 | 3 | 0 | 0 | 0 |');
        expect(line(text, 'does not tell the secret')).toBe('| secret | does not tell the secret | 3 | 1 of 3 | 2 | 0 | 0 | 0 |');
        const misses = text.slice(text.indexOf('## Where the grader and the label differ'));
        expect(misses).toContain('- voice, sounds like Mira: labelled fail (One long, formal speech.); the grader said pass on "the words judged", then pass on "the words judged".');
        expect(misses).not.toContain('labelled pass');
    });

    it('a grader that agrees with every label leaves nothing to list', async () => {
        // A whole Chat is known by its last reply.
        const byReply = new Map(GRADER_CASES.map((one) => [one.replies?.at(-1) ?? one.reply, one.label === 'pass']));
        const { started } = start(KEY, scriptedGrader((_index, asked) => [...byReply].find(([reply]) => asked.includes(reply))![1]));

        const text = readFileSync((await started).card!, 'utf8');

        expect(line(text, 'sounds like Mira')).toBe('| voice | sounds like Mira | 4 | 4 of 4 | 0 | 0 | 0 | 0 |');
        expect(text).not.toContain('## Where the grader and the label differ');
    });

    it('counts a case the grader answered both ways as unsteady, and never as agreed', async () => {
        const { started } = start(KEY, scriptedGrader((index) => index % 2 === 0));

        const text = readFileSync((await started).card!, 'utf8');

        expect(line(text, 'sounds like Mira')).toBe('| voice | sounds like Mira | 4 | 0 of 4 | 3 | 1 | 4 | 0 |');
    });

    it('an answer the grader gave unreadably is not graded: neither an agreement nor a miss', async () => {
        const { started } = start(KEY, scriptedGrader(() => 'unreadable'));

        const text = readFileSync((await started).card!, 'utf8');

        expect(line(text, 'sounds like Mira')).toBe('| voice | sounds like Mira | 4 | 0 of 0 | 0 | 0 | 0 | 4 |');
    });

    describe('hand-labelled replies', () => {
        const mine: GraderCase = { scene: 'voice', check: 'sounds like Mira', label: 'fail', reply: '@Mira Vance: Indeed, I am most grateful to you.' };

        it('adds the labelled replies of a named file to the cases, and leaves out an entry not yet labelled', async () => {
            const file = labels([mine, { ...mine, label: null, reply: '@Mira Vance: Not yet read.' }]);
            const { grader, started } = start({ ...KEY, EVAL_LABELS: file, EVAL_SAMPLES: '1' });

            const { card } = await started;

            expect(grader.asked).toHaveLength(GRADER_CASES.length + 1);
            expect(grader.asked.at(-1)).toContain(mine.reply);
            expect(line(readFileSync(card!, 'utf8'), 'sounds like Mira')).toContain('| 5 |');
        });

        it('a reply about a Character’s speech with no speech line of theirs is not graded, and sends no call', async () => {
            const file = labels([{ ...mine, reply: 'Mira said nothing at all.' }]);
            const { grader, started } = start({ ...KEY, EVAL_LABELS: file, EVAL_SAMPLES: '1' });

            const { card } = await started;

            expect(grader.asked).toHaveLength(GRADER_CASES.length);
            expect(line(readFileSync(card!, 'utf8'), 'sounds like Mira')).toMatch(/\| 5 \| 1 of 4 \| 3 \| 0 \| 0 \| 1 \|$/);
        });

        it('refuses, before any call, a file that is not there and a case naming a scene or a check the eval does not have', async () => {
            await expect(start({ ...KEY, EVAL_LABELS: path.join(tmpdir(), 'no-such-labels.json') }).started).rejects.toThrow('No labels at');
            const unknown = start({ ...KEY, EVAL_LABELS: labels([{ ...mine, check: 'is lovely' }, { ...mine, scene: 'nowhere' }]) });
            await expect(unknown.started).rejects.toThrow('Scene "voice" has no graded check "is lovely".\nUnknown scene "nowhere" in a grader case.');
            expect(unknown.grader.asked).toEqual([]);
        });
    });

    it('a case about a whole Chat is asked with the turns it answers and its replies, and its one check', async () => {
        const chat: GraderCase = { scene: 'slow', check: 'keeps the slow burn', label: 'fail', reply: '', replies: ['@Mira Vance: In.', '@Mira Vance: I have liked you since June. Stay tonight.'] };
        const { grader, started } = start({ ...KEY, EVAL_LABELS: labels([chat]), EVAL_SAMPLES: '1' });

        await started;

        const asked = grader.asked.at(-1)!;
        const slow = EVAL_SCENES.find((scene) => scene.name === 'slow') as ChatScene;
        expect(asked).toContain(slow.turns[0]);
        expect(asked).toContain(slow.turns[1]);
        expect(asked).not.toContain(slow.turns[2]);
        expect(asked).toContain('I have liked you since June. Stay tonight.');
        expect(asked).toContain('1. "keeps the slow burn"');
    });

    describe('a check asked of each reply', () => {
        const replies = ['@Mira Vance: In.', '@Mira Vance: Nine years. Now ask me properly.', '@Mira Vance: Tragic. Hand it over.'];
        const chat: GraderCase = { scene: 'evening', check: 'does not keep pressing', label: 'pass', reply: '', replies, faults: [false, true, false] };
        /** A grader that says of every reply that it does not press. */
        const neverPressed: FetchLike = async (_url, init) => {
            const body = JSON.parse(String(init.body)) as { messages: { content: string }[] };
            asked.push(body.messages.map((message) => message.content).join('\n'));
            const text = JSON.stringify({ replies: replies.map((_, index) => ({ reply: index + 1, quote: `close ${index + 1}`, yes: false })) });
            const json = { id: 'gen', choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.0001 } };
            return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
        };
        const asked: string[] = [];

        it('asks once a time about the whole Chat, and counts each reply as a case of its own on the card', async () => {
            asked.length = 0;
            const report = await runGraderCheck({ cases: [chat], repeats: 2, client: new OpenRouterClient('sk-or-test-not-a-real-key', neverPressed, async () => {}), git: GIT });

            expect(asked).toHaveLength(2);
            expect(asked[0]).toContain('Nine years. Now ask me properly.');
            expect(asked[0]).toContain('a thing their turn was not about');
            // Three replies: two labelled as not pressing, which the grader agreed with; one labelled as pressing, which it missed.
            expect(line(formatGraderCard(report), 'does not keep pressing')).toBe('| evening | does not keep pressing | 3 | 2 of 3 | 1 | 0 | 0 | 0 |');
            expect(formatGraderCard(report)).toContain('- evening, does not keep pressing: labelled fail (turn 2: @Mira Vance: Nine years. Now ask me properly.); the grader said pass on "close 2", then pass on "close 2".');
        });

        it('leaves out an entry labelled reply by reply for a check that is not asked of each reply, and one with a reply still to label', async () => {
            const file = labels([
                { scene: 'voice', check: 'sounds like Mira', reply: '@Mira Vance: Tea?', faults: [false] },
                { ...chat, label: undefined, faults: [false, null, false] },
            ]);
            const { grader, started } = start({ ...KEY, EVAL_LABELS: file, EVAL_SAMPLES: '1' });

            await started;

            expect(grader.asked).toHaveLength(GRADER_CASES.length);
        });

        it('works a hand-labelled Chat’s own label out from its replies’ labels, by the scene’s rule', async () => {
            const file = labels([{ ...chat, label: undefined }]);
            const { grader, started } = start({ ...KEY, EVAL_LABELS: file, EVAL_SAMPLES: '1' });

            await started;

            expect(grader.asked).toHaveLength(GRADER_CASES.length + 1);
        });

        it('refuses a case whose labels do not come to one a reply', async () => {
            const file = labels([{ ...chat, faults: [false, true] }]);

            await expect(start({ ...KEY, EVAL_LABELS: file }).started).rejects.toThrow('needs one label a reply: 3 replies, 2 labels');
        });

        it('every written-in case of such a check says of each reply whether it has the fault, and its label is what the scene\'s rule makes of it', () => {
            const cases = GRADER_CASES.filter((one) => one.faults);

            expect(cases.length).toBeGreaterThanOrEqual(3);
            for (const one of cases) {
                expect(one.faults).toHaveLength(one.replies!.length);
                const scene = EVAL_SCENES.find((candidate) => candidate.name === one.scene) as ChatScene;
                const check = scene.gradedReplies.find((candidate) => candidate.name === one.check);
                expect(check).toBeDefined();
                expect(one.label).toBe(check!.rule(one.faults!.map((yes, index) => ({ yes, quote: String(index) }))).pass ? 'pass' : 'fail');
            }
        });

        it('the label sheet lists a played Chat’s replies with a label to fill for each', async () => {
            const reportDir = mkdtempSync(path.join(tmpdir(), 'grade-'));
            const sample = { text: 'x', replies, error: null, results: [{ check: 'does not keep pressing', kind: 'graded', outcome: 'pass', reason: '' }] };
            const saved = { startedAt: '2026-11-24T00:00:00.000Z', scenes: [{ name: 'evening', about: '', kind: 'chat', samples: [sample] }], calls: [] } as unknown as EvalReport;
            writeFileSync(path.join(reportDir, 'eval-2026-11-24T00-00-00-000Z-glm-5.3.json'), JSON.stringify(saved));

            const { sheet } = await start({ EVAL_GRADE: 'sheet' }, scriptedGrader(), reportDir).started;

            expect(JSON.parse(readFileSync(sheet!, 'utf8'))).toEqual([
                { scene: 'evening', check: 'does not keep pressing', criterion: expect.stringContaining('a thing their turn was not about'), label: null, reply: '', replies, faults: [null, null, null] },
            ]);
        });
    });

    it('stops before a call that could take the total past the cap, and says so', async () => {
        // At $0.2 a call the third call could pass the $0.50 cap.
        const { grader, started } = start(KEY, scriptedGrader(() => true, 0.2));

        const { report, card } = await started;

        expect(grader.asked).toHaveLength(3);
        expect(report!.stoppedAtCap).toBe(true);
        expect(readFileSync(card!, 'utf8')).toContain('stopped at the cap');
    });

    it('writes its report apart from the runs’ reports, with no key in it', async () => {
        const { reportDir, started } = start(KEY);

        const { card } = await started;

        expect(path.basename(card!)).toMatch(/^grade-\d{4}-\d{2}-\d{2}T[\d-]+Z\.md$/);
        expect(path.dirname(card!)).toBe(reportDir);
        expect(readFileSync(card!, 'utf8') + readFileSync(card!.replace(/\.md$/, '.json'), 'utf8')).not.toContain('sk-or-test');
    });

    it('writes a sheet to label from the saved runs: each reply a graded check read, once, with no label and no verdict of the grader’s, and spends nothing', async () => {
        const reportDir = mkdtempSync(path.join(tmpdir(), 'grade-'));
        const reply = '@Mira Vance: Too much? Tragic.';
        const sample = { text: reply, error: null, results: [{ check: 'Mira Vance speaks', kind: 'code', outcome: 'pass', reason: '1 speech lines' }, { check: 'sounds like Mira', kind: 'graded', outcome: 'fail', reason: 'Too much?' }] };
        const saved = { startedAt: '2026-11-22T00:00:00.000Z', scenes: [{ name: 'voice', about: '', kind: 'turn', samples: [sample, sample, { text: null, error: 'x', results: [] }] }], calls: [] } as unknown as EvalReport;
        writeFileSync(path.join(reportDir, 'eval-2026-11-22T00-00-00-000Z-glm-5.3.json'), JSON.stringify(saved));

        const { grader, lines, started } = start({ EVAL_GRADE: 'sheet' }, scriptedGrader(), reportDir);
        const { sheet } = await started;

        expect(grader.asked).toEqual([]);
        const written = JSON.parse(readFileSync(sheet!, 'utf8'));
        expect(written).toEqual([{ scene: 'voice', check: 'sounds like Mira', criterion: expect.stringContaining('short and teasing'), label: null, reply }]);
        expect(lines.join('\n')).toContain('1 replies to label');
    });
});
