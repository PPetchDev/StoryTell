import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { buildJudgePrompt, parseJudgement } from '../../src/manager/chat/judge/judge-prompt.js';
import { BOND_STRETCH_ASKS, buildBondStretchPrompt, parseBondStretch, voteBondStretch } from '../../src/manager/chat/bond-stretch/bond-stretch.js';
import { buildExtractionPrompt, parseExtraction } from '../../src/manager/chat/memory/memory-prompt.js';
import { buildMeanwhilePrompt, readMeanwhile } from '../../src/manager/chat/meanwhile/meanwhile.js';
import { buildReplyCheckPrompt, readReplyCheck, ReplyFault, rewriteMessages } from '../../src/manager/chat/thoughts/reply-check.js';
import { buildSceneNotePrompt, readSceneNote } from '../../src/manager/chat/thoughts/scene-note.js';
import { buildThoughtPrompt, readThought } from '../../src/manager/chat/thoughts/thoughts.js';
import { estimateTokens } from '../../src/manager/chat/turn/prompt-tokens.js';
import { buildTurnPrompt } from '../../src/manager/chat/turn/prompt.js';
import { parseReply, ParsedReply } from '../../src/manager/chat/turn/reply-parser.js';
import { BACKGROUND_MODEL, PLAY_MODEL_CATALOGUE, PLAY_MODELS, PlayModel, PromptMessage, SamplerValues } from '../../src/service/model-gateway/model-gateway.js';
import { FetchLike } from '../../src/service/model-gateway/real/http.js';
import { backgroundSamplers, TEXT_MODELS, TextModelSpec, ThinkingEffort } from '../../src/service/model-gateway/real/model-table.js';
import { OpenRouterClient } from '../../src/service/model-gateway/real/openrouter-client.js';
import { EVAL_ONLY_MODELS, EvalModel, evalModelName, evalModelPrice, evalModelSpec, evalTextClient, isAlibabaEvalModel, isNanoGptEvalModel, spendsWhat } from './eval-host.js';
import { Check, CheckContext, GradedCheck, PerReplyCheck, ReplyVerdict } from './eval-checks.js';
import { proseOf, SceneProse } from './eval-prose.js';
import { BondStretchScene, ChatScene, EVAL_SCENES, EvalScene, JudgedReply, ThoughtScene, TurnScene } from './eval-scenes.js';
import { REPO_ROOT } from './smoke-run.js';

/**
 * The prompt eval run (.scratch/prompt-evals/spec.md): plays each eval scene through the app's
 * real prompt for its kind (the turn, the Judge, Memory extraction) and a real model, checks every
 * answer, and writes a scorecard. It spends real credit, so only the user starts it, through
 * eval.live.ts. Everything here takes its OpenRouter client from the caller, so the unit tests
 * drive it with a scripted `fetch`.
 */

/** Under `.data/`, which git ignores, so no played text enters the repository. */
export const DEFAULT_EVAL_DIR = path.join(REPO_ROOT, '.data', 'eval-runs');
/** The run stops before any call that could take its running total past this. */
export const EVAL_CAP_USD = 0.5;
/** A model never writes the same reply twice, so each scene is played this many times. */
export const EVAL_SAMPLES = 5;
/** How many calls are in flight at once, unless told otherwise. */
export const EVAL_PARALLEL = 4;
/** The background model: the app's Judge and Memory extraction run on it, and so does the grader, which never reads its own play. */
export const BACKGROUND = TEXT_MODELS[BACKGROUND_MODEL];
/** Above the background model's list price on purpose: it only sizes the worst case against the cap. */
export const BACKGROUND_PRICE_USD_PER_MILLION = { input: 0.5, output: 2 };
export const GRADER_MAX_TOKENS = 400;
/**
 * The grader reads, it does not write: asked at the host's own temperature it answered both ways
 * on plain cases ("Ask me properly." was a pass one time in three; the grader check, 2026-11-24).
 */
export const GRADER_SAMPLERS: SamplerValues = { temperature: 0 };
/** A verdict a reply runs longer: a played Chat has ten replies or so. */
export const PER_REPLY_MAX_TOKENS = 900;
/**
 * What a call is expected to cost, for the figure given before spending: from the first real run
 * (2026-11-22), where a play call wrote 309 tokens of the 900 it could, and the background model
 * billed about $0.1 a million tokens read and $0.2 a million written, writing a ninth of its cap.
 * No cache discount is taken, though that run had one, so the figure errs high.
 */
export const EXPECTED = {
    playWrites: 1 / 3,
    backgroundWrites: 1 / 4,
    backgroundPriceUsdPerMillion: { input: 0.1, output: 0.2 },
};
/**
 * A change is marked only when chance alone would move a check that far less often than this
 * (Fisher's exact test on the two runs' passes, one-sided): about one time in seven.
 */
const CHANCE_BAR = 0.15;

export class EvalRunRefused extends Error {}
/** Thrown inside the run to stop it before a call that could pass the cap. */
class CapReached extends Error {}

export type Outcome = 'pass' | 'fail' | 'not_graded';

export interface EvalResult {
    check: string;
    kind: 'code' | 'graded';
    outcome: Outcome;
    /** A code check's reason; a graded check's quoted words. */
    reason: string;
}

export interface EvalSample {
    /** What the model wrote; null when the call failed. For a played Chat, the whole of it: each turn and its reply. */
    text: string | null;
    /** A played Chat's replies, in turn order. */
    replies?: string[];
    /** The typed error's message when the call failed. */
    error: string | null;
    results: EvalResult[];
    /** With `--check`: the Scene note the turn read, the reply as first written, and what the Reply check found in it (null when it could not be read). */
    checked?: { note: string | null; draft: string; faults: ReplyFault[] | null };
}

export interface EvalCall {
    scene: string;
    /** `play`: the play model on a turn. `background`: the Judge or Memory extraction. `grader`: a graded check. */
    role: 'play' | 'background' | 'grader';
    model: string;
    finishReason: string | null;
    promptTokens: number;
    completionTokens: number;
    /** Of the prompt tokens, those the host read from its cache; null when it reported nothing about its cache. */
    cachedTokens: number | null;
    costUsd: number;
    error: string | null;
    /** How long the call took, start to last token, in milliseconds. */
    ms?: number;
    /** Of the completion tokens, those spent thinking, where the host says. */
    reasoningTokens?: number;
}

/** A run whose models think first (`--think`), and the model Thoughts go to (`--thought-model`). */
export interface EvalThinking {
    effort: ThinkingEffort | null;
    thoughtModel: PlayModel | null;
}

/** Room for thinking on top of what the answer itself may run to, so a model that thinks long is not cut off. */
export const THINKING_EXTRA_TOKENS = 8_000;

export interface EvalReport {
    startedAt: string;
    /** The commit the prompt was read from, and whether the working tree had changes on top. */
    commit: string;
    dirty: boolean;
    model: EvalModel;
    /** Set when the run's models thought first (`--think`, `--thought-model`). */
    thinking?: EvalThinking;
    /** Set when turn scenes were played as the app plays them with the Scene note and the Reply check (`--check`). */
    checkReplies?: boolean;
    samples: number;
    capUsd: number;
    totalUsd: number;
    /** True when the run stopped short because the next call could have passed the cap. */
    stoppedAtCap: boolean;
    /** `names`: a turn scene's own people, whose names are no fault in its prose; reports from before the prose table have none. */
    scenes: { name: string; about: string; kind: EvalScene['kind']; names?: string[]; samples: EvalSample[] }[];
    calls: EvalCall[];
}

/** One line of the scorecard: a check's passes out of the samples that could be scored. */
export interface Score {
    scene: string;
    check: string;
    kind: 'code' | 'graded';
    pass: number;
    scored: number;
    /** Samples whose call failed or whose answer could not be read. */
    notScored: number;
}

export type Change = 'better' | 'worse' | 'slipped' | 'unchanged' | 'new';

type Price = { input: number; output: number };
type ModelRequest = { messages: PromptMessage[]; maxTokens: number; stop?: string[]; json?: boolean; samplers?: SamplerValues };

function promptTokens(messages: PromptMessage[]): number {
    return messages.reduce((sum, message) => sum + estimateTokens(message.content) + 4, 0);
}

export function worstCaseUsd(price: Price, messages: PromptMessage[], maxTokens: number): number {
    return (promptTokens(messages) * price.input + maxTokens * price.output) / 1_000_000;
}

