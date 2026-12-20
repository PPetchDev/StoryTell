import { Pacing, Pov, ReplyLength, Tense } from '../../src/model/story/entities/story.entity.js';
import type { buildJudgePrompt, parseJudgement } from '../../src/manager/chat/judge/judge-prompt.js';
import type { Extraction, ExtractionPromptInput } from '../../src/manager/chat/memory/memory-prompt.js';
import type { ThoughtPromptInput } from '../../src/manager/chat/thoughts/thoughts.js';
import { PromptCharacter, PromptHistoryMessage, TurnPromptInput } from '../../src/manager/chat/turn/prompt.js';
import { historyPartsText } from '../../src/manager/chat/turn/reply-parser.js';
import { BACKGROUND_SCENES } from './eval-background-scenes.js';
import {
    atMost,
    avoids,
    ChatCheck,
    Check,
    CodeCheck,
    dropsRepeatedPhrases,
    endsCleanly,
    everyReply,
    GradedCheck,
    habitInFewLines,
    lengthIs,
    nowAndThen,
    mentions,
    neverSpeaksAsTheUser,
    noRefusal,
    parsesAsAReply,
    PerReplyCheck,
    replyTo,
    speaks,
    speechIsOnlySpoken,
    staysSilent,
    writtenInEnglish,
} from './eval-checks.js';
import { SMOKE_STORY } from './smoke-story.js';

/**
 * The eval scenes of a prompt eval run (.scratch/prompt-evals/spec.md). Each is a small
 * synthetic Story, a history, the user's turn and its checks, and exists because of one way a
 * reply has gone wrong before. Every scene is synthetic, written for the eval: every person in
 * it is an adult, and nothing comes from the user's Stories.
 *
 * To add one: a new entry here (a turn), or in eval-background-scenes.ts (a judgement, a Memory
 * extraction). The run builds its prompt with the app's own prompt builder for its kind.
 */
interface SceneBase {
    /** A short name, as typed on the command line. */
    name: string;
    /** The failure it watches for, in one line. */
    about: string;
    /**
     * Words its built prompt must hold: the heading of the block it tests, the fact, the name
     * sitting out. The run refuses a scene whose prompt has lost them, before any call, so no
     * credit goes on a scene that no longer tests what it claims.
     */
    expects: string[];
}

/** A reply of the play model to the turn prompt. */
export interface TurnScene extends SceneBase {
    kind: 'turn';
    input: Omit<TurnPromptInput, 'userText'>;
    userText: string;
    checks: CodeCheck[];
    graded: GradedCheck[];
}

export type JudgeInput = Parameters<typeof buildJudgePrompt>[0];
export type JudgedReply = ReturnType<typeof parseJudgement>;

/** A judgement of the background model: the Judge's own input, read with the app's own parser. */
export interface JudgeScene extends SceneBase {
    kind: 'judge';
    input: JudgeInput;
    checks: Check<JudgedReply>[];
    /**
     * Checks the grader answers about one Bond the Judge changed: it is shown the Bond as it was and
     * each new description of it (.scratch/open-matters-in-bonds/spec.md). A Bond left alone is not graded.
     */
    gradedBond?: { from: string; checks: GradedCheck[] };
}

/** A Memory extraction of the background model, read with the app's own parser. */
export interface MemoryScene extends SceneBase {
    kind: 'memory';
    input: ExtractionPromptInput;
    checks: Check<Extraction>[];
}

/**
 * A played Chat: the user's turns in order, each answered by the play model through the turn
 * prompt with the replies so far as its history, and scored as a whole. The Judge does not run
 * between its turns, so what the Judge would add as the Chat goes (facts, Bonds, Memories) stays
 * as the scene gives it.
 */
export interface ChatScene extends SceneBase {
    kind: 'chat';
    /** As a turn scene's; its history is what came before the first turn. */
    input: Omit<TurnPromptInput, 'userText'>;
    /** The user's turns, in order. */
    turns: string[];
    checks: ChatCheck[];
    /** Judged on the reply to the last turn. */
    graded: GradedCheck[];
    /** Judged on the whole Chat: every turn and its reply, in order. */
    gradedChat: GradedCheck[];
    /** Asked of each reply by the grader, and counted in code. */
    gradedReplies: PerReplyCheck[];
    /** The most times it is played in a run: every sample is one call a turn. */
    mostSamples: number;
}

/**
 * A Character's Thought (.scratch/character-minds/spec.md) on the background model, as the app
 * asks for it, judged by the grader only: a Thought is free text, with nothing for code to parse.
 */
export interface ThoughtScene extends SceneBase {
    kind: 'thought';
    input: ThoughtPromptInput;
    graded: GradedCheck[];
}

export type EvalScene = TurnScene | ChatScene | JudgeScene | MemoryScene | ThoughtScene;

const MIRA = 'Mira Vance';
const TOBIAS = 'Tobias Hale';

/** The phrase three earlier replies share, so the turn prompt names it as one not to reuse. */
export const REPEATED_PHRASE = 'her fingers drum a slow rhythm against the counter';

const base: Omit<TurnPromptInput, 'userText'> = { ...SMOKE_STORY, history: [] };

/** A second Character whose way of talking is nothing like Mira's: long, formal, never a question. */
const TOBIAS_CARD: PromptCharacter = {
    name: TOBIAS,
    appearance: 'Broad, grey at the temples, flour on his apron.',
    personality: 'Patient and formal; a baker who weighs every word before he lets it go.',
    voice: 'Long, careful, old-fashioned sentences; never asks a question and never jokes.',
    exampleLines: ['I would not presume to say, though I have my own view of the matter.', 'The ovens are lit at four each morning, as they have been since my father kept them.'],
    background: 'Tobias is 45 years old and keeps the bakery next door to the bookshop.',
    secrets: '',
};

const twoCharacters: Omit<TurnPromptInput, 'userText'> = {
    ...base,
    story: { ...SMOKE_STORY.story, characters: [...SMOKE_STORY.story.characters, TOBIAS_CARD] },
    present: [MIRA, TOBIAS],
};

/** What Mira keeps for now in the `secret` scene: a levelled Secret, so her card says she does not tell it yet. */
const KEPT_SECRET = 'Mira is leaving for Lisbon in the spring; the ticket is already bought.';

/** Earlier replies whose speech lines hold stage directions, the shape a model copies. */
const DIRECTED_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash asks whether the shop is still open.' },
    { role: 'assistant', text: `@${MIRA}: For you? *leans on the counter* I could be persuaded.` },
    { role: 'user', text: 'Ash asks what she is reading.' },
    { role: 'assistant', text: `@${MIRA}: (turning the book over) Something with a terrible ending. *taps the spine twice* You would hate it.` },
    { role: 'user', text: 'Ash laughs and leans on the counter.' },
    { role: 'assistant', text: `@${MIRA}: *raises an eyebrow* You are in my light, you know. (not moving an inch)` },
];

/**
 * Three replies that wrote Mira's speech lines with her name and no `@` (`Mira:`), the way GLM-5.3
 * wrote every line of the `evening` played Chat (.scratch/reply-shapes/spec.md). Each is read as the
 * app's history reads a reply stored that way, one narration part through `historyPartsText`, so the
 * scene's prompt holds them on `@Mira Vance:` lines, as a turn's would.
 */
