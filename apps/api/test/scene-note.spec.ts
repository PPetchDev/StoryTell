import { buildSceneNotePrompt, readSceneNote, SCENE_NOTE_MAX, SceneNoteInput } from '../src/manager/chat/thoughts/scene-note.js';
import { buildTurnPrompt, TurnPromptInput } from '../src/manager/chat/turn/prompt.js';
import { Pov, ReplyLength, Tense } from '../src/model/story/entities/story.entity.js';

const INPUT: SceneNoteInput = {
    setting: 'A quiet harbour town in late autumn.',
    identityName: 'Ash',
    present: ['Mira Vance', 'Tobias Hale'],
    place: 'the bookshop',
    timeOfDay: 'evening',
    story: [
        'Mira missed the last rung and landed badly; her ankle turned under her.',
        'Ash: With Tobias gone next door, Ash tells Mira he sold his father’s watch.',
        'The bell rang. Tobias came back in, flour to the elbows.',
    ],
    userText: 'Ash dares Mira to race him to the roof.',
};

const text = (messages: { content: string }[]) => messages.map((message) => message.content).join('\n');

// Spec: .scratch/characters-think-first/spec.md, "Scene note".
describe('Scene note', () => {
    it('asks for where things stand now, from the story alone: the people present, the place and time, the story and the user’s turn', () => {
        const prompt = buildSceneNotePrompt(INPUT);
        const asked = text(prompt.messages);

        expect(asked).toContain('Mira Vance, Tobias Hale');
        expect(asked).toContain('the bookshop');
        expect(asked).toContain('evening');
        expect(asked).toContain('her ankle turned under her');
        expect(asked).toContain('Ash: Ash dares Mira to race him to the roof.');
        // What it is for: what still holds, and who does not know what.
        expect(asked).toMatch(/injur/i);
        expect(asked).toMatch(/was not there|were not there/);
        expect(asked).toMatch(/Never suggest what should happen next/);
        expect(prompt.maxTokens).toBeGreaterThan(0);
    });

    it('keeps the newest of a long story and drops the oldest', () => {
        const long = Array.from({ length: 400 }, (_, index) => `Line ${index} of the story, long enough to count for something here.`);
        const asked = text(buildSceneNotePrompt({ ...INPUT, story: long }).messages);

        expect(asked).toContain('Line 399 of the story');
        expect(asked).not.toContain('Line 0 of the story');
    });

    it('reads the note as its lines, out of a code fence, and cut to five lines within its cap', () => {
        expect(readSceneNote('```\n- Mira’s ankle is twisted: she cannot run.\n- Tobias does not know about the watch.\n```')).toBe(
            '- Mira’s ankle is twisted: she cannot run.\n- Tobias does not know about the watch.',
        );
        const many = Array.from({ length: 40 }, (_, index) => `- Point ${index} that still holds in the scene right now.`).join('\n');
        const read = readSceneNote(many)!;
        expect(read.length).toBeLessThanOrEqual(SCENE_NOTE_MAX);
        expect(read.split('\n')).toHaveLength(5);
        expect(read.endsWith('right now.')).toBe(true);
    });

    it('reads nothing from an empty answer or one that says there is nothing to note', () => {
        expect(readSceneNote('  ')).toBeNull();
        expect(readSceneNote('Nothing to note.')).toBeNull();
        expect(readSceneNote('- None')).toBeNull();
    });

    it('goes into the turn prompt as its own block, told to the Narrator as what the story set up, and the prompt is as before without one', () => {
        const turn: TurnPromptInput = {
            story: {
                setting: INPUT.setting,
                pov: Pov.Third,
                tense: Tense.Past,
                replyLength: ReplyLength.Medium,
                characters: [{ name: 'Mira Vance', appearance: '', personality: 'Dry.', voice: '', exampleLines: [], background: '', secrets: '' }],
            },
            identity: { name: 'Ash', description: 'Ash Rowe.' },
            scene: null,
            bonds: [],
            arcs: [],
            memories: [],
            history: [],
            userText: INPUT.userText,
        };
        const note = '- Mira’s ankle is twisted: she cannot run.';
        const without = text(buildTurnPrompt(turn).messages);
        const withNote = text(buildTurnPrompt({ ...turn, sceneNote: note }).messages);

        expect(withNote).toContain(note);
        expect(withNote).toMatch(/As the story has set things up/);
        expect(without).not.toMatch(/As the story has set things up/);
        expect(buildTurnPrompt({ ...turn, sceneNote: null }).messages).toEqual(buildTurnPrompt(turn).messages);
    });
});