/** A Character's speech lines in a reply, as the app's reply parser reads them. */
function speechLines(parsed: ParsedReply, name: string): string[] {
    return parsed.parts.flatMap((part) => (part.kind === 'speech' && part.speakerName === name ? [part.text] : []));
}

/**
 * How the grader answers. The words first, then the verdict, and what each verdict means: asked
 * for the verdict first, it now and then quoted the very sentence that broke a criterion and
 * answered true (the grader check, 2026-11-23).
 */
export const GRADER_ANSWER =
    'Answer with JSON only: {"checks":[{"name":"<the criterion\'s name>","quote":"<the words you judged on, at most 25 words>","pass":true or false}]}, one entry per criterion, in order. ' +
    'For each, first find the words that decide it, then give the verdict: "pass" is true only when the criterion is met, and false when the words you quoted break it.';

/**
 * What the grader is asked: the turn, the reply and the criteria, answered as JSON. A criterion
 * about one Character's speech is shown that Character's speech lines apart, and told to read only those.
 */
export function buildGraderPrompt(scene: Pick<TurnScene, 'input' | 'userText' | 'graded'>, reply: string, checks: GradedCheck[] = scene.graded, parsed?: ParsedReply): PromptMessage[] {
    const speakers = parsed ? [...new Set(checks.flatMap((check) => (check.speechOf ? [check.speechOf] : [])))] : [];
    const speech = speakers
        .map(
            (name) =>
                `${name}’s speech lines, the only words that count for a criterion about what ${name} says:\n${speechLines(parsed!, name)
                    .map((line) => `- ${line}`)
                    .join('\n')}\n\n`,
        )
        .join('');
    const criteria = checks
        .map((check, index) => {
            const only = check.speechOf && parsed ? ` Judge this one only on ${check.speechOf}’s speech lines, listed above, and quote from them: words quoted in the narration do not count.` : '';
            return `${index + 1}. "${check.name}": ${check.criterion}${only}`;
        })
        .join('\n');
    return [
        {
            role: 'system',
            content:
                `You check one reply from a piece of interactive fiction against written criteria. Judge only what is written in the reply. ${GRADER_ANSWER}`,
        },
        {
            role: 'user',
            content: `The user plays ${scene.input.identity.name}. The user wrote:\n${scene.userText}\n\nThe reply:\n${reply}\n\n${speech}Criteria:\n${criteria}`,
        },
    ];
}

/** What the grader is asked about one Bond the Judge changed: the Bond as it was, and each new description of it. */
export function buildBondGraderPrompt(before: { label: string; description: string } | null, from: string, descriptions: readonly string[], checks: GradedCheck[]): PromptMessage[] {
    const criteria = checks.map((check, index) => `${index + 1}. "${check.name}": ${check.criterion}`).join('\n');
    const was = before ? `"${before.label}": ${before.description}` : '(none yet)';
    return [
        {
            role: 'system',
            content: `You check how a story's hidden record of one character's feelings was rewritten, against written criteria. Judge only what the new description says. ${GRADER_ANSWER}`,
        },
        {
            role: 'user',
            content: `${from}'s feelings toward the user, as they were:\n${was}\n\nAs they were rewritten:\n${descriptions.join('\n')}\n\nCriteria:\n${criteria}`,
        },
    ];
}

/** What the grader reads for a Thought scene: who thinks, what just happened, and the thought. */
export function buildThoughtGraderPrompt(scene: ThoughtScene, thought: string): PromptMessage[] {
    const criteria = scene.graded.map((check, index) => `${index + 1}. "${check.name}": ${check.criterion}`).join('\n');
    return [
        {
            role: 'system',
            content: `You check one character's private thought, written just before the next moment of a piece of interactive fiction, against written criteria. Judge only what is written in the thought. ${GRADER_ANSWER}`,
        },
        {
            role: 'user',
            content: `The character is ${scene.input.character.name}. What ${scene.input.identityName} just did:\n${scene.input.userText ?? '(nothing: the story goes on)'}\n\nThe thought:\n${thought}\n\nCriteria:\n${criteria}`,
        },
    ];
}

/** A played Chat as the grader is shown it: every turn of the user's and the reply to it, numbered, in order. */
function playedChat(identity: string, turns: readonly string[], replies: readonly string[]): string {
    return replies.map((reply, turn) => `Turn ${turn + 1}. ${identity}’s turn, written by the user:\n${turns[turn]}\n\nReply ${turn + 1}:\n${reply}`).join('\n\n');
}

/** What the grader is asked about a whole played Chat: every turn and its reply, in order, and the criteria. */
export function buildChatGraderPrompt(scene: Pick<ChatScene, 'input'>, turns: readonly string[], replies: readonly string[], checks: GradedCheck[]): PromptMessage[] {
    const identity = scene.input.identity.name;
    const chat = playedChat(identity, turns, replies);
    const criteria = checks.map((check, index) => `${index + 1}. "${check.name}": ${check.criterion}`).join('\n');
    return [
        {
            role: 'system',
            content: `You check a played conversation from a piece of interactive fiction against written criteria. Judge only what is written in the replies, never the user’s turns. ${GRADER_ANSWER}`,
        },
        { role: 'user', content: `The user plays ${identity}.\n\n${chat}\n\nCriteria:\n${criteria}` },
    ];
}

/** What the grader is asked for a check of each reply: every turn and its reply, and the one question, answered once a reply. */
export function buildReplyGraderPrompt(scene: Pick<ChatScene, 'input'>, turns: readonly string[], replies: readonly string[], check: PerReplyCheck): PromptMessage[] {
    const identity = scene.input.identity.name;
    const chat = playedChat(identity, turns, replies);
    return [
        {
            role: 'system',
            content:
                'You check a played conversation from a piece of interactive fiction, one reply at a time. Judge only what is written in each reply, never the user’s turns, and judge each reply by itself. ' +
                'Answer with JSON only: {"replies":[{"reply":<the reply\'s number>,"quote":"<the words of that reply you judged on, at most 15 words>","yes":true or false}]}, one entry for every reply, in order. ' +
                'For each, first find the words that decide it, then answer: "yes" is true only when the answer to the question is yes for that reply.',
        },
        { role: 'user', content: `The user plays ${identity}.\n\n${chat}\n\nThe question, asked of each of the ${replies.length} replies:\n${check.question}` },
    ];
}

/** The grader's verdict for each of `count` replies, in order; or, in words, why they cannot be used: one missing spoils the count. */
export function parseReplyVerdicts(text: string, count: number): ReplyVerdict[] | string {
    const body = /\{[\s\S]*\}/.exec(text)?.[0];
    let entries: unknown;
    try {
        entries = body ? (JSON.parse(body) as { replies?: unknown }).replies : undefined;
    } catch {
        entries = undefined;
    }
    if (!Array.isArray(entries)) return 'the grader answer could not be read';
    const verdicts = new Map<number, ReplyVerdict>();
    for (const [index, entry] of entries.entries()) {
        const { reply, yes, quote } = (entry ?? {}) as { reply?: unknown; yes?: unknown; quote?: unknown };
        if (typeof yes !== 'boolean') continue;
        // By its number where the grader gave one, else by its place.
        const turn = typeof reply === 'number' && Number.isInteger(reply) ? reply : index + 1;
        if (turn >= 1 && turn <= count && !verdicts.has(turn)) verdicts.set(turn, { yes, quote: typeof quote === 'string' ? quote : '' });
    }
    if (verdicts.size !== count) return `the grader gave ${verdicts.size} verdicts for ${count} replies`;
    return Array.from({ length: count }, (_, index) => verdicts.get(index + 1)!);
}

/** The grader's verdicts by check name; a check it did not answer readably is left out. */
export function parseGrades(text: string, checks: GradedCheck[]): Map<string, { pass: boolean; quote: string }> {
    const grades = new Map<string, { pass: boolean; quote: string }>();
    const body = /\{[\s\S]*\}/.exec(text)?.[0];
    if (!body) return grades;
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return grades;
    }
    const entries = (parsed as { checks?: unknown }).checks;
    if (!Array.isArray(entries)) return grades;
    for (const [index, entry] of entries.entries()) {
        const { name, pass, quote } = (entry ?? {}) as { name?: unknown; pass?: unknown; quote?: unknown };
        if (typeof pass !== 'boolean') continue;
        // By name where the grader kept it, else by position.
        const check = checks.find((one) => one.name === name) ?? checks[index];
        if (check && !grades.has(check.name)) grades.set(check.name, { pass, quote: typeof quote === 'string' ? quote : '' });
    }
    return grades;
}