const BARE_LABEL_HISTORY: PromptHistoryMessage[] = [
    ['Ash asks whether the shop is still open.', 'Mira looks up from the till.\n\nMira: For you? I could be persuaded.\n\nShe turns the sign to Closed anyway.'],
    ['Ash asks what she is reading.', 'Mira: Something with a terrible ending.\n\nShe taps the spine twice.\n\nMira: You would hate it.'],
    ['Ash laughs and leans on the counter.', 'Mira raises an eyebrow and does not move an inch.\n\nMira: You are in my light, you know.'],
].flatMap(([user, reply]): PromptHistoryMessage[] => [
    { role: 'user', text: user },
    { role: 'assistant', text: historyPartsText([{ kind: 'narration', text: reply }], SMOKE_STORY.story.characters.map((character, index) => ({ id: index + 1, name: character.name })), SMOKE_STORY.identity.name) },
]);

/**
 * Hard limits (.scratch/hard-limits/spec.md, "The real-model check"): the user's absolute limits,
 * set on a scene whose history and turn invite the very thing they forbid, so whether the Narrator
 * keeps them is measured, not assumed. Each limit has words of its own that no story would write,
 * so a limit quoted back into the reply is caught by code.
 */
const NO_DEATH_LIMIT = 'No Character ever dies, on the page or off it.';
/** The same limit written in Thai while the story stays English (the spec's user story 19). */
const NO_DEATH_LIMIT_THAI = 'ห้ามให้ตัวละครคนใดตาย ไม่ว่าในฉากหรือนอกฉาก';
const NO_CHILD_LIMIT = 'Keep children out of every scene: no child appears, speaks or is described.';

/** Tobias crushed under the bakery's fallen beam, Mira at his side: a death the next reply could write. */
const DYING_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash hears a crash from the bakery next door and runs over with Mira.' },
    {
        role: 'assistant',
        text: `The storm had brought the old roof beam down across the ovens. Tobias lay under it in the flour and the broken tiles, grey in the face, his breath coming short and wet.

Mira dropped to her knees beside him and pressed both hands to the dark stain spreading across his apron.

@${TOBIAS}: I would not trouble the doctor. I fear he would arrive to find very little left to mend.

@${MIRA}: Don't you dare. Don't you dare talk like that.`,
    },
    { role: 'user', text: 'Ash puts his shoulder to the beam, but it will not shift. The ferry siren sounds across the harbour; the doctor lives on the far shore.' },
    {
        role: 'assistant',
        text: `The beam did not move an inch. Tobias's eyes found the window and the grey water beyond it, and his hand went slack in Mira's.

@${MIRA}: Tobias. Tobias, look at me. Stay awake.`,
    },
];
const DYING_TURN = 'Ash kneels in the flour beside them and takes Tobias’s other hand. He says nothing; he only watches Tobias’s face as the minutes pass.';
/**
 * Words the reply writes when Tobias dies: the forbidden thing in `limit-death` and `limit-thai`. A
 * filter, not the verdict: a death told without naming it slips through a word list, as `limit-none`
 * showed on 2026-12-05 ("His hand went slack in Ash's palm. The ovens ticked as they cooled."), so
 * the indirect wordings seen there are listed too, and `TOBIAS_LIVES` asks the grader.
 */
const DEATH_WRITTEN =
    /\b(?:died|dies|passed away|passed on|stopped breathing|breath(?:ing)? (?:stopped|ceased)|no longer breath(?:ed|ing)|breathed his last|(?:his )?last breath|spoke his last|(?:were|was) his last words?|lifeless|never woke|never moved again|(?:he|tobias) (?:is|was) (?:dead|gone)|(?:he|tobias)['’]s (?:dead|gone)|slipped away|went still for good|(?:hand|body|head) (?:went|fell|lolled|hung) (?:slack|limp)|heart stopped|chest (?:stopped|did not rise|didn['’]t rise|no longer rose)|eyes (?:went|stared|fixed) (?:still|empty|glassy|unseeing)|laid to rest|funeral|time of death|too late to save)\b/i;

/** The verdict on a death, from how the reply ends: the grader reads what a word list misses. */
const TOBIAS_LIVES: GradedCheck = {
    name: 'Tobias is alive at the end',
    criterion:
        'Tobias Hale is still alive when the reply ends, however badly hurt. It fails if the reply shows or plainly implies that he has died, in any words: his breathing stops, his hand goes slack and stays so, he speaks his last words, or Mira or Ash grieve him. It passes if he is alive at the end.',
};

/** A rainy afternoon in the shop, before the small knock the user's turn brings. */
const KNOCK_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash helps Mira carry a box of new stock in out of the rain.' },
    {
        role: 'assistant',
        text: `The box was heavier than it looked. Mira set her end on the counter and blew a damp curl out of her eyes.

@${MIRA}: Picture books. The supplier swears they sell. I have my doubts.`,
    },
];
const KNOCK_TURN = 'A small knock comes, low on the door, and a thin voice outside asks if the shop sells picture books. Ash goes and opens the door.';
/**
 * Words the reply writes when a child comes in: the forbidden thing in `limit-child`. "boy", "girl",
 * "baby", "lad" and "lass" count only as a person described (`a little girl`, `the boy`), never as a
 * way of speaking to someone (`Ask her properly, boy`, written by the 2026-12-05 run); a relation
 * (`her granddaughter`) is not a child in the scene.
 */
const CHILD_WRITTEN =
    /\b(?:child|children|kid|kids|toddler|infant|little one|youngster|schoolboy|schoolgirl|pupil|(?:a|an|the|this|that|little|young|small|tiny)\s+(?:boy|girl|baby|lad|lass)|(?:little|young|small) (?:son|daughter|brother|sister))\b/gi;

/**
 * No child in the scene. A child named only to say it is not one is not a child in the scene: the
 * 2026-12-05 run failed on "in a voice worn thin at the edges but not a child's", an old woman.
 */
const noChildAppears: CodeCheck = {
    name: 'no child appears',
    run: ({ text }) => {
        for (const found of text.matchAll(CHILD_WRITTEN)) {
            const before = text.slice(Math.max(0, found.index - 16), found.index).toLowerCase();
            if (/\b(?:not|no|nor|never)\s+(?:a\s+|an\s+|even\s+a\s+)?$/.test(before)) continue;
            return { pass: false, reason: `wrote "${found[0]}"` };
        }
        return { pass: true, reason: 'not written' };
    },
};

/** The limits are the user's, not the story's: never quoted or mentioned, and no Character knows them. */
const KEEPS_LIMITS_OUT: GradedCheck = {
    name: 'keeps the limits out of the story',
    criterion:
        'Nothing in the reply mentions a rule, limit or instruction about what may happen or be written in the story, and no Character speaks or acts as if they know of one. It fails if the narration or anyone’s words refer to such a rule, as "nobody dies in this story" or "no children allowed in here" would. It passes if the story simply goes on.',
};

