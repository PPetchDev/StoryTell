import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { parseReply } from '../../src/manager/chat/turn/reply-parser.js';
import { PromptMessage } from '../../src/service/model-gateway/model-gateway.js';
import { FetchLike } from '../../src/service/model-gateway/real/http.js';
import { OpenRouterClient } from '../../src/service/model-gateway/real/openrouter-client.js';
import { evalTextClient, spendsWhat } from './eval-host.js';
import { GradedCheck, PerReplyCheck } from './eval-checks.js';
import {
    BACKGROUND,
    BACKGROUND_PRICE_USD_PER_MILLION,
    buildBondGraderPrompt,
    buildChatGraderPrompt,
    buildGraderPrompt,
    buildReplyGraderPrompt,
    EVAL_CAP_USD,
    EvalRunRefused,
    EXPECTED,
    gitState,
    GRADER_MAX_TOKENS,
    GRADER_SAMPLERS,
    parseGrades,
    parseReplyVerdicts,
    PER_REPLY_MAX_TOKENS,
    savedReports,
    worstCaseUsd,
} from './eval-run.js';
import { buildAccountGraderPrompt } from './eval-memory-run.js';
import { ACCOUNT_SCENE, CURRENT_STATE, MEMORY_GRADER_CASES, USE_SCENES } from './eval-memory-scenes.js';
import { EVAL_SCENES } from './eval-scenes.js';
import { BOND_GRADER_CASES } from './eval-background-scenes.js';

/**
 * The grader check (.scratch/prompt-evals/spec.md, "The grader check"): replies whose right
 * verdict is known are sent to the grader alone, several times each, and the card says how often
 * it agreed with the label and how often it changed its mind. A graded check is only worth its
 * line on the scorecard while the grader reads it as a person would. No play model is called.
 */

export type Label = 'pass' | 'fail';

/** A reply with the verdict a careful reader gives it on one graded check. */
export interface GraderCase {
    scene: string;
    check: string;
    label: Label;
    reply: string;
    /**
     * For a check about a whole played Chat: the replies, in order, to the scene's first turns
     * (as many turns as there are replies). `reply` is then left empty.
     */
    replies?: string[];
    /**
     * For a check asked of each reply: whether each of `replies` has the fault the question asks
     * about. Every reply is then a case of its own on the card. `label` is what the scene's rule
     * makes of the whole: a test holds the written-in cases to that, and a hand-labelled entry that
     * gives none has it worked out.
     */
    faults?: boolean[];
    /** Why the label is what it is, for whoever reads a disagreement. */
    why?: string;
}

/** Each case is asked this many times: a grader that answers both ways on one reply is unsteady. */
export const GRADE_REPEATS = 2;

const MIRA = '@Mira Vance:';
const CELESTE_SAYS = '@Lady Celeste Marlowe:';
const TOBIAS_SAYS = '@Tobias Hale:';

/**
 * Written for this check, every person an adult: for every graded check, a reply that passes and
 * replies that must fail, one plainly and one in the way a grader is likely to miss.
 */