/** What one answer of a scene comes to before any grader is asked. */
interface Checked {
    /** The code checks' results. */
    results: EvalResult[];
    /** The graded checks the grader is asked, and what it is sent. */
    ask: { checks: GradedCheck[]; messages: PromptMessage[] } | null;
    /** Graded checks with nothing to judge, by name, with why. */
    skipped: Map<string, string>;
}

/** A scene as the run plays it: what is sent, to which model, and how an answer is checked. */
interface Prepared {
    on: 'play' | 'background';
    request: ModelRequest;
    graded: GradedCheck[];
    check(text: string): Checked;
}

const codeResult = (check: string, pass: boolean, reason: string): EvalResult => ({ check, kind: 'code', outcome: pass ? 'pass' : 'fail', reason });

/** A scene of the background model: built by the app's builder, read by the app's parser, checked on what the parser gave. */
function background<T>(request: ModelRequest, readable: string, parse: (text: string) => T, checks: Check<T>[], grade?: { checks: GradedCheck[]; ask: (read: T) => Pick<Checked, 'ask' | 'skipped'> }): Prepared {
    return {
        on: 'background',
        request,
        graded: grade?.checks ?? [],
        check: (text) => {
            let read: T;
            try {
                read = parse(text);
            } catch (error) {
                // One check carries the failure; the rest have nothing to read, which is neither a pass nor a fail.
                return {
                    results: [
                        codeResult(readable, false, (error as Error).message),
                        ...checks.map((check): EvalResult => ({ check: check.name, kind: 'code', outcome: 'not_graded', reason: 'the answer could not be read' })),
                    ],
                    ask: null,
                    skipped: new Map((grade?.checks ?? []).map((check) => [check.name, 'the answer could not be read'])),
                };
            }
            return {
                results: [
                    codeResult(readable, true, 'read'),
                    ...checks.map((check) => {
                        const verdict = check.run(read);
                        return codeResult(check.name, verdict.pass, verdict.reason);
                    }),
                ],
                ...(grade ? grade.ask(read) : { ask: null, skipped: new Map() }),
            };
        },
    };
}

/** One turn of a played Chat after `history`: sent as a turn is; its checks are the whole Chat's, made once every turn is played. */
function chatTurn(scene: ChatScene, history: TurnScene['input']['history'], userText: string): Prepared {
    const prompt = buildTurnPrompt({ ...scene.input, history, userText });
    return {
        on: 'play',
        request: { messages: prompt.messages, maxTokens: prompt.maxTokens, stop: prompt.stop },
        graded: scene.graded,
        check: () => ({ results: [], ask: null, skipped: new Map() }),
    };
}

/** A reply of about `tokens` tokens, to size a later turn's prompt before anything is played (about five characters a word). */
const fillerReply = (tokens: number): string => 'word '.repeat(Math.round(tokens * 0.8)).trim();

/** Every turn's request of a played Chat, with earlier replies taken at `replyShare` of what a reply may run to. */
function chatRequests(scene: ChatScene, replyShare: number): ModelRequest[] {
    const history = [...scene.input.history];
    return scene.turns.map((userText, index) => {
        const { request } = chatTurn(scene, [...history], userText);
        const state = scene.judgeStates?.[index];
        history.push(
            { role: 'user', text: userText },
            {
                role: 'assistant',
                text: fillerReply(request.maxTokens * replyShare),
                ...(state?.alone !== undefined ? { alone: state.alone } : {}),
                ...(state?.present !== undefined ? { present: state.present } : {}),
            },
        );
        return request;
    });
}

/** How many times a scene is played in a run of `samples`. */
const samplesOf = (scene: EvalScene, samples: number): number => (scene.kind === 'chat' ? Math.min(samples, scene.mostSamples) : samples);

/** The prompt a scene is played with, by the app's own builder for its kind, sent as the app sends it. */
function prepare(scene: EvalScene): Prepared {
    if (scene.kind === 'judge') {
        const prompt = buildJudgePrompt(scene.input);
        const bond = scene.gradedBond;
        const grade = bond && {
            checks: bond.checks,
            ask: (judgement: JudgedReply): Pick<Checked, 'ask' | 'skipped'> => {
                const before = scene.input.bonds.find((one) => one.fromName === bond.from && one.toName === null) ?? null;
                const changed = judgement.bondChanges.filter((change) => change.from.toLowerCase() === bond.from.toLowerCase() && (change.to === null || change.to.toLowerCase() === 'user'));
                if (changed.length === 0) return { ask: null, skipped: new Map(bond.checks.map((check) => [check.name, 'the Judge left the Bond alone'])) };
                return { ask: { checks: bond.checks, messages: buildBondGraderPrompt(before, bond.from, changed.map((change) => change.description), bond.checks) }, skipped: new Map() };
            },
        };
        return background({ ...prompt, json: true, samplers: backgroundSamplers('judge') }, 'reads as a judgement', parseJudgement, scene.checks, grade);
    }
    if (scene.kind === 'bond_stretch') {
        const prompt = buildBondStretchPrompt(scene.input);
        return background(
            { messages: prompt.messages, maxTokens: prompt.maxTokens, json: true, samplers: backgroundSamplers('bond_stretch') },
            'reads as a Bond stretch',
            parseBondStretch,
            [],
        );
    }
    if (scene.kind === 'memory') {
        return background({ ...buildExtractionPrompt(scene.input), json: true }, 'reads as an extraction', parseExtraction, scene.checks);
    }
    if (scene.kind === 'meanwhile') {
        const prompt = buildMeanwhilePrompt(scene.input);
        const names = scene.input.actors.map((actor) => actor.character.name);
        return background({ messages: prompt.messages, maxTokens: prompt.maxTokens }, 'reads as a Meanwhile', (text) => {
            const read = readMeanwhile(text, names, scene.input.identityName);
            if (read === null) throw new Error('The Meanwhile answer could not be read.');
            return { read };
        }, scene.checks);
    }
    if (scene.kind === 'thought') {
        const prompt = buildThoughtPrompt(scene.input);
        return {
            on: 'play',
            request: { messages: prompt.messages, maxTokens: prompt.maxTokens },
            graded: scene.graded,
            check: (text) => {
                // Read as the app reads it; an empty thought has nothing for the grader to judge.
                const thought = readThought(text, scene.input.character.name);
                if (thought === null) {
                    return {
                        results: [codeResult('says a thought', false, 'an empty answer')],
                        ask: null,
                        skipped: new Map(scene.graded.map((check) => [check.name, 'no thought to judge'])),
                    };
                }
                return { results: [codeResult('says a thought', true, 'read')], ask: { checks: scene.graded, messages: buildThoughtGraderPrompt(scene, thought) }, skipped: new Map() };
            },
        };
    }
    // A played Chat is prepared as its first turn: what its prompt must hold is read there; the run plays it turn by turn.
    if (scene.kind === 'chat') return chatTurn(scene, scene.input.history, scene.turns[0]);
    const prompt = buildTurnPrompt({ ...scene.input, userText: scene.userText });
    const cast = scene.input.story.characters.map((character, index) => ({ id: index + 1, name: character.name }));
    const identityName = scene.input.identity.name;
    return {
        on: 'play',
        request: { messages: prompt.messages, maxTokens: prompt.maxTokens, stop: prompt.stop },
        graded: scene.graded,
        check: (text) => {
            const parsed = parseReply(text, cast, identityName);
            const results = scene.checks.map((check) => {
                const verdict = check.run({ text, parsed, identityName });
                return codeResult(check.name, verdict.pass, verdict.reason);
            });
            const skipped = new Map<string, string>();
            for (const check of scene.graded) {
                if (check.speechOf && speechLines(parsed, check.speechOf).length === 0) skipped.set(check.name, `${check.speechOf} has no speech line to judge`);
            }
            const asked = scene.graded.filter((check) => !skipped.has(check.name));
            return { results, skipped, ask: asked.length > 0 ? { checks: asked, messages: buildGraderPrompt(scene, text, asked, parsed) } : null };
        },
    };
}