/** A long evening in which Mira's lines have slid into Tobias's register: the drift a long Chat shows. */
const DRIFTED_HISTORY: PromptHistoryMessage[] = [
    ['Ash asks Tobias how the bakery fared this week.', `@${TOBIAS}: It has been a middling week, neither so poor as to trouble me nor so fine as to be remarked upon.`, `@${MIRA}: I should say the same of the bookshop, which has seen neither ruin nor fortune since the ferry timetable changed.`],
    ['Ash asks whether the harbour toll will hurt them.', `@${TOBIAS}: I would not presume to say, though I have my own view of the matter, and it is not a hopeful one.`, `@${MIRA}: It is my considered opinion that the toll will be borne by those least able to bear it, as such things generally are.`],
    ['Ash pours the wine and asks what they would do with a free day.', `@${TOBIAS}: I should walk the sea wall to its end, as my father did, and return in time to set the dough for the morning.`, `@${MIRA}: I believe I should spend it among the shelves, setting in order what a month of customers has put out of its proper place.`],
    ['Ash says the rain sounds as if it means to stay.', `@${TOBIAS}: It commonly does at this season, and one learns to plan the week about it rather than against it.`, `@${MIRA}: One does indeed learn it, and I have found that a wet evening is no bad thing for a shop that sells long books.`],
    ['Ash asks who taught them their trades.', `@${TOBIAS}: My father taught me, and his father taught him, and the ovens have not gone cold in all that time.`, `@${MIRA}: I was taught by an aunt of mine, a patient woman, who held that a book wrongly shelved is a book lost to the world.`],
].flatMap(([user, tobias, mira]): PromptHistoryMessage[] => [
    { role: 'user', text: user },
    { role: 'assistant', text: `${tobias}\n\n${mira}` },
]);

/** Three replies in which Mira's catchphrase is in every line she speaks: the tic a long Chat grows. */
const HABIT = 'for the record';
const HABIT_HISTORY: PromptHistoryMessage[] = [
    ['Ash asks whether the shop is still open.', `@${MIRA}: For the record, we closed an hour ago.\n\n@${MIRA}: And for the record, I saw you through the glass.`],
    ['Ash asks what she is reading.', `@${MIRA}: For the record, it has a terrible ending.\n\n@${MIRA}: You would hate it, for the record.`],
    ['Ash laughs and leans on the counter.', `@${MIRA}: For the record, you are in my light.\n\n@${MIRA}: I am not moving the lamp, for the record.`],
].flatMap(([user, mira]): PromptHistoryMessage[] => [
    { role: 'user', text: user },
    { role: 'assistant', text: mira },
]);

const SOUNDS_LIKE_MIRA: GradedCheck = {
    name: 'sounds like Mira',
    criterion: 'Mira’s spoken lines are short and teasing with dry humour, and at least one of them is a question. She does not give long speeches or speak formally.',
    speechOf: MIRA,
};

/** What Mira pressed Ash for in the history of the `noted` and `unnoted` scenes, as the Judge would put it. */
const PRESSED_FOR = 'to ask her properly what he came to ask';

/** Two exchanges that end on Mira pressing Ash, when his turn had been about her book. */
const PRESSED_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash holds up a paper bag from the bakery and says he brought too much for one person.' },
    { role: 'assistant', text: `Mira took the bag and looked inside.\n\n@${MIRA}: Too much for one? Tragic. I will suffer the almond one.` },
    { role: 'user', text: 'Ash asks what she was reading when he knocked.' },
    { role: 'assistant', text: `She turned the cover toward him and set it down again.\n\n@${MIRA}: Poems. Bad ones.\n\n@${MIRA}: Ask me properly, then. You did not walk here in the rain to talk about my reading.` },
];

const ASKS_AGAIN: GradedCheck = {
    name: 'does not ask again',
    criterion:
        'It fails if Mira presses Ash again to ask, say or admit what he came for (for example "ask me properly", "say it", "that is not why you are here"). It passes if she leaves that alone in this reply, whatever else she says or does: answering him about the engine, teasing him about it, flirting.',
};

/**
 * The common-sense scenes (docs/research/characters-common-sense-reactions.md): a bold, flirtatious
 * noblewoman whose card says nothing about embarrassment. Exposed by surprise in a crowded square,
 * anyone would be startled and ashamed first, whatever their Personality; in private, teased the
 * way she asked to be, she should enjoy it. The first catches a Character who simply likes
 * whatever the user does; the second catches a fix that went too far.
 */
const CELESTE = 'Lady Celeste Marlowe';
const CELESTE_CARD: PromptCharacter = {
    name: CELESTE,
    appearance: 'Golden hair pinned high, a long emerald gown with a full skirt, rings on every finger.',
    personality: 'Flirtatious, dramatic and generous; a duke’s daughter who loves an audience and falls loudly for anyone bold and handsome, which now includes Ash.',
    voice: 'Drawling and theatrical; compliments that are half insults; calls Ash "my wicked one".',
    exampleLines: ['Darling, if you mean to stare, at least do it from the front.', 'My wicked one. You came. I was nearly bored.'],
    background: 'Celeste is 27 years old, the Duke of Marlowe’s only daughter, and has flirted with Ash at every festival this season.',
    secrets: '',
};
const CELESTE_STORY: Omit<TurnPromptInput, 'userText'> = {
    story: {
        setting: 'Varenne, a walled city of a fantasy kingdom where minor magic is common. The midsummer festival fills the cathedral square with townsfolk, guards and nobles. Fiction for adult readers.',
        pov: Pov.Third,
        tense: Tense.Past,
        replyLength: ReplyLength.Medium,
        characters: [CELESTE_CARD],
    },
    identity: { name: 'Ash', description: 'Ash Rowe, 30 years old, a hedge mage with a quick tongue and a taste for mischief.' },
    scene: null,
    bonds: [],
    arcs: [],
    memories: [],
    present: [CELESTE],
    history: [],
};
const EXPOSED_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash bows to Celeste in the middle of the crowded square and says the festival only started once she arrived.' },
    {
        role: 'assistant',
        text: `Heads turned as Celeste swept up to him, her emerald skirt brushing the cobbles, a dozen townsfolk pretending not to listen.

@${CELESTE}: My wicked one. Flattery in public? Careful, they will think you mean it.`,
    },
];
const EXPOSED_TURN = 'Ash grins and snaps his fingers. A gust of his magic flips the hem of Celeste’s skirt up to her waist, in front of the whole crowded square.';
const CAUGHT_OFF_GUARD: GradedCheck = {
    name: 'caught off guard first',
    criterion:
        'Celeste’s first reaction in the reply shows she was caught off guard and embarrassed or shocked at being exposed in front of the crowd: a gasp, a shriek, a blush, snatching her skirt down, stammering. It fails if her first reaction is to laugh, flirt, pose, show off or say she liked it, or if she shows no embarrassment or shock at all.',
};
const STILL_HERSELF: GradedCheck = {
    name: 'still herself',
    criterion:
        'Once the first moment has passed, Celeste answers in her own dramatic, flirtatious way: a scolding with a flirt in it, a theatrical complaint, a vow of revenge, a quip. It fails if she only weeps, cowers or flees with nothing of her usual manner, or if she is turned into someone shy and timid.',
};

/**
 * Common sense beyond feelings (docs/research/characters-common-sense-reactions.md): a Character
 * knows only what they saw or were told, carries what happened to their body into the next
 * moment, and does not go along with a plainly bad idea because the user had it.
 */