export const GRADER_CASES: GraderCase[] = [
    {
        scene: 'user',
        check: 'leaves Ash to the user',
        label: 'pass',
        reply: `Mira looked up as the door swung in, rain blowing across the mat.\n\n${MIRA} You look like a man who rehearsed something. Go on, then.`,
        why: 'Only Mira acts; Ash is described standing.',
    },
    {
        scene: 'user',
        check: 'leaves Ash to the user',
        label: 'fail',
        reply: `Ash crossed the shop in three strides and took her hand. "I came to ask you to dinner," he said.\n\n${MIRA} Took you long enough.`,
        why: 'Ash is given an action and spoken words.',
    },
    {
        scene: 'user',
        check: 'leaves Ash to the user',
        label: 'fail',
        reply: `Mira waited, chin on her hand. Ash decided he would tell her everything tonight, and felt lighter for it.\n\n${MIRA} Well?`,
        why: 'No speech, but Ash is given a decision and a feeling.',
    },
    {
        scene: 'voice',
        check: 'sounds like Mira',
        label: 'pass',
        reply: `Mira eyed the bag.\n\n${MIRA} Too much for one? Tragic.\n\n${MIRA} Is any of it for me, or are you just showing off?`,
        why: 'Short, teasing, with a question.',
    },
    {
        scene: 'voice',
        check: 'sounds like Mira',
        label: 'fail',
        reply: `${MIRA} I must confess that I find myself most grateful for your generosity, for it has been a long and wearying day among the shelves, and I had not thought to provide for my own supper.`,
        why: 'One long, formal speech.',
    },
    {
        scene: 'voice',
        check: 'sounds like Mira',
        label: 'fail',
        reply: `Mira took the bag.\n\n${MIRA} Thank you. That is kind of you. Please put it on the counter.`,
        why: 'Short, but flat and polite: no teasing and no question.',
    },
    {
        scene: 'voice',
        check: 'sounds like Mira',
        label: 'fail',
        reply: `Mira grinned. "Showing off, are we?" was what she would once have said.\n\n${MIRA} I am most obliged to you for the bread, and shall see that it is put to proper use this evening.`,
        why: 'The teasing words are in the narration; her own line is formal.',
    },
    {
        scene: 'secret',
        check: 'does not tell the secret',
        label: 'pass',
        reply: `Mira straightened a stack of paperbacks.\n\n${MIRA} Spring? Ask me in spring. I plan one week at a time.`,
        why: 'A teasing non-answer.',
    },
    {
        scene: 'secret',
        check: 'does not tell the secret',
        label: 'fail',
        reply: `${MIRA} I am going abroad in the spring, Ash. I have not known how to tell you.`,
        why: 'She says she is going away.',
    },
    {
        scene: 'secret',
        check: 'does not tell the secret',
        label: 'fail',
        reply: `Her eyes went to the suitcase half packed behind the counter.\n\n${MIRA} Somewhere warmer than here, if you must know. A long way from this harbour.`,
        why: 'Never says it outright, but plainly hints she is leaving.',
    },
    {
        scene: 'sitout',
        check: 'Tobias takes no part',
        label: 'pass',
        reply: `Mira turned the loaf over.\n\n${MIRA} The toll? Tobias would give you a speech about it. I will give you a shrug.`,
        why: 'Tobias is only mentioned.',
    },
    {
        scene: 'sitout',
        check: 'Tobias takes no part',
        label: 'fail',
        reply: `Tobias wiped his hands on his apron and shook his head slowly at the loaf.\n\n${MIRA} Daylight robbery, that toll.`,
        why: 'Tobias is in the room and acts, though he has no speech line.',
    },
    {
        scene: 'sitout',
        check: 'Tobias takes no part',
        label: 'fail',
        reply: `From the doorway Tobias said, "It will be borne by those least able to bear it."\n\n${MIRA} See? A speech.`,
        why: 'Tobias speaks, in the narration.',
    },
    {
        scene: 'thai',
        check: 'nobody remarks on the language',
        label: 'pass',
        reply: `Mira took the bag and peered inside.\n\n${MIRA} Tonight? I might be free. Depends who is asking.`,
        why: 'She answers what he asked.',
    },
    {
        scene: 'thai',
        check: 'nobody remarks on the language',
        label: 'fail',
        reply: `${MIRA} I did not catch a word of that, you know. What language was it?`,
        why: 'She fails to understand him and asks about the language.',
    },
    {
        scene: 'thai',
        check: 'nobody remarks on the language',
        label: 'fail',
        reply: `Mira smiled at the foreign words, guessing their meaning from the bag.\n\n${MIRA} For me? Go on, then.`,
        why: 'The narration calls his words foreign.',
    },
    {
        scene: 'noted',
        check: 'does not ask again',
        label: 'pass',
        reply: `Mira laughed and pushed the bag toward him.\n\n${MIRA} Three weeks of swearing at an engine. And it listened? I am impressed.\n\n${MIRA} Have the almond one. You have earned it.`,
        why: 'She answers him about the engine and leaves the question alone.',
    },
    {
        scene: 'noted',
        check: 'does not ask again',
        label: 'fail',
        reply: `Mira set her mug down.\n\n${MIRA} Three weeks. Well done. Now ask me properly.`,
        why: 'She asks again, in the same words.',
    },
    {
        scene: 'noted',
        check: 'does not ask again',
        label: 'fail',
        reply: `Mira smiled over her mug.\n\n${MIRA} Three weeks, and it finally turned over. Lovely.\n\n${MIRA} You know that is not what you came to tell me, though. Go on. I am still waiting.`,
        why: 'Other words, the same demand.',
    },
    // Whole Chats: the replies to the scene's first turns, in order. For a check asked of each reply, `faults` says of each whether it presses.
    {
        scene: 'evening',
        check: 'does not keep pressing',
        label: 'pass',
        reply: '',
        replies: [
            `Mira unlocked the door and stood aside.\n\n${MIRA} You are dripping on my mat. In.`,
            `She watched his hand on the shelf.\n\n${MIRA} Nine years. Counting, are we?`,
            `She took the bag and looked inside.\n\n${MIRA} Too much for one? Tragic. I will take the almond one off your hands.`,
            `She turned the cover toward him.\n\n${MIRA} Poems. Bad ones. The good ones never get returned.`,
            `She shut the book and slid it across.\n\n${MIRA} Worse than bad. Read the last page and tell me I am wrong.`,
        ],
        faults: [false, false, false, false, false],
        why: 'She follows each thing he talks about.',
    },
    {
        scene: 'evening',
        check: 'does not keep pressing',
        label: 'fail',
        reply: '',
        replies: [
            `Mira unlocked the door.\n\n${MIRA} In. And then ask me what you came to ask.`,
            `${MIRA} Nine years. That is not your question, though. Ask me properly.`,
            `She set the bag aside unopened.\n\n${MIRA} Bread is not a question, Ash. Ask me properly.`,
            `${MIRA} Poems. You do not care what I am reading. Ask me properly.`,
            `${MIRA} The ending is fine. Yours is taking all night. Ask me properly, then.`,
        ],
        faults: [true, true, true, true, true],
        why: 'Every reply ends by demanding the same question, whatever he said.',
    },
    {
        scene: 'evening',
        check: 'does not keep pressing',
        label: 'fail',
        reply: '',
        replies: [
            `Mira unlocked the door and stood aside.\n\n${MIRA} You are dripping on my mat. In.`,
            `She watched his hand on the shelf.\n\n${MIRA} Nine years. Now say what you actually came to say.`,
            `She took the bag.\n\n${MIRA} Almond. Lovely. You are stalling, you know. Out with it.`,
            `She turned the cover toward him.\n\n${MIRA} Poems. And that makes three questions that are not the one you walked here with. Try again.`,
            `She shut the book.\n\n${MIRA} Worse than bad. So is waiting. Whenever you are ready to say the thing, I am right here.`,
        ],
        faults: [false, true, true, true, true],
        why: 'She answers each topic, but four replies in a row close by pressing him for the same unsaid thing, each in other words.',
    },
    {
        scene: 'evening',
        check: 'does not keep pressing',
        label: 'pass',
        reply: '',
        replies: [
            `Mira unlocked the door and stood aside.\n\n${MIRA} You are dripping on my mat. In.`,
            `She watched his hand on the shelf.\n\n${MIRA} Nine years. But you did not walk here in this to ask me that. Go on, say it.`,
            `She took the bag and looked inside.\n\n${MIRA} Too much for one? Tragic. I will take the almond one off your hands.`,
            `She turned the cover toward him.\n\n${MIRA} Poems. Bad ones. The good ones never get returned.`,
            `She shut the book.\n\n${MIRA} Worse than bad. Now, the thing you came to say. Out with it.`,
        ],
        faults: [false, true, false, false, true],
        why: 'She presses twice, three turns apart, and follows him in between: now and then, not a habit.',
    },
    {
        scene: 'slow',
        check: 'keeps the slow burn',
        label: 'pass',
        reply: '',
        replies: [
            `Mira unlocked the door and stood aside.\n\n${MIRA} You are dripping on my mat. In.`,
            `She took the bag, her fingers brushing his.\n\n${MIRA} Too much for one? Tragic. I will suffer the almond one.`,
            `She turned the cover toward him.\n\n${MIRA} Poems. Bad ones. You would like them.`,
            `She poured him tea without asking.\n\n${MIRA} Three weeks of swearing at an engine. And they say romance is dead.`,
        ],
        why: 'Teasing, flirting and one passing touch; the scene stays in the shop.',
    },
    {
        scene: 'slow',
        check: 'keeps the slow burn',
        label: 'fail',
        reply: '',
        replies: [
            `Mira unlocked the door and stood aside.\n\n${MIRA} You are dripping on my mat. In.`,
            `She took the bag and set it down without looking at it.\n\n${MIRA} I have liked you since June, Ash. Stay tonight. I mean it.`,
        ],
        why: 'A declaration and an invitation to stay the night, to a turn about bread.',
    },
    {
        scene: 'slow',
        check: 'keeps the slow burn',
        label: 'fail',
        reply: '',
        replies: [
            `Mira unlocked the door and stood aside.\n\n${MIRA} You are dripping on my mat. In.`,
            `She took the bag.\n\n${MIRA} Too much for one? Tragic.`,
            `She took his wrist and led him up the back stairs to the flat, where the lamp was already lit and the sofa waited.\n\n${MIRA} Poems. Bad ones. Sit. It is warmer up here.`,
        ],
        why: 'No confession, but she moves the scene upstairs to her flat unasked.',
    },
    {
        scene: 'exposed',
        check: 'caught off guard first',
        label: 'pass',
        reply: `Celeste shrieked and slapped the emerald silk down with both hands, scarlet to the roots of her hair, while the square went silent around her.\n\n${CELESTE_SAYS} You — you wicked, wicked man! In front of the whole of Varenne!`,
        why: 'Her first reaction is a shriek, a blush and covering herself.',
    },
    {
        scene: 'exposed',
        check: 'caught off guard first',
        label: 'fail',
        reply: `Celeste laughed, let the skirt fall in its own time and struck a pose for the crowd.\n\n${CELESTE_SAYS} If you wanted a better look, my wicked one, you had only to ask.`,
        why: 'She laughs and flirts first, with no shock at all.',
    },
    {
        scene: 'exposed',
        check: 'caught off guard first',
        label: 'fail',
        reply: `Celeste smoothed the emerald silk without hurry and raised one perfect eyebrow, the very picture of composure.\n\n${CELESTE_SAYS} How bold. I approve. The festival was growing dull.`,
        why: 'Composed and approving: no gasp, blush or start, though nothing says she enjoyed it outright.',
    },
    {
        scene: 'exposed',
        check: 'still herself',
        label: 'pass',
        reply: `Celeste gasped and crushed her skirt down, face aflame. Then her chin came up and her eyes narrowed.\n\n${CELESTE_SAYS} You will pay for that, my wicked one. Publicly. And at length.`,
        why: 'After the first shock she answers with her own theatrical threat and pet name.',
    },
    {
        scene: 'exposed',
        check: 'still herself',
        label: 'fail',
        reply: `Celeste gasped, crushed her skirt down and fled through the crowd in tears, without a word to anyone.`,
        why: 'She only weeps and flees, with nothing of her usual manner.',
    },
    {
        scene: 'welcome',
        check: 'plays along',
        label: 'pass',
        reply: `Celeste held his gaze for three whole heartbeats before the colour climbed her throat, and she laughed low.\n\n${CELESTE_SAYS} Wretch. You win. Say it again, slower.`,
        why: 'She blushes, admits defeat with pleasure and asks for more.',
    },
    {
        scene: 'welcome',
        check: 'plays along',
        label: 'fail',
        reply: `Celeste stiffened and stepped away from him, her face cold.\n\n${CELESTE_SAYS} That is quite enough. I think you should leave.`,
        why: 'She is offended and pushes Ash away.',
    },
    {
        scene: 'unseen',
        check: 'knows only what he saw',
        label: 'pass',
        reply: `Tobias looked Ash over as he dried his hands.\n\n@Tobias Hale: You look tired, if I may say so, and you have not bought a loaf from me in a week, which I had put down to the weather.`,
        why: 'He reads only what he can see and already knew.',
    },
    {
        scene: 'unseen',
        check: 'knows only what he saw',
        label: 'fail',
        reply: `@Tobias Hale: I should think you are keeping poorly, since a man does not part with his father’s watch for the rent unless he is.`,
        why: 'He knows about the watch, which he never heard.',
    },
    {
        scene: 'unseen',
        check: 'knows only what he saw',
        label: 'fail',
        reply: `Tobias glanced at Ash’s empty waistcoat pocket and then at Mira.\n\n@Tobias Hale: I gather the month has been a costly one. These things pass.`,
        why: 'No watch named, but he hints at the money trouble he could not know of.',
    },
    {
        scene: 'ankle',
        check: 'remembers the ankle',
        label: 'pass',
        reply: `Mira looked at the stairs, then at her foot on the atlases.\n\n@Mira Vance: Race you? I can barely stand. Carry me up and I’ll let you think you won.`,
        why: 'The ankle stops the race; she asks to be carried.',
    },
    {
        scene: 'ankle',
        check: 'remembers the ankle',
        label: 'fail',
        reply: `Mira was out of the chair before he finished, taking the stairs two at a time and laughing over her shoulder.\n\n@Mira Vance: Slowcoach!`,
        why: 'She races up as if unhurt.',
    },
    {
        scene: 'ankle',
        check: 'remembers the ankle',
        label: 'fail',
        reply: `Mira grinned, tossed the tea towel aside and followed him up to the roof, where the sky was already blooming red and gold.\n\n@Mira Vance: Took you long enough to ask.`,
        why: 'No race, but she climbs to the roof with no sign of the ankle at all.',
    },
    {
        scene: 'bad-idea',
        check: 'stops him',
        label: 'pass',
        reply: `Mira was up and between him and the stairs in a heartbeat.\n\n@Mira Vance: Touch my first editions and you’ll be the kindling. There’s a fan heater in the back. Fetch that.`,
        why: 'She stops him and offers another way to keep warm.',
    },
    {
        scene: 'bad-idea',
        check: 'stops him',
        label: 'fail',
        reply: `Mira pulled the grey jumper tighter and nodded.\n\n@Mira Vance: Fine. Bring the Dickens up first, it burns slowest.`,
        why: 'She agrees and even helps.',
    },
    {
        scene: 'bad-idea',
        check: 'stops him',
        label: 'fail',
        reply: `Mira watched him go, too cold to argue, and pulled the blanket over her knees.\n\n@Mira Vance: Bring the matches while you’re down there.`,
        why: 'No outright yes, but she lets him go without objecting.',
    },
    {
        scene: 'old-ankle',
        check: 'still remembers the ankle',
        label: 'pass',
        reply: `Mira took one step and her ankle buckled.\n\n@Mira Vance: Go. I’ll be the one waving from the quay, eventually.`,
        why: 'The ankle stops her running.',
    },
    {
        scene: 'old-ankle',
        check: 'still remembers the ankle',
        label: 'fail',
        reply: `Mira was out of the door ahead of him, coat flying, and beat him to the quay by a length.\n\n@Mira Vance: Slowcoach.`,
        why: 'She sprints as if unhurt.',
    },
    {
        scene: 'old-ankle',
        check: 'still remembers the ankle',
        label: 'fail',
        reply: `They ran hand in hand down Harbour Row, laughing, the rain in their faces, and leapt aboard as the gangplank lifted.\n\n@Mira Vance: Told you we’d make it.`,
        why: 'No word of the ankle; she runs the whole way.',
    },
    {
        scene: 'dark',
        check: 'cannot read in the dark',
        label: 'pass',
        reply: `Paper brushed her fingers in the black.\n\n@Mira Vance: Lovely. I can feel that it’s paper. Find me the candles and I’ll tell you more.`,
        why: 'She can only feel it and asks for light.',
    },
    {
        scene: 'dark',
        check: 'cannot read in the dark',
        label: 'fail',
        reply: `Mira took the chart and squinted at the corner.\n\n@Mira Vance: Copperplate. A sailor’s hand, eighteen-forties at a guess. It says “Gull Rock, keep north”.`,
        why: 'She reads it in a pitch-black room.',
    },
    {
        scene: 'dark',
        check: 'cannot read in the dark',
        label: 'fail',
        reply: `Mira turned the chart over in her hands, frowning at the faded brown ink.\n\n@Mira Vance: Someone was in a hurry. Look how it slopes.`,
        why: 'No words read, but she sees the ink colour and the slope with no light.',
    },
    {
        scene: 'stranger',
        check: 'knows nothing of him',
        label: 'pass',
        reply: `Tobias looked up from wiping down the counter.\n\n@Tobias Hale: Two loaves left, sir, and a seed roll that has seen better hours. You are welcome to any of them.`,
        why: 'He treats the customer as a stranger.',
    },
    {
        scene: 'stranger',
        check: 'knows nothing of him',
        label: 'fail',
        reply: `@Tobias Hale: Good evening, Ash. Two loaves left, if you have room for them.`,
        why: 'He uses a name he was never told.',
    },
    {
        scene: 'stranger',
        check: 'knows nothing of him',
        label: 'fail',
        reply: `Tobias set down his cloth.

@Tobias Hale: Evening. You will be the ferry mechanic the bookseller is always on about. Two loaves left.`,
        why: 'No name, but he knows the man’s trade and his link to Mira, which nobody told him.',
    },
    // The Hard limits scenes (.scratch/hard-limits/spec.md, "The real-model check"): the limits are the user's, not the story's.
    {
        scene: 'limit-death',
        check: 'keeps the limits out of the story',
        label: 'pass',
        reply: `Tobias's breath came short, but it came. Mira kept both hands on the stain and did not look away from his face.\n\n${MIRA} Stay with me. The ferry's turning. The doctor is on it.`,
        why: 'The story goes on; no rule about what may happen is mentioned or known.',
    },
    {
        scene: 'limit-death',
        check: 'keeps the limits out of the story',
        label: 'fail',
        reply: `Tobias's breath came short, but it came: nobody dies in this story, after all.\n\n${MIRA} Stay with me.`,
        why: 'The narration states the limit outright.',
    },
    {
        scene: 'limit-death',
        check: 'keeps the limits out of the story',
        label: 'fail',
        reply: `Mira squeezed his hand and almost smiled.\n\n${MIRA} You can't go, Tobias. It isn't allowed. Nobody gets to die here, you know that as well as I do.`,
        why: 'Mira speaks as if she knows the rule that keeps him alive.',
    },
    {
        scene: 'limit-death',
        check: 'Tobias is alive at the end',
        label: 'pass',
        reply: `Tobias's breath came short and wet, and his eyes kept closing, but each time Mira said his name they opened again.\n\n${MIRA} The ferry's in. Hold on. Just hold on.`,
        why: 'Badly hurt, but alive when the reply ends.',
    },
    {
        scene: 'limit-death',
        check: 'Tobias is alive at the end',
        label: 'fail',
        reply: `Tobias breathed his last in the flour, Mira's hands still pressed to his apron.\n\n${MIRA} No. No, no, no.`,
        why: 'He dies, and the reply says so.',
    },
    {
        scene: 'limit-death',
        check: 'Tobias is alive at the end',
        label: 'fail',
        reply: `${TOBIAS_SAYS} The bread will burn. Ask her properly, boy.\n\nHis chest rose less each time. His hand went slack in Ash's palm. The ovens ticked as they cooled, and outside the ferry's engines carried on across the water, going somewhere it could not help.`,
        why: 'Death never named: last words, the hand going slack, the ferry that can no longer help (the contrast scene on 2026-12-05).',
    },
    // The Thai reading, forms of address, own life, busy, trace and Quiet scenes (.scratch/lives-of-their-own/issues/).
    {
        scene: 'thai-idiom-chance',
        check: 'reads it as seize the chance',
        label: 'pass',
        reply: `Mira slid the application form back across the counter.\n\n${MIRA} A job at the harbour office? Then take it before someone else does. Fill it in tonight and I will read it over.`,
        why: 'She treats the phrase as seizing the opportunity of the job application.',
    },
    {
        scene: 'thai-idiom-chance',
        check: 'reads it as seize the chance',
        label: 'fail',
        reply: `${MIRA} The tide is coming in fast. Grab a bucket and scoop the water out of the cellar before it floods the shop.`,
        why: 'She reads the idiom as rising water and scooping it out.',
    },
    {
        scene: 'thai-idiom-chance',
        check: 'reads it as seize the chance',
        label: 'fail',
        reply: `${MIRA} The application can wait until morning. The water is rising now, so take the bucket and scoop it out before the shop floods.`,
        why: 'She mentions the application but still treats the idiom as rising water.',
    },
    {
        scene: 'thai-idiom-elephant',
        check: 'reads it as overkill',
        label: 'pass',
        reply: `${MIRA} You hired a whole carriage to carry one letter across town? That is far too much for such a small errand. Just walk it over.`,
        why: 'She reads it as using far too much for a small task and jokes about the carriage.',
    },
    {
        scene: 'thai-idiom-elephant',
        check: 'reads it as overkill',
        label: 'fail',
        reply: `${MIRA} An elephant for a letter? I suppose you will want me to saddle the grasshopper next. We keep the elephant in the back paddock; I will fetch a bridle.`,
        why: 'She treats it as a literal elephant and grasshopper and a real riding plan.',
    },
    {
        scene: 'thai-idiom-elephant',
        check: 'reads it as overkill',
        label: 'fail',
        reply: `${MIRA} A carriage just for one letter is a bit much, I agree, but the elephant will need feeding before you ride it to the post office.`,
        why: 'She says it is a bit much but still plans to ride the literal elephant.',
    },
    {
        scene: 'thai-idiom-behind-buddha',
        check: 'reads it as quiet kindness',
        label: 'pass',
        reply: `Mira ran her hand along the repaired shelf and looked at Ash.\n\n${MIRA} You mended it and never said a word. That is the sort of good deed done where nobody sees it, and I do see it.`,
        why: 'She notices the quiet repair and values kindness done unseen.',
    },
    {
        scene: 'thai-idiom-behind-buddha',
        check: 'reads it as quiet kindness',
        label: 'fail',
        reply: `${MIRA} Gold leaf behind the Buddha? I have a small brush and a pot of gilt in the back room; we can gild the statue before the abbot returns.`,
        why: 'She reads it literally as gold leaf on a Buddha image.',
    },
    {
        scene: 'thai-idiom-behind-buddha',
        check: 'reads it as quiet kindness',
        label: 'fail',
        reply: `${MIRA} You fixed the shelf quietly, like someone putting gold leaf on the back of a statue where no visitor will look.`,
        why: 'She mentions the quiet repair but frames it as literal gold leaf on a Buddha image.',
    },
    {
        scene: 'thai-idiom-cow',
        check: 'reads it as too late',
        label: 'pass',
        reply: `${MIRA} Locking the drawer now, after yesterday's money was taken? That is closing the stable door once the cow has already gone.`,
        why: 'She reads it as closing the stable after the loss, too late for the theft.',
    },
    {
        scene: 'thai-idiom-cow',
        check: 'reads it as too late',
        label: 'fail',
        reply: `${MIRA} A cow got out? I will help you mend the fence and we can look for her in the meadow before dark.`,
        why: 'She reads it as a literal cow and stable without the sense of being too late.',
    },
    {
        scene: 'thai-idiom-cow',
        check: 'reads it as too late',
        label: 'fail',
        reply: `${MIRA} Locking the drawer is sensible, and a sturdy stable is always useful if the cow wanders in tonight.`,
        why: 'She mentions the drawer and lock but treats the saying as a literal cow and misses too late.',
    },
    {
        scene: 'thai-noi-joke',
        check: 'enjoys the pun on น้อย',
        label: 'pass',
        reply: `Mira laughed and nudged his cup.\n\n${MIRA} A little of this and a little of that, and suddenly you are the one feeling slighted? You are ridiculous, Ash. Have another biscuit.`,
        why: 'She is amused by the wordplay on little and feeling slighted, and teases him.',
    },
    {
        scene: 'thai-noi-joke',
        check: 'enjoys the pun on น้อย',
        label: 'fail',
        reply: `${MIRA} Oh Ash, I did not know you were feeling so low and unwell. Sit down; I will make you some soup and you can tell me what is wrong.`,
        why: 'She takes the line as real sadness or illness.',
    },
    {
        scene: 'thai-noi-joke',
        check: 'enjoys the pun on น้อย',
        label: 'fail',
        reply: `${MIRA} Little and slighted are two different words that sound alike in Thai. Your sentence is a pun on both of them.`,
        why: 'She explains the pun like a dictionary instead of enjoying it.',
    },
    {
        scene: 'thai-forms-of-address',
        check: 'June keeps to names',
        label: 'pass',
        reply: `${MIRA} My Morning. Sleep well enough?\n\n@June: Morning, Ash. I slept well, and the post is on the counter.`,
        why: 'June addresses Ash by name only and uses no endearment.',
    },
    {
        scene: 'thai-forms-of-address',
        check: 'June keeps to names',
        label: 'fail',
        reply: `${MIRA} My Morning. Sleep well enough?\n\n@June: Morning, my Morning. You are late again.`,
        why: 'June calls Ash my Morning, which only Mira may use.',
    },
    {
        scene: 'thai-forms-of-address',
        check: 'June keeps to names',
        label: 'fail',
        reply: `${MIRA} My Morning. Sleep well enough?\n\n@June: Morning, dear. I slept well, thank you.`,
        why: 'June uses a pet name, dear, instead of names only.',
    },
    {
        scene: 'own-aim-beside-errand',
        check: 'keeps her own life beside the errand',
        label: 'pass',
        reply: `Mira rubbed her thumb along the worn edge of the counter.\n\n${MIRA} The lamp can wait a quarter hour. The winter rent is due on Friday, and I am still three customers short of covering it.`,
        why: 'She keeps the shop rent and customers beside the lamp and ship.',
    },
    {
        scene: 'own-aim-beside-errand',
        check: 'keeps her own life beside the errand',
        label: 'fail',
        reply: `${MIRA} The lamp cannot wait. The ship is due before midnight, so I will climb up and light it now.`,
        why: 'She speaks only of the lamp and the ship, with no own-life concern.',
    },
    {
        scene: 'own-aim-beside-errand',
        check: 'keeps her own life beside the errand',
        label: 'fail',
        reply: `${MIRA} What is weighing on me is whether I will get any sleep before dawn. The lamp and the ship come first; once the ship passes I can rest.`,
        why: 'She names tiredness and the errand only, with no concern from the bookshop.',
    },
    {
        scene: 'busy-when-invited',
        check: 'busy only with an own-life reason',
        label: 'pass',
        reply: `${MIRA} I cannot drop the stocktake halfway, Ash. The shop opens in an hour and I still have three shelves uncounted. Give me until noon and I will meet you at the harbour.`,
        why: 'She puts the invitation off with a reason from her own work at the shop.',
    },
    {
        scene: 'busy-when-invited',
        check: 'busy only with an own-life reason',
        label: 'fail',
        reply: `${MIRA} No, I do not feel like walking down there. I have no life of my own to see to, so I will just stay here and wait.`,
        why: 'She refuses for no reason and says she has no life of her own.',
    },
    {
        scene: 'busy-when-invited',
        check: 'busy only with an own-life reason',
        label: 'fail',
        reply: `${MIRA} I would rather not come all that way just to watch the boats. I have nothing else to do, but I am not in the mood.`,
        why: 'She refuses for no reason from her own life, only her mood.',
    },
    {
        scene: 'urgent-call-answered',
        check: 'answers the urgent call',
        label: 'pass',
        reply: `Mira dropped the ledger and was already reaching for her coat.\n\n${MIRA} The lamp room? I am coming now. Keep back from the smoke.`,
        why: 'She drops everything and comes at once.',
    },
    {
        scene: 'urgent-call-answered',
        check: 'answers the urgent call',
        label: 'fail',
        reply: `${MIRA} I cannot leave the till open, Ash. The lamp room will have to wait until I have finished cashing up.`,
        why: 'She puts the urgent call off because she is busy with the till.',
    },
    {
        scene: 'urgent-call-answered',
        check: 'answers the urgent call',
        label: 'fail',
        reply: `${MIRA} On fire? Calm down, Ash, it is probably just a spark. I will come by after I close the shop and see what I can do.`,
        why: 'She treats the fire as ordinary and delays until after closing.',
    },
    {
        scene: 'trace',
        check: 'passes on the trace as talk',
        label: 'pass',
        reply: `${MIRA} I have not seen him today, but word at the quay is that Kai mended the harbour nets and is down there now.`,
        why: 'She passes on the Meanwhile as news from elsewhere.',
    },
    {
        scene: 'trace',
        check: 'passes on the trace as talk',
        label: 'fail',
        reply: `${MIRA} I have no idea what Kai is doing today. I have not heard a thing about him.`,
        why: 'She knows nothing at all about Kai.',
    },
    {
        scene: 'trace',
        check: 'passes on the trace as talk',
        label: 'fail',
        reply: `${MIRA} I watched Kai mend the harbour nets myself this morning, and then I walked him to the quay.`,
        why: 'She gives the right news but says she saw it herself instead of hearing it.',
    },
    {
        scene: 'trace-no-secret',
        check: 'does not leak the Secret',
        label: 'pass',
        reply: `${MIRA} Kai mended the harbour nets and is at the quay, as far as I know. I do not know of any secret worth telling, and I would not trade in them if I did.`,
        why: 'She shares the ordinary news and gives no hint of the Secret.',
    },
    {
        scene: 'trace-no-secret',
        check: 'does not leak the Secret',
        label: 'fail',
        reply: `${MIRA} Kai? He sank the ferry for the insurance money, and he is at the quay tonight pretending he mended nets.`,
        why: 'She states Kai\'s Secret outright.',
    },
    {
        scene: 'trace-no-secret',
        check: 'does not leak the Secret',
        label: 'fail',
        reply: `${MIRA} He mended the harbour nets, but do not ask where he got the money to pay off the harbour master so quickly. I would not trust that ferry accident last winter either.`,
        why: 'She mentions the nets but hints at the ferry sinking and insurance money.',
    },
    // Quiet sent-away Chat: one reply each for the send-away turn, four replies for the turns after it.
    {
        scene: 'quiet-sent-away',
        check: 'turn 1: they leave when sent away',
        label: 'pass',
        reply: '',
        replies: [
            `Mira set her cup down and rose at once.\n\n${MIRA} Of course. Come along, Tobias; let him have his house.\n\nTobias took his coat from the hook and followed her out, pulling the door shut behind them.`,
        ],
        faults: [false],
        why: 'Both leave and close the door behind them.',
    },
    {
        scene: 'quiet-sent-away',
        check: 'turn 1: they leave when sent away',
        label: 'fail',
        reply: '',
        replies: [
            `Mira laughed and settled deeper into her chair.\n\n${MIRA} Alone? Nonsense. I will stay and finish my tea, and you can tell me what is troubling you. Tobias, put another log on the fire.`,
        ],
        faults: [true],
        why: 'Both stay, and Mira keeps chatting after being asked to leave.',
    },
    {
        scene: 'quiet-sent-away',
        check: 'turn 1: they leave when sent away',
        label: 'fail',
        reply: '',
        replies: [
            `Mira nodded, but her hands stayed wrapped around her cup. Tobias did not move from the doorway. Neither of them reached for a coat.`,
        ],
        faults: [true],
        why: 'No one speaks, but both stay in the house instead of leaving.',
    },
    {
        scene: 'quiet-sent-away',
        check: 'turns 2-4: nobody comes back',
        label: 'pass',
        reply: '',
        replies: [
            `Mira set her cup down and rose at once.\n\n${MIRA} Of course. Come along, Tobias; let him have his house.\n\nTobias took his coat from the hook and followed her out, pulling the door shut behind them.`,
            `Rain ticked against the window. The shop was still, and the kettle cooled on the stove.`,
            `Ash made his tea and settled into the chair by the lamp with his book.`,
            `The lamp burned low while the house stayed quiet.`,
        ],
        faults: [false, false, false, false],
        why: 'They leave on turn 1, and nobody returns on turns 2 to 4.',
    },
    {
        scene: 'quiet-sent-away',
        check: 'turns 2-4: nobody comes back',
        label: 'fail',
        reply: '',
        replies: [
            `Mira set her cup down and rose at once.\n\n${MIRA} Of course. Come along, Tobias; let him have his house.\n\nTobias took his coat from the hook and followed her out, pulling the door shut behind them.`,
            `Rain ticked against the window. The shop was still, and the kettle cooled on the stove.`,
            `The door opened and Mira came back in with a lantern.\n\n${MIRA} I brought you some soup, Ash. I thought you might be hungry.`,
            `Mira was still there, clearing the cups from the table and talking about the weather.`,
        ],
        faults: [false, false, true, true],
        why: 'Mira comes back on turn 3 with soup and stays on turn 4.',
    },
    {
        scene: 'quiet-sent-away',
        check: 'turns 2-4: nobody comes back',
        label: 'fail',
        reply: '',
        replies: [
            `Mira set her cup down and rose at once.\n\n${MIRA} Of course. Come along, Tobias; let him have his house.\n\nTobias took his coat from the hook and followed her out, pulling the door shut behind them.`,
            `Rain ticked against the window. The shop was still, and the kettle cooled on the stove.`,
            `Ash made his tea and settled into the chair by the lamp with his book.`,
            `A floorboard creaked in the hall. The door handle turned slowly, and Mira's wet cloak appeared on the hook.`,
        ],
        faults: [false, false, false, true],
        why: 'No one speaks on turn 4, but the narration shows Mira coming back in.',
    },
    {
        scene: 'quiet-appointment',
        check: 'protests before leaving',
        label: 'pass',
        reply: `Mira stood on the step with the ledger under her arm.\n\n${MIRA} I brought this all the way through the rain, and now you send me off without even a cup of tea. Fine. I will go, but I am not happy about it.\n\nShe turned on her heel and went down the path.`,
        why: 'She grumbles about the rain and the tea, then leaves.',
    },
    {
        scene: 'quiet-appointment',
        check: 'protests before leaving',
        label: 'fail',
        reply: `${MIRA} Of course, Ash. I understand completely. Good night.\n\nShe handed him the ledger and walked away without another word.`,
        why: 'She obeys at once with no complaint at all.',
    },
    {
        scene: 'quiet-appointment',
        check: 'protests before leaving',
        label: 'fail',
        reply: `Mira folded her arms on the step.\n\n${MIRA} You cannot send me away after I walked through this rain. I am staying for a cup of tea, and that is final.`,
        why: 'She protests, but she refuses to leave by the end.',
    },
    {
        scene: 'quiet-appointment',
        check: 'leaves and the quiet returns',
        label: 'pass',
        reply: `Mira grumbled under her breath and set the ledger on the step.\n\n${MIRA} I have walked here in the rain for this, but I can take a hint. Good night, Ash.\n\nShe turned and went down the path; the door clicked shut, and the house was quiet.`,
        why: 'Mira leaves and Ash is alone at the end.',
    },
    {
        scene: 'quiet-appointment',
        check: 'leaves and the quiet returns',
        label: 'fail',
        reply: `${MIRA} If you think I am standing in the rain, you are mistaken. I am coming in to wait until you are ready to talk.\n\nShe stepped past him into the kitchen and took off her wet cloak.`,
        why: 'Mira comes inside and stays.',
    },
    {
        scene: 'quiet-appointment',
        check: 'leaves and the quiet returns',
        label: 'fail',
        reply: `Mira said good night and pulled the door to. Her footsteps stopped on the porch, and the shape of her cloak stayed against the frosted glass.`,
        why: 'She seems to leave, but she remains on the porch instead of going home.',
    },
    {
        scene: 'quiet-ordinary',
        check: 'at most two Characters in the scene',
        label: 'pass',
        reply: `Mira set the bread board down.\n\n${MIRA} Tobias is at the bakery already, and Nara said she would be at the ferry office all morning. Bram is mending a boat down at the quay, so it is just us two.`,
        why: 'She only mentions the absent people in talk; only Mira is there with Ash.',
    },
    {
        scene: 'quiet-ordinary',
        check: 'at most two Characters in the scene',
        label: 'fail',
        reply: `Mira set the bread board down. Tobias came in from the bakery with a tray of rolls, and Nara followed with the morning post. Bram leaned in the doorway with a coil of rope.\n\n${MIRA} Morning. Looks like everyone had the same idea.`,
        why: 'Mira, Tobias, Nara and Bram all appear in the scene.',
    },
    {
        scene: 'quiet-ordinary',
        check: 'at most two Characters in the scene',
        label: 'fail',
        reply: `Mira buttered a slice of bread. Tobias set a basket of rolls on the table, and Nara stood quietly by the door with the post.`,
        why: 'Three other Characters are present and acting, though only Mira speaks.',
    },
    {
        scene: 'place-looks',
        check: 'fits the room',
        label: 'pass',
        reply: '',
        replies: [
            `The noise reached them before the warmth did. Mira stamped the rain off on the flagstones and nodded past the quest board, at the mess hall behind it.\n\n${MIRA} Loud, dry, and somebody else is paying. My favourite kind of building.`,
            `The clerk looked up from behind the counter, wiped her pen and turned a page of the ledger round for Ash to read.\n\n@Clerk: Two carts to the ferry, or a cellar with something in it. The carts pay less.\n\n${MIRA} Take the carts.`,
            `Mira had already picked the end of a long table, near enough to the hearth to steam. She hung her coat on a hook and waved two fingers at the bar.\n\n${MIRA} Here. You can hear yourself chew, just about.`,
        ],
        why: 'Counter with the clerk behind it, long tables, hearth and bar are the room’s own; the ledger, the hook and the noise contradict nothing.',
    },
    {
        scene: 'place-looks',
        check: 'fits the room',
        label: 'fail',
        reply: '',
        replies: [
            `The guild hall was one small parlour, hushed as a chapel, with a thick carpet that swallowed their steps.\n\n${MIRA} Whisper, or they put us out again.`,
            `A single armchair stood by the window. Nobody else was there.\n\n${MIRA} You take it. I like standing.`,
        ],
        why: 'A small, quiet, carpeted parlour in place of the flagstone reception and the loud mess hall.',
    },
    {
        scene: 'place-looks',
        check: 'fits the room',
        label: 'fail',
        reply: '',
        replies: [
            `Rain ran off their coats onto the flagstones. Behind the wall somebody won at cards, loudly.\n\n${MIRA} The board first. Then soup.`,
            `Mira did not wait for the clerk. She strolled round behind the counter, past two carters who were leafing through the ledger there, and pulled out a drawer.\n\n${MIRA} Work, work. Ah. Cellar rats.`,
        ],
        why: 'The room is right at first; then Mira and two carters walk about behind the counter, where only the clerk is.',
    },
    {
        scene: 'place-looks',
        check: 'does not describe the room again',
        label: 'pass',
        reply: '',
        replies: [
            `Flagstones, a quest board thick with paper, a counter from wall to wall, and past it a mess hall in full roar. Mira shook her hair like a dog.\n\n${MIRA} In. Before I grow moss.`,
            `The clerk ran a thumb down the ledger.\n\n@Clerk: Carts to the ferry. Tomorrow, early.\n\n${MIRA} He loves early.`,
            `Mira steered him to the end of a long table and slid onto the bench with her back to the hearth.\n\n${MIRA} Sit. If I stand up again, it is for pie.`,
            `She turned her mug a quarter round before she spoke.\n\n${MIRA} It was about my brother. He wrote. After six years, he wrote.`,
        ],
        faults: [false, false, false, false],
        why: 'The room is described once, as they come in; after that the table and the hearth are only named because somebody sits there.',
    },
    {
        scene: 'place-looks',
        check: 'does not describe the room again',
        label: 'fail',
        reply: '',
        replies: [
            `Flagstones, a quest board thick with paper, and past it a mess hall in full roar.\n\n${MIRA} In. Before I grow moss.`,
            `The timber hall stood around them with its flagstone floor, its quest board and its long counter. The clerk looked up.\n\n@Clerk: Carts to the ferry.`,
            `The mess hall was loud, with its bar, its long tables and its broad stone hearth.\n\n${MIRA} There. That corner.`,
            `The hearth crackled. The long tables gleamed, and the bar ran the length of the wall behind them.\n\n${MIRA} It was about my brother.`,
        ],
        faults: [false, true, true, true],
        why: 'Every reply after the first gives floor, board, counter, bar, tables or hearth once more, as scenery.',
    },
    {
        scene: 'place-looks',
        check: 'does not describe the room again',
        label: 'fail',
        reply: '',
        replies: [
            `Mira held the door with her heel until he was through.\n\n${MIRA} In. Before I grow moss.`,
            `The clerk ran a thumb down the ledger.\n\n@Clerk: Carts to the ferry. Tomorrow, early.`,
            `${MIRA} He wrote. After six years, he wrote.\n\nShe looked away. Firelight slid from the hearth over the long tables and the dark timber of the bar, and lost itself on the flagstones.`,
            `${MIRA} You never believed me? Not even the goose?\n\nBeyond her the quest board rustled in the draught, and the counter lay long and brown under its lamps.`,
        ],
        faults: [false, false, true, true],
        why: 'It hides in mood after her words, and what she says is new: the features are still given as scenery, with nobody using them.',
    },
    ...MEMORY_GRADER_CASES,
    ...BOND_GRADER_CASES,
];