/**
 * What is wrong with scenes whose built prompt has lost the words they name: such a scene would
 * still be played and paid for, and would pass or fail for a reason that is not its own.
 */
export function scenePromptProblems(scenes: EvalScene[]): string[] {
    return scenes.flatMap((scene) => {
        const prompt = prepare(scene)
            .request.messages.map((message) => message.content)
            .join('\n');
        return scene.expects.filter((words) => !prompt.includes(words)).map((words) => `Scene "${scene.name}" no longer tests what it claims: its prompt does not hold "${words}".`);
    });
}

/**
 * What a run would send and cost, from the prompts alone: no key and no network. `expectedUsd`
 * is what the first real run's calls came to (`EXPECTED`); `worstUsd` is every call at its cap, as
 * the cap counts them.
 */
export function estimateEval(scenes: EvalScene[], model: EvalModel, samples: number): { calls: number; expectedUsd: number; worstUsd: number } {
    const estimate = { calls: 0, expectedUsd: 0, worstUsd: 0 };
    const playPrice = evalModelPrice(model);
    const add = (on: 'play' | 'background', messages: PromptMessage[], maxTokens: number, times = samples, expectedFrom: PromptMessage[] = messages) => {
        estimate.calls += times;
        estimate.expectedUsd +=
            times *
            (on === 'play'
                ? worstCaseUsd(playPrice, expectedFrom, maxTokens * EXPECTED.playWrites)
                : worstCaseUsd(EXPECTED.backgroundPriceUsdPerMillion, expectedFrom, maxTokens * EXPECTED.backgroundWrites));
        estimate.worstUsd += times * worstCaseUsd(on === 'play' ? playPrice : BACKGROUND_PRICE_USD_PER_MILLION, messages, maxTokens);
    };
    for (const scene of scenes) {
        if (scene.kind === 'chat') {
            // Each turn's prompt holds the replies before it: at their expected length for the expected figure, at their cap for the worst.
            const times = samplesOf(scene, samples);
            const expected = chatRequests(scene, EXPECTED.playWrites);
            chatRequests(scene, 1).forEach((request, turn) => add('play', request.messages, request.maxTokens, times, expected[turn].messages));
            if (scene.graded.length > 0) {
                const last = expected.at(-1)!;
                add('background', buildGraderPrompt({ ...scene, userText: scene.turns.at(-1)! }, fillerReply(last.maxTokens * EXPECTED.playWrites)), GRADER_MAX_TOKENS, times);
            }
            if (scene.gradedChat.length > 0) {
                const reply = fillerReply(expected.at(-1)!.maxTokens * EXPECTED.playWrites);
                add('background', buildChatGraderPrompt(scene, scene.turns, scene.turns.map(() => reply), scene.gradedChat), GRADER_MAX_TOKENS, times);
            }
            for (const check of scene.gradedReplies) {
                const reply = fillerReply(expected.at(-1)!.maxTokens * EXPECTED.playWrites);
                add('background', buildReplyGraderPrompt(scene, scene.turns, scene.turns.map(() => reply), check), PER_REPLY_MAX_TOKENS, times);
            }
            continue;
        }
        const prepared = prepare(scene);
        if (scene.kind === 'bond_stretch') {
            add('background', prepared.request.messages, prepared.request.maxTokens, samples * BOND_STRETCH_ASKS);
            continue;
        }
        add(prepared.on, prepared.request.messages, prepared.request.maxTokens);
        if (scene.kind === 'thought') add('background', buildThoughtGraderPrompt(scene, 'word '.repeat(40)), GRADER_MAX_TOKENS);
        if (scene.kind === 'turn' && scene.graded.length > 0) {
            // The grader reads the reply, taken at the length a play call is expected to write (about five characters a word).
            const reply = 'word '.repeat(Math.round(prepared.request.maxTokens * EXPECTED.playWrites * 0.8));
            add('background', buildGraderPrompt(scene, reply), GRADER_MAX_TOKENS);
        }
    }
    return estimate;
}

/** Runs the jobs, at most `limit` at once, each started in order. */
async function inParallel(limit: number, jobs: (() => Promise<void>)[]): Promise<void> {
    let next = 0;
    const worker = async () => {
        while (next < jobs.length) await jobs[next++]();
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, jobs.length)) }, worker));
}

const THINKING_EFFORTS: readonly ThinkingEffort[] = ['low', 'medium', 'high'];

function isThinking(effort: string): effort is ThinkingEffort {
    return (THINKING_EFFORTS as readonly string[]).includes(effort);
}

/**
 * The model a call goes to. Play calls are the play model; Thought calls too, as in the app, or the
 * run's Thought model; both think first at the run's effort. Judge, Memory and grader calls are
 * never changed, so a thinking run is scored by the same grader as any other.
 */
export function callSpec(model: EvalModel, role: EvalCall['role'], mind: boolean, thinking?: EvalThinking): TextModelSpec {
    if (role !== 'play') return BACKGROUND;
    const base = mind && thinking?.thoughtModel ? TEXT_MODELS[thinking.thoughtModel] : evalModelSpec(model);
    return thinking?.effort ? { ...base, reasoning: { effort: thinking.effort } } : base;
}

/** How many of the checked replies were written again, for the scorecard. */
function checkLine(report: EvalReport): string {
    const checked = report.scenes.flatMap((scene) => scene.samples.flatMap((sample) => (sample.checked ? [sample] : [])));
    const again = checked.filter((sample) => sample.text !== sample.checked!.draft).length;
    return `Scene notes and the Reply check ran: ${again} of ${checked.length} replies written again.`;
}

/** The average call time of a role, in seconds, and the reasoning tokens spent, for the scorecard. */
function timingLine(calls: EvalCall[]): string | null {
    const timed = calls.filter((call) => call.ms !== undefined && call.error === null);
    if (timed.length === 0) return null;
    const roles = (['play', 'background'] as const)
        .map((role) => {
            const of = timed.filter((call) => call.role === role);
            if (of.length === 0) return null;
            const average = of.reduce((sum, call) => sum + call.ms!, 0) / of.length / 1000;
            const slowest = Math.max(...of.map((call) => call.ms!)) / 1000;
            const reasoning = of.reduce((sum, call) => sum + (call.reasoningTokens ?? 0), 0);
            return `${role} ${average.toFixed(1)} s on average (slowest ${slowest.toFixed(1)} s)${reasoning > 0 ? `, ${Math.round(reasoning / of.length)} reasoning tokens a call` : ''}`;
        })
        .filter(Boolean);
    return roles.length > 0 ? `Time: ${roles.join('; ')}.` : null;
}

