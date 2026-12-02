import { layersOf } from './harness/prompt-layers.js';
import { repeatedTopics, repeatedTopicsLine } from '../src/manager/chat/speech/repeated-phrases.js';
import { buildTurnPrompt, PromptHistoryMessage, PromptScene, TurnPromptInput } from '../src/manager/chat/turn/prompt.js';
import { Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';

// .scratch/worn-topics-and-scene-openings/spec.md

const AURELIE = 'Lady Aurelie Vellacourt';
const NAMES = ['Rin', 'Cecile Rosier', AURELIE, 'Dame Isolde Blauvelt'];

/** Live Chat 9, 2026-12-02, shortened: Aurelie's ledger told in other words, reply after reply. */
const LEDGER = [
    `Isolde splits the log clean.\n@${AURELIE}: You're better at this than me. I'm writing that down in my ledger as observation, not complaint.\n@Dame Isolde Blauvelt: Ten years of drills, my lady.`,
    `The chairs scrape in.\n@${AURELIE}: Worth it. This is going in the ledger under supper, and the underline is staying twice.\n@Cecile Rosier: I can't remember the last supper like this.`,
    `The jar comes out.\n@${AURELIE}: You made this. I'm putting the jam in the ledgers too.\n@Cecile Rosier: Nobody here is going to write down that you were nice.`,
    `The table goes very still.\n@${AURELIE}: I hadn't thought about it at all, actually. How many rooms does the cottage have?\n@Dame Isolde Blauvelt: The inn has a room.`,
];

describe('Worn topics', () => {
    it("names the word one Character's speech keeps bringing up in other words", () => {
        expect(repeatedTopics(LEDGER, NAMES)).toEqual([{ speaker: AURELIE, word: 'ledgers' }]);
        expect(repeatedTopicsLine(repeatedTopics(LEDGER, NAMES))).toBe(
            `${AURELIE} has brought up "ledgers" in several recent replies: leave it out of this reply, and let ${AURELIE} talk about something else.`,
        );
    });

    it('needs three of the last four replies', () => {
        expect(repeatedTopics(LEDGER.slice(0, 2), NAMES)).toEqual([]);
        expect(repeatedTopics([...LEDGER.slice(0, 2), 'Rain.', 'Rain.', 'Rain.'], NAMES)).toEqual([]);
    });

    it("counts only that Character's own lines, never narration or another speaker", () => {
        const narration = ['The ledger sits open.', 'The ledger sits open again.', 'The ledger, still open.'];
        expect(repeatedTopics(narration, NAMES)).toEqual([]);
        const spread = [`@${AURELIE}: The ledger.`, '@Cecile Rosier: The ledger.', '@Dame Isolde Blauvelt: The ledger.'];
        expect(repeatedTopics(spread, NAMES)).toEqual([]);
    });

    it("leaves the story's own material alone: the Scene, the user's words, the Persona, the Character's card", () => {
        expect(repeatedTopics(LEDGER, NAMES, ['The royal ball. Aurelie keeps the ledger of the court.'])).toEqual([]);
    });

    it('never names names, common words or short words', () => {
        const replies = [`@${AURELIE}: Rin, really, thank you.`, `@${AURELIE}: Rin, really, thank you again.`, `@${AURELIE}: Really, Rin, thank you.`];
        expect(repeatedTopics(replies, NAMES)).toEqual([]);
    });

    it('never names how someone talks, only what they talk about (live Chat 9 on GLM-5.3)', () => {
        const manner = [
            `@Cecile Rosier: Technically it's salt. I'll watch the fire instead.`,
            `@Cecile Rosier: Technically, that's a real job. Instead of asking, I'm watching.`,
            `@Cecile Rosier: It does smell good, technically. I'll sit here instead.`,
        ];
        expect(repeatedTopics(manner, NAMES)).toEqual([]);
    });
});

function turnInput(overrides: Partial<TurnPromptInput>): TurnPromptInput {
    return {
        story: {
            setting: 'A cottage by the Hushwood lake.',
            pov: Pov.Second,
            tense: Tense.Present,
            replyLength: ReplyLength.Medium,
            characters: [
                { name: AURELIE, appearance: 'Glasses.', personality: 'Warm and curious. Food is how she shows love.', voice: 'Quick.', exampleLines: [], background: '', secrets: '' },
            ],
        },
        identity: { name: 'Rin', description: 'A nine-tailed fox who keeps to the lake.' },
        scene: null,
        bonds: [],
        arcs: [],
        memories: [],
        history: [],
        userText: 'I pour the tea.',
        ...overrides,
    };
}

const closingOf = (input: TurnPromptInput): string => {
    const messages = buildTurnPrompt(input).messages;
    return messages[messages.length - 1].content;
};

describe('Worn topics in the turn prompt', () => {
    const history = (replies: string[], user = 'I pour the tea.'): PromptHistoryMessage[] =>
        replies.flatMap((text) => [{ role: 'user' as const, text: user }, { role: 'assistant' as const, text }]);

    it('names the worn topic before the final instruction', () => {
        expect(closingOf(turnInput({ history: history(LEDGER) }))).toContain(`${AURELIE} has brought up "ledgers" in several recent replies`);
    });

    it("leaves a topic the user's own Messages bring up", () => {
        expect(closingOf(turnInput({ history: history(LEDGER, 'What is in your ledger?') }))).not.toContain('has brought up');
    });

    it("leaves a topic on the Character's card or in the Scene", () => {
        const carded = turnInput({ history: history(LEDGER) });
        carded.story.characters[0].exampleLines = ['"It all goes in my ledger."'];
        expect(closingOf(carded)).not.toContain('has brought up');
        const scene: PromptScene = { name: 'Accounts', situation: 'Aurelie audits the ledger.', moveOnCondition: '' };
        expect(closingOf(turnInput({ history: history(LEDGER), scene }))).not.toContain('has brought up');
    });
});

const BALL: PromptScene = {
    name: 'The Ball at the Opal Palace',
    situation: 'Valcrest: the royal ball.',
    moveOnCondition: "Rin's power has been seen by the whole court.",
};

function sceneLayerOf(input: TurnPromptInput): string {
    const system = layersOf(buildTurnPrompt(input));
    const start = system.indexOf('# Current Scene');
    const end = system.indexOf('\n\n# ', start + 1);
    return system.slice(start, end);
}

describe('A Scene the Judge has just moved into', () => {
    it('asks the Characters to start toward where it happens, instead of not hurrying', () => {
        const opening = sceneLayerOf(turnInput({ scene: { ...BALL, replies: 0, justMovedOn: true } }));
        expect(opening).toContain('The story has only just moved into this Scene.');
        expect(opening).toContain('If it is not yet where this Scene takes place, let the Characters, in character, start toward it in this reply');
        expect(opening).toContain('bring up what is coming, make plans, set a day or set out, without cutting short what is happening now');
        expect(opening).toContain("Never write Rin's part of it.");
        expect(opening).toContain("This Scene moves on once: Rin's power has been seen by the whole court. Let that happen naturally; never force it.");
        expect(opening).not.toContain("Don't hurry toward it");
    });

    it('works with no move-on condition too', () => {
        expect(sceneLayerOf(turnInput({ scene: { ...BALL, moveOnCondition: '', justMovedOn: true } }))).toContain('start toward it in this reply');
    });

    it('is the calm line without it', () => {
        const calm = sceneLayerOf(turnInput({ scene: { ...BALL, replies: 3 } }));
        expect(calm).toContain("Don't hurry toward it");
        expect(calm).not.toContain('only just moved');
    });
});