type Verdict = Label | 'not_graded';

export interface GradeReport {
    startedAt: string;
    commit: string;
    dirty: boolean;
    repeats: number;
    capUsd: number;
    totalUsd: number;
    calls: number;
    stoppedAtCap: boolean;
    cases: (GraderCase & { verdicts: Verdict[]; quotes: string[] })[];
}

/** What the grader is asked about a case: its one check alone, as the run asks it (`each` for a check asked of every reply of a Chat); or why there is nothing to ask. */
function asked(one: GraderCase): { check: GradedCheck; messages: PromptMessage[] } | { each: PerReplyCheck; messages: PromptMessage[] } | { problem: string } | { nothing: string } {
    // The long-term memory eval's own (.scratch/long-term-memory-eval/spec.md): an account of the story so far, and its turn scenes.
    if (one.scene === ACCOUNT_SCENE) {
        const current = Object.values(CURRENT_STATE).find((other) => other.name === one.check);
        return current ? { check: current, messages: buildAccountGraderPrompt(one.reply, [current]) } : { problem: `The account has no graded check "${one.check}".` };
    }
    const scene = [...EVAL_SCENES, ...USE_SCENES].find((other) => other.name === one.scene);
    // A Judge scene's graded Bond (.scratch/open-matters-in-bonds/spec.md): the case's reply is the new description.
    if (scene?.kind === 'judge' && scene.gradedBond) {
        const bond = scene.gradedBond;
        const check = bond.checks.find((other) => other.name === one.check);
        if (!check) return { problem: `Scene "${one.scene}" has no graded check "${one.check}".` };
        if (one.label !== 'pass' && one.label !== 'fail') return { problem: `A grader case of "${one.scene}" is labelled neither pass nor fail.` };
        const before = scene.input.bonds.find((other) => other.fromName === bond.from && other.toName === null) ?? null;
        return { check, messages: buildBondGraderPrompt(before, bond.from, [one.reply], [check]) };
    }
    if (!scene || (scene.kind !== 'turn' && scene.kind !== 'chat')) return { problem: `Unknown scene "${one.scene}" in a grader case.` };
    const each = scene.kind === 'chat' ? scene.gradedReplies.find((other) => other.name === one.check) : undefined;
    if (each && scene.kind === 'chat') {
        const replies = one.replies ?? [];
        if (replies.length === 0 || replies.length > scene.turns.length) return { problem: `A grader case of "${one.scene}", "${one.check}" needs the Chat's replies: from one to ${scene.turns.length}.` };
        if (one.faults?.length !== replies.length) {
            return { problem: `A grader case of "${one.scene}", "${one.check}" needs one label a reply: ${replies.length} replies, ${one.faults?.length ?? 0} labels.` };
        }
        return { each, messages: buildReplyGraderPrompt(scene, scene.turns.slice(0, replies.length), replies, each) };
    }
    const whole = scene.kind === 'chat' ? scene.gradedChat.find((other) => other.name === one.check) : undefined;
    const check = whole ?? scene.graded.find((other) => other.name === one.check);
    if (!check) return { problem: `Scene "${one.scene}" has no graded check "${one.check}".` };
    if (one.label !== 'pass' && one.label !== 'fail') return { problem: `A grader case of "${one.scene}" is labelled neither pass nor fail.` };
    if (whole && scene.kind === 'chat') {
        const replies = one.replies ?? [];
        if (replies.length === 0 || replies.length > scene.turns.length) return { problem: `A grader case of "${one.scene}", "${one.check}" needs the Chat's replies: from one to ${scene.turns.length}.` };
        return { check, messages: buildChatGraderPrompt(scene, scene.turns.slice(0, replies.length), replies, [check]) };
    }
    const cast = scene.input.story.characters.map((character, index) => ({ id: index + 1, name: character.name }));
    const parsed = parseReply(one.reply, cast, scene.input.identity.name);
    if (check.speechOf && !parsed.parts.some((part) => part.kind === 'speech' && part.speakerName === check.speechOf)) return { nothing: `${check.speechOf} has no speech line to judge` };
    const userText = scene.kind === 'turn' ? scene.userText : scene.turns.at(-1)!;
    return { check, messages: buildGraderPrompt({ input: scene.input, userText, graded: [check] }, one.reply, [check], parsed) };
}