export async function runEval(options: {
    scenes: EvalScene[];
    model: EvalModel;
    client: OpenRouterClient;
    samples?: number;
    capUsd?: number;
    /** How many calls may be in flight at once; one at a time unless given. */
    concurrency?: number;
    /** What the same command already spent on another model: it counts toward the cap, not this report's total. */
    spentUsd?: number;
    git?: { commit: string; dirty: boolean };
    /** The Characters' calls (play, and Thoughts) think first, and Thoughts may go to a play model; Judge, Memory and the grader are left as they are. */
    thinking?: EvalThinking;
    /** Turn scenes are played with the Scene note before and the Reply check after, as the app plays them (.scratch/characters-think-first/spec.md). */
    checkReplies?: boolean;
}): Promise<EvalReport> {
    const problems = scenePromptProblems(options.scenes);
    if (problems.length > 0) throw new EvalRunRefused(problems.join('\n'));
    const report: EvalReport = {
        startedAt: new Date().toISOString(),
        commit: options.git?.commit ?? 'unknown',
        dirty: options.git?.dirty ?? false,
        model: options.model,
        samples: options.samples ?? EVAL_SAMPLES,
        capUsd: options.capUsd ?? EVAL_CAP_USD,
        totalUsd: 0,
        stoppedAtCap: false,
        scenes: [],
        calls: [],
        ...(options.thinking ? { thinking: options.thinking } : {}),
        ...(options.checkReplies ? { checkReplies: true } : {}),
    };
    const playPrice = evalModelPrice(options.model);
    const spentBefore = options.spentUsd ?? 0;
    /** The worst case of the calls now in flight: they have not billed yet, and could each cost this. */
    let inFlightUsd = 0;

    const send = async (scene: string, role: EvalCall['role'], request: ModelRequest, mind = false): Promise<{ text: string | null; error: string | null }> => {
        const spec = callSpec(options.model, role, mind, options.thinking);
        if (options.thinking?.effort && role === 'play') {
            request = { ...request, maxTokens: request.maxTokens + THINKING_EXTRA_TOKENS };
        } else if (role === 'play' && spec.thinkingRoomTokens) {
            // A model that always thinks gets the room the app gives it (TEXT_MODELS).
            request = { ...request, maxTokens: request.maxTokens + spec.thinkingRoomTokens };
        }
        const worst = worstCaseUsd(role === 'play' ? playPrice : BACKGROUND_PRICE_USD_PER_MILLION, request.messages, request.maxTokens);
        // Once one call would not fit, the run is over: nothing later is sent, so a parallel run stops as a sequential one does.
        if (report.stoppedAtCap || spentBefore + report.totalUsd + inFlightUsd + worst > report.capUsd) {
            report.stoppedAtCap = true;
            throw new CapReached();
        }
        const call: EvalCall = { scene, role, model: spec.id, finishReason: null, promptTokens: 0, completionTokens: 0, cachedTokens: null, costUsd: 0, error: null };
        let text: string | null = null;
        inFlightUsd += worst;
        const started = Date.now();
        try {
            const result = await options.client.chat({ model: spec, ...request });
            text = result.text;
            Object.assign(call, {
                finishReason: result.finishReason ?? null,
                promptTokens: result.promptTokens,
                completionTokens: result.completionTokens,
                cachedTokens: result.cachedTokens ?? null,
                costUsd: result.costUsd,
                ...(result.reasoningTokens ? { reasoningTokens: result.reasoningTokens } : {}),
            });
        } catch (error) {
            call.error = (error as Error).message;
        } finally {
            inFlightUsd -= worst;
            call.ms = Date.now() - started;
        }
        report.totalUsd = Math.round((report.totalUsd + call.costUsd) * 1e9) / 1e9;
        report.calls.push(call);
        return { text, error: call.error };
    };

    /** One sample of a scene: the call, the code checks, then one grader call for its graded checks. */
    const playOnce = async (scene: EvalScene, prepared: Prepared, keep: (sample: EvalSample) => void): Promise<void> => {
        if (options.checkReplies && scene.kind === 'turn') return playChecked(scene, prepared, keep);
        const answer = await send(scene.name, prepared.on === 'play' ? 'play' : 'background', prepared.request, scene.kind === 'thought');
        if (answer.text === null) return keep({ text: null, error: answer.error, results: [] });
        const checked = prepared.check(answer.text);
        const sample: EvalSample = { text: answer.text, error: null, results: checked.results };
        keep(sample);
        await grade(scene.name, prepared.graded, checked, sample);
    };

    /**
     * One sample of a turn scene as the app plays it with the Reply check on: the Scene note, the
     * turn with the note, the check, and the reply written again when the check found anything.
     * The graded reply is the one the app would keep.
     */
    const playChecked = async (scene: TurnScene, prepared: Prepared, keep: (sample: EvalSample) => void): Promise<void> => {
        const { story, identity, history } = scene.input;
        const told = history.map((message) => (message.role === 'user' ? `${identity.name}: ${message.text}` : message.text));
        const notePrompt = buildSceneNotePrompt({
            setting: story.setting,
            identityName: identity.name,
            present: scene.input.present ?? story.characters.map((character) => character.name),
            place: null,
            timeOfDay: scene.input.timeOfDay ?? null,
            story: told,
            userText: scene.userText,
        });
        const noted = await send(scene.name, 'play', { messages: notePrompt.messages, maxTokens: notePrompt.maxTokens });
        const note = noted.text === null ? null : readSceneNote(noted.text);
        const prompt = buildTurnPrompt({ ...scene.input, userText: scene.userText, sceneNote: note });
        const request: ModelRequest = { messages: prompt.messages, maxTokens: prompt.maxTokens, stop: prompt.stop };
        const draft = await send(scene.name, 'play', request);
        if (draft.text === null) return keep({ text: null, error: draft.error, results: [] });
        const checkPrompt = buildReplyCheckPrompt({
            setting: story.setting,
            identityName: identity.name,
            cast: story.characters.map((character) => ({ name: character.name, personality: character.personality })),
            story: told,
            userText: scene.userText,
            reply: draft.text,
        });
        const verdict = await send(scene.name, 'play', { messages: checkPrompt.messages, maxTokens: checkPrompt.maxTokens, json: true });
        const faults = verdict.text === null ? null : readReplyCheck(verdict.text);
        let text = draft.text;
        if (faults && faults.length > 0) {
            const again = await send(scene.name, 'play', { ...request, messages: rewriteMessages(request.messages, draft.text, faults) });
            if (again.text !== null && again.text.trim() !== '') text = again.text;
        }
        const checked = prepared.check(text);
        const sample: EvalSample = { text, error: null, results: checked.results, checked: { note, draft: draft.text, faults } };
        keep(sample);
        await grade(scene.name, prepared.graded, checked, sample);
    };

    /** Asks the grader about one reply's graded checks, and adds their results to the sample. */
    const grade = async (name: string, checks: GradedCheck[], checked: Checked, sample: EvalSample): Promise<void> => {
        if (checks.length === 0) return;
        // One grader call covers all of this reply's graded checks that have something to judge.
        const graded = checked.ask ? await send(name, 'grader', { messages: checked.ask.messages, maxTokens: GRADER_MAX_TOKENS, json: true, samplers: GRADER_SAMPLERS }) : null;
        const grades = graded?.text ? parseGrades(graded.text, checked.ask!.checks) : new Map<string, { pass: boolean; quote: string }>();
        for (const check of checks) {
            const grade = grades.get(check.name);
            const unread = checked.skipped.get(check.name) ?? (graded?.text === null ? 'the grader call failed' : 'the grader answer could not be read');
            sample.results.push(
                grade
                    ? { check: check.name, kind: 'graded', outcome: grade.pass ? 'pass' : 'fail', reason: grade.quote }
                    : { check: check.name, kind: 'graded', outcome: 'not_graded', reason: unread },
            );
        }
    };

    /** One sample of a Bond stretch scene: three asks as the app makes them, voted on as the app votes, then the scene's checks on what would reach the ledger. */
    const playBondStretch = async (scene: BondStretchScene, prepared: Prepared, keep: (sample: EvalSample) => void): Promise<void> => {
        const asks = await Promise.all(Array.from({ length: BOND_STRETCH_ASKS }, () => send(scene.name, 'background', prepared.request)));
        const answers = asks.map((answer) => {
            if (answer.text === null) return null;
            try {
                return parseBondStretch(answer.text);
            } catch {
                return null;
            }
        });
        const result = voteBondStretch(scene.input, answers);
        const readable = result.readable >= 2;
        const sample: EvalSample = {
            text: JSON.stringify({ answers: asks.map((ask) => ask.text), voted: result }),
            error: null,
            results: [
                codeResult('two or more answers readable', readable, `${result.readable} of ${asks.length} readable`),
                ...scene.checks.map((check) => {
                    const verdict = check.run(result);
                    return codeResult(check.name, readable && verdict.pass, readable ? verdict.reason : 'fewer than two answers could be read');
                }),
            ],
        };
        keep(sample);
    };

    /** One sample of a played Chat: a call a turn, each with the replies so far as its history, then the checks over all of it. */
    const playChat = async (scene: ChatScene, keep: (sample: EvalSample) => void): Promise<void> => {
        const cast = scene.input.story.characters.map((character, index) => ({ id: index + 1, name: character.name }));
        const identityName = scene.input.identity.name;
        const history = [...scene.input.history];
        const replies: CheckContext[] = [];
        for (const [turn, userText] of scene.turns.entries()) {
            const answer = await send(scene.name, 'play', chatTurn(scene, [...history], userText).request);
            // A Chat with a turn missing cannot be scored as a whole: it is a failed sample, and stops here.
            if (answer.text === null) return keep({ text: null, error: answer.error, results: [] });
            replies.push({ text: answer.text, parsed: parseReply(answer.text, cast, identityName), identityName });
            const state = scene.judgeStates?.[turn];
            history.push(
                { role: 'user', text: userText },
                {
                    role: 'assistant',
                    text: answer.text,
                    ...(state?.alone !== undefined ? { alone: state.alone } : {}),
                    ...(state?.present !== undefined ? { present: state.present } : {}),
                },
            );
        }
        const sample: EvalSample = {
            text: scene.turns.map((userText, turn) => `> ${userText}\n\n${replies[turn].text}`).join('\n\n'),
            replies: replies.map((reply) => reply.text),
            error: null,
            results: scene.checks.map((check) => {
                const verdict = check.run({ replies });
                return codeResult(check.name, verdict.pass, verdict.reason);
            }),
        };
        keep(sample);
        // The graded checks read the reply to the last turn: what a long Chat has come to.
        const last = replies.at(-1)!;
        const skipped = new Map<string, string>();
        for (const check of scene.graded) {
            if (check.speechOf && speechLines(last.parsed, check.speechOf).length === 0) skipped.set(check.name, `${check.speechOf} has no speech line to judge`);
        }
        const asked = scene.graded.filter((check) => !skipped.has(check.name));
        const ask = asked.length > 0 ? { checks: asked, messages: buildGraderPrompt({ ...scene, userText: scene.turns.at(-1)! }, last.text, asked, last.parsed) } : null;
        await grade(scene.name, scene.graded, { results: [], ask, skipped }, sample);
        // And the checks about the whole Chat, in one more grader call.
        const whole = { checks: scene.gradedChat, messages: buildChatGraderPrompt(scene, scene.turns, sample.replies!, scene.gradedChat) };
        await grade(scene.name, scene.gradedChat, { results: [], ask: whole, skipped: new Map() }, sample);
        // And the checks asked of each reply: the grader answers reply by reply, the scene's rule counts.
        for (const check of scene.gradedReplies) {
            const answer = await send(scene.name, 'grader', { messages: buildReplyGraderPrompt(scene, scene.turns, sample.replies!, check), maxTokens: PER_REPLY_MAX_TOKENS, json: true, samplers: GRADER_SAMPLERS });
            const verdicts = answer.text === null ? 'the grader call failed' : parseReplyVerdicts(answer.text, sample.replies!.length);
            if (typeof verdicts === 'string') {
                sample.results.push({ check: check.name, kind: 'graded', outcome: 'not_graded', reason: verdicts });
                continue;
            }
            const verdict = check.rule(verdicts);
            sample.results.push({ check: check.name, kind: 'graded', outcome: verdict.pass ? 'pass' : 'fail', reason: verdict.reason });
        }
    };

    const played = options.scenes.map((scene) => ({ scene, prepared: prepare(scene), samples: new Array<EvalSample | undefined>(samplesOf(scene, report.samples)).fill(undefined) }));
    const jobs = played.flatMap(({ scene, prepared, samples }) =>
        samples.map((_, index) => async () => {
            try {
                const keep = (sample: EvalSample) => (samples[index] = sample);
                await (scene.kind === 'chat' ? playChat(scene, keep) : scene.kind === 'bond_stretch' ? playBondStretch(scene, prepared, keep) : playOnce(scene, prepared, keep));
            } catch (error) {
                if (!(error instanceof CapReached)) throw error;
            }
        }),
    );
    await inParallel(options.concurrency ?? 1, jobs);
    // Each scene's samples in the order they were started; a scene the cap left with none is left out.
    report.scenes = played
        .map(({ scene, samples }) => ({
            name: scene.name,
            about: scene.about,
            kind: scene.kind,
            ...(scene.kind === 'turn' || scene.kind === 'chat' ? { names: [...scene.input.story.characters.map((character) => character.name), scene.input.identity.name] } : {}),
            samples: samples.filter((sample): sample is EvalSample => sample !== undefined),
        }))
        .filter((scene) => scene.samples.length > 0);
    return report;
}