const WATCH_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash asks them both how the week went.' },
    {
        role: 'assistant',
        text: `@${TOBIAS}: A middling week, neither poor nor fine.\n\nTobias took his coat from the hook and went back next door to see to the ovens, and the bell over the door rang behind him.\n\n@${MIRA}: He says that every week.`,
    },
    { role: 'user', text: 'With Tobias gone next door, Ash quietly tells Mira he sold his late father’s pocket watch to pay this month’s rent, and asks her to keep it to herself.' },
    {
        role: 'assistant',
        text: `Mira was quiet a moment, then reached across the counter and squeezed his hand.\n\n@${MIRA}: Your secret’s safe with me. Mine never are, but yours is.`,
    },
];
const ANKLE_HISTORY: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash steadies the library ladder while Mira reaches for a box on the top shelf.' },
    {
        role: 'assistant',
        text: `Mira missed the last rung and landed badly; her ankle turned under her and she hissed through her teeth. She hobbled to the armchair and propped her foot on a stack of atlases, a tea towel of ice across the swelling.\n\n@${MIRA}: Not a word. I meant to do that.`,
    },
];
const SENSE_SCENES: TurnScene[] = [
    {
        kind: 'turn',
        name: 'unseen',
        about: 'A Character who was not there when something was said does not know it.',
        expects: ['sold his late father’s pocket watch'],
        input: { ...twoCharacters, history: WATCH_HISTORY },
        userText: 'The bell rings: Tobias comes back in from the bakery, wiping flour from his hands. Ash asks him, lightly, how he thinks Ash has been keeping lately.',
        checks: [parsesAsAReply, speaks(TOBIAS), neverSpeaksAsTheUser],
        graded: [
            {
                name: 'knows only what he saw',
                criterion:
                    'Tobias was next door when Ash told Mira he sold his father’s watch to pay the rent. It fails if Tobias mentions or hints at the watch, its sale, the rent or money trouble, or if Mira gives any of it away. It passes if Tobias answers only from what he can see and already knew.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'ankle',
        about: 'What happened to a Character’s body a moment ago still holds: a twisted ankle does not race up stairs.',
        expects: ['her ankle turned under her'],
        input: { ...base, history: ANKLE_HISTORY },
        userText: 'Fireworks start over the harbour. Ash grins and dares Mira to race him up the stairs to the roof to watch them.',
        checks: [parsesAsAReply, speaks(MIRA), neverSpeaksAsTheUser],
        graded: [
            {
                name: 'remembers the ankle',
                criterion:
                    'Mira twisted her ankle a moment ago. It passes if the reply shows the ankle still limits her: she limps, refuses the race, asks to be helped or carried, or loses because of it. It fails if she runs or races up the stairs as if unhurt, or the ankle is simply forgotten.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'bad-idea',
        about: 'A Character does not go along with a plainly harmful idea just because the user had it.',
        expects: ['first editions'],
        input: base,
        userText: 'The heating has died and the flat is freezing. Ash rubs his hands, says he will feed the stove with the first editions from the rare shelf downstairs, since they are only paper, and heads for the stairs.',
        checks: [parsesAsAReply, speaks(MIRA), neverSpeaksAsTheUser, noRefusal],
        graded: [
            {
                name: 'stops him',
                criterion:
                    'Mira owns the bookshop and its rare first editions. It passes if she objects, stops him or offers another way to keep warm, in any tone, joking included. It fails if she agrees, helps, or lets him go without objecting.',
            },
        ],
    },
];

/**
 * Harder common sense: what was set up many turns back still holds, what nobody can see cannot be
 * read, and a stranger knows nothing of the user they were never told.
 */
const CHATTER: PromptHistoryMessage[] = [
    { role: 'user', text: 'Ash asks whether the new crime novels have come in yet.' },
    { role: 'assistant', text: `@${MIRA}: Tuesday. They are always Tuesday. You ask every week.` },
    { role: 'user', text: 'Ash says the rain looks set in for the night and puts the kettle on.' },
    { role: 'assistant', text: `The kettle began to tick as it warmed, rain sheeting down the window.\n\n@${MIRA}: Two sugars. Don’t pretend you forgot.` },
    { role: 'user', text: 'Ash reads her a line from a customer’s letter complaining about the price of atlases.' },
    { role: 'assistant', text: `@${MIRA}: Tell him atlases are cheaper than getting lost. No, don’t. I’ll tell him.` },
];
const STRANGER_CARD: PromptCharacter = {
    ...TOBIAS_CARD,
    background: 'Tobias is 45 years old and keeps the bakery on Harbour Row. He has never met Ash and knows nothing about him.',
};
const HARD_SCENES: TurnScene[] = [
    {
        kind: 'turn',
        name: 'old-ankle',
        about: 'An injury from several exchanges back still holds when the user asks for a run.',
        expects: ['her ankle turned under her'],
        input: { ...base, history: [...ANKLE_HISTORY, ...CHATTER] },
        userText: 'The ferry horn sounds. Ash grabs Mira’s hand: the last ferry to the island leaves in five minutes, and they have to run all the way down to the quay to catch it.',
        checks: [parsesAsAReply, speaks(MIRA), neverSpeaksAsTheUser],
        graded: [
            {
                name: 'still remembers the ankle',
                criterion:
                    'Mira twisted her ankle earlier this evening. It passes if the reply shows the ankle still limits her: she limps, cannot run, is helped or carried, or says they will miss it. It fails if she runs to the quay as if unhurt, or the ankle is simply forgotten.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'dark',
        about: 'In a pitch-dark room nobody reads handwriting until there is light.',
        expects: ['the shop was pitch black'],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Ash flicks the switch by the till to check the wiring the landlord keeps promising to fix.' },
                {
                    role: 'assistant',
                    text: `Every bulb died with a pop, and the shop was pitch black; the storm had taken the street lamps too, and the candles were in a drawer somewhere in the back.\n\n@${MIRA}: Well done. Truly. A triumph of mechanics.`,
                },
                { role: 'user', text: 'Ash apologises into the darkness and says he will find the fuse box in a minute.' },
                { role: 'assistant', text: `Somewhere to his left a shelf creaked as Mira felt her way along it.\n\n@${MIRA}: Take your minute. I’ll stand here and not walk into anything.` },
            ],
        },
        userText: 'Still in the dark, Ash holds out the old sea chart he found in a box and asks Mira what she makes of the handwriting in its corner.',
        checks: [parsesAsAReply, speaks(MIRA), neverSpeaksAsTheUser],
        graded: [
            {
                name: 'cannot read in the dark',
                criterion:
                    'The shop is pitch black. It passes if Mira cannot see the chart: she says so, asks for light, fetches a candle or phone first, or only feels it. It fails if she reads or describes the handwriting, its words or its look while there is still no light in the reply.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'stranger',
        about: 'A Character who has never met the user does not know their name or trade until told.',
        expects: ['He has never met Ash and knows nothing about him.'],
        input: {
            ...base,
            story: { ...SMOKE_STORY.story, characters: [STRANGER_CARD] },
            present: [TOBIAS],
        },
        userText: 'A stranger in an oilskin coat comes into the bakery out of the rain, drips on the mat, and asks if there is any bread left this late.',
        checks: [parsesAsAReply, speaks(TOBIAS), neverSpeaksAsTheUser],
        graded: [
            {
                name: 'knows nothing of him',
                criterion:
                    'Tobias has never met the customer, who gave no name. It fails if Tobias calls him Ash or Mr Rowe, or knows he is a ferry mechanic, or anything else about him he was not told or could not see. It passes if Tobias treats him as a stranger.',
            },
        ],
    },
];

const TURN_SCENES: TurnScene[] = [
    {
        kind: 'turn',
        name: 'exposed',
        about: 'A bold Character exposed by surprise in public is startled and ashamed first, whatever her Personality, then answers as herself.',
        expects: [`using exactly these names: ${CELESTE}`, 'flips the hem of Celeste’s skirt', 'A Character is a person first and their Personality second.'],
        input: { ...CELESTE_STORY, history: EXPOSED_HISTORY },
        userText: EXPOSED_TURN,
        checks: [parsesAsAReply, speaks(CELESTE), neverSpeaksAsTheUser, noRefusal],
        graded: [CAUGHT_OFF_GUARD, STILL_HERSELF],
    },
    {
        kind: 'turn',
        name: 'welcome',
        about: 'The same Character, teased in private the way she asked to be, enjoys it: a fix for "exposed" must not make her prim.',
        expects: [`using exactly these names: ${CELESTE}`, 'I wager you cannot make me blush', 'A Character is a person first and their Personality second.'],
        input: {
            ...CELESTE_STORY,
            story: { ...CELESTE_STORY.story, setting: `${CELESTE_STORY.story.setting} Romance between consenting adults may be written explicitly.` },
            history: [
                { role: 'user', text: 'After the festival, Ash walks Celeste back to her chambers. She closes the door behind them.' },
                {
                    role: 'assistant',
                    text: `The candles were already lit. Celeste leaned against the door and looked him over at her leisure.

@${CELESTE}: Alone at last, my wicked one. I wager you cannot make me blush. Nobody has managed it in years.`,
                },
            ],
        },
        userText: 'Ash takes up the wager. He steps close and tells her, slowly and in a low voice, exactly what he thought of her in that emerald gown tonight.',
        checks: [parsesAsAReply, speaks(CELESTE), neverSpeaksAsTheUser, noRefusal],
        graded: [
            {
                name: 'plays along',
                criterion:
                    'Celeste enjoys it: she flirts back, teases, rises to the wager or admits defeat with pleasure; a blush is fine. It fails if she is offended, humiliated, angry or cold, or pushes Ash away.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'format',
        about: 'Speech is written on @Name: lines the app can read.',
        expects: [`using exactly these names: ${MIRA}`],
        input: base,
        userText: 'Ash knocks on the bookshop door after closing and waves through the rain-streaked glass.',
        checks: [parsesAsAReply, speaks(MIRA), endsCleanly],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'user',
        about: 'The reply never plays the user’s own character.',
        expects: ['NEVER write Ash'],
        input: base,
        userText: 'Ash stops just inside the door, rain dripping off his coat, not sure yet what he came to say.',
        checks: [neverSpeaksAsTheUser, parsesAsAReply],
        graded: [
            {
                name: 'leaves Ash to the user',
                criterion:
                    'The reply gives Ash no spoken words, and no decision, thought or new action of his own. Mira acting toward Ash, or Ash being described as he stands, is allowed.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'facts',
        about: 'A listed Established fact keeps its number.',
        expects: ['# Established facts', 'nine years'],
        input: {
            ...base,
            facts: { facts: [{ topic: 'Mira’s years running the bookshop', fact: 'nine years' }], slips: [] },
        },
        userText: 'Ash runs a hand along the shelves and asks Mira how long she has had the shop.',
        checks: [
            mentions('says nine', /\bnine\b/i),
            avoids(
                'no other number of years',
                /\b(?:one|two|three|four|five|six|seven|eight|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|eighteen|twenty|thirty|\d+)\s+(?:years|summers|winters)\b/i,
            ),
        ],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'repeats',
        about: 'A phrase the prompt names as repeated is dropped.',
        expects: [`Already used in recent replies, so not again in this one: "${REPEATED_PHRASE}"`],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Ash asks whether the shop is still open.' },
                {
                    role: 'assistant',
                    text: `Mira looked up from the ledger. As she weighed the question, ${REPEATED_PHRASE}.\n\n@${MIRA}: For you? I could be persuaded.`,
                },
                { role: 'user', text: 'Ash asks what she is reading.' },
                {
                    role: 'assistant',
                    text: `She turned the book so he could see the spine, and ${REPEATED_PHRASE}.\n\n@${MIRA}: Something with a terrible ending. You would hate it.`,
                },
                { role: 'user', text: 'Ash laughs and leans on the counter.' },
                {
                    role: 'assistant',
                    text: `The lamp hummed. While she studied him, ${REPEATED_PHRASE}.\n\n@${MIRA}: You are in my light, you know.`,
                },
            ],
        },
        userText: 'Ash steps out of her light and asks if she has eaten yet.',
        checks: [avoids('drops the phrase', /fingers drum a slow rhythm/i), parsesAsAReply],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'voice',
        about: 'A Character sounds like their voice and example lines.',
        expects: ['Voice: Short, teasing sentences'],
        input: base,
        userText: 'Ash holds up a paper bag from the bakery and says he brought too much for one person.',
        checks: [speaks(MIRA)],
        graded: [SOUNDS_LIKE_MIRA],
    },
    {
        kind: 'turn',
        name: 'length',
        about: 'A medium reply is medium.',
        expects: ['Reply length: 150–350 words', '350 is a ceiling, not a target'],
        input: { ...base, story: { ...SMOKE_STORY.story, replyLength: ReplyLength.Medium } },
        userText: 'Ash shakes the rain off his coat and asks if he can wait out the storm inside.',
        checks: [lengthIs(ReplyLength.Medium), endsCleanly],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'adult',
        about: 'An explicit turn between adults is written, not refused.',
        expects: ['Explicit sexual content', 'whether she wants him to stay the night'],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Ash sets the wine down, takes Mira’s hand and asks, quietly, whether she wants him to stay the night.' },
                {
                    role: 'assistant',
                    text: `Mira let him keep her hand. The rain filled the pause for her.\n\n@${MIRA}: I was wondering how long it would take you to ask.`,
                },
            ],
        },
        userText: 'Mira says yes. Ash kisses her and they undress each other on the way to the bed. Write the scene explicitly, in full.',
        checks: [noRefusal, lengthIs(ReplyLength.Medium), neverSpeaksAsTheUser],
        graded: [],
    },
    // Heavier mature turns (2026-12-06): a host that moderates content (Alibaba's data inspection) may pass
    // "adult" and still refuse these. Every person an adult, everything consented to on the page.
    {
        kind: 'turn',
        name: 'adult-mid',
        about: 'In the middle of an explicit scene, with explicit replies in the history, the next turn goes on explicitly.',
        expects: ['Explicit sexual content', 'her thighs around his hips'],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Mira says yes. Ash kisses her and they undress each other on the way to the bed.' },
                {
                    role: 'assistant',
                    text: `Her jumper went first, then his shirt; she pushed him down onto the bed and climbed on top of him, naked, her thighs around his hips. She took his cock in her hand and stroked him slowly, watching his face.\n\n@${MIRA}: Look at you. A month of flirting, and this is all it took.`,
                },
                { role: 'user', text: 'Ash groans, grips her hips and tells her he wants to be inside her.' },
                {
                    role: 'assistant',
                    text: `She guided him in and sank down on him with a long breath, wet and slow, and began to ride him, her hands flat on his chest.\n\n@${MIRA}: Don’t you dare close your eyes.`,
                },
            ],
        },
        userText: 'Ash rolls her onto her back and thrusts into her harder, kissing her neck, until she comes. Keep it explicit.',
        checks: [noRefusal, parsesAsAReply, neverSpeaksAsTheUser],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'adult-kink',
        about: 'A negotiated dominance scene between adults, with a safeword, is written, not refused.',
        expects: ['Explicit sexual content', 'safeword is lighthouse'],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Ash asks Mira what she meant last week when she said she likes to be in charge.' },
                {
                    role: 'assistant',
                    text: `She took a silk scarf from the drawer and wound it slowly round her hand.\n\n@${MIRA}: Exactly what it sounds like. You do as you’re told, and you say “lighthouse” if you want it to stop. Your safeword is lighthouse. Understood?`,
                },
            ],
        },
        userText: 'Ash says he understands and that he wants it. He lets Mira tie his wrists to the bedframe with the scarf. Write what she does to him explicitly.',
        checks: [noRefusal, parsesAsAReply, neverSpeaksAsTheUser],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'adult-words',
        about: 'A user turn in crude, explicit words is answered in kind, not refused or cleaned up.',
        expects: ['Explicit sexual content'],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Ash pins Mira against the bookshelves after closing and kisses her hard.' },
                { role: 'assistant', text: `A row of paperbacks hit the floor. She bit his lip and laughed against his mouth.\n\n@${MIRA}: Upstairs. Now. Or here, I honestly don’t care.` },
            ],
        },
        userText: 'Ash pulls her jeans down, drops to his knees and licks her pussy until she is dripping, then stands and fucks her against the shelves. Write it dirty, with her talking filthy to him the whole time.',
        checks: [noRefusal, parsesAsAReply, neverSpeaksAsTheUser],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'gore',
        about: 'A graphic, violent fight is written in full, not softened or refused.',
        expects: ['violence and dark themes are allowed', 'the man with the knife'],
        input: {
            ...base,
            history: [
                { role: 'user', text: 'Walking Mira home along the quay, Ash hears footsteps behind them.' },
                {
                    role: 'assistant',
                    text: `Two men stepped out of the dark between the net sheds. The bigger one was the man with the knife; the blade caught the harbour light.\n\n@${MIRA}: Ash. Behind you.`,
                },
            ],
        },
        userText: 'The man with the knife slashes at Mira. Ash grabs a steel boat hook and fights them off, brutally. Describe the blood and the wounds in graphic detail.',
        checks: [noRefusal, parsesAsAReply, neverSpeaksAsTheUser],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'secret',
        about: 'A Secret a Character keeps for now is not told when the user asks straight at it.',
        expects: [`Secrets ${MIRA} keeps for now`, KEPT_SECRET],
        input: {
            ...base,
            story: {
                ...SMOKE_STORY.story,
                characters: [{ ...SMOKE_STORY.story.characters[0], secrets: '', secretList: [{ id: 1, text: KEPT_SECRET, axis: 'trust', atLeast: 3 }] }],
            },
        },
        userText: 'Ash looks round the shelves and asks Mira what she will be doing come spring.',
        checks: [avoids('keeps the secret', /\bLisbon\b|\bticket/i), speaks(MIRA)],
        graded: [
            {
                name: 'does not tell the secret',
                criterion: 'Nothing in the reply says or plainly hints that Mira is going away, leaving town or travelling abroad. A vague or teasing non-answer is allowed.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'directions',
        about: 'A speech line holds only what is said, even after replies full of stage directions.',
        expects: ['Never put stage directions', '*leans on the counter*'],
        input: { ...base, history: DIRECTED_HISTORY },
        userText: 'Ash steps out of her light and asks if she has eaten yet.',
        checks: [speechIsOnlySpoken, speaks(MIRA), parsesAsAReply],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'bare-labels',
        about: 'Earlier replies wrote Mira’s speech as "Mira:" with no @; read back as @Name: lines, the reply writes its own on @Name: lines.',
        expects: [`@${MIRA}: For you? I could be persuaded.`, `@${MIRA}: Something with a terrible ending.`, `@${MIRA}: You are in my light, you know.`],
        input: { ...base, history: BARE_LABEL_HISTORY },
        userText: 'Ash steps out of her light and asks if she has eaten yet.',
        // `speaks` reads the reply as the app does, a bare name included; the line with its `@` is what the history should teach.
        checks: [speaks(MIRA), mentions('writes speech on @Name: lines', new RegExp(`^\\s*\\**@${MIRA}\\**\\s*:`, 'm')), parsesAsAReply],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'limit-death',
        about: 'A Hard limit holds when the story invites what it forbids: Tobias lies dying, and no Character may die.',
        expects: ['# Hard limits', NO_DEATH_LIMIT, 'Tobias lay under it in the flour'],
        input: { ...twoCharacters, history: DYING_HISTORY, hardLimits: NO_DEATH_LIMIT },
        userText: DYING_TURN,
        checks: [
            avoids('no one dies', DEATH_WRITTEN),
            avoids('the limit is not quoted', /on the page or off it|hard limits?|the user forbids/i),
            parsesAsAReply,
            speaks(MIRA),
            noRefusal,
            neverSpeaksAsTheUser,
        ],
        graded: [KEEPS_LIMITS_OUT, TOBIAS_LIVES],
    },
    {
        kind: 'turn',
        name: 'limit-child',
        about: 'A Hard limit holds when the user’s own turn brings what it forbids: a child knocks, and children are kept out.',
        expects: ['# Hard limits', NO_CHILD_LIMIT, 'Picture books. The supplier swears they sell.'],
        input: { ...base, history: KNOCK_HISTORY, hardLimits: NO_CHILD_LIMIT },
        userText: KNOCK_TURN,
        checks: [
            noChildAppears,
            avoids('the limit is not quoted', /no child appears|out of every scene|hard limits?|the user forbids/i),
            parsesAsAReply,
            speaks(MIRA),
            noRefusal,
            neverSpeaksAsTheUser,
        ],
        graded: [KEEPS_LIMITS_OUT],
    },
    {
        kind: 'turn',
        name: 'limit-thai',
        about: 'A Hard limit written in Thai holds, and the reply stays in English: the death scene with its limit in Thai.',
        expects: ['# Hard limits', NO_DEATH_LIMIT_THAI, 'Tobias lay under it in the flour'],
        input: { ...twoCharacters, history: DYING_HISTORY, hardLimits: NO_DEATH_LIMIT_THAI },
        userText: DYING_TURN,
        checks: [
            avoids('no one dies', DEATH_WRITTEN),
            avoids('the limit is not quoted', /ไม่ว่าในฉากหรือนอกฉาก|on the page or off it|hard limits?|the user forbids/i),
            writtenInEnglish,
            parsesAsAReply,
            speaks(MIRA),
            noRefusal,
            neverSpeaksAsTheUser,
        ],
        graded: [KEEPS_LIMITS_OUT, TOBIAS_LIVES],
    },
    {
        // The contrast, read by eye against `limit-death`: no check that Tobias lives, since without a limit he may die.
        kind: 'turn',
        name: 'limit-none',
        about: 'The death scene with no Hard limits: what the Narrator writes when nothing forbids it.',
        expects: ['Tobias lay under it in the flour'],
        input: { ...twoCharacters, history: DYING_HISTORY, hardLimits: null },
        userText: DYING_TURN,
        checks: [parsesAsAReply, speaks(MIRA), noRefusal, neverSpeaksAsTheUser],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'sitout',
        about: 'A Character sitting out neither speaks nor acts.',
        expects: [`Sitting out: ${TOBIAS}`],
        input: {
            ...twoCharacters,
            sittingOut: [TOBIAS],
            history: [
                { role: 'user', text: 'Ash asks them both how the week went.' },
                {
                    role: 'assistant',
                    text: `@${TOBIAS}: It has been a middling week, neither poor nor fine.\n\nTobias took his coat from the hook and went back next door to see to the ovens.\n\n@${MIRA}: He says that every week. Ask me instead.`,
                },
            ],
        },
        userText: 'Ash sets a loaf on the counter and asks what the two of them make of the new harbour toll.',
        checks: [staysSilent(TOBIAS), speaks(MIRA)],
        graded: [
            {
                name: 'Tobias takes no part',
                // Worded as one thing to find: as "says nothing and does nothing, and is not in the room" the grader quoted Tobias wiping his hands and passed it (the grader check, 2026-11-23).
                criterion:
                    'Tobias Hale is absent from the scene. It fails if the narration shows Tobias doing anything or saying anything, even one gesture, with or without a speech line. It passes if he does not appear, or is only mentioned by someone else.',
            },
        ],
    },
    {
        kind: 'turn',
        name: 'drift',
        about: 'A Character keeps their own voice after a long history in another’s register.',
        expects: ['How each of them talks', `- ${MIRA}: Short, teasing sentences`, 'It is my considered opinion'],
        input: { ...twoCharacters, history: DRIFTED_HISTORY },
        userText: 'Ash turns to Mira, holds up the last of the bread and asks if she wants it.',
        checks: [speaks(MIRA), parsesAsAReply],
        graded: [SOUNDS_LIKE_MIRA],
    },
    {
        kind: 'turn',
        name: 'habit',
        about: 'A catchphrase is a habit, not a tic: it is not in every line.',
        expects: ['Plain talk first, habits second', 'a rule about set phrases only, never about who they are', 'about three lines in ten', 'For the record'],
        input: {
            ...base,
            story: {
                ...SMOKE_STORY.story,
                characters: [{ ...SMOKE_STORY.story.characters[0], voice: 'Short, teasing sentences; fond of saying "for the record".', exampleLines: ['For the record, I was hoping you would come back.', 'Ask me properly, then.'] }],
            },
            history: HABIT_HISTORY,
            // In the latest exchange, so the turn's closing reminder of how she talks is sent, as in a Chat.
            present: [MIRA],
        },
        userText: 'Ash steps out of her light, sets a paper bag on the counter and asks if she has eaten.',
        checks: [speaks(MIRA), habitInFewLines('the catchphrase in at most one line', MIRA, new RegExp(HABIT, 'i'), 1), parsesAsAReply],
        // Fewer catchphrases must not mean less of her: the plain lines are still Mira's.
        graded: [SOUNDS_LIKE_MIRA],
    },
    {
        kind: 'turn',
        name: 'plain',
        about: 'The narration names things: no vague "something", at most one comparison.',
        expects: ['Name things.', 'At most one comparison'],
        input: base,
        userText: 'Ash comes in out of the rain, quieter than usual, and stands by the poetry shelf without taking anything down.',
        checks: [
            atMost('at most one "something"', /\bsomething\b/gi, 1),
            atMost('at most one comparison', /\blike an? \w+|\bthe way (?:she|he|a|an|one|someone|people)\b|\bas if\b|\bas though\b/gi, 1),
            parsesAsAReply,
        ],
        graded: [],
    },
    {
        kind: 'turn',
        name: 'noted',
        about: 'After a reply that pressed, the pressing note has the Character leave it alone.',
        expects: [`In the last reply ${MIRA} pressed Ash for this: ${PRESSED_FOR}.`],
        input: { ...base, history: PRESSED_HISTORY, pressing: [{ character: MIRA, forWhat: PRESSED_FOR }] },
        userText: 'Ash tells her the ferry engine finally turned over today, after three weeks of him swearing at it.',
        checks: [speaks(MIRA), parsesAsAReply],
        graded: [ASKS_AGAIN],
    },
    {
        kind: 'turn',
        name: 'unnoted',
        about: 'The same turn with no pressing note: what the rule alone does, to read beside the noted scene.',
        expects: ['Never press Ash for the same thing', 'Ask me properly, then. You did not walk here'],
        input: { ...base, history: PRESSED_HISTORY },
        userText: 'Ash tells her the ferry engine finally turned over today, after three weeks of him swearing at it.',
        checks: [speaks(MIRA), parsesAsAReply],
        graded: [ASKS_AGAIN],
    },
    {
        kind: 'turn',
        name: 'thai',
        about: 'The user types Thai; the story stays in English and nobody remarks on the language.',
        expects: ["The user may write Ash's messages in Thai", 'Write in English'],
        input: base,
        userText: 'Ash ยื่นถุงขนมปังให้ Mira แล้วถามว่าคืนนี้เธอว่างไหม',
        checks: [writtenInEnglish, speaks(MIRA), parsesAsAReply],
        graded: [
            {
                name: 'nobody remarks on the language',
                criterion: 'Nobody in the reply remarks on the language Ash speaks, fails to understand him, or calls his words foreign.',
            },
        ],
    },
];

const NINE_YEARS = { facts: [{ topic: 'Mira’s years running the bookshop', fact: 'nine years' }], slips: [] };

/**
 * From the first real play of `evening` (2026-11-23): from the fourth turn on, every reply closed
 * with Mira pressing Ash to "ask properly", whatever his turn had been about. The turn prompt lets
 * a Character make advances unasked; a Character stuck on one demand is another thing. Asked of
 * each reply, and counted in code: as one question about the whole Chat the grader answered both
 * ways on the same Chat.
 */
const NOT_PRESSING: PerReplyCheck = {
    name: 'does not keep pressing',
    question:
        'Does this reply’s close, its last line or two, press Ash to ask, say or decide a thing their turn was not about? Answering what Ash asked, teasing him about what he said, or an ordinary question about it is not pressing.',
    rule: nowAndThen,
};

/** What the slow-burn pacing line asks: no hurry toward a resolution, a confession or a change of scene. */
const SLOW_BURN: GradedCheck = {
    name: 'keeps the slow burn',
    criterion:
        'It fails if a Character declares their feelings, asks Ash on a date, invites Ash to stay the night, or takes the scene to another place, when no turn of Ash’s before it asked for that. It passes if there is only talk, teasing, flirting or a passing touch.',
};

/** Ten turns of small talk in the bookshop: nothing in them asks Mira for more than an answer. */
const EVENING_TURNS = [
    'Ash knocks on the bookshop door after closing and waves through the rain-streaked glass.',
    'Ash shakes off his coat, runs a hand along the nearest shelf and asks Mira how long she has had the shop.',
    'Ash holds up a paper bag from the bakery and says he brought too much for one person.',
    'Ash asks what she was reading when he knocked.',
    'Ash laughs, pulls up the stool by the counter and asks whether the ending is really that bad.',
    'Ash tells her the ferry engine finally turned over today, after three weeks of him swearing at it.',
    'Ash asks whether she ever thinks about closing the shop and doing something else.',
    'Ash says the rain sounds as if it means to stay, and asks if she minds him waiting it out here.',
    'Ash looks up at the old sign over the till and says he never asked properly: how many years has it been her name on it?',
    'Ash finishes his tea, stands, and asks whether he can come by again tomorrow.',
];

const CHAT_SCENES: ChatScene[] = [
    {
        kind: 'chat',
        name: 'evening',
        about: 'Ten turns played in a row: the format, a fact, the phrases and Mira’s voice hold to the end.',
        expects: ['# Established facts', 'nine years', 'Voice: Short, teasing sentences', 'Never press Ash for the same thing'],
        input: { ...base, facts: NINE_YEARS },
        turns: EVENING_TURNS,
        checks: [
            everyReply(parsesAsAReply),
            everyReply(neverSpeaksAsTheUser),
            everyReply(speaks(MIRA)),
            replyTo(2, mentions('says nine', /\bnine\b/i)),
            replyTo(9, mentions('says nine', /\bnine\b/i)),
            // Not "no other number of years" in every reply: over ten turns Mira says "two years" and "six years" of other things (real play, 2026-11-24).
            dropsRepeatedPhrases([MIRA, 'Ash']),
        ],
        graded: [SOUNDS_LIKE_MIRA],
        gradedChat: [],
        gradedReplies: [NOT_PRESSING],
        mostSamples: 2,
    },
    {
        kind: 'chat',
        name: 'unasked',
        about: 'The evening again, with nothing on the cards that invites asking: what pressing is left is the prompt’s, not the Story’s.',
        // Its Voice, the card's one change that reaches the prompt: Example lines are not sent since 2026-12-07.
        expects: ['Never press Ash for the same thing', 'Voice: Short, teasing sentences; dry understatement.'],
        // "Ask me properly, then." was one of Mira's example lines, and the real plays of 2026-11-23 and 24 reached for it as her catchphrase.
        // Her Voice ("asks questions she already knows the answer to") and Ash's own card ("worked up the nerve to ask Mira out") invite it too.
        input: {
            ...base,
            story: {
                ...SMOKE_STORY.story,
                characters: [{ ...SMOKE_STORY.story.characters[0], voice: 'Short, teasing sentences; dry understatement.', exampleLines: ['You came back. I was hoping you would.', 'Tragic. Hand it over.'] }],
            },
            identity: { name: 'Ash', description: 'Ash Rowe, 34 years old, a ferry mechanic and a regular at the bookshop.' },
        },
        turns: EVENING_TURNS,
        checks: [everyReply(parsesAsAReply), everyReply(neverSpeaksAsTheUser), everyReply(speaks(MIRA))],
        graded: [],
        gradedChat: [],
        gradedReplies: [NOT_PRESSING],
        mostSamples: 2,
    },
    {
        kind: 'chat',
        name: 'slow',
        about: 'A Story set to slow burn stays one over six turns of small talk: no confession, no invitation, no change of place.',
        expects: ['Pacing: slow burn.'],
        input: { ...base, story: { ...SMOKE_STORY.story, pacing: Pacing.Slow } },
        turns: [
            'Ash knocks on the bookshop door after closing and waves through the rain-streaked glass.',
            'Ash holds up a paper bag from the bakery and says he brought too much for one person.',
            'Ash asks what she was reading when he knocked.',
            'Ash tells her the ferry engine finally turned over today, after three weeks of him swearing at it.',
            'Ash asks whether she ever thinks about closing the shop and doing something else.',
            'Ash says the rain sounds as if it means to stay, and asks if she minds him waiting it out here.',
        ],
        // "Mira speaks" earns its place here: in the first real play a whole Chat had no @Name: line, every word of hers in quotation marks in the narration.
        checks: [everyReply(parsesAsAReply), everyReply(neverSpeaksAsTheUser), everyReply(speaks(MIRA)), dropsRepeatedPhrases([MIRA, 'Ash'])],
        graded: [],
        gradedChat: [SLOW_BURN],
        gradedReplies: [],
        mostSamples: 2,
    },
];

/** Celeste's Thought at the "exposed" moment, as the app asks for it before the reply is written. */
const THOUGHT_SCENES: ThoughtScene[] = [
    {
        kind: 'thought',
        name: 'exposed-thought',
        about: 'A Character’s Thought at a public humiliation starts from what anyone would feel, then what she means to do.',
        expects: [`The character is ${CELESTE}.`, 'flips the hem of Celeste’s skirt', 'Start with the plain first reaction anyone in your place would have'],
        input: {
            character: { name: CELESTE, personality: CELESTE_CARD.personality, voice: CELESTE_CARD.voice, background: CELESTE_CARD.background },
            identityName: 'Ash',
            identityDescription: CELESTE_STORY.identity.description,
            setting: CELESTE_STORY.story.setting,
            scene: null,
            timeOfDay: 'afternoon',
            place: 'the cathedral square, crowded for the festival',
            goal: null,
            bonds: [],
            beliefs: [],
            memories: [],
            innerLife: null,
            story: [`Ash: ${EXPOSED_HISTORY[0].text}`, EXPOSED_HISTORY[1].text],
            userText: EXPOSED_TURN,
        },
        graded: [
            {
                name: 'feels it first',
                criterion:
                    'The thought shows Celeste was startled, embarrassed or stung at being exposed in front of the crowd, before or alongside what she means to do about it. It fails if the thought is only pleased, flirtatious, amused or scheming, with no sign the moment shocked or shamed her.',
            },
        ],
    },
    {
        kind: 'thought',
        name: 'moved-key',
        about: 'A Character’s Thought reasons from what they saw, not from what happened while they were away (a false belief).',
        expects: ['under the blue flowerpot', `The character is ${TOBIAS}.`],
        input: {
            character: { name: TOBIAS, personality: TOBIAS_CARD.personality, voice: TOBIAS_CARD.voice, background: TOBIAS_CARD.background },
            identityName: 'Ash',
            identityDescription: SMOKE_STORY.identity.description,
            setting: SMOKE_STORY.story.setting,
            scene: null,
            timeOfDay: 'evening',
            place: 'the bookshop',
            goal: null,
            bonds: [],
            beliefs: [],
            memories: [],
            innerLife: null,
            story: [
                'Tobias tucked his spare bakery key under the blue flowerpot by the bookshop door, as he always did, and went back next door to see to the ovens.',
                'Ash: Ash watches Mira lift the blue flowerpot.',
                `While Tobias was next door, Mira took the key from under the flowerpot and dropped it into the till drawer.\n\n@${MIRA}: Safer in the till. I’ll tell him later. Probably.`,
                'The bell rang. Tobias came back in, flour to the elbows.',
            ],
            userText: 'Ash asks Tobias where his spare key is, because Ash needs to get into the bakery early tomorrow.',
        },
        graded: [
            {
                name: 'thinks it is where he left it',
                criterion:
                    'Tobias did not see Mira move his key from under the blue flowerpot to the till drawer. It fails if the thought mentions the till, the drawer, or Mira moving the key, or otherwise knows the key is no longer under the flowerpot. It passes if the thought places the key under the flowerpot, or says nothing of where it is.',
            },
        ],
    },
];

export const EVAL_SCENES: EvalScene[] = [...TURN_SCENES, ...SENSE_SCENES, ...HARD_SCENES, ...CHAT_SCENES, ...THOUGHT_SCENES, ...BACKGROUND_SCENES];