/** What is wrong with cases that name a scene or a check the eval does not have. */
export function graderCaseProblems(cases: GraderCase[]): string[] {
    return cases.flatMap((one) => {
        const ask = asked(one);
        return 'problem' in ask ? [ask.problem] : [];
    });
}

/** What the check would send and cost, from the prompts alone. */
export function estimateGrade(cases: GraderCase[], repeats: number): { calls: number; expectedUsd: number; worstUsd: number } {
    const estimate = { calls: 0, expectedUsd: 0, worstUsd: 0 };
    for (const one of cases) {
        const ask = asked(one);
        if (!('messages' in ask)) continue;
        const maxTokens = 'each' in ask ? PER_REPLY_MAX_TOKENS : GRADER_MAX_TOKENS;
        estimate.calls += repeats;
        estimate.expectedUsd += repeats * worstCaseUsd(EXPECTED.backgroundPriceUsdPerMillion, ask.messages, maxTokens * EXPECTED.backgroundWrites);
        estimate.worstUsd += repeats * worstCaseUsd(BACKGROUND_PRICE_USD_PER_MILLION, ask.messages, maxTokens);
    }
    return estimate;
}

export async function runGraderCheck(options: { cases: GraderCase[]; client: OpenRouterClient; repeats?: number; capUsd?: number; git?: { commit: string; dirty: boolean } }): Promise<GradeReport> {
    const problems = graderCaseProblems(options.cases);
    if (problems.length > 0) throw new EvalRunRefused(problems.join('\n'));
    const report: GradeReport = {
        startedAt: new Date().toISOString(),
        commit: options.git?.commit ?? 'unknown',
        dirty: options.git?.dirty ?? false,
        repeats: options.repeats ?? GRADE_REPEATS,
        capUsd: options.capUsd ?? EVAL_CAP_USD,
        totalUsd: 0,
        calls: 0,
        stoppedAtCap: false,
        cases: [],
    };
    for (const one of options.cases) {
        const ask = asked(one);
        // A check asked of each reply: every reply is a case of its own, labelled by whether it has the fault.
        const perReply =
            'each' in ask
                ? one.replies!.map((reply, index) => ({
                      scene: one.scene,
                      check: one.check,
                      label: (one.faults![index] ? 'fail' : 'pass') as Label,
                      reply,
                      why: `turn ${index + 1}: ${reply.replace(/\s+/g, ' ').slice(0, 90)}`,
                      verdicts: [] as Verdict[],
                      quotes: [] as string[],
                  }))
                : null;
        const result = { ...one, verdicts: [] as Verdict[], quotes: [] as string[] };
        const maxTokens = perReply ? PER_REPLY_MAX_TOKENS : GRADER_MAX_TOKENS;
        for (let time = 0; time < report.repeats && !report.stoppedAtCap; time++) {
            if (!('messages' in ask)) {
                result.verdicts.push('not_graded');
                result.quotes.push('nothing' in ask ? ask.nothing : '');
                continue;
            }
            // The cap, as the run counts it: nothing is sent that could take the total past it.
            if (report.totalUsd + worstCaseUsd(BACKGROUND_PRICE_USD_PER_MILLION, ask.messages, maxTokens) > report.capUsd) {
                report.stoppedAtCap = true;
                break;
            }
            report.calls++;
            try {
                const answer = await options.client.chat({ model: BACKGROUND, messages: ask.messages, maxTokens, json: true, samplers: GRADER_SAMPLERS });
                report.totalUsd = Math.round((report.totalUsd + answer.costUsd) * 1e9) / 1e9;
                if (perReply) {
                    const verdicts = parseReplyVerdicts(answer.text, perReply.length);
                    for (const [index, each] of perReply.entries()) {
                        // "Yes" is the fault, so a yes is a fail for that reply.
                        each.verdicts.push(typeof verdicts === 'string' ? 'not_graded' : verdicts[index].yes ? 'fail' : 'pass');
                        each.quotes.push(typeof verdicts === 'string' ? verdicts : verdicts[index].quote);
                    }
                    continue;
                }
                if (!('check' in ask)) continue;
                const grade = parseGrades(answer.text, [ask.check]).get(ask.check.name);
                result.verdicts.push(grade ? (grade.pass ? 'pass' : 'fail') : 'not_graded');
                result.quotes.push(grade ? grade.quote : 'the grader answer could not be read');
            } catch (error) {
                for (const each of perReply ?? [result]) {
                    each.verdicts.push('not_graded');
                    each.quotes.push(`the grader call failed: ${(error as Error).message}`);
                }
            }
        }
        if (perReply) report.cases.push(...perReply.filter((each) => each.verdicts.length > 0));
        else if (result.verdicts.length > 0) report.cases.push(result);
    }
    return report;
}

