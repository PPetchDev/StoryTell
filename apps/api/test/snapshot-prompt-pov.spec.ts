import { snapshotImagePrompt, snapshotPromptMessages, SnapshotPromptInput } from '../src/manager/snapshot/prompt.js';
import { Pov } from '../src/model/story/entities/story.entity.js';

// The Snapshot prompt is shown to the player before it is drawn, so its scene speaks in the Story's
// own person: a second-person Story reads "You stand…", never "I stand…". The camera is the
// player's eyes whatever the person.

const input: SnapshotPromptInput = {
    identity: { name: 'Ash', description: 'The new keeper.' },
    setting: 'A lighthouse.',
    imageStyle: 'oil painting',
    cast: [{ name: 'Mira', appearance: 'Tall.' }],
    memories: [],
    messages: [{ speaker: 'Story', text: '@Mira: Mind the step.' }],
    hint: '',
    hintNames: [],
};
const rules = (pov: Pov): string => snapshotPromptMessages({ ...input, pov })[0].content;

describe("Snapshot scene writer: the Story's person", () => {
    it('writes the scene in the second person for a second-person Story', () => {
        expect(rules(Pov.Second)).toContain('Write "scene" in the second person: Ash is "you" ("You stand by the door"), never "I" and never by name.');
    });

    it('writes it in the first person, or by name in the third, when the Story is told that way', () => {
        expect(rules(Pov.First)).toContain('Write "scene" in the first person: Ash is "I" ("I stand by the door"), never "you" and never by name.');
        expect(rules(Pov.Third)).toContain('Write "scene" in the third person: Ash by name ("Ash stands by the door"), never "I" or "you".');
    });

    it('keeps the camera at the player\'s eyes without calling it "first person"', () => {
        const second = rules(Pov.Second);
        expect(second).toContain("- Point of view: the camera is Ash's eyes.");
        expect(second).not.toContain('First person:');
    });
});

// Live, 2026-12-09 (Snapshot 128): a nine-tailed fox demi-human woman hugging her own tail was written
// "curled in fox form", and with nobody in frame and no word of her look the picture drew an orange fox.
describe("Snapshot: the viewer's own look", () => {
    const RIN =
        'Rin was reborn as a nine-tailed fox demi-human. She still looks like a grown woman.\n\n' +
        'Appearance: long fluffy silver-white hair and big fluffy fox ears tipped in black.\n\n' +
        'Nine tails: ink-black with snowy white tips.';
    const fox: SnapshotPromptInput = {
        ...input,
        identity: { name: 'Rin', description: RIN },
        cast: [],
        messages: [{ speaker: 'Rin', text: '*I bury my face in my own tail and fold my ears down.*' }],
    };
    const image = (identityLook?: string) =>
        snapshotImagePrompt({
            identityName: 'Rin',
            scene: 'You hug one tail to your chest under the blanket, ears folded down.',
            imageStyle: 'anime',
            inFrame: [],
            ...(identityLook !== undefined ? { identityLook } : {}),
        });

    it('tells the scene writer never to turn the viewer into an animal, and to describe any part in view from their description', () => {
        expect(snapshotPromptMessages(fox)[0].content).toContain(
            '- Rin keeps the body their description gives: never turn Rin into an animal or any other form unless the latest Message says so in words. ' +
                "When part of Rin is in view, describe it from Rin's description, with its colours (hair, ears, tail).",
        );
    });

    it("gives the image model the viewer's look, right after the scene", () => {
        const lines = image(RIN).split('\n');
        const look = 'Where the scene shows any part of Rin: Rin was reborn as a nine-tailed fox demi-human. She still looks like a grown woman. ' +
            'Appearance: long fluffy silver-white hair and big fluffy fox ears tipped in black. Nine tails: ink-black with snowy white tips.';
        expect(lines[2]).toBe(look);
        expect(lines[1]).toContain('You hug one tail');
    });

    it('cuts a long look at a word, and adds no line without one', () => {
        const long = image('silver '.repeat(400));
        const line = long.split('\n')[2];
        expect(line.startsWith('Where the scene shows any part of Rin: silver')).toBe(true);
        expect(line.length).toBeLessThanOrEqual('Where the scene shows any part of Rin: '.length + 1_200);
        expect(line.endsWith('silver')).toBe(true);
        expect(image()).not.toContain('Where the scene shows');
        expect(image('  ')).toBe(image());
    });
});
