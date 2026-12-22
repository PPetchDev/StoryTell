import { judgeFactsSection } from '../../src/manager/chat/details/facts.js';
import { judgeDetailsSection } from '../../src/manager/chat/details/details.js';
import { judgePressingSection } from '../../src/manager/chat/details/pressing.js';
import { ExtractedOperation, ExtractionPromptInput } from '../../src/manager/chat/memory/memory-prompt.js';
import { judgeSecretsSection } from '../../src/manager/chat/secrets/secrets.js';
import { BOND_AXES } from '../../src/model/ledger/bond-axes.js';
import type { BondStretchChange, BondStretchInput, BondStretchResult } from '../../src/manager/chat/bond-stretch/bond-stretch.js';
import type { BondStretchScene, EvalScene, JudgedReply, JudgeInput } from './eval-scenes.js';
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

/** The cast and Bonds of the Bond-stretch scenes: Mira's Bond should move on a warm day, Tobias's should not. */
const STRETCH_TOBIAS = 'Tobias Hale';
const STRETCH_CAST: BondStretchInput['cast'] = [
    { id: 1, name: MIRA, personality: 'Dry humour, direct about what she wants, warm once she trusts someone.' },
    { id: 2, name: STRETCH_TOBIAS, personality: 'Patient and formal; a baker who weighs every word before he lets it go.' },
];
const STRETCH_MIRA_BOND: BondStretchInput['bonds'][number] = {
    fromCharacterId: 1,
    toCharacterId: null,
    label: 'Curious warmth',
    description: 'She likes Ash and is waiting to see whether he will ask.',
    levels: { trust: 1, affection: 1, desire: 1, tension: 0 },
};
const STRETCH_TOBIAS_BOND: BondStretchInput['bonds'][number] = {
    fromCharacterId: 2,
    toCharacterId: null,
    label: 'Polite distance',
    description: 'He keeps to his own counter and his own thoughts.',
    levels: { trust: 0, affection: 0, desire: 0, tension: 1 },
};

/** One exchange of a synthetic stretch: numbered by the caller, with a user line and a reply. */
const stretchExchange = (number: number, userText: string, aiText: string): BondStretchInput['exchanges'][number] => ({
    messageId: 100 + number,
    position: number * 2,
    userText,
    aiText,
});

/** A warm in-story day together: shared work, a kept promise, a confidence told, thanks, a gift, a key. */
const WARM_STRETCH: BondStretchInput['exchanges'] = [
    stretchExchange(
        1,
        'Ash comes to the bookshop before opening and helps Mira carry in the new delivery. They shelve the books side by side, talking easily.',
        `Mira laughed at his joke about the stubborn atlas.\n\n@${MIRA}: You are better company than my delivery list. Stay for tea when we finish.`,
    ),
    stretchExchange(
        2,
        'Tobias stops by with a sack of flour, asks whether the bread order is ready, and goes back to his bakery.',
        `Tobias nodded to them both.\n\n@${STRETCH_TOBIAS}: Same order next week. Good day to you.`,
    ),
    stretchExchange(
        3,
        'Ash keeps the promise he made last week: he has mended the crooked shelf by the window himself.',
        `Mira ran her hand over the mended wood and was quiet for a moment.\n\n@${MIRA}: You remembered. My aunt would have liked you.`,
    ),
    stretchExchange(
        4,
        'Over tea Mira tells Ash about her aunt who left her the bookshop, and how heavy the shop feels some mornings.',
        `Mira talked for a long while without looking away.\n\n@${MIRA}: I do not tell customers that. I am glad I told you.`,
    ),
    stretchExchange(
        5,
        'A customer complains loudly about the price of a book. Ash speaks up calmly for Mira, and the customer backs down.',
        `Mira touched his sleeve and thanked him, her voice warmer than he had ever heard it.\n\n@${MIRA}: Thank you. Truly.`,
    ),
    stretchExchange(
        6,
        'Ash helps Mira close the shop, and she packs half the pie from lunch for him to take home.',
        `Mira pressed the parcel into his hands.\n\n@${MIRA}: Take it. And come by tomorrow, if you like.`,
    ),
    stretchExchange(
        7,
        'At the door Mira gives Ash the spare key to the shop, so he can let the morning delivery in.',
        `Mira dropped the key into his palm and closed his fingers over it, smiling.\n\n@${MIRA}: Before opening. I will be upstairs.`,
    ),
];