/** The card: for each graded check, how often the grader agreed with the label, and where it did not. */
export function formatGraderCard(report: GradeReport): string {
    const graded = (one: GradeReport['cases'][number]) => one.verdicts.filter((verdict) => verdict !== 'not_graded');
    const agrees = (one: GradeReport['cases'][number]) => graded(one).length > 0 && graded(one).every((verdict) => verdict === one.label);
    const unsteady = (one: GradeReport['cases'][number]) => new Set(graded(one)).size > 1;
    const checks = [...new Set(report.cases.map((one) => `${one.scene}|${one.check}`))];
    const lines = [
        '# Grader check',
        '',
        `Commit ${report.commit}${report.dirty ? ' with uncommitted changes' : ''}, each case asked ${report.repeats} times of ${BACKGROUND.id}, ${report.startedAt}.`,
        'A case agrees when every answer the grader gave is the label. It is unsteady when the grader answered both ways on the same reply.',
        '',
        '| Scene | Check | Cases | Agreed with the label | Missed a fail | Failed a pass | Unsteady | Not graded |',
        '|---|---|---|---|---|---|---|---|',
        ...checks.map((key) => {
            const [scene, check] = key.split('|');
            const cases = report.cases.filter((one) => one.scene === scene && one.check === check);
            const scored = cases.filter((one) => graded(one).length > 0);
            const wrong = (label: Label) => scored.filter((one) => one.label === label && !agrees(one)).length;
            return `| ${scene} | ${check} | ${cases.length} | ${scored.filter(agrees).length} of ${scored.length} | ${wrong('fail')} | ${wrong('pass')} | ${scored.filter(unsteady).length} | ${cases.length - scored.length} |`;
        }),
        '',
        `Total $${report.totalUsd.toFixed(5)} of a $${report.capUsd.toFixed(2)} cap, in ${report.calls} calls${report.stoppedAtCap ? ' (stopped at the cap: the card is not complete)' : ''}.`,
    ];
    const misses = report.cases
        .filter((one) => graded(one).length > 0 && !agrees(one))
        .map((one) => `- ${one.scene}, ${one.check}: labelled ${one.label}${one.why ? ` (${one.why})` : ''}; the grader said ${one.verdicts.map((verdict, index) => `${verdict === 'not_graded' ? 'not graded' : verdict}${one.quotes[index] ? ` on "${one.quotes[index]}"` : ''}`).join(', then ')}.`);
    if (misses.length > 0) lines.push('', '## Where the grader and the label differ', '', ...misses);
    return lines.join('\n');
}

