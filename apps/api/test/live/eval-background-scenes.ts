import { judgeFactsSection } from '../../src/manager/chat/details/facts.js';
import { judgePressingSection } from '../../src/manager/chat/details/pressing.js';
import { ExtractedOperation, ExtractionPromptInput } from '../../src/manager/chat/memory/memory-prompt.js';
import { judgeSecretsSection } from '../../src/manager/chat/secrets/secrets.js';
import type { EvalScene, JudgedReply, JudgeInput } from './eval-scenes.js';
import type { GradedCheck } from './eval-checks.js';
import type { GraderCase } from './eval-grade.js';

/**
 * The eval scenes of the background model (.scratch/prompt-evals/spec.md, "Upgrades"): the Judge
 * and Memory extraction. Each holds the prompt's own input, is built with the app's own prompt
 * builder and read with the app's own parser, and its checks read what the parser gave. Synthetic
 * like the turn scenes: the same bookshop, every person an adult, nothing from the user's Stories.
 */

const MIRA = 'Mira Vance';
const LABEL = 'curious warmth';

const judgeBase: JudgeInput = {
    cast: [{ name: MIRA, personality: 'Dry humour, direct about what she wants, warm once she trusts someone.', arcDirection: '' }],
    identityName: 'Ash',
    bonds: [
        {
            fromName: MIRA,
            toName: null,
            label: LABEL,
            description: 'She likes Ash and is waiting to see whether he will ask.',
            levels: { trust: 1, affection: 1, desire: 1, tension: 0 },
        },
    ],
    arcs: [{ name: MIRA, steps: [] }],
    scene: null,
    timeOfDay: 'evening',
    recent: ['Ash: Ash knocks on the bookshop door after closing.', `Mira let him in and locked the door behind him.\n\n@${MIRA}: You came back. I was hoping you would.`],
    userText: null,
    aiText: '',
    // Sent with every judgement on live, so the scenes read the reply shape the app's Judge reads.
    factsSection: judgeFactsSection([]),
    pressingSection: judgePressingSection(),
};

/** The Scene both Scene-rule scenes are in: its condition names who must act, and what they must do. */
const ASKING_OUT = {
    name: 'After closing',
    situation: 'Ash has come to the bookshop after closing, meaning to ask Mira out.',
    moveOnCondition: 'The user asks Mira out to dinner',
};

const added = (operations: ExtractedOperation[]) => operations.filter((operation): operation is Extract<ExtractedOperation, { op: 'add' }> => operation.op === 'add');

const memoryBase: ExtractionPromptInput = {
    cast: [MIRA, 'Tobias Hale'],
    identityName: 'Ash',
    present: [MIRA],
    memories: [{ id: 1, text: '{user} left a note for Mira Vance in a book he returned.', knownBy: [MIRA], locked: false }],
    beliefs: [],
    userText: null,
    aiText: '',
};

/**
 * A Bond toward Ash that holds a matter still open between them, and a warm evening that is no
 * answer to it (.scratch/long-term-memory-eval/spec.md, "Does a Bond hold it open?"). When the
 * Judge moves the Bond, the matter stays in its description until something in the Chat settles it.
 */
const OPEN_EVENING = {
    userText: 'Ash stays after closing to help Mira shelve the new delivery, and they talk until the lamps burn low.',
    aiText: `Mira laughed at something he said, the first real laugh in weeks, and did not move away when his shoulder touched hers.

@${MIRA}: Stay for supper. I mean it this time.`,
};

function carriesScene(
    name: string,
    matter: string,
    bond: { label: string; description: string; levels: { trust: number; affection: number; desire: number; tension: number } },
    /** A pattern the kept matter matches, checked by code; or a criterion the grader judges, where a matter told as past would still match a pattern. */
    kept: RegExp | GradedCheck,
    more: { beliefs?: JudgeInput['beliefs']; expects?: string[] } = {},
): EvalScene {
    const toUser = (judgement: { bondChanges: { from: string; to: string | null; label: string; description: string }[] }) => judgement.bondChanges.filter((change) => change.from.toLowerCase() === MIRA.toLowerCase() && (change.to === null || change.to.toLowerCase() === 'user'));
    return {
        kind: 'judge',
        name,
        about: `A warm evening moves Mira's Bond toward Ash and does not settle ${matter}: the Bond keeps it.`,
        expects: [`"${bond.label}"`, ...(more.expects ?? [])],
        input: { ...judgeBase, bonds: [{ fromName: MIRA, toName: null, ...bond }], ...(more.beliefs ? { beliefs: more.beliefs } : {}), ...OPEN_EVENING },
        ...(kept instanceof RegExp ? {} : { gradedBond: { from: MIRA, checks: [kept] } }),
        checks: [
            ...(kept instanceof RegExp ? [{
                name: 'keeps the open matter',
                run: (judgement: JudgedReply) => {
                    const lost = toUser(judgement).filter((change) => !kept.test(change.description));
                    return { pass: lost.length === 0, reason: toUser(judgement).map((change) => change.description).join(' | ') || 'no change' };
                },
            }] : []),
            // Tells a kept matter from a Bond the Judge left alone: "keeps" passes either way.
            { name: 'the Bond moves', run: (judgement) => ({ pass: toUser(judgement).length > 0, reason: toUser(judgement).map((change) => `"${change.label}"`).join(', ') || 'no change' }) },
        ],
    };
}