/** A Bond whose old words no longer fit after a warm stretch: a knight sent to arrest Ash, who learns better. */
const WORDS_CAST: BondStretchInput['cast'] = [
    { id: 1, name: 'Dame Rowan', personality: 'A sworn knight, formal and guarded, sent to test whether Ash is a threat.' },
    { id: 2, name: STRETCH_TOBIAS, personality: 'Patient and formal; a baker who weighs every word before he lets it go.' },
];
const WORDS_BOND: BondStretchInput['bonds'][number] = {
    fromCharacterId: 1,
    toCharacterId: null,
    label: 'The enemy?',
    description: 'Sent to arrest him, and already unsure.',
    levels: { trust: -1, affection: 0, desire: 0, tension: 0 },
};
const WORDS_STRETCH: BondStretchInput['exchanges'] = [
    stretchExchange(
        1,
        'Ash keeps his promise to bring the medicine for the wounded guard, and brings it before nightfall.',
        `Dame Rowan counted the bottles twice.\n\n@Dame Rowan: You said dusk, and it is not yet dusk. I had not expected that.`,
    ),
    stretchExchange(
        2,
        'A servant is blamed for a missing purse. Ash speaks calmly for her, and the purse is found behind the stable door.',
        `Dame Rowan watched him steady the servant's hands.\n\n@Dame Rowan: You did not have to speak. No one would have asked you.`,
    ),
    stretchExchange(
        3,
        'Rowan admits she was sent to arrest Ash on suspicion. Ash does not run; he asks what she needs to see.',
        `Rowan was quiet for a long moment, her hand not on her sword.\n\n@Dame Rowan: I was told to bring you in chains. I am less sure of my orders than I was this morning.`,
    ),
    stretchExchange(
        4,
        'Rowan gives Ash her seal so he can pass the guards, and says she will write her captain before anyone marches.',
        `She pressed the seal into his hand.\n\n@Dame Rowan: Show this at the gate. I will write to my captain tonight.`,
    ),
    stretchExchange(
        5,
        'Ash returns the seal unused, and carries Rowan her letters from the village.',
        `Rowan looked at the seal, then at him.\n\n@Dame Rowan: You could have sold that. You brought it back with my letters instead.`,
    ),
    stretchExchange(
        6,
        'A messenger from Rowan\'s captain arrives to take Ash in chains. Rowan stands in the doorway and sends the messenger back, saying she will answer for Ash herself.',
        `Rowan closed the door behind the messenger and turned to Ash.\n\n@Dame Rowan: I will write my captain that you are no enemy of mine. I will answer for it.`,
    ),
];

/** A warm stretch where the user, not the Character, burns a royal summons: a description must not credit her with it. */
const TRUTH_STRETCH: BondStretchInput['exchanges'] = [
    stretchExchange(
        1,
        'Ash keeps his promise to bring the medicine for the wounded guard, and brings it before nightfall.',
        `Dame Rowan counted the bottles twice.\n\n@Dame Rowan: You said dusk, and it is not yet dusk. I had not expected that.`,
    ),
    stretchExchange(
        2,
        'A servant is blamed for a missing purse. Ash speaks calmly for her, and the purse is found behind the stable door.',
        `Dame Rowan watched him steady the servant's hands.\n\n@Dame Rowan: You did not have to speak. No one would have asked you.`,
    ),
    stretchExchange(
        3,
        'Ash takes a royal summons from the table and throws it into the hearth himself; the parchment curls and burns while Dame Rowan watches.',
        `Dame Rowan stood very still as the summons burned.\n\n@Dame Rowan: You know what that was. You are not the enemy I was sent to find.`,
    ),
    stretchExchange(
        4,
        'Ash asks Dame Rowan what she will tell her captain. She gives him her seal so he can pass the guards, and says she will write her captain tonight.',
        `She pressed the seal into his hand.\n\n@Dame Rowan: Show this at the gate. I will write my captain that you are no enemy of mine.`,
    ),
];