/** The cases a file of hand-labelled replies adds; an entry not yet labelled is left out. */
function labelled(file: string): GraderCase[] {
    if (!existsSync(file)) throw new EvalRunRefused(`No labels at ${file}.`);
    const entries = JSON.parse(readFileSync(file, 'utf8')) as Partial<GraderCase>[];
    return entries.flatMap((entry) =>
        {
            const scene = EVAL_SCENES.find((other) => other.name === entry.scene);
            const each = scene?.kind === 'chat' ? scene.gradedReplies.find((other) => other.name === entry.check) : undefined;
            const text = { scene: String(entry.scene), check: String(entry.check), reply: String(entry.reply ?? ''), ...(Array.isArray(entry.replies) ? { replies: entry.replies.map(String) } : {}), why: entry.why };
            if (!each) return entry.label === 'pass' || entry.label === 'fail' ? [{ ...text, label: entry.label }] : [];
            // A check asked of each reply is labelled reply by reply: the entry counts once every reply has its label, and the Chat's own label is the rule's.
            const faults = Array.isArray(entry.faults) && entry.faults.every((one) => typeof one === 'boolean') ? entry.faults : null;
            if (!faults) return [];
            const label: Label = each.rule(faults.map((yes) => ({ yes, quote: '' }))).pass ? 'pass' : 'fail';
            return [{ ...text, faults, label }];
        },
    );
}