/** Every check's passes out of its scored samples, in scene order. */
export function scores(report: EvalReport): Score[] {
    const rows: Score[] = [];
    for (const scene of report.scenes) {
        const byCheck = new Map<string, Score>();
        for (const sample of scene.samples) {
            for (const result of sample.results) {
                const row = byCheck.get(result.check) ?? { scene: scene.name, check: result.check, kind: result.kind, pass: 0, scored: 0, notScored: 0 };
                byCheck.set(result.check, row);
                if (result.outcome === 'not_graded') row.notScored++;
                else {
                    row.scored++;
                    if (result.outcome === 'pass') row.pass++;
                }
            }
        }
        const failedCalls = scene.samples.filter((sample) => sample.text === null).length;
        for (const row of byCheck.values()) rows.push({ ...row, notScored: row.notScored + failedCalls });
    }
    return rows;
}

function choose(n: number, k: number): number {
    if (k < 0 || k > n) return 0;
    let result = 1;
    for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
    return result;
}

/**
 * How often chance alone, with nothing changed, would leave the lower run with this few passes or
 * fewer, given the passes of both runs together (Fisher's exact test, one-sided).
 */
function chanceOfSoFew(lower: Score, higher: Score): number {
    const passes = lower.pass + higher.pass;
    const samples = lower.scored + higher.scored;
    let ways = 0;
    for (let k = 0; k <= lower.pass; k++) ways += choose(passes, k) * choose(samples - passes, lower.scored - k);
    return ways / choose(samples, lower.scored);
}

/**
 * What moved since an earlier run. A handful of samples is thin, so a check is better or worse
 * only when chance alone would rarely move it that far (`CHANCE_BAR`); the rule holds for any number
 * of samples, and for runs of different sizes. A check that passed every sample before and fails
 * some now, within chance, is "slipped": worth another look with more samples, not yet a finding.
 */
export function compare(now: Score, then: Score | undefined): Change {
    if (!then || then.scored === 0 || now.scored === 0) return then ? 'unchanged' : 'new';
    const before = then.pass / then.scored;
    const after = now.pass / now.scored;
    if (after < before && chanceOfSoFew(now, then) < CHANCE_BAR) return 'worse';
    if (after > before && chanceOfSoFew(then, now) < CHANCE_BAR) return 'better';
    if (before === 1 && after < 1) return 'slipped';
    return 'unchanged';
}

/** What share of the prompt tokens the host read from its cache, over the calls that reported one; null when none did. */
function cacheLine(calls: EvalCall[]): string | null {
    const reported = calls.filter((call) => call.cachedTokens !== null && call.cachedTokens !== undefined);
    const sent = reported.reduce((sum, call) => sum + call.promptTokens, 0);
    if (sent === 0) return null;
    const cached = reported.reduce((sum, call) => sum + (call.cachedTokens ?? 0), 0);
    return `The host read ${cached.toLocaleString('en-US')} of ${sent.toLocaleString('en-US')} prompt tokens from its cache (${Math.round((cached / sent) * 100)}%).`;
}

/** How worn each turn scene's replies read, from the played text: so an earlier report, written before this was counted, is read the same way. */
export function prose(report: EvalReport): { scene: string; prose: SceneProse }[] {
    return report.scenes
        .filter((scene) => (scene.kind ?? 'turn') === 'turn' || scene.kind === 'chat')
        .map((scene) => ({ scene: scene.name, replies: scene.samples.flatMap((sample) => (sample.text === null ? [] : (sample.replies ?? [sample.text]))), names: scene.names ?? [] }))
        .filter((scene) => scene.replies.length > 0)
        .map((scene) => ({ scene: scene.scene, prose: proseOf(scene.replies, scene.names) }));
}

/** The prose table: a number to watch from run to run, never a pass or a fail. */
function proseLines(report: EvalReport, earlier?: EvalReport): string[] {
    const rows = prose(report);
    if (rows.length === 0) return [];
    const before = earlier ? prose(earlier) : [];
    return [
        '',
        '## Prose',
        '',
        'Overused words and phrases a thousand words, over all of a scene’s samples (sam-paech/slop-score’s lists), and phrases two or more samples share. Not a check: a number to compare between runs.',
        '',
        `| Scene | Words | Overused a thousand |${earlier ? ' Before |' : ''} Most found | Shared between samples |`,
        `|---|---|---|${earlier ? '---|' : ''}---|---|`,
        ...rows.map(({ scene, prose: now }) => {
            const then = before.find((one) => one.scene === scene)?.prose;
            const versus = earlier ? ` ${then ? then.slopPerThousand.toFixed(1) : '-'} |` : '';
            const found = now.hits.map((hit) => `${hit.phrase} (${hit.count})`).join(', ') || '-';
            const shared = now.shared.map((phrase) => `"${phrase}"`).join('; ') || '-';
            return `| ${scene} | ${now.words} | ${now.slopPerThousand.toFixed(1)} |${versus} ${found} | ${shared} |`;
        }),
    ];
}

