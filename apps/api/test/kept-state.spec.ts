import { keptStateBlock, KeptStateInput } from '../src/manager/chat/thoughts/kept-state.js';
import { buildReplyCheckPrompt, ReplyCheckInput } from '../src/manager/chat/thoughts/reply-check.js';
import { buildSceneNotePrompt, SceneNoteInput } from '../src/manager/chat/thoughts/scene-note.js';

/**
 * What the Chat keeps, shown to the Scene note and the Reply check (.scratch/scene-state/spec.md),
 * so a fact set long before the replies they read still counts.
 */

const KEPT: KeptStateInput = {
    identityName: 'Ash',
    place: 'the lamp room',
    timeOfDay: 'night',
    weather: 'a gale off the sea',
    outfits: [{ name: 'Mira', outfit: 'an oilskin coat' }],
    conditions: [
        { name: 'Ash', condition: 'soaked and shivering' },
        { name: 'Mira', condition: 'left ankle twisted, cannot run' },
    ],
    items: [
        { name: 'the brass key', holder: '{user}', how: 'found in the well', end: null },
        { name: 'the ring', holder: 'Mira', how: 'given by Ash', end: null },
        { name: 'the letter', holder: '{user}', how: 'burned in the stove', end: 'destroyed' },
    ],
    facts: [{ topic: 'Mira’s age', fact: 'twenty-six' }],
};

describe('The kept-state block', () => {
    it('holds the moment, how each person is dressed and is, who holds what and the facts, the user by name', () => {
        const block = keptStateBlock(KEPT)!;

        expect(block).toContain('Place: the lamp room');
        expect(block).toContain('Time of day: night');
        expect(block).toContain('Weather: a gale off the sea');
        expect(block).toContain('Mira is wearing an oilskin coat');
        expect(block).toContain('Ash: soaked and shivering');
        expect(block).toContain('Mira: left ankle twisted, cannot run');
        expect(block).toContain('the brass key: held by Ash');
        expect(block).toContain('the ring: held by Mira');
        expect(block).toContain('the letter: destroyed, burned in the stove');
        expect(block).toContain('Mira’s age: twenty-six');
    });

    it('is absent when nothing is kept', () => {
        expect(keptStateBlock({ identityName: 'Ash', place: null, timeOfDay: null, weather: null, outfits: [], conditions: [], items: [], facts: [] })).toBeNull();
    });

    it('stays within its cap by dropping the oldest facts first, then the oldest Items, and keeps the moment and the Conditions', () => {
        const facts = Array.from({ length: 200 }, (_, index) => ({ topic: `Fact ${index}`, fact: 'something long enough to count for a few tokens each' }));
        const items = Array.from({ length: 60 }, (_, index) => ({ name: `Item ${index}`, holder: 'Mira', how: 'found somewhere along the road north', end: null }));
        const block = keptStateBlock({ ...KEPT, facts, items })!;

        expect(block.length / 4).toBeLessThanOrEqual(850);
        expect(block).toContain('Fact 199:');
        expect(block).not.toContain('Fact 0:');
        expect(block).toContain('Mira: left ankle twisted, cannot run');
        expect(block).toContain('Place: the lamp room');
    });
});

describe('The Scene note and the Reply check are shown it', () => {
    const NOTE: SceneNoteInput = { setting: 'A lighthouse.', identityName: 'Ash', present: ['Mira'], place: null, timeOfDay: null, story: ['@Mira: Boots off.'], userText: 'I climb.' };
    const CHECK: ReplyCheckInput = { setting: 'A lighthouse.', identityName: 'Ash', cast: [{ name: 'Mira', personality: 'Guarded.' }], story: ['@Mira: Boots off.'], userText: 'I climb.', reply: '@Mira: Race you up!' };
    const text = (messages: { content: string }[]) => messages.map((message) => message.content).join('\n');

    it('the Scene note reads it as what the Chat records as true', () => {
        const asked = text(buildSceneNotePrompt({ ...NOTE, kept: 'Conditions:\n- Mira: left ankle twisted' }).messages);
        expect(asked).toContain('What the Chat records as true now');
        expect(asked).toMatch(/repeat any of it that bears on this moment/);
        expect(asked).toContain('- Mira: left ankle twisted');
    });

    it('the Reply check is told a reply against it is a fault', () => {
        const asked = text(buildReplyCheckPrompt({ ...CHECK, kept: 'Conditions:\n- Mira: left ankle twisted' }).messages);
        expect(asked).toContain('<kept_state>\nConditions:\n- Mira: left ankle twisted\n</kept_state>');
        expect(asked).toMatch(/contradicts the kept state/);
    });

    it('without it, both prompts are as before', () => {
        expect(buildSceneNotePrompt({ ...NOTE, kept: null })).toEqual(buildSceneNotePrompt(NOTE));
        expect(buildReplyCheckPrompt({ ...CHECK, kept: null })).toEqual(buildReplyCheckPrompt(CHECK));
    });
});