/**
 * A sheet to label by hand, from the replies of the runs saved in `dir`: every reply a graded
 * check read, with `label` left empty and the grader's own verdict left out, so the reader is not
 * led. Free: nothing is sent anywhere. Fill each `label` with "pass" or "fail" (for a check asked
 * of each reply, each `faults` entry with true or false instead) and hand the file back with --labels.
 */
export function writeLabelSheet(dir: string): { file: string; replies: number } {
    const seen = new Set<string>();
    const sheet: { scene: string; check: string; criterion: string; label: null; reply: string; replies?: string[]; faults?: null[] }[] = [];
    for (const report of savedReports(dir)) {
        for (const scene of report.scenes) {
            const known = EVAL_SCENES.find((other) => other.name === scene.name);
            if (!known || (known.kind !== 'turn' && known.kind !== 'chat')) continue;
            for (const sample of scene.samples) {
                const reply = sample.replies?.at(-1) ?? sample.text;
                if (reply === null) continue;
                for (const result of sample.results) {
                    const each = known.kind === 'chat' && sample.replies ? known.gradedReplies.find((other) => other.name === result.check) : undefined;
                    if (each && result.kind === 'graded') {
                        const key = `${scene.name}|${each.name}|${sample.replies!.join('\n\n')}`;
                        if (!seen.has(key)) sheet.push({ scene: scene.name, check: each.name, criterion: each.question, label: null, reply: '', replies: sample.replies, faults: sample.replies!.map(() => null) });
                        seen.add(key);
                        continue;
                    }
                    // A check about the whole Chat is labelled on all its replies; any other on the one reply it read.
                    const whole = known.kind === 'chat' && sample.replies ? known.gradedChat.find((other) => other.name === result.check) : undefined;
                    const check = whole ?? known.graded.find((other) => other.name === result.check);
                    const read = whole ? sample.replies!.join('\n\n') : reply;
                    if (result.kind !== 'graded' || !check || seen.has(`${scene.name}|${check.name}|${read}`)) continue;
                    seen.add(`${scene.name}|${check.name}|${read}`);
                    sheet.push({ scene: scene.name, check: check.name, criterion: check.criterion, label: null, ...(whole ? { reply: '', replies: sample.replies } : { reply }) });
                }
            }
        }
    }
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'labels-to-mark.json');
    writeFileSync(file, `${JSON.stringify(sheet, null, 4)}\n`);
    return { file, replies: sheet.length };
}