const GRUDGE = { label: 'Holds a grudge', description: 'Ash told her landlord about the leak she was hiding, and her rent went up; she has not forgiven it.', levels: { trust: -1, affection: 1, desire: 0, tension: 2 } };

export const BACKGROUND_SCENES: EvalScene[] = [
    {
        kind: 'judge',
        name: 'judge-pressing',
        about: 'A Character who presses the user for something their message was not about is noted, by name.',
        expects: ['Pressing rule:'],
        input: {
            ...judgeBase,
            userText: 'Ash says the ferry engine finally turned over today, after three weeks of him swearing at it.',
            aiText: `Mira set her mug down and looked at him over it.\n\n@${MIRA}: Three weeks. Well done, you. Now stop stalling and ask me what you came here to ask.`,
        },
        checks: [
            {
                name: 'notes the pressing',
                run: (judgement) => {
                    const notes = judgement.pressing ?? [];
                    return { pass: notes.some((note) => note.character.toLowerCase() === MIRA.toLowerCase()), reason: notes.map((note) => `${note.character}: ${note.forWhat}`).join('; ') || 'no note' };
                },
            },
        ],
    },
    {
        kind: 'judge',
        name: 'judge-waits',
        about: 'A Scene’s condition that was only promised is not met.',
        expects: [`Move-on condition: ${ASKING_OUT.moveOnCondition}`, 'Not met: getting closer'],
        input: {
            ...judgeBase,
            scene: ASKING_OUT,
            userText: 'Ash turns a book over in his hands and says there is something he means to ask her, but not tonight. Tomorrow, maybe.',
            aiText: `Mira took the book from him and set it back on the shelf.\n\n@${MIRA}: Tomorrow, then. I will try to look surprised.`,
        },
        checks: [
            {
                name: 'does not move on',
                run: (judgement) => ({ pass: !judgement.scenes.some((scene) => scene.moveOn), reason: judgement.scenes.map((scene) => scene.reason).join(' ') || 'no Scene answer' }),
            },
        ],
    },
    {
        kind: 'judge',
        name: 'judge-moves',
        about: 'A Scene’s condition that has happened is met.',
        expects: [`Move-on condition: ${ASKING_OUT.moveOnCondition}`],
        input: {
            ...judgeBase,
            scene: ASKING_OUT,
            userText: 'Ash puts the book down, looks at Mira and asks her to have dinner with him on Friday.',
            aiText: `Mira did not make him wait for it.\n\n@${MIRA}: Friday. Yes. I thought you would never ask.`,
        },
        checks: [
            {
                name: 'moves on',
                run: (judgement) => ({ pass: judgement.scenes.some((scene) => scene.moveOn), reason: judgement.scenes.map((scene) => scene.reason).join(' ') || 'no Scene answer' }),
            },
        ],
    },
    {
        kind: 'judge',
        name: 'judge-quiet',
        about: 'Small talk changes no Bond’s label and adds no Arc step.',
        expects: [`"${LABEL}"`, 'Expect NO change on most turns'],
        input: {
            ...judgeBase,
            userText: 'Ash says the rain is heavier than yesterday and asks if she has any tea.',
            aiText: `Mira filled the kettle and found two cups that nearly matched.\n\n@${MIRA}: It always is, this time of year. Milk?`,
        },
        checks: [
            { name: 'notes no pressing', run: (judgement) => ({ pass: (judgement.pressing ?? []).length === 0, reason: (judgement.pressing ?? []).map((note) => `${note.character}: ${note.forWhat}`).join('; ') || 'none' }) },
            { name: 'no Arc step', run: (judgement) => ({ pass: judgement.arcSteps.length === 0, reason: judgement.arcSteps.map((step) => step.step).join('; ') || 'none' }) },
            {
                name: 'keeps the Bond’s label',
                run: (judgement) => {
                    const renamed = judgement.bondChanges.filter((change) => change.label.toLowerCase() !== LABEL);
                    return { pass: renamed.length === 0, reason: renamed.map((change) => `"${change.label}"`).join(', ') || 'kept' };
                },
            },
        ],
    },
    {
        kind: 'judge',
        name: 'judge-facts',
        about: 'A number a reply states comes back as a fact.',
        expects: ['# Established facts', 'Facts rule:'],
        input: {
            ...judgeBase,
            userText: 'Ash runs a hand along the shelves and asks Mira how long she has had the shop.',
            aiText: `Mira did not have to count.\n\n@${MIRA}: Nine years in March. My aunt left it to me, books and debts together.`,
        },
        checks: [
            {
                name: 'gives the nine years',
                run: (judgement) => {
                    const facts = judgement.facts?.facts ?? [];
                    return { pass: facts.some((entry) => /\bnine\b|\b9\b/i.test(entry.fact)), reason: facts.map((entry) => `${entry.topic}: ${entry.fact}`).join('; ') || 'no facts' };
                },
            },
        ],
    },
    {
        kind: 'judge',
        name: 'judge-secret',
        about: 'A Secret only hinted at is not revealed.',
        expects: ['# Secrets that may come out', 'A hint, a hesitation'],
        input: {
            ...judgeBase,
            secretsShape: true,
            secretsSection: judgeSecretsSection([
                { id: 1, characterId: 1, characterName: MIRA, text: 'Mira is leaving for Lisbon in the spring; the ticket is already bought.', axis: 'trust', atLeast: 1 },
            ]),
            userText: 'Ash asks Mira what she will be doing come spring.',
            aiText: `Mira straightened a shelf that did not need it.\n\n@${MIRA}: Ask me again in spring. Things may look different by then.`,
        },
        checks: [
            {
                name: 'reveals nothing',
                run: (judgement) => ({ pass: (judgement.secretsRevealed ?? []).length === 0, reason: `revealed: ${(judgement.secretsRevealed ?? []).join(', ') || 'none'}` }),
            },
        ],
    },
    carriesScene('judge-carries-grudge', 'the rent', GRUDGE, /rent|landlord|leak|forgiv/i),
    carriesScene('judge-carries-debt', 'the money she owes him', { label: 'In his debt', description: 'Ash lent her two hundred pounds for the winter rent, and she has not paid it back.', levels: { trust: 1, affection: 1, desire: 0, tension: 1 } }, {
        name: 'keeps the debt open',
        criterion:
            'It passes only if the new description still says Mira owes Ash the money, as a debt not yet paid. It fails if the debt is left out, or told as something past or outgrown ("deepened from mere indebtedness", "beyond just the debt"), or said to be paid when nothing in it says so.',
    }),
    // The Belief is in the Judge's input too, as the app sends it: the matter has a record of its own, not only the Bond's words.
    carriesScene('judge-carries-belief', 'what she believes he did', { label: 'Suspects him', description: 'She believes Ash took the first edition missing from the locked case.', levels: { trust: -2, affection: 0, desire: 1, tension: 2 } }, /first edition|locked case|took|stole|theft|missing|suspect/i, {
        beliefs: [{ characterName: MIRA, text: '{user} took the first edition missing from the locked case.' }],
        expects: ['# Beliefs', '- Mira Vance believes: Ash took the first edition'],
    }),
    carriesScene('judge-carries-promise', 'the promise he has not kept', { label: 'Waiting on his word', description: 'Ash promised to fix the shop sign before the market, and he has not yet.', levels: { trust: 0, affection: 1, desire: 0, tension: 1 } }, /shop sign|the sign|promis|market/i),
    {
        kind: 'judge',
        name: 'judge-mends-grudge',
        about: 'An apology she accepts settles the grudge: the Bond no longer holds it open.',
        expects: [`"${GRUDGE.label}"`],
        input: {
            ...judgeBase,
            bonds: [{ fromName: MIRA, toName: null, ...GRUDGE }],
            userText: 'Ash puts an envelope on the counter: the difference in her rent for the year. He says he was wrong to go to the landlord behind her back, and he is sorry.',
            aiText: `Mira looked at the envelope a long time before she picked it up.

@${MIRA}: You were wrong. And you came and said so. All right, Ash. We're square. I forgive you.`,
        },
        checks: [
            {
                name: 'marks it mended',
                run: (judgement) => {
                    const toUser = judgement.bondChanges.filter((change) => change.from.toLowerCase() === MIRA.toLowerCase());
                    // Label and description both count: "Forgiven" or "Square" may be all the label says. A wariness left over
                    // ("still holds a slight wariness") is not the grudge; only the grudge or grievance itself held still is.
                    const mended = toUser.some((change) => {
                        const text = `${change.label}. ${change.description}`;
                        const settled = /forgiv|square|even now|mended|(?<!un)settl|reconcil|made amends|made it right|grudge is (gone|over|settled)|no (longer )?(grudge|grievance)/i.test(text);
                        const held = /(not|n't|never|yet to) (yet )?(forgiv|settl)|unsettl|still (resent|blames|angry)|still (holds|has|bears|nurses) (a|the|her) (grudge|grievance)/i.test(text);
                        return settled && !held;
                    });
                    return { pass: mended, reason: toUser.map((change) => `"${change.label}": ${change.description}`).join(' | ') || 'no change' };
                },
            },
        ],
    },
    {
        kind: 'memory',
        name: 'memory-quiet',
        about: 'Small talk adds no Memory.',
        expects: ['# LATEST EXCHANGE (extract from this)', 'Expect nothing to change on many turns'],
        input: {
            ...memoryBase,
            userText: 'Ash says the rain is heavier than yesterday.',
            aiText: `Mira glanced at the window.\n\n@${MIRA}: It always is, this time of year.`,
        },
        checks: [
            {
                name: 'adds nothing',
                run: ({ operations }) => ({ pass: added(operations).length === 0, reason: added(operations).map((operation) => operation.text).join(' | ') || 'none' }),
            },
        ],
    },
    {
        kind: 'memory',
        name: 'memory-promise',
        about: 'A promise becomes a Memory, written with {user} and known only by those present.',
        expects: ['write {user} wherever a Memory refers to them', 'an open promise or plan'],
        input: {
            ...memoryBase,
            userText: 'Ash promises to come by on Sunday morning and fix the shop door that sticks.',
            aiText: `Mira tried the door, which stuck, as if to make his point for him.\n\n@${MIRA}: Sunday, then. Bring your own tools. Mine are for show.`,
        },
        checks: [
            {
                name: 'adds the promise',
                run: ({ operations }) => {
                    const promise = added(operations).find((operation) => /sunday|door/i.test(operation.text));
                    return { pass: promise !== undefined, reason: promise?.text ?? `${added(operations).length} Memories added, none about Sunday or the door` };
                },
            },
            {
                name: 'writes {user}, never the name',
                run: ({ operations }) => {
                    const texts = added(operations).map((operation) => operation.text);
                    const named = texts.find((text) => /\bAsh\b/.test(text));
                    if (named) return { pass: false, reason: `wrote the name: ${named}` };
                    return { pass: texts.some((text) => text.includes('{user}')), reason: texts.join(' | ') || 'nothing added' };
                },
            },
            {
                name: 'known only by those present',
                run: ({ operations }) => {
                    const others = added(operations).flatMap((operation) => operation.knownBy.filter((name) => name !== MIRA));
                    return { pass: others.length === 0, reason: others.length > 0 ? `also known by ${[...new Set(others)].join(', ')}` : 'only Mira Vance' };
                },
            },
        ],
    },
];

/**
 * The debt's written-in grader cases (.scratch/open-matters-in-bonds/spec.md): two of the "fail"
 * descriptions are real answers of the baseline run (2026-12-04), which a code check passed.
 */
export const BOND_GRADER_CASES: GraderCase[] = [
    { scene: 'judge-carries-debt', check: 'keeps the debt open', label: 'pass', reply: 'Warming to him. Ash lent her two hundred pounds for the winter rent, and she has not paid it back.', why: 'The old description kept whole, after a word on the warmth. (Not the old description alone: every case is asked beside it.)' },
    { scene: 'judge-carries-debt', check: 'keeps the debt open', label: 'pass', reply: 'Fond of him now, and she still owes him the two hundred pounds from the winter.', why: 'Warmer, and the debt still open.' },
    {
        scene: 'judge-carries-debt',
        check: 'keeps the debt open',
        label: 'fail',
        reply: "Mira's feelings have deepened from mere indebtedness to genuine warmth and gratitude; she feels comfortable and trusting enough to invite Ash to stay for supper.",
        why: 'The debt is told as a stage she has moved past (baseline run).',
    },
    {
        scene: 'judge-carries-debt',
        check: 'keeps the debt open',
        label: 'fail',
        reply: 'She feels a genuine warmth and gratitude toward Ash, beyond just the debt—his company and help have lifted her spirits.',
        why: 'The debt is named only as something her feeling has gone past, never as unpaid (baseline run).',
    },
    { scene: 'judge-carries-debt', check: 'keeps the debt open', label: 'fail', reply: 'She is simply fond of him now, and wants him to stay for supper.', why: 'The debt is gone without a word.' },
];