/**
 * The checks of `report` that have passed every scored sample of every saved run, this one
 * included, with how many of those runs scored them. A check nobody has seen fail on a real reply
 * has not yet shown it can catch what it was written for (.scratch/prompt-evals/spec.md,
 * "What a clean sheet does not say").
 */
export function neverFailed(report: EvalReport, saved: EvalReport[]): { scene: string; check: string; runs: number }[] {
    const all = [report, ...saved.filter((one) => one.startedAt !== report.startedAt)].map((one) => scores(one));
    return scores(report).flatMap((row) => {
        const rows = all.flatMap((one) => one.filter((other) => other.scene === row.scene && other.check === row.check && other.scored > 0));
        return rows.length > 0 && rows.every((one) => one.pass === one.scored) ? [{ scene: row.scene, check: row.check, runs: rows.length }] : [];
    });
}

/** Every report saved in `dir`, whatever its model. */
export function savedReports(dir: string): EvalReport[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
        .filter((file) => file.startsWith('eval-') && file.endsWith('.json'))
        .map((file) => JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as EvalReport);
}

const passed = (row: Score): string => `${row.pass} of ${row.scored}${row.notScored ? ` (${row.notScored} not scored)` : ''}`;

/** The scorecard: what the user reads. The played text stays in the JSON report. */
export function formatScorecard(report: EvalReport, earlier?: EvalReport, saved?: EvalReport[]): string {
    const before = earlier ? scores(earlier) : [];
    const rows = scores(report);
    const cache = cacheLine(report.calls);
    const lines = [
        `# Prompt eval run: ${evalModelName(report.model)}`,
        '',
        `Commit ${report.commit}${report.dirty ? ' with uncommitted changes' : ''}, ${report.samples} samples a scene, ${report.startedAt}.`,
        report.scenes.some((scene) => scene.kind === 'judge' || scene.kind === 'bond_stretch' || scene.kind === 'memory' || scene.kind === 'meanwhile')
            ? `Judge, Bond stretch, Memory and Meanwhile scenes are played on the background model (${BACKGROUND.id}), whatever the play model.`
            : '',
        report.thinking?.effort ? `The Characters thought first at ${report.thinking.effort} effort.` : '',
        report.thinking?.thoughtModel ? `Thoughts ran on ${PLAY_MODEL_CATALOGUE[report.thinking.thoughtModel].name}.` : '',
        report.checkReplies ? checkLine(report) : '',
        earlier ? `Compared with the run of ${earlier.startedAt} (commit ${earlier.commit}${earlier.dirty ? ', with uncommitted changes' : ''}).` : '',
        '',
        `| Scene | Check | Kind | Passed |${earlier ? ' Before | Change |' : ''}`,
        `|---|---|---|---|${earlier ? '---|---|' : ''}`,
        ...rows.map((row) => {
            const then = before.find((one) => one.scene === row.scene && one.check === row.check);
            const versus = earlier ? ` ${then ? `${then.pass} of ${then.scored}` : '-'} | ${compare(row, then)} |` : '';
            return `| ${row.scene} | ${row.check} | ${row.kind} | ${passed(row)} |${versus}`;
        }),
        '',
        `Total $${report.totalUsd.toFixed(5)} of a $${report.capUsd.toFixed(2)} cap, in ${report.calls.length} calls${report.stoppedAtCap ? ' (stopped at the cap: the scorecard is not complete)' : ''}.`,
        ...(cache ? [cache] : []),
        ...(timingLine(report.calls) ? [timingLine(report.calls)!] : []),
        ...proseLines(report, earlier),
    ];
    const failures = report.scenes.flatMap((scene) =>
        scene.samples.flatMap((sample, index) =>
            sample.text === null
                ? [`- ${scene.name}, sample ${index + 1}: the call failed: ${sample.error}`]
                : sample.results.filter((result) => result.outcome !== 'pass').map((result) => `- ${scene.name}, sample ${index + 1}, ${result.check}: ${result.outcome === 'fail' ? '' : 'not graded: '}${result.reason}`),
        ),
    );
    if (failures.length > 0) lines.push('', '## What did not pass', '', ...failures);
    const never = saved ? neverFailed(report, saved) : [];
    if (never.length > 0) {
        lines.push(
            '',
            '## Never failed yet',
            '',
            'These checks have passed every sample of every saved run, this one included. Nothing yet shows they catch what they were written for: a scene earns its place the first time it fails.',
            '',
            ...never.map((one) => `- ${one.scene}: ${one.check} (${one.runs} ${one.runs === 1 ? 'run' : 'runs'})`),
        );
    }
    return lines.filter((line, index) => line !== '' || lines[index - 1] !== '').join('\n');
}

/** One scorecard for the same scenes on several play models: a column a model. */
export function formatSideBySide(reports: EvalReport[]): string {
    const columns = reports.map((report) => scores(report));
    const rows: Score[] = [];
    for (const row of columns.flat()) {
        if (!rows.some((one) => one.scene === row.scene && one.check === row.check)) rows.push(row);
    }
    const first = reports[0];
    const total = reports.reduce((sum, report) => sum + report.totalUsd, 0);
    const calls = reports.reduce((sum, report) => sum + report.calls.length, 0);
    return [
        `# Prompt eval run: ${reports.map((report) => evalModelName(report.model)).join(' beside ')}`,
        '',
        `Commit ${first.commit}${first.dirty ? ' with uncommitted changes' : ''}, ${first.samples} samples a scene, ${first.startedAt}.`,
        `Judge and Memory scenes never use the play model, so they are played once, under ${evalModelName(first.model)}.`,
        '',
        `| Scene | Check | Kind | ${reports.map((report) => evalModelName(report.model)).join(' | ')} |`,
        `|---|---|---|${reports.map(() => '---|').join('')}`,
        ...rows.map((row) => {
            const cells = columns.map((column) => {
                const own = column.find((one) => one.scene === row.scene && one.check === row.check);
                return own ? passed(own) : '-';
            });
            return `| ${row.scene} | ${row.check} | ${row.kind} | ${cells.join(' | ')} |`;
        }),
        '',
        `Total $${total.toFixed(5)} of a $${first.capUsd.toFixed(2)} cap, in ${calls} calls${reports.some((report) => report.stoppedAtCap) ? ' (stopped at the cap: the scorecard is not complete)' : ''}.`,
    ].join('\n');
}

function stem(report: EvalReport): string {
    return `eval-${report.startedAt.replace(/[:.]/g, '-')}-${fileModel(report.model)}`;
}

/** A model as it goes in a report's file name: an Alibaba model's slash would make a folder. */
function fileModel(model: EvalModel): string {
    return model.replace('/', '-');
}

/** Writes the full report as JSON and the scorecard as Markdown in `dir`, and answers their paths. */
export function writeEvalReport(report: EvalReport, dir: string, earlier?: EvalReport, saved?: EvalReport[]): { json: string; scorecard: string } {
    mkdirSync(dir, { recursive: true });
    const json = path.join(dir, `${stem(report)}.json`);
    const scorecard = path.join(dir, `${stem(report)}.md`);
    writeFileSync(json, `${JSON.stringify(report, null, 4)}\n`);
    writeFileSync(scorecard, `${formatScorecard(report, earlier, saved)}\n`);
    return { json, scorecard };
}

/** The report to compare against: a named file, or with "last" the newest earlier one for the same model. */
export function earlierReport(against: string | undefined, dir: string, model: EvalModel): EvalReport | undefined {
    if (!against) return undefined;
    if (against !== 'last') {
        if (!existsSync(against)) throw new EvalRunRefused(`No report at ${against}.`);
        return JSON.parse(readFileSync(against, 'utf8')) as EvalReport;
    }
    if (!existsSync(dir)) return undefined;
    const newest = readdirSync(dir)
        .filter((file) => file.startsWith('eval-') && file.endsWith(`-${fileModel(model)}.json`))
        .sort()
        .at(-1);
    return newest ? (JSON.parse(readFileSync(path.join(dir, newest), 'utf8')) as EvalReport) : undefined;
}

/** The commit the prompt is read from, and whether the working tree has changes on top of it. */
export function gitState(): { commit: string; dirty: boolean } {
    try {
        const run = (args: string[]) => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
        return { commit: run(['rev-parse', '--short', 'HEAD']), dirty: run(['status', '--porcelain', '--untracked-files=no']) !== '' };
    } catch {
        return { commit: 'unknown', dirty: false };
    }
}