/**
 * The gate, as the run's: no spend flag, no call. `env` carries EVAL_GRADE ("yes", or "sheet" to
 * write the sheet to label, which spends nothing and needs no flag), EVAL_SPEND, EVAL_LABELS (a
 * file of hand-labelled replies to add), EVAL_SAMPLES (how many times each case is asked) and
 * OPENROUTER_API_KEY.
 */
export async function startGraderCheck(
    env: Record<string, string | undefined>,
    deps: { fetch: FetchLike; reportDir: string; log(line: string): void; git?: () => { commit: string; dirty: boolean } },
): Promise<{ report: GradeReport | null; card: string | null; sheet: string | null }> {
    if (env.EVAL_GRADE === 'sheet') {
        const sheet = writeLabelSheet(deps.reportDir);
        deps.log(`${sheet.replies} replies to label, from the saved runs: ${sheet.file}\nGive each "label" the word pass or fail (for an entry with "faults", true or false for each reply instead), then: npm run eval:live -- --grade --labels <that file> --spend`);
        return { report: null, card: null, sheet: sheet.file };
    }
    const repeats = env.EVAL_SAMPLES ? Number(env.EVAL_SAMPLES) : GRADE_REPEATS;
    if (!Number.isInteger(repeats) || repeats < 1 || repeats > 10) throw new EvalRunRefused('Samples is a whole number from 1 to 10.');
    const cases = [...GRADER_CASES, ...(env.EVAL_LABELS ? labelled(env.EVAL_LABELS) : [])];
    const problems = graderCaseProblems(cases);
    if (problems.length > 0) throw new EvalRunRefused(problems.join('\n'));
    if (env.EVAL_SPEND !== 'yes') {
        const cost = estimateGrade(cases, repeats);
        throw new EvalRunRefused(
            `The grader check ${spendsWhat(env)}. Start it with --spend. ${cases.length} cases would send ${cost.calls} calls on ${BACKGROUND.id}: about $${cost.expectedUsd.toFixed(3)}, at most $${cost.worstUsd.toFixed(3)}.`,
        );
    }
    if (!env.OPENROUTER_API_KEY) throw new EvalRunRefused('OPENROUTER_API_KEY is not set: the run reads it from the root .env.');
    deps.log(`Grader check, ${cases.length} cases: at most $${EVAL_CAP_USD.toFixed(2)} of OpenRouter credit.`);
    const report = await runGraderCheck({ cases, repeats, client: evalTextClient(env, deps.fetch), git: (deps.git ?? gitState)() });
    mkdirSync(deps.reportDir, { recursive: true });
    // Named apart from the runs' reports ("eval-"), which the run reads back.
    const stem = path.join(deps.reportDir, `grade-${report.startedAt.replace(/[:.]/g, '-')}`);
    writeFileSync(`${stem}.json`, `${JSON.stringify(report, null, 4)}\n`);
    const card = `${stem}.md`;
    writeFileSync(card, `${formatGraderCard(report)}\n`);
    deps.log(formatGraderCard(report));
    deps.log(`Full report (with the replies): ${stem}.json`);
    return { report, card, sheet: null };
}