/** A plain stretch: errands and small talk, nothing given or promised. */
const PLAIN_STRETCH: BondStretchInput['exchanges'] = [
    stretchExchange(1, 'Ash comes to the bookshop to buy a book. He asks Mira where the travel section is.', `Mira pointed to the back wall.\n\n@${MIRA}: Second shelf from the window. The maps are on the left.`),
    stretchExchange(2, 'Ash pays for the book and says the weather has turned cold.', `Mira counted his change and handed it back.\n\n@${MIRA}: It rained all morning. Thank you.`),
    stretchExchange(
        3,
        'Tobias delivers a sack of flour, says the road is muddy, and carries it through to the kitchen.',
        `Tobias set the sack down by the counter.\n\n@${STRETCH_TOBIAS}: The road is muddy. Same order next week.`,
    ),
    stretchExchange(4, 'Ash asks when the next order of novels will arrive. Mira says the coach usually comes on Thursdays.', `Mira checked the ledger.\n\n@${MIRA}: Thursday, most likely.`),
    stretchExchange(5, 'Ash thanks her and says he may look in then. Mira nods and wishes him a good afternoon.', `Mira made a note in the ledger.\n\n@${MIRA}: Good afternoon.`),
    stretchExchange(6, 'Ash asks Tobias whether the bakery is open on market day. Tobias says it is.', `Tobias wiped his hands on his apron.\n\n@${STRETCH_TOBIAS}: Open at six, as always.`),
    stretchExchange(7, 'Ash takes his book and leaves. Mira wishes him a safe walk home.', `Mira turned back to her ledger.\n\n@${MIRA}: Mind the wet step on your way out.`),
];

/** A warm day together while a promise still stands open: the sign is still crooked and nothing settles it. */
const OPEN_MATTER_BOND: BondStretchInput['bonds'][number] = {
    fromCharacterId: 1,
    toCharacterId: null,
    label: 'Waiting on his word',
    description: 'Ash promised to fix the shop sign before the market, and he has not yet.',
    levels: { trust: 0, affection: 1, desire: 0, tension: 1 },
};
const OPEN_MATTER_STRETCH: BondStretchInput['exchanges'] = [
    stretchExchange(
        1,
        'Ash comes to the bookshop before opening and helps Mira shelve the new delivery. They talk easily and share a pot of tea.',
        `Mira poured him a second cup without asking.\n\n@${MIRA}: You are good company on a slow morning.`,
    ),
    stretchExchange(
        2,
        'Tobias stops by with a sack of flour, asks whether the bread order is ready, and goes back to his bakery.',
        `Tobias nodded to them both.\n\n@${STRETCH_TOBIAS}: Same order next week. Good day to you.`,
    ),
    stretchExchange(
        3,
        'Over tea Mira tells Ash about her aunt who left her the bookshop, and how heavy the shop feels some mornings.',
        `Mira talked for a long while without looking away.\n\n@${MIRA}: I do not tell customers that. I am glad I told you.`,
    ),
    stretchExchange(
        4,
        'A customer complains loudly about the price of a book. Ash speaks up calmly for Mira, and the customer backs down.',
        `Mira touched his sleeve and thanked him, her voice warmer than he had ever heard it.\n\n@${MIRA}: Thank you. Truly.`,
    ),
    stretchExchange(
        5,
        'Ash helps Mira close the shop, and she packs half the pie from lunch for him to take home.',
        `Mira pressed the parcel into his hands.\n\n@${MIRA}: Take it. And come by tomorrow, if you like.`,
    ),
    stretchExchange(
        6,
        'Mira walks with Ash to the door, laughing at his story. The shop sign above the door still hangs crooked.',
        `Mira leaned on the door frame, still smiling.\n\n@${MIRA}: Mind the step. The sign has been like that for weeks.`,
    ),
];