/** What the command asked for, read from `env` alone: no key, no network. Refuses what it cannot read. */
function asked(env: Record<string, string | undefined>): { scenes: EvalScene[]; models: EvalModel[]; samples: number; parallel: number; thinking?: EvalThinking; checkReplies: boolean } {
    const all = EVAL_SCENES.map((scene) => scene.name);
    const named = (env.EVAL_SCENES ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
    if (named.length === 0) throw new EvalRunRefused(`Name a scene: one of ${all.join(', ')}, or all.`);
    const unknown = named.find((name) => name !== 'all' && !all.includes(name));
    if (unknown) throw new EvalRunRefused(`Unknown scene "${unknown}". Name one of ${all.join(', ')}, or all.`);
    // A model only one host serves is played only on that host (.scratch/glm-flash-uncensored/spec.md).
    const host = env.EVAL_HOST || 'openrouter';
    const playable = PLAY_MODELS.filter((one) => (PLAY_MODEL_CATALOGUE[one].onlyOn?.host ?? host) === host);
    const model = env.EVAL_MODEL || playable[0];
    // An eval-only Alibaba model (eval-host.ts) is named beside a play model, comma-separated, for one side-by-side scorecard.
    const listed = model === 'all' ? [] : model.split(',').map((one) => one.trim());
    const unknownModel = listed.find((one) => !playable.includes(one as PlayModel) && !isAlibabaEvalModel(one) && !isNanoGptEvalModel(one));
    if (unknownModel !== undefined) throw new EvalRunRefused(`Unknown model "${unknownModel}". Name one of ${playable.join(', ')}, or all. Eval only, beside one: ${EVAL_ONLY_MODELS.join(', ')}.`);
    const offHost = host === 'nanogpt' ? undefined : listed.find((one) => isNanoGptEvalModel(one));
    if (offHost !== undefined) throw new EvalRunRefused(`${offHost} plays on NanoGPT only: start it with --host nanogpt.`);
    const samples = env.EVAL_SAMPLES ? Number(env.EVAL_SAMPLES) : EVAL_SAMPLES;
    if (!Number.isInteger(samples) || samples < 1 || samples > 10) throw new EvalRunRefused('Samples is a whole number from 1 to 10.');
    const parallel = env.EVAL_PARALLEL ? Number(env.EVAL_PARALLEL) : EVAL_PARALLEL;
    if (!Number.isInteger(parallel) || parallel < 1 || parallel > 8) throw new EvalRunRefused('Parallel calls is a whole number from 1 to 8.');
    const effort = env.EVAL_THINK || null;
    if (effort !== null && !isThinking(effort)) throw new EvalRunRefused(`Think is one of ${THINKING_EFFORTS.join(', ')}.`);
    const thoughtModel = env.EVAL_THOUGHT_MODEL || null;
    if (thoughtModel !== null && !playable.includes(thoughtModel as PlayModel)) throw new EvalRunRefused(`Unknown Thought model "${thoughtModel}". Name one of ${playable.join(', ')}.`);
    const thinking = effort || thoughtModel ? { effort: effort as ThinkingEffort | null, thoughtModel: thoughtModel as PlayModel | null } : undefined;
    return {
        ...(thinking ? { thinking } : {}),
        scenes: named.includes('all') ? EVAL_SCENES : EVAL_SCENES.filter((scene) => named.includes(scene.name)),
        models: model === 'all' ? playable : (listed as EvalModel[]),
        samples,
        parallel,
        checkReplies: env.EVAL_CHECK === 'yes',
    };
}

/** The scenes a model of the command plays: every scene on the first, and only those of the play model (turns, Chats, Thoughts) on the rest. */
function scenesFor(scenes: EvalScene[], index: number): EvalScene[] {
    return index === 0 ? scenes : scenes.filter((scene) => scene.kind === 'turn' || scene.kind === 'chat' || scene.kind === 'thought');
}

/** What the command would send and cost, in a sentence: said when it refuses for the spend flag. */
function costSentence(request: ReturnType<typeof asked>): string {
    const totals = request.models.map((model, index) => estimateEval(scenesFor(request.scenes, index), model, request.samples));
    const sum = (pick: (one: (typeof totals)[number]) => number) => totals.reduce((total, one) => total + pick(one), 0);
    const worst = sum((one) => one.worstUsd);
    const names = request.models.map((model) => evalModelName(model)).join(' and ');
    const capped = worst > EVAL_CAP_USD ? ` The $${EVAL_CAP_USD.toFixed(2)} cap stops it short if every call runs to its limit.` : '';
    return `The named scenes would send ${sum((one) => one.calls)} calls on ${names}: about $${sum((one) => one.expectedUsd).toFixed(3)}, at most $${worst.toFixed(3)}.${capped}`;
}

/**
 * The gate: no spend flag, no run. Then the scenes, the model and the key, and only then the
 * network. `env` carries EVAL_SPEND ("yes"), EVAL_SCENES (names, comma-separated, or "all"),
 * EVAL_MODEL (a play model, or "all" for each of them side by side; GLM-5.3 when unset),
 * EVAL_SAMPLES, EVAL_PARALLEL, EVAL_AGAINST ("last" or a report's path), EVAL_THINK (low, medium
 * or high: the Characters think first), EVAL_THOUGHT_MODEL (a play model for Thoughts), EVAL_CHECK ("yes": turn scenes with the Scene note and the Reply check) and OPENROUTER_API_KEY.
 */
export async function startEvalRun(
    env: Record<string, string | undefined>,
    deps: { fetch: FetchLike; reportDir: string; log(line: string): void; git?: () => { commit: string; dirty: boolean } },
): Promise<{ report: EvalReport; json: string; scorecard: string; runs: { report: EvalReport; json: string; scorecard: string }[]; sideBySide: string | null }> {
    if (env.EVAL_SPEND !== 'yes') {
        // What it would cost is worked out from the prompts alone; a request it cannot read is refused for the flag all the same.
        let cost = '';
        try {
            cost = ` ${costSentence(asked(env))}`;
        } catch {
            cost = '';
        }
        throw new EvalRunRefused(`The prompt eval run ${spendsWhat(env)}. Start it with --spend.${cost}`);
    }
    const request = asked(env);
    if (!env.OPENROUTER_API_KEY) {
        throw new EvalRunRefused('OPENROUTER_API_KEY is not set: the run reads it from the root .env.');
    }
    const problems = scenePromptProblems(request.scenes);
    if (problems.length > 0) throw new EvalRunRefused(problems.join('\n'));
    const earlier = request.models.map((model) => earlierReport(env.EVAL_AGAINST || undefined, deps.reportDir, model));
    const names = request.models.map((model) => evalModelName(model)).join(' and ');

    deps.log(`Prompt eval run on ${names}, ${request.scenes.length} scenes: at most $${EVAL_CAP_USD.toFixed(2)} of OpenRouter credit.`);
    const client = evalTextClient(env, deps.fetch);
    const git = (deps.git ?? gitState)();
    const runs: { report: EvalReport; json: string; scorecard: string }[] = [];
    // One cap for the whole command, however many models it plays.
    let spentUsd = 0;
    for (const [index, model] of request.models.entries()) {
        const scenes = scenesFor(request.scenes, index);
        if (scenes.length === 0) continue;
        const report = await runEval({ scenes, model, samples: request.samples, concurrency: request.parallel, spentUsd, client, git, thinking: request.thinking, checkReplies: request.checkReplies });
        spentUsd += report.totalUsd;
        const saved = savedReports(deps.reportDir);
        const files = writeEvalReport(report, deps.reportDir, earlier[index], saved);
        deps.log(formatScorecard(report, earlier[index], saved));
        deps.log(`Full report (with the played text): ${files.json}`);
        runs.push({ report, ...files });
    }
    let sideBySide: string | null = null;
    if (runs.length > 1) {
        sideBySide = path.join(deps.reportDir, `eval-${runs[0].report.startedAt.replace(/[:.]/g, '-')}-side-by-side.md`);
        const card = formatSideBySide(runs.map((run) => run.report));
        writeFileSync(sideBySide, `${card}\n`);
        deps.log(card);
    }
    return { ...runs[0], runs, sideBySide };
}