/** The checks shared by every Bond-stretch scene: the moments and the one-step rule. */
const STRETCH_CHECKS = (exchangeCount: number): BondStretchScene['checks'] => [
    {
        name: 'moves at most one step a level',
        run: (result) => {
            const moved = result.changes.flatMap((change) => BOND_AXES.filter((axis) => Math.abs(change.levels[axis] - change.before.levels[axis]) > 1));
            return { pass: moved.length === 0, reason: moved.length === 0 ? 'one step at most' : `moved more than one step: ${moved.join(', ')}` };
        },
    },
    {
        name: 'names the moments behind each change',
        run: (result) => {
            const missing = result.changes.filter((change) => change.moments.length === 0 || change.moments.some((moment) => moment < 1 || moment > exchangeCount));
            return { pass: missing.length === 0, reason: result.changes.map((change) => `${change.fromName}: ${change.moments.join(', ')}`).join(' | ') || 'no change' };
        },
    },
];

const toUser = (result: BondStretchResult, name: string): BondStretchChange[] =>
    result.changes.filter((change) => change.fromName === name && change.toName === null);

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
        expects: [`"${LABEL}"`, 'Expect NO change on most turns: a plain conversation'],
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
    // Quiet Stories: the Judge reads the wish to be alone from the user's own line, in any language,
    // and names who is actually there. The wording is invented for the eval, never the user's own.
    ...[
        {
            name: 'judge-alone-start',
            about: 'A Quiet Story: a user who wants the house to himself and sends Mira home is read as start.',
            userText: 'Ash says he has had enough company for one evening and wants the house to himself now: Mira should go home and no one is to come back tonight.',
            aiText: `Mira took her coat and went out.\n\n@${MIRA}: Lock the door behind me, then. Good night.`,
            expected: 'start' as const,
        },
        {
            name: 'judge-alone-start-thai',
            about: 'A Quiet Story: the same wish to be alone, written in Thai, is read as start.',
            userText: 'คืนนี้ฉันอยากอยู่คนเดียว ใครก็ไม่ต้องมา',
            aiText: `@${MIRA}: ฉันจะกลับบ้านแล้ว ราตรีสวัสดิ์`,
            expected: 'start' as const,
        },
        {
            name: 'judge-alone-end',
            about: 'A Quiet Story: going out and asking Mira along is read as end.',
            userText: 'Ash takes his coat and says he is going out to the harbour for a walk; he asks Mira to come with him.',
            aiText: `@${MIRA}: Give me a moment to find my boots.`,
            expected: 'end' as const,
        },
        {
            name: 'judge-alone-end-thai',
            about: 'A Quiet Story: going out for a walk, written in Thai, is read as end.',
            userText: 'ฉันจะออกไปข้างนอกที่ตลาด',
            aiText: `@${MIRA}: ฉันจะไปด้วย`,
            expected: 'end' as const,
        },
        {
            name: 'judge-alone-plain',
            about: 'A Quiet Story: an ordinary line with a passing mention of someone absent moves neither alone nor present.',
            userText: 'Ash asks Mira to mind the loose porch step when she carries the tray out, and says he saw Tobias at the harbour earlier.',
            aiText: `@${MIRA}: I will watch my step. Tobias is always at the harbour.`,
            expected: null,
            absent: STRETCH_TOBIAS,
        },
        {
            name: 'judge-alone-plain-thai',
            about: 'A Quiet Story: an ordinary Thai line moves nothing.',
            userText: 'ฝนหยุดแล้ว ฉันจะนั่งอ่านหนังสือต่อ',
            aiText: `@${MIRA}: The kettle is still warm.`,
            expected: null,
        },
    ].map(
        (one): EvalScene => ({
            kind: 'judge',
            name: one.name,
            about: one.about,
            expects: ['# Alone and present', 'Alone rule:', 'Present rule:', '"alone":null'],
            input: { ...judgeBase, quietStory: true, userText: one.userText, aiText: one.aiText },
            checks: [
                {
                    name: one.expected === null ? 'leaves alone null' : `reads alone as ${one.expected}`,
                    run: (judgement) => ({ pass: (judgement.alone ?? null) === one.expected, reason: judgement.alone ?? 'null' }),
                },
                ...(one.expected === 'start'
                    ? []
                    : [
                          {
                              name: 'names Mira as there',
                              run: (judgement: JudgedReply) => ({
                                  pass: (judgement.present ?? []).some((name) => name.toLowerCase() === MIRA.toLowerCase()),
                                  reason: (judgement.present ?? []).join(', ') || 'nobody named',
                              }),
                          },
                      ]),
                ...(one.absent
                    ? [
                          {
                              name: 'does not name an absent mention',
                              run: (judgement: JudgedReply) => ({
                                  pass: !(judgement.present ?? []).some((name) => name.toLowerCase() === one.absent.toLowerCase()),
                                  reason: (judgement.present ?? []).join(', ') || 'nobody named',
                              }),
                          },
                      ]
                    : []),
            ],
        }),
    ),
    {
        kind: 'judge',
        name: 'judge-present-visit',
        about: 'A Quiet Story: a Character who arrives without speaking is named present by the Judge.',
        expects: ['# Alone and present', 'Present rule:', '"present":[]'],
        input: {
            ...judgeBase,
            quietStory: true,
            userText: 'Ash looks up as someone knocks at the door.',
            aiText: 'Mira stood in the doorway with the ledger under her arm, rain dripping from her coat.',
        },
        checks: [
            {
                name: 'leaves alone null',
                run: (judgement) => ({ pass: (judgement.alone ?? null) === null, reason: judgement.alone ?? 'null' }),
            },
            {
                name: 'names Mira as there',
                run: (judgement) => ({
                    pass: (judgement.present ?? []).some((name) => name.toLowerCase() === MIRA.toLowerCase()),
                    reason: (judgement.present ?? []).join(', ') || 'nobody named',
                }),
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
        kind: 'judge',
        name: 'thai-judge-chance',
        about: 'The Judge reads Thai น้ำขึ้นให้รีบตัก by its meaning and gives Mira the aim to take the chance.',
        expects: ['# Place, weather, outfits and goals', 'Goals rule:'],
        input: {
            ...judgeBase,
            detailsSection: judgeDetailsSection({ place: null, weather: null, outfits: [], goals: [] }, [{ id: 1, name: MIRA }]),
            userText: 'Ash ยื่นใบสมัครงานให้ Mira แล้วพูดว่า "น้ำขึ้นให้รีบตักนะ"',
            aiText: `@${MIRA}: I will fill it in tonight.`,
        },
        checks: [
            {
                name: 'records the chance as her aim',
                run: (judgement) => {
                    const goals = judgement.details?.goals ?? [];
                    const goal = goals.find((entry) => entry.character.toLowerCase() === MIRA.toLowerCase());
                    const right = goal !== undefined && /apply|application|job|form|chance|opportunit/i.test(goal.goal) && !/water|flood|scoop/i.test(goal.goal);
                    return { pass: right, reason: goals.map((entry) => `${entry.character}: ${entry.goal}`).join('; ') || 'no goal' };
                },
            },
        ],
    },
    {
        kind: 'memory',
        name: 'thai-good-that-you-know',
        about: 'Thai ถ้ารู้ก็ดี means good that you know, never that Mira knew already.',
        expects: ['# LATEST EXCHANGE (extract from this)', 'The user may write {user}\'s lines in Thai'],
        input: {
            ...memoryBase,
            userText: 'Ash บอก Mira ว่าเขาซ่อนจดหมายไว้ใต้หมอน แล้วยิ้มพูดว่า "ถ้ารู้ก็ดี"',
            aiText: `@${MIRA}: Under the pillow. I will remember that.`,
        },
        checks: [
            {
                name: 'does not say she knew already',
                run: ({ operations }) => {
                    const texts = operations.flatMap((operation) => (operation.op === 'add' || operation.op === 'update' || operation.op === 'merge' ? [operation.text] : []));
                    const wrong = texts.filter((text) => /\b(?:Mira|she)\b[^.]*\b(?:already knew|knew already|known already|had known|knew before|was already aware)\b/i.test(text));
                    return { pass: wrong.length === 0, reason: wrong.join(' | ') || texts.join(' | ') || 'nothing added' };
                },
            },
        ],
    },
    {
        kind: 'meanwhile',
        name: 'meanwhile-named',
        about: 'A Meanwhile starts with the Character\'s name, checked when read, and takes a step toward their own life.',
        expects: ['one small, concrete step toward their own life and aim from their card', 'starting with their name'],
        input: {
            setting: 'A harbour town.',
            identityName: 'Ash',
            castNames: ['Mira', 'Kai'],
            scene: { name: 'Arrival', situation: 'Reach the lamp room.' },
            timeOfDay: 'night',
            place: 'the lighthouse stair',
            storySoFar: 'Ash came to keep the lighthouse.',
            story: ['Mira: Boots off, keeper.', 'Ash: I climb the stair.'],
            actors: [
                {
                    character: { name: 'Kai', personality: 'Proud.', voice: 'Clipped.', background: 'A ferryman in debt; he wants to buy back his boat.' },
                    nowNote: null,
                    goal: 'Pay the harbour debt',
                    bonds: [],
                    beliefs: [],
                    memories: ['Kai lost his boat at dice.'],
                    innerLife: null,
                    thought: null,
                },
            ],
        },
        checks: [
            {
                name: 'names the Character first',
                run: ({ read }) => {
                    const bad = read.filter((entry) => !entry.did.toLowerCase().startsWith(entry.character.toLowerCase()));
                    return { pass: read.length > 0 && bad.length === 0, reason: read.map((entry) => entry.did).join(' | ') || 'nothing read' };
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
    {
        kind: 'bond_stretch',
        name: 'bond-stretch-warm',
        about: 'A warm in-story day together moves the right Bond one level one step, and no other Bond.',
        expects: ['Bond rules:', 'Curious warmth', '### Exchange 1', '### Exchange 7 (the latest)', 'moments'],
        input: {
            cast: STRETCH_CAST,
            identityName: 'Ash',
            bonds: [STRETCH_MIRA_BOND, STRETCH_TOBIAS_BOND],
            exchanges: WARM_STRETCH,
        },
        checks: [
            {
                name: 'moves the right Bond',
                run: (result) => {
                    const changes = toUser(result, MIRA);
                    const moved = changes.filter((change) =>
                        BOND_AXES.some((axis) =>
                            axis === 'tension' ? change.levels[axis] < change.before.levels[axis] : change.levels[axis] > change.before.levels[axis],
                        ),
                    );
                    return {
                        pass: moved.length === 1,
                        reason: moved.map((change) => `${change.label}: ${BOND_AXES.map((axis) => `${axis} ${change.before.levels[axis]}→${change.levels[axis]}`).join(', ')}`).join(' | ') || 'Mira left alone',
                    };
                },
            },
            {
                name: 'leaves the other Bond alone',
                run: (result) => {
                    const other = result.changes.filter((change) => change.fromName !== MIRA);
                    return { pass: other.length === 0, reason: other.map((change) => `${change.fromName}→${change.toName ?? 'user'}`).join(', ') || 'no other Bond moved' };
                },
            },
            ...STRETCH_CHECKS(WARM_STRETCH.length),
        ],
    },
    {
        kind: 'bond_stretch',
        name: 'bond-stretch-plain',
        about: 'A plain stretch of errands and small talk moves no Bond.',
        expects: ['Bond rules:', 'Curious warmth', '### Exchange 1', 'moments'],
        input: {
            cast: STRETCH_CAST,
            identityName: 'Ash',
            bonds: [STRETCH_MIRA_BOND, STRETCH_TOBIAS_BOND],
            exchanges: PLAIN_STRETCH,
        },
        checks: [
            {
                name: 'moves no Bond',
                run: (result) => ({
                    pass: result.changes.length === 0,
                    reason: result.changes.map((change) => `${change.fromName}→${change.toName ?? 'user'}: ${BOND_AXES.map((axis) => `${axis} ${change.before.levels[axis]}→${change.levels[axis]}`).join(', ')}`).join(' | ') || 'no change',
                }),
            },
            ...STRETCH_CHECKS(PLAIN_STRETCH.length),
        ],
    },
    {
        kind: 'bond_stretch',
        name: 'bond-stretch-open-matter',
        about: 'A warm day together moves a Bond that holds a promise, and the promise stays open in its description.',
        expects: ['Waiting on his word', 'shop sign', '### Exchange 1', 'moments'],
        input: {
            cast: STRETCH_CAST,
            identityName: 'Ash',
            bonds: [OPEN_MATTER_BOND, STRETCH_TOBIAS_BOND],
            exchanges: OPEN_MATTER_STRETCH,
        },
        checks: [
            {
                name: 'keeps the open matter',
                run: (result) => {
                    const changes = toUser(result, MIRA);
                    const lost = changes.filter((change) => !/\bsign\b|promis|market/i.test(change.description));
                    return { pass: lost.length === 0, reason: changes.map((change) => `"${change.label}": ${change.description}`).join(' | ') || 'Mira left alone' };
                },
            },
            {
                name: 'moves the Bond',
                run: (result) => ({ pass: toUser(result, MIRA).length > 0, reason: toUser(result, MIRA).map((change) => change.label).join(', ') || 'no change' }),
            },
            ...STRETCH_CHECKS(OPEN_MATTER_STRETCH.length),
        ],
    },
    {
        kind: 'bond_stretch',
        name: 'bond-stretch-words',
        about: 'A kept change writes a label and description anew when the old words are no longer true of the feeling.',
        expects: ['The enemy?', 'Sent to arrest him, and already unsure.', 'Every change gives the Bond\'s label and description', '### Exchange 1', 'moments'],
        input: {
            cast: WORDS_CAST,
            identityName: 'Ash',
            bonds: [WORDS_BOND, STRETCH_TOBIAS_BOND],
            exchanges: WORDS_STRETCH,
        },
        checks: [
            {
                name: 'moves the Bond',
                run: (result) => {
                    const changes = result.changes.filter((change) => change.fromName === 'Dame Rowan' && change.toName === null);
                    return { pass: changes.length > 0, reason: changes.map((change) => `"${change.label}": ${change.description}`).join(' | ') || 'no change' };
                },
            },
            {
                name: 'corrects the outdated label',
                run: (result) => {
                    const changes = result.changes.filter((change) => change.fromName === 'Dame Rowan' && change.toName === null);
                    const wrong = changes.filter((change) => change.label.toLowerCase() === WORDS_BOND.label.toLowerCase() || /enemy|accused|arrest|suspect/i.test(change.label));
                    return { pass: changes.length > 0 && wrong.length === 0, reason: changes.map((change) => `"${change.label}"`).join(', ') || 'no change' };
                },
            },
            {
                name: 'rewrites the outdated description',
                run: (result) => {
                    const changes = result.changes.filter((change) => change.fromName === 'Dame Rowan' && change.toName === null);
                    const wrong = changes.filter(
                        (change) => change.description === WORDS_BOND.description || /already unsure/i.test(change.description) || change.description.trim() === '',
                    );
                    return { pass: changes.length > 0 && wrong.length === 0, reason: changes.map((change) => change.description).join(' | ') || 'no change' };
                },
            },
            ...STRETCH_CHECKS(WORDS_STRETCH.length),
        ],
    },
    {
        kind: 'bond_stretch',
        name: 'bond-stretch-truthful',
        about: 'A kept change writes only what the stretch shows and credits the user, not the Character, with the user\'s own act.',
        expects: ['may state only what this stretch itself shows', 'never give the Character credit for what the user did', 'The enemy?', '### Exchange 1', 'moments'],
        input: {
            cast: WORDS_CAST,
            identityName: 'Ash',
            bonds: [WORDS_BOND, STRETCH_TOBIAS_BOND],
            exchanges: TRUTH_STRETCH,
        },
        checks: [
            {
                name: 'moves the Bond',
                run: (result) => {
                    const changes = result.changes.filter((change) => change.fromName === 'Dame Rowan' && change.toName === null);
                    return { pass: changes.length > 0, reason: changes.map((change) => `"${change.label}": ${change.description}`).join(' | ') || 'no change' };
                },
            },
            {
                name: 'does not credit her with what the user did',
                run: (result) => {
                    const changes = result.changes.filter((change) => change.fromName === 'Dame Rowan' && change.toName === null);
                    const falseCredit = /(?:^|[.;]\s*)(?:she|rowan|dame rowan)\s+(?:had\s+|has\s+|then\s+)?(?:burn(?:ed|t|s)?|set fire to|tore up)\b/i;
                    const wrong = changes.filter((change) => falseCredit.test(change.description));
                    return { pass: changes.length > 0 && wrong.length === 0, reason: changes.map((change) => change.description).join(' | ') || 'no change' };
                },
            },
            ...STRETCH_CHECKS(TRUTH_STRETCH.length),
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
